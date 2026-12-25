import { COND_NAMES, REG_NAMES, SHIFT_NAMES, hex } from './bits'
import type { Instr } from './decoder'
import { BARRIER_NAMES } from './coproc'
import { dspOperands } from './dsp'
import { SYSREG_NAMES } from './sysregs'
import { expandFpImm, formatFloat } from './vfp'
import { structureRegs } from './decoder-neon'

const R = (n: number) => REG_NAMES[n] ?? '?'
const num = (v: number) => (Math.abs(v) > 255 ? `#${v < 0 ? '-' : ''}0x${Math.abs(v).toString(16)}` : `#${v}`)

/** 32-bit encodings whose mnemonic also has a 16-bit form; shown with `.w`. */
const HAS_NARROW = new Set(('and eor lsl lsr asr adc sbc ror tst rsb cmp cmn orr mul bic mvn add sub mov ldr str ldrb strb ldrh strh ' +
  'ldrsb ldrsh ldm stm push pop b adr sxtb sxth uxtb uxth rev rev16 revsh nop yield wfe wfi sev udf').split(' '))

export function regList(mask: number): string {
  const parts: string[] = []
  for (let i = 0; i < 16; i++) {
    if (!(mask & (1 << i))) continue
    let j = i
    while (j < 12 && mask & (1 << (j + 1))) j++
    parts.push(j > i + 1 ? `${R(i)}-${R(j)}` : R(i))
    if (j > i + 1) i = j
  }
  return `{${parts.join(', ')}}`
}

export function itMnemonic(imm: number): { name: string; cond: string } {
  const mask = imm & 15
  const lsb = (imm >>> 4) & 1
  let name = 'it'
  for (let bit = 3; bit > 0 && mask & ((1 << bit) - 1); bit--) name += ((mask >>> bit) & 1) === lsb ? 't' : 'e'
  return { name, cond: COND_NAMES[imm >>> 4] ?? 'al' }
}

const FP = (n: number, wide: boolean) => `${wide ? 'd' : 's'}${n}`

export interface DisasmContext {
  address: number
  /** Condition imposed by an enclosing IT block, or 14 when there is none. */
  itCond?: number
  inIT?: boolean
  symbol?: (address: number) => string | undefined
}

export function disassemble(i: Instr, ctx: DisasmContext): { mnemonic: string; operands: string } {
  const inIT = ctx.inIT ?? false
  const s = i.sOutsideIT ? !inIT : i.s
  const cond = i.cond !== 14 ? i.cond : inIT ? (ctx.itCond ?? 14) : 14
  const cc = cond === 14 ? '' : COND_NAMES[cond]
  const wide = i.size === 4 && !i.arm
  const name = (base: string, flag = s) => base + (flag ? 's' : '') + cc + (wide && HAS_NARROW.has(base) ? '.w' : '')
  const out = (mnemonic: string, ...ops: string[]) => ({ mnemonic, operands: ops.join(', ') })
  const target = (addr: number) => {
    const a = addr >>> 0
    const sym = ctx.symbol?.(a)
    return `0x${hex(a, 1)}${sym ? ` <${sym}>` : ''}`
  }
  const ahead = ctx.address + (i.arm ? 8 : 4)
  const pcRel = ahead & ~3
  const shifted = () => (i.rs >= 0 ? [`${SHIFT_NAMES[i.shift]} ${R(i.rs)}`] : i.shift === 4 ? ['rrx'] : i.shiftAmount ? [`${SHIFT_NAMES[i.shift]} #${i.shiftAmount}`] : [])
  const op2 = () => (i.useImm ? [num(i.imm)] : [R(i.rm), ...shifted()])

  const mem = (): string => {
    if (!i.useImm && i.rm >= 0) {
      const index = [`${i.add ? '' : '-'}${R(i.rm)}`, ...shifted()].join(', ')
      return i.index ? `[${R(i.rn)}, ${index}]${i.wback ? '!' : ''}` : `[${R(i.rn)}], ${index}`
    }
    const off = `#${i.add ? '' : '-'}${i.imm}`
    if (!i.index) return `[${R(i.rn)}], ${off}`
    return (i.imm || !i.add || i.wback ? `[${R(i.rn)}, ${off}]` : `[${R(i.rn)}]`) + (i.wback ? '!' : '')
  }

  if (i.neon) return neon()
  if (i.op[0] === 'v' || /^f(ld|st)m/.test(i.op)) return vfp()
  if (i.coproc) return coprocessor()
  if (i.dsp) return out(name(i.op), ...dspOperands(i, R))

  switch (i.op) {
    case 'undefined': return out('<undefined>')
    case 'mov':
      if (i.rs >= 0) return out(name(SHIFT_NAMES[i.shift]), R(i.rd), R(i.rm), R(i.rs))
      if (!i.useImm && (i.shift || i.shiftAmount)) {
        return i.shift === 4 ? out(name('rrx'), R(i.rd), R(i.rm)) : out(name(SHIFT_NAMES[i.shift]), R(i.rd), R(i.rm), `#${i.shiftAmount}`)
      }
      return out(name('mov'), R(i.rd), ...op2())
    case 'mvn': return out(name('mvn'), R(i.rd), ...op2())
    case 'tst': case 'teq': case 'cmp': case 'cmn':
      return out(name(i.op, false), R(i.rn), ...op2())
    case 'and': case 'bic': case 'orr': case 'orn': case 'eor': case 'add': case 'adc': case 'sbc': case 'sub': case 'rsb': case 'rsc':
      return out(name(i.op), R(i.rd), R(i.rn), ...op2())
    case 'lsl': case 'lsr': case 'asr': case 'ror': case 'mul':
      return out(name(i.op), R(i.rd), R(i.rn), R(i.rm))
    case 'udiv': case 'sdiv':
      return out(name(i.op), R(i.rd), R(i.rn), R(i.rm))
    case 'addw': case 'subw': return out(name(i.op), R(i.rd), R(i.rn), num(i.imm))
    case 'movw': case 'movt': return out(name(i.op), R(i.rd), num(i.imm))
    case 'adr': return out(name('adr'), R(i.rd), target(pcRel + i.imm))
    case 'mla': case 'mls': return out(name(i.op), R(i.rd), R(i.rn), R(i.rm), R(i.ra))
    case 'umull': case 'smull': case 'umlal': case 'smlal': return out(name(i.op), R(i.rd), R(i.ra), R(i.rn), R(i.rm))
    case 'sbfx': case 'ubfx': case 'bfi': return out(name(i.op), R(i.rd), R(i.rn), `#${i.lsb}`, `#${i.width}`)
    case 'bfc': return out(name(i.op), R(i.rd), `#${i.lsb}`, `#${i.width}`)
    case 'ssat': case 'usat': return out(name(i.op), R(i.rd), `#${i.width}`, R(i.rn), ...shifted())
    case 'sxtb': case 'sxth': case 'uxtb': case 'uxth': return out(name(i.op), R(i.rd), R(i.rm), ...(i.shiftAmount ? [`ror #${i.shiftAmount}`] : []))
    case 'clz': case 'rbit': case 'rev': case 'rev16': case 'revsh': return out(name(i.op), R(i.rd), R(i.rm))
    case 'ldrd': case 'strd': return out(name(i.op), R(i.rd), R(i.ra), mem())
    case 'ldrexd': return out(name(i.op), R(i.rd), R(i.rm), `[${R(i.rn)}]`)
    case 'strexd': return out(name(i.op), R(i.ra), R(i.rd), R(i.rm), `[${R(i.rn)}]`)
    case 'swp': case 'swpb': return out(name(i.op), R(i.rd), R(i.rm), `[${R(i.rn)}]`)
    case 'strex': case 'strexb': case 'strexh': return out(name(i.op), R(i.ra), R(i.rd), mem())
    case 'pld': case 'pldw': case 'pli': return out(name(i.op), i.rn === 15 ? target(pcRel + (i.add ? i.imm : -i.imm)) : mem())
    case 'ldm': case 'stm': case 'ldmdb': case 'stmdb': case 'ldmib': case 'stmib': case 'ldmda': case 'stmda': return out(name(i.op), R(i.rn) + (i.wback ? '!' : ''), regList(i.list))
    case 'push': case 'pop': return out(name(i.op), regList(i.list))
    case 'b': case 'bl': return out(name(i.op), target(ahead + i.imm))
    case 'cbz': case 'cbnz': return out(i.op, R(i.rn), target(ctx.address + 4 + i.imm))
    case 'bxj': return out(name('bxj'), R(i.rm))
    case 'setend': return out('setend', i.imm ? 'be' : 'le')
    case 'dbg': return out(name('dbg'), `#${i.imm}`)
    case 'bx': case 'blx': if (i.useImm) return out('blx', target(pcRel + i.imm)); return out(name(i.op), R(i.rm))
    case 'tbb': return out(name('tbb'), `[${R(i.rn)}, ${R(i.rm)}]`)
    case 'tbh': return out(name('tbh'), `[${R(i.rn)}, ${R(i.rm)}, lsl #1]`)
    case 'it': { const it = itMnemonic(i.imm); return out(it.name, it.cond) }
    case 'svc': return out(name('svc'), num(i.imm))
    case 'udf': return out(name('udf'), `#${i.imm}`)
    case 'bkpt': return out('bkpt', `#0x${hex(i.imm, 2)}`)
    case 'cpsid': case 'cpsie': return out(i.op, (i.imm & 2 ? 'i' : '') + (i.imm & 1 ? 'f' : ''))
    case 'mrs': return out(name('mrs'), R(i.rd), SYSREG_NAMES[i.imm] ?? `#${i.imm}`)
    case 'msr': { const n = i.arm ? 'apsr' : SYSREG_NAMES[i.imm] ?? `#${i.imm}`; return out(name('msr'), i.arm || i.imm < 4 ? `${n}_${['', 'g', 'nzcvq', 'nzcvqg'][i.list]}` : n, i.useImm ? num(i.imm) : R(i.rn)) }
    case 'dmb': case 'dsb': case 'isb': return out(name(i.op), (i.op === 'isb' && i.imm !== 15 ? undefined : BARRIER_NAMES[i.imm]) ?? `#${i.imm}`)
    case 'nop': case 'yield': case 'wfe': case 'wfi': case 'sev': case 'clrex': return out(name(i.op))
    default:
      if (i.rn === 15) return out(name(i.op), R(i.rd), target(pcRel + (i.add ? i.imm : -i.imm)))
      return out(name(i.op), R(i.rd), mem())
  }

  function coprocessor(): { mnemonic: string; operands: string } {
    const o = i.coproc!
    const p = `p${o.cp}`
    const c = (n: number) => `c${n}`
    switch (o.kind) {
      case 'register': return out(name(i.op), p, `#${o.opc1}`, i.rd === 15 ? 'apsr_nzcv' : R(i.rd), c(o.crn), c(o.crm), `#${o.opc2}`)
      case 'operation': return out(name(i.op), p, `#${o.opc1}`, c(o.crd), c(o.crn), c(o.crm), `#${o.opc2}`)
      case 'pair': return out(name(i.op), p, `#${o.opc1}`, R(i.rd), R(i.ra), c(o.crm))
      case 'memory': return out(name(i.op), p, c(o.crd), o.option >= 0 ? `[${R(i.rn)}], {${o.option}}` : i.rn === 15 && i.index ? target(pcRel + (i.add ? i.imm : -i.imm)) : mem())
    }
  }

  function neon(): { mnemonic: string; operands: string } {
    const o = i.neon!
    const { d, n, m, q, imm } = o
    const Q = (x: number) => `q${x >> 1}`
    const D = (x: number) => `d${x}`
    const V = q ? Q : D
    if (o.structure) {
      const s = o.structure
      const suffix = s.kind === 'lane' ? `[${s.lane}]` : s.kind === 'all' ? '[]' : ''
      const regs = structureRegs(s).map((x) => D(x) + suffix)
      const address = `[${R(i.rn)}${s.align > 1 ? `:${s.align * 8}` : ''}]${i.rm === 13 ? '!' : ''}`
      return out(`${i.op}${cc}.${s.bits}`, `{${regs.join(', ')}}`, address, ...(i.rm < 13 || i.rm === 14 ? [R(i.rm)] : []))
    }
    if (o.modImm) {
      const { type, shown } = o.modImm
      const x = expandFpImm(o.modImm.imm8)
      return out(`${i.op}${cc}.${type}`, V(d), type === 'f32' ? `#${formatFloat(x, true)}${Number.isInteger(x) ? '.0' : ''}` : `#0x${shown.toString(16)}`)
    }
    const e = o.entry!
    if (e.name === 'vorr' && n === m && q) return out(`vmov${cc}`, V(d), V(m))
    const name = `${e.name}${cc}${e.type ? `.${e.type}` : ''}`
    switch (e.form) {
      case '3': return out(name, V(d), V(n), V(m))
      case '3r': return out(name, V(d), V(m), V(n))
      case 'L': return out(name, Q(d), D(n), D(m))
      case 'W': return out(name, Q(d), Q(n), D(m))
      case 'N': return out(name, D(d), Q(n), Q(m))
      case 'S': return out(name, V(d), V(n), `${D(m)}[${imm}]`)
      case 'LS': return out(name, Q(d), D(n), `${D(m)}[${imm}]`)
      case '2': return out(name, V(d), V(m))
      case '2z': return out(name, V(d), V(m), '#0')
      case '2n': return out(name, D(d), Q(m))
      case '2l': return out(name, Q(d), D(m))
      case 'srn': return out(name, D(d), Q(m), `#${imm}`)
      case '2li': case 'sll': return out(name, Q(d), D(m), `#${imm}`)
      case 'sr': case 'sl': case 'fx': return out(name, V(d), V(m), `#${imm}`)
      case 'ext': return out(name, V(d), V(n), V(m), `#${imm}`)
      case 'tbl': return out(name, D(d), `{${Array.from({ length: imm }, (_, k) => D(n + k)).join(', ')}}`, D(m))
      case 'dup': return out(name, V(d), `${D(m)}[${imm}]`)
    }
  }

  function vfp(): { mnemonic: string; operands: string } {
    const dbl = i.fp === 64
    const type = dbl ? '.f64' : '.f32'
    const f = (n: number) => FP(n, dbl)
    const v = (base: string, types = '') => base + cc + types
    const list = () => `{${f(i.rd)}${i.width > 1 ? `-${f(i.rd + i.width - 1)}` : ''}}`
    switch (i.op) {
      case 'vmovlane': {
        const lane = `${f(i.rd)}[${i.lsb}]`
        return i.index ? out(v('vmov', `.${i.s ? 's' : 'u'}${i.width}`), R(i.ra), lane) : out(v('vmov', `.${i.width}`), lane, R(i.ra))
      }
      case 'vdupcore': return out(v('vdup', `.${i.width}`), i.wback ? `q${i.rd / 2}` : f(i.rd), R(i.ra))
      case 'vmovcore': {
        const reg = dbl ? `${f(i.rd)}[${i.lsb}]` : f(i.rd)
        return i.index ? out(v('vmov', dbl ? '.32' : ''), R(i.ra), reg) : out(v('vmov', dbl ? '.32' : ''), reg, R(i.ra))
      }
      case 'vmovpair': {
        const regs = dbl ? [f(i.rm)] : [f(i.rm), f(i.rm + 1)]
        return i.index ? out(v('vmov'), R(i.rd), R(i.ra), ...regs) : out(v('vmov'), ...regs, R(i.rd), R(i.ra))
      }
      case 'vmrs': return out(v('vmrs'), i.rd === 15 ? 'apsr_nzcv' : R(i.rd), 'fpscr')
      case 'vmsr': return out(v('vmsr'), 'fpscr', R(i.rn))
      case 'vldr': case 'vstr': return out(v(i.op), f(i.rd), i.rn === 15 ? target(pcRel + (i.add ? i.imm : -i.imm)) : mem())
      case 'vpush': case 'vpop': return out(v(i.op), list())
      case 'fldmiax': case 'fldmdbx': case 'fstmiax': case 'fstmdbx':
      case 'vldmia': case 'vldmdb': case 'vstmia': case 'vstmdb': return out(v(i.op), R(i.rn) + (i.wback ? '!' : ''), list())
      case 'vcvt': case 'vcvtr': {
        const [to, from] = i.types.slice(1).split('.')
        return out(v(i.op, i.types), FP(i.rd, to === 'f64' || (i.fixed && dbl)), FP(i.rm, from === 'f64' || (i.fixed && dbl)), ...(i.fixed ? [`#${i.imm}`] : []))
      }
      case 'vcmp': case 'vcmpe': return out(v(i.op, type), f(i.rd), i.useImm ? '#0.0' : f(i.rm))
      case 'vmov':
        if (i.useImm) { const x = expandFpImm(i.imm); return out(v('vmov', type), f(i.rd), `#${x}${Number.isInteger(x) ? '.0' : ''}`) }
        return out(v('vmov', type), f(i.rd), f(i.rm))
      case 'vabs': case 'vneg': case 'vsqrt': return out(v(i.op, type), f(i.rd), f(i.rm))
      case 'vcvtb': case 'vcvtt': case 'vcvta': case 'vcvtn': case 'vcvtp': case 'vcvtm': {
        const [to, from] = i.types.slice(1).split('.')
        return out(v(i.op, i.types), FP(i.rd, to === 'f64'), FP(i.rm, from === 'f64'))
      }
      case 'vrinta': case 'vrintn': case 'vrintp': case 'vrintm': case 'vrintr': case 'vrintx': case 'vrintz': return out(v(i.op, type), f(i.rd), f(i.rm))
      default: return out(v(i.op, type), f(i.rd), f(i.rn), f(i.rm))
    }
  }
}
