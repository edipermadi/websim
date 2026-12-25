import type { NeonOp } from './decoder-neon'
import { F32, FLAG, ROUND, add, compare, convert, defaultNaN, div, fma, fromInt, mul, negate, sub, toInt, type Env, type Format } from './softfloat'

const F16: Format = { mant: 10, exp: 5, bias: 15 }
const QC = 1 << 27

/** What a lane operation needs to know about its elements. */
interface Lane { bits: number; signed: boolean; imm: number; sat(v: bigint, bits?: number, signed?: boolean): bigint; env: Env }
type LaneOp = (a: bigint, b: bigint, d: bigint, c: Lane) => bigint

const abs = (v: bigint) => (v < 0n ? -v : v)
const all = (yes: boolean) => (yes ? -1n : 0n)
const half = (bits: number) => 1n << BigInt(bits - 1)
const unsigned = (v: bigint, bits: number) => BigInt.asUintN(bits, v)

function shiftBy(v: bigint, amount: number, rounding: boolean): bigint {
  if (amount >= 0) return v << BigInt(amount)
  return (v + (rounding ? 1n << BigInt(-amount - 1) : 0n)) >> BigInt(-amount)
}
/** Register shifts take a signed amount from the low byte of the element. */
const amountOf = (b: bigint) => Number(BigInt.asIntN(8, b))

function polynomial(a: bigint, b: bigint): bigint {
  let r = 0n
  for (let k = 0n; k < 8n; k++) if ((b >> k) & 1n) r ^= BigInt.asUintN(8, a) << k
  return r
}

/** Integer operations on corresponding elements. Results are truncated to the destination size. */
const INTEGER: Record<string, LaneOp> = {
  vadd: (a, b) => a + b, vsub: (a, b) => a - b, vaddl: (a, b) => a + b, vaddw: (a, b) => a + b, vsubl: (a, b) => a - b, vsubw: (a, b) => a - b,
  vhadd: (a, b) => (a + b) >> 1n, vrhadd: (a, b) => (a + b + 1n) >> 1n, vhsub: (a, b) => (a - b) >> 1n,
  vqadd: (a, b, _d, c) => c.sat(a + b), vqsub: (a, b, _d, c) => c.sat(a - b),
  vand: (a, b) => a & b, vbic: (a, b) => a & ~b, vorr: (a, b) => a | b, vorn: (a, b) => a | ~b, veor: (a, b) => a ^ b,
  vbsl: (a, b, d) => (a & d) | (b & ~d), vbit: (a, b, d) => (a & b) | (d & ~b), vbif: (a, b, d) => (a & ~b) | (d & b),
  vcgt: (a, b) => all(a > b), vcge: (a, b) => all(a >= b), vceq: (a, b) => all(a === b), vcle: (a, b) => all(a <= b), vclt: (a, b) => all(a < b), vtst: (a, b) => all((a & b) !== 0n),
  vmax: (a, b) => (a > b ? a : b), vmin: (a, b) => (a < b ? a : b), vpmax: (a, b) => (a > b ? a : b), vpmin: (a, b) => (a < b ? a : b), vpadd: (a, b) => a + b,
  vabd: (a, b) => abs(a - b), vaba: (a, b, d) => d + abs(a - b), vabdl: (a, b) => abs(a - b), vabal: (a, b, d) => d + abs(a - b),
  vmul: (a, b) => a * b, vmla: (a, b, d) => d + a * b, vmls: (a, b, d) => d - a * b, vmull: (a, b) => a * b, vmlal: (a, b, d) => d + a * b, vmlsl: (a, b, d) => d - a * b,
  vqdmulh: (a, b, _d, c) => c.sat((2n * a * b) >> BigInt(c.bits)), vqrdmulh: (a, b, _d, c) => c.sat((2n * a * b + half(c.bits)) >> BigInt(c.bits)),
  vqdmull: (a, b, _d, c) => c.sat(2n * a * b, 2 * c.bits), vqdmlal: (a, b, d, c) => c.sat(d + c.sat(2n * a * b, 2 * c.bits), 2 * c.bits), vqdmlsl: (a, b, d, c) => c.sat(d - c.sat(2n * a * b, 2 * c.bits), 2 * c.bits),
  vaddhn: (a, b, _d, c) => (a + b) >> BigInt(c.bits), vraddhn: (a, b, _d, c) => (a + b + half(c.bits)) >> BigInt(c.bits),
  vsubhn: (a, b, _d, c) => (a - b) >> BigInt(c.bits), vrsubhn: (a, b, _d, c) => (a - b + half(c.bits)) >> BigInt(c.bits),
  // Register shifts: a is the value (Vm), b the amount (Vn).
  vshl: (a, b) => shiftBy(a, amountOf(b), false), vrshl: (a, b) => shiftBy(a, amountOf(b), true),
  vqshl: (a, b, _d, c) => (amountOf(b) > 0 ? c.sat(shiftBy(a, amountOf(b), false)) : shiftBy(a, amountOf(b), false)),
  vqrshl: (a, b, _d, c) => (amountOf(b) > 0 ? c.sat(shiftBy(a, amountOf(b), false)) : shiftBy(a, amountOf(b), true)),
}

/** Operations on one source element; b is unused. */
const UNARY: Record<string, LaneOp> = {
  vabs: (a) => abs(a), vneg: (a) => -a, vqabs: (a, _b, _d, c) => c.sat(abs(a)), vqneg: (a, _b, _d, c) => c.sat(-a), vmvn: (a) => ~a,
  vcnt: (a) => { let n = 0n; for (let v = unsigned(a, 8); v; v &= v - 1n) n++; return n },
  vclz: (a, _b, _d, c) => BigInt(c.bits - (a === 0n ? 0 : unsigned(a, c.bits).toString(2).length)),
  vcls: (a, _b, _d, c) => { const v = a < 0n ? ~a : a; return BigInt(c.bits - 1 - (v === 0n ? 0 : v.toString(2).length)) },
  vmovn: (a) => a, vmovl: (a) => a, vqmovn: (a, _b, _d, c) => c.sat(a, c.bits), vqmovun: (a, _b, _d, c) => c.sat(a, c.bits, false),
  vrecpe: (a) => { const v = unsigned(a, 32); return v < 0x80000000n ? 0xffffffffn : BigInt(recipEstimate(Number(v) / 2 ** 32)) << 23n },
  vrsqrte: (a) => { const v = unsigned(a, 32); return v < 0x40000000n ? 0xffffffffn : BigInt(rootEstimate(Number(v) / 2 ** 32)) << 23n },
}

const SHIFT: Record<string, LaneOp> = {
  vshr: (a, _b, _d, c) => shiftBy(a, -c.imm, false), vrshr: (a, _b, _d, c) => shiftBy(a, -c.imm, true),
  vsra: (a, _b, d, c) => d + shiftBy(a, -c.imm, false), vrsra: (a, _b, d, c) => d + shiftBy(a, -c.imm, true),
  vshl: (a, _b, _d, c) => a << BigInt(c.imm), vshll: (a, _b, _d, c) => a << BigInt(c.imm),
  vqshl: (a, _b, _d, c) => c.sat(a << BigInt(c.imm)), vqshlu: (a, _b, _d, c) => c.sat(a << BigInt(c.imm), c.bits, false),
  vsri: (a, _b, d, c) => { const m = unsigned(-1n, c.bits) >> BigInt(c.imm); return (unsigned(a, c.bits) >> BigInt(c.imm)) | (d & ~m) },
  vsli: (a, _b, d, c) => (a << BigInt(c.imm)) | (d & ((1n << BigInt(c.imm)) - 1n)),
  vshrn: (a, _b, _d, c) => shiftBy(a, -c.imm, false), vrshrn: (a, _b, _d, c) => shiftBy(a, -c.imm, true),
  vqshrn: (a, _b, _d, c) => c.sat(shiftBy(a, -c.imm, false), c.bits), vqrshrn: (a, _b, _d, c) => c.sat(shiftBy(a, -c.imm, true), c.bits),
  vqshrun: (a, _b, _d, c) => c.sat(shiftBy(a, -c.imm, false), c.bits, false), vqrshrun: (a, _b, _d, c) => c.sat(shiftBy(a, -c.imm, true), c.bits, false),
}

/** The architecture's 8-bit estimates, for inputs in [0.5, 1) and [0.25, 1). Results are 256 to 511. */
function recipEstimate(a: number): number { return Math.floor((256 * 512) / (Math.floor(a * 512) + 0.5) + 0.5) }
function rootEstimate(a: number): number {
  const scale = a < 0.5 ? 512 : 256
  return Math.floor(256 / Math.sqrt((Math.floor(a * scale) + 0.5) / scale) + 0.5)
}

const f32 = (v: number): bigint => { scratch.setFloat32(0, v); return BigInt(scratch.getUint32(0)) }
const scratch = new DataView(new ArrayBuffer(8))
const NAN = defaultNaN(F32)
const magnitude = (v: bigint) => v & 0x7fffffffn
const isNaN32 = (v: bigint) => magnitude(v) > 0x7f800000n
const isSignalling = (v: bigint) => isNaN32(v) && !(v & 0x400000n)

/** NEON always flushes denormals to zero. */
function flush(v: bigint, env: Env): bigint {
  const m = magnitude(v)
  if (m === 0n || m >= 0x800000n) return v
  env.flags |= FLAG.inputDenormal
  return v & 0x80000000n
}

function extreme(a: bigint, b: bigint, env: Env, larger: boolean): bigint {
  a = flush(a, env)
  b = flush(b, env)
  if (isNaN32(a) || isNaN32(b)) {
    if (isSignalling(a) || isSignalling(b)) env.flags |= FLAG.invalid
    return NAN
  }
  const key = (v: bigint) => (v & 0x80000000n ? -magnitude(v) - 1n : magnitude(v))
  return key(a) > key(b) === larger ? a : b
}
const product = (a: bigint, b: bigint) => {
  const zero = (v: bigint) => magnitude(v) < 0x800000n
  const inf = (v: bigint) => magnitude(v) === 0x7f800000n
  return (zero(a) && inf(b)) || (inf(a) && zero(b))
}
const noteDenormals = (env: Env, ...vs: bigint[]) => { for (const v of vs) flush(v, env) }
const less = (a: bigint, b: bigint, env: Env, signal: boolean) => compare(a, b, F32, env, signal)

const FLOAT: Record<string, LaneOp> = {
  vadd: (a, b, _d, c) => add(a, b, F32, c.env), vpadd: (a, b, _d, c) => add(a, b, F32, c.env), vsub: (a, b, _d, c) => sub(a, b, F32, c.env), vmul: (a, b, _d, c) => mul(a, b, F32, c.env),
  vmla: (a, b, d, c) => add(d, mul(a, b, F32, c.env), F32, c.env), vmls: (a, b, d, c) => sub(d, mul(a, b, F32, c.env), F32, c.env),
  vfma: (a, b, d, c) => fma(d, a, b, F32, c.env), vfms: (a, b, d, c) => fma(d, negate(a, F32), b, F32, c.env),
  vabd: (a, b, _d, c) => magnitude(sub(a, b, F32, c.env)),
  vmax: (a, b, _d, c) => extreme(a, b, c.env, true), vmin: (a, b, _d, c) => extreme(a, b, c.env, false), vpmax: (a, b, _d, c) => extreme(a, b, c.env, true), vpmin: (a, b, _d, c) => extreme(a, b, c.env, false),
  // compare() returns NZCV: 0110 equal, 1000 less, 0010 greater, 0011 unordered.
  vceq: (a, b, _d, c) => all(less(a, b, c.env, false) === 6), vcge: (a, b, _d, c) => all([6, 2].includes(less(a, b, c.env, true))), vcgt: (a, b, _d, c) => all(less(a, b, c.env, true) === 2),
  vcle: (a, b, _d, c) => all([6, 8].includes(less(a, b, c.env, true))), vclt: (a, b, _d, c) => all(less(a, b, c.env, true) === 8),
  vacge: (a, b, _d, c) => all([6, 2].includes(less(magnitude(a), magnitude(b), c.env, true))), vacgt: (a, b, _d, c) => all(less(magnitude(a), magnitude(b), c.env, true) === 2),
  vrecps: (a, b, _d, c) => { if (product(a, b)) { noteDenormals(c.env, a, b); return f32(2) } return sub(f32(2), mul(a, b, F32, c.env), F32, c.env) },
  vrsqrts: (a, b, _d, c) => { if (product(a, b)) { noteDenormals(c.env, a, b); return f32(1.5) } return div(sub(f32(3), mul(a, b, F32, c.env), F32, c.env), f32(2), F32, c.env) },
  vabs: (a) => magnitude(a), vneg: (a) => negate(a, F32),
  vrecpe: (v, _b, _d, { env }) => {
    const a = flush(v, env)
    const sign = a & 0x80000000n
    const exp = Number(magnitude(a) >> 23n)
    if (isNaN32(a)) { if (isSignalling(a)) env.flags |= FLAG.invalid; return NAN }
    if (magnitude(a) === 0n) { env.flags |= FLAG.divideByZero; return sign | 0x7f800000n }
    if (exp === 255) return sign
    if (exp >= 253) { env.flags |= FLAG.underflow; return sign }
    const e = recipEstimate((Number(a & 0x7fffffn) / 2 ** 23 + 1) / 2)
    return sign | (BigInt(253 - exp) << 23n) | (BigInt(e & 255) << 15n)
  },
  vrsqrte: (v, _b, _d, { env }) => {
    const a = flush(v, env)
    const exp = Number(magnitude(a) >> 23n)
    if (isNaN32(a)) { if (isSignalling(a)) env.flags |= FLAG.invalid; return NAN }
    if (magnitude(a) === 0n) { env.flags |= FLAG.divideByZero; return (a & 0x80000000n) | 0x7f800000n }
    if (a & 0x80000000n) { env.flags |= FLAG.invalid; return NAN }
    if (exp === 255) return 0n
    const e = rootEstimate((Number(a & 0x7fffffn) / 2 ** 23 + 1) / (exp & 1 ? 4 : 2))
    return (BigInt((380 - exp) >> 1) << 23n) | (BigInt(e & 255) << 15n)
  },
}

type Views = Record<number, Uint8Array | Uint16Array | Uint32Array | BigUint64Array>

/** Executes data-processing instructions on the register bank, and returns the new FPSCR. */
export class Neon {
  private readonly views: Views
  constructor(private readonly buffer: ArrayBufferLike) {
    this.views = { 8: new Uint8Array(buffer), 16: new Uint16Array(buffer), 32: new Uint32Array(buffer), 64: new BigUint64Array(buffer) }
  }

  /** Element `e` counting from the start of register Dd; it may run on into the next register. */
  get(d: number, e: number, bits: number, signed = false): bigint {
    const v = BigInt(this.views[bits][d * (64 / bits) + e])
    return signed ? BigInt.asIntN(bits, v) : v
  }
  set(d: number, e: number, bits: number, v: bigint): void {
    const i = d * (64 / bits) + e
    if (bits === 64) (this.views[64] as BigUint64Array)[i] = v
    else (this.views[bits] as Uint32Array)[i] = Number(BigInt.asUintN(bits, v))
  }

  execute(op: NeonOp, fpscr: number): number {
    const env: Env = { mode: ROUND.nearest, flushToZero: true, defaultNaN: true, flags: 0 }
    let saturated = false
    if (op.modImm) {
      const { name, value } = op.modImm
      for (let k = 0; k < (op.q ? 2 : 1); k++) {
        const old = this.get(op.d + k, 0, 64)
        this.set(op.d + k, 0, 64, name === 'vorr' ? old | value : name === 'vbic' ? old & ~value : value)
      }
      return fpscr
    }
    const e = op.entry!
    const { bits, form, name } = e
    const bytes = op.q ? 16 : 8
    const lanes = (bytes * 8) / bits
    const type = e.type
    const signed = /^s/.test(type)
    const isFloat = type === 'f32'
    const c: Lane = {
      bits, signed, imm: op.imm, env,
      sat: (v, b = bits, s = signed) => {
        const max = (1n << BigInt(s ? b - 1 : b)) - 1n
        const min = s ? -max - 1n : 0n
        if (v > max || v < min) { saturated = true; return v > max ? max : min }
        return v
      },
    }
    /** Computes every result before writing, because the destination may also be a source. */
    const fill = (count: number, outBits: number, f: (k: number) => bigint) => {
      const res = Array.from({ length: count }, (_, k) => f(k))
      res.forEach((v, k) => this.set(op.d, k, outBits, v))
    }
    const fn = isFloat ? FLOAT[name] : INTEGER[name]
    const D = (k: number, b = bits) => this.get(op.d, k, b, signed)
    const N = (k: number, b = bits) => this.get(op.n, k, b, signed)
    const M = (k: number, b = bits) => this.get(op.m, k, b, signed)

    switch (form) {
      case '3':
        if (e.dOnly) { fill(lanes, bits, (k) => { const src = k < lanes / 2 ? N : M; const at = 2 * (k % (lanes / 2)); return fn(src(at), src(at + 1), 0n, c) }); break }
        if (type === 'p8') { fill(lanes, 8, (k) => polynomial(N(k), M(k))); break }
        if (type === '') { fill(bytes / 8, 64, (k) => fn(N(k, 64), M(k, 64), D(k, 64), c)); break }
        if (isFloat && this.fastFloat(op, name, lanes, fpscr)) break
        fill(lanes, bits, (k) => fn(N(k), M(k), D(k), c))
        break
      case '3r': fill(lanes, bits, (k) => fn(M(k), this.get(op.n, k, bits), 0n, c)); break
      case 'L': fill(64 / bits, 2 * bits, (k) => (type === 'p8' ? polynomial(N(k), M(k)) : fn(N(k), M(k), D(k, 2 * bits), c))); break
      case 'W': fill(64 / bits, 2 * bits, (k) => fn(N(k, 2 * bits), M(k), 0n, c)); break
      case 'N': fill(64 / bits, bits, (k) => fn(N(k, 2 * bits), M(k, 2 * bits), 0n, c)); break
      case 'S': case 'LS': {
        const s = M(op.imm)
        if (form === 'S') fill(lanes, bits, (k) => fn(N(k), s, D(k), c))
        else fill(64 / bits, 2 * bits, (k) => fn(N(k), s, D(k, 2 * bits), c))
        break
      }
      case '2': this.twoRegisters(op, fill, c, lanes, signed); break
      case '2z': fill(lanes, bits, (k) => fn(M(k), 0n, 0n, c)); break
      case '2n':
        if (type === 'f16.f32') {
          // Denormal inputs are flushed, but half-precision results are not.
          fill(4, 16, (k) => convert(flush(M(k, 32), env), F32, F16, Object.assign(env, { flushToZero: false })))
        } else fill(64 / bits, bits, (k) => UNARY[name](M(k, 2 * bits), 0n, 0n, c))
        break
      case '2l':
        if (type === 'f32.f16') { env.flushToZero = false; fill(4, 32, (k) => convert(this.get(op.m, k, 16), F16, F32, env)) }
        else fill(64 / bits, 2 * bits, (k) => M(k))
        break
      case '2li': case 'sll': fill(64 / bits, 2 * bits, (k) => SHIFT.vshll(M(k), 0n, 0n, c)); break
      case 'sr': case 'sl': fill(lanes, bits, (k) => SHIFT[name](M(k), 0n, D(k), c)); break
      case 'srn': fill(64 / bits, bits, (k) => SHIFT[name](M(k, 2 * bits), 0n, 0n, c)); break
      case 'fx': this.fixed(type, op.imm, lanes, fill, op, env); break
      case 'ext': fill(bytes, 8, (k) => (k + op.imm < bytes ? this.get(op.n, k + op.imm, 8) : this.get(op.m, k + op.imm - bytes, 8))); break
      case 'tbl':
        fill(8, 8, (k) => { const i = Number(this.get(op.m, k, 8)); return i < 8 * op.imm ? this.get(op.n, i, 8) : name === 'vtbx' ? this.get(op.d, k, 8) : 0n })
        break
      case 'dup': { const v = this.get(op.m, op.imm, bits); fill(lanes, bits, () => v); break }
    }
    return (fpscr | env.flags | (saturated ? QC : 0)) >>> 0
  }

  /** Native arithmetic for normal values, once inexactness no longer needs to be detected. */
  private fastFloat(op: NeonOp, name: string, lanes: number, fpscr: number): boolean {
    if (!(fpscr & FLAG.inexact) || (name !== 'vadd' && name !== 'vsub' && name !== 'vmul' && name !== 'vmla' && name !== 'vmls')) return false
    const r = this.floats
    const ok = (v: number) => { const m = Math.abs(v); return m > 1.1754943508222875e-38 && m < 3.4028234663852886e38 }
    const res: number[] = []
    for (let k = 0; k < lanes; k++) {
      const a = r[2 * op.n + k]
      const b = r[2 * op.m + k]
      if (!ok(a) || !ok(b)) return false
      let v = name === 'vadd' ? a + b : name === 'vsub' ? a - b : a * b
      if (name === 'vmla' || name === 'vmls') {
        const d = r[2 * op.d + k]
        const p = Math.fround(v)
        if (!ok(d) || !ok(p)) return false
        v = name === 'vmla' ? d + p : d - p
      }
      v = Math.fround(v)
      if (!ok(v)) return false
      res.push(v)
    }
    for (let k = 0; k < lanes; k++) r[2 * op.d + k] = res[k]
    return true
  }
  private get floats(): Float32Array { return (this.floatView ??= new Float32Array(this.buffer)) }
  private floatView?: Float32Array

  private fixed(type: string, fraction: number, lanes: number, fill: (n: number, b: number, f: (k: number) => bigint) => void, op: NeonOp, env: Env): void {
    if (type.startsWith('f32')) fill(lanes, 32, (k) => fromInt(this.get(op.m, k, 32, type === 'f32.s32'), fraction, F32, env))
    else fill(lanes, 32, (k) => toInt(this.get(op.m, k, 32), fraction, 32, type[0] === 's', F32, env, ROUND.zero))
  }

  private twoRegisters(op: NeonOp, fill: (n: number, b: number, f: (k: number) => bigint) => void, c: Lane, lanes: number, signed: boolean): void {
    const { name, bits, type } = op.entry!
    const M = (k: number, s = signed) => this.get(op.m, k, bits, s)
    switch (name) {
      case 'vrev64': case 'vrev32': case 'vrev16': {
        const group = Number(name.slice(4)) / bits
        fill(lanes, bits, (k) => M(k - (k % group) + (group - 1 - (k % group))))
        return
      }
      case 'vpaddl': fill(lanes / 2, 2 * bits, (k) => M(2 * k) + M(2 * k + 1)); return
      case 'vpadal': fill(lanes / 2, 2 * bits, (k) => this.get(op.d, k, 2 * bits) + M(2 * k) + M(2 * k + 1)); return
      case 'vswp': case 'vtrn': case 'vuzp': case 'vzip': {
        const d = Array.from({ length: lanes }, (_, k) => this.get(op.d, k, bits))
        const m = Array.from({ length: lanes }, (_, k) => M(k))
        const both = name === 'vuzp' ? [...d, ...m] : d.flatMap((v, k) => [v, m[k]])
        for (let k = 0; k < lanes; k++) {
          const [x, y] = name === 'vswp' ? [m[k], d[k]]
            : name === 'vtrn' ? (k & 1 ? [m[k - 1], m[k]] : [d[k], d[k + 1]])
              : name === 'vuzp' ? [both[2 * k], both[2 * k + 1]] : [both[k], both[lanes + k]]
          this.set(op.d, k, bits, x)
          this.set(op.m, k, bits, y)
        }
        return
      }
      case 'vcvt': this.fixed(type, 0, lanes, fill, op, c.env); return
      default: fill(lanes, bits, (k) => (type === 'f32' ? FLOAT : UNARY)[name](M(k), 0n, 0n, c))
    }
  }
}
