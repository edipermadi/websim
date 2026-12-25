/**
 * The generic coprocessor instructions. ARM and Thumb state share the layout; bits 31:28 are the
 * condition (1110 in Thumb state), or 1111 for the forms whose name contains a 2.
 * Coprocessors 10 and 11 are the FPU and NEON, which have their own encoder and decoder.
 */
import type { Instr } from './decoder'
import { AsmError } from './expr'
import { operandReader, regNumber, type EncodeEnv } from './operands'

export const COPROC_BASES = 'mcr mrc mcr2 mrc2 mcrr mrrc mcrr2 mrrc2 cdp cdp2 ldc ldcl ldc2 ldc2l stc stcl stc2 stc2l'.split(' ')

/** Fields of a decoded coprocessor instruction. Core registers and the address are in the Instr itself. */
export interface CoprocOp { kind: 'register' | 'pair' | 'operation' | 'memory'; cp: number; opc1: number; opc2: number; crn: number; crm: number; crd: number; /** Unindexed addressing passes this value to the coprocessor. */ option: number }

/** Returns the word with bits 31:28 clear, or set to 1111 for the unconditional forms. */
export function encodeCoproc(base: string, ops: string[], env: EncodeEnv, arm: boolean): number {
  const fail = (msg: string): never => { throw new AsmError(msg) }
  const { reg, count, value, address } = operandReader(base, ops, env)
  const top = base.includes('2') ? 0xf0000000 : 0
  const name = base.replace('2', '')
  const numbered = (k: number, pattern: RegExp, what: string): number => {
    const m = pattern.exec(ops[k] ?? '')
    return m && Number(m[1]) < 16 ? Number(m[1]) : fail(`Expected ${what}, got "${ops[k] ?? ''}"`)
  }
  const cr = (k: number) => numbered(k, /^cr?(\d{1,2})$/i, 'a coprocessor register such as c7')
  const opcode = (k: number, max: number): number => {
    if (ops[k] === undefined) return 0
    const v = value(ops[k])
    return v >= 0 && v <= max ? v : fail(`Coprocessor opcode ${v} is out of range (0 to ${max})`)
  }
  const core = (k: number): number => {
    const r = reg(k)
    return r === 15 || (!arm && r === 13) ? fail(`${arm ? 'pc' : 'sp and pc'} cannot be used with "${base}"`) : r
  }
  const cp = numbered(0, /^p(?:c)?(\d{1,2})$/i, 'a coprocessor such as p15')
  if (cp === 10 || cp === 11) fail(`p${cp} is the floating-point unit; use the VFP instructions, such as vmov or vmrs`)
  const common = top | (cp << 8)

  if (name === 'mcr' || name === 'mrc') {
    count(5, 6)
    const flags = name === 'mrc' && /^apsr_nzcv$/i.test(ops[2])
    return (common | 0x0e000010 | (name === 'mrc' ? 0x100000 : 0) | (opcode(1, 7) << 21) | (cr(3) << 16) | ((flags ? 15 : core(2)) << 12) | (opcode(5, 7) << 5) | cr(4)) >>> 0
  }
  if (name === 'cdp') {
    count(5, 6)
    return (common | 0x0e000000 | (opcode(1, 15) << 20) | (cr(3) << 16) | (cr(2) << 12) | (opcode(5, 7) << 5) | cr(4)) >>> 0
  }
  if (name === 'mcrr' || name === 'mrrc') {
    count(5)
    if (name === 'mrrc' && core(2) === core(3)) fail('The two destination registers must be different')
    return (common | (name === 'mrrc' ? 0x0c500000 : 0x0c400000) | (core(3) << 16) | (core(2) << 12) | (opcode(1, 15) << 4) | cr(4)) >>> 0
  }
  const load = name[0] === 'l'
  const op = common | 0x0c000000 | (load ? 0x100000 : 0) | (name.endsWith('l') ? 0x400000 : 0) | (cr(1) << 12)
  const option = /^\{\s*(\w+)\s*\}$/.exec(ops[3] ?? '')
  if (option) {
    const bm = /^\[\s*(\w+)\s*\]$/.exec(ops[2])
    const rn = bm ? regNumber(bm[1]) : -1
    const v = value(option[1])
    if (rn < 0 || v < 0 || v > 255) fail('Expected [Rn], {0-255}')
    return (op | 0x800000 | (rn << 16) | v) >>> 0
  }
  const a = address(2)
  if (a.literal) { a.rn = 15; a.offset = a.target - ((env.here + (arm ? 8 : 4)) & ~3); a.negative = a.offset < 0 }
  if (a.rm >= 0) fail(`"${base}" does not take a register offset`)
  if (a.rn === 15 && (a.wback || (!load && !arm))) fail('pc cannot be used here')
  if (a.offset % 4 || Math.abs(a.offset) > 1020) fail(`Offset ${a.offset} must be a multiple of 4 between -1020 and 1020`)
  return (op | (a.index ? 0x1000000 : 0) | (a.negative ? 0 : 0x800000) | (a.wback ? 0x200000 : 0) | (a.rn << 16) | (Math.abs(a.offset) / 4)) >>> 0
}

export function decodeCoproc(w: number, arm: boolean, make: (op: string, f: Partial<Instr>) => Instr): Instr | null {
  const cp = (w >>> 8) & 15
  const area = (w >>> 24) & 15
  if (cp === 10 || cp === 11 || area < 12 || area > 14) return null
  const two = w >>> 28 === 15 ? '2' : ''
  const rn = (w >>> 16) & 15
  const rt = (w >>> 12) & 15
  const crm = w & 15
  const load = (w & 0x100000) !== 0
  const bad = (r: number) => r === 15 || (!arm && r === 13)
  const op: CoprocOp = { kind: 'register', cp, opc1: (w >>> 21) & 7, opc2: (w >>> 5) & 7, crn: rn, crm, crd: rt, option: -1 }
  if (area === 14) {
    if (!(w & 0x10)) return make(`cdp${two}`, { coproc: { ...op, kind: 'operation', opc1: (w >>> 20) & 15 } })
    if (rt === 15 ? !load : bad(rt)) return null
    return make((load ? 'mrc' : 'mcr') + two, { rd: rt, coproc: op })
  }
  if ((w & 0x0fe00000) === 0x0c400000) {
    if (bad(rn) || bad(rt) || (load && rn === rt)) return null
    return make((load ? 'mrrc' : 'mcrr') + two, { rd: rt, ra: rn, coproc: { ...op, kind: 'pair', opc1: (w >>> 4) & 15 } })
  }
  const index = (w & 0x1000000) !== 0
  const add = (w & 0x800000) !== 0
  const wback = (w & 0x200000) !== 0
  if ((!index && !add && !wback) || (rn === 15 && (wback || (!load && !arm)))) return null
  return make((load ? 'ldc' : 'stc') + two + (w & 0x400000 ? 'l' : ''), {
    rn, useImm: true, imm: (w & 0xff) * 4, index, add, wback, coproc: { ...op, kind: 'memory', option: index || wback ? -1 : w & 0xff },
  })
}

/** Barrier options; the numbers are the encoded field. */
export const BARRIERS: Record<string, number> = { sy: 15, st: 14, ish: 11, ishst: 10, nsh: 7, nshst: 6, osh: 3, oshst: 2 }
export const BARRIER_NAMES: Record<number, string> = Object.fromEntries(Object.entries(BARRIERS).map(([k, v]) => [v, k]))
