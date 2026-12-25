import type { Mnemonic } from './encoder'
import { AsmError, evaluate } from './expr'
import { operandReader, regNumber, type EncodeEnv } from './operands'
import { encodeFpImm, expandFpImm, singleBits } from './vfp'

const ARITH: Record<string, number> = {
  vmla: 0x000000, vmls: 0x000040, vnmls: 0x100000, vnmla: 0x100040, vmul: 0x200000, vnmul: 0x200040, vadd: 0x300000, vsub: 0x300040,
  vdiv: 0x800000, vfnms: 0x900000, vfnma: 0x900040, vfma: 0xa00000, vfms: 0xa00040,
}
const UNARY: Record<string, number> = { vmov: 0xb00040, vabs: 0xb000c0, vneg: 0xb10040, vsqrt: 0xb100c0 }

/** Added by FPv5 (Cortex-M7). All but VRINTR, VRINTX and VRINTZ are unconditional: their top byte is 0xFE. */
const FPV5: Record<string, number> = {
  vseleq: 0xfe000000, vselvs: 0xfe100000, vselge: 0xfe200000, vselgt: 0xfe300000, vmaxnm: 0xfe800000, vminnm: 0xfe800040,
  vrinta: 0xfeb80040, vrintn: 0xfeb90040, vrintp: 0xfeba0040, vrintm: 0xfebb0040, vrintr: 0x0eb60040, vrintz: 0x0eb600c0, vrintx: 0x0eb70040,
  vcvta: 0xfebc0040, vcvtn: 0xfebd0040, vcvtp: 0xfebe0040, vcvtm: 0xfebf0040,
}

/** Deprecated relatives of vldm and vstm. The names ending in fdx and eax are aliases. */
const FLDMX_BASES = 'fldmiax fldmdbx fldmfdx fldmeax fstmiax fstmdbx fstmeax fstmfdx'.split(' ')
/** True for the mnemonics that encodeVfp handles, apart from those NEON takes first. */
export const isVfp = (base: string): boolean => base[0] === 'v' || FLDMX_BASES.includes(base)

export const VFP_BASES = [...Object.keys(ARITH), ...Object.keys(UNARY),
  ...'vcmp vcmpe vcvt vcvtr vldr vstr vldm vldmia vldmdb vstm vstmia vstmdb vpush vpop vmrs vmsr vcvtb vcvtt'.split(' '), ...Object.keys(FPV5), ...FLDMX_BASES]

type Reg = { n: number; wide: boolean }
const vreg = (t: string | undefined): Reg | null => {
  const m = /^([sd])(\d{1,2})$/i.exec(t ?? '')
  return m && Number(m[2]) < 32 ? { n: Number(m[2]), wide: m[1].toLowerCase() === 'd' } : null
}
const quad = (t: string): Reg | null => { const m = /^q(\d{1,2})$/i.exec(t); return m && Number(m[1]) < 16 ? { n: 2 * Number(m[1]), wide: true } : null }
const number = (t: string): number | null => (/^#?[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) ? Number(t.replace('#', '')) : null)

/** Encodes a VFP instruction. Bits 31:28 are left clear for the condition. */
export function encodeVfp(m: Mnemonic, ops: string[], env: EncodeEnv, arm: boolean): number {
  const { base, types } = m
  const fail = (msg: string): never => { throw new AsmError(msg) }
  if (env.fpu === 'none') fail('This CPU has no floating-point unit; use .cpu cortex-m4 with .fpu fpv4-sp-d16, or a Cortex-A')
  const { count, reg, value, address } = operandReader(base, ops, env)
  const pcv = env.here + (arm ? 8 : 4)
  const last = env.profile === 'a' ? 31 : 15

  const fr = (k: number): Reg => {
    const r = vreg(ops[k])
    if (!r) return fail(ops[k] === undefined ? `"${base}" is missing operand ${k + 1}` : `Expected a floating-point register, got "${ops[k]}"`)
    if (r.wide && r.n > last) fail(`This FPU only has d0 to d${last}`)
    return r
  }
  const typed = (r: Reg, t: string): Reg => (r.wide === (t === 'f64') ? r : fail(`"${base}${types}" needs ${t === 'f64' ? 'd' : 's'} registers for ${t}`))
  const D = (r: Reg) => (r.wide ? ((r.n & 15) << 12) | ((r.n >> 4) << 22) : ((r.n >> 1) << 12) | ((r.n & 1) << 22))
  const N = (r: Reg) => (r.wide ? ((r.n & 15) << 16) | ((r.n >> 4) << 7) : ((r.n >> 1) << 16) | ((r.n & 1) << 7))
  const M = (r: Reg) => (r.wide ? (r.n & 15) | ((r.n >> 4) << 5) : (r.n >> 1) | ((r.n & 1) << 5))
  const size = (wide: boolean) => (wide ? 0xb00 : 0xa00)
  const needDouble = () => { if (env.fpu === 'sp') fail('The Cortex-M4 FPU has no double-precision arithmetic; use .f32, or .cpu cortex-m7 with .fpu fpv5-d16') }

  /** The precision named by the suffix, which arithmetic requires. */
  const precision = (): string => {
    if (types !== '.f32' && types !== '.f64') return fail(`"${base}" needs a type: ${base}.f32 or ${base}.f64`)
    if (types === '.f64') needDouble()
    return types.slice(1)
  }

  if (base in FPV5) {
    if (!env.fpv5) fail(`Only the Cortex-M7 FPU has "${base}"; use .cpu cortex-m7 with .fpu fpv5-d16`)
    const op = FPV5[base]
    if (base.startsWith('vcvt')) {
      const tm = /^\.([su])32\.(f32|f64)$/.exec(types)
      if (!tm) return fail(`"${base}" needs two types, destination first: ${base}.s32.f32`)
      if (tm[2] === 'f64') needDouble()
      count(2)
      const s = typed(fr(1), tm[2])
      return op | (tm[1] === 's' ? 0x80 : 0) | size(s.wide) | D(typed(fr(0), 'f32')) | M(s)
    }
    const t = precision()
    count(base.startsWith('vrint') ? 2 : 3)
    const regs = ops.map((_, k) => typed(fr(k), t))
    return op | size(regs[0].wide) | D(regs[0]) | M(regs.at(-1)!) | (regs.length === 3 ? N(regs[1]) : 0)
  }
  if (base in ARITH) {
    const t = precision()
    count(2, 3)
    const at = ops.length === 2 ? 0 : 1
    const [d, n, r] = [fr(0), fr(at), fr(at + 1)].map((x) => typed(x, t))
    return 0x0e000000 | ARITH[base] | size(d.wide) | D(d) | N(n) | M(r)
  }

  switch (base) {
    case 'vmov': return move()
    case 'vabs': case 'vneg': case 'vsqrt': {
      const t = precision()
      count(1, 2)
      const d = typed(fr(0), t)
      return 0x0e000000 | UNARY[base] | size(d.wide) | D(d) | M(ops.length === 1 ? d : typed(fr(1), t))
    }
    case 'vcmp': case 'vcmpe': {
      const t = precision()
      count(2)
      const d = typed(fr(0), t)
      const op = 0x0eb40040 | (base === 'vcmpe' ? 0x80 : 0) | size(d.wide) | D(d)
      if (vreg(ops[1])) return op | M(typed(fr(1), t))
      return number(ops[1]) === 0 ? op | 0x10000 : fail('A floating-point register can only be compared with a register or #0.0')
    }
    case 'vcvt': case 'vcvtr': return convert()
    case 'vcvtb': case 'vcvtt': {
      const tm = /^\.(?:f16\.(f32|f64)|(f32|f64)\.f16)$/.exec(types)
      if (!tm) return fail(`"${base}" converts to or from half precision: ${base}.f16.f32 or ${base}.f32.f16`)
      const t = tm[1] ?? tm[2]
      if (t === 'f64' && !env.fpv5) fail(`Only the Cortex-M7 converts directly between f16 and f64; go through f32`)
      if (t === 'f64') needDouble()
      count(2)
      const [d, s] = [typed(fr(0), tm[1] ? 'f32' : t), typed(fr(1), tm[1] ? t : 'f32')]
      return (tm[1] ? 0x0eb30040 : 0x0eb20040) | (base === 'vcvtt' ? 0x80 : 0) | size(t === 'f64') | D(d) | M(s)
    }

    case 'vldr': case 'vstr': {
      if (types && !['.32', '.f32', '.64', '.f64'].includes(types)) fail(`Unknown type "${types}"`)
      const d = fr(0)
      const store = base === 'vstr'
      const op = 0x0d000000 | (store ? 0 : 0x100000) | size(d.wide) | D(d)
      if (ops[1]?.[0] === '=') {
        count(2)
        if (store) fail('Only loads support "=value"')
        if (d.wide) fail('A double cannot be loaded with "=value"; put it in memory with .double and load it from its label')
        const text = ops[1].slice(1).trim()
        const decimal = /[.]\d|\d[.]|\de/i.test(text) && !/^0x/i.test(text) ? number(text) : null
        if (decimal !== null) fail(`"=value" takes the bit pattern: vldr ${ops[0]}, =0x${singleBits(decimal).toString(16).padStart(8, '0')} is ${text}`)
        let bits: number | null = null
        try { bits = evaluate(text, { here: 0, lookup: () => undefined }) >>> 0 } catch { /* symbolic: use the pool */ }
        for (let i = 0; bits !== null && i < 256; i++) if (Number(singleBits(expandFpImm(i))) === bits) return 0x0eb00a00 | D(d) | ((i & 0xf0) << 12) | (i & 15)
        const distance = env.literal(text) - (pcv & ~3)
        // GNU as writes a zero distance to the pool as -0 in ARM state only.
        return op | transfer(15, distance, distance < 0 || (distance === 0 && arm))
      }
      const a = address(1)
      if (a.rm >= 0) fail(`"${base}" does not take a register offset`)
      if (a.wback) fail(`"${base}" does not support writeback; use vldm, vstm, vpush or vpop`)
      if (a.literal) { a.rn = 15; a.offset = a.target - (pcv & ~3); a.negative = a.offset < 0 }
      if (store && a.rn === 15 && !arm) fail(`"${base}" cannot store to a label directly; load the address with ldr rX, =label first`)
      return op | transfer(a.rn, a.offset, a.negative)
    }

    case 'vpush': case 'vpop': {
      count(1)
      const { first, words } = list(ops[0])
      return (base === 'vpush' ? 0x0d2d0000 : 0x0cbd0000) | size(first.wide) | D(first) | words
    }
    case 'fldmiax': case 'fldmdbx': case 'fldmfdx': case 'fldmeax': case 'fstmiax': case 'fstmdbx': case 'fstmeax': case 'fstmfdx':
    case 'vldm': case 'vldmia': case 'vldmdb': case 'vstm': case 'vstmia': case 'vstmdb': {
      count(2)
      const wback = ops[0].endsWith('!')
      const rn = regNumber(ops[0].replace(/!$/, ''))
      if (rn < 0) fail(`Expected a register, got "${ops[0]}"`)
      if (rn === 15 && (wback || !arm)) fail(`pc cannot be used with "${base}"${arm ? ' and writeback' : ''}`)
      const x = base[0] === 'f'
      const db = /db|ldmea|stmfd/.test(base)
      if (db && !wback) fail(`"${base}" needs writeback: ${ops[0]}!`)
      const { first, words } = list(ops[1])
      if (x && !first.wide) fail(`"${base}" only takes d registers`)
      return (x ? 1 : 0) | 0x0c000000 | (db ? 0x1000000 : 0x800000) | (wback ? 0x200000 : 0) | (base[1] === 'l' ? 0x100000 : 0) | (rn << 16) | size(first.wide) | D(first) | words
    }

    case 'vmrs': {
      count(2)
      if (!/^fpscr$/i.test(ops[1])) fail(`Only fpscr can be read, not "${ops[1]}"`)
      const flags = /^apsr_nzcv$/i.test(ops[0])
      if (!flags && reg(0) === 15) fail('pc cannot be used here')
      return 0x0ef10a10 | ((flags ? 15 : reg(0)) << 12)
    }
    case 'vmsr':
      count(2)
      if (!/^fpscr$/i.test(ops[0])) fail(`Only fpscr can be written, not "${ops[0]}"`)
      if (reg(1) === 15) fail('pc cannot be used here')
      return 0x0ee10a10 | (reg(1) << 12)
    default: return fail(`Unknown instruction "${base}"`)
  }


  function transfer(rn: number, offset: number, negative: boolean): number {
    if (offset % 4 || Math.abs(offset) > 1020) fail(`Offset ${offset} must be a multiple of 4 between -1020 and 1020`)
    return (rn << 16) | (negative ? 0 : 0x800000) | (Math.abs(offset) / 4)
  }

  function list(t: string): { first: Reg; words: number } {
    const lm = /^\{(.*)\}$/.exec(t)
    if (!lm) return fail(`Expected a register list like {s0-s3}, got "${t}"`)
    const regs: Reg[] = []
    for (const part of lm[1].split(',')) {
      const [a, b] = part.split('-').map((x) => vreg(x.trim()) ?? quad(x.trim()))
      const end = part.includes('-') ? b : a
      if (!a || !end || end.wide !== a.wide || end.n < a.n) return fail(`Bad register list entry "${part.trim()}"`)
      // A Q register is two D registers.
      for (let n = a.n; n <= end.n + (quad(part.split('-').at(-1)!.trim()) ? 1 : 0); n++) regs.push({ n, wide: a.wide })
    }
    const first = regs[0]
    if (regs.some((r, k) => r.wide !== first.wide || r.n !== first.n + k)) fail('Floating-point register lists must be consecutive')
    if (first.wide && regs.at(-1)!.n > last) fail(`This FPU only has d0 to d${last}`)
    if (first.wide && regs.length > 16) fail('At most 16 double registers can be transferred at once')
    return { first, words: regs.length * (first.wide ? 2 : 1) }
  }

  function move(): number {
    const lane = (t: string) => {
      const lm = /^d(\d{1,2})\[([01])\]$/i.exec(t)
      if (!lm) return null
      const r = { n: Number(lm[1]), wide: true }
      if (r.n > last) fail(`This FPU only has d0 to d${last}`)
      return 0x0e000b10 | N(r) | (Number(lm[2]) << 21)
    }
    const core = (k: number) => {
      const r = reg(k)
      return r === 15 || (r === 13 && !arm) ? fail(`${arm ? 'pc' : 'sp and pc'} cannot be used here`) : r
    }
    if (ops.length === 2) {
      const l0 = lane(ops[0])
      const l1 = lane(ops[1])
      if (l0 !== null) return l0 | (core(1) << 12)
      if (l1 !== null) return l1 | 0x100000 | (core(0) << 12)
      const a = vreg(ops[0])
      const b = vreg(ops[1])
      if (!a) return 0x0e100a10 | N(typed(fr(1), 'f32')) | (core(0) << 12)
      fr(0)
      if (regNumber(ops[1]) >= 0) return 0x0e000a10 | N(typed(a, 'f32')) | (core(1) << 12)
      if (types === '.f64' || (a.wide && !types)) needDouble()
      if (types && types !== '.f32' && types !== '.f64') fail(`Unknown type "${types}"`)
      const d = types ? typed(a, types.slice(1)) : a
      if (b) return 0x0e000000 | UNARY.vmov | size(d.wide) | D(d) | M(typed(fr(1), d.wide ? 'f64' : 'f32'))
      const v = number(ops[1])
      if (v === null) return fail(`Expected a register or a constant such as #1.0, got "${ops[1]}"`)
      const e = encodeFpImm(v)
      if (e === null) return fail(`${v} cannot be encoded in vmov (only ±n/16 × 2^r, with n from 16 to 31 and r from -3 to 4); load it from memory with vldr`)
      return 0x0eb00000 | size(d.wide) | D(d) | ((e & 0xf0) << 12) | (e & 15)
    }
    const pair = (r: Reg, lo: number, hi: number, load: number) => 0x0c400010 | load | size(r.wide) | (hi << 16) | (lo << 12) | M(r)
    const follows = (k: number) => { if (typed(fr(k + 1), 'f32').n !== typed(fr(k), 'f32').n + 1) fail('The two s registers must be consecutive') }
    if (ops.length === 3) return vreg(ops[0]) ? pair(typed(fr(0), 'f64'), core(1), core(2), 0) : pair(typed(fr(2), 'f64'), core(0), core(1), 0x100000)
    count(2, 3, 4)
    if (vreg(ops[0])) { follows(0); return pair(fr(0), core(2), core(3), 0) }
    follows(2)
    return pair(fr(2), core(0), core(1), 0x100000)
  }

  function convert(): number {
    const tm = /^\.([fsu]\d\d)\.([fsu]\d\d)$/.exec(types)
    if (!tm) return fail(`"${base}" needs two types, destination first: ${base}.s32.f32`)
    const [, to, from] = tm
    const isF = (t: string) => t === 'f32' || t === 'f64'
    if (to === 'f64' || from === 'f64') needDouble()
    const fixedPoint = ops.length === 3
    if (!fixedPoint) count(2)
    const fpType = isF(to) ? to : from
    const other = isF(to) ? from : to
    const bad = () => fail(`"${base}${types}" is not a supported conversion`)
    if (!isF(fpType)) return bad()

    if (fixedPoint) {
      if (base === 'vcvtr' || !/^[su](16|32)$/.test(other)) return bad()
      const d = typed(fr(0), fpType)
      if (typed(fr(1), fpType).n !== d.n) fail('Fixed-point conversion works in place: both registers must be the same')
      const bits = Number(other.slice(1))
      const fraction = value(ops[2])
      if (fraction < (bits === 32 ? 1 : 0) || fraction > bits) fail(`Fraction bits must be ${bits === 32 ? 1 : 0} to ${bits}`)
      const n = bits - fraction
      return 0x0eba0040 | (isF(to) ? 0 : 0x40000) | (other[0] === 'u' ? 0x10000 : 0) | (bits === 32 ? 0x80 : 0) | size(d.wide) | D(d) | (n >> 1) | ((n & 1) << 5)
    }
    if (isF(to) && isF(from)) {
      if (to === from || base === 'vcvtr') return bad()
      return 0x0eb700c0 | size(from === 'f64') | D(typed(fr(0), to)) | M(typed(fr(1), from))
    }
    if (!/^[su]32$/.test(other)) return bad()
    const signed = other[0] === 's'
    const d = typed(fr(0), isF(to) ? to : 'f32')
    const s = typed(fr(1), isF(from) ? from : 'f32')
    if (isF(to)) return base === 'vcvtr' ? bad() : 0x0eb80040 | (signed ? 0x80 : 0) | size(d.wide) | D(d) | M(s)
    return 0x0ebc0040 | (signed ? 0x10000 : 0) | (base === 'vcvt' ? 0x80 : 0) | size(s.wide) | D(d) | M(s)
  }
}
