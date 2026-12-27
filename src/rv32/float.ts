import { F32, FLAG, ROUND, add, compare, div, fma, fromInt, mul, negate, sqrt, sub, toInt, type Env } from '../core/softfloat'

/** The modes that the rm field of an instruction or frm can select, by number. 7 in an instruction means the one in frm. */
export const ROUNDING = ['rne', 'rtz', 'rdn', 'rup', 'rmm']
export const DYNAMIC = 7
const MODES = [ROUND.nearest, ROUND.zero, ROUND.down, ROUND.up, ROUND.away]
/** The bits of fflags, highest first. */
export const EXCEPTIONS: [name: string, title: string, flag: number][] = [
  ['NV', 'Invalid operation', FLAG.invalid], ['DZ', 'Division by zero', FLAG.divideByZero], ['OF', 'Overflow', FLAG.overflow], ['UF', 'Underflow', FLAG.underflow], ['NX', 'Inexact result', FLAG.inexact],
]
export const CSRS: Record<string, number> = { fflags: 1, frm: 2, fcsr: 3 }

const SIGN = 0x80000000
const isNaN32 = (v: number) => (v & 0x7fffffff) > 0x7f800000
const isSignalling = (v: number) => isNaN32(v) && !(v & 0x00400000)
/** Orders all numbers, with -0 below 0. */
const rank = (v: number) => (v & SIGN ? -(v & 0x7fffffff) - 1 : v & 0x7fffffff)

/** One of ten classes, as the number of its bit. */
function classOf(v: number): number {
  if (isNaN32(v)) return isSignalling(v) ? 8 : 9
  const m = v & 0x7fffffff
  const size = m === 0 ? 0 : m < 0x00800000 ? 1 : m < 0x7f800000 ? 2 : 3
  return v & SIGN ? 3 - size : 4 + size
}

/** Calculates with the bits of single-precision numbers, or of an integer for the conversions from one. Returns bits and the flags to set in fflags. */
export function calculate(op: string, x: number, y: number, z: number, rounding: number): { value: number; flags: number } {
  const env: Env = { mode: MODES[rounding] ?? ROUND.nearest, flushToZero: false, defaultNaN: true, tinyAfterRounding: true, flags: 0 }
  const [a, b, c] = [BigInt(x), BigInt(y), BigInt(z)]
  const minus = (v: bigint) => negate(v, F32)
  const integer = (signed: boolean) => {
    // Unlike on ARM, a NaN becomes the largest number.
    if (isNaN32(x)) { env.flags = FLAG.invalid; return signed ? 0x7fffffffn : 0xffffffffn }
    return toInt(a, 0, 32, signed, F32, env, env.mode)
  }
  const run = (): bigint | number => {
    switch (op) {
      case 'fadd.s': return add(a, b, F32, env)
      case 'fsub.s': return sub(a, b, F32, env)
      case 'fmul.s': return mul(a, b, F32, env)
      case 'fdiv.s': return div(a, b, F32, env)
      case 'fsqrt.s': return sqrt(a, F32, env)
      case 'fmadd.s': return fma(c, a, b, F32, env)
      case 'fmsub.s': return fma(minus(c), a, b, F32, env)
      case 'fnmsub.s': return fma(c, minus(a), b, F32, env)
      case 'fnmadd.s': return fma(minus(c), minus(a), b, F32, env)
      case 'fsgnj.s': return (x & 0x7fffffff) | (y & SIGN)
      case 'fsgnjn.s': return (x & 0x7fffffff) | (~y & SIGN)
      case 'fsgnjx.s': return x ^ (y & SIGN)
      case 'fmin.s': case 'fmax.s': {
        if (isSignalling(x) || isSignalling(y)) env.flags = FLAG.invalid
        if (isNaN32(x)) return isNaN32(y) ? 0x7fc00000 : y
        return isNaN32(y) || (rank(x) < rank(y)) === (op === 'fmin.s') ? x : y
      }
      case 'feq.s': return compare(a, b, F32, env, false) === 6 ? 1 : 0
      case 'flt.s': return compare(a, b, F32, env, true) === 8 ? 1 : 0
      case 'fle.s': return [6, 8].includes(compare(a, b, F32, env, true)) ? 1 : 0
      case 'fcvt.w.s': return integer(true)
      case 'fcvt.wu.s': return integer(false)
      case 'fcvt.s.w': return fromInt(BigInt(x | 0), 0, F32, env)
      case 'fcvt.s.wu': return fromInt(a, 0, F32, env)
      case 'fclass.s': return 1 << classOf(x)
      // fmv.x.w and fmv.w.x
      default: return x
    }
  }
  const value = Number(BigInt.asUintN(32, BigInt(run())))
  return { value, flags: EXCEPTIONS.reduce((n, [, , flag], k) => n | (env.flags & flag ? 16 >> k : 0), 0) }
}

const scratch = new DataView(new ArrayBuffer(4))
/** The number that 32 bits stand for. */
export const toNumber = (bits: number) => { scratch.setUint32(0, bits); return scratch.getFloat32(0) }
