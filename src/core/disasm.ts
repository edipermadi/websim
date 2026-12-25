import { COND_NAMES, REG_NAMES, SHIFT_NAMES, hex } from './bits'
import type { Instr } from './decoder'
import { SYSREG_NAMES } from './sysregs'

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
    case 'strex': case 'strexb': case 'strexh': return out(name(i.op), R(i.ra), R(i.rd), mem())
    case 'pld': case 'pli': return out(name(i.op), i.rn === 15 ? target(pcRel + (i.add ? i.imm : -i.imm)) : mem())
    case 'ldm': case 'stm': case 'ldmdb': case 'stmdb': case 'ldmib': case 'stmib': case 'ldmda': case 'stmda': return out(name(i.op), R(i.rn) + (i.wback ? '!' : ''), regList(i.list))
    case 'push': case 'pop': return out(name(i.op), regList(i.list))
    case 'b': case 'bl': return out(name(i.op), target(ahead + i.imm))
    case 'cbz': case 'cbnz': return out(i.op, R(i.rn), target(ctx.address + 4 + i.imm))
    case 'bx': case 'blx': if (i.useImm) return out('blx', target(pcRel + i.imm)); return out(name(i.op), R(i.rm))
    case 'tbb': return out(name('tbb'), `[${R(i.rn)}, ${R(i.rm)}]`)
    case 'tbh': return out(name('tbh'), `[${R(i.rn)}, ${R(i.rm)}, lsl #1]`)
    case 'it': { const it = itMnemonic(i.imm); return out(it.name, it.cond) }
    case 'svc': return out(name('svc'), num(i.imm))
    case 'udf': return out(name('udf'), `#${i.imm}`)
    case 'bkpt': return out('bkpt', `#0x${hex(i.imm, 2)}`)
    case 'cpsid': case 'cpsie': return out(i.op, (i.imm & 2 ? 'i' : '') + (i.imm & 1 ? 'f' : ''))
    case 'mrs': return out(name('mrs'), R(i.rd), SYSREG_NAMES[i.imm] ?? `#${i.imm}`)
    case 'msr': { const n = i.arm ? 'apsr' : SYSREG_NAMES[i.imm] ?? `#${i.imm}`; return out(name('msr'), i.arm || i.imm < 4 ? `${n}_nzcvq` : n, i.useImm ? num(i.imm) : R(i.rn)) }
    case 'dmb': case 'dsb': case 'isb': return out(name(i.op), i.imm === 15 ? 'sy' : `#${i.imm}`)
    case 'nop': case 'yield': case 'wfe': case 'wfi': case 'sev': case 'clrex': return out(name(i.op))
    default:
      if (i.rn === 15) return out(name(i.op), R(i.rd), target(pcRel + (i.add ? i.imm : -i.imm)))
      return out(name(i.op), R(i.rd), mem())
  }
}
