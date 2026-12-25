import { expandImm, signExtend } from './bits'
import { decodeCoproc, type CoprocOp } from './coproc'
import { decodeNeon, type NeonOp } from './decoder-neon'
import { decodeFpv5, decodeVfp } from './decoder-vfp'
import { decodeDsp, type DspEntry } from './dsp'

/** A decoded Thumb instruction. Register fields are -1 when unused. */
export interface Instr {
  op: string
  size: 2 | 4
  /** ARM-state encoding, as opposed to Thumb. */
  arm: boolean
  /** Updates the flags. */
  s: boolean
  /** 16-bit data-processing form: updates the flags only outside an IT block. */
  sOutsideIT: boolean
  /** Condition encoded in the instruction itself (conditional branches); 14 = always. */
  cond: number
  /** Destination, or Rt for loads and stores. */
  rd: number
  rn: number
  rm: number
  /** Accumulator, Rt2, RdHi, or the status register of STREX. */
  ra: number
  /** Register holding the shift amount (ARM state only). */
  rs: number
  /** Second operand is `imm` rather than `rm`. */
  useImm: boolean
  imm: number
  /** Carry produced by a rotated modified immediate; -1 = unchanged. */
  immCarry: -1 | 0 | 1
  /** 0 LSL, 1 LSR, 2 ASR, 3 ROR, 4 RRX. */
  shift: number
  shiftAmount: number
  /** Bit position / width for bit-field instructions, saturation width for SSAT/USAT. */
  lsb: number
  width: number
  add: boolean
  index: boolean
  wback: boolean
  /** Register list as a bit mask. */
  list: number
  /** Precision of a floating-point instruction, whose register fields then name S or D registers. */
  fp: 0 | 32 | 64
  /** Conversion types such as `.s32.f32`, destination first. */
  types: string
  /** Conversion to or from fixed point, with `imm` fraction bits. */
  fixed: boolean
  /** Set for NEON instructions, apart from moves to and from core registers. */
  neon: NeonOp | null
  /** Set for the DSP and packed instructions on core registers. */
  dsp: DspEntry | null
  /** Set for the generic coprocessor instructions. */
  coproc: CoprocOp | null
}

export const make = (op: string, size: 2 | 4, f: Partial<Instr> = {}): Instr => ({
  op, size, arm: false, s: false, sOutsideIT: false, cond: 14, rd: -1, rn: -1, rm: -1, ra: -1, rs: -1,
  useImm: false, imm: 0, immCarry: -1, shift: 0, shiftAmount: 0, lsb: 0, width: 0,
  add: true, index: true, wback: false, list: 0, fp: 0, types: '', fixed: false, neon: null, dsp: null, coproc: null, ...f,
})

const undef = (size: 2 | 4): Instr => make('undefined', size)

export const isWide = (hw1: number): boolean => hw1 >>> 11 >= 0x1d

export function decode(hw1: number, hw2: number): Instr {
  if (!isWide(hw1)) return decode16(hw1)
  const i = decode32(hw1, hw2)
  return i.op === 'undefined' ? decodeDsp((hw1 * 65536 + hw2) >>> 0, false, (op, f) => make(op, 4, f)) ?? i : i
}

export const immShift = (type: number, n: number): { shift: number; shiftAmount: number } => {
  if (type === 0) return { shift: 0, shiftAmount: n }
  if (type === 3) return n === 0 ? { shift: 4, shiftAmount: 1 } : { shift: 3, shiftAmount: n }
  return { shift: type, shiftAmount: n || 32 }
}

const LS_REG16 = ['str', 'strh', 'strb', 'ldrsb', 'ldr', 'ldrh', 'ldrb', 'ldrsh']
const HINTS = ['nop', 'yield', 'wfe', 'wfi', 'sev']

function decode16(h: number): Instr {
  const lo0 = h & 7
  const lo3 = (h >>> 3) & 7
  const lo6 = (h >>> 6) & 7
  const lo8 = (h >>> 8) & 7
  const imm5 = (h >>> 6) & 31
  const imm8 = h & 0xff
  const dp = { s: true, sOutsideIT: true }

  switch (h >>> 12) {
    case 0x0:
    case 0x1: {
      const type = (h >>> 11) & 3
      if (type < 3) return make('mov', 2, { ...dp, rd: lo0, rm: lo3, ...immShift(type, imm5) })
      const op = h & 0x200 ? 'sub' : 'add'
      return h & 0x400
        ? make(op, 2, { ...dp, rd: lo0, rn: lo3, useImm: true, imm: lo6 })
        : make(op, 2, { ...dp, rd: lo0, rn: lo3, rm: lo6 })
    }
    case 0x2:
      return h & 0x800
        ? make('cmp', 2, { s: true, rn: lo8, useImm: true, imm: imm8 })
        : make('mov', 2, { ...dp, rd: lo8, useImm: true, imm: imm8 })
    case 0x3:
      return make(h & 0x800 ? 'sub' : 'add', 2, { ...dp, rd: lo8, rn: lo8, useImm: true, imm: imm8 })
    case 0x4: {
      if (h & 0x800) return make('ldr', 2, { rd: lo8, rn: 15, useImm: true, imm: imm8 * 4 })
      if (h & 0x400) {
        const rm = (h >>> 3) & 15
        const rd = lo0 | ((h >>> 4) & 8)
        switch ((h >>> 8) & 3) {
          case 0: return make('add', 2, { rd, rn: rd, rm })
          case 1: return make('cmp', 2, { s: true, rn: rd, rm })
          case 2: return make('mov', 2, { rd, rm })
          default: return h & 7 ? undef(2) : make(h & 0x80 ? 'blx' : 'bx', 2, { rm })
        }
      }
      const two = { ...dp, rd: lo0, rn: lo0, rm: lo3 }
      switch ((h >>> 6) & 15) {
        case 0: return make('and', 2, two)
        case 1: return make('eor', 2, two)
        case 2: return make('lsl', 2, two)
        case 3: return make('lsr', 2, two)
        case 4: return make('asr', 2, two)
        case 5: return make('adc', 2, two)
        case 6: return make('sbc', 2, two)
        case 7: return make('ror', 2, two)
        case 8: return make('tst', 2, { s: true, rn: lo0, rm: lo3 })
        case 9: return make('rsb', 2, { ...dp, rd: lo0, rn: lo3, useImm: true, imm: 0 })
        case 10: return make('cmp', 2, { s: true, rn: lo0, rm: lo3 })
        case 11: return make('cmn', 2, { s: true, rn: lo0, rm: lo3 })
        case 12: return make('orr', 2, two)
        case 13: return make('mul', 2, { ...dp, rd: lo0, rn: lo3, rm: lo0 })
        case 14: return make('bic', 2, two)
        default: return make('mvn', 2, { ...dp, rd: lo0, rm: lo3 })
      }
    }
    case 0x5:
      return make(LS_REG16[(h >>> 9) & 7], 2, { rd: lo0, rn: lo3, rm: lo6 })
    case 0x6:
      return make(h & 0x800 ? 'ldr' : 'str', 2, { rd: lo0, rn: lo3, useImm: true, imm: imm5 * 4 })
    case 0x7:
      return make(h & 0x800 ? 'ldrb' : 'strb', 2, { rd: lo0, rn: lo3, useImm: true, imm: imm5 })
    case 0x8:
      return make(h & 0x800 ? 'ldrh' : 'strh', 2, { rd: lo0, rn: lo3, useImm: true, imm: imm5 * 2 })
    case 0x9:
      return make(h & 0x800 ? 'ldr' : 'str', 2, { rd: lo8, rn: 13, useImm: true, imm: imm8 * 4 })
    case 0xa:
      return h & 0x800
        ? make('add', 2, { rd: lo8, rn: 13, useImm: true, imm: imm8 * 4 })
        : make('adr', 2, { rd: lo8, imm: imm8 * 4 })
    case 0xb:
      return decodeMisc16(h)
    case 0xc: {
      const load = (h & 0x800) !== 0
      if (imm8 === 0) return undef(2)
      return make(load ? 'ldm' : 'stm', 2, { rn: lo8, list: imm8, wback: !load || !(imm8 & (1 << lo8)) })
    }
    case 0xd: {
      const cond = (h >>> 8) & 15
      if (cond === 14) return make('udf', 2, { imm: imm8 })
      if (cond === 15) return make('svc', 2, { imm: imm8 })
      return make('b', 2, { cond, imm: signExtend(imm8, 8) * 2 })
    }
    default:
      return make('b', 2, { imm: signExtend(h & 0x7ff, 11) * 2 })
  }
}

function decodeMisc16(h: number): Instr {
  const rd = h & 7
  const rm = (h >>> 3) & 7
  switch ((h >>> 8) & 15) {
    case 0x0:
      return make(h & 0x80 ? 'sub' : 'add', 2, { rd: 13, rn: 13, useImm: true, imm: (h & 0x7f) * 4 })
    case 0x1: case 0x3: case 0x9: case 0xb:
      return make(h & 0x800 ? 'cbnz' : 'cbz', 2, { rn: rd, imm: (((h >>> 3) & 0x40) | ((h >>> 2) & 0x3e)) })
    case 0x2:
      return make(['sxth', 'sxtb', 'uxth', 'uxtb'][(h >>> 6) & 3], 2, { rd, rm })
    case 0x4: case 0x5: {
      const list = (h & 0xff) | (h & 0x100 ? 1 << 14 : 0)
      return list ? make('push', 2, { rn: 13, list, wback: true }) : undef(2)
    }
    case 0x6:
      if ((h & 0xfff7) === 0xb650) return make('setend', 2, { imm: (h >>> 3) & 1 })
      if ((h & 0xffec) === 0xb660 && h & 3) return make(h & 0x10 ? 'cpsid' : 'cpsie', 2, { imm: h & 3 })
      return undef(2)
    case 0xa: {
      const op = ['rev', 'rev16', '', 'revsh'][(h >>> 6) & 3]
      return op ? make(op, 2, { rd, rm }) : undef(2)
    }
    case 0xc: case 0xd: {
      const list = (h & 0xff) | (h & 0x100 ? 1 << 15 : 0)
      return list ? make('pop', 2, { rn: 13, list, wback: true }) : undef(2)
    }
    case 0xe:
      return make('bkpt', 2, { imm: h & 0xff })
    case 0xf:
      if (h & 15) {
        const cond = (h >>> 4) & 15
        // AL is only valid with a mask that has no "else" slots.
        if (cond === 15 || (cond === 14 && (h & 15 & ((h & 15) - 1)) !== 0)) return undef(2)
        return make('it', 2, { imm: h & 0xff, cond: 14 })
      }
      return make(HINTS[(h >>> 4) & 15] ?? 'nop', 2)
    default:
      return undef(2)
  }
}

const DP_OPS = ['and', 'bic', 'orr', 'orn', 'eor', '', '', '', 'add', '', 'adc', 'sbc', '', 'sub', 'rsb', '']

/** Shared by the modified-immediate and shifted-register groups. */
function dataProcessing(code: number, s: boolean, rn: number, rd: number, operand: Partial<Instr>): Instr {
  if (rd === 15 && s) {
    const cmp = ({ 0: 'tst', 4: 'teq', 8: 'cmn', 13: 'cmp' } as Record<number, string>)[code]
    if (cmp) return make(cmp, 4, { s: true, rn, ...operand })
  }
  if (rd === 15) return undef(4)
  if (rn === 15) {
    if (code === 2) return make('mov', 4, { s, rd, ...operand })
    if (code === 3) return make('mvn', 4, { s, rd, ...operand })
    return undef(4)
  }
  return DP_OPS[code] ? make(DP_OPS[code], 4, { s, rd, rn, ...operand }) : undef(4)
}

const SIZE_SUFFIX = ['b', 'h', '']

function decode32(h1: number, h2: number): Instr {
  // NEON is ARM's encoding with the top byte rearranged.
  const neon = (h1 & 0xef00) === 0xef00 ? 0xf200 | ((h1 >>> 4) & 0x100) | (h1 & 0xff) : (h1 & 0xff00) === 0xf900 && !(h1 & 0x10) ? 0xf400 | (h1 & 0xff) : 0
  if (neon) return decodeNeon(neon * 65536 + h2, (op, f) => make(op, 4, f))
  const rn = h1 & 15
  const rd8 = (h2 >>> 8) & 15
  const rt = h2 >>> 12
  const rm = h2 & 15

  switch ((h1 >>> 11) & 3) {
    case 1: {
      if (h1 & 0x400) return h1 >>> 12 === 14 ? decodeVfp(h1 * 65536 + h2, false) : undef(4) // the only coprocessor here is the FPU
      if (h1 & 0x200) {
        const n = ((h2 >>> 10) & 0x1c) | ((h2 >>> 6) & 3)
        if (h2 & 0x8000) return undef(4)
        return dataProcessing((h1 >>> 5) & 15, (h1 & 0x10) !== 0, rn, rd8, { rm, ...immShift((h2 >>> 4) & 3, n) })
      }
      const load = (h1 & 0x10) !== 0
      const wback = (h1 & 0x20) !== 0
      if (!(h1 & 0x40)) {
        const mode = (h1 >>> 7) & 3
        if ((mode !== 1 && mode !== 2) || h2 === 0 || h2 & 0x2000) return undef(4)
        if (rn === 13 && wback && load && mode === 1) return make('pop', 4, { rn, list: h2, wback })
        if (rn === 13 && wback && !load && mode === 2) return make('push', 4, { rn, list: h2, wback })
        return make((load ? 'ldm' : 'stm') + (mode === 2 ? 'db' : ''), 4, { rn, list: h2, wback })
      }
      const index = (h1 & 0x100) !== 0
      const add = (h1 & 0x80) !== 0
      if (index || wback) {
        return make(load ? 'ldrd' : 'strd', 4, { rd: rt, ra: rd8, rn, useImm: true, imm: (h2 & 0xff) * 4, index, add, wback })
      }
      if (!add) {
        return load
          ? make('ldrex', 4, { rd: rt, rn, useImm: true, imm: (h2 & 0xff) * 4 })
          : make('strex', 4, { rd: rt, ra: rd8, rn, useImm: true, imm: (h2 & 0xff) * 4 })
      }
      switch ((h2 >>> 4) & 15) {
        case 0: return load ? make('tbb', 4, { rn, rm }) : undef(4)
        case 1: return load ? make('tbh', 4, { rn, rm }) : undef(4)
        case 4: return load ? make('ldrexb', 4, { rd: rt, rn }) : make('strexb', 4, { rd: rt, ra: rm, rn })
        case 5: return load ? make('ldrexh', 4, { rd: rt, rn }) : make('strexh', 4, { rd: rt, ra: rm, rn })
        case 7: return load ? (rm === 15 ? make('ldrexd', 4, { rd: rt, rm: rd8, rn }) : undef(4)) : make('strexd', 4, { rd: rt, rm: rd8, ra: rm, rn })
        default: return undef(4)
      }
    }

    case 2: {
      if (h2 & 0x8000) return decodeBranchMisc(h1, h2)
      const imm12 = ((h1 & 0x400) << 1) | ((h2 >>> 4) & 0x700) | (h2 & 0xff)
      if (!(h1 & 0x200)) {
        const { value, carry } = expandImm(imm12)
        return dataProcessing((h1 >>> 5) & 15, (h1 & 0x10) !== 0, rn, rd8, { useImm: true, imm: value, immCarry: carry })
      }
      const lsb = ((h2 >>> 10) & 0x1c) | ((h2 >>> 6) & 3)
      const w = h2 & 31
      switch ((h1 >>> 4) & 31) {
        case 0x00: return rn === 15 ? make('adr', 4, { rd: rd8, imm: imm12 }) : make('addw', 4, { rd: rd8, rn, useImm: true, imm: imm12 })
        case 0x0a: return rn === 15 ? make('adr', 4, { rd: rd8, imm: -imm12 }) : make('subw', 4, { rd: rd8, rn, useImm: true, imm: imm12 })
        case 0x04: return make('movw', 4, { rd: rd8, useImm: true, imm: (rn << 12) | imm12 })
        case 0x0c: return make('movt', 4, { rd: rd8, useImm: true, imm: (rn << 12) | imm12 })
        case 0x10: case 0x12: case 0x18: case 0x1a: {
          const signed = !(h1 & 0x80)
          const asr = (h1 & 0x20) !== 0
          if (asr && lsb === 0) return undef(4)
          return make(signed ? 'ssat' : 'usat', 4, { rd: rd8, rn, width: signed ? w + 1 : w, shift: asr ? 2 : 0, shiftAmount: lsb })
        }
        case 0x14: return lsb + w > 31 ? undef(4) : make('sbfx', 4, { rd: rd8, rn, lsb, width: w + 1 })
        case 0x1c: return lsb + w > 31 ? undef(4) : make('ubfx', 4, { rd: rd8, rn, lsb, width: w + 1 })
        case 0x16:
          if (w < lsb) return undef(4)
          return rn === 15 ? make('bfc', 4, { rd: rd8, lsb, width: w - lsb + 1 }) : make('bfi', 4, { rd: rd8, rn, lsb, width: w - lsb + 1 })
        default: return undef(4)
      }
    }

    default: {
      if (!(h1 & 0x600)) return decodeLoadStore(h1, h2)
      if ((h1 & 0xff00) === 0xfa00) {
        if (rt !== 15) return undef(4)
        if (!(h1 & 0x80)) {
          const s = (h1 & 0x10) !== 0
          if ((h2 & 0xf0) === 0) return make(['lsl', 'lsr', 'asr', 'ror'][(h1 >>> 5) & 3], 4, { s, rd: rd8, rn, rm })
          const ext = ({ 0: 'sxth', 1: 'uxth', 4: 'sxtb', 5: 'uxtb' } as Record<number, string>)[(h1 >>> 4) & 7]
          if (h2 & 0x80 && rn === 15 && ext) return make(ext, 4, { rd: rd8, rm, shift: 3, shiftAmount: ((h2 >>> 4) & 3) * 8 })
          return undef(4)
        }
        const kind = (h2 >>> 4) & 15
        if ((h1 & 0xf0) === 0x90 && kind >= 8 && kind < 12) return make(['rev', 'rev16', 'rbit', 'revsh'][kind & 3], 4, { rd: rd8, rm })
        if ((h1 & 0xf0) === 0xb0 && kind === 8) return make('clz', 4, { rd: rd8, rm })
        return undef(4)
      }
      if (h1 >= 0xfc00) return decodeCoproc(h1 * 65536 + h2, false, (op, f) => make(op, 4, f)) ?? (h1 >= 0xfe00 ? decodeFpv5(h1 * 65536 + h2) : undef(4))
      const kind = (h2 >>> 4) & 15
      if ((h1 & 0xfff0) === 0xfb00) {
        if (kind === 0) return rt === 15 ? make('mul', 4, { rd: rd8, rn, rm }) : make('mla', 4, { rd: rd8, rn, rm, ra: rt })
        if (kind === 1) return make('mls', 4, { rd: rd8, rn, rm, ra: rt })
        return undef(4)
      }
      const long = { rd: rt, ra: rd8, rn, rm }
      switch ((((h1 >>> 4) & 0xff) << 4) | kind) {
        case 0xb80: return make('smull', 4, long)
        case 0xba0: return make('umull', 4, long)
        case 0xbc0: return make('smlal', 4, long)
        case 0xbe0: return make('umlal', 4, long)
        case 0xb9f: return make('sdiv', 4, { rd: rd8, rn, rm })
        case 0xbbf: return make('udiv', 4, { rd: rd8, rn, rm })
        default: return undef(4)
      }
    }
  }
}

function decodeLoadStore(h1: number, h2: number): Instr {
  const rn = h1 & 15
  const rt = h2 >>> 12
  const size = (h1 >>> 5) & 3
  const load = (h1 & 0x10) !== 0
  const signed = (h1 & 0x100) !== 0
  if (size === 3 || (signed && (!load || size === 2)) || (!load && rn === 15)) return undef(4)
  let op = (load ? 'ldr' : 'str') + (signed ? 's' : '') + SIZE_SUFFIX[size]
  if (rt === 15 && size !== 2) {
    if (!load || (size !== 0 && (signed || rn === 15))) return undef(4)
    op = size ? 'pldw' : signed ? 'pli' : 'pld'
  }
  if (rn === 15) return make(op, 4, { rd: rt, rn, useImm: true, imm: h2 & 0xfff, add: (h1 & 0x80) !== 0 })
  if (h1 & 0x80) return make(op, 4, { rd: rt, rn, useImm: true, imm: h2 & 0xfff })
  if (h2 & 0x800) {
    const index = (h2 & 0x400) !== 0
    const add = (h2 & 0x200) !== 0
    const wback = (h2 & 0x100) !== 0
    if (!index && !wback) return undef(4)
    if (index && add && !wback) return make(op + 't', 4, { rd: rt, rn, useImm: true, imm: h2 & 0xff })
    return make(op, 4, { rd: rt, rn, useImm: true, imm: h2 & 0xff, index, add, wback })
  }
  if (h2 & 0x7c0) return undef(4)
  return make(op, 4, { rd: rt, rn, rm: h2 & 15, shiftAmount: (h2 >>> 4) & 3 })
}

function decodeBranchMisc(h1: number, h2: number): Instr {
  const s = (h1 >>> 10) & 1
  const j1 = (h2 >>> 13) & 1
  const j2 = (h2 >>> 11) & 1
  const imm11 = h2 & 0x7ff
  if (h2 & 0x1000) {
    const i1 = 1 ^ j1 ^ s
    const i2 = 1 ^ j2 ^ s
    const raw = (s << 23) | (i1 << 22) | (i2 << 21) | ((h1 & 0x3ff) << 11) | imm11
    return make(h2 & 0x4000 ? 'bl' : 'b', 4, { imm: signExtend(raw, 24) * 2 })
  }
  if (h2 & 0x4000) {
    // BLX to ARM code; the machine rejects it on ARMv7-M.
    if (h2 & 1) return undef(4)
    const raw = (s << 23) | ((1 ^ j1 ^ s) << 22) | ((1 ^ j2 ^ s) << 21) | ((h1 & 0x3ff) << 11) | imm11
    return make('blx', 4, { useImm: true, imm: signExtend(raw, 24) * 2 })
  }
  const cond = (h1 >>> 6) & 15
  if (cond < 14) {
    const raw = (s << 19) | (j2 << 18) | (j1 << 17) | ((h1 & 0x3f) << 11) | imm11
    return make('b', 4, { cond, imm: signExtend(raw, 20) * 2 })
  }
  if ((h1 & 0xfff0) === 0xf380 && (h2 & 0xf300) === 0x8000) return make('msr', 4, { rn: h1 & 15, imm: h2 & 0xff, list: (h2 >>> 10) & 3 })
  if (h1 === 0xf3ef && (h2 & 0xf000) === 0x8000) return make('mrs', 4, { rd: (h2 >>> 8) & 15, imm: h2 & 0xff })
  if (h1 === 0xf3af && (h2 & 0xfff0) === 0x80f0) return make('dbg', 4, { imm: h2 & 15 })
  if ((h1 & 0xfff0) === 0xf3c0 && h2 === 0x8f00) return make('bxj', 4, { rm: h1 & 15 })
  if (h1 === 0xf3af && (h2 & 0xff00) === 0x8000) return make(HINTS[h2 & 0xff] ?? 'nop', 4)
  if (h1 === 0xf3bf && (h2 & 0xff00) === 0x8f00) {
    const op = ({ 2: 'clrex', 4: 'dsb', 5: 'dmb', 6: 'isb' } as Record<number, string>)[(h2 >>> 4) & 15]
    if (op) return make(op, 4, { imm: h2 & 15 })
  }
  if ((h1 & 0xfff0) === 0xf7f0 && (h2 & 0xf000) === 0xa000) return make('udf', 4, { imm: ((h1 & 15) << 12) | (h2 & 0xfff) })
  return undef(4)
}
