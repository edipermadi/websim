import { signExtend } from '../core/bits'

/** RV32I and the extensions M, A, F, D, C, Zicsr, Zifencei, Zba, Zbb, Zbc, Zbs, Zcb, Zfh, Zicond and V: names, encodings and bit layouts. */
import { SHORT, packBits, shortFields, unpack } from './compressed'
import { CSRS, csrName, modeOf } from './csr'
import { DYNAMIC, ROUNDING } from './float'
import { VECTORS, VECTOR_ISA, encodeVector, fieldsOfVector, findVector, formatType, slotOf } from './vector-isa'

export type Format = 'R' | 'I' | 'shift' | 'load' | 'S' | 'B' | 'U' | 'J' | 'fence' | 'system' | 'sfence' | 'unary' | 'round' | 'roundUnary' | 'R4' | 'csr' | 'csrImm' | 'amo' | 'reserve' | 'vector'
export type Extension = 'M' | 'A' | 'F' | 'D' | 'Zfh' | 'Zicsr' | 'Zifencei' | 'Zba' | 'Zbb' | 'Zbc' | 'Zbs' | 'Zicond' | 'V' | 'Machine mode' | 'Supervisor mode'
interface Definition { format: Format; opcode: number; f3?: number; /** For fmadd.s and so on, only the lowest two bits, which tell the precision. For atomic instructions, only the upper five. */ f7?: number; /** In place of funct7 and rs2, for instructions with one operand. */ f12?: number; extension?: Extension; /** Which registers are floating-point ones: d, 1 and 2 for rd, rs1 and rs2. */ floats?: string }

export const REGISTERS = ['zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2', 's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6']
const numbers = new Map([...REGISTERS.map((n, k) => [n, k] as const), ...REGISTERS.map((_, k) => [`x${k}`, k] as const), ['fp', 8] as const])
/** The number of a register, by either of its names, or -1. */
export const regNumber = (name: string): number => numbers.get(name.trim().toLowerCase()) ?? -1

export const FLOATS = ['ft0', 'ft1', 'ft2', 'ft3', 'ft4', 'ft5', 'ft6', 'ft7', 'fs0', 'fs1', 'fa0', 'fa1', 'fa2', 'fa3', 'fa4', 'fa5', 'fa6', 'fa7', 'fs2', 'fs3', 'fs4', 'fs5', 'fs6', 'fs7', 'fs8', 'fs9', 'fs10', 'fs11', 'ft8', 'ft9', 'ft10', 'ft11']
const floatNumbers = new Map([...FLOATS.map((n, k) => [n, k] as const), ...FLOATS.map((_, k) => [`f${k}`, k] as const)])
/** The number of a floating-point register, or -1. */
export const floatNumber = (name: string): number => floatNumbers.get(name.trim().toLowerCase()) ?? -1

const group = (format: Format, opcode: number, names: Record<string, [f3: number, f7?: number]>) =>
  Object.entries(names).map(([name, [f3, f7]]) => [name, { format, opcode, f3, f7 }] as [string, Definition])
const extension = (name: Extension, list: [string, Definition][]) => list.map(([op, d]) => [op, { ...d, extension: name }] as [string, Definition])
const unary = (opcode: number, names: Record<string, [f3: number, f12: number]>) => Object.entries(names).map(([name, [f3, f12]]) => [name, { format: 'unary', opcode, f3, f12 }] as [string, Definition])
const floats = (which: string, list: [string, Definition][]) => list.map(([op, d]) => [op, { ...d, floats: which }] as [string, Definition])
const roundUnary = (names: Record<string, number>) => Object.entries(names).map(([name, f12]) => [name, { format: 'roundUnary', opcode: 0x53, f12 }] as [string, Definition])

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
  }),
  ...extension('M', group('R', 0x33, {
    mul: [0, 1], mulh: [1, 1], mulhsu: [2, 1], mulhu: [3, 1], div: [4, 1], divu: [5, 1], rem: [6, 1], remu: [7, 1],
  })),
  ...extension('A', [
    ...group('reserve', 0x2f, { 'lr.w': [2, 2] }),
    ...group('amo', 0x2f, {
      'sc.w': [2, 3], 'amoswap.w': [2, 1], 'amoadd.w': [2, 0], 'amoxor.w': [2, 4], 'amoand.w': [2, 0xc], 'amoor.w': [2, 8],
      'amomin.w': [2, 0x10], 'amomax.w': [2, 0x14], 'amominu.w': [2, 0x18], 'amomaxu.w': [2, 0x1c],
    }),
  ]),
  ...group('fence', 0x0f, { fence: [0] }),
  ['fence.i', { format: 'system', opcode: 0x0f, f3: 1, extension: 'Zifencei' }],
  ['ecall', { format: 'system', opcode: 0x73 }],
  ['ebreak', { format: 'system', opcode: 0x73 }],
  ['mret', { format: 'system', opcode: 0x73, extension: 'Machine mode' }],
  ['wfi', { format: 'system', opcode: 0x73, extension: 'Machine mode' }],
  ['sret', { format: 'system', opcode: 0x73, extension: 'Supervisor mode' }],
  ['sfence.vma', { format: 'sfence', opcode: 0x73, f7: 9, extension: 'Supervisor mode' }],
  ...extension('F', [
    ...floats('d', group('load', 0x07, { flw: [2] })), ...floats('2', group('S', 0x27, { fsw: [2] })),
    ...floats('d12', Object.entries({ 'fadd.s': 0, 'fsub.s': 4, 'fmul.s': 8, 'fdiv.s': 0xc }).map(([op, f7]): [string, Definition] => [op, { format: 'round', opcode: 0x53, f7 }])),
    ...floats('d1', roundUnary({ 'fsqrt.s': 0x580 })),
    ...floats('d12', Object.entries({ 'fmadd.s': 0x43, 'fmsub.s': 0x47, 'fnmsub.s': 0x4b, 'fnmadd.s': 0x4f }).map(([op, opcode]): [string, Definition] => [op, { format: 'R4', opcode }])),
    ...floats('d12', group('R', 0x53, { 'fsgnj.s': [0, 0x10], 'fsgnjn.s': [1, 0x10], 'fsgnjx.s': [2, 0x10], 'fmin.s': [0, 0x14], 'fmax.s': [1, 0x14] })),
    ...floats('12', group('R', 0x53, { 'feq.s': [2, 0x50], 'flt.s': [1, 0x50], 'fle.s': [0, 0x50] })),
    ...floats('1', roundUnary({ 'fcvt.w.s': 0xc00, 'fcvt.wu.s': 0xc01 })), ...floats('d', roundUnary({ 'fcvt.s.w': 0xd00, 'fcvt.s.wu': 0xd01 })),
    ...floats('1', unary(0x53, { 'fmv.x.w': [0, 0xe00], 'fclass.s': [1, 0xe00] })), ...floats('d', unary(0x53, { 'fmv.w.x': [0, 0xf00] })),
  ]),
  ...extension('D', [
    ...floats('d', group('load', 0x07, { fld: [3] })), ...floats('2', group('S', 0x27, { fsd: [3] })),
    ...floats('d12', Object.entries({ 'fadd.d': 1, 'fsub.d': 5, 'fmul.d': 9, 'fdiv.d': 0xd }).map(([op, f7]): [string, Definition] => [op, { format: 'round', opcode: 0x53, f7 }])),
    ...floats('d1', roundUnary({ 'fsqrt.d': 0x5a0 })),
    ...floats('d12', Object.entries({ 'fmadd.d': 0x43, 'fmsub.d': 0x47, 'fnmsub.d': 0x4b, 'fnmadd.d': 0x4f }).map(([op, opcode]): [string, Definition] => [op, { format: 'R4', opcode, f7: 1 }])),
    ...floats('d12', group('R', 0x53, { 'fsgnj.d': [0, 0x11], 'fsgnjn.d': [1, 0x11], 'fsgnjx.d': [2, 0x11], 'fmin.d': [0, 0x15], 'fmax.d': [1, 0x15] })),
    ...floats('12', group('R', 0x53, { 'feq.d': [2, 0x51], 'flt.d': [1, 0x51], 'fle.d': [0, 0x51] })),
    ...floats('d1', roundUnary({ 'fcvt.s.d': 0x401 })), ...floats('1', roundUnary({ 'fcvt.w.d': 0xc20, 'fcvt.wu.d': 0xc21 })),
    // These are always exact, so GNU as gives them no rounding mode and leaves its field 0.
    ...floats('d1', unary(0x53, { 'fcvt.d.s': [0, 0x420] })), ...floats('d', unary(0x53, { 'fcvt.d.w': [0, 0xd20], 'fcvt.d.wu': [0, 0xd21] })),
    ...floats('1', unary(0x53, { 'fclass.d': [1, 0xe20] })),
  ]),
  ...extension('Zfh', [
    ...floats('d', group('load', 0x07, { flh: [1] })), ...floats('2', group('S', 0x27, { fsh: [1] })),
    ...floats('d12', Object.entries({ 'fadd.h': 2, 'fsub.h': 6, 'fmul.h': 0xa, 'fdiv.h': 0xe }).map(([op, f7]): [string, Definition] => [op, { format: 'round', opcode: 0x53, f7 }])),
    ...floats('d1', roundUnary({ 'fsqrt.h': 0x5c0 })),
    ...floats('d12', Object.entries({ 'fmadd.h': 0x43, 'fmsub.h': 0x47, 'fnmsub.h': 0x4b, 'fnmadd.h': 0x4f }).map(([op, opcode]): [string, Definition] => [op, { format: 'R4', opcode, f7: 2 }])),
    ...floats('d12', group('R', 0x53, { 'fsgnj.h': [0, 0x12], 'fsgnjn.h': [1, 0x12], 'fsgnjx.h': [2, 0x12], 'fmin.h': [0, 0x16], 'fmax.h': [1, 0x16] })),
    ...floats('12', group('R', 0x53, { 'feq.h': [2, 0x52], 'flt.h': [1, 0x52], 'fle.h': [0, 0x52] })),
    ...floats('d1', roundUnary({ 'fcvt.h.s': 0x440, 'fcvt.h.d': 0x441 })), ...floats('d1', unary(0x53, { 'fcvt.s.h': [0, 0x402], 'fcvt.d.h': [0, 0x422] })),
    ...floats('1', roundUnary({ 'fcvt.w.h': 0xc40, 'fcvt.wu.h': 0xc41 })), ...floats('d', roundUnary({ 'fcvt.h.w': 0xd40, 'fcvt.h.wu': 0xd41 })),
    ...floats('1', unary(0x53, { 'fmv.x.h': [0, 0xe40], 'fclass.h': [1, 0xe40] })), ...floats('d', unary(0x53, { 'fmv.h.x': [0, 0xf40] })),
  ]),
  ...extension('Zicsr', [...group('csr', 0x73, { csrrw: [1], csrrs: [2], csrrc: [3] }), ...group('csrImm', 0x73, { csrrwi: [5], csrrsi: [6], csrrci: [7] })]),
  ...extension('Zba', group('R', 0x33, { sh1add: [2, 0x10], sh2add: [4, 0x10], sh3add: [6, 0x10] })),
  ...extension('Zbb', [
    ...group('R', 0x33, { andn: [7, 0x20], orn: [6, 0x20], xnor: [4, 0x20], min: [4, 5], minu: [5, 5], max: [6, 5], maxu: [7, 5], rol: [1, 0x30], ror: [5, 0x30] }),
    ...group('shift', 0x13, { rori: [5, 0x30] }),
    ...unary(0x13, { clz: [1, 0x600], ctz: [1, 0x601], cpop: [1, 0x602], 'sext.b': [1, 0x604], 'sext.h': [1, 0x605], 'orc.b': [5, 0x287], rev8: [5, 0x698] }),
    ...unary(0x33, { 'zext.h': [4, 0x080] }),
  ]),
  ...extension('Zbc', group('R', 0x33, { clmul: [1, 5], clmulr: [2, 5], clmulh: [3, 5] })),
  ...extension('Zbs', [
    ...group('R', 0x33, { bset: [1, 0x14], bclr: [1, 0x24], binv: [1, 0x34], bext: [5, 0x24] }),
    ...group('shift', 0x13, { bseti: [1, 0x14], bclri: [1, 0x24], binvi: [1, 0x34], bexti: [5, 0x24] }),
  ]),
  ...extension('Zicond', group('R', 0x33, { 'czero.eqz': [5, 7], 'czero.nez': [7, 7] })),
  ...extension('V', [...VECTOR_ISA].map(([op, { opcode, f3 }]) => [op, { format: 'vector', opcode, f3 }])),
])

export interface Instr {
  op: string
  format: Format | 'illegal'
  rd: number
  rs1: number
  rs2: number
  /** Sign-extended. For lui and auipc, the value with its low 12 bits clear; for shifts, the distance; for csrrw and so on, the number of the control and status register. */
  imm: number
  /** Only for fmadd.s and so on. */
  rs3?: number
  /** The rounding mode, for instructions that have one. */
  rm?: number
  /** Only for atomic instructions: 2 for .aq, 1 for .rl, and 3 for both. */
  order?: number
  /** Only for vector instructions: v0 tells which elements take part. */
  masked?: boolean
  /** Which registers are floating-point ones, as in the definition. */
  floats?: string
  raw: number
  /** In bytes. */
  size: 2 | 4
  /** The name of a compressed instruction. The other fields are those of the long form. */
  short?: string
}

/** What may follow the name of an atomic instruction, by the two bits that it sets. */
export const ORDERS = ['', '.rl', '.aq', '.aqrl']
/** Atomic instructions with one of these endings: their name without it, and its bits. */
export const ORDERED = new Map([...ISA].filter(([, d]) => d.extension === 'A').flatMap(([op]) => ORDERS.slice(1).map((end, k) => [`${op}${end}`, [op, k + 1] as const] as const)))

/** The whole encoding of instructions without operands. */
const SYSTEM: Record<string, number> = { ecall: 0x00000073, ebreak: 0x00100073, wfi: 0x10500073, sret: 0x10200073, mret: 0x30200073, 'fence.i': 0x0000100f }
const usesCsr = (i: Instr): boolean => i.format === 'csr' || i.format === 'csrImm'
/** Whether a program with this instruction uses supervisor mode. */
export const isSupervisor = (i: Instr): boolean => i.op === 'sret' || i.op === 'sfence.vma' || (usesCsr(i) && (modeOf(i.imm) === 1 || i.imm === CSRS.medeleg || i.imm === CSRS.mideleg))
/** The same for machine mode, or supervisor mode. */
export const isPrivileged = (i: Instr): boolean => i.op === 'mret' || i.op === 'wfi' || isSupervisor(i) || (usesCsr(i) && modeOf(i.imm) === 3)

export function encode(op: string, f: { rd?: number; rs1?: number; rs2?: number; imm?: number; rs3?: number; rm?: number; order?: number; masked?: boolean }): number {
  const { format, opcode, f3 = 0, f7 = 0, f12 = 0 } = ISA.get(op)!
  const { rd = 0, rs1 = 0, rs2 = 0, imm = 0, rs3 = 0, rm = DYNAMIC, order = 0 } = f
  const low = opcode | (rd << 7) | (f3 << 12) | (rs1 << 15)
  switch (format) {
    case 'R': case 'sfence': return (low | (rs2 << 20) | (f7 << 25)) >>> 0
    case 'amo': case 'reserve': return (low | (rs2 << 20) | (order << 25) | (f7 << 27)) >>> 0
    case 'round': return (low | (rm << 12) | (rs2 << 20) | (f7 << 25)) >>> 0
    case 'roundUnary': return (low | (rm << 12) | (f12 << 20)) >>> 0
    case 'R4': return (low | (rm << 12) | (rs2 << 20) | (f7 << 25) | (rs3 << 27)) >>> 0
    case 'I': case 'load': case 'fence': case 'csr': case 'csrImm': return (low | (imm << 20)) >>> 0
    case 'unary': return (low | (f12 << 20)) >>> 0
    case 'shift': return (low | (imm << 20) | (f7 << 25)) >>> 0
    case 'S': return (opcode | ((imm & 31) << 7) | (f3 << 12) | (rs1 << 15) | (rs2 << 20) | ((imm >> 5) << 25)) >>> 0
    case 'B': return (opcode | (((imm >> 11) & 1) << 7) | (((imm >> 1) & 15) << 8) | (f3 << 12) | (rs1 << 15) | (rs2 << 20) | (((imm >> 5) & 63) << 25) | (((imm >> 12) & 1) << 31)) >>> 0
    case 'U': return (opcode | (rd << 7) | (imm & 0xfffff000)) >>> 0
    case 'J': return (opcode | (rd << 7) | (imm & 0xff000) | (((imm >> 11) & 1) << 20) | (((imm >> 1) & 0x3ff) << 21) | (((imm >> 20) & 1) << 31)) >>> 0
    case 'system': return SYSTEM[op]
    case 'vector': return encodeVector(VECTOR_ISA.get(op)!, f)
  }
}

const key = (opcode: number, f3: number, f7: number) => opcode | (f3 << 7) | (f7 << 10)
/** By opcode, then funct3 and funct7 where the format has them. */
const byBits = new Map<number, [string, Format]>()
/** Those with a rounding mode in place of funct3, by opcode and their other fixed bits: 12, 7 or 2. */
const rounded = new Map<number, string>()
const roundKey = (opcode: number, bits: number, all12 = false) => opcode | (bits << 7) | (all12 ? 1 << 20 : 0)
for (const [op, d] of ISA) if (['round', 'roundUnary', 'R4'].includes(d.format)) rounded.set(roundKey(d.opcode, d.f7 ?? d.f12 ?? 0, d.f12 !== undefined), op)
/** By opcode, funct3 and the upper 12 bits. */
const unaryByBits = new Map<number, string>()
for (const [op, d] of ISA) if (d.format === 'unary') unaryByBits.set(key(d.opcode, d.f3!, d.f12!), op); else if (!['system', 'sfence', 'round', 'roundUnary', 'R4', 'vector'].includes(d.format)) byBits.set(key(d.opcode, d.f3 ?? 0, d.f7 ?? 0), [op, d.format])

/** Machine code that is no instruction. */
const illegal = (raw: number, size: 2 | 4): Instr => ({ op: 'illegal', format: 'illegal', rd: (raw >>> 7) & 31, rs1: 0, rs2: 0, imm: 0, raw: raw >>> 0, size })
export const isShort = (raw: number) => (raw & 3) !== 3

/** Of a compressed instruction, only the lower 16 bits count. */
export function decode(raw: number): Instr {
  if (!isShort(raw)) return decodeLong(raw)
  const half = raw & 0xffff
  const found = unpack(half)
  if (!found) return illegal(half, 2)
  return { ...decodeLong(encode(found.op, found)), raw: half, size: 2, short: found.name }
}

/** The compressed form of an instruction under a name, or null if it does not fit. */
export function pack(name: string, word: number): number | null {
  const raw = packBits(name, decodeLong(word))
  const back = unpack(raw)
  return back && encode(back.op, back) === word ? raw : null
}

/** The names that each operation may have, the preferred one first. c.not is missing, since GNU as makes it of not, but not of xori. */
const SHORTER: Record<string, string[]> = {
  addi: ['c.addi', 'c.addi16sp', 'c.addi4spn', 'c.li'], add: ['c.mv', 'c.add'], sub: ['c.sub'], and: ['c.and'], or: ['c.or'], xor: ['c.xor'], andi: ['c.andi', 'c.zext.b'], lbu: ['c.lbu'], lhu: ['c.lhu'], lh: ['c.lh'], sb: ['c.sb'], sh: ['c.sh'], 'sext.b': ['c.sext.b'], 'sext.h': ['c.sext.h'], 'zext.h': ['c.zext.h'], mul: ['c.mul'], lui: ['c.lui'],
  slli: ['c.slli'], srli: ['c.srli'], srai: ['c.srai'], lw: ['c.lwsp', 'c.lw'], sw: ['c.swsp', 'c.sw'], jal: ['c.j', 'c.jal'], jalr: ['c.jr', 'c.jalr'], flw: ['c.flwsp', 'c.flw'], fsw: ['c.fswsp', 'c.fsw'], fld: ['c.fldsp', 'c.fld'], fsd: ['c.fsdsp', 'c.fsd'], beq: ['c.beqz'], bne: ['c.bnez'], ebreak: ['c.ebreak'],
}
/** The compressed form of an instruction where GNU as would use one, or null. Those of Zcb are only for CPUs that have it. */
export function compress(word: number, zcb = false): number | null {
  const { op, format, rd, rs1, rs2, imm, floats } = decodeLong(word)
  if (word === 0x13) return pack('c.nop', word)
  const writes = ['I', 'R', 'U', 'shift', 'load'].includes(format) && op !== 'jalr' && !floats
  if ((writes && !rd) || (format === 'shift' && !imm)) return null
  // Copying a register is an addition in the short form.
  if (op === 'addi' && !imm && rs1) return pack('c.mv', encode('add', { rd, rs2: rs1 }))
  const forms = [word]
  if (['add', 'and', 'or', 'xor'].includes(op) && rs1 && rs2) forms.push(encode(op, { rd, rs1: rs2, rs2: rs1 }))
  for (const w of forms) for (const name of SHORTER[op] ?? []) if (zcb || !SHORT[name].zcb) { const raw = pack(name, w); if (raw !== null) return raw }
  return null
}

function decodeLong(raw: number): Instr {
  const opcode = raw & 0x7f
  const f3 = (raw >>> 12) & 7
  const f7 = raw >>> 25
  const i: Instr = { op: 'illegal', format: 'illegal', rd: (raw >>> 7) & 31, rs1: (raw >>> 15) & 31, rs2: (raw >>> 20) & 31, imm: 0, raw: raw >>> 0, size: 4 }
  if (opcode === 0x73) {
    const plain = Object.keys(SYSTEM).find((op) => SYSTEM[op] === raw >>> 0)
    if (plain) { i.op = plain; i.format = 'system'; return i }
    if (!f3) return f7 === 9 && !i.rd ? { ...i, op: 'sfence.vma', format: 'sfence' } : i
    // unimp writes a counter that is read-only. It is meant to be illegal.
    if (raw >>> 0 === 0xc0001073) return i
  }
  // The other fields of fence.i have no meaning yet, and are to be ignored.
  if (opcode === 0x0f && f3 === 1) return { ...i, op: 'fence.i', format: 'system' }
  if (opcode === 0x53 || (opcode & 0x73) === 0x43) {
    const op = (opcode === 0x53 ? rounded.get(roundKey(opcode, raw >>> 20, true)) ?? rounded.get(roundKey(opcode, f7)) : rounded.get(roundKey(opcode, f7 & 3)))
    if (op) {
      // Two of the modes are reserved.
      if (f3 === 5 || f3 === 6) return i
      const { format, floats } = ISA.get(op)!
      return { ...i, op, format, floats, rm: f3, ...(format === 'R4' ? { rs3: raw >>> 27 } : {}) }
    }
    if (opcode !== 0x53) return i
  }
  // Loads and stores share their opcodes with those for floating point, which have other widths.
  if (opcode === 0x57 || ((opcode === 0x07 || opcode === 0x27) && (!f3 || f3 > 4))) {
    const [op, d] = findVector(raw) ?? []
    return op ? { ...i, op, format: 'vector', ...fieldsOfVector(d!, raw) } : i
  }
  if (opcode === 0x2f) {
    const [op, format] = byBits.get(key(opcode, f3, f7 >> 2)) ?? []
    return !op || (format === 'reserve' && i.rs2) ? i : { ...i, op, format: format!, order: f7 & 3 }
  }
  const upper = opcode === 0x37 || opcode === 0x17 || opcode === 0x6f
  const hasF7 = opcode === 0x33 || opcode === 0x53 || (opcode === 0x13 && (f3 === 1 || f3 === 5))
  const single = hasF7 && unaryByBits.get(key(opcode, f3, raw >>> 20))
  if (single) { i.op = single; i.format = 'unary'; i.floats = ISA.get(single)!.floats; return i }
  // Other compilers may write a rounding mode where none is needed.
  const widening = opcode === 0x53 && f3 !== 5 && f3 !== 6 ? unaryByBits.get(key(opcode, 0, raw >>> 20)) : undefined
  if (widening?.startsWith('fcvt')) return { ...i, op: widening, format: 'unary', floats: ISA.get(widening)!.floats, rm: f3 }
  const found = byBits.get(key(opcode, upper ? 0 : f3, hasF7 ? f7 : 0))
  if (!found) return i
  ;[i.op, i.format] = found
  i.floats = ISA.get(i.op)!.floats
  switch (i.format) {
    case 'I': case 'load': case 'fence': i.imm = raw >> 20; break
    case 'csr': case 'csrImm': i.imm = raw >>> 20; break
    case 'shift': i.imm = i.rs2; break
    case 'S': i.imm = ((raw >> 25) << 5) | i.rd; break
    case 'B': i.imm = signExtend(((raw >>> 31) << 12) | (((raw >>> 7) & 1) << 11) | (((raw >>> 25) & 63) << 5) | (((raw >>> 8) & 15) << 1), 13); break
    case 'U': i.imm = raw & 0xfffff000; break
    case 'J': i.imm = signExtend(((raw >>> 31) << 20) | (raw & 0xff000) | (((raw >>> 20) & 1) << 11) | (((raw >>> 21) & 0x3ff) << 1), 21); break
  }
  return i
}

const fenceSet = (bits: number) => [...'iorw'].filter((_, k) => bits & (8 >> k)).join('') || '0'

/** The name of the register that a field of an instruction selects. */
export const registerOf = (i: Instr, field: string, n: number): string =>
  (/^v/.test(field) ? VECTORS : field === 'rs3' || field[0] === 'f' || i.floats?.includes(field.replace(/^r|s|'/g, '')) ? FLOATS : REGISTERS)[n]
const csrText = (n: number) => csrName(n) ?? `0x${n.toString(16)}`

/** The instruction itself, never a pseudo-instruction: what the CPU sees. */
export function disassemble(i: Instr, address: number, symbol: (address: number) => string | undefined): { mnemonic: string; operands: string } {
  const [d, a, b] = [['rd', i.rd], ['rs1', i.rs1], ['rs2', i.rs2]].map(([field, n]) => registerOf(i, field as string, n as number))
  const target = () => {
    const at = (address + i.imm) >>> 0
    const name = symbol(at)
    return `0x${at.toString(16)}${name ? ` <${name}>` : ''}`
  }
  const mode = i.rm === undefined || i.rm === DYNAMIC ? '' : `, ${ROUNDING[i.rm]}`
  const operands = (): string => {
    switch (i.format) {
      case 'R': return `${d}, ${a}, ${b}`
      // The usual mode, the one in frm, is not shown.
      case 'round': return `${d}, ${a}, ${b}${mode}`
      case 'roundUnary': return `${d}, ${a}${mode}`
      case 'R4': return `${d}, ${a}, ${b}, ${FLOATS[i.rs3!]}${mode}`
      case 'amo': return `${d}, ${b}, (${a})`
      case 'sfence': return `${a}, ${b}`
      case 'reserve': return `${d}, (${a})`
      case 'csr': return `${d}, ${csrText(i.imm)}, ${a}`
      case 'csrImm': return `${d}, ${csrText(i.imm)}, ${i.rs1}`
      case 'I': return i.op === 'jalr' ? `${d}, ${i.imm}(${a})` : `${d}, ${a}, ${i.imm}`
      case 'unary': return `${d}, ${a}`
      case 'shift': return `${d}, ${a}, ${i.imm}`
      case 'load': return `${d}, ${i.imm}(${a})`
      case 'S': return `${b}, ${i.imm}(${a})`
      case 'B': return `${a}, ${b}, ${target()}`
      case 'U': return `${d}, 0x${(i.imm >>> 12).toString(16)}`
      case 'J': return `${d}, ${target()}`
      case 'fence': return `${fenceSet((i.imm >> 4) & 15)}, ${fenceSet(i.imm & 15)}`
      case 'vector': return VECTOR_ISA.get(i.op)!.operands.flatMap((name) => {
        const field = name.replace(/[()]/g, ''), slot = slotOf(field)
        if (slot === 'vm') return i.masked ? ['v0.t'] : []
        const text = field === 'v0' ? 'v0' : field === 'vtypei' ? formatType(i.imm) : /^f?[rv][ds]/.test(field) ? registerOf(i, field, i[slot]) : String(i[slot])
        return [name === field ? text : `(${text})`]
      }).join(', ')
      default: return ''
    }
  }
  if (i.short) {
    const { syntax } = SHORT[i.short]
    // Without a constant, c.nop has no operand. With one it still does nothing.
    if (i.short === 'c.nop') return { mnemonic: i.short, operands: i.imm ? String(i.imm) : '' }
    const values: Record<string, () => string> = { rd: () => d, rs1: () => a, rs2: () => b, shamt: () => String(i.imm), imm: () => (i.op === 'lui' ? `0x${(i.imm >>> 12).toString(16)}` : String(i.imm)), label: target }
    return { mnemonic: i.short, operands: syntax.replace(/\bf?(rd|rs1|rs2|shamt|imm|label)\b/g, (_, n) => values[n]()) }
  }
  if (i.format === 'illegal' && i.size === 2) return { mnemonic: '.half', operands: `0x${i.raw.toString(16).padStart(4, '0')}` }
  if (i.format === 'illegal') return { mnemonic: '.word', operands: `0x${i.raw.toString(16).padStart(8, '0')}` }
  return { mnemonic: i.op + ORDERS[i.order ?? 0], operands: operands() }
}

export interface Field { name: string; bits: string; kind: 'reg' | 'imm' | 'ctl' | 'fixed' }
const LAYOUTS: Record<Exclude<Format, 'vector'>, [name: string, width: number][]> = {
  R: [['funct7', 7], ['rs2', 5], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  I: [['imm[11:0]', 12], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  load: [['imm[11:0]', 12], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  shift: [['funct7', 7], ['shamt', 5], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  round: [['funct7', 7], ['rs2', 5], ['rs1', 5], ['rm', 3], ['rd', 5], ['opcode', 7]],
  roundUnary: [['funct12', 12], ['rs1', 5], ['rm', 3], ['rd', 5], ['opcode', 7]],
  R4: [['rs3', 5], ['fmt', 2], ['rs2', 5], ['rs1', 5], ['rm', 3], ['rd', 5], ['opcode', 7]],
  amo: [['funct5', 5], ['aq', 1], ['rl', 1], ['rs2', 5], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  reserve: [['funct5', 5], ['aq', 1], ['rl', 1], ['rs2', 5], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  csr: [['csr', 12], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  csrImm: [['csr', 12], ['uimm', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  unary: [['funct12', 12], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  S: [['imm[11:5]', 7], ['rs2', 5], ['rs1', 5], ['funct3', 3], ['imm[4:0]', 5], ['opcode', 7]],
  B: [['imm[12|10:5]', 7], ['rs2', 5], ['rs1', 5], ['funct3', 3], ['imm[4:1|11]', 5], ['opcode', 7]],
  U: [['imm[31:12]', 20], ['rd', 5], ['opcode', 7]],
  J: [['imm[20|10:1|11|19:12]', 20], ['rd', 5], ['opcode', 7]],
  fence: [['fm', 4], ['pred', 4], ['succ', 4], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  sfence: [['funct7', 7], ['rs2', 5], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
  system: [['funct12', 12], ['rs1', 5], ['funct3', 3], ['rd', 5], ['opcode', 7]],
}

/** Splits an instruction into its named bit fields, highest first. */
export function fieldsOf(i: Instr): Field[] {
  if (i.short) return shortFields(i.short, i.raw).map(({ name, bits }) => ({ name, bits, kind: /^r[ds]/.test(name) ? 'reg' : /^(imm|shamt|uimm)/.test(name) ? 'imm' : 'ctl' }))
  const bits = i.raw.toString(2).padStart(8 * i.size, '0')
  if (i.format === 'illegal') return [{ name: '', bits, kind: 'fixed' }]
  let at = 0
  const layout = i.format === 'vector' ? VECTOR_ISA.get(i.op)!.parts.map((p) => [p.name, p.width] as const) : LAYOUTS[i.format]
  return layout.map(([name, width]) => {
    const kind = /^f?r[ds]|^v[sd]/.test(name) ? 'reg' : /^(imm|shamt|uimm|avl)/.test(name) ? 'imm' : 'ctl'
    return { name, bits: bits.slice(at, (at += width)), kind }
  })
}

/** The name to look an instruction up by. */
export const nameOf = (i: Instr) => i.short ?? i.op
/** The name of its layout in the manual. */
export function typeOf(i: Instr): string {
  if (i.format === 'illegal') return 'unknown'
  if (i.short) return `${SHORT[i.short].type}-type`
  if (i.format === 'vector') return VECTOR_ISA.get(i.op)!.type
  return `${i.op === 'zext.h' ? 'R' : ['load', 'shift', 'fence', 'system', 'csr', 'csrImm'].includes(i.format) || (i.format === 'unary' && !i.floats) ? 'I' : ['round', 'roundUnary', 'unary', 'amo', 'reserve', 'sfence'].includes(i.format) ? 'R' : i.format}-type`
}
