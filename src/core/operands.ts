import { SHIFT_NAMES } from './bits'
import { AsmError, evaluate, type ExprEnv } from './expr'
import type { FpuKind, Profile } from './machine'

const REGS: Record<string, number> = { sp: 13, lr: 14, pc: 15, ip: 12, fp: 11, sl: 10, sb: 9 }
for (let i = 0; i < 16; i++) REGS[`r${i}`] = i
export const regNumber = (t: string): number => REGS[t.trim().toLowerCase()] ?? -1

export interface EncodeEnv extends ExprEnv {
  inIT: boolean
  /** ARMv7-M or ARMv7-A. */
  profile: Profile
  fpu: FpuKind
  /** Whether the CPU has the DSP extension, and the FPv5 instructions of the Cortex-M7. */
  dsp: boolean
  fpv5: boolean
  /** Address of the literal-pool slot for `ldr rd, =expr`. */
  literal(expr: string): number
}

export type Shift = { type: number; amount: number; reg: number }

/** Parsers for the operands of one instruction, shared by the Thumb and ARM encoders. */
export function operandReader(base: string, ops: string[], env: ExprEnv) {
  const fail = (msg: string): never => { throw new AsmError(msg) }
  const count = (...n: number[]) => { if (!n.includes(ops.length)) fail(`"${base}" takes ${n.join(' or ')} operand${n.at(-1) === 1 ? '' : 's'}, got ${ops.length}`) }
  const reg = (k: number): number => {
    const t = ops[k]
    if (t === undefined) return fail(`"${base}" is missing operand ${k + 1}`)
    const n = regNumber(t)
    return n >= 0 ? n : fail(`Expected a register, got "${t}"`)
  }
  const isReg = (k: number) => ops[k] !== undefined && regNumber(ops[k]) >= 0
  const value = (t: string): number => evaluate(t.replace(/^\s*#/, ''), env)
  const isImm = (k: number) => ops[k] !== undefined && ops[k][0] === '#'
  const imm = (k: number, min: number, max: number, what = 'Immediate'): number => {
    if (ops[k] === undefined) fail(`"${base}" is missing operand ${k + 1}`)
    const v = value(ops[k])
    if (v < min || v > max) fail(`${what} ${v} is out of range (${min} to ${max})`)
    return v
  }
  const imm32 = (k: number): number => imm(k, -0x80000000, 0xffffffff)
  const shiftOf = (t: string | undefined): Shift => {
    if (t === undefined) return { type: 0, amount: 0, reg: -1 }
    const sm = /^(lsl|asl|lsr|asr|ror|rrx)\b\s*(.*)$/i.exec(t)
    if (!sm) return fail(`Expected a shift, got "${t}"`)
    const name = sm[1].toLowerCase()
    if (name === 'rrx') return { type: 3, amount: 0, reg: -1 }
    const type = name === 'asl' ? 0 : SHIFT_NAMES.indexOf(name as 'lsl')
    const r = regNumber(sm[2])
    if (r >= 0) return { type, amount: 0, reg: r }
    const amount = value(sm[2])
    const max = type === 1 || type === 2 ? 32 : 31
    if (amount < 0 || amount > max) fail(`Shift amount ${amount} is out of range (0 to ${max})`)
    return amount === 0 ? { type: 0, amount: 0, reg: -1 } : { type, amount: amount & 31, reg: -1 }
  }
  function regMask(t: string): number {
    const lm = /^\{(.*)\}$/.exec(t)
    if (!lm) return fail(`Expected a register list like {r4-r7, lr}, got "${t}"`)
    let mask = 0
    for (const part of lm[1].split(',')) {
      const [a, b] = part.split('-').map(regNumber)
      const end = part.includes('-') ? b : a
      if (a < 0 || end === undefined || end < a) fail(`Bad register list entry "${part.trim()}"`)
      for (let r = a; r <= end; r++) mask |= 1 << r
    }
    return mask
  }

  function address(k: number) {
    const t = ops[k]
    if (t === undefined) return fail(`"${base}" is missing its address`)
    const out = { rn: -1, rm: -1, shift: { type: 0, amount: 0, reg: -1 } as Shift, offset: 0, negative: false, index: true, wback: false, literal: false, target: 0 }
    const offset = (text: string, shift: string | undefined) => {
      const x = text.replace(/^#/, '').trim()
      const rm = regNumber(x.replace(/^[+-]\s*/, ''))
      if (rm >= 0) {
        out.rm = rm
        out.negative = x[0] === '-'
        out.shift = shiftOf(shift)
        if (out.shift.reg >= 0) fail('An index register can only be shifted by a constant')
        return
      }
      if (shift !== undefined) fail(`Unexpected "${shift}" after the offset`)
      out.offset = value(x)
      out.negative = out.offset < 0 || /^-\s*0+$/.test(x)
    }
    if (t[0] !== '[') { out.literal = true; out.target = value(t); return out }
    const am = /^\[([^\]]*)\]\s*(!?)$/.exec(t)
    if (!am) return fail(`Cannot parse address "${t}"`)
    const parts = am[1].split(',').map((x) => x.trim())
    out.rn = regNumber(parts[0])
    if (out.rn < 0) fail(`Expected a base register, got "${parts[0]}"`)
    out.wback = am[2] === '!'
    if (parts.length > 1) offset(parts[1], parts[2])
    if (ops[k + 1] !== undefined) {
      if (parts.length > 1 || out.wback) fail('Pre- and post-indexing cannot be combined')
      out.index = false
      out.wback = true
      offset(ops[k + 1], ops[k + 2])
    }
    return out
  }

  return { count, reg, isReg, value, isImm, imm, imm32, shiftOf, regMask, address }
}
