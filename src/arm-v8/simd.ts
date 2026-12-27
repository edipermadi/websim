/**
 * Floating-point and Advanced SIMD (NEON) instructions of ARMv8.0-A, with those for AES and SHA, and half precision and dot products from ARMv8.2, as a table of forms. A form is
 * one name with one choice of operand types, such as `fadd v0.4s, v1.4s, v2.4s`. The same table
 * drives the assembler, the decoder and the disassembler.
 */
import { AsmError, splitOperands } from '../core/expr'
import { encodeFpImm, expandFpImm } from '../core/vfp'
import { CONDS, regName } from './names'

/** What the assembler offers to operands: the value of a constant expression. */
export interface Numbers { number(text: string): bigint }

export interface Operand {
  /** The bits of the instruction that this operand decides. */
  mask: number
  /** Those bits for a text, or null when the text is another kind of operand. The text is undefined past the last operand. */
  put(text: string | undefined, env: Numbers): number | null
  /** The text; '' when it is left out, or null when the bits have another meaning. */
  get(raw: number): string | null
}

/** How the lanes of the operands belong together. */
export type Shape =
  | 'same' | 'pair' | 'long' | 'wide' | 'narrow' | 'one' | 'onelong' | 'onenarrow' | 'addlp' | 'across' | 'reduce' | 'elem' | 'elemlong'
  | 'shift' | 'shiftlong' | 'shiftnarrow' | 'fixed' | 'fma' | 'fcmp' | 'fccmp' | 'fcsel' | 'fcvt' | 'fimm' | 'togp' | 'fromgp' | 'elemgp' | 'dupelem' | 'dupgp' | 'inselem' | 'insgp'
  | 'rev' | 'permute' | 'ext' | 'table' | 'imm' | 'multi' | 'single' | 'replicate' | 'crypto' | 'dot' | 'dotelem'

export interface Form {
  name: string
  /** The real instruction, when the name is an alias. */
  op: string
  shape: Shape
  layout: Layout
  match: number
  mask: number
  operands: Operand[]
  /** Size of an element. When sizes differ, the narrow one. */
  bits: number
  q: boolean
  scalar: boolean
  /** Registers in a list, or the other size of a conversion. */
  count: number
}

/** `name:width` is a field; digits are fixed in the whole class. */
export const LAYOUTS = {
  fp1: '00011110 type:2 1 opcode:6 10000 Rn:5 Rd:5',
  fp2: '00011110 type:2 1 Rm:5 opcode:4 10 Rn:5 Rd:5',
  fp3: '00011111 type:2 o1:1 Rm:5 o0:1 Ra:5 Rn:5 Rd:5',
  fpcmp: '00011110 type:2 1 Rm:5 001000 Rn:5 opc:2 000',
  fpccmp: '00011110 type:2 1 Rm:5 cond:4 01 Rn:5 op:1 nzcv:4',
  fpcsel: '00011110 type:2 1 Rm:5 cond:4 11 Rn:5 Rd:5',
  fpimm: '00011110 type:2 1 imm8:8 10000000 Rd:5',
  fpint: 'sf:1 0011110 type:2 1 rmode:2 opcode:3 000000 Rn:5 Rd:5',
  fpfix: 'sf:1 0011110 type:2 0 rmode:2 opcode:3 scale:6 Rn:5 Rd:5',
  same: '0 Q:1 U:1 scalar:1 1110 size:2 1 Rm:5 opcode:5 1 Rn:5 Rd:5',
  half3: '0 Q:1 U:1 scalar:1 1110 a:1 10 Rm:5 00 opcode:3 1 Rn:5 Rd:5',
  half2: '0 Q:1 U:1 scalar:1 1110 a:1 111100 opcode:5 10 Rn:5 Rd:5',
  dot: '0 Q:1 U:1 01110 size:2 0 Rm:5 1 opcode:4 1 Rn:5 Rd:5',
  diff: '0 Q:1 U:1 scalar:1 1110 size:2 1 Rm:5 opcode:4 00 Rn:5 Rd:5',
  misc: '0 Q:1 U:1 scalar:1 1110 size:2 10000 opcode:5 10 Rn:5 Rd:5',
  across: '0 Q:1 U:1 scalar:1 1110 size:2 11000 opcode:5 10 Rn:5 Rd:5',
  aes: '01001110 size:2 10100 opcode:5 10 Rn:5 Rd:5',
  sha3: '01011110 size:2 0 Rm:5 0 opcode:3 00 Rn:5 Rd:5',
  sha2: '01011110 size:2 10100 opcode:5 10 Rn:5 Rd:5',
  copy: '0 Q:1 op:1 scalar:1 1110000 imm5:5 0 imm4:4 1 Rn:5 Rd:5',
  permute: '0 Q:1 001110 size:2 0 Rm:5 0 opcode:3 10 Rn:5 Rd:5',
  ext: '0 Q:1 101110000 Rm:5 0 imm4:4 0 Rn:5 Rd:5',
  table: '0 Q:1 001110000 Rm:5 0 len:2 op:1 00 Rn:5 Rd:5',
  imm: '0 Q:1 op:1 0111100000 abc:3 cmode:4 01 defgh:5 Rd:5',
  immhalf: '0 Q:1 op:1 0111100000 abc:3 cmode:4 11 defgh:5 Rd:5',
  shift: '0 Q:1 U:1 scalar:1 11110 immh:4 immb:3 opcode:5 1 Rn:5 Rd:5',
  elem: '0 Q:1 U:1 scalar:1 1111 size:2 L:1 M:1 Rm:4 opcode:4 H:1 0 Rn:5 Rd:5',
  multi: '0 Q:1 0011000 L:1 000000 opcode:4 size:2 Rn:5 Rt:5',
  multipost: '0 Q:1 0011001 L:1 0 Rm:5 opcode:4 size:2 Rn:5 Rt:5',
  single: '0 Q:1 0011010 L:1 R:1 00000 opcode:3 S:1 size:2 Rn:5 Rt:5',
  singlepost: '0 Q:1 0011011 L:1 R:1 Rm:5 opcode:3 S:1 size:2 Rn:5 Rt:5',
}
export type Layout = keyof typeof LAYOUTS

const LETTER: Record<number, string> = { 8: 'b', 16: 'h', 32: 's', 64: 'd', 128: 'q' }
const log = (bits: number) => 28 - Math.clz32(bits)
const arrangement = (bits: number, q: boolean) => (q ? 128 : 64) / bits + LETTER[bits]
const field = (raw: number, low: number, width: number) => (raw >>> low) & (2 ** width - 1)
const at = (width: number, low: number) => ((2 ** width - 1) << low) >>> 0

// ---- operands ---------------------------------------------------------------

/** A scalar register such as d0. */
export function scalarRegister(text: string): { n: number; bits: number } | null {
  const m = /^([bhsdq])(\d|[12]\d|3[01])$/i.exec(text)
  return m && { n: +m[2], bits: 8 << 'bhsdq'.indexOf(m[1].toLowerCase()) }
}
/** Whether an operand belongs to a floating-point or vector instruction. */
export const isVectorOperand = (text: string) => /^(v\d+\s*\.|\{)/i.test(text) || scalarRegister(text) !== null

const S = (low: number, bits: number): Operand => ({
  mask: at(5, low),
  put: (t) => { const r = scalarRegister(t ?? ''); return r && r.bits === bits ? r.n << low : null },
  get: (raw) => LETTER[bits] + field(raw, low, 5),
})
const vector = (text: string | undefined, type: string): number | null => {
  const m = /^v(\d|[12]\d|3[01])\s*\.\s*(\w+)$/i.exec(text ?? '')
  return m && m[2].toLowerCase() === type ? +m[1] : null
}
const V = (low: number, type: string): Operand => ({
  mask: at(5, low),
  put: (t) => { const n = vector(t, type); return n === null ? null : n << low },
  get: (raw) => `v${field(raw, low, 5)}.${type}`,
})
/** One register in both source fields, for mov. */
const V2 = (type: string): Operand => ({
  mask: at(5, 5) | at(5, 16),
  put: (t) => { const n = vector(t, type); return n === null ? null : (n << 5) | (n << 16) },
  get: (raw) => (field(raw, 5, 5) === field(raw, 16, 5) ? `v${field(raw, 5, 5)}.${type}` : null),
})
const X = (low: number, sf: boolean, zero = true): Operand => ({
  mask: at(5, low),
  put: (t) => {
    const m = /^([xw])(\d|[12]\d|30|zr)$/i.exec((t ?? '').replace(/^lr$/i, 'x30').replace(/^fp$/i, 'x29'))
    if (!m || (m[1].toLowerCase() === 'x') !== sf || (!zero && m[2].length === 2 && /z/i.test(m[2]))) return null
    return (/z/i.test(m[2]) ? 31 : +m[2]) << low
  },
  get: (raw) => (!zero && field(raw, low, 5) === 31 ? null : regName(field(raw, low, 5), sf)),
})
/** A constant with a fixed value, such as the 0 of a comparison. */
const literal = (value: number, text = `#${value}`): Operand => ({
  mask: 0,
  put: (t, env) => {
    if (t === undefined || !/^#?[-+.\d(]/.test(t)) return null
    const v = /^#?[-+]?\d*\.\d*$/.test(t) && text.includes('.') ? Number(t.replace('#', '')) : Number(env.number(t))
    if (v !== value) throw new AsmError(`The constant can only be ${text} here`)
    return 0
  },
  get: () => text,
})
const constant = (mask: number, min: number, max: number, encode: (v: number) => number, decode: (raw: number) => number | null, what = 'The constant'): Operand => ({
  mask,
  put: (t, env) => {
    if (t === undefined || !t || isVectorOperand(t) || /^[xw](\d+|zr)$/i.test(t) || t[0] === '[') return null
    const v = env.number(t)
    if (v < BigInt(min) || v > BigInt(max)) throw new AsmError(`${what} is ${v}, but goes from ${min} to ${max} here`)
    return encode(Number(v))
  },
  get: (raw) => { const v = decode(raw); return v === null ? null : `#${v}` },
})
const right = (bits: number) => constant((bits - 1) << 16, 1, bits, (v) => (2 * bits - v - bits) << 16, (raw) => bits - (field(raw, 16, 7) & (bits - 1)), 'The distance')
const left = (bits: number) => constant((bits - 1) << 16, 0, bits - 1, (v) => v << 16, (raw) => field(raw, 16, 7) & (bits - 1), 'The distance')
const COND: Operand = {
  mask: at(4, 12),
  put: (t) => { const c = (t ?? '').toLowerCase(); const n = c === 'hs' ? 2 : c === 'lo' ? 3 : CONDS.indexOf(c as (typeof CONDS)[number]); return n < 0 ? null : n << 12 },
  get: (raw) => CONDS[field(raw, 12, 4)],
}
/** An element such as v1.s[2]; `encode` places the index. */
const element = (low: number, width: number, bits: number, mask: number, encode: (k: number) => number, decode: (raw: number) => number): Operand => ({
  mask: at(width, low) | mask,
  put: (t, env) => {
    const m = /^v(\d+)\s*\.\s*([bhsd])\s*\[(.+)\]$/i.exec(t ?? '')
    if (!m || m[2].toLowerCase() !== LETTER[bits] || +m[1] > 31) return null
    if (+m[1] >= 2 ** width) throw new AsmError(`Only v0 to v15 can be used with an element of 16 bits here, not v${m[1]}`)
    const k = env.number(m[3])
    if (k < 0n || k >= BigInt(128 / bits)) throw new AsmError(`The index is ${k}, but goes from 0 to ${128 / bits - 1} here`)
    return ((+m[1] << low) | encode(Number(k))) >>> 0
  },
  get: (raw) => `v${field(raw, low, width)}.${LETTER[bits]}[${decode(raw)}]`,
})
/** The index and size as in imm5. */
const E5 = (low: number, bits: number) => element(low, 5, bits, at(4 - log(bits), 17 + log(bits)), (k) => k << (17 + log(bits)), (raw) => field(raw, 17 + log(bits), 4 - log(bits)))
const E4 = (low: number, bits: number) => element(low, 5, bits, at(4 - log(bits), 11 + log(bits)), (k) => k << (11 + log(bits)), (raw) => field(raw, 11 + log(bits), 4 - log(bits)))
/** The last operand of the forms with one element. */
const EM = (bits: number) => bits === 16 ? element(16, 4, 16, at(2, 20) | at(1, 11), (k) => ((k & 3) << 20) | ((k >> 2) << 11), (raw) => (field(raw, 11, 1) << 2) | field(raw, 20, 2))
  : bits === 32 ? element(16, 5, 32, at(1, 21) | at(1, 11), (k) => ((k & 1) << 21) | ((k >> 1) << 11), (raw) => (field(raw, 11, 1) << 1) | field(raw, 21, 1))
    : element(16, 5, 64, at(1, 11), (k) => k << 11, (raw) => field(raw, 11, 1))

function registers(text: string | undefined, count: number): { first: number; type: string; index?: string } | null {
  const m = /^\{(.*)\}\s*(?:\[(.*)\])?$/s.exec(text ?? '')
  if (!m) return null
  const range = m[1].split('-')
  const names = (range.length === 2 ? range : splitOperands(m[1])).map((t) => /^v(\d|[12]\d|3[01])\s*\.\s*(\w+)$/i.exec(t.trim()))
  if (!names.length || names.some((n) => !n || n[2].toLowerCase() !== names[0]![2].toLowerCase())) return null
  const n = names.map((x) => +x![1])
  const length = range.length === 2 ? ((n[1] - n[0]) & 31) + 1 : n.length
  if (length !== count) return null
  if (range.length !== 2 && n.some((v, k) => v !== ((n[0] + k) & 31))) throw new AsmError('The registers of a list must follow one another, such as {v0.4s, v1.4s}')
  return { first: n[0], type: names[0]![2].toLowerCase(), index: m[2] }
}
const listText = (first: number, count: number, type: string) => (count === 1 ? `{v${first}.${type}}` : `{v${first}.${type}-v${(first + count - 1) & 31}.${type}}`)
const LIST = (low: number, count: number, type: string): Operand => ({
  mask: at(5, low),
  put: (t) => { const l = registers(t, count); return l && l.type === type && l.index === undefined ? l.first << low : null },
  get: (raw) => listText(field(raw, low, 5), count, type),
})
/** Registers of which one element is used. The index lies in Q, S and size. */
const LISTE = (count: number, bits: number): Operand => {
  const s = log(bits)
  const pack = (k: number) => (((k << s) & 8) << 27) | (((k << s) & 7) << 10)
  return {
    mask: (at(5, 0) | pack(128 / bits - 1)) >>> 0,
    put: (t, env) => {
      const l = registers(t, count)
      if (!l || l.type !== LETTER[bits] || l.index === undefined) return null
      const k = env.number(l.index)
      if (k < 0n || k >= BigInt(128 / bits)) throw new AsmError(`The index is ${k}, but goes from 0 to ${128 / bits - 1} here`)
      return (l.first | pack(Number(k))) >>> 0
    },
    get: (raw) => `${listText(field(raw, 0, 5), count, LETTER[bits])}[${indexOf(raw, bits)}]`,
  }
}
/** Element number of a load or store of single elements. */
export const indexOf = (raw: number, bits: number) => ((field(raw, 30, 1) << 3) | field(raw, 10, 3)) >> log(bits)
const BASE: Operand = {
  mask: at(5, 5),
  put: (t) => {
    const m = /^\[(.*)\]\s*(!?)$/s.exec(t ?? '')
    if (!m) return null
    const [name, offset] = splitOperands(m[1])
    const r = /^(?:x(\d|[12]\d|30)|sp|lr|fp)$/i.exec(name ?? '')
    if (!r) throw new AsmError(`An address starts with an x register or sp, not "${name ?? ''}"`)
    if (m[2] || offset) throw new AsmError('This instruction takes an address without an offset, such as [x0]. To move on afterwards, write [x0], #size or [x0], x1')
    return (r[1] ? +r[1] : /lr/i.test(name) ? 30 : /fp/i.test(name) ? 29 : 31) << 5
  },
  get: (raw) => `[${regName(field(raw, 5, 5), true, true)}]`,
}
/** The 8 bits of a vector constant, spread over two fields. */
const spread = (v: number) => ((v >> 5) << 16) | ((v & 31) << 5)
export const imm8Of = (raw: number) => (field(raw, 16, 3) << 5) | field(raw, 5, 5)
const IMM8 = constant(at(3, 16) | at(5, 5), -128, 255, (v) => spread(v & 255), imm8Of)
const FPIMM = (bits: number, place: (v: number) => number, mask: number, get: (raw: number) => number): Operand => ({
  mask,
  put: (t, env) => {
    if (t === undefined || !/^#?[-+.\d(]/.test(t)) return null
    const s = t.replace(/^#\s*/, '')
    const pattern = /^0x[\da-f]+$/i.test(s)
    const value = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s) ? Number(s) : pattern ? fromPattern(BigInt(s), bits) : Number(env.number(t))
    const v = encodeFpImm(value)
    if (v === null || Object.is(value, -0)) {
      throw new AsmError(value === 0 ? `fmov has no constant 0. Use movi d0, #0, or fmov ${bits === 64 ? 'd0, xzr' : bits === 32 ? 's0, wzr' : 'h0, wzr'}` : `fmov cannot encode ${s}. It takes n/16 * 2^r with n from 16 to 31 and r from -3 to 4, such as 0.5, 1, 2.5 or 31. Put others in memory with .${bits === 64 ? 'double' : bits === 32 ? 'float' : 'float16'} and use ldr`)
    }
    return place(v)
  },
  get: (raw) => `#${expandFpImm(get(raw)).toFixed(18).replace(/(\.\d+?)0+$/, '$1')}`,
})
const view = new DataView(new ArrayBuffer(8))
/** The number that a bit pattern stands for, which GNU as allows in place of a decimal number. */
function fromPattern(v: bigint, bits: number): number {
  if (bits === 64) { view.setBigUint64(0, BigInt.asUintN(64, v)); return view.getFloat64(0) }
  view.setUint32(0, Number(BigInt.asUintN(32, v)))
  return view.getFloat32(0)
}
/** A shift such as `lsl #8` behind a constant; it may be left out when 0 is among the amounts. */
const SHIFTED = (name: string, amounts: number[]): Operand => ({
  mask: at(Math.log2(amounts.length), name === 'msl' ? 12 : 13),
  put: (t, env) => {
    if (t === undefined) return amounts[0] ? null : 0
    const m = /^([a-z]+)\s*(.+)$/i.exec(t)
    if (!m || m[1].toLowerCase() !== name) return null
    const k = amounts.indexOf(Number(env.number(m[2])))
    if (k < 0) throw new AsmError(`The shift can only be ${name} by ${amounts.join(', ')} here`)
    return k << (name === 'msl' ? 12 : 13)
  },
  get: (raw) => { const n = amounts[field(raw, name === 'msl' ? 12 : 13, Math.log2(amounts.length))]; return n ? `${name} #${n}` : '' },
})
/** A constant of 64 bits in which every byte is 0 or 255. */
export const expandBytes = (imm8: number) => { let v = 0n; for (let k = 7; k >= 0; k--) v = (v << 8n) | ((imm8 >> k) & 1 ? 0xffn : 0n); return v }
const BYTES: Operand = {
  mask: IMM8.mask,
  put: (t, env) => {
    if (t === undefined || isVectorOperand(t)) return null
    const v = BigInt.asUintN(64, env.number(t))
    let imm = 0
    for (let k = 0; k < 8; k++) if ((v >> BigInt(8 * k)) & 1n) imm |= 1 << k
    if (expandBytes(imm) !== v) throw new AsmError('For 64-bit elements, every byte of the constant must be 0 or 0xff')
    return spread(imm)
  },
  get: (raw) => `#0x${expandBytes(imm8Of(raw)).toString(16)}`,
}

// ---- the table ----------------------------------------------------------------

export const FORMS: Form[] = []
interface More { op?: string; bits?: number; q?: boolean; scalar?: boolean; count?: number }
function form(name: string, shape: Shape, layout: Layout, match: number, operands: Operand[], more: More = {}): void {
  const mask = ~operands.reduce((m, o) => m | o.mask, 0) >>> 0
  FORMS.push({ name, op: more.op ?? name, shape, layout, match: match >>> 0, mask, operands, bits: more.bits ?? 64, q: more.q ?? false, scalar: more.scalar ?? false, count: more.count ?? 0 })
}
/** Element sizes for an instruction: 1d exists only where it is asked for. */
type Arrangement = [bits: number, q: boolean]
const vectors = (sizes: string): Arrangement[] => [...sizes].flatMap((c): Arrangement[] => { const bits = 8 << 'bhsd'.indexOf(c); return c === 'd' ? [[64, true]] : [[bits, false], [bits, true]] })
const scalars = (sizes: string) => [...sizes].map((c) => 8 << 'bhsd'.indexOf(c))
const head = (q: boolean, u: number, bits: number) => ((q ? 0x40000000 : 0) | (u << 29) | (log(bits) << 22)) >>> 0
const T = arrangement

// Floating point with scalar registers.
for (const [type, bits] of [[3, 16], [0, 32], [1, 64]]) {
  const t = type << 22
  const R = (low: number) => S(low, bits)
  const more = { bits, scalar: true };
  ['fmov', 'fabs', 'fneg', 'fsqrt'].forEach((n, k) => form(n, 'one', 'fp1', 0x1e204000 | t | (k << 15), [R(0), R(5)], more));
  ['frintn', 'frintp', 'frintm', 'frintz', 'frinta', '', 'frintx', 'frinti'].forEach((n, k) => { if (n) form(n, 'one', 'fp1', 0x1e244000 | t | (k << 15), [R(0), R(5)], more) });
  ['fmul', 'fdiv', 'fadd', 'fsub', 'fmax', 'fmin', 'fmaxnm', 'fminnm', 'fnmul'].forEach((n, k) => form(n, 'same', 'fp2', 0x1e200800 | t | (k << 12), [R(0), R(5), R(16)], more));
  ['fmadd', 'fmsub', 'fnmadd', 'fnmsub'].forEach((n, k) => form(n, 'fma', 'fp3', 0x1f000000 | t | ((k >> 1) << 21) | ((k & 1) << 15), [R(0), R(5), R(16), R(10)], more));
  ['fcmp', 'fcmpe'].forEach((n, k) => {
    form(n, 'fcmp', 'fpcmp', 0x1e202000 | t | (k << 4), [R(5), R(16)], more)
    form(n, 'fcmp', 'fpcmp', 0x1e202008 | t | (k << 4), [R(5), literal(0, '#0.0')], { ...more, count: 1 })
    form(`fc${n.slice(1)}`, 'fccmp', 'fpccmp', 0x1e200400 | t | (k << 4), [R(5), R(16), constant(15, 0, 15, (v) => v, (raw) => raw & 15, 'The value for the flags'), COND], more)
  })
  form('fcsel', 'fcsel', 'fpcsel', 0x1e200c00 | t, [R(0), R(5), R(16), COND], more)
  form('fmov', 'fimm', 'fpimm', 0x1e201000 | t, [R(0), FPIMM(bits, (v) => v << 13, at(8, 13), (raw) => field(raw, 13, 8))], more)
  for (const sf of [false, true]) {
    const h = (sf ? 0x9e200000 : 0x1e200000) | t
    const m = { bits, scalar: true, count: sf ? 64 : 32 };
    [['n', 0], ['p', 1], ['m', 2], ['z', 3], ['a', 0]].forEach(([l, mode], k) => ['s', 'u'].forEach((s, u) => form(`fcvt${l}${s}`, 'togp', 'fpint', h | (+mode << 19) | ((k === 4 ? 4 : 0) + u) << 16, [X(0, sf), R(5)], m)));
    ['scvtf', 'ucvtf'].forEach((n, u) => form(n, 'fromgp', 'fpint', h | ((2 + u) << 16), [R(0), X(5, sf)], m))
    if (bits === 16 || sf === (bits === 64)) { form('fmov', 'togp', 'fpint', h | 0x60000, [X(0, sf), R(5)], m); form('fmov', 'fromgp', 'fpint', h | 0x70000, [R(0), X(5, sf)], m) }
    const fraction = constant(at(sf ? 6 : 5, 10), 1, sf ? 64 : 32, (v) => ((64 - v) & (sf ? 63 : 31)) << 10, (raw) => 64 - field(raw, 10, 6), 'The number of fraction bits')
    const fixed = (h & ~0x200000) | (sf ? 0 : 0x8000);
    ['scvtf', 'ucvtf'].forEach((n, u) => form(n, 'fromgp', 'fpfix', fixed | ((2 + u) << 16), [R(0), X(5, sf), fraction], m));
    ['fcvtzs', 'fcvtzu'].forEach((n, u) => form(n, 'togp', 'fpfix', fixed | 0x180000 | (u << 16), [X(0, sf), R(5), fraction], m))
  }
}
const TOP = (low: number) => element(low, 5, 64, 0, () => 0, () => 1)
/** v0.d[1] is the only element here. */
const top = (low: number): Operand => ({ ...TOP(low), put: (t, env) => { const r = TOP(low).put(t, env); if (r !== null && !/\[\s*1\s*\]$/.test(t!)) throw new AsmError('Only element 1 can be used here'); return r } })
form('fmov', 'elemgp', 'fpint', 0x9eae0000, [X(0, true), top(5)], { count: 1 })
form('fmov', 'insgp', 'fpint', 0x9eaf0000, [top(0), X(5, true)], { count: 1 })
for (const [to, from, bits] of [[32, 64, 0x1e624000], [32, 16, 0x1ee24000], [64, 32, 0x1e22c000], [64, 16, 0x1ee2c000], [16, 32, 0x1e23c000], [16, 64, 0x1e63c000]]) form('fcvt', 'fcvt', 'fp1', bits, [S(0, to), S(5, from)], { bits: from, count: to, scalar: true })

// Three registers with elements of the same size.
function same(name: string, u: number, opcode: number, sizes: string, single = '', shape: Shape = 'same'): void {
  for (const [bits, q] of vectors(sizes)) form(name, shape, 'same', 0x0e200400 | head(q, u, bits) | (opcode << 11), [0, 5, 16].map((l) => V(l, T(bits, q))), { bits, q })
  for (const bits of scalars(single)) form(name, 'same', 'same', 0x5e200400 | head(false, u, bits) | (opcode << 11), [0, 5, 16].map((l) => S(l, bits)), { bits, scalar: true })
}
const INTEGER: [number, string, string, string, string?][] = [
  [0, 'shadd', 'uhadd', 'bhs'], [1, 'sqadd', 'uqadd', 'bhsd', 'bhsd'], [2, 'srhadd', 'urhadd', 'bhs'], [4, 'shsub', 'uhsub', 'bhs'], [5, 'sqsub', 'uqsub', 'bhsd', 'bhsd'], [6, 'cmgt', 'cmhi', 'bhsd', 'd'], [7, 'cmge', 'cmhs', 'bhsd', 'd'],
  [8, 'sshl', 'ushl', 'bhsd', 'd'], [9, 'sqshl', 'uqshl', 'bhsd', 'bhsd'], [10, 'srshl', 'urshl', 'bhsd', 'd'], [11, 'sqrshl', 'uqrshl', 'bhsd', 'bhsd'], [12, 'smax', 'umax', 'bhs'], [13, 'smin', 'umin', 'bhs'], [14, 'sabd', 'uabd', 'bhs'], [15, 'saba', 'uaba', 'bhs'],
  [16, 'add', 'sub', 'bhsd', 'd'], [17, 'cmtst', 'cmeq', 'bhsd', 'd'], [18, 'mla', 'mls', 'bhs'], [22, 'sqdmulh', 'sqrdmulh', 'hs', 'hs'],
]
for (const [opcode, a, b, sizes, single] of INTEGER) [a, b].forEach((n, u) => same(n, u, opcode, sizes, single))
same('mul', 0, 19, 'bhs')
same('pmul', 1, 19, 'b');
[['smaxp', 'umaxp'], ['sminp', 'uminp']].forEach((names, k) => names.forEach((n, u) => same(n, u, 20 + k, 'bhs', '', 'pair')))
same('addp', 0, 23, 'bhsd', '', 'pair')
for (const q of [false, true]) form('mov', 'one', 'same', 0x0ea01c00 | head(q, 0, 8), [V(0, T(8, q)), V2(T(8, q))], { op: 'orr', bits: 8, q });
[['and', 'bic', 'orr', 'orn'], ['eor', 'bsl', 'bit', 'bif']].forEach((names, u) => names.forEach((n, size) => {
  for (const q of [false, true]) form(n, 'same', 'same', 0x0e201c00 | head(q, u, 8) | (size << 22), [0, 5, 16].map((l) => V(l, T(8, q))), { bits: 8, q })
}))
function float(name: string, u: number, a: number, opcode: number, single = false, shape: Shape = 'same'): void {
  for (const [bits, q] of vectors('sd')) form(name, shape, 'same', 0x0e200400 | (q ? 0x40000000 : 0) | (u << 29) | (a << 23) | ((bits === 64 ? 1 : 0) << 22) | (opcode << 11), [0, 5, 16].map((l) => V(l, T(bits, q))), { bits, q })
  if (single) for (const bits of [32, 64]) form(name, 'same', 'same', 0x5e200400 | (u << 29) | (a << 23) | ((bits === 64 ? 1 : 0) << 22) | (opcode << 11), [0, 5, 16].map((l) => S(l, bits)), { bits, scalar: true })
  const half = (u << 29) | (a << 23) | ((opcode & 7) << 11)
  for (const q of [false, true]) form(name, shape, 'half3', 0x0e400400 | half | (q ? 0x40000000 : 0), [0, 5, 16].map((l) => V(l, T(16, q))), { bits: 16, q })
  if (single) form(name, 'same', 'half3', 0x5e400400 | half, [0, 5, 16].map((l) => S(l, 16)), { bits: 16, scalar: true })
}
const FLOAT: [string, number, number, number, boolean?, Shape?][] = [
  ['fmaxnm', 0, 0, 24], ['fmla', 0, 0, 25], ['fadd', 0, 0, 26], ['fmulx', 0, 0, 27, true], ['fcmeq', 0, 0, 28, true], ['fmax', 0, 0, 30], ['frecps', 0, 0, 31, true], ['fminnm', 0, 1, 24], ['fmls', 0, 1, 25], ['fsub', 0, 1, 26], ['fmin', 0, 1, 30], ['frsqrts', 0, 1, 31, true],
  ['fmaxnmp', 1, 0, 24, false, 'pair'], ['faddp', 1, 0, 26, false, 'pair'], ['fmul', 1, 0, 27], ['fcmge', 1, 0, 28, true], ['facge', 1, 0, 29, true], ['fmaxp', 1, 0, 30, false, 'pair'], ['fdiv', 1, 0, 31], ['fminnmp', 1, 1, 24, false, 'pair'], ['fabd', 1, 1, 26, true], ['fcmgt', 1, 1, 28, true], ['facgt', 1, 1, 29, true], ['fminp', 1, 1, 30, false, 'pair'],
]
for (const f of FLOAT) float(...f)

// Three registers with elements of different sizes. The names with 2 use the upper halves.
const second = (name: string, q: boolean) => (q ? `${name}2` : name)
function different(name: string, u: number, opcode: number, sizes: string, shape: 'long' | 'wide' | 'narrow', single = ''): void {
  for (const [bits, q] of vectors(sizes)) {
    const [n, w] = [T(bits, q), T(2 * bits, true)]
    form(second(name, q), shape, 'diff', 0x0e200000 | head(q, u, bits) | (opcode << 12), [V(0, shape === 'narrow' ? n : w), V(5, shape === 'long' ? n : w), V(16, shape === 'narrow' ? w : n)], { op: name, bits, q })
  }
  for (const bits of scalars(single)) form(name, 'long', 'diff', 0x5e200000 | head(false, u, bits) | (opcode << 12), [S(0, 2 * bits), S(5, bits), S(16, bits)], { bits, scalar: true })
}
const LONG: [number, string, string, 'long' | 'wide' | 'narrow'][] = [
  [0, 'saddl', 'uaddl', 'long'], [1, 'saddw', 'uaddw', 'wide'], [2, 'ssubl', 'usubl', 'long'], [3, 'ssubw', 'usubw', 'wide'], [4, 'addhn', 'raddhn', 'narrow'], [5, 'sabal', 'uabal', 'long'], [6, 'subhn', 'rsubhn', 'narrow'], [7, 'sabdl', 'uabdl', 'long'],
  [8, 'smlal', 'umlal', 'long'], [10, 'smlsl', 'umlsl', 'long'], [12, 'smull', 'umull', 'long'],
]
for (const [opcode, a, b, shape] of LONG) [a, b].forEach((n, u) => different(n, u, opcode, 'bhs', shape));
['sqdmlal', 'sqdmlsl', 'sqdmull'].forEach((n, k) => different(n, 0, 9 + 2 * k, 'hs', 'long', 'hs'))
different('pmull', 0, 14, 'b', 'long')
// The product of two doublewords belongs to the AES instructions.
for (const q of [false, true]) form(second('pmull', q), 'long', 'diff', 0x0ee0e000 | (q ? 0x40000000 : 0), [V(0, '1q'), ...[5, 16].map((l) => V(l, T(64, q)))], { op: 'pmull', bits: 64, q });

// AES and SHA.
['aese', 'aesd', 'aesmc', 'aesimc'].forEach((n, k) => form(n, 'crypto', 'aes', 0x4e284800 | (k << 12), [V(0, '16b'), V(5, '16b')], { bits: 8, q: true }));
['sha1c', 'sha1p', 'sha1m'].forEach((n, k) => form(n, 'crypto', 'sha3', 0x5e000000 | (k << 12), [S(0, 128), S(5, 32), V(16, '4s')], { bits: 32, q: true }));
['sha256h', 'sha256h2'].forEach((n, k) => form(n, 'crypto', 'sha3', 0x5e004000 | (k << 12), [S(0, 128), S(5, 128), V(16, '4s')], { bits: 32, q: true }));
([['sha1su0', 3], ['sha256su1', 6]] as const).forEach(([n, opcode]) => form(n, 'crypto', 'sha3', 0x5e000000 | (opcode << 12), [0, 5, 16].map((l) => V(l, '4s')), { bits: 32, q: true }))
form('sha1h', 'crypto', 'sha2', 0x5e280800, [S(0, 32), S(5, 32)], { bits: 32, scalar: true });
['sha1su1', 'sha256su0'].forEach((n, k) => form(n, 'crypto', 'sha2', 0x5e280800 | ((k + 1) << 12), [V(0, '4s'), V(5, '4s')], { bits: 32, q: true }))

// Two registers.
function misc(name: string, u: number, opcode: number, sizes: string, single = '', last: Operand[] = [], shape: Shape = 'one', op = name): void {
  for (const [bits, q] of vectors(sizes)) form(name, shape, 'misc', 0x0e200800 | head(q, u, bits) | (opcode << 12), [V(0, T(bits, q)), V(5, T(bits, q)), ...last], { op, bits, q })
  for (const bits of scalars(single)) form(name, shape, 'misc', 0x5e200800 | head(false, u, bits) | (opcode << 12), [S(0, bits), S(5, bits), ...last], { op, bits, scalar: true })
}
misc('rev64', 0, 0, 'bhs', '', [], 'rev')
misc('rev16', 0, 1, 'b', '', [], 'rev')
misc('rev32', 1, 0, 'bh', '', [], 'rev')
for (const [n, u, opcode] of [['saddlp', 0, 2], ['uaddlp', 1, 2], ['sadalp', 0, 6], ['uadalp', 1, 6]] as const) for (const [bits, q] of vectors('bhs')) form(n, 'addlp', 'misc', 0x0e200800 | head(q, u, bits) | (opcode << 12), [V(0, bits === 32 && !q ? '1d' : T(2 * bits, q)), V(5, T(bits, q))], { bits, q });
[['suqadd', 'usqadd'], ['sqabs', 'sqneg']].forEach((names, k) => names.forEach((n, u) => misc(n, u, k ? 7 : 3, 'bhsd', 'bhsd')));
['cls', 'clz'].forEach((n, u) => misc(n, u, 4, 'bhs'))
misc('cnt', 0, 5, 'b')
for (const n of ['mvn', 'not']) misc(n, 1, 5, 'b', '', [], 'one', 'not')
for (const q of [false, true]) form('rbit', 'one', 'misc', 0x2e605800 | head(q, 1, 8), [V(0, T(8, q)), V(5, T(8, q))], { bits: 8, q });
([['cmgt', 0, 8], ['cmeq', 0, 9], ['cmlt', 0, 10], ['cmge', 1, 8], ['cmle', 1, 9]] as const).forEach(([n, u, opcode]) => misc(n, u, opcode, 'bhsd', 'd', [literal(0)]));
['abs', 'neg'].forEach((n, u) => misc(n, u, 11, 'bhsd', 'd'))
for (const [n, u, opcode, single] of [['xtn', 0, 18, ''], ['sqxtun', 1, 18, 'bhs'], ['sqxtn', 0, 20, 'bhs'], ['uqxtn', 1, 20, 'bhs']] as const) {
  for (const [bits, q] of vectors('bhs')) form(second(n, q), 'onenarrow', 'misc', 0x0e200800 | head(q, u, bits) | (opcode << 12), [V(0, T(bits, q)), V(5, T(2 * bits, true))], { op: n, bits, q })
  for (const bits of scalars(single)) form(n, 'onenarrow', 'misc', 0x5e200800 | head(false, u, bits) | (opcode << 12), [S(0, bits), S(5, 2 * bits)], { bits, scalar: true })
}
for (const [bits, q] of vectors('bhs')) form(second('shll', q), 'onelong', 'misc', 0x2e213800 | head(q, 1, bits), [V(0, T(2 * bits, true)), V(5, T(bits, q)), literal(bits)], { op: 'shll', bits, q })
const fmisc = (name: string, u: number, a: number, opcode: number, { single = false, sizes = 'sd', last = [] as Operand[] } = {}): void => {
  const w = (u << 29) | (a << 23) | (opcode << 12)
  for (const [bits, q] of vectors(sizes)) form(name, 'one', 'misc', 0x0e200800 | w | (q ? 0x40000000 : 0) | (bits === 64 ? 1 << 22 : 0), [V(0, T(bits, q)), V(5, T(bits, q)), ...last], { bits, q })
  if (single) for (const bits of [32, 64]) form(name, 'one', 'misc', 0x5e200800 | w | (bits === 64 ? 1 << 22 : 0), [S(0, bits), S(5, bits), ...last], { bits, scalar: true })
  if (sizes === 's') return
  if (sizes) for (const q of [false, true]) form(name, 'one', 'half2', 0x0e780800 | w | (q ? 0x40000000 : 0), [V(0, T(16, q)), V(5, T(16, q)), ...last], { bits: 16, q })
  if (single) form(name, 'one', 'half2', 0x5e780800 | w, [S(0, 16), S(5, 16), ...last], { bits: 16, scalar: true })
}
const zero = { single: true, last: [literal(0, '#0.0')] };
([['fcmgt', 0, 12], ['fcmeq', 0, 13], ['fcmlt', 0, 14], ['fcmge', 1, 12], ['fcmle', 1, 13]] as const).forEach(([n, u, opcode]) => fmisc(n, u, 1, opcode, zero));
['fabs', 'fneg'].forEach((n, u) => fmisc(n, u, 1, 15))
fmisc('fsqrt', 1, 1, 31);
([['frintn', 0, 0, 24], ['frintm', 0, 0, 25], ['frintp', 0, 1, 24], ['frintz', 0, 1, 25], ['frinta', 1, 0, 24], ['frintx', 1, 0, 25], ['frinti', 1, 1, 25]] as const).forEach(([n, u, a, opcode]) => fmisc(n, u, a, opcode));
([['n', 0, 26], ['m', 0, 27], ['a', 0, 28], ['p', 1, 26], ['z', 1, 27]] as const).forEach(([l, a, opcode]) => ['s', 'u'].forEach((s, u) => fmisc(`fcvt${l}${s}`, u, a, opcode, { single: true })));
['scvtf', 'ucvtf'].forEach((n, u) => fmisc(n, u, 0, 29, { single: true }));
['frecpe', 'frsqrte'].forEach((n, u) => fmisc(n, u, 1, 29, { single: true }))
fmisc('frecpx', 0, 1, 31, { single: true, sizes: '' });
['urecpe', 'ursqrte'].forEach((n, u) => fmisc(n, u, 1, 28, { sizes: 's' }))
for (const [bits, sz] of [[16, 0], [32, 1]]) for (const q of [false, true]) {
  const w = (q ? 0x40000000 : 0) | (sz << 22)
  form(second('fcvtn', q), 'onenarrow', 'misc', 0x0e216800 | w, [V(0, T(bits, q)), V(5, T(2 * bits, true))], { op: 'fcvtn', bits, q })
  form(second('fcvtl', q), 'onelong', 'misc', 0x0e217800 | w, [V(0, T(2 * bits, true)), V(5, T(bits, q))], { op: 'fcvtl', bits, q })
  if (sz) form(second('fcvtxn', q), 'onenarrow', 'misc', 0x2e216800 | w, [V(0, T(bits, q)), V(5, T(2 * bits, true))], { op: 'fcvtxn', bits, q })
}
form('fcvtxn', 'onenarrow', 'misc', 0x7e616800, [S(0, 32), S(5, 64)], { bits: 32, scalar: true })

// All lanes of one register.
const ACROSS: [string, number, number, boolean][] = [['saddlv', 0, 3, true], ['uaddlv', 1, 3, true], ['smaxv', 0, 10, false], ['umaxv', 1, 10, false], ['sminv', 0, 26, false], ['uminv', 1, 26, false], ['addv', 0, 27, false]]
for (const [n, u, opcode, long] of ACROSS) for (const [bits, q] of vectors('bhs')) if (bits < 32 || q) form(n, 'across', 'across', 0x0e300800 | head(q, u, bits) | (opcode << 12), [S(0, long ? 2 * bits : bits), V(5, T(bits, q))], { bits, q })
for (const [n, a, opcode] of [['fmaxnm', 0, 12], ['fmax', 0, 15], ['fminnm', 1, 12], ['fmin', 1, 15]] as const) {
  form(`${n}v`, 'reduce', 'across', 0x6e300800 | (a << 23) | (opcode << 12), [S(0, 32), V(5, '4s')], { bits: 32, q: true })
  for (const bits of [32, 64]) form(`${n}p`, 'reduce', 'across', 0x7e300800 | (a << 23) | (bits === 64 ? 1 << 22 : 0) | (opcode << 12), [S(0, bits), V(5, T(bits, bits === 64))], { bits, scalar: true })
  for (const q of [false, true]) form(`${n}v`, 'reduce', 'across', 0x0e300800 | (q ? 0x40000000 : 0) | (a << 23) | (opcode << 12), [S(0, 16), V(5, T(16, q))], { bits: 16, q })
  form(`${n}p`, 'reduce', 'across', 0x5e300800 | (a << 23) | (opcode << 12), [S(0, 16), V(5, '2h')], { bits: 16, scalar: true })
}
form('faddp', 'reduce', 'across', 0x5e30d800, [S(0, 16), V(5, '2h')], { bits: 16, scalar: true })
for (const bits of [32, 64]) form('faddp', 'reduce', 'across', 0x7e30d800 | (bits === 64 ? 1 << 22 : 0), [S(0, bits), V(5, T(bits, bits === 64))], { bits, scalar: true })
form('addp', 'reduce', 'across', 0x5ef1b800, [S(0, 64), V(5, '2d')], { bits: 64, scalar: true })

// Copies between registers and elements.
for (const bits of [8, 16, 32, 64]) {
  const size = 1 << (16 + log(bits))
  const l = LETTER[bits]
  const x = bits === 64
  for (const n of ['mov', 'dup']) form(n, 'dupelem', 'copy', 0x5e000400 | size, [S(0, bits), E5(5, bits)], { op: 'dup', bits, scalar: true })
  for (const q of x ? [true] : [false, true]) {
    form('dup', 'dupelem', 'copy', 0x0e000400 | size | (q ? 0x40000000 : 0), [V(0, T(bits, q)), E5(5, bits)], { bits, q })
    form('dup', 'dupgp', 'copy', 0x0e000c00 | size | (q ? 0x40000000 : 0), [V(0, T(bits, q)), X(5, x)], { bits, q })
  }
  for (const n of ['mov', 'ins']) {
    form(n, 'insgp', 'copy', 0x4e001c00 | size, [E5(0, bits), X(5, x)], { op: 'ins', bits })
    form(n, 'inselem', 'copy', 0x6e000400 | size, [E5(0, bits), E4(5, bits)], { op: 'ins', bits })
  }
  for (const n of bits > 16 ? ['mov', 'umov'] : ['umov']) form(n, 'elemgp', 'copy', (x ? 0x4e003c00 : 0x0e003c00) | size, [X(0, x), E5(5, bits)], { op: 'umov', bits })
  for (const sf of [false, true]) if ('bhs'.includes(l) && (sf || bits < 32)) form('smov', 'elemgp', 'copy', (sf ? 0x4e002c00 : 0x0e002c00) | size, [X(0, sf), E5(5, bits)], { bits, count: sf ? 64 : 32 })
}

['', 'uzp1', 'trn1', 'zip1', '', 'uzp2', 'trn2', 'zip2'].forEach((n, k) => { if (n) for (const [bits, q] of vectors('bhsd')) form(n, 'permute', 'permute', 0x0e000800 | head(q, 0, bits) | (k << 12), [0, 5, 16].map((l) => V(l, T(bits, q))), { bits, q }) })
for (const q of [false, true]) {
  const type = T(8, q)
  const h = q ? 0x40000000 : 0
  form('ext', 'ext', 'ext', 0x2e000000 | h, [V(0, type), V(5, type), V(16, type), constant(at(q ? 4 : 3, 11), 0, q ? 15 : 7, (v) => v << 11, (raw) => field(raw, 11, 4), 'The number of the first byte')], { bits: 8, q });
  ['tbl', 'tbx'].forEach((n, op) => { for (let count = 1; count <= 4; count++) form(n, 'table', 'table', 0x0e000000 | h | ((count - 1) << 13) | (op << 12), [V(0, type), LIST(5, count, '16b'), V(16, type)], { bits: 8, q, count }) })
}

// Vector constants.
for (const q of [false, true]) {
  const h = 0x0f000400 | (q ? 0x40000000 : 0)
  const add = (n: string, op: number, cmode: number, bits: number, operands: Operand[]) => form(n, 'imm', 'imm', h | (op << 29) | (cmode << 12), [V(0, T(bits, q)), ...operands], { bits, q });
  ([['movi', 0, 0], ['mvni', 1, 0], ['orr', 0, 1], ['bic', 1, 1]] as const).forEach(([n, op, low]) => {
    add(n, op, low, 32, [IMM8, SHIFTED('lsl', [0, 8, 16, 24])])
    add(n, op, 8 | low, 16, [IMM8, SHIFTED('lsl', [0, 8])])
    if (!low) add(n, op, 12, 32, [IMM8, SHIFTED('msl', [8, 16])])
  })
  add('movi', 0, 14, 8, [IMM8, SHIFTED('lsl', [0])])
  add('fmov', 0, 15, 32, [FPIMM(32, spread, IMM8.mask, imm8Of)])
  form('fmov', 'imm', 'immhalf', h | 0xf800, [V(0, T(16, q)), FPIMM(16, spread, IMM8.mask, imm8Of)], { bits: 16, q })
}
form('movi', 'imm', 'imm', 0x2f00e400, [S(0, 64), BYTES], { scalar: true })
form('movi', 'imm', 'imm', 0x6f00e400, [V(0, '2d'), BYTES], { q: true })
form('fmov', 'imm', 'imm', 0x6f00f400, [V(0, '2d'), FPIMM(64, spread, IMM8.mask, imm8Of)], { q: true })

// Shifts by a constant.
function shift(name: string, u: number, opcode: number, amount: (bits: number) => Operand, sizes: string, single: string, shape: Shape = 'shift'): void {
  const w = (bits: number) => (u << 29) | (bits << 16) | (opcode << 11)
  for (const [bits, q] of vectors(sizes)) {
    const [n, l] = [T(bits, q), T(2 * bits, true)]
    form(shape === 'shift' || shape === 'fixed' ? name : second(name, q), shape, 'shift', 0x0f000400 | w(bits) | (q ? 0x40000000 : 0), [V(0, shape === 'shiftlong' ? l : n), V(5, shape === 'shiftnarrow' ? l : n), amount(bits)], { op: name, bits, q })
  }
  for (const bits of scalars(single)) form(name, shape, 'shift', 0x5f000400 | w(bits), [S(0, bits), S(5, shape === 'shiftnarrow' ? 2 * bits : bits), amount(bits)], { bits, scalar: true })
}
for (const [opcode, a, b] of [[0, 'sshr', 'ushr'], [2, 'ssra', 'usra'], [4, 'srshr', 'urshr'], [6, 'srsra', 'ursra'], [8, '', 'sri']] as const) [a, b].forEach((n, u) => { if (n) shift(n, u, opcode, right, 'bhsd', 'd') });
['shl', 'sli'].forEach((n, u) => shift(n, u, 10, left, 'bhsd', 'd'))
shift('sqshlu', 1, 12, left, 'bhsd', 'bhsd');
['sqshl', 'uqshl'].forEach((n, u) => shift(n, u, 14, left, 'bhsd', 'bhsd'))
for (const [opcode, a, b, single] of [[16, 'shrn', 'sqshrun', 0], [17, 'rshrn', 'sqrshrun', 0], [18, 'sqshrn', 'uqshrn', 1], [19, 'sqrshrn', 'uqrshrn', 1]] as const) [a, b].forEach((n, u) => shift(n, u, opcode, right, 'bhs', single || u ? 'bhs' : '', 'shiftnarrow'));
['sxtl', 'uxtl'].forEach((n, u) => { for (const [bits, q] of vectors('bhs')) form(second(n, q), 'shiftlong', 'shift', 0x0f00a400 | (u << 29) | (bits << 16) | (q ? 0x40000000 : 0), [V(0, T(2 * bits, true)), V(5, T(bits, q))], { op: u ? 'ushll' : 'sshll', bits, q }) });
['sshll', 'ushll'].forEach((n, u) => shift(n, u, 20, left, 'bhs', '', 'shiftlong'));
['scvtf', 'ucvtf'].forEach((n, u) => shift(n, u, 28, right, 'hsd', 'hsd', 'fixed'));
['fcvtzs', 'fcvtzu'].forEach((n, u) => shift(n, u, 31, right, 'hsd', 'hsd', 'fixed'))

// The last operand is one element, which is used for every lane.
function byElement(name: string, u: number, opcode: number, sizes: string, long: boolean, single = false): void {
  const w = (u << 29) | (opcode << 12)
  for (const [bits, q] of vectors(sizes)) form(long ? second(name, q) : name, long ? 'elemlong' : 'elem', 'elem', 0x0f000000 | w | head(q, 0, bits), [V(0, long ? T(2 * bits, true) : T(bits, q)), V(5, T(bits, q)), EM(bits)], { op: name, bits, q })
  if (single) for (const bits of scalars(sizes)) form(name, long ? 'elemlong' : 'elem', 'elem', 0x5f000000 | w | head(false, 0, bits), [S(0, long ? 2 * bits : bits), S(5, bits), EM(bits)], { bits, scalar: true })
}
for (const [opcode, a, b] of [[2, 'smlal', 'umlal'], [6, 'smlsl', 'umlsl'], [10, 'smull', 'umull']] as const) [a, b].forEach((n, u) => byElement(n, u, opcode, 'hs', true));
['sqdmlal', 'sqdmlsl', 'sqdmull'].forEach((n, k) => byElement(n, 0, 3 + 4 * k, 'hs', true, true))
byElement('mul', 0, 8, 'hs', false)
byElement('mla', 1, 0, 'hs', false)
byElement('mls', 1, 4, 'hs', false)
byElement('sqdmulh', 0, 12, 'hs', false, true)
byElement('sqrdmulh', 0, 13, 'hs', false, true);
([['fmla', 0, 1], ['fmls', 0, 5], ['fmul', 0, 9], ['fmulx', 1, 9]] as const).forEach(([n, u, opcode]) => {
  const w = (u << 29) | (opcode << 12)
  for (const q of [false, true]) form(n, 'elem', 'elem', 0x0f000000 | w | (q ? 0x40000000 : 0), [V(0, T(16, q)), V(5, T(16, q)), EM(16)], { bits: 16, q })
  form(n, 'elem', 'elem', 0x5f000000 | w, [S(0, 16), S(5, 16), EM(16)], { bits: 16, scalar: true })
  byElement(n, u, opcode, 'sd', false, true)
})

// Dot products. The element is a group of four bytes, such as v2.4b[1].
const GROUP: Operand = {
  mask: EM(32).mask,
  put: (t, env) => { const m = /^(v\d+)\s*\.\s*4b\s*(\[.+\])$/i.exec(t ?? ''); return m && EM(32).put(`${m[1]}.s${m[2]}`, env) },
  get: (raw) => EM(32).get(raw)!.replace('.s', '.4b'),
};
['sdot', 'udot'].forEach((n, u) => {
  for (const q of [false, true]) {
    const w = (u << 29) | (q ? 0x40000000 : 0)
    form(n, 'dot', 'dot', 0x0e809400 | w, [V(0, T(32, q)), V(5, T(8, q)), V(16, T(8, q))], { bits: 32, q })
    form(n, 'dotelem', 'elem', 0x0f80e000 | w, [V(0, T(32, q)), V(5, T(8, q)), GROUP], { bits: 32, q })
  }
})

// Loads and stores of lists of registers.
const STEP = (bytes: number) => literal(bytes)
function structures(name: string, shape: Shape, base: number, layout: 'multi' | 'single', list: Operand, bytes: number, more: More): void {
  form(name, shape, layout, base, [list, BASE], more)
  const post = `${layout}post` as Layout
  form(name, shape, post, base | 0x009f0000, [list, BASE, STEP(bytes)], more)
  form(name, shape, post, base | 0x00800000, [list, BASE, X(16, true, false)], more)
}
for (const [load, prefix] of [[0, 'st'], [1, 'ld']] as const) {
  const l = load << 22
  for (const [bits, q] of [...vectors('bhsd'), [64, false] as Arrangement]) {
    const type = bits === 64 && !q ? '1d' : T(bits, q)
    for (const [n, count, opcode] of [[4, 4, 0], [1, 4, 2], [3, 3, 4], [1, 3, 6], [1, 1, 7], [2, 2, 8], [1, 2, 10]]) {
      if (type !== '1d' || n === 1) structures(`${prefix}${n}`, 'multi', 0x0c000000 | (q ? 0x40000000 : 0) | l | (opcode << 12) | (log(bits) << 10), 'multi', LIST(0, count, type), count * (q ? 16 : 8), { bits, q, count })
    }
    if (load) for (let n = 1; n <= 4; n++) structures(`ld${n}r`, 'replicate', 0x0d40c000 | (q ? 0x40000000 : 0) | (((n - 1) & 1) << 21) | (((n - 1) >> 1) << 13) | (log(bits) << 10), 'single', LIST(0, n, type), (n * bits) / 8, { bits, q, count: n })
  }
  for (const bits of [8, 16, 32, 64]) for (let n = 1; n <= 4; n++) {
    structures(`${prefix}${n}`, 'single', 0x0d000000 | l | (((n - 1) & 1) << 21) | (((n - 1) >> 1) << 13) | ([0, 2, 4, 4][log(bits)] << 13) | (bits === 64 ? 0x400 : 0), 'single', LISTE(n, bits), (n * bits) / 8, { bits, count: n })
  }
}

// ---- lookup ---------------------------------------------------------------------

/** Forms by name, for the assembler. */
export const BY_NAME = new Map<string, Form[]>()
for (const f of FORMS) BY_NAME.set(f.name, [...(BY_NAME.get(f.name) ?? []), f])

/** Whether a form came with ARMv8.2: dot products and calculations in half precision, but not conversions between formats. */
export const isArmv82 = (f: Form): boolean => /^[su]dot$/.test(f.op) || (f.bits === 16 && /^(f(?!cvt[ln]?$)|[su]cvtf)/.test(f.op))

/** Bits 28 to 24 are fixed in every form. */
const BUCKETS: Form[][] = Array.from({ length: 32 }, (_, k) => FORMS.filter((f) => ((f.match >>> 24) & 31) === k))
/** The form of an instruction. Where several have the same bits, the name that ARM prefers comes first. */
export const formOf = (raw: number): Form | undefined => BUCKETS[(raw >>> 24) & 31].find((f) => ((raw & f.mask) >>> 0) === f.match && f.operands.every((o) => o.get(raw) !== null))

export const formText = (f: Form, raw: number): string => f.operands.map((o) => o.get(raw)).filter(Boolean).join(', ')
/** An example of a form, for messages: its operands with registers 0, 1, 2 and so on. */
export function sampleOf(f: Form): string {
  let raw = f.match, n = 0
  for (const o of f.operands) {
    const places = [0, 5, 16, 10].filter((low) => (o.mask & at(5, low)) >>> 0 === at(5, low))
    if (!places.length || f.layout.startsWith('imm')) continue
    for (const low of places) raw |= n << low
    n++
  }
  return `${f.name} ${formText(f, raw >>> 0)}`
}

export function encodeSimd(op: string, args: string[], env: Numbers): number {
  const forms = BY_NAME.get(op)!
  let error: AsmError | null = null
  for (const f of forms) {
    let word = f.match, problem: AsmError | null = null, fits = args.length <= f.operands.length
    for (let k = 0; fits && k < f.operands.length; k++) {
      try {
        const bits = f.operands[k].put(args[k], env)
        if (bits === null) fits = false
        else word = (word | bits) >>> 0
      } catch (e) {
        if (!(e instanceof AsmError)) throw e
        problem ??= e
      }
    }
    if (fits && !problem) return word
    if (fits) error ??= problem
  }
  if (error) throw error
  // Name the forms that look most like what was written.
  const score = (f: Form) => f.operands.reduce((n, o, k) => { try { return n + (o.put(args[k], env) !== null ? 2 : 0) } catch { return n + 2 } }, f.operands.length === args.length ? 1 : 0)
  const near = [...forms].map((f) => ({ f, s: score(f) })).sort((a, b) => b.s - a.s).slice(0, 3).map(({ f }) => sampleOf(f))
  throw new AsmError(`${op} has no form with these operands. Similar ones are: ${[...new Set(near)].join('; ')}`)
}
