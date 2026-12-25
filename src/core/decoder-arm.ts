import { ror32, signExtend } from './bits'
import { decodeCoproc } from './coproc'
import { decodeNeon } from './decoder-neon'
import { decodeVfp } from './decoder-vfp'
import { decodeDsp } from './dsp'
import { immShift, make as makeThumb, type Instr } from './decoder'

const make = (op: string, f: Partial<Instr> = {}): Instr => makeThumb(op, 4, { arm: true, ...f })
const undef = (): Instr => make('undefined')

const DP_OPS = ['and', 'eor', 'sub', 'rsb', 'add', 'adc', 'sbc', 'rsc', 'tst', 'teq', 'cmp', 'cmn', 'orr', 'mov', 'bic', 'mvn']
const HINTS = ['nop', 'yield', 'wfe', 'wfi', 'sev']

export function decodeArm(w: number): Instr {
  const cond = w >>> 28
  if (cond === 15) return unconditional(w)
  let i = conditional(w)
  if (i.op === 'undefined') i = decodeDsp(w, true, make) ?? i
  i.cond = cond
  return i
}

function unconditional(w: number): Instr {
  if ((w & 0x0e000000) === 0x02000000 || (w & 0x0f100000) === 0x04000000) return decodeNeon(w >>> 0, make)
  if ((w & 0x0ffffdff) === 0x01010000) return make('setend', { imm: (w >>> 9) & 1 })
  if ((w & 0x0c000000) === 0x0c000000) return decodeCoproc(w >>> 0, true, make) ?? undef()
  const rn = (w >>> 16) & 15
  if ((w & 0x0e000000) === 0x0a000000) return make('blx', { useImm: true, imm: signExtend(w & 0xffffff, 24) * 4 + ((w >>> 23) & 2) })
  const barrier = ({ 1: 'clrex', 4: 'dsb', 5: 'dmb', 6: 'isb' } as Record<number, string>)[(w >>> 4) & 15]
  if ((w & 0x0fffff00) === 0x057ff000 && barrier) return make(barrier, { imm: w & 15 })
  const add = (w & 0x800000) !== 0
  const hint = ({ 0x0550f000: 'pld', 0x0510f000: 'pldw', 0x0450f000: 'pli' } as Record<number, string>)[w & 0x0d70f000]
  if (!hint || (hint === 'pldw' && rn === 15)) return undef()
  if (!(w & 0x02000000)) return make(hint, { rn, useImm: true, imm: w & 0xfff, add })
  return w & 0x10 ? undef() : make(hint, { rn, rm: w & 15, add, ...immShift((w >>> 5) & 3, (w >>> 7) & 31) })
}

function conditional(w: number): Instr {
  const rn = (w >>> 16) & 15
  const rd = (w >>> 12) & 15
  const rs = (w >>> 8) & 15
  const rm = w & 15
  const L = (w & 0x100000) !== 0
  const imm5 = (w >>> 7) & 31
  const type = (w >>> 5) & 3

  switch ((w >>> 25) & 7) {
    case 0:
      if ((w & 0x90) === 0x90) return multiplyOrExtraLoad(w)
      if ((w & 0x01900000) === 0x01000000) {
        if ((w & 0x0fffffd0) === 0x012fff10) return make(w & 0x20 ? 'blx' : 'bx', { rm })
        if ((w & 0x0ffffff0) === 0x012fff20) return rm === 15 ? undef() : make('bxj', { rm })
        if ((w & 0x0fff0ff0) === 0x016f0f10) return make('clz', { rd, rm })
        if ((w & 0x0fff0fff) === 0x010f0000) return make('mrs', { rd })
        if ((w & 0x0ff3fff0) === 0x0120f000 && w & 0xc0000) return make('msr', { rn: rm, list: (w >>> 18) & 3 })
        if ((w & 0x0ff000f0) === 0x01200070) return make('bkpt', { imm: ((w >>> 4) & 0xfff0) | rm })
        return undef()
      }
      return dataProcessing(w, w & 0x10 ? { rm, rs, shift: type } : { rm, ...immShift(type, imm5) })
    case 1: {
      if ((w & 0x01900000) === 0x01000000) {
        const imm16 = (rn << 12) | (w & 0xfff)
        if ((w & 0x0ff00000) === 0x03000000) return make('movw', { rd, useImm: true, imm: imm16 })
        if ((w & 0x0ff00000) === 0x03400000) return make('movt', { rd, useImm: true, imm: imm16 })
        if ((w & 0x0ffffff0) === 0x0320f0f0) return make('dbg', { imm: rm })
        if ((w & 0x0fffff00) === 0x0320f000) return make(HINTS[w & 0xff] ?? 'nop')
        if ((w & 0x0ff3f000) === 0x0320f000 && w & 0xc0000) return make('msr', { useImm: true, list: (w >>> 18) & 3, imm: ror32(w & 0xff, 2 * rs) })
        return undef()
      }
      const value = ror32(w & 0xff, 2 * rs)
      return dataProcessing(w, { useImm: true, imm: value, immCarry: rs === 0 ? -1 : ((value >>> 31) as 0 | 1) })
    }
    case 2: case 3: {
      const register = (w & 0x02000000) !== 0
      if (register && w & 0x10) return media(w)
      const index = (w & 0x01000000) !== 0
      const w21 = (w & 0x200000) !== 0
      let op = (L ? 'ldr' : 'str') + (w & 0x400000 ? 'b' : '')
      if (!index && w21) op += 't'
      const offset = register ? { rm, ...immShift(type, imm5) } : { useImm: true, imm: w & 0xfff }
      return make(op, { rd, rn, index, add: (w & 0x800000) !== 0, wback: !index || w21, ...offset })
    }
    case 4: {
      if (w & 0x400000 || !(w & 0xffff) || rn === 15) return undef() // the ^ forms need privileged modes
      const wback = (w & 0x200000) !== 0
      const list = w & 0xffff
      const mode = ['da', '', 'db', 'ib'][(w >>> 23) & 3]
      if (rn === 13 && wback && list & (list - 1)) {
        if (L && mode === '') return make('pop', { rn, list, wback })
        if (!L && mode === 'db') return make('push', { rn, list, wback })
      }
      return make((L ? 'ldm' : 'stm') + mode, { rn, list, wback })
    }
    case 5: return make(w & 0x01000000 ? 'bl' : 'b', { imm: signExtend(w & 0xffffff, 24) * 4 })
    case 6: return decodeVfp(w, true)
    case 7: return w & 0x01000000 ? make('svc', { imm: w & 0xffffff }) : decodeVfp(w, true)
    default: return undef()
  }
}

function dataProcessing(w: number, operand: Partial<Instr>): Instr {
  const code = (w >>> 21) & 15
  const op = DP_OPS[code]
  const s = (w & 0x100000) !== 0
  const rn = (w >>> 16) & 15
  const rd = (w >>> 12) & 15
  if (code >= 8 && code < 12) return make(op, { s, rn, ...operand })
  // Writing pc with S set is an exception return, which user code cannot do.
  if (rd === 15 && s) return undef()
  if (code === 13 || code === 15) return make(op, { s, rd, ...operand })
  return make(op, { s, rd, rn, ...operand })
}

function multiplyOrExtraLoad(w: number): Instr {
  const a = (w >>> 16) & 15
  const b = (w >>> 12) & 15
  const c = (w >>> 8) & 15
  const d = w & 15
  const s = (w & 0x100000) !== 0
  const kind = (w >>> 5) & 3
  if (kind === 0) {
    if (!(w & 0x01000000)) {
      switch ((w >>> 21) & 7) {
        case 0: return make('mul', { s, rd: a, rn: d, rm: c })
        case 1: return make('mla', { s, rd: a, rn: d, rm: c, ra: b })
        case 3: return s ? undef() : make('mls', { rd: a, rn: d, rm: c, ra: b })
        case 4: case 5: case 6: case 7:
          return make(['umull', 'umlal', 'smull', 'smlal'][(w >>> 21) & 3], { s, rd: b, ra: a, rn: d, rm: c })
        default: return undef()
      }
    }
    if ((w & 0x00b00f00) === 0) return a === 15 || a === b || a === d ? undef() : make(w & 0x400000 ? 'swpb' : 'swp', { rd: b, rm: d, rn: a })
    if ((w & 0x01e00f00) === 0x01a00f00) {
      if (s) return d === 15 && !(b & 1) && b < 14 ? make('ldrexd', { rd: b, rm: b + 1, rn: a }) : undef()
      return d & 1 || d >= 14 ? undef() : make('strexd', { rd: d, rm: d + 1, ra: b, rn: a })
    }
    const suffix = ({ 0: '', 2: 'b', 3: 'h' } as Record<number, string>)[(w >>> 21) & 3]
    if (!(w & 0x800000) || suffix === undefined || (w & 0xf00) !== 0xf00) return undef()
    if (s) return d === 15 ? make(`ldrex${suffix}`, { rd: b, rn: a, useImm: true }) : undef()
    return make(`strex${suffix}`, { rd: d, ra: b, rn: a, useImm: true })
  }
  const index = (w & 0x01000000) !== 0
  const wbit = (w & 0x200000) !== 0
  /** Post-indexed with the W bit set: the unprivileged forms. */
  const user = !index && wbit
  const op = s ? ['', 'ldrh', 'ldrsb', 'ldrsh'][kind] : ['', 'strh', 'ldrd', 'strd'][kind]
  const double = op.endsWith('d')
  if ((double && (b & 1 || user)) || (user && (b === 15 || a === 15 || a === b))) return undef()
  const offset = w & 0x400000 ? { useImm: true, imm: (c << 4) | d } : { rm: d }
  return make(user ? `${op}t` : op, { rd: b, ra: double ? b + 1 : -1, rn: a, index, add: (w & 0x800000) !== 0, wback: !index || wbit, ...offset })
}

function media(w: number): Instr {
  const hi = (w >>> 16) & 15
  const rd = (w >>> 12) & 15
  const rm = w & 15
  const lsb = (w >>> 7) & 31
  const field = (w >>> 16) & 31
  const op = (w >>> 20) & 0xff
  if (op === 0x71 || op === 0x73) {
    return (w & 0xf0f0) === 0xf010 ? make(op === 0x71 ? 'sdiv' : 'udiv', { rd: hi, rn: rm, rm: (w >>> 8) & 15 }) : undef()
  }
  const low = w & 0x70
  const pair = op & 0xfe
  if ((pair === 0x7a || pair === 0x7e) && low === 0x50) return lsb + field > 31 ? undef() : make(pair === 0x7a ? 'sbfx' : 'ubfx', { rd, rn: rm, lsb, width: field + 1 })
  if (pair === 0x7c && low === 0x10) return field < lsb ? undef() : rm === 15 ? make('bfc', { rd, lsb, width: field - lsb + 1 }) : make('bfi', { rd, rn: rm, lsb, width: field - lsb + 1 })
  if ((pair === 0x6a || pair === 0x6e) && (w & 0x30) === 0x10) {
    return make(pair === 0x6a ? 'ssat' : 'usat', { rd, rn: rm, width: pair === 0x6a ? field + 1 : field, ...immShift(w & 0x40 ? 2 : 0, lsb) })
  }
  const extend = ({ 0x6a: 'sxtb', 0x6b: 'sxth', 0x6e: 'uxtb', 0x6f: 'uxth' } as Record<number, string>)[op]
  if (extend && hi === 15 && (w & 0x3f0) === 0x070) return make(extend, { rd, rm, shift: 3, shiftAmount: ((w >>> 10) & 3) * 8 })
  const reverse = ({ 0x6bf0f30: 'rev', 0x6bf0fb0: 'rev16', 0x6ff0f30: 'rbit', 0x6ff0fb0: 'revsh' } as Record<number, string>)[w & 0x0fff0ff0]
  if (reverse) return make(reverse, { rd, rm })
  if ((w & 0xfff000f0) >>> 0 === 0xe7f000f0) return make('udf', { imm: ((w >>> 4) & 0xfff0) | rm })
  return undef()
}
