import { COND_NAMES, SHIFT_NAMES, encodeImm, hex } from './bits'
import { BARRIERS, COPROC_BASES, encodeCoproc } from './coproc'
import { DSP_BASES, dspByName, encodeDsp } from './dsp'
import { NEON_BASES, encodeNeon, isNeon } from './encoder-neon'
import { VFP_BASES, encodeVfp, isVfp } from './encoder-vfp'
import { AsmError, evaluate } from './expr'
import { popcount } from './machine'
import { operandReader, regNumber, type EncodeEnv, type Shift } from './operands'
import { SYSREGS } from './sysregs'

export interface Mnemonic {
  base: string
  s: boolean
  cond: number
  width: '' | 'n' | 'w'
  /** Data types of a floating-point instruction, such as `.f32`. */
  types: string
}

const S_BASES = 'and eor lsl lsr asr ror rrx adc sbc rsb rsc neg orr orn bic mvn mul mla umull smull umlal smlal add sub mov'.split(' ')
const PLAIN_BASES = ('tst teq cmp cmn addw subw movw movt adr mls udiv sdiv ' +
  'sbfx ubfx bfi bfc ssat usat sxtb sxth uxtb uxth clz rbit rev rev16 revsh ' +
  'ldr ldrb ldrh ldrsb ldrsh str strb strh ldrt ldrbt ldrht ldrsbt ldrsht strt strbt strht ldrd strd ' +
  'ldrex ldrexb ldrexh ldrexd strex strexb strexh strexd clrex swp swpb pld pldw pli ' +
  'ldm ldmia ldmfd ldmdb ldmea ldmib ldmed ldmda ldmfa stm stmia stmea stmdb stmfd stmib stmfa stmda stmed push pop ' +
  'b bl bx bxj blx cbz cbnz tbb tbh svc bkpt udf setend dbg nop yield wfe wfi sev dmb dsb isb mrs msr cpsid cpsie').split(' ')
export const ALL_BASES = [...S_BASES, ...PLAIN_BASES, ...COPROC_BASES, ...DSP_BASES, ...new Set([...VFP_BASES, ...NEON_BASES])]
const S_SET = new Set(S_BASES)
const BY_LENGTH = [...ALL_BASES].sort((a, b) => b.length - a.length)

export function condIndex(name: string): number {
  if (name === 'hs') return 2
  if (name === 'lo') return 3
  return (COND_NAMES as readonly string[]).indexOf(name)
}

const mnemonicCache = new Map<string, Mnemonic | null>()

export function parseMnemonic(text: string): Mnemonic | null {
  const key = text.toLowerCase()
  let m = mnemonicCache.get(key)
  if (m === undefined) { m = split(key); mnemonicCache.set(key, m) }
  return m
}

function split(text: string): Mnemonic | null {
  const v = /^(v[a-z]+\d*[a-z]*)((?:\.[a-z]?\d+)+)$/.exec(text)
  if (v) { const m = split(v[1]); return m && { ...m, types: v[2] } }
  const w = /^(.*)\.([nw])$/.exec(text)
  const body = w ? w[1] : text
  const width = (w ? w[2] : '') as Mnemonic['width']
  for (const base of BY_LENGTH) {
    if (!body.startsWith(base)) continue
    let rest = body.slice(base.length)
    let s = false
    if (rest[0] === 's' && S_SET.has(base)) { s = true; rest = rest.slice(1) }
    const cond = rest === '' ? 14 : condIndex(rest)
    if (cond >= 0) return { base, s, cond, width, types: '' }
  }
  return null
}

/** Encodes one instruction to halfwords. Picks the 16-bit form when one exists and `width` allows it. */
export function encode(m: Mnemonic, ops: string[], env: EncodeEnv, forceWide: boolean): number[] {
  const { base, s, inIT, width } = { ...m, inIT: env.inIT }
  const canNarrow = width !== 'w' && !forceWide
  /** 16-bit data processing sets flags outside an IT block and leaves them alone inside one. */
  const dpNarrow = canNarrow && s !== inIT
  const pc = env.here
  const pcAligned = (pc + 4) & ~3
  const low = (...r: number[]) => r.every((x) => x < 8)
  const fail = (msg: string): never => { throw new AsmError(msg) }

  const narrow = (h: number) => [h & 0xffff]
  const wide = (h1: number, h2: number): number[] => {
    if (width === 'n') fail(`"${base}" with these operands has no 16-bit encoding (remove .n)`)
    return [h1 & 0xffff, h2 & 0xffff]
  }

  const { count, reg, isReg, value, isImm, imm, imm32, shiftOf, regMask, address: parseAddress } = operandReader(base, ops, env)
  const constShift = (t: string | undefined): Shift => {
    const sh = shiftOf(t)
    if (sh.reg >= 0) fail('Thumb-2 has no register-shifted operand here; shift in a separate instruction')
    return sh
  }
  const plain = (sh: Shift) => sh.type === 0 && sh.amount === 0
  const shiftBits = (sh: Shift) => ((sh.amount & 0x1c) << 10) | ((sh.amount & 3) << 6) | (sh.type << 4)
  const noPC = (...rs: number[]) => { if (rs.some((r) => r === 15)) fail(`pc cannot be used here with "${base}"`) }
  const noSPPC = (...rs: number[]) => { if (rs.some((r) => r === 15 || r === 13)) fail(`sp and pc cannot be used with "${base}"`) }

  const immFields = (i12: number): [number, number] => [(i12 & 0x800) >>> 1, ((i12 & 0x700) << 4) | (i12 & 0xff)]
  const modImm = (code: number, sBit: boolean, rn: number, rd: number, v: number): number[] | null => {
    const e = encodeImm(v)
    if (e === null) return null
    const [hi, lo] = immFields(e)
    return wide(0xf000 | hi | (code << 5) | (sBit ? 0x10 : 0) | rn, lo | (rd << 8))
  }
  const plainImm = (op: number, rn: number, rd: number, v: number): number[] => {
    const [hi, lo] = immFields(v)
    return wide(op | hi | rn, lo | (rd << 8))
  }
  const shiftedReg = (code: number, sBit: boolean, rn: number, rd: number, rm: number, sh: Shift) =>
    wide(0xea00 | (code << 5) | (sBit ? 0x10 : 0) | rn, (rd << 8) | rm | shiftBits(sh))
  const noImm = (v: number): never =>
    fail(`Constant ${v} (0x${hex(v)}) cannot be encoded in "${base}"; load it with ldr rX, =${v} or movw/movt first`)

  /** rd, rn and the index of operand 2, accepting the two-operand form. */
  const three = (): { rd: number; rn: number; k: number } => {
    const twoForm = ops.length === 2 || (ops.length === 3 && !isReg(2) && !isImm(2) && /^(lsl|asl|lsr|asr|ror|rrx)\b/i.test(ops[2]))
    if (twoForm) return { rd: reg(0), rn: reg(0), k: 1 }
    count(2, 3, 4)
    return { rd: reg(0), rn: reg(1), k: 2 }
  }

  /** Branch displacement from this instruction, checked for alignment. */
  const displacement = (k: number): number => {
    if (ops[k] === undefined) fail(`"${base}" is missing its target`)
    const d = value(ops[k]) - (pc + 4)
    if (d & 1) fail('Branch target is not halfword aligned')
    return d
  }

  const NARROW_DP: Record<string, number> = { and: 0, eor: 1, adc: 5, sbc: 6, orr: 12, bic: 14 }
  const WIDE_DP: Record<string, number> = { and: 0, bic: 1, orr: 2, orn: 3, eor: 4, adc: 10, sbc: 11, rsb: 14 }

  const shiftImm = (type: number, rd: number, rm: number, amount: number): number[] => {
    if (amount === 0) type = 0
    noPC(rd, rm)
    if (dpNarrow && low(rd, rm) && type < 3 && !(inIT && type === 0 && amount === 0)) return narrow((type << 11) | ((amount & 31) << 6) | (rm << 3) | rd)
    return shiftedReg(2, s, 15, rd, rm, { type, amount: amount & 31, reg: -1 })
  }

  if (base[0] === 'v' && isNeon(m, ops, env.profile)) {
    const { word, conditional } = encodeNeon(m, ops, env, false)
    if (conditional) return wide((word | 0xe0000000) >>> 16, word)
    const top = word >>> 24
    return wide(((top === 0xf4 ? 0xf9 : top === 0xf3 ? 0xff : 0xef) << 8) | ((word >>> 16) & 0xff), word)
  }
  if (isVfp(base)) {
    const word = encodeVfp(m, ops, env, false) | 0xe0000000
    return wide(word >>> 16, word)
  }
  if (COPROC_BASES.includes(base)) { const word = encodeCoproc(base, ops, env, false) | 0xe0000000; return wide(word >>> 16, word) }
  const dsp = dspByName.get(base)
  if (dsp) { const word = encodeDsp(dsp, ops, env, false); return wide(word >>> 16, word) }

  switch (base) {
    case 'add': case 'sub': {
      const { rd, rn, k } = three()
      let sub = base === 'sub' ? 1 : 0
      if (!isReg(k)) {
        let v = imm32(k)
        const flipped = v < 0
        if (flipped) { v = -v; sub ^= 1 }
        if (rn === 15) {
          if (rd === 15 || s) fail('pc cannot be used here')
          if (v > 4095) noImm(v)
          if (canNarrow && !sub && low(rd) && v % 4 === 0 && v <= 1020) return narrow(0xa000 | (rd << 8) | (v / 4))
          return plainImm(sub ? 0xf2a0 : 0xf200, 15, rd, v)
        }
        noPC(rd)
        if (canNarrow && !s && rn === 13 && v % 4 === 0) {
          if (rd === 13 && v <= 508) return narrow(0xb000 | (sub << 7) | (v / 4))
          if (low(rd) && !sub && v <= 1020) return narrow(0xa800 | (rd << 8) | (v / 4))
        }
        if (dpNarrow && !flipped && low(rd, rn)) {
          if (rd === rn && v <= 255) return narrow(0x3000 | (sub << 11) | (rd << 8) | v)
          if (v <= 7) return narrow(0x1c00 | (sub << 9) | (v << 6) | (rn << 3) | rd)
        }
        if (rd === 13 && rn !== 13) fail('sp can only be the destination when it is also the first operand')
        const e = modImm(sub ? 13 : 8, s, rn, rd, v)
        if (e) return e
        if (!s && v <= 4095) return plainImm(sub ? 0xf2a0 : 0xf200, rn, rd, v)
        return modImm(sub ? 8 : 13, s, rn, rd, -v >>> 0) ?? noImm(v)
      }
      const rm = reg(k)
      const sh = constShift(ops[k + 1])
      if (plain(sh)) {
        if (dpNarrow && low(rd, rn, rm)) return narrow(0x1800 | (sub << 9) | (rm << 6) | (rn << 3) | rd)
        if (canNarrow && !sub && !s && (rd === rn || rd === rm)) {
          const other = rd === rn ? rm : rn
          return narrow(0x4400 | ((rd & 8) << 4) | (other << 3) | (rd & 7))
        }
      }
      noPC(rd, rn, rm)
      if (rm === 13) fail('sp cannot be the last operand here')
      if (rd === 13 && rn !== 13) fail('sp can only be the destination when it is also the first operand')
      return shiftedReg(sub ? 13 : 8, s, rn, rd, rm, sh)
    }

    case 'and': case 'orr': case 'eor': case 'bic': case 'orn': case 'adc': case 'sbc': case 'rsb': {
      const { rd, rn, k } = three()
      noSPPC(rd, rn)
      if (!isReg(k)) {
        const v = imm32(k)
        if (base === 'rsb' && v === 0 && dpNarrow && low(rd, rn)) return narrow(0x4240 | (rn << 3) | rd)
        const e = modImm(WIDE_DP[base], s, rn, rd, v)
        if (e) return e
        const opposite = ({ and: 'bic', bic: 'and', orr: 'orn', orn: 'orr', adc: 'sbc', sbc: 'adc' } as Record<string, string>)[base]
        return (opposite && modImm(WIDE_DP[opposite], s, rn, rd, ~v >>> 0)) || noImm(v)
      }
      const rm = reg(k)
      noSPPC(rm)
      const sh = constShift(ops[k + 1])
      if (dpNarrow && plain(sh) && base in NARROW_DP && low(rd, rn, rm)) {
        if (rd === rn) return narrow(0x4000 | (NARROW_DP[base] << 6) | (rm << 3) | rd)
        if (rd === rm && base !== 'sbc' && base !== 'bic') return narrow(0x4000 | (NARROW_DP[base] << 6) | (rn << 3) | rd)
      }
      return shiftedReg(WIDE_DP[base], s, rn, rd, rm, sh)
    }

    case 'neg':
      count(2)
      return encode({ ...m, base: 'rsb' }, [ops[0], ops[1], '#0'], env, forceWide)

    case 'tst': case 'teq': case 'cmp': case 'cmn': {
      count(2, 3)
      const rn = reg(0)
      const code = { tst: 0, teq: 4, cmp: 13, cmn: 8 }[base]
      noPC(rn)
      if (!isReg(1)) {
        const v = imm32(1)
        if (base === 'cmp' && canNarrow && low(rn) && v >= 0 && v <= 255) return narrow(0x2800 | (rn << 8) | v)
        const e = modImm(code, true, rn, 15, v)
        if (e) return e
        if (base === 'cmp') return modImm(8, true, rn, 15, -v >>> 0) ?? noImm(v)
        if (base === 'cmn') return modImm(13, true, rn, 15, -v >>> 0) ?? noImm(v)
        return noImm(v)
      }
      const rm = reg(1)
      const sh = constShift(ops[2])
      if (canNarrow && plain(sh)) {
        if (base !== 'teq' && low(rn, rm)) return narrow(0x4000 | ({ tst: 8, cmp: 10, cmn: 11 }[base] << 6) | (rm << 3) | rn)
        if (base === 'cmp') return narrow(0x4500 | ((rn & 8) << 4) | (rm << 3) | (rn & 7))
      }
      noPC(rm)
      return shiftedReg(code, true, rn, 15, rm, sh)
    }

    case 'mov': case 'mvn': {
      count(2, 3)
      const rd = reg(0)
      const not = base === 'mvn'
      if (!isReg(1)) {
        const v = imm32(1)
        noPC(rd)
        if (!not && dpNarrow && low(rd) && v >= 0 && v <= 255) return narrow(0x2000 | (rd << 8) | v)
        const e = modImm(not ? 3 : 2, s, 15, rd, v)
        if (e) return e
        const movw = not ? ~v >>> 0 : v >>> 0
        const inv = modImm(not ? 2 : 3, s, 15, rd, ~v >>> 0)
        if (inv) return inv
        if (!s && movw <= 0xffff) return plainImm(0xf240, movw >>> 12, rd, movw & 0xfff)
        return noImm(v)
      }
      const rm = reg(1)
      if (ops[2] !== undefined) {
        const sh = shiftOf(ops[2])
        if (!not) {
          if (sh.reg >= 0) return encode({ ...m, base: SHIFT_NAMES[sh.type] }, [ops[0], ops[1], ops[2].replace(/^\w+\s*/, '')], env, forceWide)
          if (sh.type === 3 && sh.amount === 0) return shiftedReg(2, s, 15, rd, rm, sh)
          return shiftImm(sh.type, rd, rm, sh.amount || (sh.type ? 32 : 0))
        }
        return shiftedReg(3, s, 15, rd, rm, constShift(ops[2]))
      }
      if (not) {
        noSPPC(rd, rm)
        if (dpNarrow && low(rd, rm)) return narrow(0x43c0 | (rm << 3) | rd)
        return shiftedReg(3, s, 15, rd, rm, constShift(undefined))
      }
      if (!s && canNarrow) return narrow(0x4600 | ((rd & 8) << 4) | (rm << 3) | (rd & 7))
      if (s && canNarrow && !inIT && low(rd, rm)) return narrow((rm << 3) | rd)
      noPC(rd, rm)
      return shiftedReg(2, s, 15, rd, rm, constShift(undefined))
    }

    case 'movw': case 'movt': {
      count(2)
      const rd = reg(0)
      noSPPC(rd)
      // Accept the GNU relocation operators #:lower16:sym and #:upper16:sym.
      const rel = /^#?\s*:(lower16|upper16):(.*)$/i.exec(ops[1])
      let v: number
      if (rel) v = rel[1].toLowerCase() === 'lower16' ? value(rel[2]) & 0xffff : (value(rel[2]) >>> 16) & 0xffff
      else v = imm(1, 0, 0xffff)
      return plainImm(base === 'movw' ? 0xf240 : 0xf2c0, v >>> 12, rd, v & 0xfff)
    }

    case 'lsl': case 'lsr': case 'asr': case 'ror': {
      const { rd, rn, k } = three()
      const type = SHIFT_NAMES.indexOf(base)
      if (!isReg(k)) return shiftImm(type, rd, rn, imm(k, 0, type === 1 || type === 2 ? 32 : 31, 'Shift amount'))
      const rm = reg(k)
      noSPPC(rd, rn, rm)
      if (dpNarrow && rd === rn && low(rd, rm)) return narrow(0x4000 | ([2, 3, 4, 7][type] << 6) | (rm << 3) | rd)
      return wide(0xfa00 | (type << 5) | (s ? 0x10 : 0) | rn, 0xf000 | (rd << 8) | rm)
    }
    case 'rrx':
      count(2)
      return shiftedReg(2, s, 15, reg(0), reg(1), { type: 3, amount: 0, reg: -1 })

    case 'addw': case 'subw': {
      const { rd, rn, k } = three()
      noPC(rd)
      return plainImm(base === 'addw' ? 0xf200 : 0xf2a0, rn, rd, imm(k, 0, 4095))
    }

    case 'adr': {
      count(2)
      const rd = reg(0)
      noSPPC(rd)
      const d = value(ops[1]) - pcAligned
      if (canNarrow && low(rd) && d >= 0 && d <= 1020 && d % 4 === 0) return narrow(0xa000 | (rd << 8) | (d / 4))
      if (Math.abs(d) > 4095) fail(`"${ops[1]}" is too far away for adr; use ldr ${ops[0]}, =${ops[1]}`)
      return plainImm(d < 0 ? 0xf2a0 : 0xf200, 15, rd, Math.abs(d))
    }

    case 'mul': {
      const { rd, rn, k } = three()
      const rm = reg(k)
      noSPPC(rd, rn, rm)
      if (dpNarrow && low(rd, rn, rm) && (rd === rm || rd === rn)) return narrow(0x4340 | ((rd === rm ? rn : rm) << 3) | rd)
      if (s) fail('muls needs low registers with the destination equal to one source')
      return ops.length === 2 ? wide(0xfb00 | rm, 0xf000 | (rd << 8) | rd) : wide(0xfb00 | rn, 0xf000 | (rd << 8) | rm)
    }
    case 'mla': case 'mls': {
      count(4)
      if (s) fail('mlas is only available in ARM state')
      noSPPC(reg(0), reg(1), reg(2), reg(3))
      return wide(0xfb00 | reg(1), (reg(3) << 12) | (reg(0) << 8) | (base === 'mls' ? 0x10 : 0) | reg(2))
    }
    case 'umull': case 'smull': case 'umlal': case 'smlal': {
      count(4)
      if (s) fail(`${base}s is only available in ARM state`)
      noSPPC(reg(0), reg(1), reg(2), reg(3))
      if (reg(0) === reg(1)) fail('RdLo and RdHi must be different registers')
      return wide({ smull: 0xfb80, umull: 0xfba0, smlal: 0xfbc0, umlal: 0xfbe0 }[base] | reg(2), (reg(0) << 12) | (reg(1) << 8) | reg(3))
    }
    case 'udiv': case 'sdiv': {
      const { rd, rn, k } = three()
      noSPPC(rd, rn, reg(k))
      return wide((base === 'sdiv' ? 0xfb90 : 0xfbb0) | rn, 0xf0f0 | (rd << 8) | reg(k))
    }

    case 'sbfx': case 'ubfx': case 'bfi': case 'bfc': {
      count(base === 'bfc' ? 3 : 4)
      const k = base === 'bfc' ? 1 : 2
      const rd = reg(0)
      const rn = base === 'bfc' ? 15 : reg(1)
      noSPPC(rd)
      if (base !== 'bfc') noSPPC(rn)
      const lsb = imm(k, 0, 31, 'Bit position')
      const w = imm(k + 1, 1, 32 - lsb, 'Field width')
      const lo = ((lsb & 0x1c) << 10) | ((lsb & 3) << 6) | (rd << 8)
      if (base === 'sbfx' || base === 'ubfx') return wide((base === 'sbfx' ? 0xf340 : 0xf3c0) | rn, lo | (w - 1))
      return wide(0xf360 | rn, lo | (lsb + w - 1))
    }
    case 'ssat': case 'usat': {
      count(3, 4)
      const rd = reg(0)
      const rn = reg(2)
      noSPPC(rd, rn)
      const sat = base === 'ssat' ? imm(1, 1, 32) - 1 : imm(1, 0, 31)
      const sh = constShift(ops[3])
      if (sh.type !== 0 && sh.type !== 2) fail('Only lsl and asr are allowed here')
      if (sh.type === 2 && sh.amount === 0) fail('asr #32 is not available here')
      return wide((base === 'ssat' ? 0xf300 : 0xf380) | (sh.type === 2 ? 0x20 : 0) | rn, ((sh.amount & 0x1c) << 10) | ((sh.amount & 3) << 6) | (rd << 8) | sat)
    }

    case 'sxtb': case 'sxth': case 'uxtb': case 'uxth': {
      count(1, 2, 3)
      const rd = reg(0)
      const rm = ops.length === 1 ? rd : reg(1)
      noSPPC(rd, rm)
      const sh = constShift(ops[2])
      if (sh.amount % 8 || (sh.amount && sh.type !== 3)) fail('Rotation must be ror #8, #16 or #24')
      const idx = ['sxth', 'sxtb', 'uxth', 'uxtb'].indexOf(base)
      if (canNarrow && low(rd, rm) && !sh.amount) return narrow(0xb200 | (idx << 6) | (rm << 3) | rd)
      return wide([0xfa0f, 0xfa4f, 0xfa1f, 0xfa5f][idx], 0xf080 | (rd << 8) | (sh.amount << 1) | rm)
    }
    case 'clz': case 'rbit': case 'rev': case 'rev16': case 'revsh': {
      count(2)
      const rd = reg(0)
      const rm = reg(1)
      noSPPC(rd, rm)
      if (base === 'clz') return wide(0xfab0 | rm, 0xf080 | (rd << 8) | rm)
      const idx = ['rev', 'rev16', 'rbit', 'revsh'].indexOf(base)
      if (canNarrow && base !== 'rbit' && low(rd, rm)) return narrow(0xba00 | (idx << 6) | (rm << 3) | rd)
      return wide(0xfa90 | rm, 0xf080 | (rd << 8) | (idx << 4) | rm)
    }

    case 'ldr': case 'ldrb': case 'ldrh': case 'ldrsb': case 'ldrsh': case 'str': case 'strb': case 'strh': case 'pld': case 'pldw': case 'pli':
      if (base === 'pldw' && env.profile === 'm') fail('Cortex-M has no "pldw"; use pld')
      return loadStore()
    case 'ldrt': case 'ldrbt': case 'ldrht': case 'ldrsbt': case 'ldrsht': case 'strt': case 'strbt': case 'strht': {
      count(2)
      const a = address(1)
      if (a.rm >= 0 || a.wback || a.literal || a.offset < 0 || a.offset > 255) fail(`"${base}" takes [Rn, #0-255]`)
      return wide(lsOpcode(base.slice(0, -1)) | a.rn, (reg(0) << 12) | 0xe00 | a.offset)
    }
    case 'ldrd': case 'strd': {
      const two = isReg(1)
      const k = two ? 2 : 1
      const rt = reg(0)
      const rt2 = two ? reg(1) : rt + 1
      noSPPC(rt, rt2)
      const a = address(k)
      if (a.literal) {
        if (base === 'strd') fail('Cannot store to a literal')
        a.offset = a.target - pcAligned
        a.negative = a.offset < 0
        a.rn = 15
      }
      if (a.rm >= 0) fail(`"${base}" does not take a register offset`)
      if (a.offset % 4 || Math.abs(a.offset) > 1020) fail('Offset must be a multiple of 4 between -1020 and 1020')
      return wide(0xe840 | (a.index ? 0x100 : 0) | (a.negative ? 0 : 0x80) | (a.wback ? 0x20 : 0) | (base === 'ldrd' ? 0x10 : 0) | a.rn,
        (rt << 12) | (rt2 << 8) | (Math.abs(a.offset) / 4))
    }
    case 'ldrex': case 'ldrexb': case 'ldrexh': case 'strex': case 'strexb': case 'strexh': {
      const store = base[0] === 's'
      count(store ? 3 : 2)
      const rt = reg(store ? 1 : 0)
      const a = address(store ? 2 : 1)
      const maxOff = base.length === 5 ? 1020 : 0
      if (a.rm >= 0 || a.wback || a.literal || a.offset < 0 || a.offset > maxOff || a.offset % 4) fail(`"${base}" takes ${maxOff ? '[Rn, #0-1020]' : '[Rn]'}`)
      if (store && (reg(0) === rt || reg(0) === a.rn)) fail('The status register must differ from the other registers')
      if (maxOff) return store ? wide(0xe840 | a.rn, (rt << 12) | (reg(0) << 8) | (a.offset / 4)) : wide(0xe850 | a.rn, (rt << 12) | 0xf00 | (a.offset / 4))
      const size = base.endsWith('h') ? 0x50 : 0x40
      return store ? wide(0xe8c0 | a.rn, (rt << 12) | 0xf00 | size | reg(0)) : wide(0xe8d0 | a.rn, (rt << 12) | 0xf0f | size)
    }
    case 'ldrexd': case 'strexd': {
      if (env.profile === 'm') fail(`Cortex-M has no "${base}"`)
      const { rt, rt2, rn, status } = exclusivePair(base, ops, env)
      noSPPC(rt, rt2)
      if (base === 'ldrexd' && rt === rt2) fail('The two data registers must be different')
      return base === 'ldrexd' ? wide(0xe8d0 | rn, (rt << 12) | (rt2 << 8) | 0x7f) : wide(0xe8c0 | rn, (rt << 12) | (rt2 << 8) | 0x70 | status)
    }
    case 'clrex': return wide(0xf3bf, 0x8f2f)

    case 'ldm': case 'ldmia': case 'ldmfd': case 'ldmdb': case 'ldmea':
    case 'stm': case 'stmia': case 'stmea': case 'stmdb': case 'stmfd': {
      count(2)
      const load = base[0] === 'l'
      const db = base.endsWith('db') || base === 'ldmea' || base === 'stmfd'
      const wback = ops[0].endsWith('!')
      const rn = regNumber(ops[0].replace(/!$/, ''))
      if (rn < 0) fail(`Expected a register, got "${ops[0]}"`)
      noPC(rn)
      const list = regMask(ops[1])
      return multiple(load, db, wback, rn, list)
    }
    case 'push': case 'pop': {
      count(1)
      const list = regMask(ops[0])
      const extra = base === 'push' ? 14 : 15
      if (canNarrow && !(list & ~(0xff | (1 << extra)))) {
        return narrow((base === 'push' ? 0xb400 : 0xbc00) | (list & 0xff) | (list & (1 << extra) ? 0x100 : 0))
      }
      if (popcount(list) === 1) {
        const rt = 31 - Math.clz32(list)
        if (rt === 13 || (rt === 15 && base === 'push')) fail(`${rt === 13 ? 'sp' : 'pc'} cannot be in the list of "${base}"`)
        return base === 'push' ? wide(0xf84d, (rt << 12) | 0xd04) : wide(0xf85d, (rt << 12) | 0xb04)
      }
      return multiple(base === 'pop', base === 'push', true, 13, list)
    }

    case 'b': {
      count(1)
      const d = displacement(0)
      // Inside an IT block the condition comes from IT, so the plain encoding is used.
      if (m.cond !== 14 && !inIT) {
        if (canNarrow && d >= -256 && d <= 254) return narrow(0xd000 | (m.cond << 8) | ((d >> 1) & 0xff))
        if (d < -1048576 || d > 1048574) fail('Conditional branch target is out of range (±1 MB)')
        const x = d >> 1
        return wide(0xf000 | ((x >> 9) & 0x400) | (m.cond << 6) | ((x >> 11) & 0x3f), 0x8000 | ((x >> 4) & 0x2000) | ((x >> 7) & 0x800) | (x & 0x7ff))
      }
      if (canNarrow && d >= -2048 && d <= 2046) return narrow(0xe000 | ((d >> 1) & 0x7ff))
      return longBranch(d, 0x9000)
    }
    case 'bl': count(1); return longBranch(displacement(0), 0xd000)
    case 'bx': count(1); return narrow(0x4700 | (reg(0) << 3))
    case 'bxj':
      count(1)
      if (env.profile === 'm') fail('Cortex-M has no "bxj"; use bx')
      noSPPC(reg(0))
      return wide(0xf3c0 | reg(0), 0x8f00)
    case 'setend':
      if (env.profile === 'm') fail('Cortex-M cannot change the byte order; "setend" needs a Cortex-A')
      if (inIT) fail('"setend" is not allowed in an IT block')
      return narrow(0xb650 | (endianness(ops) << 3))
    case 'dbg': count(1); return wide(0xf3af, 0x80f0 | imm(0, 0, 15))
    case 'blx':
      count(1)
      if (!isReg(0)) {
        if (env.profile === 'm') fail('blx needs a register on Cortex-M; use bl for a label')
        const d = value(ops[0]) - pcAligned
        if (d % 4) fail('blx target must be word aligned ARM code')
        return longBranch(d, 0xc000)
      }
      return narrow(0x4780 | (reg(0) << 3))
    case 'cbz': case 'cbnz': {
      count(2)
      if (inIT) fail(`"${base}" is not allowed in an IT block`)
      const d = displacement(1)
      if (!low(reg(0))) fail(`"${base}" needs a low register (r0-r7)`)
      if (d < 0 || d > 126) fail(`"${base}" can only branch forward by up to 126 bytes; the target is ${d} bytes away`)
      return narrow((base === 'cbz' ? 0xb100 : 0xb900) | ((d & 0x40) << 3) | ((d & 0x3e) << 2) | reg(0))
    }
    case 'tbb': case 'tbh': {
      count(1)
      const tm = /^\[\s*(\w+)\s*,\s*(\w+)\s*(?:,\s*lsl\s*#?\s*1\s*)?\]$/i.exec(ops[0])
      const rn = tm ? regNumber(tm[1]) : -1
      const rm = tm ? regNumber(tm[2]) : -1
      if (rn < 0 || rm < 0 || /lsl/i.test(ops[0]) !== (base === 'tbh')) fail(`Expected ${base === 'tbb' ? '[Rn, Rm]' : '[Rn, Rm, lsl #1]'}`)
      return wide(0xe8d0 | rn, 0xf000 | (base === 'tbh' ? 0x10 : 0) | rm)
    }

    case 'svc': count(1); return narrow(0xdf00 | imm(0, 0, 255))
    case 'bkpt': return narrow(0xbe00 | (ops.length ? imm(0, 0, 255) : 0))
    case 'udf': {
      const v = ops.length ? imm(0, 0, 0xffff) : 0
      return canNarrow && v < 256 ? narrow(0xde00 | v) : wide(0xf7f0 | (v >>> 12), 0xa000 | (v & 0xfff))
    }
    case 'nop': case 'yield': case 'wfe': case 'wfi': case 'sev': {
      count(0)
      const n = ['nop', 'yield', 'wfe', 'wfi', 'sev'].indexOf(base)
      return canNarrow ? narrow(0xbf00 | (n << 4)) : wide(0xf3af, 0x8000 | n)
    }
    case 'dmb': case 'dsb': case 'isb': {
      return wide(0xf3bf, 0x8f00 | ({ dsb: 4, dmb: 5, isb: 6 }[base] << 4) | barrierOption(base, ops, env))
    }
    case 'mrs': count(2); return wide(0xf3ef, 0x8000 | (reg(0) << 8) | sysreg(ops[1]))
    case 'msr': count(2); return wide(0xf380 | reg(1), 0x8000 | (statusMask(ops[0], env) << 10) | sysreg(ops[0]))
    case 'cpsid': case 'cpsie': {
      count(1)
      if (!/^(i|f|if|fi)$/i.test(ops[0])) fail('Expected i, f or if')
      const f = ops[0].toLowerCase()
      return narrow(0xb660 | (base === 'cpsid' ? 0x10 : 0) | (f.includes('i') ? 2 : 0) | (f.includes('f') ? 1 : 0))
    }
    default: return fail(`"${base}" is only available in ARM state (after .arm)`)
  }

  function sysreg(t: string): number {
    const name = t.toLowerCase().replace(/_(nzcvq|g|nzcvqg)$/, '')
    if (env.profile === 'a') return /^(apsr|cpsr(_f|_s|_fs)?)$/.test(name) ? 0 : fail(`Only apsr is available here, not "${t}"`)
    const n = SYSREGS[name]
    return n === undefined ? fail(`Unknown special register "${t}"`) : n
  }

  function longBranch(d: number, op: number): number[] {
    if (d < -16777216 || d > 16777214) fail('Branch target is out of range (±16 MB)')
    const x = d >> 1
    const sBit = (x >> 23) & 1
    const j1 = 1 ^ ((x >> 22) & 1) ^ sBit
    const j2 = 1 ^ ((x >> 21) & 1) ^ sBit
    return wide(0xf000 | (sBit << 10) | ((x >> 11) & 0x3ff), op | (j1 << 13) | (j2 << 11) | (x & 0x7ff))
  }

  function multiple(load: boolean, db: boolean, wback: boolean, rn: number, list: number): number[] {
    if (canNarrow && !db && low(rn) && list < 256) {
      const inList = (list & (1 << rn)) !== 0
      if (load ? wback !== inList && (wback || popcount(list) > 1) : wback && (!inList || !(list & ((1 << rn) - 1)))) return narrow((load ? 0xc800 : 0xc000) | (rn << 8) | list)
    }
    if (canNarrow && rn === 13 && wback && db === !load && !(list & ~(0xff | (1 << (load ? 15 : 14))))) {
      return narrow((load ? 0xbc00 : 0xb400) | (list & 0xff) | (list >> 8 ? 0x100 : 0))
    }
    if (list & 0x2000) fail('sp cannot be in this register list')
    if (!load && list & 0x8000) fail('pc cannot be stored')
    if (load && (list & 0xc000) === 0xc000) fail('lr and pc cannot both be loaded')
    if (wback && list & (1 << rn)) fail('The base register cannot be in the list when it is written back')
    // The 32-bit forms need two registers, so GNU as uses a plain load or store for one.
    if (popcount(list) === 1) {
      const at = db ? [`[r${rn}, #-4]${wback ? '!' : ''}`] : wback ? [`[r${rn}]`, '#4'] : [`[r${rn}]`]
      return encode({ ...m, base: load ? 'ldr' : 'str' }, [`r${31 - Math.clz32(list)}`, ...at], env, forceWide)
    }
    return wide((db ? 0xe900 : 0xe880) | (wback ? 0x20 : 0) | (load ? 0x10 : 0) | rn, list)
  }

  function address(k: number) {
    const a = parseAddress(k)
    if (a.rm >= 0) {
      if (!a.index) fail('Thumb-2 has no register post-index; add the register separately')
      if (a.negative) fail('Thumb-2 cannot subtract an index register')
      if (a.shift.type !== 0 || a.shift.amount > 3) fail('An index register can only be shifted by lsl #0 to #3')
    }
    return a
  }

  function lsOpcode(name: string): number {
    return ({ strb: 0xf800, ldrb: 0xf810, strh: 0xf820, ldrh: 0xf830, str: 0xf840, ldr: 0xf850, ldrsb: 0xf910, ldrsh: 0xf930, pld: 0xf810, pldw: 0xf830, pli: 0xf910 } as Record<string, number>)[name]
  }

  function loadStore(): number[] {
    const hint = base === 'pld' || base === 'pldw' || base === 'pli'
    const k = hint ? 0 : 1
    const rt = hint ? 15 : reg(0)
    const load = base[0] === 'l' || hint
    const word = base === 'ldr' || base === 'str'
    if (!hint && (word ? !load && rt === 15 : rt === 15 || rt === 13)) fail(`"${base}" cannot use ${ops[0]} as the data register`)
    const op = lsOpcode(base)

    if (ops[k]?.[0] === '=') {
      if (base !== 'ldr') fail('Only ldr supports "=value"')
      count(2)
      const text = ops[1].slice(1).trim()
      let constant: number | null = null
      // A pure number may fit a mov, which avoids the literal pool.
      try { constant = evaluate(text, { here: 0, lookup: () => undefined }) } catch { /* symbolic: use the pool */ }
      if (constant !== null && !/(^|[^\w.])\.(?![\w.])/.test(text) && rt !== 15 && rt !== 13) {
        const v = constant >>> 0
        const [hi, lo] = immFields(encodeImm(v) ?? 0)
        if (encodeImm(v) !== null) return wide(0xf04f | hi, lo | (rt << 8))
        const inv = encodeImm(~v >>> 0)
        if (inv !== null) { const [h2, l2] = immFields(inv); return wide(0xf06f | h2, l2 | (rt << 8)) }
        if (v <= 0xffff) return plainImm(0xf240, v >>> 12, rt, v & 0xfff)
      }
      return literalLoad(op, rt, env.literal(text) - pcAligned)
    }

    const a = address(k)
    if (base === 'pldw' && (a.literal || a.rn === 15)) fail('pc cannot be used with "pldw"')
    if (a.literal) {
      if (!load) fail(`"${base}" cannot store to a label directly; load the address with ldr rX, =label first`)
      return literalLoad(op, rt, a.target - pcAligned)
    }
    const { rn, rm, offset } = a
    if (rm >= 0) {
      if (a.wback) fail('Thumb-2 has no writeback with a register offset')
      if (rn === 15) fail('pc cannot be the base with a register offset')
      noSPPC(rm)
      if (canNarrow && !hint && low(rt, rn, rm) && a.shift.amount === 0) {
        const n = ['str', 'strh', 'strb', 'ldrsb', 'ldr', 'ldrh', 'ldrb', 'ldrsh'].indexOf(base)
        return narrow(0x5000 | (n << 9) | (rm << 6) | (rn << 3) | rt)
      }
      return wide(op | rn, (rt << 12) | (a.shift.amount << 4) | rm)
    }
    if (rn === 15) {
      if (!load || a.wback) fail('pc-relative addressing only works for plain loads')
      return literalLoad(op, rt, offset, a.negative)
    }
    if (a.wback) {
      if (hint) fail(`"${base}" does not support writeback`)
      if (Math.abs(offset) > 255) fail(`Writeback offset ${offset} is out of range (-255 to 255)`)
      if (rn === rt) fail('The base and data registers must differ when the base is written back')
      return wide(op | rn, (rt << 12) | 0x900 | (a.index ? 0x400 : 0) | (a.negative ? 0 : 0x200) | Math.abs(offset))
    }
    if (canNarrow && !hint && offset >= 0 && !a.negative) {
      const size = word ? 4 : base.endsWith('h') ? 2 : 1
      if (low(rt, rn) && offset % size === 0 && offset / size <= 31 && base !== 'ldrsb' && base !== 'ldrsh') {
        const o = word ? 0x6000 : size === 2 ? 0x8000 : 0x7000
        return narrow(o | (load ? 0x800 : 0) | ((offset / size) << 6) | (rn << 3) | rt)
      }
      if (word && rn === 13 && low(rt) && offset % 4 === 0 && offset <= 1020) return narrow((load ? 0x9800 : 0x9000) | (rt << 8) | (offset / 4))
    }
    if (!a.negative && offset <= 4095) return wide(op | 0x80 | rn, (rt << 12) | offset)
    if (a.negative && offset >= -255) return wide(op | rn, (rt << 12) | 0xc00 | -offset)
    return fail(`Offset ${offset} is out of range (-255 to 4095)`)
  }

  function literalLoad(op: number, rt: number, d: number, negative = d < 0): number[] {
    if (base === 'ldr' && canNarrow && low(rt) && !negative && d <= 1020 && d % 4 === 0) return narrow(0x4800 | (rt << 8) | (d / 4))
    if (Math.abs(d) > 4095) fail('Label is too far away for a pc-relative load; load its address with ldr rX, =label first')
    return wide(op | (negative ? 0 : 0x80) | 15, (rt << 12) | Math.abs(d))
  }
}

/** Which parts MSR writes: 2 for the N, Z, C, V and Q flags, 1 for the GE flags. */
export function statusMask(name: string, env: EncodeEnv): number {
  const m = /^\w*?_(nzcvqg?|g|f|s|fs)$/i.exec(name)
  const mask = !m ? 2 : ({ g: 1, s: 1, nzcvqg: 3, fs: 3 } as Record<string, number>)[m[1].toLowerCase()] ?? 2
  if (mask & 1 && !env.dsp) throw new AsmError('The Cortex-M3 has no GE flags; use .cpu cortex-m4, or a Cortex-A')
  return mask
}

/** Operands of LDREXD and STREXD. The second data register may be left out. */
export function exclusivePair(base: string, ops: string[], env: EncodeEnv): { rt: number; rt2: number; rn: number; status: number } {
  const fail = (msg: string): never => { throw new AsmError(msg) }
  const { reg, isReg, address, count } = operandReader(base, ops, env)
  const k = base === 'strexd' ? 1 : 0
  count(k + 2, k + 3)
  const two = isReg(k + 1)
  const a = address(k + (two ? 2 : 1))
  if (a.literal || a.wback || a.rm >= 0 || a.offset || a.rn === 15) fail(`"${base}" takes [Rn] with no offset`)
  const rt = reg(k)
  const rt2 = two ? reg(k + 1) : rt + 1
  const status = k ? reg(0) : -1
  if (k && [rt, rt2, a.rn].includes(status)) fail('The status register must differ from the other registers')
  return { rt, rt2, rn: a.rn, status }
}

/** The operand of SETEND: 1 for big-endian. */
export function endianness(ops: string[]): number {
  if (ops.length !== 1 || !/^[bl]e$/i.test(ops[0])) throw new AsmError('Expected setend be or setend le')
  return /^be$/i.test(ops[0]) ? 1 : 0
}

export function barrierOption(base: string, ops: string[], env: EncodeEnv): number {
  if (!ops.length) return 15
  const named = BARRIERS[ops[0].toLowerCase()]
  if (named === undefined && ops[0][0] !== '#') throw new AsmError(`Unknown barrier option "${ops[0]}" (use ${base === 'isb' ? 'sy' : Object.keys(BARRIERS).join(', ')})`)
  if (base === 'isb' && named !== undefined && named !== 15) throw new AsmError('isb only takes the option sy')
  return named ?? operandReader(base, ops, env).imm(0, 0, 15)
}
