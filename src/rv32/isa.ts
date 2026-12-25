import { signExtend } from '../core/bits'

/** RV32I and the M extension: names, encodings and bit layouts. */

export type Format = 'R' | 'I' | 'shift' | 'load' | 'S' | 'B' | 'U' | 'J' | 'fence' | 'system'
interface Definition { format: Format; opcode: number; f3?: number; f7?: number }

export const REGISTERS = ['zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2', 's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6']
const numbers = new Map([...REGISTERS.map((n, k) => [n, k] as const), ...REGISTERS.map((_, k) => [`x${k}`, k] as const), ['fp', 8] as const])
/** The number of a register, by either of its names, or -1. */
export const regNumber = (name: string): number => numbers.get(name.trim().toLowerCase()) ?? -1

const group = (format: Format, opcode: number, names: Record<string, [f3: number, f7?: number]>) =>
  Object.entries(names).map(([name, [f3, f7]]) => [name, { format, opcode, f3, f7 }] as [string, Definition])

export const ISA = new Map<string, Definition>([
  ['lui', { format: 'U', opcode: 0x37 }],
  ['auipc', { format: 'U', opcode: 0x17 }],
  ['jal', { format: 'J', opcode: 0x6f }],
  ...group('I', 0x67, { jalr: [0] }),
  ...group('B', 0x63, { beq: [0], bne: [1], blt: [4], bge: [5], bltu: [6], bgeu: [7] }),
  ...group('load', 0x03, { lb: [0], lh: [1], lw: [2], lbu: [4], lhu: [5] }),
  ...group('S', 0x23, { sb: [0], sh: [1], sw: [2] }),
  ...group('I', 0x13, { addi: [0], slti: [2], sltiu: [3], xori: [4], ori: [6], andi: [7] }),
  ...group('shift', 0x13, { slli: [1, 0], srli: [5, 0], srai: [5, 0x20] }),
  ...group('R', 0x33, {
    add: [0, 0], sub: [0, 0x20], sll: [1, 0], slt: [2, 0], sltu: [3, 0], xor: [4, 0], srl: [5, 0], sra: [5, 0x20], or: [6, 0], and: [7, 0],
    mul: [0, 1], mulh: [1, 1], mulhsu: [2, 1], mulhu: [3, 1], div: [4, 1], divu: [5, 1], rem: [6, 1], remu: [7, 1],
  }),
  ...group('fence', 0x0f, { fence: [0] }),
  ['ecall', { format: 'system', opcode: 0x73 }],
  ['ebreak', { format: 'system', opcode: 0x73 }],
])

export interface Instr {
  op: string
  format: Format | 'illegal'
  rd: number
  rs1: number
  rs2: number
  /** Sign-extended. For lui and auipc, the value with its low 12 bits clear; for shifts, the distance. */
  imm: number
  raw: number
}

export function encode(op: string, f: { rd?: number; rs1?: number; rs2?: number; imm?: number }): number {
  const { format, opcode, f3 = 0, f7 = 0 } = ISA.get(op)!
  const { rd = 0, rs1 = 0, rs2 = 0, imm = 0 } = f
  const low = opcode | (rd << 7) | (f3 << 12) | (rs1 << 15)
  switch (format) {
    case 'R': return (low | (rs2 << 20) | (f7 << 25)) >>> 0
    case 'I': case 'load': case 'fence': return (low | (imm << 20)) >>> 0
    case 'shift': return (low | (imm << 20) | (f7 << 25)) >>> 0
    case 'S': return (opcode | ((imm & 31) << 7) | (f3 << 12) | (rs1 << 15) | (rs2 << 20) | ((imm >> 5) << 25)) >>> 0
    case 'B': return (opcode | (((imm >> 11) & 1) << 7) | (((imm >> 1) & 15) << 8) | (f3 << 12) | (rs1 << 15) | (rs2 << 20) | (((imm >> 5) & 63) << 25) | (((imm >> 12) & 1) << 31)) >>> 0
    case 'U': return (opcode | (rd << 7) | (imm & 0xfffff000)) >>> 0
    case 'J': return (opcode | (rd << 7) | (imm & 0xff000) | (((imm >> 11) & 1) << 20) | (((imm >> 1) & 0x3ff) << 21) | (((imm >> 20) & 1) << 31)) >>> 0
    case 'system': return op === 'ebreak' ? 0x00100073 : 0x00000073
  }
}

const key = (opcode: number, f3: number, f7: number) => opcode | (f3 << 7) | (f7 << 10)
/** By opcode, then funct3 and funct7 where the format has them. */
const byBits = new Map<number, [string, Format]>()
for (const [op, d] of ISA) if (d.format !== 'system') byBits.set(key(d.opcode, d.f3 ?? 0, d.f7 ?? 0), [op, d.format])

export function decode(raw: number): Instr {
  const opcode = raw & 0x7f
  const f3 = (raw >>> 12) & 7
  const f7 = raw >>> 25
  const i: Instr = { op: 'illegal', format: 'illegal', rd: (raw >>> 7) & 31, rs1: (raw >>> 15) & 31, rs2: (raw >>> 20) & 31, imm: 0, raw: raw >>> 0 }
  if (opcode === 0x73) {
    if (raw === 0x73 || raw === 0x00100073) { i.op = raw === 0x73 ? 'ecall' : 'ebreak'; i.format = 'system' }
    return i
  }
  const upper = opcode === 0x37 || opcode === 0x17 || opcode === 0x6f
  const hasF7 = opcode === 0x33 || (opcode === 0x13 && (f3 === 1 || f3 === 5))
  const found = byBits.get(key(opcode, upper ? 0 : f3, hasF7 ? f7 : 0))
  if (!found) return i
  ;[i.op, i.format] = found
  switch (i.format) {
    case 'I': case 'load': case 'fence': i.imm = raw >> 20; break
    case 'shift': i.imm = i.rs2; break
    case 'S': i.imm = ((raw >> 25) << 5) | i.rd; break
    case 'B': i.imm = signExtend(((raw >>> 31) << 12) | (((raw >>> 7) & 1) << 11) | (((raw >>> 25) & 63) << 5) | (((raw >>> 8) & 15) << 1), 13); break
    case 'U': i.imm = raw & 0xfffff000; break
    case 'J': i.imm = signExtend(((raw >>> 31) << 20) | (raw & 0xff000) | (((raw >>> 20) & 1) << 11) | (((raw >>> 21) & 0x3ff) << 1), 21); break
  }
  return i
}

const fenceSet = (bits: number) => [...'iorw'].filter((_, k) => bits & (8 >> k)).join('') || '0'

/** The instruction itself, never a pseudo-instruction: what the CPU sees. */
export function disassemble(i: Instr, address: number, symbol: (address: number) => string | undefined): { mnemonic: string; operands: string } {
  const [d, a, b] = [i.rd, i.rs1, i.rs2].map((n) => REGISTERS[n])
  const target = () => {
    const at = (address + i.imm) >>> 0
    const name = symbol(at)
    return `0x${at.toString(16)}${name ? ` <${name}>` : ''}`
  }
  const operands = (): string => {
    switch (i.format) {
      case 'R': return `${d}, ${a}, ${b}`
      case 'I': return i.op === 'jalr' ? `${d}, ${i.imm}(${a})` : `${d}, ${a}, ${i.imm}`
      case 'shift': return `${d}, ${a}, ${i.imm}`
      case 'load': return `${d}, ${i.imm}(${a})`
      case 'S': return `${b}, ${i.imm}(${a})`
      case 'B': return `${a}, ${b}, ${target()}`
      case 'U': return `${d}, 0x${(i.imm >>> 12).toString(16)}`
      case 'J': return `${d}, ${target()}`
      case 'fence': return `${fenceSet((i.imm >> 4) & 15)}, ${fenceSet(i.imm & 15)}`
      default: return ''
    }
  }
  if (i.format === 'illegal') return { mnemonic: '.word', operands: `0x${i.raw.toString(16).padStart(8, '0')}` }
  return { mnemonic: i.op, operands: operands() }
}

export interface Field { name: string; bits: string; kind: 'reg' | 'imm' | 'ctl' | 'fixed' }
const LAYOUTS: Record<Format, [name: string, width: number][]> = {
  R: [['funct7', 7], ['rs2', 5], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  I: [['imm[11:0]', 12], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  load: [['imm[11:0]', 12], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  shift: [['funct7', 7], ['shamt', 5], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  S: [['imm[11:5]', 7], ['rs2', 5], ['rs1', 5], ['funct3', 3], ['imm[4:0]', 5], ['opcode', 7]],
  B: [['imm[12|10:5]', 7], ['rs2', 5], ['rs1', 5], ['funct3', 3], ['imm[4:1|11]', 5], ['opcode', 7]],
  U: [['imm[31:12]', 20], ['rd', 5], ['opcode', 7]],
  J: [['imm[20|10:1|11|19:12]', 20], ['rd', 5], ['opcode', 7]],
  fence: [['fm', 4], ['pred', 4], ['succ', 4], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  system: [['funct12', 12], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
}

/** Splits an instruction into its named bit fields, highest first. */
export function fieldsOf(i: Instr): Field[] {
  const bits = i.raw.toString(2).padStart(32, '0')
  if (i.format === 'illegal') return [{ name: '', bits, kind: 'fixed' }]
  let at = 0
  return LAYOUTS[i.format].map(([name, width]) => {
    const kind = /^r/.test(name) ? 'reg' : /^(imm|shamt)/.test(name) ? 'imm' : 'ctl'
    return { name, bits: bits.slice(at, (at += width)), kind }
  })
}
