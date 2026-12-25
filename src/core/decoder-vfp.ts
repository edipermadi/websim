import { decodeCoproc } from './coproc'
import { make as makeInstr, type Instr } from './decoder'

const ARITH: Record<number, [string, string]> = {
  0: ['vmla', 'vmls'], 1: ['vnmls', 'vnmla'], 2: ['vmul', 'vnmul'], 3: ['vadd', 'vsub'], 4: ['vdiv', ''], 5: ['vfnms', 'vfnma'], 6: ['vfma', 'vfms'],
}

/** The unconditional instructions that FPv5 added (Cortex-M7), in the 0xFE space. */
export function decodeFpv5(w: number): Instr {
  const undef = makeInstr('undefined', 4)
  if ((w & 0xe10) !== 0xa00) return undef
  const wide = (w & 0x100) !== 0
  const reg = (field: number, extra: number, dbl: boolean) => (dbl ? (((w >>> extra) & 1) << 4) | ((w >>> field) & 15) : (((w >>> field) & 15) << 1) | ((w >>> extra) & 1))
  const f: Partial<Instr> = { fp: wide ? 64 : 32, rd: reg(12, 22, wide), rn: reg(16, 7, wide), rm: reg(0, 5, wide) }
  if (!(w & 0x800000)) {
    const cc = (w >>> 20) & 3
    return w & 0x40 ? undef : makeInstr(`vsel${SELECT[cc]}`, 4, { ...f, lsb: [0, 6, 10, 12][cc] })
  }
  if (!(w & 0x300000)) return makeInstr(w & 0x40 ? 'vminnm' : 'vmaxnm', 4, f)
  const mode = 'anpm'[(w >>> 16) & 3]
  const kind = (w >>> 18) & 15
  if (!(w & 0x40)) return undef
  if (kind === 14 && !(w & 0x80)) return makeInstr(`vrint${mode}`, 4, { ...f, rn: -1 })
  if (kind === 15) return makeInstr(`vcvt${mode}`, 4, { ...f, rn: -1, rd: reg(12, 22, false), types: `.${w & 0x80 ? 's' : 'u'}32.f${wide ? 64 : 32}` })
  return undef
}
const SELECT = ['eq', 'vs', 'ge', 'gt']

/** Decodes the VFP space, which has the same bit layout in ARM and Thumb state. Bits 31:28 are ignored. */
export function decodeVfp(w: number, arm: boolean): Instr {
  const make = (op: string, f: Partial<Instr>) => makeInstr(op, 4, { arm, ...f })
  const undef = make('undefined', {})
  if ((w & 0xe00) !== 0xa00) return decodeCoproc(arm ? w : (w | 0xe0000000) >>> 0, arm, make) ?? undef
  const wide = (w & 0x100) !== 0
  const fp = wide ? 64 : 32
  const reg = (field: number, extra: number, dbl: boolean) => (dbl ? (((w >>> extra) & 1) << 4) | ((w >>> field) & 15) : (((w >>> field) & 15) << 1) | ((w >>> extra) & 1))
  const vd = reg(12, 22, wide)
  const vn = reg(16, 7, wide)
  const vm = reg(0, 5, wide)
  const rt = (w >>> 12) & 15
  const rn = (w >>> 16) & 15
  const load = (w & 0x100000) !== 0

  if ((w & 0x0f000000) === 0x0e000000 && w & 0x10) {
    if ((w & 0x0fe00f7f) === 0x0e000a10) return make('vmovcore', { fp: 32, rd: vn, ra: rt, index: load })
    if ((w & 0x0fc00f7f) === 0x0e000b10) return make('vmovcore', { fp: 64, rd: vn, ra: rt, index: load, lsb: (w >>> 21) & 1 })
    if ((w & 0x0f900f5f) === 0x0e800b10 && (w & 0x400020) !== 0x400020) {
      const q = (w & 0x200000) !== 0
      return q && vn & 1 ? undef : make('vdupcore', { fp: 64, rd: vn, ra: rt, width: w & 0x400000 ? 8 : w & 0x20 ? 16 : 32, wback: q })
    }
    if ((w & 0x0f000f1f) === 0x0e000b10) {
      const code = ((w >>> 19) & 12) | ((w >>> 5) & 3)
      const width = code & 8 ? 8 : code & 1 ? 16 : 0
      if (!width || (!load && w & 0x800000)) return undef
      return make('vmovlane', { fp: 64, rd: vn, ra: rt, index: load, width, lsb: width === 8 ? code & 7 : code >> 1, s: !(w & 0x800000) })
    }
    if ((w & 0x0fff0fff) === 0x0ef10a10) return make('vmrs', { rd: rt })
    if ((w & 0x0fff0fff) === 0x0ee10a10) return make('vmsr', { rn: rt })
    return undef
  }

  if ((w & 0x0f000000) === 0x0e000000) {
    const second = (w & 0x40) !== 0
    const code = ((w >>> 21) & 4) | ((w >>> 20) & 3)
    if (code < 7) {
      const op = ARITH[code][second ? 1 : 0]
      return op ? make(op, { fp, rd: vd, rn: vn, rm: vm }) : undef
    }
    if (!second) return w & 0xa0 ? undef : make('vmov', { fp, rd: vd, useImm: true, imm: (rn << 4) | (w & 15) })
    const bit7 = (w & 0x80) !== 0
    const f = wide ? 'f64' : 'f32'
    const half = bit7 ? 'vcvtt' : 'vcvtb'
    switch (rn) {
      case 2: return make(half, { fp, rd: vd, rm: reg(0, 5, false), types: `.${f}.f16` })
      case 3: return make(half, { fp, rd: reg(12, 22, false), rm: vm, types: `.f16.${f}` })
      case 6: return make(bit7 ? 'vrintz' : 'vrintr', { fp, rd: vd, rm: vm })
      case 0: return make(bit7 ? 'vabs' : 'vmov', { fp, rd: vd, rm: vm })
      case 1: return make(bit7 ? 'vsqrt' : 'vneg', { fp, rd: vd, rm: vm })
      case 4: return make(bit7 ? 'vcmpe' : 'vcmp', { fp, rd: vd, rm: vm })
      case 5: return w & 0x2f ? undef : make(bit7 ? 'vcmpe' : 'vcmp', { fp, rd: vd, useImm: true })
      case 7: return bit7 ? make('vcvt', { fp: 64, rd: reg(12, 22, !wide), rm: vm, types: wide ? '.f32.f64' : '.f64.f32' }) : make('vrintx', { fp, rd: vd, rm: vm })
      case 8: return make('vcvt', { fp, rd: vd, rm: reg(0, 5, false), types: `.${f}.${bit7 ? 's' : 'u'}32` })
      case 12: case 13: return make(bit7 ? 'vcvt' : 'vcvtr', { fp, rd: reg(12, 22, false), rm: vm, types: `.${rn & 1 ? 's' : 'u'}32.${f}` })
      case 10: case 11: case 14: case 15: {
        const bits = bit7 ? 32 : 16
        const fraction = bits - (((w & 15) << 1) | ((w >>> 5) & 1))
        if (fraction < 0) return undef
        const fixed = `.${rn & 1 ? 'u' : 's'}${bits}`
        return make('vcvt', { fp, rd: vd, rm: vd, fixed: true, imm: fraction, types: rn & 4 ? `${fixed}.${f}` : `.${f}${fixed}` })
      }
      default: return undef
    }
  }

  if ((w & 0x0e000000) !== 0x0c000000) return undef
  if ((w & 0x0fe00000) === 0x0c400000) {
    if ((w & 0xd0) !== 0x10) return undef
    return make('vmovpair', { fp, rm: vm, rd: rt, ra: rn, index: load })
  }
  const p = (w & 0x1000000) !== 0
  const u = (w & 0x800000) !== 0
  const wback = (w & 0x200000) !== 0
  const imm = (w & 0xff) * 4
  if (p && !wback) return make(load ? 'vldr' : 'vstr', { fp, rd: vd, rn, useImm: true, imm, add: u })
  if (p === u || (p && !wback)) return undef
  // An odd count of words with d registers is FLDMX or FSTMX.
  const x = wide && (w & 1) === 1
  const n = wide ? (w & 0xff) >> 1 : w & 0xff
  if (n === 0 || vd + n > 32 || (wide && n > 16) || (rn === 15 && (wback || arm === false))) return undef
  if (x) return make((load ? 'fldm' : 'fstm') + (p ? 'dbx' : 'iax'), { fp, rd: vd, rn, width: n, wback, add: u })
  if (rn === 13 && wback && p !== load) return make(load ? 'vpop' : 'vpush', { fp, rd: vd, rn, width: n, wback, add: u })
  return make((load ? 'vldm' : 'vstm') + (p ? 'db' : 'ia'), { fp, rd: vd, rn, width: n, wback, add: u })
}
