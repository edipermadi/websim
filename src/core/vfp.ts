import type { Instr } from './decoder'
import { Neon } from './neon'
import { F16, F32, F64, FLAG, ROUND, add, compare, convert, convertHalf, div, extremeNumber, fma, fromInt, mul, negate, roundToWhole, sqrt, sub, toInt, type Env, type Format } from './softfloat'

/** FPSCR bits that can be written: NZCV, QC, AHP, DN, FZ, rounding mode and the exception flags. */
const FPSCR_MASK = 0xffc0009f

/** Value of an 8-bit VMOV constant: ±(16..31)/16 * 2^(-3..4). */
export function expandFpImm(imm8: number): number {
  const exp = ((imm8 >>> 4) & 7) ^ 4
  return (imm8 & 0x80 ? -1 : 1) * ((16 + (imm8 & 15)) / 16) * 2 ** (exp - 3)
}
export function encodeFpImm(value: number): number | null {
  for (let i = 0; i < 256; i++) if (expandFpImm(i) === value) return i
  return null
}

/** Shortest decimal text that identifies a single-precision value. */
export function formatFloat(value: number, single: boolean): string {
  if (Number.isNaN(value)) return 'nan'
  if (!Number.isFinite(value)) return value < 0 ? '-inf' : 'inf'
  if (Object.is(value, -0)) return '-0'
  if (single) for (let p = 1; p < 10; p++) { const v = Number(value.toPrecision(p)); if (Math.fround(v) === value) return String(v) }
  return String(value)
}

/** Rounding mode of each letter in VRINTA, VCVTN and so on; -1 is to nearest with ties away from zero. */
const DIRECTED: Record<string, number> = { a: -1, n: ROUND.nearest, p: ROUND.up, m: ROUND.down, z: ROUND.zero }
/** Instructions that only the Cortex-M7 has. */
export const FPV5_OPS = new Set([...['vseleq', 'vselvs', 'vselge', 'vselgt', 'vmaxnm', 'vminnm', 'vrintr', 'vrintx', 'vrintz'], ...[...'anpm'].flatMap((c) => [`vrint${c}`, `vcvt${c}`])])

/** The floating-point register bank and data-processing instructions. */
export class Fpu {
  /** S0-S31, then the words of D16-D31. */
  readonly words = new Uint32Array(64)
  fpscr = 0
  readonly neon = new Neon(this.words.buffer)
  private readonly singles = new Float32Array(this.words.buffer)
  private readonly doubles = new Float64Array(this.words.buffer)
  private readonly longs = new BigUint64Array(this.words.buffer)

  reset(): void { this.words.fill(0); this.fpscr = 0 }
  save(): Uint32Array { const s = new Uint32Array(65); s.set(this.words); s[64] = this.fpscr; return s }
  restore(s: Uint32Array): void { this.words.set(s.subarray(0, 64)); this.fpscr = s[64] }

  single(n: number): number { return this.singles[n] }
  double(n: number): number { return this.doubles[n] }
  writeStatus(value: number): void { this.fpscr = (value & FPSCR_MASK) >>> 0 }

  private get(n: number, f: Format): bigint { return f === F64 ? this.longs[n] : BigInt(this.words[n]) }
  private set(n: number, f: Format, bits: bigint): void { if (f === F64) this.longs[n] = bits; else this.words[n] = Number(bits) }

  /**
   * Native arithmetic for the common case. It is exact about results only when rounding to nearest
   * with normal inputs and output, and cannot report inexactness, so that flag must already be set.
   */
  private fast(i: Instr): boolean {
    if ((this.fpscr & (0xc00000 | FLAG.inexact)) !== FLAG.inexact) return false
    const wide = i.fp === 64
    const r = wide ? this.doubles : this.singles
    const lo = wide ? 2.2250738585072014e-308 : 1.1754943508222875e-38
    const hi = wide ? Number.MAX_VALUE : 3.4028234663852886e38
    const ok = (v: number) => { const m = Math.abs(v); return m >= lo && m <= hi }
    const a = r[i.rn]
    const b = r[i.rm]
    if (!ok(a) || !ok(b)) return false
    const fit = (v: number) => (wide ? v : Math.fround(v))
    let v: number
    switch (i.op) {
      case 'vadd': v = fit(a + b); break
      case 'vsub': v = fit(a - b); break
      case 'vmul': v = fit(a * b); break
      case 'vdiv': v = fit(a / b); break
      case 'vmla': case 'vmls': {
        const d = r[i.rd]
        const p = fit(a * b)
        if (!ok(d) || !ok(p)) return false
        v = fit(i.op === 'vmla' ? d + p : d - p)
        break
      }
      default: return false
    }
    // The smallest normal may have been rounded up from a tiny value, which would set underflow.
    if (!ok(v) || Math.abs(v) === lo) return false
    r[i.rd] = v
    return true
  }

  execute(i: Instr): void {
    if (i.rn >= 0 && this.fast(i)) return
    const f = i.fp === 64 ? F64 : F32
    const env: Env = { mode: (this.fpscr >>> 22) & 3, flushToZero: (this.fpscr & 0x1000000) !== 0, defaultNaN: (this.fpscr & 0x2000000) !== 0, flags: 0 }
    const n = i.rn >= 0 ? this.get(i.rn, f) : 0n
    const m = i.rm >= 0 && !i.op.startsWith('vcvt') ? this.get(i.rm, f) : 0n
    const d = i.op.startsWith('vcvt') ? 0n : this.get(i.rd, f)
    const neg = (x: bigint) => negate(x, f)
    let res: bigint
    switch (i.op) {
      case 'vadd': res = add(n, m, f, env); break
      case 'vsub': res = sub(n, m, f, env); break
      case 'vmul': res = mul(n, m, f, env); break
      case 'vnmul': res = neg(mul(n, m, f, env)); break
      case 'vdiv': res = div(n, m, f, env); break
      case 'vmla': res = add(d, mul(n, m, f, env), f, env); break
      case 'vmls': res = add(d, neg(mul(n, m, f, env)), f, env); break
      case 'vnmla': res = add(neg(d), neg(mul(n, m, f, env)), f, env); break
      case 'vnmls': res = add(neg(d), mul(n, m, f, env), f, env); break
      case 'vfma': res = fma(d, n, m, f, env); break
      case 'vfms': res = fma(d, neg(n), m, f, env); break
      case 'vfnma': res = fma(neg(d), neg(n), m, f, env); break
      case 'vfnms': res = fma(neg(d), n, m, f, env); break
      case 'vsqrt': res = sqrt(m, f, env); break
      case 'vmov': res = i.useImm ? (f === F64 ? doubleBits(expandFpImm(i.imm)) : singleBits(expandFpImm(i.imm))) : m; break
      case 'vneg': res = neg(m); break
      case 'vabs': res = m & (f === F64 ? 0x7fffffffffffffffn : 0x7fffffffn); break
      case 'vcmp': case 'vcmpe': {
        const nzcv = compare(d, i.useImm ? 0n : m, f, env, i.op === 'vcmpe')
        this.fpscr = ((this.fpscr & 0x0fffffff) | (nzcv << 28) | env.flags) >>> 0
        return
      }
      case 'vmaxnm': case 'vminnm': res = extremeNumber(n, m, f, env, i.op === 'vmaxnm'); break
      case 'vrinta': case 'vrintn': case 'vrintp': case 'vrintm': case 'vrintz': case 'vrintr': case 'vrintx':
        res = roundToWhole(m, f, env, DIRECTED[i.op[5]] ?? env.mode, i.op === 'vrintx')
        break
      case 'vcvtb': case 'vcvtt': this.half(i, env); return
      default: this.convert(i, env); return
    }
    this.set(i.rd, f, res)
    this.fpscr = (this.fpscr | env.flags) >>> 0
  }

  /** VCVT and VCVTR; `types` is for example `.s32.f64`, destination first. */
  private convert(i: Instr, env: Env): void {
    const [to, from] = i.types.slice(1).split('.')
    const format = (t: string) => (t === 'f64' ? F64 : F32)
    if (to[0] === 'f' && from[0] === 'f') this.set(i.rd, format(to), convert(this.get(i.rm, format(from)), format(from), format(to), env))
    else if (to[0] === 'f') {
      const bits = Number(from.slice(1))
      const raw = BigInt(this.words[this.index(i.rm, i.fixed && to === 'f64')])
      const value = from[0] === 's' ? BigInt.asIntN(bits, raw) : BigInt.asUintN(bits, raw)
      // Fixed-point sources always round to nearest; integers follow FPSCR.
      this.set(i.rd, format(to), fromInt(value, i.imm, format(to), env, i.fixed ? ROUND.nearest : env.mode))
    } else {
      const f = format(from)
      const signed = to[0] === 's'
      const v = toInt(this.get(i.rm, f), i.imm, Number(to.slice(1)), signed, f, env, i.op === 'vcvtr' ? env.mode : DIRECTED[i.op[4]] ?? ROUND.zero)
      if (i.fixed && f === F64) this.longs[i.rd] = BigInt.asUintN(64, v)
      else this.words[i.rd] = Number(BigInt.asUintN(32, v))
    }
    this.fpscr = (this.fpscr | env.flags) >>> 0
  }

  /** VCVTB and VCVTT use the bottom or top half of an S register as the half-precision number. */
  private half(i: Instr, env: Env): void {
    const wide = i.fp === 64 ? F64 : F32
    const alternative = (this.fpscr & 0x4000000) !== 0
    const shift = i.op === 'vcvtt' ? 16 : 0
    if (i.types.startsWith('.f16')) {
      const v = Number(convertHalf(this.get(i.rm, wide), wide, F16, alternative, env))
      this.words[i.rd] = (this.words[i.rd] & ~(0xffff << shift)) | (v << shift)
    } else this.set(i.rd, wide, convertHalf(BigInt((this.words[i.rm] >>> shift) & 0xffff), F16, wide, alternative, env))
    this.fpscr = (this.fpscr | env.flags) >>> 0
  }

  private index(n: number, wide: boolean): number { return wide ? n * 2 : n }
}

const scratch = new DataView(new ArrayBuffer(8))
export const halfBits = (v: number): bigint => convertHalf(doubleBits(v), F64, F16, false, { mode: 0, flushToZero: false, defaultNaN: false, flags: 0 })
/** The number that 16 bits stand for. */
export function halfValue(bits: number): number {
  const e = (bits >> 10) & 31, m = bits & 1023
  return (bits & 0x8000 ? -1 : 1) * (e === 31 ? (m ? NaN : Infinity) : e ? (1024 + m) * 2 ** (e - 25) : m * 2 ** -24)
}
/** Shortest decimal text that identifies a half-precision value. */
export function formatHalf(bits: number): string {
  const value = halfValue(bits)
  if (value && Number.isFinite(value)) for (let p = 1; p < 6; p++) { const v = Number(value.toPrecision(p)); if (Number(halfBits(v)) === bits) return String(v) }
  return formatFloat(value, false)
}
export function singleBits(v: number): bigint { scratch.setFloat32(0, v); return BigInt(scratch.getUint32(0)) }
export function doubleBits(v: number): bigint { scratch.setFloat64(0, v); return scratch.getBigUint64(0) }
