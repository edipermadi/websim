/**
 * The DSP and packed-SIMD instructions on core registers (ARMv7E-M and ARMv7-A). The encoder,
 * decoder, disassembler, bit view and executor all work from this one table.
 */
import type { Instr } from './decoder'
import { AsmError } from './expr'
import { operandReader, type EncodeEnv } from './operands'

/** Status bits an instruction may change. */
export interface Status { q: number; /** One bit per byte lane. */ ge: number }

/**
 * Forms, named by their operands. Letters are register fields: d destination, n and m sources,
 * a accumulator, l and h the low and high half of a 64-bit accumulator.
 */
type Form = 'dnm' | 'dmn' | 'mul' | 'mla' | 'long' | 'extend' | 'extendAdd' | 'pack' | 'sat'

interface Shape { /** Operands in source order. */ syntax: string; /** Position of each field in ARM and Thumb state. */ arm: Record<string, number>; thumb: Record<string, number> }

const three = { arm: { d: 12, n: 16, m: 0 }, thumb: { d: 8, n: 16, m: 0 } }
const SHAPES: Record<Form, Shape> = {
  dnm: { syntax: 'dnm', ...three },
  dmn: { syntax: 'dmn', ...three },
  mul: { syntax: 'dnm', arm: { d: 16, m: 8, n: 0 }, thumb: { d: 8, n: 16, m: 0 } },
  mla: { syntax: 'dnma', arm: { d: 16, a: 12, m: 8, n: 0 }, thumb: { d: 8, a: 12, n: 16, m: 0 } },
  long: { syntax: 'lhnm', arm: { h: 16, l: 12, m: 8, n: 0 }, thumb: { h: 8, l: 12, n: 16, m: 0 } },
  extend: { syntax: 'dmv', arm: { d: 12, m: 0, v: 10 }, thumb: { d: 8, m: 0, v: 4 } },
  extendAdd: { syntax: 'dnmv', arm: { ...three.arm, v: 10 }, thumb: { ...three.thumb, v: 4 } },
  // The shift amount is one 5-bit field in ARM state, and split into 3 (i) and 2 (I) bits in Thumb state.
  pack: { syntax: 'dnmi', arm: { ...three.arm, i: 7 }, thumb: { ...three.thumb, i: 12, I: 6 } },
  sat: { syntax: 'dfn', arm: { d: 12, n: 0, f: 16 }, thumb: { d: 8, n: 16, f: 0 } },
}
const fieldBits = (letter: string, arm: boolean) => (letter === 'v' || letter === 'I' ? 2 : letter === 'i' ? (arm ? 5 : 3) : 4)

export interface DspEntry {
  name: string
  form: Form
  arm: number
  thumb: number
  /** x is Rn and y is Rm (already shifted or rotated), as unsigned words; `acc` is Ra or the immediate. */
  run?: (x: number, y: number, acc: number, st: Status) => number
  /** For 64-bit accumulators. */
  runLong?: (x: number, y: number, acc: bigint) => bigint
}

export const DSP: DspEntry[] = []
const op = (name: string, form: Form, arm: number, thumb: number, run: NonNullable<DspEntry['run']>) => { DSP.push({ name, form, arm: arm >>> 0, thumb: thumb >>> 0, run }) }
const long = (name: string, arm: number, thumb: number, runLong: NonNullable<DspEntry['runLong']>) => { DSP.push({ name, form: 'long', arm: arm >>> 0, thumb: thumb >>> 0, runLong }) }

const lo = (v: number) => (v << 16) >> 16
const hi = (v: number) => v >> 16
const clamp = (v: number, min: number, max: number) => (v < min ? min : v > max ? max : v)
/** Wraps to 32 bits, recording signed overflow in Q. */
const noteQ = (v: number, st: Status) => { if (v !== (v | 0)) st.q = 1; return v }
const satQ = (v: number, st: Status) => { const r = clamp(v, -0x80000000, 0x7fffffff); if (r !== v) st.q = 1; return r }

// Parallel addition and subtraction: six flavours of six operations.
const FLAVOURS = [
  { prefix: 's', arm: 1, thumb: 0x00, signed: true, ge: true },
  { prefix: 'q', arm: 2, thumb: 0x10, signed: true, sat: true },
  { prefix: 'sh', arm: 3, thumb: 0x20, signed: true, half: true },
  { prefix: 'u', arm: 5, thumb: 0x40, signed: false, ge: true },
  { prefix: 'uq', arm: 6, thumb: 0x50, signed: false, sat: true },
  { prefix: 'uh', arm: 7, thumb: 0x60, signed: false, half: true },
] as { prefix: string; arm: number; thumb: number; signed: boolean; ge?: boolean; sat?: boolean; half?: boolean }[]
const PARALLEL = [
  { name: 'add16', arm: 0, thumb: 1, bits: 16, sub: [false, false], cross: false }, { name: 'asx', arm: 1, thumb: 2, bits: 16, sub: [true, false], cross: true },
  { name: 'sax', arm: 2, thumb: 6, bits: 16, sub: [false, true], cross: true }, { name: 'sub16', arm: 3, thumb: 5, bits: 16, sub: [true, true], cross: false },
  { name: 'add8', arm: 4, thumb: 0, bits: 8, sub: [false, false, false, false], cross: false }, { name: 'sub8', arm: 7, thumb: 4, bits: 8, sub: [true, true, true, true], cross: false },
]
for (const f of FLAVOURS) {
  for (const p of PARALLEL) {
    const { bits } = p
    const size = 2 ** bits
    const [min, max] = f.signed ? [-size / 2, size / 2 - 1] : [0, size - 1]
    const lane = (v: number, k: number) => { const u = (v >>> (bits * k)) & (size - 1); return f.signed && u > max ? u - size : u }
    op(f.prefix + p.name, 'dnm', 0x06000f10 | (f.arm << 20) | (p.arm << 5), 0xfa80f000 | (p.thumb << 20) | f.thumb, (x, y, _a, st) => {
      let res = 0
      let ge = 0
      p.sub.forEach((sub, k) => {
        const a = lane(x, k)
        const b = lane(y, p.cross ? 1 - k : k)
        let v = sub ? a - b : a + b
        // Unsigned additions report the carry; everything else reports a result of zero or more.
        if (f.ge && (f.signed || sub ? v >= 0 : v >= size)) ge |= (bits === 16 ? 3 : 1) << ((k * bits) / 8)
        if (f.sat) v = clamp(v, min, max)
        if (f.half) v >>= 1
        res |= (v & (size - 1)) << (bits * k)
      })
      if (f.ge) st.ge = ge
      return res
    })
  }
}
op('sel', 'dnm', 0x06800fb0, 0xfaa0f080, (x, y, _a, st) => {
  let mask = 0
  for (let k = 0; k < 4; k++) if (st.ge & (1 << k)) mask |= 0xff << (8 * k)
  return (x & mask) | (y & ~mask)
})

// Saturating 32-bit arithmetic. The first source is Rm.
op('qadd', 'dmn', 0x01000050, 0xfa80f080, (x, y, _a, st) => satQ((y | 0) + (x | 0), st))
op('qsub', 'dmn', 0x01200050, 0xfa80f0a0, (x, y, _a, st) => satQ((y | 0) - (x | 0), st))
op('qdadd', 'dmn', 0x01400050, 0xfa80f090, (x, y, _a, st) => satQ((y | 0) + satQ(2 * (x | 0), st), st))
op('qdsub', 'dmn', 0x01600050, 0xfa80f0b0, (x, y, _a, st) => satQ((y | 0) - satQ(2 * (x | 0), st), st))
const sat16 = (signed: boolean) => (x: number, _y: number, width: number, st: Status) => {
  const max = 2 ** (signed ? width - 1 : width) - 1
  const one = (v: number) => { const r = clamp(v, signed ? -max - 1 : 0, max); if (r !== v) st.q = 1; return r & 0xffff }
  return one(lo(x)) | (one(hi(x)) << 16)
}
op('ssat16', 'sat', 0x06a00f30, 0xf3200000, sat16(true))
op('usat16', 'sat', 0x06e00f30, 0xf3a00000, sat16(false))

// Packing and extending
op('pkhbt', 'pack', 0x06800010, 0xeac00000, (x, y) => (x & 0xffff) | (y & 0xffff0000))
op('pkhtb', 'pack', 0x06800050, 0xeac00020, (x, y) => (x & 0xffff0000) | (y & 0xffff))
const EXTENDS: [string, number, number, (x: number, y: number) => number][] = [
  ['tab16', 0x06800070, 0xfa20f080, () => 0], ['tab', 0x06a00070, 0xfa40f080, () => 0], ['tah', 0x06b00070, 0xfa00f080, () => 0],
]
for (const [suffix, arm, thumb] of EXTENDS) {
  for (const signed of [true, false]) {
    const byte = (v: number) => (signed ? (v << 24) >> 24 : v & 0xff)
    const run = suffix === 'tab16' ? (x: number, y: number) => ((x + byte(y)) & 0xffff) | (((x >>> 16) + byte(y >>> 16)) << 16)
      : suffix === 'tab' ? (x: number, y: number) => x + byte(y) : (x: number, y: number) => x + (signed ? lo(y) : y & 0xffff)
    const a = arm | (signed ? 0 : 0x400000)
    const t = thumb | (signed ? 0 : 0x100000)
    // Without a first source (Rn = 15) this is a plain extension.
    if (suffix === 'tab16') op(signed ? 'sxtb16' : 'uxtb16', 'extend', a | 0xf0000, t | 0xf0000, (_x, y) => run(0, y))
    op((signed ? 'sx' : 'ux') + suffix, 'extendAdd', a, t, run)
  }
}

// Multiplies. Forms without an accumulator come first, because they are the Ra = 15 case of the others.
const HALVES = [['b', lo], ['t', hi]] as const
HALVES.forEach(([p, first], n) => HALVES.forEach(([r, second], m) => {
  const arm = (n << 5) | (m << 6)
  const thumb = (n << 5) | (m << 4)
  op(`smul${p}${r}`, 'mul', 0x01600080 | arm, 0xfb10f000 | thumb, (x, y) => first(x) * second(y))
  op(`smla${p}${r}`, 'mla', 0x01000080 | arm, 0xfb100000 | thumb, (x, y, a, st) => noteQ(first(x) * second(y) + (a | 0), st))
  long(`smlal${p}${r}`, 0x01400080 | arm, 0xfbc00080 | thumb, (x, y, acc) => acc + BigInt(first(x) * second(y)))
}))
HALVES.forEach(([r, half], m) => {
  op(`smulw${r}`, 'mul', 0x012000a0 | (m << 6), 0xfb30f000 | (m << 4), (x, y) => Math.floor(((x | 0) * half(y)) / 65536))
  op(`smlaw${r}`, 'mla', 0x01200080 | (m << 6), 0xfb300000 | (m << 4), (x, y, a, st) => noteQ(Math.floor(((x | 0) * half(y)) / 65536) + (a | 0), st))
})
for (const x4 of [0, 1]) {
  const suffix = x4 ? 'x' : ''
  /** The two products; the X forms swap the halves of the second operand. */
  const dual = (x: number, y: number, sign: number) => lo(x) * (x4 ? hi(y) : lo(y)) + sign * hi(x) * (x4 ? lo(y) : hi(y))
  const A = x4 << 5
  const T = x4 << 4
  op(`smuad${suffix}`, 'mul', 0x0700f010 | A, 0xfb20f000 | T, (x, y, _a, st) => noteQ(dual(x, y, 1), st))
  op(`smlad${suffix}`, 'mla', 0x07000010 | A, 0xfb200000 | T, (x, y, a, st) => noteQ(dual(x, y, 1) + (a | 0), st))
  op(`smusd${suffix}`, 'mul', 0x0700f050 | A, 0xfb40f000 | T, (x, y) => dual(x, y, -1))
  op(`smlsd${suffix}`, 'mla', 0x07000050 | A, 0xfb400000 | T, (x, y, a, st) => noteQ(dual(x, y, -1) + (a | 0), st))
  long(`smlald${suffix}`, 0x07400010 | A, 0xfbc000c0 | T, (x, y, acc) => acc + BigInt(dual(x, y, 1)))
  long(`smlsld${suffix}`, 0x07400050 | A, 0xfbd000c0 | T, (x, y, acc) => acc + BigInt(dual(x, y, -1)))
  // The most significant word of a 64-bit product; the R forms round.
  const r = x4 ? 'r' : ''
  const top = (v: bigint) => Number(BigInt.asIntN(32, (v + (x4 ? 0x80000000n : 0n)) >> 32n))
  const product = (x: number, y: number) => BigInt(x | 0) * BigInt(y | 0)
  op(`smmul${r}`, 'mul', 0x0750f010 | A, 0xfb50f000 | T, (x, y) => top(product(x, y)))
  op(`smmla${r}`, 'mla', 0x07500010 | A, 0xfb500000 | T, (x, y, a) => top((BigInt(a) << 32n) + product(x, y)))
  op(`smmls${r}`, 'mla', 0x075000d0 | A, 0xfb600000 | T, (x, y, a) => top((BigInt(a) << 32n) - product(x, y)))
}
const difference = (x: number, y: number) => [0, 8, 16, 24].reduce((sum, k) => sum + Math.abs(((x >>> k) & 0xff) - ((y >>> k) & 0xff)), 0)
op('usad8', 'mul', 0x0780f010, 0xfb70f000, difference)
op('usada8', 'mla', 0x07800010, 0xfb700000, (x, y, a) => difference(x, y) + a)
long('umaal', 0x00400090, 0xfbe00060, (x, y, acc) => BigInt(x) * BigInt(y) + (acc >> 32n) + (acc & 0xffffffffn))

export const DSP_BASES = DSP.map((e) => e.name)
export const dspByName = new Map(DSP.map((e) => [e.name, e]))

/** Bits that identify the instruction, without the condition in ARM state. */
const maskOf = (e: DspEntry, arm: boolean): number => {
  const at = SHAPES[e.form][arm ? 'arm' : 'thumb']
  let mask = arm ? 0x0fffffff : 0xffffffff
  for (const [letter, pos] of Object.entries(at)) mask &= ~((2 ** fieldBits(letter, arm) - 1) << pos)
  return mask >>> 0
}
const TABLES = [false, true].map((arm) => DSP.map((e) => ({ e, mask: maskOf(e, arm), value: arm ? e.arm : e.thumb })))

export function decodeDsp(w: number, arm: boolean, make: (op: string, f: Partial<Instr>) => Instr): Instr | null {
  const hit = TABLES[arm ? 1 : 0].find((t) => (w & t.mask) >>> 0 === t.value)
  if (!hit) return null
  const { e } = hit
  const at = SHAPES[e.form][arm ? 'arm' : 'thumb']
  const get = (letter: string) => (letter in at ? (w >>> at[letter]) & (2 ** fieldBits(letter, arm) - 1) : -1)
  const f: Partial<Instr> = { dsp: e, rd: get(e.form === 'long' ? 'l' : 'd'), rn: get('n'), rm: get('m'), ra: get(e.form === 'long' ? 'h' : 'a') }
  // Using pc is unpredictable everywhere here; Thumb also excludes sp.
  if ([f.rd, f.rn, f.rm, f.ra].some((r) => r === 15 || (!arm && r === 13)) || (e.form === 'long' && f.rd === f.ra)) return null
  if ('v' in at) { f.shift = 3; f.shiftAmount = 8 * get('v') }
  if ('f' in at) f.width = get('f') + (e.name === 'ssat16' ? 1 : 0)
  if ('i' in at) {
    const n = arm ? get('i') : (get('i') << 2) | get('I')
    const tb = e.name === 'pkhtb'
    f.shift = tb ? 2 : 0
    f.shiftAmount = tb ? n || 32 : n
  }
  return make(e.name, f)
}

export function encodeDsp(e: DspEntry, ops: string[], env: EncodeEnv, arm: boolean): number {
  const fail = (msg: string): never => { throw new AsmError(msg) }
  if (!env.dsp) fail(`The Cortex-M3 has no DSP instructions such as "${e.name}"; use .cpu cortex-m4, or a Cortex-A`)
  let { syntax } = SHAPES[e.form]
  // The destination may be left out when it is also the first source.
  if (syntax === 'dnm' && ops.length === 2) ops = [ops[0], ...ops]
  const { reg, imm, shiftOf, count } = operandReader(e.name, ops, env)
  const optional = /[vi]$/.test(syntax)
  count(...(optional ? [syntax.length - 1, syntax.length] : [syntax.length]))
  const sh = shiftOf(optional ? ops[syntax.length - 1] : undefined)
  if (e.name === 'pkhtb' && sh.type === 0 && sh.amount === 0) {
    // Without a shift the two forms are each other's mirror image.
    e = dspByName.get('pkhbt')!
    syntax = 'dmni'
  }
  const at = SHAPES[e.form][arm ? 'arm' : 'thumb']
  let word = arm ? e.arm : e.thumb
  const regs: Record<string, number> = {}
  ;[...syntax].forEach((letter, k) => {
    if (letter === 'v') {
      if (sh.reg >= 0 || sh.amount % 8 || (sh.amount && sh.type !== 3)) fail('Rotation must be ror #8, #16 or #24')
      word |= (sh.amount / 8) << at.v
    } else if (letter === 'i') {
      const tb = e.name === 'pkhtb'
      if (sh.reg >= 0 || sh.type !== (tb ? 2 : 0)) fail(`"${e.name}" can only shift by ${tb ? 'asr #1 to #32' : 'lsl #0 to #31'}`)
      word |= arm ? sh.amount << at.i : ((sh.amount >> 2) << at.i) | ((sh.amount & 3) << at.I)
    } else if (letter === 'f') word |= (e.name === 'ssat16' ? imm(k, 1, 16, 'Width') - 1 : imm(k, 0, 15, 'Width')) << at.f
    else {
      const r = reg(k)
      if (r === 15 || (!arm && r === 13)) fail(`${arm ? 'pc' : 'sp and pc'} cannot be used with "${e.name}"`)
      regs[letter] = r
      word |= r << at[letter]
    }
  })
  if (e.form === 'long' && regs.l === regs.h) fail('RdLo and RdHi must be different registers')
  return word >>> 0
}

export function dspOperands(i: Instr, R: (n: number) => string): string[] {
  const e = i.dsp!
  const shift = i.shiftAmount ? [`${['lsl', 'lsr', 'asr', 'ror'][i.shift]} #${i.shiftAmount}`] : []
  const map: Record<string, string[]> = { d: [R(i.rd)], l: [R(i.rd)], h: [R(i.ra)], a: [R(i.ra)], n: [R(i.rn)], m: [R(i.rm)], f: [`#${i.width}`], v: shift, i: shift }
  return [...SHAPES[e.form].syntax].flatMap((c) => map[c])
}

/** Layout strings for the bit view, in the notation of fields.ts. */
export function dspLayouts(arm: boolean): string {
  const text = (e: DspEntry, fixedN: boolean) => {
    const bits = [...(arm ? e.arm : e.thumb).toString(2).padStart(32, '0')]
    for (const [letter, pos] of Object.entries(SHAPES[e.form][arm ? 'arm' : 'thumb'])) {
      const n = fieldBits(letter, arm)
      for (let k = 0; k < n; k++) bits[31 - pos - k] = fixedN && letter === 'n' ? '1' : letter.toLowerCase()
    }
    if (arm) bits.fill('c', 0, 4)
    return bits.join('')
  }
  // Extensions without a first source have Rn = 15.
  return DSP.flatMap((e) => (e.form === 'extendAdd' ? [text(e, true), text(e, false)] : [text(e, false)])).join('\n') + '\n'
}
