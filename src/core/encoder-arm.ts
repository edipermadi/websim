import { SHIFT_NAMES, encodeArmImm, hex } from './bits'
import { encodeNeon, isNeon } from './encoder-neon'
import { encodeVfp, isVfp } from './encoder-vfp'
import { dspByName, encodeDsp } from './dsp'
import { COPROC_BASES, encodeCoproc } from './coproc'
import { barrierOption, endianness, exclusivePair, statusMask, type Mnemonic } from './encoder'
import { AsmError, evaluate } from './expr'
import { popcount } from './machine'
import { operandReader, regNumber, type EncodeEnv, type Shift } from './operands'

const DP: Record<string, number> = { and: 0, eor: 1, sub: 2, rsb: 3, add: 4, adc: 5, sbc: 6, rsc: 7, tst: 8, teq: 9, cmp: 10, cmn: 11, orr: 12, mov: 13, bic: 14, mvn: 15 }
/** The instruction that does the same job with a negated or inverted constant. */
const OPPOSITE: Record<string, [string, 'neg' | 'not']> = {
  add: ['sub', 'neg'], sub: ['add', 'neg'], cmp: ['cmn', 'neg'], cmn: ['cmp', 'neg'],
  and: ['bic', 'not'], bic: ['and', 'not'], mov: ['mvn', 'not'], mvn: ['mov', 'not'], adc: ['sbc', 'not'], sbc: ['adc', 'not'],
}

/** Encodes one ARM-state instruction as two halfwords, low half first, which is its memory order. */
export function encodeArm(m: Mnemonic, ops: string[], env: EncodeEnv): number[] {
  const { base, s } = m
  const fail = (msg: string): never => { throw new AsmError(msg) }
  if (m.width === 'n') fail('ARM state has no 16-bit instructions (remove .n)')
  const { count, reg, isReg, value, imm, imm32, shiftOf, regMask, address } = operandReader(base, ops, env)
  const pc = env.here + 8
  const S = s ? 1 << 20 : 0
  const always = (w: number): number[] => [w & 0xffff, w >>> 16]
  const out = (w: number): number[] => always(w | (m.cond << 28))
  const uncond = (w: number): number[] => (m.cond === 14 ? always(w) : fail(`"${base}" cannot be conditional`))
  const noPC = (...rs: number[]) => { if (rs.includes(15)) fail(`pc cannot be used with "${base}"`) }
  const noImm = (v: number): never => fail(`Constant ${v} (0x${hex(v)}) cannot be encoded in "${base}"; load it with ldr rX, =${v} or movw/movt first`)
  const shiftBits = (sh: Shift) => (sh.reg >= 0 ? (sh.reg << 8) | 0x10 : sh.amount << 7) | (sh.type << 5)
  const isShift = (k: number) => ops[k] !== undefined && /^(lsl|asl|lsr|asr|ror|rrx)\b/i.test(ops[k])

  const three = (): { rd: number; rn: number; k: number } => {
    if (ops.length === 2 || (ops.length === 3 && isShift(2))) return { rd: reg(0), rn: reg(0), k: 1 }
    count(2, 3, 4)
    return { rd: reg(0), rn: reg(1), k: 2 }
  }
  const constant = (op: string, rn: number, rd: number, v: number): number[] | null => {
    const e = encodeArmImm(v)
    const flags = op === 'cmp' || op === 'cmn' || op === 'tst' || op === 'teq' ? 1 << 20 : S
    return e === null ? null : out(0x02000000 | (DP[op] << 21) | flags | (rn << 16) | (rd << 12) | e)
  }
  const wide16 = (op: number, rd: number, v: number) => out(op | ((v & 0xf000) << 4) | (rd << 12) | (v & 0xfff))

  const operand2 = (rn: number, rd: number, k: number): number[] => {
    if (ops.length > k + 2) count(k + 1, k + 2)
    if (!isReg(k)) {
      const v = imm32(k)
      const direct = constant(base, rn, rd, v)
      if (direct) return direct
      const alt = OPPOSITE[base]
      const other = alt && constant(alt[0], rn, rd, alt[1] === 'neg' ? -v >>> 0 : ~v >>> 0)
      if (other) return other
      if (base === 'mov' && !s && v >>> 0 <= 0xffff && rd !== 15) return wide16(0x03000000, rd, v)
      return noImm(v)
    }
    const rm = reg(k)
    const sh = shiftOf(ops[k + 1])
    if (sh.reg >= 0) noPC(rn, rd, rm, sh.reg)
    const flags = DP[base] >= 8 && DP[base] < 12 ? 1 << 20 : S
    return out((DP[base] << 21) | flags | (rn << 16) | (rd << 12) | shiftBits(sh) | rm)
  }

  const branch = (k: number): number => {
    if (ops[k] === undefined) fail(`"${base}" is missing its target`)
    const d = value(ops[k]) - pc
    if (d < -33554432 || d > 33554430) fail('Branch target is out of range (±32 MB)')
    return d
  }
  const wordBranch = (op: number): number[] => {
    count(1)
    const d = branch(0)
    if (d & 3) fail('Branch target is not word aligned')
    return out(op | ((d >> 2) & 0xffffff))
  }

  if (base[0] === 'v' && isNeon(m, ops, env.profile)) {
    const { word, conditional } = encodeNeon(m, ops, env, true)
    return conditional ? out(word) : uncond(word)
  }
  if (isVfp(base)) return out(encodeVfp(m, ops, env, true))
  if (COPROC_BASES.includes(base)) { const word = encodeCoproc(base, ops, env, true); return base.includes('2') ? uncond(word) : out(word) }
  const dsp = dspByName.get(base)
  if (dsp) return out(encodeDsp(dsp, ops, env, true))

  switch (base) {
    case 'and': case 'eor': case 'sub': case 'rsb': case 'add': case 'adc': case 'sbc': case 'rsc': case 'orr': case 'bic': {
      const { rd, rn, k } = three()
      if (rd === 15 && s) fail('Setting flags while writing pc is an exception return, which is not supported')
      return operand2(rn, rd, k)
    }
    case 'neg':
      count(2)
      return encodeArm({ ...m, base: 'rsb' }, [ops[0], ops[1], '#0'], env)
    case 'tst': case 'teq': case 'cmp': case 'cmn':
      count(2, 3)
      return operand2(reg(0), 0, 1)
    case 'mov': case 'mvn':
      count(2, 3)
      if (reg(0) === 15 && s) fail('Setting flags while writing pc is an exception return, which is not supported')
      return operand2(0, reg(0), 1)
    case 'movw': case 'movt': {
      count(2)
      noPC(reg(0))
      const rel = /^#?\s*:(lower16|upper16):(.*)$/i.exec(ops[1])
      const v = !rel ? imm(1, 0, 0xffff) : rel[1].toLowerCase() === 'lower16' ? value(rel[2]) & 0xffff : (value(rel[2]) >>> 16) & 0xffff
      return wide16(base === 'movw' ? 0x03000000 : 0x03400000, reg(0), v)
    }
    case 'lsl': case 'lsr': case 'asr': case 'ror': {
      const { rd, rn, k } = three()
      const type = SHIFT_NAMES.indexOf(base)
      const word = 0x01a00000 | S | (rd << 12) | rn
      if (isReg(k)) { noPC(rd, rn, reg(k)); return out(word | shiftBits({ type, amount: 0, reg: reg(k) })) }
      const n = imm(k, 0, type === 1 || type === 2 ? 32 : 31, 'Shift amount')
      return out(word | shiftBits({ type: n ? type : 0, amount: n & 31, reg: -1 }))
    }
    case 'rrx':
      count(2)
      return out(0x01a00060 | S | (reg(0) << 12) | reg(1))

    case 'adr': {
      count(2)
      const d = value(ops[1]) - pc
      const e = encodeArmImm(Math.abs(d))
      if (e === null) return fail(`The distance to "${ops[1]}" cannot be encoded in adr; use ldr ${ops[0]}, =${ops[1]}`)
      return out((d < 0 ? 0x024f0000 : 0x028f0000) | (reg(0) << 12) | e)
    }

    case 'mul': {
      const { rd, rn, k } = three()
      noPC(rd, rn, reg(k))
      return ops.length === 2 ? out(0x00000090 | S | (rd << 16) | (rd << 8) | reg(k)) : out(0x00000090 | S | (rd << 16) | (reg(k) << 8) | rn)
    }
    case 'mla': case 'mls':
      count(4)
      noPC(reg(0), reg(1), reg(2), reg(3))
      return out((base === 'mla' ? 0x00200090 | S : 0x00600090) | (reg(0) << 16) | (reg(3) << 12) | (reg(2) << 8) | reg(1))
    case 'umull': case 'umlal': case 'smull': case 'smlal':
      count(4)
      noPC(reg(0), reg(1), reg(2), reg(3))
      if (reg(0) === reg(1)) fail('RdLo and RdHi must be different registers')
      return out({ umull: 0x00800090, umlal: 0x00a00090, smull: 0x00c00090, smlal: 0x00e00090 }[base] | S | (reg(1) << 16) | (reg(0) << 12) | (reg(3) << 8) | reg(2))
    case 'sdiv': case 'udiv': {
      const { rd, rn, k } = three()
      noPC(rd, rn, reg(k))
      return out((base === 'sdiv' ? 0x0710f010 : 0x0730f010) | (rd << 16) | (reg(k) << 8) | rn)
    }

    case 'sbfx': case 'ubfx': case 'bfi': case 'bfc': {
      count(base === 'bfc' ? 3 : 4)
      const k = base === 'bfc' ? 1 : 2
      const rn = base === 'bfc' ? 15 : reg(1)
      noPC(reg(0))
      if (base !== 'bfc') noPC(rn)
      const lsb = imm(k, 0, 31, 'Bit position')
      const w = imm(k + 1, 1, 32 - lsb, 'Field width')
      const op = base === 'sbfx' ? 0x07a00050 : base === 'ubfx' ? 0x07e00050 : 0x07c00010
      return out(op | ((base[0] === 'b' ? lsb + w - 1 : w - 1) << 16) | (reg(0) << 12) | (lsb << 7) | rn)
    }
    case 'ssat': case 'usat': {
      count(3, 4)
      noPC(reg(0), reg(2))
      const sat = base === 'ssat' ? imm(1, 1, 32) - 1 : imm(1, 0, 31)
      const sh = shiftOf(ops[3])
      if (sh.reg >= 0 || (sh.type !== 0 && sh.type !== 2)) fail('Only lsl and asr by a constant are allowed here')
      return out((base === 'ssat' ? 0x06a00010 : 0x06e00010) | (sat << 16) | (reg(0) << 12) | shiftBits(sh) | reg(2))
    }
    case 'sxtb': case 'sxth': case 'uxtb': case 'uxth': {
      count(1, 2, 3)
      const rm = ops.length === 1 ? reg(0) : reg(1)
      noPC(reg(0), rm)
      const sh = shiftOf(ops[2])
      if (sh.reg >= 0 || sh.amount % 8 || (sh.amount && sh.type !== 3)) fail('Rotation must be ror #8, #16 or #24')
      return out({ sxtb: 0x06af0070, sxth: 0x06bf0070, uxtb: 0x06ef0070, uxth: 0x06ff0070 }[base] | (reg(0) << 12) | (sh.amount << 7) | rm)
    }
    case 'clz': case 'rbit': case 'rev': case 'rev16': case 'revsh':
      count(2)
      noPC(reg(0), reg(1))
      return out({ clz: 0x016f0f10, rbit: 0x06ff0f30, rev: 0x06bf0f30, rev16: 0x06bf0fb0, revsh: 0x06ff0fb0 }[base] | (reg(0) << 12) | reg(1))

    case 'ldr': case 'str': case 'ldrb': case 'strb': case 'ldrt': case 'strt': case 'ldrbt': case 'strbt':
      return wordOrByte()
    case 'ldrh': case 'strh': case 'ldrsb': case 'ldrsh': case 'ldrd': case 'strd': return halfOrDouble()
    case 'ldrht': case 'ldrsbt': case 'ldrsht': case 'strht': return halfUser()
    case 'pld': case 'pldw': case 'pli': {
      const a = address(0)
      if (a.wback) fail(`"${base}" does not support writeback`)
      if (a.literal) { a.rn = 15; a.offset = a.target - pc; a.negative = a.offset < 0 }
      const up = a.negative ? 0 : 1 << 23
      if (base === 'pldw' && a.rn === 15) fail('pc cannot be used with "pldw"')
      const op = { pld: 0xf550f000, pldw: 0xf510f000, pli: 0xf450f000 }[base]
      if (a.rm >= 0) return uncond(op | 0x02000000 | up | (a.rn << 16) | shiftBits(a.shift) | a.rm)
      return uncond(op | up | (a.rn << 16) | offset12(a.offset))
    }
    case 'ldrex': case 'ldrexb': case 'ldrexh': case 'strex': case 'strexb': case 'strexh': {
      const store = base[0] === 's'
      count(store ? 3 : 2)
      const a = address(store ? 2 : 1)
      if (a.literal || a.wback || a.rm >= 0 || a.offset) fail(`"${base}" takes [Rn] with no offset in ARM state`)
      noPC(reg(0), a.rn)
      if (store) noPC(reg(1))
      const size = base.endsWith('b') ? 0x00400000 : base.endsWith('h') ? 0x00600000 : 0
      if (!store) return out(0x01900f9f | size | (a.rn << 16) | (reg(0) << 12))
      if (reg(0) === reg(1) || reg(0) === a.rn) fail('The status register must differ from the other registers')
      return out(0x01800f90 | size | (a.rn << 16) | (reg(0) << 12) | reg(1))
    }
    case 'ldrexd': case 'strexd': {
      const { rt, rt2, rn, status } = exclusivePair(base, ops, env)
      if (rt % 2 || rt >= 14 || rt2 !== rt + 1) fail(`"${base}" needs an even register and the one after it in ARM state`)
      noPC(rn, status)
      return out(base === 'ldrexd' ? 0x01b00f9f | (rn << 16) | (rt << 12) : 0x01a00f90 | (rn << 16) | (status << 12) | rt)
    }
    case 'swp': case 'swpb': {
      count(3)
      const a = address(2)
      if (a.literal || a.wback || a.rm >= 0 || a.offset) fail(`"${base}" takes [Rn] with no offset`)
      noPC(reg(0), reg(1), a.rn)
      if (a.rn === reg(0) || a.rn === reg(1)) fail('The address register must differ from the data registers')
      return out((base === 'swp' ? 0x01000090 : 0x01400090) | (a.rn << 16) | (reg(0) << 12) | reg(1))
    }
    case 'clrex': return uncond(0xf57ff01f)

    case 'ldm': case 'ldmia': case 'ldmfd': case 'ldmdb': case 'ldmea': case 'ldmib': case 'ldmed': case 'ldmda': case 'ldmfa':
    case 'stm': case 'stmia': case 'stmea': case 'stmdb': case 'stmfd': case 'stmib': case 'stmfa': case 'stmda': case 'stmed': {
      count(2)
      const load = base[0] === 'l'
      const suffix = base.slice(3)
      const stackNames: Record<string, string> = load ? { fd: 'ia', ea: 'db', ed: 'ib', fa: 'da' } : { fd: 'db', ea: 'ia', ed: 'da', fa: 'ib' }
      const mode = stackNames[suffix] ?? (suffix || 'ia')
      const wback = ops[0].endsWith('!')
      const rn = regNumber(ops[0].replace(/!$/, ''))
      if (rn < 0) fail(`Expected a register, got "${ops[0]}"`)
      noPC(rn)
      const list = regMask(ops[1])
      if (load && wback && list & (1 << rn)) fail('The base register cannot be in the list when it is written back')
      return out(0x08000000 | { da: 0, ia: 0x00800000, db: 0x01000000, ib: 0x01800000 }[mode]! | (wback ? 0x00200000 : 0) | (load ? 0x00100000 : 0) | (rn << 16) | list)
    }
    case 'push': case 'pop': {
      count(1)
      const list = regMask(ops[0])
      if (popcount(list) === 1) return out((base === 'push' ? 0x052d0004 : 0x049d0004) | ((31 - Math.clz32(list)) << 12))
      return out((base === 'push' ? 0x092d0000 : 0x08bd0000) | list)
    }

    case 'b': return wordBranch(0x0a000000)
    case 'bl': return wordBranch(0x0b000000)
    case 'bx': count(1); return out(0x012fff10 | reg(0))
    case 'bxj': count(1); noPC(reg(0)); return out(0x012fff20 | reg(0))
    case 'setend': return uncond(0xf1010000 | (endianness(ops) << 9))
    case 'dbg': count(1); return out(0x0320f0f0 | imm(0, 0, 15))
    case 'blx': {
      count(1)
      if (isReg(0)) { noPC(reg(0)); return out(0x012fff30 | reg(0)) }
      const d = branch(0)
      if (d & 1) fail('Branch target is not halfword aligned')
      return uncond(0xfa000000 | ((d & 2) << 23) | ((d >> 2) & 0xffffff))
    }

    case 'svc': count(1); return out(0x0f000000 | imm(0, 0, 0xffffff))
    case 'bkpt': { const v = ops.length ? imm(0, 0, 0xffff) : 0; return uncond(0xe1200070 | ((v >>> 4) << 8) | (v & 15)) }
    case 'udf': { const v = ops.length ? imm(0, 0, 0xffff) : 0; return uncond(0xe7f000f0 | ((v >>> 4) << 8) | (v & 15)) }
    case 'nop': case 'yield': case 'wfe': case 'wfi': case 'sev': count(0); return out(0x0320f000 | ['nop', 'yield', 'wfe', 'wfi', 'sev'].indexOf(base))
    case 'dmb': case 'dsb': case 'isb':
      return uncond(0xf57ff000 | ({ dsb: 4, dmb: 5, isb: 6 }[base] << 4) | barrierOption(base, ops, env))
    case 'mrs':
      count(2)
      noPC(reg(0))
      if (!/^(apsr|cpsr)$/i.test(ops[1])) fail(`Only apsr can be read here, not "${ops[1]}"`)
      return out(0x010f0000 | (reg(0) << 12))
    case 'msr': {
      count(2)
      if (!/^(apsr_(nzcvqg?|g)|cpsr_(f|s|fs))$/i.test(ops[0])) fail(`Only apsr_nzcvq, apsr_g and apsr_nzcvqg can be written here, not "${ops[0]}"`)
      const mask = statusMask(ops[0], env) << 18
      if (isReg(1)) return out(0x0120f000 | mask | reg(1))
      const v = imm32(1)
      return out(0x0320f000 | mask | (encodeArmImm(v) ?? noImm(v)))
    }
    default:
      return fail(`"${base}" is not available in ARM state`)
  }

  function offset12(v: number): number {
    if (Math.abs(v) > 4095) fail(`Offset ${v} is out of range (-4095 to 4095)`)
    return Math.abs(v)
  }

  /** P, U and W bits for the addressing mode. */
  function modeBits(a: ReturnType<typeof address>): number {
    return (a.index ? 1 << 24 : 0) | (a.negative ? 0 : 1 << 23) | (a.index && a.wback ? 1 << 21 : 0)
  }

  function wordOrByte(): number[] {
    const user = base.length > 3 && base.endsWith('t')
    const name = user ? base.slice(0, -1) : base
    const load = name[0] === 'l'
    const rt = reg(0)
    if (name.endsWith('b') || base === 'ldrt') noPC(rt)
    const op = 0x04000000 | (name.endsWith('b') ? 1 << 22 : 0) | (load ? 1 << 20 : 0) | (rt << 12)
    if (ops[1]?.[0] === '=') {
      if (base !== 'ldr') fail('Only ldr supports "=value"')
      count(2)
      const text = ops[1].slice(1).trim()
      let v: number | null = null
      try { v = evaluate(text, { here: 0, lookup: () => undefined }) } catch { /* symbolic: use the pool */ }
      if (v !== null && !/(^|[^\w.])\.(?![\w.])/.test(text) && rt !== 15) {
        const e = encodeArmImm(v)
        if (e !== null) return out(0x03a00000 | (rt << 12) | e)
        const inv = encodeArmImm(~v >>> 0)
        if (inv !== null) return out(0x03e00000 | (rt << 12) | inv)
      }
      const d = env.literal(text) - pc
      // GNU as writes a zero distance to the pool as -0.
      return literal(op, d, d <= 0)
    }
    const a = address(1)
    if (a.literal) {
      if (!load) fail(`"${base}" cannot store to a label directly; load the address with ldr rX, =label first`)
      return literal(op, a.target - pc)
    }
    check(a, [rt])
    let mode = modeBits(a)
    if (user) {
      if (a.index && (a.offset || a.rm >= 0)) fail(`"${base}" only takes [Rn] or a post-index`)
      mode = (a.negative ? 0 : 1 << 23) | (1 << 21)
    }
    if (a.rm >= 0) return out(op | mode | 0x02000000 | (a.rn << 16) | shiftBits(a.shift) | a.rm)
    return out(op | mode | (a.rn << 16) | offset12(a.offset))
  }

  function literal(op: number, d: number, down = d < 0): number[] {
    if (Math.abs(d) > 4095) fail('Label is too far away for a pc-relative load; load its address with ldr rX, =label first')
    return out(op | 0x010f0000 | (down ? 0 : 1 << 23) | Math.abs(d))
  }

  function halfOrDouble(): number[] {
    const double = base.endsWith('d')
    const rt = reg(0)
    let k = 1
    if (double) {
      if (rt % 2 || rt === 14) fail(`"${base}" needs an even first register in ARM state`)
      if (isReg(1)) {
        if (reg(1) !== rt + 1) fail(`"${base}" needs consecutive registers in ARM state (${ops[0]}, then r${rt + 1})`)
        k = 2
      }
    } else noPC(rt)
    const a = address(k)
    if (a.literal) {
      if (base[0] === 's') fail(`"${base}" cannot store to a label directly; load the address with ldr rX, =label first`)
      a.rn = 15
      a.offset = a.target - pc
      a.negative = a.offset < 0
    }
    check(a, double ? [rt, rt + 1] : [rt])
    const op = { strh: 0xb0, ldrh: 0x1000b0, ldrsb: 0x1000d0, ldrsh: 0x1000f0, ldrd: 0xd0, strd: 0xf0 }[base]! | modeBits(a) | (a.rn << 16) | (rt << 12)
    if (a.rm >= 0) {
      if (a.shift.type || a.shift.amount) fail(`"${base}" cannot shift its index register`)
      return out(op | a.rm)
    }
    const n = Math.abs(a.offset)
    if (n > 255) fail(`Offset ${a.offset} is out of range (-255 to 255) for "${base}" in ARM state`)
    return out(op | 0x400000 | ((n & 0xf0) << 4) | (n & 15))
  }

  /** LDRHT and friends: like a post-indexed access, with W set. */
  function halfUser(): number[] {
    const rt = reg(0)
    noPC(rt)
    const a = address(1)
    if (a.literal || (a.index && (a.offset || a.rm >= 0 || a.wback))) fail(`"${base}" only takes [Rn] or a post-index`)
    if (a.rn === 15 || a.rm === 15) fail('pc cannot be used here')
    if (a.rn === rt) fail('The base and data registers must differ when the base is written back')
    const op = { strht: 0x2000b0, ldrht: 0x3000b0, ldrsbt: 0x3000d0, ldrsht: 0x3000f0 }[base]! | (a.negative ? 0 : 1 << 23) | (a.rn << 16) | (rt << 12)
    if (a.rm >= 0) return a.shift.type || a.shift.amount ? fail(`"${base}" cannot shift its index register`) : out(op | a.rm)
    const n = Math.abs(a.offset)
    if (n > 255) fail(`Offset ${a.offset} is out of range (-255 to 255) for "${base}" in ARM state`)
    return out(op | 0x400000 | ((n & 0xf0) << 4) | (n & 15))
  }

  function check(a: ReturnType<typeof address>, data: number[]): void {
    if (a.rm === 15) fail('pc cannot be the index register')
    if (a.wback && a.rn === 15) fail('pc cannot be written back')
    if (a.wback && data.includes(a.rn)) fail('The base and data registers must differ when the base is written back')
  }
}
