import { F16, F32, F64, FLAG, ROUND, add, compare, convert, defaultNaN, div, fma, fromInt, mul, negate, sqrt, sub, toInt, type Env, type Format } from '../core/softfloat'
import { formatFloat, formatHalf, halfValue } from '../core/vfp'

/** The modes that the rm field of an instruction or frm can select, by number. 7 in an instruction means the one in frm. */
export const ROUNDING = ['rne', 'rtz', 'rdn', 'rup', 'rmm']
export const DYNAMIC = 7
const MODES = [ROUND.nearest, ROUND.zero, ROUND.down, ROUND.up, ROUND.away]
/** The bits of fflags, highest first. */
export const EXCEPTIONS: [name: string, title: string, flag: number][] = [
  ['NV', 'Invalid operation', FLAG.invalid], ['DZ', 'Division by zero', FLAG.divideByZero], ['OF', 'Overflow', FLAG.overflow], ['UF', 'Underflow', FLAG.underflow], ['NX', 'Inexact result', FLAG.inexact],
]

const LOW = 0xffffffffn
const BOXED = 0xffffffff00000000n
/** A single-precision number as registers of 64 bits hold it: with ones above, which would be no number in double precision. */
export const box = (bits: number | bigint): bigint => BOXED | BigInt.asUintN(32, BigInt(bits))
export const isBoxed = (register: bigint): boolean => register >= BOXED
/** The same for half precision, which leaves room for more ones. */
const BOXED_HALF = 0xffffffffffff0000n
export const boxHalf = (bits: number | bigint): bigint => BOXED_HALF | BigInt.asUintN(16, BigInt(bits))
export type Precision = 'half' | 'single' | 'double'
/** What a register holds, as far as the ones tell. */
export const precisionOf = (register: bigint): Precision => (register >= BOXED_HALF ? 'half' : isBoxed(register) ? 'single' : 'double')
const FORMATS: Record<string, Format> = { h: F16, s: F32, d: F64 }
/** The number of a format in a register. Anything without the ones above counts as no number. */
const unbox = (register: bigint, f: Format): bigint => (f === F64 ? register : f === F16 ? (register >= BOXED_HALF ? register & 0xffffn : defaultNaN(F16)) : isBoxed(register) ? register & LOW : defaultNaN(F32))

const signOf = (f: Format) => 1n << BigInt(f.mant + f.exp)
const sizeOf = (v: bigint, f: Format) => v & (signOf(f) - 1n)
const infinityOf = (f: Format) => ((1n << BigInt(f.exp)) - 1n) << BigInt(f.mant)
const isNaNIn = (v: bigint, f: Format) => sizeOf(v, f) > infinityOf(f)
const isSignalling = (v: bigint, f: Format) => isNaNIn(v, f) && !(v & (1n << BigInt(f.mant - 1)))
/** Orders all numbers, with -0 below 0. */
const rank = (v: bigint, f: Format) => (v & signOf(f) ? -sizeOf(v, f) - 1n : v)

/** One of ten classes, as the number of its bit. */
function classOf(v: bigint, f: Format): number {
  if (isNaNIn(v, f)) return isSignalling(v, f) ? 8 : 9
  const m = sizeOf(v, f)
  const size = m === 0n ? 0 : m < 1n << BigInt(f.mant) ? 1 : m < infinityOf(f) ? 2 : 3
  return v & signOf(f) ? 3 - size : 4 + size
}

/**
 * Calculates with the contents of registers. The names say what these are: the last part is the format of the operands,
 * and the one after the name that of the result. For conversions from an integer, x is an integer register.
 * Returns the new contents of a floating-point or integer register, and the flags to set in fflags.
 */
export function calculate(op: string, x: bigint, y: bigint, z: bigint, rounding: number): { value: bigint; flags: number } {
  const env: Env = { mode: MODES[rounding] ?? ROUND.nearest, flushToZero: false, defaultNaN: true, tinyAfterRounding: true, flags: 0 }
  const [name, to, from = to] = op.split('.')
  const f = FORMATS[from] ?? F32
  const sign = signOf(f)
  const [a, b, c] = from in FORMATS ? [unbox(x, f), unbox(y, f), unbox(z, f)] : [x, y, z]
  const minus = (v: bigint) => negate(v, f)
  const convertFloat = (): bigint => {
    const target = FORMATS[to]
    if (from === 'w') return fromInt(BigInt.asIntN(32, x), 0, target, env)
    if (from === 'wu') return fromInt(x, 0, target, env)
    if (target) return convert(a, f, target, env)
    // Unlike on ARM, something that is not a number becomes the largest integer.
    if (isNaNIn(a, f)) { env.flags = FLAG.invalid; return to === 'w' ? 0x7fffffffn : LOW }
    return BigInt.asUintN(32, toInt(a, 0, 32, to === 'w', f, env, env.mode))
  }
  const run = (): bigint => {
    switch (name) {
      case 'fadd': return add(a, b, f, env)
      case 'fsub': return sub(a, b, f, env)
      case 'fmul': return mul(a, b, f, env)
      case 'fdiv': return div(a, b, f, env)
      case 'fsqrt': return sqrt(a, f, env)
      case 'fmadd': return fma(c, a, b, f, env)
      case 'fmsub': return fma(minus(c), a, b, f, env)
      case 'fnmsub': return fma(c, minus(a), b, f, env)
      case 'fnmadd': return fma(minus(c), minus(a), b, f, env)
      case 'fsgnj': return sizeOf(a, f) | (b & sign)
      case 'fsgnjn': return sizeOf(a, f) | (~b & sign)
      case 'fsgnjx': return a ^ (b & sign)
      case 'fmin': case 'fmax': {
        if (isSignalling(a, f) || isSignalling(b, f)) env.flags = FLAG.invalid
        if (isNaNIn(a, f)) return isNaNIn(b, f) ? defaultNaN(f) : b
        return isNaNIn(b, f) || (rank(a, f) < rank(b, f)) === (name === 'fmin') ? a : b
      }
      case 'feq': return compare(a, b, f, env, false) === 6 ? 1n : 0n
      case 'flt': return compare(a, b, f, env, true) === 8 ? 1n : 0n
      case 'fle': return [6, 8].includes(compare(a, b, f, env, true)) ? 1n : 0n
      case 'fclass': return 1n << BigInt(classOf(a, f))
      case 'fcvt': return convertFloat()
      // fmv.x.w and the like copy the lower bits, whatever is above them. In an integer register, the sign fills the rest.
      default: return from === 'h' ? BigInt.asUintN(32, BigInt.asIntN(16, x)) : x & LOW
    }
  }
  const value = run()
  const integer = to === 'x' || (name === 'fcvt' && to[0] === 'w') || /^f(eq|lt|le|class)$/.test(name)
  return { value: integer || to === 'd' ? value : to === 'h' ? boxHalf(value) : box(value), flags: EXCEPTIONS.reduce((n, [, , flag], k) => n | (env.flags & flag ? 16 >> k : 0), 0) }
}

const scratch = new DataView(new ArrayBuffer(8))
/** The number in a register, with the precision that the ones above tell. */
export function toNumber(register: bigint): number {
  if (register >= BOXED_HALF) return halfValue(Number(register & 0xffffn))
  scratch.setBigUint64(0, register)
  return isBoxed(register) ? scratch.getFloat32(4) : scratch.getFloat64(0)
}
export const formatRegister = (register: bigint) => (register >= BOXED_HALF ? formatHalf(Number(register & 0xffffn)) : formatFloat(toNumber(register), isBoxed(register)))
/** The number that service 2 prints. */
export function formatSingle(register: bigint) { scratch.setUint32(0, Number(unbox(register, F32))); return formatFloat(scratch.getFloat32(0), true) }
export const formatDouble = (register: bigint) => { scratch.setBigUint64(0, register); return formatFloat(scratch.getFloat64(0), false) }
