/**
 * IEEE 754 arithmetic as an ARM VFP unit performs it: every rounding mode, exception flags,
 * NaN propagation, flush-to-zero and fused multiply-add. Works on raw bit patterns.
 */

export const FLAG = { invalid: 1, divideByZero: 2, overflow: 4, underflow: 8, inexact: 16, inputDenormal: 128 } as const
/** `odd` cuts off, then sets the last bit if anything was lost. It is only for fcvtxn. `away` is to nearest with ties away from zero. */
export const ROUND = { nearest: 0, up: 1, down: 2, zero: 3, odd: 4, away: 5 } as const

export interface Format { mant: number; exp: number; bias: number }
export const F32: Format = { mant: 23, exp: 8, bias: 127 }
export const F64: Format = { mant: 52, exp: 11, bias: 1023 }
export const F16: Format = { mant: 10, exp: 5, bias: 15 }

/** Rounding controls from FPSCR, and the exception flags raised so far. */
export interface Env { mode: number; flushToZero: boolean; defaultNaN: boolean; flags: number; /** Whether a result that rounds up to a normal number does not underflow, as in RISC-V. ARM looks at it before rounding. */ tinyAfterRounding?: boolean }

/** A finite non-zero number has the value mant * 2^exp. */
interface Unpacked { sign: 0 | 1; kind: 'zero' | 'number' | 'inf' | 'qnan' | 'snan'; mant: bigint; exp: number; bits: bigint }

const bitLength = (v: bigint): number => {
  const s = v.toString(16)
  return s.length * 4 - Math.clz32(parseInt(s[0], 16)) + 28
}
const signBit = (f: Format) => 1n << BigInt(f.mant + f.exp)
const infinity = (f: Format, sign: number) => (sign ? signBit(f) : 0n) | (((1n << BigInt(f.exp)) - 1n) << BigInt(f.mant))
const zero = (f: Format, sign: number) => (sign ? signBit(f) : 0n)
const quietBit = (f: Format) => 1n << BigInt(f.mant - 1)
export const defaultNaN = (f: Format) => infinity(f, 0) | quietBit(f)
export const negate = (bits: bigint, f: Format) => bits ^ signBit(f)

function unpack(bits: bigint, f: Format, env: Env): Unpacked {
  const sign = (bits & signBit(f) ? 1 : 0) as 0 | 1
  const frac = bits & ((1n << BigInt(f.mant)) - 1n)
  const e = Number((bits >> BigInt(f.mant)) & ((1n << BigInt(f.exp)) - 1n))
  if (e === 2 ** f.exp - 1) return { sign, kind: frac === 0n ? 'inf' : frac & quietBit(f) ? 'qnan' : 'snan', mant: 0n, exp: 0, bits }
  if (e === 0) {
    if (frac !== 0n && env.flushToZero) env.flags |= FLAG.inputDenormal
    if (frac === 0n || env.flushToZero) return { sign, kind: 'zero', mant: 0n, exp: 0, bits: zero(f, sign) }
    return { sign, kind: 'number', mant: frac, exp: 1 - f.bias - f.mant, bits }
  }
  return { sign, kind: 'number', mant: frac | (1n << BigInt(f.mant)), exp: e - f.bias - f.mant, bits }
}

/** Whether to increase the magnitude, given the discarded part relative to one half. */
function roundsUp(mode: number, sign: number, rem: bigint, half: bigint, odd: boolean): boolean {
  if (rem === 0n) return false
  if (mode === ROUND.away) return rem >= half
  if (mode === ROUND.nearest) return rem > half || (rem === half && odd)
  return mode === ROUND.up ? !sign : mode === ROUND.down ? sign === 1 : false
}

/** Rounds the exact value mant * 2^exp. A caller with an inexact quotient sets the lowest bit of mant. */
function round(sign: 0 | 1, mant: bigint, exp: number, f: Format, env: Env, mode = env.mode): bigint {
  if (mant === 0n) return zero(f, sign)
  const top = exp + bitLength(mant) - 1
  const min = 1 - f.bias
  const tiny = top < min
  if (tiny && env.flushToZero) {
    env.flags |= FLAG.underflow
    return zero(f, sign)
  }
  const shift = Math.max(top, min) - f.mant - exp
  let sig: bigint
  let inexact = false
  if (shift <= 0) sig = mant << BigInt(-shift)
  else {
    const n = BigInt(shift)
    sig = mant >> n
    const rem = mant - (sig << n)
    inexact = rem !== 0n
    if (roundsUp(mode, sign, rem, 1n << (n - 1n), (sig & 1n) === 1n)) sig++
    if (inexact && mode === ROUND.odd) sig |= 1n
  }
  // For normal numbers sig includes the implicit bit, which adds one to the exponent field.
  // A carry out of the significand does the same, so both cases need no special handling.
  const field = tiny ? 0n : BigInt(top + f.bias - 1)
  const packed = (field << BigInt(f.mant)) + sig
  if (packed >= infinity(f, 0)) {
    env.flags |= FLAG.overflow | FLAG.inexact
    const toInf = mode === ROUND.nearest || mode === ROUND.away || (mode === ROUND.up && !sign) || (mode === ROUND.down && sign === 1)
    return toInf ? infinity(f, sign) : zero(f, sign) | (infinity(f, 0) - 1n)
  }
  if (inexact) {
    let under = tiny
    const cut = top - f.mant - exp
    if (env.tinyAfterRounding && top === min - 1 && cut > 0) {
      // With as many bits as a normal number has, would it become one?
      const n = BigInt(cut)
      const part = mant >> n
      if (roundsUp(mode, sign, mant - (part << n), 1n << (n - 1n), (part & 1n) === 1n) && part + 1n === 1n << BigInt(f.mant + 1)) under = false
    }
    env.flags |= FLAG.inexact | (under ? FLAG.underflow : 0)
  }
  return zero(f, sign) | packed
}

const invalid = (f: Format, env: Env): bigint => {
  env.flags |= FLAG.invalid
  return defaultNaN(f)
}

/** The NaN result when any operand is a NaN: signalling ones first, then in operand order. */
function propagate(f: Format, env: Env, ...xs: Unpacked[]): bigint | null {
  const pick = xs.find((x) => x.kind === 'snan') ?? xs.find((x) => x.kind === 'qnan')
  if (!pick) return null
  if (pick.kind === 'snan') env.flags |= FLAG.invalid
  return env.defaultNaN ? defaultNaN(f) : pick.bits | quietBit(f)
}

/** Exact sum of two finite values, times 2^scale, rounded once. */
function sum(a: Unpacked, b: Unpacked, f: Format, env: Env, scale = 0): bigint {
  if (a.kind === 'zero' && b.kind === 'zero') return zero(f, a.sign === b.sign ? a.sign : env.mode === ROUND.down ? 1 : 0)
  const exp = a.kind === 'zero' ? b.exp : b.kind === 'zero' ? a.exp : Math.min(a.exp, b.exp)
  const part = (x: Unpacked) => (x.kind === 'zero' ? 0n : (x.sign ? -x.mant : x.mant) << BigInt(x.exp - exp))
  const total = part(a) + part(b)
  if (total === 0n) return zero(f, env.mode === ROUND.down ? 1 : 0)
  return round(total < 0n ? 1 : 0, total < 0n ? -total : total, exp + scale, f, env)
}

export function add(x: bigint, y: bigint, f: Format, env: Env): bigint {
  const a = unpack(x, f, env)
  const b = unpack(y, f, env)
  const nan = propagate(f, env, a, b)
  if (nan !== null) return nan
  if (a.kind === 'inf') return b.kind === 'inf' && a.sign !== b.sign ? invalid(f, env) : a.bits
  if (b.kind === 'inf') return b.bits
  return sum(a, b, f, env)
}

export function sub(x: bigint, y: bigint, f: Format, env: Env): bigint {
  const b = unpack(y, f, { ...env })
  // Subtraction does not flip the sign of a NaN operand.
  return add(x, b.kind === 'qnan' || b.kind === 'snan' ? y : negate(y, f), f, env)
}

export function mul(x: bigint, y: bigint, f: Format, env: Env): bigint {
  const a = unpack(x, f, env)
  const b = unpack(y, f, env)
  const nan = propagate(f, env, a, b)
  if (nan !== null) return nan
  const sign = (a.sign ^ b.sign) as 0 | 1
  if (a.kind === 'inf' || b.kind === 'inf') return a.kind === 'zero' || b.kind === 'zero' ? invalid(f, env) : infinity(f, sign)
  return round(sign, a.mant * b.mant, a.exp + b.exp, f, env)
}

export function div(x: bigint, y: bigint, f: Format, env: Env): bigint {
  const a = unpack(x, f, env)
  const b = unpack(y, f, env)
  const nan = propagate(f, env, a, b)
  if (nan !== null) return nan
  const sign = (a.sign ^ b.sign) as 0 | 1
  if (a.kind === b.kind && a.kind !== 'number') return invalid(f, env)
  if (a.kind === 'inf') return infinity(f, sign)
  if (a.kind === 'zero' || b.kind === 'inf') return zero(f, sign)
  if (b.kind === 'zero') { env.flags |= FLAG.divideByZero; return infinity(f, sign) }
  const k = 2 * f.mant + 8
  const n = a.mant << BigInt(k)
  const q = n / b.mant
  return round(sign, (q << 1n) | (q * b.mant === n ? 0n : 1n), a.exp - b.exp - k - 1, f, env)
}

export function sqrt(x: bigint, f: Format, env: Env): bigint {
  const a = unpack(x, f, env)
  const nan = propagate(f, env, a)
  if (nan !== null) return nan
  if (a.kind === 'zero') return a.bits
  if (a.sign) return invalid(f, env)
  if (a.kind === 'inf') return a.bits
  // Scale so that the root has more bits than the result needs, keeping the exponent even.
  let k = 2 * f.mant + 8
  if ((a.exp - k) % 2 !== 0) k++
  const n = a.mant << BigInt(k)
  let r = 1n << BigInt((bitLength(n) + 1) >> 1)
  for (;;) {
    const next = (r + n / r) >> 1n
    if (next >= r) break
    r = next
  }
  return round(0, (r << 1n) | (r * r === n ? 0n : 1n), (a.exp - k) / 2 - 1, f, env)
}

/** (addend + x * y) * 2^scale with a single rounding. */
export function fma(addend: bigint, x: bigint, y: bigint, f: Format, env: Env, scale = 0): bigint {
  const c = unpack(addend, f, env)
  const a = unpack(x, f, env)
  const b = unpack(y, f, env)
  const badProduct = (a.kind === 'inf' && b.kind === 'zero') || (a.kind === 'zero' && b.kind === 'inf')
  if (badProduct && c.kind === 'qnan') return invalid(f, env)
  const nan = propagate(f, env, c, a, b)
  if (nan !== null) return nan
  const sign = (a.sign ^ b.sign) as 0 | 1
  if (badProduct) return invalid(f, env)
  if (a.kind === 'inf' || b.kind === 'inf') return c.kind === 'inf' && c.sign !== sign ? invalid(f, env) : infinity(f, sign)
  if (c.kind === 'inf') return c.bits
  const product: Unpacked = { sign, kind: a.kind === 'zero' || b.kind === 'zero' ? 'zero' : 'number', mant: a.mant * b.mant, exp: a.exp + b.exp, bits: 0n }
  return sum(c, product, f, env, scale)
}

/** NZCV as set by VCMP (quiet) and VCMPE (signals on any NaN). */
export function compare(x: bigint, y: bigint, f: Format, env: Env, signalAll: boolean): number {
  const a = unpack(x, f, env)
  const b = unpack(y, f, env)
  const nans = [a, b].filter((v) => v.kind === 'qnan' || v.kind === 'snan')
  if (nans.length) {
    if (signalAll || nans.some((v) => v.kind === 'snan')) env.flags |= FLAG.invalid
    return 0b0011
  }
  // Apart from the sign, IEEE bit patterns sort like integers.
  const key = (v: Unpacked) => { const m = v.bits & ~signBit(f); return v.sign ? -m : m }
  const p = key(a)
  const q = key(b)
  return p === q ? 0b0110 : p < q ? 0b1000 : 0b0010
}

export function convert(x: bigint, from: Format, to: Format, env: Env): bigint {
  const a = unpack(x, from, env)
  if (a.kind === 'qnan' || a.kind === 'snan') {
    if (a.kind === 'snan') env.flags |= FLAG.invalid
    if (env.defaultNaN) return defaultNaN(to)
    const frac = a.bits & ((1n << BigInt(from.mant)) - 1n)
    const d = to.mant - from.mant
    return zero(to, a.sign) | defaultNaN(to) | (d > 0 ? frac << BigInt(d) : frac >> BigInt(-d))
  }
  if (a.kind === 'inf') return infinity(to, a.sign)
  return round(a.sign, a.mant, a.exp, to, env)
}

/**
 * To or from half precision. The alternative format (FPSCR.AHP) has no infinities or NaNs and uses
 * their encodings for larger numbers. Flush-to-zero never applies to the half-precision side.
 */
export function convertHalf(x: bigint, from: Format, to: Format, alternative: boolean, env: Env): bigint {
  const wide = from === F16 ? to : from
  if (from === F16) {
    const inner: Env = { ...env, flushToZero: false }
    const top = alternative && ((x >> 10n) & 31n) === 31n
    const r = top ? round((x >> 15n) & 1n ? 1 : 0, (x & 0x3ffn) | 0x400n, 6, wide, inner) : convert(x, F16, wide, inner)
    env.flags |= inner.flags
    return r
  }
  const a = unpack(x, from, env)
  const inner: Env = { ...env, flushToZero: false }
  const sign = zero(F16, a.sign)
  if (alternative && (a.kind === 'qnan' || a.kind === 'snan')) { env.flags |= FLAG.invalid; return sign }
  if (alternative && a.kind === 'inf') { env.flags |= FLAG.invalid; return sign | 0x7fffn }
  if (a.kind === 'zero') return sign
  if (!alternative || a.kind !== 'number') {
    const r = convert(x, from, F16, inner)
    env.flags |= inner.flags
    return r
  }
  // One more exponent value than IEEE: round as if the format went on, then check the range.
  const big = round(0, a.mant, a.exp, { mant: 10, exp: 6, bias: 15 }, inner, a.sign && inner.mode === ROUND.up ? ROUND.down : a.sign && inner.mode === ROUND.down ? ROUND.up : inner.mode)
  if (big > 0x7fffn) { env.flags |= FLAG.invalid; return sign | 0x7fffn }
  env.flags |= inner.flags
  return sign | big
}

/** Rounds to a whole number in the same format. VRINTX (`exact`) reports inexactness. */
export function roundToWhole(x: bigint, f: Format, env: Env, mode: number, exact: boolean): bigint {
  const a = unpack(x, f, env)
  const nan = propagate(f, env, a)
  if (nan !== null) return nan
  if (a.kind !== 'number' || a.exp >= 0) return a.bits
  const n = BigInt(-a.exp)
  let v = a.mant >> n
  const rem = a.mant - (v << n)
  // -1 rounds to nearest with ties away from zero.
  if (mode < 0 ? rem >= 1n << (n - 1n) : roundsUp(mode, a.sign, rem, 1n << (n - 1n), (v & 1n) === 1n)) v++
  if (exact && rem) env.flags |= FLAG.inexact
  return round(a.sign, v, 0, f, { ...env })
}

/** IEEE 754-2008 maxNum and minNum: a quiet NaN loses to a number. */
export function extremeNumber(x: bigint, y: bigint, f: Format, env: Env, larger: boolean): bigint {
  const a = unpack(x, f, env)
  const b = unpack(y, f, env)
  const quiet = a.kind === 'qnan' ? (b.kind === 'qnan' || b.kind === 'snan' ? null : b) : b.kind === 'qnan' && a.kind !== 'snan' ? a : null
  if (quiet) return quiet.bits
  const nan = propagate(f, env, a, b)
  if (nan !== null) return nan
  const key = (v: Unpacked) => { const m = v.bits & ~signBit(f); return v.sign ? -m - 1n : m }
  return key(a) > key(b) === larger ? a.bits : b.bits
}

/** The larger or smaller number, or a NaN if there is one. +0 is larger than -0. */
export function extreme(x: bigint, y: bigint, f: Format, env: Env, larger: boolean): bigint {
  const a = unpack(x, f, env)
  const b = unpack(y, f, env)
  const nan = propagate(f, env, a, b)
  if (nan !== null) return nan
  const key = (v: Unpacked) => { const m = v.bits & ~signBit(f); return v.sign ? -m - 1n : m }
  return key(a) > key(b) === larger ? a.bits : b.bits
}

/** 8-bit estimate of 1/a, for a in [0.5, 1). The result is 256 to 511. */
export function recipEstimate(a: number): number { return Math.floor((256 * 512) / (Math.floor(a * 512) + 0.5) + 0.5) }
/** The same for 1/sqrt(a), with a in [0.25, 1). */
export function rootEstimate(a: number): number {
  const scale = a < 0.5 ? 512 : 256
  return Math.floor(256 / Math.sqrt((Math.floor(a * scale) + 0.5) / scale) + 0.5)
}

/** FRECPE of A64, which unlike NEON on ARM v7 follows the rounding mode and handles denormals. */
export function reciprocal(x: bigint, f: Format, env: Env): bigint {
  const a = unpack(x, f, env)
  const nan = propagate(f, env, a)
  if (nan !== null) return nan
  if (a.kind === 'inf') return zero(f, a.sign)
  if (a.kind === 'zero') { env.flags |= FLAG.divideByZero; return infinity(f, a.sign) }
  // The value is s * 2^top with s in [1, 2).
  const length = bitLength(a.mant)
  const top = a.exp + length - 1
  if (top < -f.bias - 1) {
    env.flags |= FLAG.overflow | FLAG.inexact
    const toInf = env.mode === ROUND.nearest || (env.mode === ROUND.up && !a.sign) || (env.mode === ROUND.down && a.sign === 1)
    return toInf ? infinity(f, a.sign) : zero(f, a.sign) | (infinity(f, 0) - 1n)
  }
  if (env.flushToZero && top >= f.bias - 1) { env.flags |= FLAG.underflow; return zero(f, a.sign) }
  const lead = Number((a.mant << 52n) >> BigInt(length - 1)) / 2 ** 53
  // Nine significant bits, so the result is exact even when it is denormal.
  return round(a.sign, BigInt(recipEstimate(lead)), -top - 9, f, { ...env, flushToZero: false })
}

/** FRSQRTE of A64. */
export function reciprocalRoot(x: bigint, f: Format, env: Env): bigint {
  const a = unpack(x, f, env)
  const nan = propagate(f, env, a)
  if (nan !== null) return nan
  if (a.kind === 'zero') { env.flags |= FLAG.divideByZero; return infinity(f, a.sign) }
  if (a.sign) return invalid(f, env)
  if (a.kind === 'inf') return 0n
  const length = bitLength(a.mant)
  const top = a.exp + length - 1
  const lead = Number((a.mant << 52n) >> BigInt(length - 1)) / 2 ** 53
  // Make the exponent even, with the value in [0.25, 1).
  const even = (top + 1) % 2 === 0
  return round(0, BigInt(rootEstimate(even ? lead : lead / 2)), -(even ? top + 1 : top + 2) / 2 - 8, f, env)
}

/** FRECPX: 2 to the power of the inverted exponent. */
export function reciprocalExponent(x: bigint, f: Format, env: Env): bigint {
  const a = unpack(x, f, env)
  const nan = propagate(f, env, a)
  if (nan !== null) return nan
  const all = (1n << BigInt(f.exp)) - 1n
  const e = (x >> BigInt(f.mant)) & all
  return zero(f, a.sign) | ((e === 0n ? all - 1n : e ^ all) << BigInt(f.mant))
}

/** Integer (or fixed point with `fraction` bits) to floating point. */
export function fromInt(value: bigint, fraction: number, f: Format, env: Env, mode = env.mode): bigint {
  return round(value < 0n ? 1 : 0, value < 0n ? -value : value, -fraction, f, env, mode)
}

/** Floating point to a saturated integer or fixed-point value. Mode -1 is to nearest with ties away from zero. */
export function toInt(x: bigint, fraction: number, bits: number, signed: boolean, f: Format, env: Env, mode: number): bigint {
  const a = unpack(x, f, env)
  const max = (1n << BigInt(signed ? bits - 1 : bits)) - 1n
  const min = signed ? -(1n << BigInt(bits - 1)) : 0n
  if (a.kind === 'zero') return 0n
  if (a.kind === 'qnan' || a.kind === 'snan') { env.flags |= FLAG.invalid; return 0n }
  if (a.kind === 'inf') { env.flags |= FLAG.invalid; return a.sign ? min : max }
  const shift = a.exp + fraction
  let v: bigint
  let inexact = false
  if (shift >= 0) v = a.mant << BigInt(shift)
  else {
    const n = BigInt(-shift)
    v = a.mant >> n
    const rem = a.mant - (v << n)
    inexact = rem !== 0n
    if (mode < 0 ? rem >= 1n << (n - 1n) : roundsUp(mode, a.sign, rem, 1n << (n - 1n), (v & 1n) === 1n)) v++
  }
  if (a.sign) v = -v
  if (v > max || v < min) { env.flags |= FLAG.invalid; return v > max ? max : min }
  if (inexact) env.flags |= FLAG.inexact
  return v
}
