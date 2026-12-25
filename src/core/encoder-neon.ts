import type { Mnemonic } from './encoder'
import { AsmError, evaluate } from './expr'
import { ENTRIES, byName, findModImm, typeBits, type Entry, type ModImm } from './neon-table'
import type { Profile } from './machine'
import { regNumber, type EncodeEnv } from './operands'
import { singleBits } from './vfp'

const ALIASES = 'vaclt vacle vld1 vld2 vld3 vld4 vst1 vst2 vst3 vst4'.split(' ')
export const NEON_BASES = [...new Set([...ENTRIES.map((e) => e.name), ...ALIASES])]
/** Mnemonics that VFP also has; the operands decide which one is meant. */
const SHARED = new Set(['vadd', 'vsub', 'vmul', 'vmla', 'vmls', 'vfma', 'vfms', 'vabs', 'vneg', 'vcvt', 'vmov'])

type Operand =
  | { k: 'q' | 'd'; n: number }
  | { k: 'lane'; n: number; lane: number }
  | { k: 'imm'; text: string }
  | { k: 'other' }

function parse(t: string): Operand {
  const r = /^([qd])(\d{1,2})$/i.exec(t)
  if (r && Number(r[2]) < (r[1].toLowerCase() === 'q' ? 16 : 32)) return r[1].toLowerCase() === 'q' ? { k: 'q', n: Number(r[2]) * 2 } : { k: 'd', n: Number(r[2]) }
  const l = /^d(\d{1,2})\[(\d+)\]$/i.exec(t)
  if (l && Number(l[1]) < 32) return { k: 'lane', n: Number(l[1]), lane: Number(l[2]) }
  return t[0] === '#' ? { k: 'imm', text: t.slice(1).trim() } : { k: 'other' }
}

export function isNeon(m: Mnemonic, ops: string[], profile: Profile): boolean {
  if (!NEON_BASES.includes(m.base) && m.base !== 'vmov') return false
  if (!SHARED.has(m.base)) return true
  if (profile === 'm' && !ops.some((o) => /^q/i.test(o))) return false
  const kinds = ops.map(parse)
  if (kinds.some((o) => o.k === 'q')) return true
  if (kinds.some((o) => o.k === 'lane') || ops.some((o) => regNumber(o) >= 0)) return m.base !== 'vmov' || /^\.[su]?(8|16)$/.test(m.types)
  return kinds[0]?.k === 'd' && !m.types.includes('f64') && !ops.some((o) => /^s\d+$/i.test(o)) && !(m.base === 'vmov' && m.types === '')
}

/** Whether a written type such as `s16` is acceptable where the table has `i16` or `16`. */
const accepts = (entry: string, given: string): boolean =>
  entry === given || entry === '' || (/^i/.test(entry) && /^[su]/.test(given) && entry.slice(1) === given.slice(1)) || (/^\d/.test(entry) && /^[siufp]?\d+$/.test(given) && typeBits(given) === Number(entry))

const D = (n: number) => ((n & 15) << 12) | ((n >> 4) << 22)
const N = (n: number) => ((n & 15) << 16) | ((n >> 4) << 7)
const M = (n: number) => (n & 15) | ((n >> 4) << 5)

/** Encodes a NEON instruction in the ARM-state layout; `conditional` marks the few in the VFP space. */
export function encodeNeon(m: Mnemonic, given: string[], env: EncodeEnv, arm: boolean): { word: number; conditional: boolean } {
  const fail = (msg: string): never => { throw new AsmError(msg) }
  if (env.fpu !== 'neon') fail(env.profile === 'm' ? 'Cortex-M has no NEON; use .cpu cortex-a15 with .fpu neon-vfpv4' : 'This FPU has no NEON; use .fpu neon-vfpv4')
  let base = m.base
  let texts = given
  const type = m.types.slice(1)
  const plain = (word: number) => ({ word: word >>> 0, conditional: false })
  const value = (t: string) => evaluate(t.replace(/^#/, ''), env)
  const range = (t: string, min: number, max: number, what: string): number => {
    const v = value(t)
    return v >= min && v <= max ? v : fail(`${what} ${v} is out of range (${min} to ${max})`)
  }

  if (/^v(ld|st)[1-4]$/.test(base)) return plain(structure())
  if (base === 'vdup' && regNumber(texts[1] ?? '') >= 0) return duplicate()
  if (base === 'vmov' && texts.some((t) => regNumber(t) >= 0)) return laneMove()

  let ops = texts.map(parse)
  const swap = ({ vclt: 'vcgt', vcle: 'vcge', vaclt: 'vacgt', vacle: 'vacge' } as Record<string, string>)[base]
  if (swap && ops.at(-1)?.k !== 'imm') {
    base = swap
    texts = texts.length === 2 ? [texts[0], texts[1], texts[0]] : [texts[0], texts[2], texts[1]]
    ops = texts.map(parse)
  }
  if (base === 'vmov' && ops[1]?.k !== 'imm') {
    if (ops.length !== 2 || ops[0].k !== ops[1].k) fail('vmov needs two registers of the same size')
    base = 'vorr'
    ops = [ops[0], ops[1], ops[1]]
  }
  if (['vmov', 'vmvn', 'vorr', 'vbic'].includes(base) && ops.at(-1)?.k === 'imm') return plain(immediate())
  if ((base === 'vuzp' || base === 'vzip') && ops[0]?.k === 'd' && typeBits(type) === 32) base = 'vtrn'

  const all = byName.get(base) ?? []
  const typed = all.filter((e) => accepts(e.type, type) || (base === 'vext' && /^[siuf]?(8|16|32|64)$/.test(type)))
  // Exact types first, so that vshll.i8 is not taken for a more general entry.
  typed.sort((a, b) => Number(b.type === type) - Number(a.type === type))
  for (const e of typed) {
    const w = fit(e, ops)
    if (w !== null) return plain(w)
  }
  if (!typed.length) {
    const names = [...new Set(all.map((e) => e.type))].map((t) => `.${t}`)
    fail(type ? `"${base}" does not support .${type} (use ${names.join(', ')})` : `"${base}" needs a type: ${names.join(', ')}`)
  }
  return fail(`These operands do not fit "${base}${m.types}"; expected ${[...new Set(typed.map((e) => SYNTAX[e.form]))].join(', or ')}`)

  function fit(e: Entry, o: Operand[]): number | null {
    const wanted = { 3: 3, '3r': 3, L: 3, W: 3, N: 3, S: 3, LS: 3, 2: 2, '2z': 3, '2n': 2, '2l': 2, '2li': 3, sr: 3, sl: 3, srn: 3, sll: 3, fx: 3, ext: 4, tbl: 3, dup: 2 }[e.form]
    // The first source may be left out when it is also the destination.
    if (o.length === wanted - 1 && ['3', '3r', 'W', 'S', 'sr', 'sl', 'ext', 'fx'].includes(e.form)) o = [o[0], ...o]
    if (o.length !== wanted) return null
    const [a, b, c] = o
    const isQ = a.k === 'q'
    const shape = o.map((x) => x.k).join(' ')
    const n = (x: Operand) => (x as { n: number }).n
    const immText = (x: Operand) => (x as { text: string }).text
    const same = (count: number) => (a.k === 'q' || (a.k === 'd')) && o.slice(0, count).every((x) => x.k === a.k) && !(e.dOnly && isQ)
    const qBit = isQ ? 0x40 : 0
    const max = e.bits
    switch (e.form) {
      case '3': return same(3) ? e.value | qBit | D(n(a)) | N(n(b)) | M(n(c)) : null
      case '3r': return same(3) ? e.value | qBit | D(n(a)) | N(n(c)) | M(n(b)) : null
      case 'L': return shape === 'q d d' ? e.value | D(n(a)) | N(n(b)) | M(n(c)) : null
      case 'W': return shape === 'q q d' ? e.value | D(n(a)) | N(n(b)) | M(n(c)) : null
      case 'N': return shape === 'd q q' ? e.value | D(n(a)) | N(n(b)) | M(n(c)) : null
      case 'S': case 'LS': {
        if (c.k !== 'lane' || (e.form === 'S' ? !same(2) : a.k !== 'q' || b.k !== 'd')) return null
        const lanes = 64 / e.bits
        if (c.lane >= lanes) fail(`Lane ${c.lane} does not exist; a D register has ${lanes} lanes of ${e.bits} bits`)
        if (c.n >= (e.bits === 16 ? 8 : 16)) fail(`A ${e.bits}-bit scalar must be in d0 to d${e.bits === 16 ? 7 : 15}`)
        const reg = e.bits === 16 ? c.n | ((c.lane & 1) << 3) | ((c.lane >> 1) << 5) : c.n | (c.lane << 5)
        return e.value | (e.form === 'S' && isQ ? 0x1000000 : 0) | D(n(a)) | N(n(b)) | reg
      }
      case '2': return same(2) ? e.value | qBit | D(n(a)) | M(n(b)) : null
      case '2z': return same(2) && c.k === 'imm' ? (Number(immText(c)) === 0 ? e.value | qBit | D(n(a)) | M(n(b)) : fail('Only a comparison with #0 is available')) : null
      case '2n': return shape === 'd q' ? e.value | D(n(a)) | M(n(b)) : null
      case '2l': return shape === 'q d' ? e.value | D(n(a)) | M(n(b)) : null
      case '2li': return shape === 'q d imm' && value(immText(c)) === e.bits ? e.value | D(n(a)) | M(n(b)) : null
      case 'sr': return same(2) && c.k === 'imm' ? e.value | qBit | D(n(a)) | M(n(b)) | right(range(immText(c), 1, max, 'Shift amount')) : null
      case 'sl': return same(2) && c.k === 'imm' ? e.value | qBit | D(n(a)) | M(n(b)) | (range(immText(c), 0, max - 1, 'Shift amount') << 16) : null
      case 'srn': return shape === 'd q imm' ? e.value | D(n(a)) | M(n(b)) | right(range(immText(c), 1, max, 'Shift amount')) : null
      // A shift by the full element size has its own encoding (2li).
      case 'sll': return shape === 'q d imm' && value(immText(c)) !== e.bits ? e.value | D(n(a)) | M(n(b)) | (range(immText(c), 1, max - 1, 'Shift amount') << 16) : null
      case 'fx': return same(2) && c.k === 'imm' ? e.value | qBit | D(n(a)) | M(n(b)) | (((64 - range(immText(c), 1, 32, 'Fraction bits')) & 31) << 16) : null
      case 'ext': {
        if (!same(3) || o[3].k !== 'imm') return null
        const size = typeBits(type) / 8
        return e.value | qBit | D(n(a)) | N(n(b)) | M(n(c)) | ((range(immText(o[3]), 0, (isQ ? 16 : 8) / size - 1, 'Position') * size) << 8)
      }
      case 'tbl': {
        const regs = list(texts[1])
        if (a.k !== 'd' || c.k !== 'd' || !regs || regs.lane !== null) return null
        if (regs.regs.length > 4 || regs.regs.some((r, k) => r !== regs.regs[0] + k)) fail('A table is one to four consecutive D registers')
        return e.value | D(n(a)) | N(regs.regs[0]) | M(n(c)) | ((regs.regs.length - 1) << 8)
      }
      case 'dup': {
        if (b.k !== 'lane' || (a.k !== 'q' && a.k !== 'd')) return null
        if (b.lane >= 64 / e.bits) fail(`Lane ${b.lane} does not exist; a D register has ${64 / e.bits} lanes of ${e.bits} bits`)
        return e.value | qBit | D(n(a)) | M(b.n) | (b.lane << (16 + Math.log2(e.bits) - 2))
      }
    }
    function right(amount: number): number { return ((max - amount) & (max - 1)) << 16 }
  }

  function immediate(): number {
    const a = ops[0]
    if ((a.k !== 'q' && a.k !== 'd') || ops.length > 3 || (ops.length === 3 && (ops[1] as { n?: number }).n !== a.n)) return fail(`"${base}" with a constant works on one register`)
    const text = (ops.at(-1) as { text: string }).text
    if (!/^([iuspf]?(8|16|32|64))$/.test(type)) return fail(`"${base}" with a constant needs a type such as .i32`)
    const bits = typeBits(type)
    let v: bigint
    if (type === 'f32') v = singleBits(Number(text))
    else if (/^0x[\da-f]+$/i.test(text)) v = BigInt(text)
    else v = BigInt(Math.trunc(value(text)))
    if (BigInt.asUintN(bits, v) !== v && BigInt.asIntN(bits, v) !== v) fail(`${text} does not fit in ${bits} bits`)
    let full = 0n
    for (let k = 0; k < 64; k += bits) full |= BigInt.asUintN(bits, v) << BigInt(k)
    if (base === 'vmvn') full = BigInt.asUintN(64, ~full)
    const canonical = type === 'f32' ? 'f32' : `i${bits}`
    const e = findModImm(base as ModImm['name'], canonical, full)
    if (!e) return fail(`${text} cannot be encoded as a NEON constant; load it with vldr or vdup`)
    return 0xf2800010 | ((e.imm8 >> 7) << 24) | (((e.imm8 >> 4) & 7) << 16) | (e.imm8 & 15) | (e.op << 5) | (e.cmode << 8) | (a.k === 'q' ? 0x40 : 0) | D(a.n)
  }

  function core(t: string): number {
    const r = regNumber(t)
    return r < 0 ? fail(`Expected a core register, got "${t}"`) : r === 15 || (r === 13 && !arm) ? fail(`${arm ? 'pc' : 'sp and pc'} cannot be used here`) : r
  }

  function duplicate() {
    const a = parse(texts[0])
    if (texts.length !== 2 || (a.k !== 'q' && a.k !== 'd')) return fail('Expected vdup.<size> Vd, Rt')
    const bits = typeBits(type)
    if (!type || bits > 32) fail('vdup needs a type: .8, .16, .32')
    return { word: 0x0e800b10 | (a.k === 'q' ? 0x200000 : 0) | (bits === 8 ? 0x400000 : bits === 16 ? 0x20 : 0) | N(a.n) | (core(texts[1]) << 12), conditional: true }
  }

  function laneMove() {
    const toCore = regNumber(texts[0]) >= 0
    const l = parse(texts[toCore ? 1 : 0])
    if (l.k !== 'lane' || texts.length !== 2) return fail(`Expected vmov.<type> ${toCore ? 'Rt, Dn[x]' : 'Dn[x], Rt'}`)
    const bits = typeBits(type)
    if (l.lane >= 64 / bits) fail(`Lane ${l.lane} does not exist; a D register has ${64 / bits} lanes of ${bits} bits`)
    if (toCore && !/^[su]/.test(type)) fail(`Reading a ${bits}-bit lane needs .s${bits} or .u${bits}`)
    const opc = bits === 8 ? 8 | l.lane : 1 | (l.lane << 1)
    return { word: 0x0e000b10 | (toCore ? 0x100000 : 0) | (toCore && type[0] === 'u' ? 0x800000 : 0) | ((opc >> 2) << 21) | ((opc & 3) << 5) | N(l.n) | (core(texts[toCore ? 0 : 1]) << 12), conditional: true }
  }

  /** Registers of a list such as {d0-d3}, {q0, q1}, {d0[1], d2[1]} or {d0[], d1[]}. */
  function list(t: string | undefined): { regs: number[]; lane: number | 'all' | null } | null {
    const lm = /^\{(.*)\}$/.exec(t ?? '')
    if (!lm) return null
    const regs: number[] = []
    let lane: number | 'all' | null | undefined
    for (const part of lm[1].split(',').map((x) => x.trim())) {
      const pm = /^([dq])(\d+)(?:\[(\d*)\])?(?:\s*-\s*([dq])(\d+)(?:\[(\d*)\])?)?$/i.exec(part)
      if (!pm) return fail(`Bad register list entry "${part}"`)
      const wide = pm[1].toLowerCase() === 'q'
      const from = Number(pm[2])
      const to = pm[5] === undefined ? from : Number(pm[5])
      if (to < from || to > (wide ? 15 : 31) || (pm[4] && pm[4].toLowerCase() !== pm[1].toLowerCase())) return fail(`Bad register list entry "${part}"`)
      const here = pm[3] === undefined ? null : pm[3] === '' ? 'all' : Number(pm[3])
      if (lane !== undefined && lane !== here) return fail('Every register in the list must use the same lane')
      lane = here
      for (let r = from; r <= to; r++) regs.push(...(wide ? [2 * r, 2 * r + 1] : [r]))
    }
    return { regs, lane: lane ?? null }
  }

  function structure(): number {
    const count = Number(base[3])
    const load = base[1] === 'l'
    const l = list(texts[0])
    if (!l) return fail(`Expected a register list such as {d0-d1}, got "${texts[0] ?? ''}"`)
    const bits = typeBits(type)
    if (!type || (bits === 64 && !(count === 1 && l.lane === null))) fail(`"${base}" needs a type: .8, .16${count === 1 ? ', .32 or .64' : ' or .32'}`)
    const am = /^\[\s*(\w+)\s*(?:[:,]\s*:?\s*(\d+)\s*)?\]\s*(!?)$/.exec(texts[1] ?? '')
    const rn = am ? regNumber(am[1]) : -1
    if (!am || rn < 0 || rn === 15) return fail(`Expected an address such as [r0], [r0:64] or [r0]!, got "${texts[1] ?? ''}"`)
    let rm = am[3] ? 13 : 15
    if (texts[2] !== undefined) {
      if (am[3] || texts.length > 3) fail('Use either ! or a post-index register')
      rm = regNumber(texts[2])
      if (rm < 0) fail('NEON loads and stores can only be post-indexed by a register; use ! to advance by the transfer size')
      if (rm === 13 || rm === 15) fail('sp and pc cannot be the post-index register')
    }
    const align = am[2] ? Number(am[2]) : 0
    const { regs } = l
    const spacing = regs.length > 1 ? regs[1] - regs[0] : 1
    const even = regs.every((r, k) => r === regs[0] + k * spacing)
    if (!even || (spacing !== 1 && spacing !== 2)) fail('Registers in the list must be consecutive, or every second one')
    const sz = Math.log2(bits) - 3
    const common = 0xf4000000 | (load ? 0x200000 : 0) | (rn << 16) | D(regs[0]) | rm
    const badAlign = (): never => fail(`Alignment :${align} is not available for this instruction`)

    if (l.lane === null) {
      const key = `${count}:${regs.length}:${spacing}`
      const code = ({ '1:1:1': 7, '1:2:1': 10, '1:3:1': 6, '1:4:1': 2, '2:2:1': 8, '2:2:2': 9, '2:4:1': 3, '3:3:1': 4, '3:3:2': 5, '4:4:1': 0, '4:4:2': 1 } as Record<string, number>)[key]
      if (code === undefined) return fail(`"${base}" cannot transfer this list of ${regs.length} registers`)
      const allowed = regs.length === 1 || regs.length === 3 ? [64] : regs.length === 2 ? [64, 128] : [64, 128, 256]
      if (align && !allowed.includes(align)) badAlign()
      return common | (code << 8) | (sz << 6) | (align ? (Math.log2(align) - 5) << 4 : 0)
    }
    if (l.lane === 'all') {
      if (!load) fail('Only loads can use the all-lanes form')
      const n = count === 1 ? 1 : regs.length
      if (n !== count || (count === 1 && (regs.length > 2 || spacing !== 1))) fail(`"${base}" needs ${count === 1 ? 'one or two registers' : `${count} registers`}`)
      const t = count === 1 ? regs.length - 1 : spacing - 1
      const natural = count === 3 || (count === 1 && bits === 8) ? 0 : count === 4 && bits === 32 ? 64 : count * bits
      let size = sz
      if (align) {
        if (count === 4 && bits === 32 && align === 128) size = 3
        else if (align !== natural) badAlign()
      }
      return common | 0x800c00 | ((count - 1) << 8) | (size << 6) | (t << 5) | (align ? 0x10 : 0)
    }
    if (regs.length !== count) fail(`"${base}" with a lane needs ${count} register${count > 1 ? 's' : ''}`)
    if (l.lane >= 64 / bits) fail(`Lane ${l.lane} does not exist; a D register has ${64 / bits} lanes of ${bits} bits`)
    if (spacing === 2 && bits === 8) fail('8-bit lanes need consecutive registers')
    let ia = (l.lane << (sz + 1)) | (spacing === 2 ? 1 << sz : 0)
    if (align) {
      if (count === 1) { if (align !== bits || bits === 8) badAlign(); ia |= bits === 16 ? 1 : 3 }
      else if (count === 3) badAlign()
      else if (count === 4 && bits === 32) { if (align !== 64 && align !== 128) badAlign(); ia |= align === 64 ? 1 : 2 }
      else { if (align !== count * bits) badAlign(); ia |= 1 }
    }
    return common | 0x800000 | (sz << 10) | ((count - 1) << 8) | (ia << 4)
  }
}

const SYNTAX: Record<Entry['form'], string> = {
  3: 'three registers of the same size', '3r': 'Vd, Vm, Vn', L: 'Qd, Dn, Dm', W: 'Qd, Qn, Dm', N: 'Dd, Qn, Qm', S: 'Vd, Vn, Dm[x]', LS: 'Qd, Dn, Dm[x]',
  2: 'two registers of the same size', '2z': 'Vd, Vm, #0', '2n': 'Dd, Qm', '2l': 'Qd, Dm', '2li': 'Qd, Dm, #size', sr: 'Vd, Vm, #shift', sl: 'Vd, Vm, #shift', srn: 'Dd, Qm, #shift', sll: 'Qd, Dm, #shift',
  fx: 'Vd, Vm, #fraction', ext: 'Vd, Vn, Vm, #position', tbl: 'Dd, {list}, Dm', dup: 'Vd, Dm[x]',
}
