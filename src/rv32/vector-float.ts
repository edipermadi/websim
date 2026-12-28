/** Floating point for vectors: calculations with single elements, on top of those for the floating-point registers. */
import { F16, F32, F64, FLAG, ROUND, convert, defaultNaN, fromInt, type Env, type Format } from '../core/softfloat'
import { arithmetic, isNaNIn, toInteger } from './float'

/** The format of elements with this many bits. */
export const formatOf = (bits: number): Format => (bits === 16 ? F16 : bits === 32 ? F32 : F64)

/** The scalar instruction, and which operands it gets: a is from vs2, b from vs1 or a register, and d is the old element. */
type Order = 'ab' | 'ba' | 'bad' | 'bda'
const CALCULATIONS: Record<string, [name: string, order: Order]> = {
  vfadd: ['fadd', 'ab'], vfsub: ['fsub', 'ab'], vfrsub: ['fsub', 'ba'], vfmul: ['fmul', 'ab'], vfdiv: ['fdiv', 'ab'], vfrdiv: ['fdiv', 'ba'],
  vfmin: ['fmin', 'ab'], vfmax: ['fmax', 'ab'], vfsgnj: ['fsgnj', 'ab'], vfsgnjn: ['fsgnjn', 'ab'], vfsgnjx: ['fsgnjx', 'ab'],
  // b * a + d, or b * d + a, with other signs.
  vfmacc: ['fmadd', 'bad'], vfnmacc: ['fnmadd', 'bad'], vfmsac: ['fmsub', 'bad'], vfnmsac: ['fnmsub', 'bad'],
  vfmadd: ['fmadd', 'bda'], vfnmadd: ['fnmadd', 'bda'], vfmsub: ['fmsub', 'bda'], vfnmsub: ['fnmsub', 'bda'],
}
/** Those that also use the old element. */
export const usesOld = (name: string): boolean => /^vfw?n?m(acc|sac|add|sub)$/.test(name)
/** The calculation of an instruction, whose name has no ending and, for a wider result, no w. */
export function calculation(name: string): ((a: bigint, b: bigint, d: bigint, f: Format, env: Env) => bigint) | undefined {
  const c = CALCULATIONS[name]
  if (!c) return undefined
  const [op, order] = c
  switch (order) {
    case 'ab': return (a, b, _, f, env) => arithmetic(op, a, b, 0n, f, env)
    case 'ba': return (a, b, _, f, env) => arithmetic(op, b, a, 0n, f, env)
    case 'bad': return (a, b, d, f, env) => arithmetic(op, b, a, d, f, env)
    case 'bda': return (a, b, d, f, env) => arithmetic(op, b, d, a, f, env)
  }
}
/** Combines the elements of a vector one after the other. For vfredusum.vs, any order would do. */
export const REDUCTIONS: Record<string, string> = { vfredusum: 'fadd', vfredosum: 'fadd', vfwredusum: 'fadd', vfwredosum: 'fadd', vfredmin: 'fmin', vfredmax: 'fmax' }
/** Comparisons, which give the bit of a mask. */
export const COMPARISONS: Record<string, (a: bigint, b: bigint, f: Format, env: Env) => boolean> = {
  vmfeq: (a, b, f, env) => arithmetic('feq', a, b, 0n, f, env) === 1n, vmfne: (a, b, f, env) => arithmetic('feq', a, b, 0n, f, env) === 0n,
  vmflt: (a, b, f, env) => arithmetic('flt', a, b, 0n, f, env) === 1n, vmfle: (a, b, f, env) => arithmetic('fle', a, b, 0n, f, env) === 1n,
  vmfgt: (a, b, f, env) => arithmetic('flt', b, a, 0n, f, env) === 1n, vmfge: (a, b, f, env) => arithmetic('fle', b, a, 0n, f, env) === 1n,
}

export interface Conversion { from: 'x' | 'xu' | 'f'; to: 'x' | 'xu' | 'f'; /** Whether the result is wider or narrower than the source. */ size: '' | 'w' | 'n'; rounding: string | undefined }
export function conversionOf(op: string): Conversion | null {
  const m = /^vf([wn]?)cvt\.(?:(rtz|rod)\.)?(xu|x|f)\.(xu|x|f)\.[vw]$/.exec(op)
  return m && { size: m[1] as Conversion['size'], rounding: m[2], to: m[3] as Conversion['to'], from: m[4] as Conversion['from'] }
}
export function convertElement(a: bigint, { from, to, rounding }: Conversion, fromBits: number, toBits: number, env: Env): bigint {
  const mode = rounding === 'rtz' ? ROUND.zero : rounding === 'rod' ? ROUND.odd : env.mode
  if (to !== 'f') return toInteger(a, formatOf(fromBits), toBits, to === 'x', env, mode)
  if (from !== 'f') return fromInt(from === 'x' ? BigInt.asIntN(fromBits, a) : a, 0, formatOf(toBits), env)
  const inner = { ...env, mode }, result = convert(a, formatOf(fromBits), formatOf(toBits), inner)
  env.flags = inner.flags
  return result
}

/** The highest seven bits after the point of 1/x, with x from 1 to 2 in 128 steps. */
const RECIPROCALS = Array.from({ length: 128 }, (_, k) => BigInt(Math.round(256 / (1 + (k + 0.5) / 128)) - 128))
/** The same for 1/sqrt(x): 64 steps from 2 to 4, and then 64 steps from 1 to 2. */
const ROOTS = Array.from({ length: 128 }, (_, k) => BigInt(Math.round(256 / Math.sqrt(k < 64 ? 2 + (k + 0.5) / 32 : 1 + (k - 63.5) / 64)) - 128))

/** Splits a number that is neither 0 nor special. The exponent of a denormal one goes on below 1. */
function parts(a: bigint, f: Format): [exponent: number, fraction: bigint] {
  const one = 1n << BigInt(f.mant)
  let e = Number((a >> BigInt(f.mant)) & ((1n << BigInt(f.exp)) - 1n)), m = a & (one - 1n)
  if (!e) { for (e = 1; m < one; e--) m <<= 1n; m -= one }
  return [e, m]
}
/** vfrec7.v and vfrsqrt7.v: estimates with seven bits. */
export function estimate(root: boolean, a: bigint, f: Format, env: Env): bigint {
  const signBit = 1n << BigInt(f.mant + f.exp), sign = a & signBit, size = a & (signBit - 1n), infinity = ((1n << BigInt(f.exp)) - 1n) << BigInt(f.mant)
  if (isNaNIn(a, f)) { if (!(a & (1n << BigInt(f.mant - 1)))) env.flags |= FLAG.invalid; return defaultNaN(f) }
  if (!size) { env.flags |= FLAG.divideByZero; return sign | infinity }
  if (root && sign) { env.flags |= FLAG.invalid; return defaultNaN(f) }
  if (size === infinity) return sign
  const [e, m] = parts(a, f)
  const place = (exponent: number, bits: bigint) => sign | (BigInt(exponent) << BigInt(f.mant)) | (bits << BigInt(f.mant - 7))
  if (root) return place(Math.floor((3 * f.bias - 1 - e) / 2), ROOTS[(e & 1 ? 64 : 0) + Number(m >> BigInt(f.mant - 6))])
  // The reciprocal of a very small number is too large.
  if (e < -1) {
    env.flags |= FLAG.overflow | FLAG.inexact
    return env.mode === ROUND.zero || env.mode === (sign ? ROUND.up : ROUND.down) ? sign | (infinity - 1n) : sign | infinity
  }
  const to = 2 * f.bias - 1 - e, bits = RECIPROCALS[Number(m >> BigInt(f.mant - 7))]
  // The result may itself be denormal, with the leading one written out.
  return to > 0 ? place(to, bits) : sign | (((1n << BigInt(f.mant)) | (bits << BigInt(f.mant - 7))) >> BigInt(1 - to))
}
