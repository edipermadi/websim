import { INTEGER, SHIFT, UNARY, polynomial, type Lane, type LaneOp } from '../core/neon'
import {
  F16, F32, F64, FLAG, ROUND, add, compare, convert, convertHalf, div, extreme, extremeNumber, fma, fromInt, mul, negate, reciprocal, reciprocalExponent, reciprocalRoot, roundToWhole, sqrt, sub, toInt,
  type Env, type Format,
} from '../core/softfloat'
import { doubleBits, expandFpImm, halfBits, singleBits } from '../core/vfp'
import { executeCrypto } from './crypto'
import { expandBytes, imm8Of, indexOf, isArmv82, type Form } from './simd'

/** Bits that can be set: AHP, DN, FZ, the rounding mode and FZ16; and QC with the exception flags. */
const FPCR_MASK = 0x07c80000
const FPSR_MASK = 0x0800009f
const QC = 1 << 27

/** The general registers, flags and memory of the machine. */
export interface Host {
  get(n: number, sf: boolean): bigint
  set(n: number, sf: boolean, v: bigint): void
  holds(cond: number): boolean
  nzcv: number
}

/** What integer instructions do with a lane, from the ARM v7 table, and whether lanes are signed. */
const LANES: Record<string, [name: string, signed: boolean]> = {}
const both = (names: string, target = names) => { for (const s of 'su') names.split(' ').forEach((n, k) => { LANES[s + n] = [`v${target.split(' ')[k]}`, s === 's'] }) }
both('hadd rhadd hsub max min abd aba', 'hadd rhadd hsub max min abd aba')
both('qadd qsub')
both('shl qshl rshl qrshl', 'shl qshl rshl qrshl')
both('maxp minp addl addw subl subw abal abdl mlal mlsl mull', 'pmax pmin addl addw subl subw abal abdl mlal mlsl mull')
for (const [n, target, signed] of [
  ['cmgt', 'cgt', true], ['cmhi', 'cgt', false], ['cmge', 'cge', true], ['cmhs', 'cge', false], ['cmeq', 'ceq', false], ['cmtst', 'tst', false], ['cmlt', 'clt', true], ['cmle', 'cle', true],
  ['add', 'add', false], ['sub', 'sub', false], ['addp', 'padd', false], ['mul', 'mul', false], ['mla', 'mla', false], ['mls', 'mls', false], ['sqdmulh', 'qdmulh', true], ['sqrdmulh', 'qrdmulh', true],
  ['sqdmull', 'qdmull', true], ['sqdmlal', 'qdmlal', true], ['sqdmlsl', 'qdmlsl', true], ['addhn', 'addhn', false], ['raddhn', 'raddhn', false], ['subhn', 'subhn', false], ['rsubhn', 'rsubhn', false],
  ['and', 'and', false], ['bic', 'bic', false], ['orr', 'orr', false], ['orn', 'orn', false], ['eor', 'eor', false], ['bsl', 'bsl', false], ['bit', 'bit', false], ['bif', 'bif', false],
] as const) LANES[n] = [`v${target}`, signed]

const reverseBits = (a: bigint) => { let r = 0n; for (let k = 0n; k < 8n; k++) r |= ((a >> k) & 1n) << (7n - k); return r }
const ONE: Record<string, [f: LaneOp, signed: boolean]> = {
  abs: [UNARY.vabs, true], neg: [UNARY.vneg, true], sqabs: [UNARY.vqabs, true], sqneg: [UNARY.vqneg, true], not: [UNARY.vmvn, false], orr: [(a) => a, false], rbit: [reverseBits, false],
  cnt: [UNARY.vcnt, false], clz: [UNARY.vclz, false], cls: [UNARY.vcls, true], urecpe: [UNARY.vrecpe, false], ursqrte: [UNARY.vrsqrte, false],
  xtn: [UNARY.vmovn, false], sqxtn: [UNARY.vqmovn, true], uqxtn: [UNARY.vqmovn, false], sqxtun: [UNARY.vqmovun, true],
  suqadd: [(a, _b, d, c) => c.sat(BigInt.asIntN(c.bits, d) + BigInt.asUintN(c.bits, a), c.bits, true), false], usqadd: [(a, _b, d, c) => c.sat(BigInt.asUintN(c.bits, d) + BigInt.asIntN(c.bits, a), c.bits, false), false],
}
/** Shifts by a constant: the ARM v7 function, and whether lanes are signed. */
const SHIFTS: Record<string, [name: string, signed: boolean]> = {
  shl: ['vshl', false], sli: ['vsli', false], sri: ['vsri', false], sqshlu: ['vqshlu', true], shrn: ['vshrn', false], rshrn: ['vrshrn', false], sqshrun: ['vqshrun', true], sqrshrun: ['vqrshrun', true],
}
for (const s of 'su') for (const n of ['shr', 'sra', 'rshr', 'rsra', 'qshl', 'qshrn', 'qrshrn', 'shll']) SHIFTS[s + n] = [`v${n}`, s === 's']

/** The rounding mode of each letter in frinta, fcvtns and so on; -1 is to nearest with ties away from zero. */
const DIRECTED: Record<string, number> = { a: -1, n: ROUND.nearest, p: ROUND.up, m: ROUND.down, z: ROUND.zero }
const formatOf = (bits: number): Format => (bits === 64 ? F64 : bits === 16 ? F16 : F32)
const magnitude = (v: bigint, f: Format) => v & ((1n << BigInt(f.mant + f.exp)) - 1n)
const real = (v: number, f: Format) => (f === F64 ? doubleBits(v) : f === F16 ? halfBits(v) : singleBits(v))
const all = (yes: boolean) => (yes ? -1n : 0n)

type FloatOp = (a: bigint, b: bigint, d: bigint, f: Format, env: Env) => bigint
/** Zero times infinity, which some instructions treat specially. */
const odd = (a: bigint, b: bigint, f: Format, env: Env) => {
  const quiet: Env = { ...env }
  const inf = (v: bigint) => magnitude(v, f) === magnitude(real(Infinity, f), f)
  const zero = (v: bigint) => compare(v, 0n, f, quiet, false) === 6
  const yes = (inf(a) && zero(b)) || (inf(b) && zero(a))
  if (yes) env.flags |= quiet.flags
  return yes
}
/** compare() returns NZCV: 0110 equal, 1000 less, 0010 greater, 0011 unordered. */
const FLOAT: Record<string, FloatOp> = {
  fadd: (a, b, _d, f, e) => add(a, b, f, e), fsub: (a, b, _d, f, e) => sub(a, b, f, e), fmul: (a, b, _d, f, e) => mul(a, b, f, e), fdiv: (a, b, _d, f, e) => div(a, b, f, e),
  fnmul: (a, b, _d, f, e) => negate(mul(a, b, f, e), f), fabd: (a, b, _d, f, e) => magnitude(sub(a, b, f, e), f),
  fmulx: (a, b, _d, f, e) => (odd(a, b, f, e) ? real(a >> BigInt(f.mant + f.exp) === b >> BigInt(f.mant + f.exp) ? 2 : -2, f) : mul(a, b, f, e)),
  fmla: (a, b, d, f, e) => fma(d, a, b, f, e), fmls: (a, b, d, f, e) => fma(d, negate(a, f), b, f, e),
  fmax: (a, b, _d, f, e) => extreme(a, b, f, e, true), fmin: (a, b, _d, f, e) => extreme(a, b, f, e, false),
  fmaxnm: (a, b, _d, f, e) => extremeNumber(a, b, f, e, true), fminnm: (a, b, _d, f, e) => extremeNumber(a, b, f, e, false),
  frecps: (a, b, _d, f, e) => (odd(a, b, f, e) ? real(2, f) : fma(real(2, f), negate(a, f), b, f, e)),
  frsqrts: (a, b, _d, f, e) => (odd(a, b, f, e) ? real(1.5, f) : fma(real(3, f), negate(a, f), b, f, e, -1)),
  fcmeq: (a, b, _d, f, e) => all(compare(a, b, f, e, false) === 6), fcmge: (a, b, _d, f, e) => all([6, 2].includes(compare(a, b, f, e, true))), fcmgt: (a, b, _d, f, e) => all(compare(a, b, f, e, true) === 2),
  fcmle: (a, b, _d, f, e) => all([6, 8].includes(compare(a, b, f, e, true))), fcmlt: (a, b, _d, f, e) => all(compare(a, b, f, e, true) === 8),
  facge: (a, b, _d, f, e) => all([6, 2].includes(compare(magnitude(a, f), magnitude(b, f), f, e, true))), facgt: (a, b, _d, f, e) => all(compare(magnitude(a, f), magnitude(b, f), f, e, true) === 2),
  fmov: (a) => a, fabs: (a, _b, _d, f) => magnitude(a, f), fneg: (a, _b, _d, f) => negate(a, f), fsqrt: (a, _b, _d, f, e) => sqrt(a, f, e),
  frecpe: (a, _b, _d, f, e) => reciprocal(a, f, e), frsqrte: (a, _b, _d, f, e) => reciprocalRoot(a, f, e), frecpx: (a, _b, _d, f, e) => reciprocalExponent(a, f, e),
}
/** Which operation joins the pairs, for faddp, fmaxv and so on. */
const JOIN = (op: string) => op.replace(/^(f(?:add|max|min|maxnm|minnm))[pv]$/, '$1')

/** Registers v0 to v31, with FPCR and FPSR, and the instructions that use them. */
export class VectorUnit {
  /** The low half of v0, its high half, the low half of v1 and so on. */
  readonly d = new BigUint64Array(64)
  readonly words = new Uint32Array(this.d.buffer)
  readonly singles = new Float32Array(this.d.buffer)
  readonly doubles = new Float64Array(this.d.buffer)
  private readonly views: Record<number, Uint8Array | Uint16Array | Uint32Array> = { 8: new Uint8Array(this.d.buffer), 16: new Uint16Array(this.d.buffer), 32: this.words }
  /** Control: rounding and so on. */
  fpcr = 0
  /** Status: exceptions and saturation so far. */
  fpsr = 0

  reset(): void { this.d.fill(0n); this.fpcr = 0; this.fpsr = 0 }
  save(): BigUint64Array { const s = new BigUint64Array(65); s.set(this.d); s[64] = (BigInt(this.fpcr) << 32n) | BigInt(this.fpsr); return s }
  restore(s: BigUint64Array): void { this.d.set(s.subarray(0, 64)); this.fpcr = Number(s[64] >> 32n); this.fpsr = Number(s[64] & 0xffffffffn) }
  writeControl(v: bigint): void { this.fpcr = Number(v & BigInt(FPCR_MASK)) }
  writeStatus(v: bigint): void { this.fpsr = Number(v & BigInt(FPSR_MASK)) }

  /** Element k of a register. */
  lane(n: number, k: number, bits: number, signed = false): bigint {
    if (bits === 128) return this.read(n, 128)
    const v = bits === 64 ? this.d[2 * n + k] : BigInt(this.views[bits][(128 / bits) * n + k])
    return signed ? BigInt.asIntN(bits, v) : v
  }
  setLane(n: number, k: number, bits: number, v: bigint): void {
    if (bits === 128) this.write(n, v)
    else if (bits === 64) this.d[2 * n + k] = v
    else this.views[bits][(128 / bits) * n + k] = Number(BigInt.asUintN(bits, v))
  }
  /** The low bits of a register, up to all 128. */
  read(n: number, bits: number): bigint { return bits === 128 ? this.d[2 * n] | (this.d[2 * n + 1] << 64n) : this.lane(n, 0, bits) }
  /** Writes a scalar and clears the rest of the register, as every scalar result does. */
  write(n: number, v: bigint): void { this.d[2 * n] = v; this.d[2 * n + 1] = v >> 64n }

  private env(): Env { return { mode: (this.fpcr >>> 22) & 3, flushToZero: (this.fpcr & 0x1000000) !== 0, defaultNaN: (this.fpcr & 0x2000000) !== 0, flags: 0 } }

  /**
   * Native arithmetic for the common case. It is right only for rounding to nearest with normal
   * inputs and results, and cannot report inexactness, so that flag must already be set.
   */
  private fast(op: string, bits: number, lanes: number, rd: number, rn: number, rm: number): boolean {
    if (bits === 16 || !(this.fpsr & FLAG.inexact) || this.fpcr & 0xc00000) return false
    const wide = bits === 64
    const r = wide ? this.doubles : this.singles
    const lo = wide ? 2.2250738585072014e-308 : 1.1754943508222875e-38
    const hi = wide ? Number.MAX_VALUE : 3.4028234663852886e38
    const ok = (v: number) => { const m = Math.abs(v); return m >= lo && m <= hi }
    const per = 128 / bits
    const res: number[] = []
    for (let k = 0; k < lanes; k++) {
      const a = r[per * rn + k], b = r[per * rm + k]
      if (!ok(a) || !ok(b)) return false
      let v = op === 'fadd' ? a + b : op === 'fsub' ? a - b : op === 'fmul' ? a * b : a / b
      if (!wide) v = Math.fround(v)
      // The smallest normal may have been rounded up from a tiny value, which would set underflow.
      if (!ok(v) || Math.abs(v) === lo) return false
      res.push(v)
    }
    this.d[2 * rd] = this.d[2 * rd + 1] = 0n
    for (let k = 0; k < lanes; k++) r[per * rd + k] = res[k]
    return true
  }

  execute(form: Form, raw: number, host: Host): void {
    const { op, shape, bits, q, scalar } = form
    const rd = raw & 31, rn = (raw >>> 5) & 31, rm = (raw >>> 16) & 31
    const lanes = scalar ? 1 : (q ? 128 : 64) / bits
    const isFloat = op[0] === 'f'
    if (shape === 'same' && (op === 'fadd' || op === 'fsub' || op === 'fmul' || op === 'fdiv') && this.fast(op, bits, lanes, rd, rn, rm)) return
    const f = formatOf(bits)
    const env = this.env()
    // Half precision has a flush-to-zero bit of its own, which does not report inputs.
    const inHalf = bits === 16 && isArmv82(form)
    if (inHalf) env.flushToZero = (this.fpcr & 0x80000) !== 0
    let saturated = false
    const lane = (signed: boolean, imm = 0): Lane => ({
      bits, signed, imm, env,
      sat: (v, b = bits, s = signed) => {
        const max = (1n << BigInt(s ? b - 1 : b)) - 1n
        const min = s ? -max - 1n : 0n
        if (v > max || v < min) { saturated = true; return v > max ? max : min }
        return v
      },
    })
    /** Computes every result before writing, because the destination may also be a source. The rest is cleared. */
    const fill = (count: number, size: number, result: (k: number) => bigint) => {
      const values = Array.from({ length: count }, (_, k) => result(k))
      this.d[2 * rd] = this.d[2 * rd + 1] = 0n
      values.forEach((v, k) => this.setLane(rd, k, size, v))
    }
    /** For names with 2: narrow results go to the upper half, and the lower one stays. */
    const fillNarrow = (result: (k: number) => bigint) => {
      const count = scalar ? 1 : 64 / bits
      const values = Array.from({ length: count }, (_, k) => result(k))
      if (!q) this.d[2 * rd] = 0n
      this.d[2 * rd + 1] = 0n
      values.forEach((v, k) => this.setLane(rd, k + (q ? count : 0), bits, v))
    }
    const half = q ? 64 / bits : 0
    const wideCount = scalar ? 1 : 64 / bits
    const integer = (): [LaneOp, boolean, Lane] => {
      if (op === 'pmul' || op === 'pmull') return [(a, b) => polynomial(a, b, bits), false, lane(false)]
      const [name, signed] = LANES[op]
      return [INTEGER[name], signed, lane(signed)]
    }
    const quieter = (mode: number): Env => ({ ...env, mode })

    switch (shape) {
      case 'same': case 'elem': {
        const m = shape === 'elem' ? this.element(raw, bits) : null
        if (isFloat) { const fn = FLOAT[op]; fill(lanes, bits, (k) => fn(this.lane(rn, k, bits), m ?? this.lane(rm, k, bits), this.lane(rd, k, bits), f, env)); break }
        if (LANES[op] && /^v(and|bic|orr|orn|eor|bsl|bit|bif)$/.test(LANES[op][0])) { const fn = INTEGER[LANES[op][0]]; const c = lane(false); fill(q ? 2 : 1, 64, (k) => BigInt.asUintN(64, fn(this.lane(rn, k, 64), this.lane(rm, k, 64), this.lane(rd, k, 64), c))); break }
        const [fn, signed, c] = integer()
        const last = m === null ? null : signed ? BigInt.asIntN(bits, m) : m
        fill(lanes, bits, (k) => fn(this.lane(rn, k, bits, signed), last ?? this.lane(rm, k, bits, signed), this.lane(rd, k, bits, signed), c))
        break
      }
      case 'pair': {
        const g = isFloat ? null : integer()
        const get = (k: number) => this.lane(k < lanes ? rn : rm, k % lanes, bits, g?.[1])
        fill(lanes, bits, (k) => (g ? g[0](get(2 * k), get(2 * k + 1), 0n, g[2]) : FLOAT[JOIN(op)](get(2 * k), get(2 * k + 1), 0n, f, env)))
        break
      }
      case 'long': case 'elemlong': {
        const [fn, signed, c] = integer()
        const m = shape === 'elemlong' ? this.element(raw, bits) : null
        const last = m === null ? null : signed ? BigInt.asIntN(bits, m) : m
        fill(wideCount, 2 * bits, (k) => fn(this.lane(rn, k + half, bits, signed), last ?? this.lane(rm, k + half, bits, signed), this.lane(rd, k, 2 * bits, signed), c))
        break
      }
      case 'wide': { const [fn, signed, c] = integer(); fill(wideCount, 2 * bits, (k) => fn(this.lane(rn, k, 2 * bits, signed), this.lane(rm, k + half, bits, signed), 0n, c)); break }
      case 'narrow': { const [fn, , c] = integer(); fillNarrow((k) => fn(this.lane(rn, k, 2 * bits), this.lane(rm, k, 2 * bits), 0n, c)); break }
      case 'one': {
        const x = (k: number, signed = false) => this.lane(rn, k, bits, signed)
        const to = /^fcvt([nmpza])([su])$/.exec(op)
        if (to) fill(lanes, bits, (k) => toInt(x(k), 0, bits, to[2] === 's', f, env, DIRECTED[to[1]]))
        else if (op === 'scvtf' || op === 'ucvtf') fill(lanes, bits, (k) => fromInt(x(k, op[0] === 's'), 0, f, env))
        else if (op.startsWith('frint')) fill(lanes, bits, (k) => roundToWhole(x(k), f, env, DIRECTED[op[5]] ?? env.mode, op === 'frintx'))
        else if (isFloat) fill(lanes, bits, (k) => FLOAT[op](x(k), 0n, 0n, f, env))
        else if (op.startsWith('cm')) { const [fn, signed, c] = integer(); fill(lanes, bits, (k) => fn(x(k, signed), 0n, 0n, c)) }
        else { const [fn, signed] = ONE[op]; const c = lane(signed); fill(lanes, bits, (k) => fn(x(k, signed), 0n, this.lane(rd, k, bits), c)) }
        break
      }
      case 'onelong':
        if (op === 'shll') fill(wideCount, 2 * bits, (k) => this.lane(rn, k + half, bits) << BigInt(bits))
        else fill(wideCount, 2 * bits, (k) => { const v = this.lane(rn, k + half, bits); return bits === 16 ? convertHalf(v, F16, F32, this.alternative, env) : convert(v, F32, F64, env) })
        break
      case 'onenarrow':
        if (op === 'fcvtxn') { const e = quieter(ROUND.odd); fillNarrow((k) => convert(this.lane(rn, k, 64), F64, F32, e)); env.flags |= e.flags }
        else if (op === 'fcvtn') fillNarrow((k) => { const v = this.lane(rn, k, 2 * bits); return bits === 16 ? convertHalf(v, F32, F16, this.alternative, env) : convert(v, F64, F32, env) })
        else { const [fn, signed] = ONE[op]; const c = lane(signed); fillNarrow((k) => fn(this.lane(rn, k, 2 * bits, signed), 0n, 0n, c)) }
        break
      case 'addlp': {
        const signed = op[0] === 's'
        fill(lanes / 2, 2 * bits, (k) => this.lane(rn, 2 * k, bits, signed) + this.lane(rn, 2 * k + 1, bits, signed) + (op.includes('adalp') ? this.lane(rd, k, 2 * bits) : 0n))
        break
      }
      case 'across': {
        const signed = op[0] === 's'
        const xs = Array.from({ length: lanes }, (_, k) => this.lane(rn, k, bits, signed))
        const v = xs.reduce((a, b) => (op.includes('max') ? (a > b ? a : b) : op.includes('min') ? (a < b ? a : b) : a + b))
        this.write(rd, BigInt.asUintN(op.endsWith('lv') ? 2 * bits : bits, v))
        break
      }
      case 'reduce': {
        const x = (k: number) => this.lane(rn, k, bits)
        if (!isFloat) { this.write(rd, BigInt.asUintN(bits, x(0) + x(1))); break }
        const fn = (a: bigint, b: bigint) => FLOAT[JOIN(op)](a, b, 0n, f, env)
        const join = (from: number, count: number): bigint => (count === 1 ? x(from) : fn(join(from, count / 2), join(from + count / 2, count / 2)))
        this.write(rd, join(0, op.endsWith('v') ? lanes : 2))
        break
      }
      case 'shift': case 'shiftlong': case 'shiftnarrow': {
        const immediate = (raw >>> 16) & 127
        const [name, signed] = SHIFTS[op]
        const toLeft = /^v(shl|sli|qshlu?|shll)$/.test(name)
        const c = lane(signed, toLeft ? immediate - bits : 2 * bits - immediate)
        const fn = SHIFT[name]
        if (shape === 'shift') fill(lanes, bits, (k) => fn(this.lane(rn, k, bits, signed), 0n, this.lane(rd, k, bits), c))
        else if (shape === 'shiftlong') fill(wideCount, 2 * bits, (k) => fn(this.lane(rn, k + half, bits, signed), 0n, 0n, c))
        else fillNarrow((k) => fn(this.lane(rn, k, 2 * bits, signed), 0n, 0n, c))
        break
      }
      case 'fixed': {
        const fraction = 2 * bits - ((raw >>> 16) & 127)
        fill(lanes, bits, (k) => (isFloat ? toInt(this.lane(rn, k, bits), fraction, bits, op.endsWith('s'), f, env, ROUND.zero) : fromInt(this.lane(rn, k, bits, op[0] === 's'), fraction, f, env)))
        break
      }
      case 'fma': {
        const x = (n: number) => this.lane(n, 0, bits)
        const a = x((raw >>> 10) & 31), n = x(rn)
        this.write(rd, fma(op.startsWith('fn') ? negate(a, f) : a, op === 'fmsub' || op === 'fnmadd' ? negate(n, f) : n, x(rm), f, env))
        break
      }
      case 'fcmp': host.nzcv = compare(this.lane(rn, 0, bits), form.count ? 0n : this.lane(rm, 0, bits), f, env, op === 'fcmpe'); break
      case 'fccmp': host.nzcv = host.holds((raw >>> 12) & 15) ? compare(this.lane(rn, 0, bits), this.lane(rm, 0, bits), f, env, op === 'fccmpe') : raw & 15; break
      case 'fcsel': this.write(rd, this.lane(host.holds((raw >>> 12) & 15) ? rn : rm, 0, bits)); break
      case 'fcvt': {
        const v = this.lane(rn, 0, bits), to = formatOf(form.count)
        this.write(rd, bits === 16 || form.count === 16 ? convertHalf(v, f, to, this.alternative, env) : convert(v, f, to, env))
        break
      }
      case 'fimm': this.write(rd, real(expandFpImm((raw >>> 13) & 255), f)); break
      case 'togp': {
        const sf = form.count === 64, v = this.lane(rn, 0, bits)
        if (op === 'fmov') { host.set(rd, sf, v); break }
        const fraction = form.layout === 'fpfix' ? 64 - ((raw >>> 10) & 63) : 0
        host.set(rd, sf, BigInt.asUintN(form.count, toInt(v, fraction, form.count, op.endsWith('s'), f, env, DIRECTED[op[4]])))
        break
      }
      case 'fromgp': {
        const v = host.get(rn, form.count === 64)
        this.write(rd, op === 'fmov' ? BigInt.asUintN(bits, v) : fromInt(op[0] === 's' ? BigInt.asIntN(form.count, v) : v, form.layout === 'fpfix' ? 64 - ((raw >>> 10) & 63) : 0, f, env))
        break
      }
      case 'elemgp': {
        const v = this.lane(rn, op === 'fmov' ? 1 : this.copyIndex(raw, bits), bits, op === 'smov')
        host.set(rd, bits === 64 || form.count === 64, op === 'smov' ? BigInt.asUintN(form.count, v) : v)
        break
      }
      case 'insgp': this.setLane(rd, op === 'fmov' ? 1 : this.copyIndex(raw, bits), bits, host.get(rn, true)); break
      case 'inselem': this.setLane(rd, this.copyIndex(raw, bits), bits, this.lane(rn, ((raw >>> 11) & 15) / (bits / 8), bits)); break
      case 'dupelem': { const v = this.lane(rn, this.copyIndex(raw, bits), bits); fill(lanes, bits, () => v); break }
      case 'dupgp': { const v = BigInt.asUintN(bits, host.get(rn, true)); fill(lanes, bits, () => v); break }
      case 'rev': { const group = Number(op.slice(3)) / bits; fill(lanes, bits, (k) => this.lane(rn, k - (k % group) + group - 1 - (k % group), bits)); break }
      case 'permute': {
        const high = op.endsWith('2') ? 1 : 0
        const pick = (r: number, k: number) => this.lane(r, k, bits)
        fill(lanes, bits, (k) => {
          if (op.startsWith('uzp')) return pick(k < lanes / 2 ? rn : rm, (2 * k) % lanes + high)
          const r = k & 1 ? rm : rn
          return op.startsWith('trn') ? pick(r, (k & ~1) + high) : pick(r, (k >> 1) + (high * lanes) / 2)
        })
        break
      }
      case 'ext': { const from = (raw >>> 11) & 15; fill(lanes, 8, (k) => (k + from < lanes ? this.lane(rn, k + from, 8) : this.lane(rm, k + from - lanes, 8))); break }
      case 'table':
        fill(lanes, 8, (k) => { const i = Number(this.lane(rm, k, 8)); return i < 16 * form.count ? this.lane((rn + (i >> 4)) & 31, i & 15, 8) : op === 'tbx' ? this.lane(rd, k, 8) : 0n })
        break
      case 'imm': this.constant(form, raw, rd); break
      case 'dot': case 'dotelem': {
        const signed = op[0] === 's'
        const group = (raw >>> 21) & 1 | ((raw >>> 10) & 2)
        fill(lanes, 32, (k) => {
          let sum = this.lane(rd, k, 32)
          for (let b = 0; b < 4; b++) sum += this.lane(rn, 4 * k + b, 8, signed) * this.lane(rm, 4 * (shape === 'dot' ? k : group) + b, 8, signed)
          return sum
        })
        break
      }
      case 'crypto': executeCrypto(this, op, rd, rn, rm); break
      default: throw new Error(`${op} is not a data instruction`)
    }
    if (inHalf) env.flags &= ~FLAG.inputDenormal
    this.fpsr = (this.fpsr | env.flags | (saturated ? QC : 0)) >>> 0
  }

  private get alternative(): boolean { return (this.fpcr & 0x4000000) !== 0 }
  private copyIndex(raw: number, bits: number): number { return ((raw >>> 16) & 31) >>> (29 - Math.clz32(bits)) }
  /** The element in the last operand. */
  private element(raw: number, bits: number): bigint {
    const h = (raw >>> 11) & 1, l = (raw >>> 21) & 1, m = (raw >>> 20) & 1
    const index = bits === 16 ? (h << 2) | (l << 1) | m : bits === 32 ? (h << 1) | l : h
    return this.lane((raw >>> 16) & (bits === 16 ? 15 : 31), index, bits)
  }

  private constant(form: Form, raw: number, rd: number): void {
    const { op, bits } = form
    const imm8 = imm8Of(raw), cmode = (raw >>> 12) & 15
    let v: bigint
    if (op === 'fmov') v = real(expandFpImm(imm8), formatOf(bits))
    else if (bits === 64) v = expandBytes(imm8)
    else if (bits === 8) v = BigInt(imm8)
    // msl shifts ones in from the right.
    else if (cmode >= 12) { const n = cmode & 1 ? 16n : 8n; v = (BigInt(imm8) << n) | ((1n << n) - 1n) }
    else v = BigInt(imm8) << BigInt(8 * ((cmode >> 1) & (bits === 16 ? 1 : 3)))
    if (op === 'mvni') v = BigInt.asUintN(bits, ~v)
    for (let k = bits; k < 64; k *= 2) v |= v << BigInt(k)
    for (const k of form.q ? [0, 1] : [0]) {
      const old = this.d[2 * rd + k]
      this.d[2 * rd + k] = op === 'orr' ? old | v : op === 'bic' ? old & ~v : v
    }
    if (!form.q) this.d[2 * rd + 1] = 0n
  }

  // ---- lists of registers in memory -------------------------------------------

  /** Where each element of a load or store goes, in the order of memory. */
  places(form: Form, raw: number): { register: number; k: number }[] {
    const { bits, count, shape } = form
    const rt = raw & 31
    const reg = (r: number) => (rt + r) & 31
    if (shape === 'single') return Array.from({ length: count }, (_, r) => ({ register: reg(r), k: indexOf(raw, bits) }))
    const lanes = (form.q ? 128 : 64) / bits
    if (shape === 'replicate') return Array.from({ length: count }, (_, r) => ({ register: reg(r), k: 0 }))
    // ld1 fills one register after the other; ld2 to ld4 deal the elements out.
    const flat = form.op.endsWith('1')
    return Array.from({ length: count * lanes }, (_, e) => (flat ? { register: reg(Math.floor(e / lanes)), k: e % lanes } : { register: reg(e % count), k: Math.floor(e / count) }))
  }
  store(form: Form, raw: number): bigint {
    return this.places(form, raw).reduce((v, p, e) => v | (this.lane(p.register, p.k, form.bits) << BigInt(e * form.bits)), 0n)
  }
  load(form: Form, raw: number, value: bigint): void {
    const { bits, shape, q } = form
    const lanes = (q ? 128 : 64) / bits
    const places = this.places(form, raw)
    if (shape !== 'single') for (const p of places) this.write(p.register, 0n)
    places.forEach((p, e) => {
      const v = BigInt.asUintN(bits, value >> BigInt(e * bits))
      if (shape === 'replicate') for (let k = 0; k < lanes; k++) this.setLane(p.register, k, bits, v)
      else this.setLane(p.register, p.k, bits, v)
    })
  }
}
