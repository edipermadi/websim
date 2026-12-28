import type { Article, Form, Section } from '../../thumb2/types'
import { SHORT } from '../compressed'
import { ISA, ORDERS, type Format } from '../isa'

/** The real instructions behind a syntax, for pseudo-instructions and other short forms. Operands written as a register or number are fixed. */
export const EXPANSIONS = new Map<string, string[]>()

const IMM = '`imm` goes from -2048 to 2047'
const RM = '`rm` is a rounding mode and may be left out; see [[rounding]]'
const SYNTAX: Record<Format, [operands: string, sample: string, limits?: string]> = {
  R: ['rd, rs1, rs2', 'a0, a1, a2'],
  I: ['rd, rs1, imm', 'a0, a1, 5', IMM],
  shift: ['rd, rs1, shamt', 'a0, a1, 5', '`shamt` goes from 0 to 31'],
  load: ['rd, imm(rs1)', 'a0, 8(a1)', IMM],
  S: ['rs2, imm(rs1)', 'a0, 8(a1)', IMM],
  B: ['rs1, rs2, label', 'a0, a1, 1b', 'label within -4096 to +4094 bytes; see [[branching]] for what happens beyond'],
  U: ['rd, imm', 'a0, 0x12345', '`imm` goes from 0 to `0xfffff`'],
  J: ['rd, label', 'a0, 1b', 'label within -1048576 to +1048574 bytes'],
  unary: ['rd, rs1', 'a0, a1'],
  round: ['frd, frs1, frs2, rm', 'fa0, fa1, fa2, rtz', RM],
  roundUnary: ['frd, frs1, rm', 'fa0, fa1, rtz', RM],
  R4: ['frd, frs1, frs2, frs3, rm', 'fa0, fa1, fa2, fa3, rtz', RM],
  csr: ['rd, csr, rs1', 'a0, fcsr, a1'],
  csrImm: ['rd, csr, uimm', 'a0, fcsr, 1', '`uimm` goes from 0 to 31'],
  fence: ['pred, succ', 'rw, w'],
  system: ['', ''],
  amo: ['rd, rs2, (rs1)', 'a0, a1, (a2)'],
  reserve: ['rd, (rs1)', 'a0, (a1)'],
}

type Extra = Partial<Pick<Article, 'notes' | 'see' | 'forms'>>
const entry = (names: string, title: string, about: string, forms: Form[], operation: string, example: string, since: string, { notes = [], see = [] }: Extra): Article => {
  const list = names.split(' ')
  return { id: list[0], names: list, title, about, forms, operation, example, notes, see, since, on: 'base', flags: '', show: '' }
}
/** An instruction of the CPU. `forms` adds to the usual syntax of its format. */
function real(op: string, title: string, about: string, operation: string, example: string, extra: Extra = {}): Article {
  const { format, extension } = ISA.get(op)!
  const [operands, sample, limits] = op === 'jalr' ? SYNTAX.load : SYNTAX[format]
  const label = format === 'B' || format === 'J' ? '1: ' : ''
  const forms: Form[] = [[`${op} ${operands}`.trim(), `${label}${op} ${sample}`.trim(), limits]]
  return entry(op, title, about, [...forms, ...(extra.forms ?? [])], operation, example, extension ? `${extension} extension` : 'RV32I base', extra)
}
/** Instructions of an extension that belong together. */
function group(names: string, title: string, about: string, operation: string, example: string, extra: Extra = {}): Article {
  const forms = names.split(' ').map((op): Form => {
    const { format, floats } = ISA.get(op)!
    let [operands, sample, limits] = SYNTAX[format]
    if (floats) {
      // Floating-point registers are called frd, frs1 and so on.
      const swap = (list: string, to: (x: string, float: boolean) => string) => list.split(', ').map((x, k) => (k > (format === 'load' || format === 'S' ? 0 : 2) || /^r(m|tz)$/.test(x) ? x : to(x, floats.includes(format === 'S' ? '2' : 'd12'[k])))).join(', ')
      operands = swap(operands, (x, float) => x.replace(/^f/, '').replace(/^/, float ? 'f' : ''))
      sample = swap(sample, (x, float) => x.replace(/^f/, '').replace(/^/, float ? 'f' : ''))
    }
    return [`${op} ${operands}`, `${op} ${sample}`, limits]
  })
  return entry(names, title, about, [...forms, ...(extra.forms ?? [])], operation, example, `${ISA.get(names.split(' ')[0])!.extension} extension`, extra)
}
/** Atomic instructions that belong together. The names with an ending belong to them, too. */
function atomic(names: string, title: string, about: string, operation: string, example: string, { notes = [], see = [] }: Extra): Article {
  const list = names.split(' ')
  const forms = list.map((op): Form => { const [operands, sample] = SYNTAX[ISA.get(op)!.format]; return [`${op} ${operands}`, `${op} ${sample}`, 'the name may end in `.aq`, `.rl` or `.aqrl`; see [[atomics]]'] })
  return entry(list.flatMap((op) => ORDERS.map((end) => op + end)).join(' '), title, about, forms, operation, example, 'A extension', { see, notes: [...notes, 'The address must be a multiple of 4 and has no offset. It must be in memory, not that of a device.'] })
}
/** Another way to write an instruction, with what it stands for. */
function short(syntax: string, sample: string, to: string[], limits?: string): Form {
  EXPANSIONS.set(syntax, to)
  return [syntax, sample, limits]
}
const pseudo = (names: string, title: string, about: string, forms: Form[], operation: string, example: string, extra: Extra = {}) => entry(names, title, about, forms, operation, example, 'Pseudo-instruction', extra)

const constant = (op: string, to: string) => `With a constant as the last operand, the assembler writes [[${to}]] for you: \`${op} a0, a1, 5\`.`
const loadLabel = (op: string) => short(`${op} rd, label`, `1: ${op} a0, 1b`, ['auipc rd, hi', `${op} rd, lo(rd)`], 'loads from a label anywhere; see [[immediates]]')
const storeLabel = (op: string) => short(`${op} rs2, label, rt`, `1: ${op} a0, 1b, t0`, ['auipc rt, hi', `${op} rs2, lo(rt)`], 'stores to a label anywhere; `rt` is a spare register, and is overwritten')
const DISTANCE = 'Only the low 5 bits of `rs2` count, so a distance of 32 shifts by 0, not by 32.'
const HALF = 'The address must be even, or the access faults here. See [[memory]].'
const WORD = 'The address must be a multiple of 4, or the access faults here. See [[memory]].'
const PAIR = 'For the whole 64-bit product, compute the high half first and use `mul` with the same operands right after it. Some CPUs then multiply only once.'

const ARITHMETIC: Article[] = [
  real('add', 'Add', 'Adds two registers.', 'rd = rs1 + rs2', 'li   a1, 40\nli   a2, 2\nadd  a0, a1, a2         # a0 = 42', {
    notes: ['The result wraps around at 32 bits, and nothing records that it did. [[comparing]] shows how to find a carry or an overflow.', 'The same instruction serves signed and unsigned numbers.', constant('add', 'addi')], see: ['addi', 'sub'],
  }),
  real('addi', 'Add immediate', 'Adds a constant to a register. It is the most common instruction in RISC-V programs: it also copies registers, loads small constants and moves the stack pointer.', 'rd = rs1 + sext(imm)', 'li   a1, 40\naddi a0, a1, 2          # a0 = 42\naddi a0, a0, -50        # a0 = -8', {
    notes: ['There is no `subi`. Add a negative constant instead.', 'For a constant that does not fit, use [[li]] and [[add]].', '[[mv]], [[nop]] and the short form of [[li]] are all `addi`.', '`imm` can also be the low part of an address, `%lo(label)`. See [[immediates]].'], see: ['add', 'li', 'mv'],
  }),
  real('sub', 'Subtract', 'Subtracts the second register from the first.', 'rd = rs1 - rs2', 'li   a1, 5\nli   a2, 8\nsub  a0, a1, a2         # a0 = -3', {
    notes: ['It takes registers only. To subtract a constant, use [[addi]] with a negative one.', 'To subtract from a constant, load the constant first. For 0, there is [[neg]].', 'There is no borrow flag. The subtraction of unsigned numbers borrows if `rs1` < `rs2`, which [[sltu]] tells.'], see: ['add', 'neg'],
  }),
  real('lui', 'Load upper immediate', 'Puts a 20-bit constant in the upper 20 bits of a register, and clears the lower 12.', 'rd = imm << 12', 'lui  a0, 0x12345        # a0 = 0x12345000\naddi a0, a0, 0x678      # a0 = 0x12345678', {
    notes: ['Followed by [[addi]], it builds any 32-bit constant. [[li]] does this for you, and corrects for the sign of the lower part. [[immediates]] explains how.', 'Followed by a load or store, it reaches any fixed address: `lui a1, %hi(x)` and `lw a0, %lo(x)(a1)`.'], see: ['auipc', 'li'],
  }),
  real('auipc', 'Add upper immediate to pc', 'Adds a constant for the upper 20 bits to the address of this instruction. With a second instruction for the lower 12 bits, it reaches any address relative to the program.', 'rd = pc + (imm << 12)', 'auipc a0, 0             # a0 = 0x00010000\nauipc a1, 1             # a1 = 0x00011004', {
    notes: ['`pc` is the address of the `auipc` itself, not of the next instruction.', '`auipc a0, 0` reads the program counter. No other instruction does so without jumping.', '[[la]] uses it to get the address of a label, and the loads and stores with a label use it too.', 'Addresses made this way stay right if program and data are moved together. Code like that is called position-independent.'], see: ['lui', 'la', 'jalr'],
  }),
]
const COMPARE: Article[] = [
  real('slt', 'Set if less than', 'Compares two signed numbers, and puts the answer in a register: 1 for yes, 0 for no.', 'rd = signed(rs1) < signed(rs2) ? 1 : 0', 'li   a1, -1\nli   a2, 1\nslt  a0, a1, a2         # a0 = 1\nsltu a3, a1, a2         # a3 = 0', {
    notes: ['RISC-V has no flags. This is how a comparison leaves a result that you can keep, add up or combine with [[and]] and [[or]].', 'If you only want to jump, use [[blt]] directly.', 'For "less than or equal", swap the operands and invert the answer: `slt a0, a2, a1` and `xori a0, a0, 1`.', constant('slt', 'slti')], see: ['sltu', 'slti', 'blt', 'sgt'],
  }),
  real('slti', 'Set if less than immediate', 'Compares a signed number with a constant, and sets `rd` to 1 if it is smaller, otherwise to 0.', 'rd = signed(rs1) < sext(imm) ? 1 : 0', 'li   a1, -20\nslti a0, a1, -10        # a0 = 1\nslti a2, a1, -20        # a2 = 0', {
    notes: ['For "at most n", compare with n + 1.', 'For "at least n", invert the answer with `xori a0, a0, 1`.'], see: ['slt', 'sltiu'],
  }),
  real('sltu', 'Set if less than, unsigned', 'Compares two unsigned numbers, and sets `rd` to 1 if the first is smaller, otherwise to 0.', 'rd = rs1 < rs2 ? 1 : 0        (unsigned)', '# add with carry: the sum wrapped if it is below an operand\nli   a1, 0xffffffff\nli   a2, 3\nadd  a0, a1, a2         # a0 = 2\nsltu a3, a0, a2         # a3 = 1', {
    notes: ['It takes the place of the carry flag, as in the example. [[comparing]] has more.', '`sltu rd, zero, rs` is 1 unless `rs` is 0. This is [[snez]].', constant('sltu', 'sltiu')], see: ['slt', 'sltiu', 'bltu', 'snez'],
  }),
  real('sltiu', 'Set if less than immediate, unsigned', 'Compares an unsigned number with a constant, and sets `rd` to 1 if it is smaller, otherwise to 0.', 'rd = rs1 < sext(imm) ? 1 : 0        (unsigned)', "# is the character a digit?\nli   a1, '7'\naddi a0, a1, -48        # a0 = 7\nsltiu a0, a0, 10        # a0 = 1", {
    notes: ['The constant is extended with its sign **first** and then taken as unsigned. So -1 stands for `0xffffffff`, and the constants reach 0 to 2047 and `0xfffff800` to `0xffffffff`.', 'After subtracting the lower limit, one unsigned comparison checks both ends of a range, as in the example: numbers below the limit wrap to very large ones.', '`sltiu rd, rs, 1` is 1 only if `rs` is 0. This is [[seqz]].'], see: ['sltu', 'slti', 'seqz'],
  }),
]
const LOGIC: Article[] = [
  real('and', 'Bitwise AND', 'Each result bit is 1 if both operands have a 1 there. It keeps the bits that a mask selects, and clears the others.', 'rd = rs1 & rs2', 'li   a1, 0x12345678\nli   a2, 0x00ffff00\nand  a0, a1, a2         # a0 = 0x00345600', {
    notes: ['To clear the bits of a mask instead, invert the mask with [[not]] first. The base set has no single instruction for it.', constant('and', 'andi')], see: ['andi', 'or', 'xor'],
  }),
  real('andi', 'Bitwise AND with immediate', 'Keeps the bits that are 1 in a constant, and clears the others.', 'rd = rs1 & sext(imm)', 'li   a1, 0x12345678\nandi a0, a1, 0xff       # a0 = 0x78\nandi a2, a1, -16        # a2 = 0x12345670', {
    notes: ['The sign of the constant is extended. A negative one therefore keeps all upper bits: `-16` clears just the lowest four, which rounds down to a multiple of 16.', 'For low masks of more than 11 bits, shift left and right again, as [[zext.h]] does.', '`andi rd, rs, 7` is the remainder of an unsigned division by 8. This works for every power of two.'], see: ['and', 'zext.b'],
  }),
  real('or', 'Bitwise OR', 'Each result bit is 1 if at least one operand has a 1 there. It sets bits, and joins fields that do not overlap.', 'rd = rs1 | rs2', 'li   a1, 0x12340000\nli   a2, 0x00005678\nor   a0, a1, a2         # a0 = 0x12345678', { notes: [constant('or', 'ori')], see: ['ori', 'and', 'xor'] }),
  real('ori', 'Bitwise OR with immediate', 'Sets the bits that are 1 in a constant.', 'rd = rs1 | sext(imm)', 'li   a1, 0x40\nori  a0, a1, 3          # a0 = 0x43\nori  a2, a1, -256       # a2 = 0xffffff40', {
    notes: ['The sign of the constant is extended, so a negative one sets all upper bits. For bit 11 alone, `0x800`, put the mask in a register.', '`ori` with `zero` as the destination does nothing. Later extensions use these encodings to prefetch data.'], see: ['or', 'andi'],
  }),
  real('xor', 'Bitwise exclusive OR', 'Each result bit is 1 if the operands differ there. It flips bits, and shows where two values differ.', 'rd = rs1 ^ rs2', 'li   a1, 0x0f0f\nli   a2, 0x00ff\nxor  a0, a1, a2         # a0 = 0x0ff0\nxor  a3, a1, a1         # a3 = 0', {
    notes: ['The result is 0 only if both are equal. With [[seqz]], that gives "set if equal", which RISC-V lacks.', 'The top bit of the result is 1 if the signs differ, which helps with signed division and with overflow.', 'Unlike on some CPUs, nobody clears registers with `xor`: `li a0, 0` is just as short.', constant('xor', 'xori')], see: ['xori', 'seqz'],
  }),
  real('xori', 'Bitwise exclusive OR with immediate', 'Flips the bits that are 1 in a constant.', 'rd = rs1 ^ sext(imm)', 'li   a1, 1\nxori a0, a1, 1          # a0 = 0\nxori a0, a0, 1          # a0 = 1\nxori a2, a1, -1         # a2 = 0xfffffffe', {
    notes: ['`xori rd, rs, 1` turns 1 into 0 and 0 into 1. That inverts the answer of [[slt]] or [[seqz]].', 'With -1 it flips all bits. This is [[not]].'], see: ['xor', 'not'],
  }),
]
const SHIFTS: Article[] = [
  real('sll', 'Shift left logical', 'Moves all bits to the left by a distance in a register. Zeros come in at the bottom.', 'rd = rs1 << (rs2 & 31)', 'li   a1, 1\nli   a2, 5\nsll  a0, a1, a2         # a0 = 32', { notes: [DISTANCE, 'Shifting 1 makes a mask for one bit, as in the example.', constant('sll', 'slli')], see: ['slli', 'srl', 'sra'] }),
  real('slli', 'Shift left logical by immediate', 'Moves all bits to the left by a constant distance. Zeros come in at the bottom. Each place doubles the number.', 'rd = rs1 << shamt', 'li   a1, 5\nslli a0, a1, 3          # a0 = 40', {
    notes: ['Its main use is indexing: `slli t0, a1, 2` turns the index of a word into a distance in bytes. See [[memory]].', 'No instruction of the base set shifts and adds at once. Two are needed.', 'Between a left shift by n and a right shift by m, only a field of 32 - n bits is left. [[idioms]] shows how to unpack fields this way.'], see: ['sll', 'srli', 'srai'],
  }),
  real('srl', 'Shift right logical', 'Moves all bits to the right by a distance in a register. Zeros come in at the top.', 'rd = rs1 >> (rs2 & 31)        (unsigned)', 'li   a1, 0x80000000\nli   a2, 4\nsrl  a0, a1, a2         # a0 = 0x08000000', { notes: [DISTANCE, 'For signed numbers, use [[sra]].', constant('srl', 'srli')], see: ['srli', 'sra', 'sll'] }),
  real('srli', 'Shift right logical by immediate', 'Moves all bits to the right by a constant distance. Zeros come in at the top. It divides an unsigned number by a power of two, rounding down.', 'rd = rs1 >> shamt        (unsigned)', 'li   a1, 0x12345678\nsrli a0, a1, 24         # a0 = 0x12\nsrli a2, a1, 31         # a2 = 0', {
    notes: ['A distance of 31 leaves only the sign bit: 1 for negative numbers, otherwise 0.', 'Its encoding differs from [[srai]] in a single bit, number 30.'], see: ['srl', 'srai', 'slli'],
  }),
  real('sra', 'Shift right arithmetic', 'Moves all bits to the right by a distance in a register. Copies of the sign bit come in at the top, so negative numbers stay negative.', 'rd = signed(rs1) >> (rs2 & 31)', 'li   a1, -64\nli   a2, 3\nsra  a0, a1, a2         # a0 = -8', { notes: [DISTANCE, constant('sra', 'srai')], see: ['srai', 'srl', 'sll'] }),
  real('srai', 'Shift right arithmetic by immediate', 'Moves all bits to the right by a constant distance. Copies of the sign bit come in at the top.', 'rd = signed(rs1) >> shamt', 'li   a1, -7\nsrai a0, a1, 1          # a0 = -4\nsrai a2, a1, 31         # a2 = -1', {
    notes: ['It rounds down, while [[div]] rounds toward zero: -7 shifted by one place is -4, but -7 / 2 is -3. [[multiply-divide]] shows how to correct this.', 'A distance of 31 gives -1 for negative numbers and 0 for others. This is a mask, useful for code without branches.'], see: ['sra', 'srli', 'sext.b'],
  }),
]
const data = '\nret\n.data\nx: '
const LOADS: Article[] = [
  real('lw', 'Load word', 'Loads 32 bits from memory.', 'rd = mem32[rs1 + sext(imm)]', `la   a1, x\nlw   a0, 0(a1)          # a0 = 10\nlw   a2, 4(a1)          # a2 = 20\nlw   a3, x              # a3 = 10${data}.word 10, 20`, {
    forms: [loadLabel('lw')], notes: [WORD, 'This is the only kind of address there is: a register plus a constant. For an index in a register, add it first. See [[memory]].', 'Parentheses matter: `0(a1)` is memory at the address in `a1`, and `a1` is the register itself.'], see: ['sw', 'lh', 'lb', 'la'],
  }),
  real('lh', 'Load halfword', 'Loads 16 bits as a signed number, and extends the sign to 32 bits.', 'rd = sext(mem16[rs1 + sext(imm)])', `la   a1, x\nlh   a0, 0(a1)          # a0 = -2\nlhu  a2, 0(a1)          # a2 = 0xfffe${data}.half -2`, { forms: [loadLabel('lh')], notes: [HALF], see: ['lhu', 'sh', 'lw'] }),
  real('lhu', 'Load halfword unsigned', 'Loads 16 bits as an unsigned number: the upper 16 bits of the register become 0.', 'rd = mem16[rs1 + sext(imm)]', `la   a1, x\nlhu  a0, 2(a1)          # a0 = 65535\nlh   a2, 2(a1)          # a2 = -1${data}.half 1, 65535`, { forms: [loadLabel('lhu')], notes: [HALF], see: ['lh', 'sh'] }),
  real('lb', 'Load byte', 'Loads 8 bits as a signed number, and extends the sign to 32 bits.', 'rd = sext(mem8[rs1 + sext(imm)])', `la   a1, x\nlb   a0, 1(a1)          # a0 = -3\nlbu  a2, 1(a1)          # a2 = 253${data}.byte 100, -3`, { forms: [loadLabel('lb')], notes: ['Any address will do: a byte is always aligned.', 'For characters use [[lbu]], or codes above 127 become negative. In C, `char` is unsigned on RISC-V.'], see: ['lbu', 'sb', 'lw'] }),
  real('lbu', 'Load byte unsigned', 'Loads 8 bits as an unsigned number: the upper 24 bits of the register become 0. This is the instruction for text.', 'rd = mem8[rs1 + sext(imm)]', `# length of a string\nla   a1, x\n1:\nlbu  t0, 0(a1)\naddi a1, a1, 1\nbnez t0, 1b\nla   a2, x\nsub  a0, a1, a2\naddi a0, a0, -1         # a0 = 5${data}.asciz "hello"`, { forms: [loadLabel('lbu')], notes: ['Any address will do: a byte is always aligned.', 'No load moves its pointer on. That takes an [[addi]], as in the example.'], see: ['lb', 'sb'] }),
]
const STORES: Article[] = [
  real('sw', 'Store word', 'Stores a register in memory.', 'mem32[rs1 + sext(imm)] = rs2', `li   a0, 7\nla   a1, x\nsw   a0, 4(a1)\nlw   a2, 4(a1)          # a2 = 7\nsw   a0, x, t0\nlw   a3, 0(a1)          # a3 = 7${data}.word 0, 0`, {
    forms: [storeLabel('sw')], notes: [WORD, 'The register that is stored comes **first** in the syntax, although the data goes the other way.', 'To save registers on the stack, move `sp` once and then store them one by one. There is no push. See [[calls]].'], see: ['lw', 'sh', 'sb'],
  }),
  real('sh', 'Store halfword', 'Stores the low 16 bits of a register in memory. The upper bits are ignored.', 'mem16[rs1 + sext(imm)] = rs2[15:0]', `li   a0, 0x12345678\nla   a1, x\nsh   a0, 2(a1)\nlw   a2, 0(a1)          # a2 = 0x56780000${data}.word 0`, { forms: [storeLabel('sh')], notes: [HALF, 'Signed and unsigned numbers are stored alike, so there is no `shu`.'], see: ['lh', 'lhu', 'sw'] }),
  real('sb', 'Store byte', 'Stores the low 8 bits of a register in memory. The upper bits are ignored.', 'mem8[rs1 + sext(imm)] = rs2[7:0]', `li   a0, 0xab\nla   a1, x\nsb   a0, 1(a1)\nlw   a2, 0(a1)          # a2 = 0x1111ab11${data}.word 0x11111111`, { forms: [storeLabel('sb')], notes: ['Any address will do: a byte is always aligned.', 'The example shows the [[memory|little-endian]] order: the byte at offset 1 is bits 8 to 15 of the word.'], see: ['lb', 'lbu', 'sw'] }),
]
const FAR = 'If the label is out of reach, the assembler writes the opposite branch over a [[jal]] instead. See [[branching]].'
const BRANCHES: Article[] = [
  real('beq', 'Branch if equal', 'Jumps to a label if two registers are equal.', 'if (rs1 == rs2) pc = pc + sext(offset)', 'li   a0, 0\nli   a1, 5\nli   a2, 5\nbeq  a1, a2, 1f\nli   a0, 1              # skipped\n1:\naddi a0, a0, 10         # a0 = 10', { notes: [FAR, 'Both operands are registers. To compare with a constant other than 0, load it first with [[li]].', 'With `zero` it is written [[beqz]].'], see: ['bne', 'beqz'] }),
  real('bne', 'Branch if not equal', 'Jumps to a label if two registers differ. Most loops end with it.', 'if (rs1 != rs2) pc = pc + sext(offset)', '# 1 + 2 + ... + 10\nli   a0, 0\nli   t0, 0\nli   t1, 10\n1:\naddi t0, t0, 1\nadd  a0, a0, t0\nbne  t0, t1, 1b\nmv   a1, a0             # a1 = 55', { notes: [FAR, 'With `zero` it is written [[bnez]].'], see: ['beq', 'bnez'] }),
  real('blt', 'Branch if less than', 'Jumps to a label if the first number is less than the second. Both are signed.', 'if (signed(rs1) < signed(rs2)) pc = pc + sext(offset)', '# the larger of two numbers\nli   a0, -7\nli   a1, 3\nblt  a1, a0, 1f\nmv   a0, a1             # a0 = 3\n1:', { notes: [FAR, 'For "greater than", swap the operands. [[bgt]] does this for you.', 'For addresses and sizes, use [[bltu]].'], see: ['bge', 'bltu', 'bgt', 'slt'] }),
  real('bge', 'Branch if greater or equal', 'Jumps to a label if the first number is at least the second. Both are signed.', 'if (signed(rs1) >= signed(rs2)) pc = pc + sext(offset)', '# absolute value\nli   a0, -12\nbge  a0, zero, 1f\nneg  a0, a0             # a0 = 12\n1:', { notes: [FAR, 'It is the exact opposite of [[blt]].', 'For "less or equal", swap the operands. [[ble]] does this for you.'], see: ['blt', 'bgeu', 'ble'] }),
  real('bltu', 'Branch if less than, unsigned', 'Jumps to a label if the first number is less than the second. Both are unsigned, as addresses and sizes are.', 'if (rs1 < rs2) pc = pc + sext(offset)        (unsigned)', `# sum of an array, up to an end address\nla   a1, x\naddi a2, a1, 12\nli   a0, 0\n1:\nlw   t0, 0(a1)\nadd  a0, a0, t0\naddi a1, a1, 4\nbltu a1, a2, 1b\nmv   a1, a0             # a1 = 60${data}.word 10, 20, 30`, { notes: [FAR, 'To an unsigned comparison, -1 is the largest number of all.'], see: ['bgeu', 'blt', 'sltu'] }),
  real('bgeu', 'Branch if greater or equal, unsigned', 'Jumps to a label if the first number is at least the second. Both are unsigned.', 'if (rs1 >= rs2) pc = pc + sext(offset)        (unsigned)', '# an index check: catches negative numbers too\nli   a0, 0\nli   a1, -1\nli   a2, 10\nbgeu a1, a2, 1f\nli   a0, 1              # skipped\n1:\nmv   a3, a0             # a3 = 0', { notes: [FAR, 'One `bgeu` checks an index at both ends: a negative index counts as a very large number.'], see: ['bltu', 'bge', 'bgtu'] }),
]
const JUMPS: Article[] = [
  real('jal', 'Jump and link', 'Jumps to a label, and puts the address of the next instruction in `rd`. With `ra`, this is a function call.', 'rd = pc + 4\npc = pc + sext(offset)', 'li   a0, 5\njal  ra, double\nmv   a1, a0             # a1 = 10\nli   a7, 10\necall\n\ndouble:\nadd  a0, a0, a0\nret', {
    forms: [short('jal label', '1: jal 1b', ['jal ra, label'])], notes: ['With `zero` as `rd`, the return address is thrown away, and it is a plain jump: [[j]].', 'By convention, only `ra` (x1) and `t0` (x5) hold return addresses. Many CPUs use this to predict returns.', 'It overwrites `ra`. A function that calls others must save it first. See [[calls]].'], see: ['jalr', 'call', 'j', 'ret'],
  }),
  real('jalr', 'Jump and link register', 'Jumps to an address in a register plus a constant, and puts the address of the next instruction in `rd`. It returns from functions, and calls through pointers.', 't = pc + 4\npc = (rs1 + sext(imm)) & ~1\nrd = t', 'li   a0, 5\nla   t1, double\njalr ra, 0(t1)\nmv   a1, a0             # a1 = 10\nli   a7, 10\necall\n\ndouble:\nadd  a0, a0, a0\nret', {
    forms: [short('jalr rs1', 'jalr t1', ['jalr ra, 0(rs1)']), short('jalr rd, rs1, imm', 'jalr a0, a1, 8', ['jalr rd, imm(rs1)'], IMM)],
    notes: ['`rd` and `rs1` may be the same register: the address is read first.', 'Bit 0 of the sum is cleared. If bit 1 is set, the jump faults, unless the program uses [[compressed|compressed instructions]].', 'After an [[auipc]] it reaches any address, which [[jal]] cannot.', 'The offset is **not** relative to this instruction, unlike in `jal`.'], see: ['jal', 'jr', 'ret', 'call'],
  }),
]
const MULTIPLY: Article[] = [
  real('mul', 'Multiply', 'Multiplies two registers, and keeps the low 32 bits of the product.', 'rd = (rs1 * rs2)[31:0]', 'li   a1, -6\nli   a2, 7\nmul  a0, a1, a2         # a0 = -42', { notes: ['The low half is the same for signed and unsigned numbers, so one instruction serves both.', 'It has no form with a constant. For powers of two, use [[slli]].', PAIR], see: ['mulh', 'mulhu', 'mulhsu'] }),
  real('mulh', 'Multiply high, signed', 'Multiplies two signed numbers, and keeps the high 32 bits of the 64-bit product.', 'rd = (signed(rs1) * signed(rs2))[63:32]', 'li   a1, -100000\nli   a2, 100000\nmulh a0, a1, a2         # a0 = -3\nmul  a3, a1, a2         # a3 = 0xabf41c00', { notes: [PAIR, 'The product fits into 32 bits if the high half is just copies of the sign of the low half: `srai t0, a3, 31` equals it.'], see: ['mul', 'mulhu', 'mulhsu'] }),
  real('mulhu', 'Multiply high, unsigned', 'Multiplies two unsigned numbers, and keeps the high 32 bits of the 64-bit product.', 'rd = (rs1 * rs2)[63:32]        (unsigned)', '# 1234 / 10, by multiplying with 2^35 / 10\nli   a1, 1234\nli   a2, 0xcccccccd\nmulhu a0, a1, a2\nsrli a0, a0, 3          # a0 = 123', { notes: [PAIR, 'Compilers use it to divide by constants, as in the example. See [[multiply-divide]].'], see: ['mul', 'mulh', 'mulhsu'] }),
  real('mulhsu', 'Multiply high, signed by unsigned', 'Multiplies a signed number by an unsigned one, and keeps the high 32 bits of the 64-bit product.', 'rd = (signed(rs1) * unsigned(rs2))[63:32]', 'li   a1, -1\nli   a2, 0xffffffff\nmulhsu a0, a1, a2       # a0 = -1\nmulhu a3, a1, a2        # a3 = 0xfffffffe\nmulh a4, a1, a2         # a4 = 0', { notes: ['The first operand is the signed one.', 'It is needed for signed numbers of more than 32 bits: only their top word has a sign, and the words below are unsigned.'], see: ['mul', 'mulh', 'mulhu'] }),
]
const DIVIDE: Article[] = [
  real('div', 'Divide, signed', 'Divides signed numbers, and rounds the quotient toward zero.', 'rd = rs2 == 0 ? -1 : trunc(signed(rs1) / signed(rs2))', 'li   a1, -7\nli   a2, 2\ndiv  a0, a1, a2         # a0 = -3\ndiv  a3, a1, zero       # a3 = -1', { notes: ['Dividing by zero does not fault. It gives -1. If that matters, test the divisor.', 'The most negative number divided by -1 does not fit. The result is the most negative number again.', 'If you need the remainder too, use [[rem]] with the same operands right after it. Some CPUs then divide only once.', 'Division takes much longer than any other calculation, often dozens of cycles.'], see: ['divu', 'rem', 'srai'] }),
  real('divu', 'Divide, unsigned', 'Divides unsigned numbers, and rounds the quotient down.', 'rd = rs2 == 0 ? 0xffffffff : floor(rs1 / rs2)', 'li   a1, 4000000000\nli   a2, 1000\ndivu a0, a1, a2         # a0 = 4000000\ndivu a3, a1, zero       # a3 = 0xffffffff', { notes: ['Dividing by zero does not fault. It gives the largest number.', 'For powers of two, [[srli]] is much faster.', 'If you need the remainder too, use [[remu]] with the same operands right after it.'], see: ['div', 'remu', 'srli'] }),
  real('rem', 'Remainder, signed', 'Gives the remainder of a signed division. It has the sign of the dividend, `rs1`.', 'rd = rs2 == 0 ? rs1 : rs1 - rs2 * trunc(rs1 / rs2)', 'li   a1, -7\nli   a2, 2\nrem  a0, a1, a2         # a0 = -1\nrem  a3, a1, zero       # a3 = -7', { notes: ['It matches `%` in C: -7 % 2 is -1, and 7 % -2 is 1.', 'The remainder by zero is the dividend. For the most negative number and -1 it is 0.', 'To test for odd numbers, do not compare the remainder with 1, which fails for negative ones. Use `andi a0, a1, 1`.'], see: ['remu', 'div'] }),
  real('remu', 'Remainder, unsigned', 'Gives the remainder of an unsigned division.', 'rd = rs2 == 0 ? rs1 : rs1 mod rs2', '# last decimal digit\nli   a1, 1234\nli   a2, 10\nremu a0, a1, a2         # a0 = 4', { notes: ['The remainder by zero is the dividend.', 'For powers of two, [[andi]] is much faster.'], see: ['rem', 'divu'] }),
]
const SYSTEM: Article[] = [
  real('ecall', 'Environment call', 'Asks the system below the program for a service. What that is depends on the system: an operating system, a debugger, or here the simulator.', 'call the environment', 'li   a0, 42\nli   a7, 1              # service 1: print an integer\necall', {
    notes: ['The instruction has no operands. By convention, the number of the service is in `a7` and its arguments are in `a0` and up. [[services]] lists those of this simulator.', 'On a real CPU it causes a trap, and the handler of the system takes over. A program can be that system: once it has set `mtvec`, its own handler gets every `ecall`. See [[traps]].', 'Old texts call it `scall`.'], see: ['ebreak', 'mret'],
  }),
  real('ebreak', 'Environment break', 'Hands control to a debugger. Here it pauses the program, and Run or Step continues.', 'stop for the debugger', '', {
    notes: ['Debuggers put it in place of an instruction to make a breakpoint.', 'If the program has a trap handler, that gets it, with 3 in `mcause`. `mepc` is then the address of the `ebreak` itself. See [[traps]].', 'With `slli zero, zero, 0x1f` before it and `srai zero, zero, 7` after it, it is a **semihosting** call, which asks a debugger or an emulator such as QEMU for input or output. The simulator supports characters, strings and exit. See [[services]].', 'Old texts call it `sbreak`.'], see: ['ecall', 'unimp'],
  }),
  real('fence', 'Memory ordering fence', 'Makes memory accesses before it visible to other cores and devices before those that come after it.', 'accesses in pred, before  ->  accesses in succ, after', '# hand over data to another core\nla   a1, x\nli   a0, 42\nsw   a0, 0(a1)          # first the data\nfence rw, w\nli   a2, 1\nsw   a2, 4(a1)          # then the flag\nret\n.data\nx: .word 0, 0', {
    forms: [short('fence', 'fence', ['fence iorw, iorw'])], notes: ['`pred` and `succ` are sets of letters in this order: `i` device input, `o` device output, `r` memory reads, `w` memory writes.', '`fence rw, w` before a store releases data to others, and `fence r, rw` after a load acquires it.', 'A single core always sees its own accesses in order, so ordinary code needs no fence. In this simulator it has no effect.', 'It only orders accesses. To change memory in one step, use [[amoadd.w]] and its relatives; see [[atomics]].', '`fence.i`, for programs that change their own code, belongs to the Zifencei extension and is not supported here.'], see: ['sw', 'lw', 'amoswap.w'],
  }),
  pseudo('unimp', 'Unimplemented', 'Stops the program with an illegal instruction. It marks places that must never be reached.', [short('unimp', 'unimp', ['csrrw zero, cycle, zero'])], 'raise an illegal instruction exception', '', { notes: ['The machine code is `0xc0001073`, an attempt to write a counter that is read-only. So it is illegal on every RISC-V CPU.', 'After `.option rvc`, it is `0x0000`, which takes 2 bytes and is illegal too.', 'Compilers place it after calls that do not return.'], see: ['ebreak'] }),
]
const ONE_STEP = 'No other core and no interrupt can get in between the load and the store.'
const ATOMIC: Article[] = [
  atomic('lr.w', 'Load and reserve', 'Loads a word and **reserves** it. A following [[sc.w]] stores only if nobody has written there since.', 'rd = mem[rs1]\nreserve the word at rs1', '# add 5 to x in one step\nla   a1, x\n1:\nlr.w a0, (a1)           # a0 = 10\naddi a0, a0, 5\nsc.w a2, a0, (a1)       # a2 = 0\nbnez a2, 1b             # somebody was faster\nlw   a3, x              # a3 = 15\nret\n.data\nx: .word 10', {
    notes: ['There is only one reservation. The next `lr.w` replaces it.', 'Keep the way to [[sc.w]] short: at most 16 instructions together, with no other loads and stores, no loop and no [[ecall]]. Only then does the CPU promise that trying again succeeds at some point.', 'For adding, exchanging and the like, one instruction such as [[amoadd.w]] does the whole job.'], see: ['sc.w', 'amoadd.w', 'lw'] }),
  atomic('sc.w', 'Store if still reserved', 'Stores a word if the reservation of [[lr.w]] still holds, and tells whether it did: `rd` is 0 for success, and not 0 if nothing was stored.', 'if reserved(rs1): mem[rs1] = rs2;  rd = 0\nelse: rd = 1\nend the reservation', '# compare and swap: store 9 if x is 7\nla   a1, x\nli   a2, 7\nli   a3, 9\n1:\nlr.w a0, (a1)           # a0 = 7\nbne  a0, a2, 2f\nsc.w t0, a3, (a1)       # t0 = 0\nbnez t0, 1b\n2:\nlw   a4, x              # a4 = 9\nsc.w a5, a2, (a1)       # a5 = 1\nret\n.data\nx: .word 7', {
    notes: ['0 means success, so the loop goes back with [[bnez]]. Go back to the [[lr.w]], since the value may be a new one.', 'It always ends the reservation. A second `sc.w` without another [[lr.w]] fails, as at the end of the example.', 'A CPU may let it fail without any reason. So always have a loop, or treat a failure as "somebody was faster".', 'In the simulator, a trap, [[mret]] and any store to the reserved word end the reservation.'], see: ['lr.w', 'amoswap.w', 'sw'] }),
  atomic('amoswap.w', 'Atomic swap', 'Stores a register in memory and loads what was there, in one step.', 'old = mem[rs1]\nmem[rs1] = rs2\nrd = old', '# take a lock: 0 means that it was free\nla   a1, lock\nli   a2, 1\namoswap.w.aq a0, a2, (a1)       # a0 = 0\namoswap.w.aq a3, a2, (a1)       # a3 = 1\namoswap.w.rl zero, zero, (a1)\nlw   a4, lock           # a4 = 0\nret\n.data\nlock: .word 0', {
    notes: [ONE_STEP, 'With `zero` as `rs2`, it takes a value and leaves 0 behind, for example to collect events that an interrupt handler has noted.', 'With `zero` as `rd`, it only stores. With `.rl`, that gives back a lock.'], see: ['lr.w', 'amoor.w', 'fence'] }),
  atomic('amoadd.w', 'Atomic add', 'Adds a register to a word in memory in one step, and loads the old value.', 'old = mem[rs1]\nmem[rs1] = old + rs2\nrd = old', '# give out numbers: each caller gets another one\nla   a1, x\nli   a2, 1\namoadd.w a0, a2, (a1)   # a0 = 10\namoadd.w a3, a2, (a1)   # a3 = 11\nlw   a4, x              # a4 = 12\nret\n.data\nx: .word 10', {
    notes: [ONE_STEP, 'To subtract, add the negative number.', 'If you do not need the old value, use `zero` as `rd`.'], see: ['lr.w', 'amoswap.w', 'add'] }),
  atomic('amoand.w amoor.w amoxor.w', 'Atomic logic', 'Combines a word in memory with a register, bit by bit, in one step, and loads the old value.', 'old = mem[rs1]\nmem[rs1] = old & rs2        amoand.w\nmem[rs1] = old | rs2        amoor.w\nmem[rs1] = old ^ rs2        amoxor.w\nrd = old', 'la   a1, flags\nli   a2, 0b0110\namoor.w a0, a2, (a1)    # a0 = 0b0011\namoxor.w a3, a2, (a1)   # a3 = 0b0111\namoand.w a4, a2, (a1)   # a4 = 0b0001\nlw   a5, flags          # a5 = 0\nret\n.data\nflags: .word 0b0011', {
    notes: [ONE_STEP, '`amoor.w` sets the bits that are 1 in the register, and `amoxor.w` flips them. `amoand.w` clears those that are 0, so invert a mask with [[not]] first.', 'The old value tells whether a bit was set before. So several cores can agree on who set it first.'], see: ['amoswap.w', 'and', 'or', 'xor'] }),
  atomic('amomin.w amomax.w amominu.w amomaxu.w', 'Atomic minimum and maximum', 'Keeps the smaller or larger of a word in memory and a register, in one step, and loads the old value. The names with `u` compare unsigned numbers.', 'old = mem[rs1]\nmem[rs1] = min(old, rs2)        amomin.w, amominu.w\nmem[rs1] = max(old, rs2)        amomax.w, amomaxu.w\nrd = old', '# keep the highest and the lowest temperature\nla   a1, range\nli   a2, -4\namomin.w a0, a2, (a1)   # a0 = 12\naddi a1, a1, 4\namomax.w a3, a2, (a1)   # a3 = 25\nlw   a4, -4(a1)         # a4 = -4\nlw   a5, 0(a1)          # a5 = 25\nret\n.data\nrange: .word 12, 25', {
    notes: [ONE_STEP, 'To see whether the register was a new record, compare it with the old value.', 'If the register holds -1, `amomaxu.w` always stores it, because -1 is the largest unsigned number.'], see: ['amoadd.w', 'min', 'max'] }),
]
const MACHINE: Article[] = [
  entry('mret', 'Return from a trap', 'Ends a trap handler. The program goes on at the address in `mepc`, in the mode that it had before the trap.', [['mret', 'mret', undefined]], 'pc = mepc\nmode = mstatus.MPP;  mstatus.MPP = user\nmstatus.MIE = mstatus.MPIE;  mstatus.MPIE = 1', '# go down to user mode\nli   t0, -1\ncsrw pmpaddr0, t0\nli   t0, 0x1f\ncsrw pmpcfg0, t0        # it may use all memory\nla   t0, user\ncsrw mepc, t0\nmret\nuser:\nli   a0, 7              # a0 = 7\nli   a7, 10\necall', 'Machine mode', {
    notes: ['Works only in machine mode. In user mode it is an illegal instruction.', 'It is also the way to start a program in user mode, before any trap has happened: `MPP` in `mstatus` is 0 at the start, which means user mode.', 'It does not add 4 to `mepc`. After an [[ecall]], the handler must do that, or the `ecall` runs again.', 'Going to user mode needs an entry of the [[memory-protection]] that allows the code there.'], see: ['ecall', 'wfi', 'csrw'] }),
  entry('wfi', 'Wait for an interrupt', 'Lets the CPU sleep until an interrupt comes that `mie` allows.', [['wfi', 'wfi', undefined]], 'sleep until (mip & mie) != 0', '# sleep until the timer fires\nli   t0, 0x2004000      # mtimecmp\nli   t1, 5000\nsw   zero, 4(t0)\nsw   t1, 0(t0)\nli   t0, 0x80\ncsrw mie, t0            # the timer may interrupt\nwfi\ncsrr a0, mip            # a0 = 0x80', 'Machine mode', {
    notes: ['It also ends for an interrupt that `MIE` in `mstatus` holds back, as in the example. The program then just goes on. So one can check for work and sleep without missing anything; [[interrupts]] shows how.', 'The simulator does not really wait, but skips ahead to the time of the timer. If only input can wake the program, it waits until you type something. If no interrupt can come, it stops.', 'A CPU may do nothing at all here and go on at once. So put it in a loop that checks what you wait for.'], see: ['mret', 'fence'] }),
]
const VALUES: Article[] = [
  pseudo('li', 'Load immediate', 'Puts any 32-bit constant in a register, with one or two instructions.', [
    short('li rd, small', 'li a0, 100', ['addi rd, zero, imm'], 'for -2048 to 2047'),
    short('li rd, page', 'li a0, 0x12345000', ['lui rd, imm'], 'for constants whose low 12 bits are 0'),
    short('li rd, constant', 'li a0, 0x12345678', ['lui rd, hi', 'addi rd, rd, lo'], 'for all others'),
  ], 'rd = constant', 'li   a0, -5             # a0 = -5\nli   a1, 0x12345678     # a1 = 0x12345678\nli   a2, 0xffffffff     # a2 = -1', { notes: ['Constants from -2147483648 to 4294967295 are accepted. The upper half of that range is the same bits as the negative numbers.', 'It is for numbers. For the address of a label, use [[la]].', '[[immediates]] explains why the upper part is sometimes one higher than you expect.'], see: ['la', 'lui', 'addi'] }),
  pseudo('la lla', 'Load address', 'Puts the address of a label in a register.', [
    short('la rd, label', '1: la a0, 1b', ['auipc rd, hi', 'addi rd, rd, lo']), short('lla rd, label', '1: lla a0, 1b', ['auipc rd, hi', 'addi rd, rd, lo']),
  ], 'rd = address of label', 'la   a0, x              # a0 = 0x20000000\nlw   a1, 0(a0)          # a1 = 5\nret\n.data\nx: .word 5', { notes: ['It gives the address, not what is stored there. To load the value, use [[lw]], also directly with the label.', 'The two are the same here. In position-independent code for shared libraries, `la` loads the address from a table, and `lla` ("local") always computes it.'], see: ['li', 'auipc', 'lw'] }),
  pseudo('mv move', 'Copy a register', 'Copies one register to another.', [short('mv rd, rs', 'mv a0, a1', ['addi rd, rs, 0']), short('move rd, rs', 'move a0, a1', ['addi rd, rs, 0'])], 'rd = rs', 'li   a1, 42\nmv   a0, a1             # a0 = 42', { notes: ['`mv` is the usual name. GNU `as` accepts `move` too.'], see: ['addi', 'li'] }),
  pseudo('not', 'Invert all bits', 'Turns every 0 into 1 and every 1 into 0.', [short('not rd, rs', 'not a0, a1', ['xori rd, rs, -1'])], 'rd = ~rs', 'li   a1, 0x0f\nnot  a0, a1             # a0 = 0xfffffff0', { notes: ['For "not" in the sense of true and false, use [[seqz]].'], see: ['xori', 'neg'] }),
  pseudo('neg', 'Negate', 'Changes the sign of a number.', [short('neg rd, rs', 'neg a0, a1', ['sub rd, zero, rs'])], 'rd = -rs', 'li   a1, 5\nneg  a0, a1             # a0 = -5\nneg  a0, a0             # a0 = 5', { notes: ['The most negative number, -2147483648, has no positive partner and stays as it is.'], see: ['sub', 'not'] }),
  pseudo('sext.b sext.h', 'Sign-extend a byte or halfword', 'Takes the low 8 or 16 bits of a register as a signed number, and extends it to 32 bits.', [
    short('sext.b rd, rs', 'sext.b a0, a1', ['slli rd, rs, 24', 'srai rd, rd, 24']), short('sext.h rd, rs', 'sext.h a0, a1', ['slli rd, rs, 16', 'srai rd, rd, 16']),
  ], 'rd = sext(rs[7:0])        sext.b\nrd = sext(rs[15:0])       sext.h', 'li   a1, 0x12fe\nsext.b a0, a1           # a0 = -2\nsext.h a2, a1           # a2 = 0x12fe', { notes: ['When the number comes from memory, [[lb]] and [[lh]] do this while loading.', 'After `.option arch, +zbb`, each is a single real instruction. See [[bit-manipulation]].'], see: ['zext.b', 'lb', 'lh', 'srai'] }),
  pseudo('zext.b zext.h', 'Zero-extend a byte or halfword', 'Keeps the low 8 or 16 bits of a register, and clears the others.', [
    short('zext.b rd, rs', 'zext.b a0, a1', ['andi rd, rs, 255']), short('zext.h rd, rs', 'zext.h a0, a1', ['slli rd, rs, 16', 'srli rd, rd, 16']),
  ], 'rd = rs & 0xff            zext.b\nrd = rs & 0xffff          zext.h', 'li   a1, 0x123456fe\nzext.b a0, a1           # a0 = 0xfe\nzext.h a2, a1           # a2 = 0x56fe', { notes: ['The mask `0xffff` does not fit into [[andi]], so `zext.h` takes two shifts. After `.option arch, +zbb`, it is a single real instruction; see [[bit-manipulation]].', 'When the number comes from memory, [[lbu]] and [[lhu]] do this while loading.'], see: ['sext.b', 'andi', 'lbu', 'lhu'] }),
  pseudo('nop', 'No operation', 'Does nothing. It fills space.', [short('nop', 'nop', ['addi zero, zero, 0'])], 'nothing', '', { notes: ['Every calculation with `zero` as its destination does nothing too, but this one is the official way.', 'The assembler uses it to fill gaps in code that `.align` makes.'], see: ['addi', 'unimp'] }),
]
const SETS: Article[] = [
  pseudo('seqz snez', 'Set if zero, or not zero', 'Tests a register for zero, and puts the answer in another: 1 for yes, 0 for no.', [
    short('seqz rd, rs', 'seqz a0, a1', ['sltiu rd, rs, 1']), short('snez rd, rs', 'snez a0, a1', ['sltu rd, zero, rs']),
  ], 'rd = rs == 0 ? 1 : 0        seqz\nrd = rs != 0 ? 1 : 0        snez', '# are a1 and a2 equal?\nli   a1, 9\nli   a2, 9\nxor  a0, a1, a2\nseqz a0, a0             # a0 = 1', { notes: ['`seqz` works because 0 is the only unsigned number below 1.', 'After [[xor]] or [[sub]], they say whether two registers are equal, or not equal.'], see: ['sltiu', 'sltu', 'beqz', 'sltz'] }),
  pseudo('sltz sgtz', 'Set if negative, or positive', 'Compares a signed number with zero, and puts the answer in another register: 1 for yes, 0 for no.', [
    short('sltz rd, rs', 'sltz a0, a1', ['slt rd, rs, zero']), short('sgtz rd, rs', 'sgtz a0, a1', ['slt rd, zero, rs']),
  ], 'rd = signed(rs) < 0 ? 1 : 0        sltz\nrd = signed(rs) > 0 ? 1 : 0        sgtz', '# sign of a number: -1, 0 or 1\nli   a1, -30\nsgtz a0, a1             # a0 = 0\nsltz a2, a1             # a2 = 1\nsub  a0, a0, a2         # a0 = -1', { see: ['slt', 'seqz', 'bltz'] }),
  pseudo('sgt sgtu', 'Set if greater than', 'Compares two registers, and sets `rd` to 1 if the first is greater, otherwise to 0. `sgt` is for signed numbers and `sgtu` for unsigned ones.', [
    short('sgt rd, rs1, rs2', 'sgt a0, a1, a2', ['slt rd, rs2, rs1']), short('sgtu rd, rs1, rs2', 'sgtu a0, a1, a2', ['sltu rd, rs2, rs1']),
  ], 'rd = signed(rs1) > signed(rs2) ? 1 : 0        sgt\nrd = rs1 > rs2 ? 1 : 0                        sgtu', 'li   a1, -1\nli   a2, 1\nsgt  a0, a1, a2         # a0 = 0\nsgtu a3, a1, a2         # a3 = 1', { notes: ['They are [[slt]] and [[sltu]] with the operands swapped, as the encodings show.', 'They have no form with a constant.'], see: ['slt', 'sltu', 'bgt'] }),
]
const FLOW: Article[] = [
  pseudo('beqz bnez blez bgez bltz bgtz', 'Compare with zero and branch', 'Jumps to a label depending on how a signed number compares with zero.', [
    short('beqz rs, label', '1: beqz a0, 1b', ['beq rs, zero, label']), short('bnez rs, label', '1: bnez a0, 1b', ['bne rs, zero, label']),
    short('blez rs, label', '1: blez a0, 1b', ['bge zero, rs, label']), short('bgez rs, label', '1: bgez a0, 1b', ['bge rs, zero, label']),
    short('bltz rs, label', '1: bltz a0, 1b', ['blt rs, zero, label']), short('bgtz rs, label', '1: bgtz a0, 1b', ['blt zero, rs, label']),
  ], 'beqz: if (rs == 0) goto label        blez: if (rs <= 0) goto label\nbnez: if (rs != 0) goto label        bgez: if (rs >= 0) goto label\nbltz: if (rs <  0) goto label        bgtz: if (rs >  0) goto label', '# 5 * 4 * 3 * 2 * 1\nli   a0, 1\nli   t0, 5\n1:\nmul  a0, a0, t0\naddi t0, t0, -1\nbnez t0, 1b\nmv   a1, a0             # a1 = 120', { notes: ['A loop that counts down to zero needs no register for the limit.', 'The reach is that of all branches, about 4 KB. See [[branching]].'], see: ['beq', 'bne', 'blt', 'bge', 'seqz'] }),
  pseudo('bgt ble bgtu bleu', 'Branch if greater, or less or equal', 'The comparisons that the hardware lacks. The assembler swaps the operands of [[blt]] and [[bge]], or of [[bltu]] and [[bgeu]] for unsigned numbers.', [
    short('bgt rs1, rs2, label', '1: bgt a0, a1, 1b', ['blt rs2, rs1, label']), short('ble rs1, rs2, label', '1: ble a0, a1, 1b', ['bge rs2, rs1, label']),
    short('bgtu rs1, rs2, label', '1: bgtu a0, a1, 1b', ['bltu rs2, rs1, label']), short('bleu rs1, rs2, label', '1: bleu a0, a1, 1b', ['bgeu rs2, rs1, label']),
  ], 'bgt:  if (signed(rs1) >  signed(rs2)) goto label\nble:  if (signed(rs1) <= signed(rs2)) goto label\nbgtu: if (rs1 >  rs2) goto label        (unsigned)\nbleu: if (rs1 <= rs2) goto label        (unsigned)', '# limit a number to 100\nli   a0, 250\nli   a1, 100\nble  a0, a1, 1f\nmv   a0, a1             # a0 = 100\n1:', { notes: ['In machine code and in a debugger you see the swapped form.'], see: ['blt', 'bge', 'bltu', 'bgeu'] }),
  pseudo('j', 'Jump', 'Jumps to a label, always.', [short('j label', '1: j 1b', ['jal zero, label'], 'label within about 1 MB')], 'pc = address of label', 'li   a0, 1\nj    1f\nli   a0, 2              # skipped\n1:\nmv   a1, a0             # a1 = 1', { notes: ['To jump to an address in a register, use [[jr]].', '`j .` jumps to itself, for ever. Programs without an operating system often end this way, and the simulator stops there.'], see: ['jal', 'jr', 'tail'] }),
  pseudo('jr', 'Jump to a register', 'Jumps to the address in a register, without keeping a return address.', [
    short('jr rs', 'jr t0', ['jalr zero, 0(rs)']), short('jr imm(rs)', 'jr 8(t0)', ['jalr zero, imm(rs)'], IMM),
  ], 'pc = (rs + sext(imm)) & ~1', '# a switch with a table of addresses\nli   a1, 1\nla   t0, table\nslli t1, a1, 2\nadd  t0, t0, t1\nlw   t0, 0(t0)\njr   t0\ncase0:\nli   a0, 10\nret\ncase1:\nli   a0, 20             # a0 = 20\nret\n.data\ntable: .word case0, case1', { notes: ['Check first that the number is in the table. One [[bgeu]] does it.'], see: ['jalr', 'j', 'ret'] }),
  pseudo('call', 'Call a function', 'Jumps to a function, and puts the return address in `ra`.', [short('call label', '1: call 1b', ['jal ra, label'], 'label within about 1 MB')], 'ra = address of the next instruction\npc = address of label', 'li   a0, 6\ncall square\nmv   a1, a0             # a1 = 36\nli   a7, 10\necall\n\nsquare:\nmul  a0, a0, a0\nret', { notes: ['GNU `as` writes [[auipc]] and [[jalr]], which reach any address, and the linker shortens them to one [[jal]] if the function is near. Programs here are small enough for `jal` at once.', 'A function may change `ra`, `a0`-`a7` and `t0`-`t6`. Keep what you still need in `s` registers or on the stack. See [[calls]].'], see: ['ret', 'jal', 'jalr', 'tail'] }),
  pseudo('ret', 'Return from a function', 'Jumps to the address in `ra`, where the caller goes on.', [short('ret', 'ret', ['jalr zero, 0(ra)'])], 'pc = ra', 'call three\nmv   a1, a0             # a1 = 3\nli   a7, 10\necall\n\nthree:\nli   a0, 3\nret', { notes: ['If the function has called another one, `ra` is no longer its own return address. Save it on entry and restore it before `ret`. See [[calls]].', 'At the start of a program here, `ra` holds a special address. Returning to it ends the program.'], see: ['call', 'jalr', 'jr'] }),
  pseudo('tail', 'Tail call', 'Jumps to a function as the last act of another. The called function then returns directly to the first caller.', [short('tail label', '1: tail 1b', ['jal zero, label'], 'label within about 1 MB')], 'pc = address of label', 'li   a0, 5\ncall next_square\nmv   a1, a0             # a1 = 36\nli   a7, 10\necall\n\nnext_square:\naddi a0, a0, 1\ntail square             # instead of call and ret\n\nsquare:\nmul  a0, a0, a0\nret', { notes: ['Restore `sp`, `ra` and the `s` registers before it, as before a [[ret]].', 'GNU `as` may use `t1` for the address if the function is far away, so do not pass anything in `t1`.'], see: ['call', 'j', 'ret'] }),
]

const BIT = 'Only the low 5 bits of `rs2` count, so bit 33 means bit 1.'
const ADDRESSES: Article[] = [
  group('sh1add sh2add sh3add', 'Shift and add', 'Multiplies the first register by 2, 4 or 8, and adds the second. With an index and the address of an array, this is the address of an element.', 'rd = (rs1 << 1) + rs2        sh1add\nrd = (rs1 << 2) + rs2        sh2add\nrd = (rs1 << 3) + rs2        sh3add', '# the word with index 2\nli   a1, 2\nla   a2, list\nsh2add a0, a1, a2\nlw   a0, 0(a0)          # a0 = 30\nret\n.data\nlist: .word 10, 20, 30', {
    notes: ['The index comes first and the address second.', 'Use `sh1add` for halfwords, `sh2add` for words and `sh3add` for elements of 8 bytes.', 'They also multiply by small constants: `sh1add a0, a1, a1` is 3 times `a1`, `sh2add` gives 5 times and `sh3add` 9 times.'], see: ['slli', 'add', 'lw'] }),
]
const BITS: Article[] = [
  group('andn orn xnor', 'Logic with an inverted operand', 'Inverts the second operand, then combines the two. For `xnor`, this is the same as inverting the result.', 'rd = rs1 & ~rs2        andn\nrd = rs1 | ~rs2        orn\nrd = ~(rs1 ^ rs2)      xnor', 'li   a1, 0x3c\nli   a2, 0x0f\nandn a0, a1, a2         # a0 = 0x30\norn  a3, a1, a2         # a3 = -4\nxnor a4, a1, a2         # a4 = -52', {
    notes: ['`andn` clears the bits of `rs1` that are 1 in a mask, without a [[not]] before it.', 'They have no form with a constant. [[andi]] with the inverted constant does the same.'], see: ['and', 'or', 'xor', 'not', 'bclr'] }),
  group('clz ctz', 'Count leading or trailing zeros', 'Counts the zero bits above the highest 1, or below the lowest 1.', 'rd = number of zeros at the top        clz\nrd = number of zeros at the bottom     ctz', 'li   a1, 0xf0\nclz  a0, a1             # a0 = 24\nctz  a2, a1             # a2 = 4\nclz  a3, zero           # a3 = 32', {
    notes: ['Both give 32 for zero.', '31 minus `clz` is the number of the highest 1 bit, which is also the logarithm to base 2, rounded down.', '`ctz` is the number of the lowest 1 bit. Together with [[bclr]], it visits all bits of a set.'], see: ['cpop', 'bext', 'orc.b'] }),
  group('cpop', 'Count the 1 bits', 'Counts how many bits of a register are 1. The name is short for "count population".', 'rd = number of bits that are 1', 'li   a1, 0b10110100\ncpop a0, a1             # a0 = 4', {
    notes: ['The lowest bit of the result is the parity: 1 if the number of ones is odd.', 'A number is a power of two if its count is 1.'], see: ['clz'] }),
  group('min minu max maxu', 'Minimum and maximum', 'Compares two numbers, and keeps the smaller or the larger one. `min` and `max` are for signed numbers, and `minu` and `maxu` for unsigned ones.', 'rd = signed(rs1) < signed(rs2) ? rs1 : rs2        min\nrd = rs1 < rs2 ? rs1 : rs2                        minu\nrd = signed(rs1) > signed(rs2) ? rs1 : rs2        max\nrd = rs1 > rs2 ? rs1 : rs2                        maxu', '# limit a number to 0..255\nli   a1, 300\nli   t0, 255\nmin  a0, a1, t0         # a0 = 255\nmax  a0, a0, zero       # a0 = 255\nli   a1, -7\nmin  a2, a1, t0         # a2 = -7\nmax  a2, a2, zero       # a2 = 0', {
    notes: ['No branch is needed, so the CPU has nothing to guess.', 'The absolute value takes two instructions: `neg t0, a1` and `max a0, a1, t0`.'], see: ['slt', 'blt', 'czero.eqz'] }),
  group('rol ror rori', 'Rotate', 'Shifts a register, and brings the bits that fall out at one end back in at the other. `rol` goes left, `ror` and `rori` go right.', 'rd = (rs1 << n) | (rs1 >> (32 - n))        rol\nrd = (rs1 >> n) | (rs1 << (32 - n))        ror, rori', 'li   a1, 0x12345678\nli   a2, 8\nrol  a0, a1, a2         # a0 = 0x34567812\nror  a3, a1, a2         # a3 = 0x78123456\nrori a4, a1, 4          # a4 = 0x81234567', {
    notes: [DISTANCE, 'There is no `roli`. To rotate left by n, rotate right by 32 - n.', constant('ror', 'rori')], see: ['sll', 'srl', 'rev8'] }),
  group('rev8', 'Reverse bytes', 'Puts the four bytes of a register in the opposite order.', 'rd = rs1[7:0] : rs1[15:8] : rs1[23:16] : rs1[31:24]', 'li   a1, 0x12345678\nrev8 a0, a1             # a0 = 0x78563412', {
    notes: ['Data from networks and many file formats has the highest byte first. Load it with [[lw]], then use `rev8`.', 'To swap the bytes of a halfword, follow it with `srli a0, a0, 16`.'], see: ['rol', 'orc.b', 'lw'] }),
  group('orc.b', 'Combine the bits of each byte', 'Looks at each byte on its own. A byte that is 0 stays 0, and any other becomes `0xff`.', 'for each byte: rd[byte] = rs1[byte] == 0 ? 0 : 0xff', '# where is the end of the text?\nli   a1, 0x00006948     # "Hi", 0, 0\norc.b a0, a1            # a0 = 0xffff\nnot  a0, a0\nctz  a0, a0             # a0 = 16\nsrli a0, a0, 3          # a0 = 2', {
    notes: ['It finds the zero byte at the end of a string in four bytes at once, as in the example: invert the result, and [[ctz]] tells where the first zero byte is.', 'If the result is -1, there is no zero byte.'], see: ['ctz', 'rev8'] }),
]
const SINGLE: Article[] = [
  group('bset bseti', 'Set a bit', 'Sets one bit to 1, and copies the others.', 'rd = rs1 | (1 << n)', 'li   a1, 5\nbset a0, zero, a1       # a0 = 32\nbseti a2, a0, 0         # a2 = 33', {
    notes: [BIT, '`bset rd, zero, rs` is 2 to the power `rs`.', '`bseti` reaches every bit. [[ori]] only reaches bits 0 to 10 on their own.', constant('bset', 'bseti')], see: ['bclr', 'binv', 'bext', 'or'] }),
  group('bclr bclri', 'Clear a bit', 'Sets one bit to 0, and copies the others.', 'rd = rs1 & ~(1 << n)', '# visit the bits of a set\nli   a1, 0b101000\nctz  a0, a1             # a0 = 3\nbclr a1, a1, a0\nctz  a2, a1             # a2 = 5\nbclri a3, a1, 5         # a3 = 0', {
    notes: [BIT, constant('bclr', 'bclri')], see: ['bset', 'andn', 'ctz'] }),
  group('binv binvi', 'Invert a bit', 'Changes one bit from 0 to 1 or from 1 to 0, and copies the others.', 'rd = rs1 ^ (1 << n)', 'li   a1, 5\nbinv a0, a1, zero       # a0 = 4\nbinvi a2, a1, 1         # a2 = 7', {
    notes: [BIT, constant('binv', 'binvi')], see: ['bset', 'xor'] }),
  group('bext bexti', 'Get a bit', 'Takes one bit of a register. The result is 0 or 1.', 'rd = (rs1 >> n) & 1', 'li   a1, 0b1010\nli   a2, 3\nbext a0, a1, a2         # a0 = 1\nbexti a3, a1, 2         # a3 = 0', {
    notes: [BIT, 'Branch on the result with [[beqz]] or [[bnez]].', constant('bext', 'bexti')], see: ['bset', 'andi', 'srl'] }),
]
const CONDITIONAL: Article[] = [
  group('czero.eqz czero.nez', 'Zero if a condition holds', 'Copies the first register, or gives 0, depending on whether the second register is zero.', 'rd = rs2 == 0 ? 0 : rs1        czero.eqz\nrd = rs2 != 0 ? 0 : rs1        czero.nez', '# a0 = a3 ? a1 : a2, without a branch\nli   a1, 10\nli   a2, 20\nli   a3, 1\nczero.eqz t0, a1, a3    # t0 = 10\nczero.nez t1, a2, a3    # t1 = 0\nor   a0, t0, t1         # a0 = 10', {
    notes: ['The name says when the result is zero: `czero.eqz` gives 0 if the condition is equal to zero.', 'Two of them and an [[or]] choose between two values, as in the example.', 'With one, you can add only if a condition holds: `czero.eqz t0, a1, a3` and `add a0, a0, t0`.', 'Make the condition with [[slt]], [[sltu]], or [[xor]] for "not equal".'], see: ['slt', 'min', 'seqz'] }),
]

const NAN = 'If an operand is not a number, neither is the result. See [[floating-point]].'
const EXACT = 'The exact result is rounded once, and `fflags` records if anything was lost. See [[rounding]].'
const FLOAT_MEMORY: Article[] = [
  group('flw fsw', 'Load or store a floating-point number', 'Copies 32 bits between memory and a floating-point register. The address is in an integer register.', 'frd = mem32[rs1 + sext(imm)]        flw\nmem32[rs1 + sext(imm)] = frs2       fsw', 'la   a1, x\nflw  fa0, 4(a1)         # fa0 = 2.5\nfsw  fa0, 0(a1)\nflw  fa1, x, t0         # fa1 = 2.5\nret\n.data\nx: .float 1, 2.5', {
    forms: [short('flw frd, label, rt', '1: flw fa0, 1b, t0', ['auipc rt, hi', 'flw frd, lo(rt)'], 'loads from a label anywhere; `rt` is a spare integer register'), short('fsw frs2, label, rt', '1: fsw fa0, 1b, t0', ['auipc rt, hi', 'fsw frs2, lo(rt)'], 'stores to a label anywhere')],
    notes: ['Unlike [[lw]], `flw` with a label needs a spare register, because an address does not fit into a floating-point one.', 'The bits are copied as they are, and no flags are set.', WORD], see: ['lw', 'sw', 'fmv.w.x', 'c.flw'] }),
]
const FLOAT_ARITHMETIC: Article[] = [
  group('fadd.s fsub.s fmul.s fdiv.s', 'Add, subtract, multiply and divide', 'The four basic calculations with single-precision numbers.', 'frd = frs1 + frs2        fadd.s\nfrd = frs1 - frs2        fsub.s\nfrd = frs1 * frs2        fmul.s\nfrd = frs1 / frs2        fdiv.s', 'flw  fa1, x, t0\nflw  fa2, y, t0\nfadd.s fa0, fa1, fa2    # fa0 = 9.5\nfsub.s fa3, fa1, fa2    # fa3 = 5.5\nfmul.s fa4, fa1, fa2    # fa4 = 15\nfdiv.s fa5, fa1, fa2    # fa5 = 3.75\nret\n.data\nx: .float 7.5\ny: .float 2', {
    notes: [EXACT, 'Dividing by zero gives infinity and sets the flag DZ. The program goes on.', NAN, 'They take registers only. [[floating-point]] shows how to get constants.'], see: ['fsqrt.s', 'fmadd.s', 'fcvt.s.w'] }),
  group('fsqrt.s', 'Square root', 'Calculates the square root.', 'frd = sqrt(frs1)', 'li   t0, 2\nfcvt.s.w fa1, t0\nfsqrt.s fa0, fa1        # fa0 = 1.4142135\nfmul.s fa2, fa0, fa0    # fa2 = 1.9999999', {
    notes: ['The root of a negative number is not a number, and sets the flag NV. The root of -0 is -0.', EXACT], see: ['fmul.s', 'fdiv.s'] }),
  group('fmadd.s fmsub.s fnmsub.s fnmadd.s', 'Multiply and add', 'Multiplies two numbers, and adds or subtracts a third in the same step.', 'frd =  (frs1 * frs2) + frs3        fmadd.s\nfrd =  (frs1 * frs2) - frs3        fmsub.s\nfrd = -(frs1 * frs2) + frs3        fnmsub.s\nfrd = -(frs1 * frs2) - frs3        fnmadd.s', 'li   t0, 3\nfcvt.s.w fa1, t0\nli   t0, 4\nfcvt.s.w fa2, t0\nli   t0, 10\nfcvt.s.w fa3, t0\nfmadd.s fa0, fa1, fa2, fa3      # fa0 = 22\nfmsub.s fa4, fa1, fa2, fa3      # fa4 = 2\nfnmsub.s fa5, fa1, fa2, fa3     # fa5 = -2\nfnmadd.s fa6, fa1, fa2, fa3     # fa6 = -22', {
    notes: ['The product is not rounded before the addition, so the result is more exact than with two instructions.', 'Take care with the names: `fnmsub.s` adds `frs3`, and `fnmadd.s` subtracts it. The `n` changes the sign of the whole `fmadd.s` or `fmsub.s`.', 'Sums of products, as in filters and matrices, are made of these.'], see: ['fmul.s', 'fadd.s'] }),
  group('fmin.s fmax.s', 'Minimum and maximum of two numbers', 'Keeps the smaller or the larger number.', 'frd = frs1 < frs2 ? frs1 : frs2        fmin.s\nfrd = frs1 > frs2 ? frs1 : frs2        fmax.s', 'flw  fa1, x, t0\nfmv.w.x fa2, zero\nfmin.s fa0, fa1, fa2    # fa0 = -3.5\nfmax.s fa3, fa1, fa2    # fa3 = 0\nret\n.data\nx: .float -3.5', {
    notes: ['If one operand is not a number, the result is the other one.', '-0 counts as smaller than +0.'], see: ['flt.s', 'min'] }),
]
const FLOAT_SIGNS: Article[] = [
  group('fsgnj.s fsgnjn.s fsgnjx.s', 'Copy with a sign', 'Copies the first number, but takes the sign from the second: as it is, inverted, or combined with its own.', 'frd = |frs1| with the sign of frs2             fsgnj.s\nfrd = |frs1| with the opposite sign of frs2    fsgnjn.s\nfrd = frs2 < 0 ? -frs1 : frs1                  fsgnjx.s', 'li   t0, 5\nfcvt.s.w fa1, t0\nli   t0, -2\nfcvt.s.w fa2, t0\nfsgnj.s fa0, fa1, fa2   # fa0 = -5\nfsgnjn.s fa3, fa1, fa2  # fa3 = 5\nfsgnjx.s fa4, fa2, fa2  # fa4 = 2', {
    notes: ['With the same register twice, they are [[fmv.s]], [[fneg.s]] and [[fabs.s]].', 'Only bits are moved. No flags are set.'], see: ['fmv.s'] }),
  entry('fmv.s fneg.s fabs.s', 'Copy, negate, absolute value', 'Copies a floating-point register, with its sign kept, changed or removed.', [
    short('fmv.s frd, frs', 'fmv.s fa0, fa1', ['fsgnj.s frd, frs, frs']), short('fneg.s frd, frs', 'fneg.s fa0, fa1', ['fsgnjn.s frd, frs, frs']), short('fabs.s frd, frs', 'fabs.s fa0, fa1', ['fsgnjx.s frd, frs, frs']),
  ], 'frd = frs          fmv.s\nfrd = -frs         fneg.s\nfrd = |frs|        fabs.s', 'li   t0, -7\nfcvt.s.w fa1, t0\nfmv.s fa0, fa1          # fa0 = -7\nfneg.s fa2, fa1         # fa2 = 7\nfabs.s fa3, fa1         # fa3 = 7', 'Pseudo-instruction (F)', { notes: ['To copy between floating-point and integer registers, use [[fmv.w.x]] and [[fmv.x.w]], or convert with [[fcvt.s.w]].'], see: ['fsgnj.s', 'fmv.x.w'] }),
]
const FLOAT_COMPARE: Article[] = [
  group('feq.s flt.s fle.s', 'Compare two numbers', 'Compares two floating-point numbers, and puts the answer in an integer register: 1 for yes, 0 for no.', 'rd = frs1 == frs2 ? 1 : 0        feq.s\nrd = frs1 <  frs2 ? 1 : 0        flt.s\nrd = frs1 <= frs2 ? 1 : 0        fle.s', '# is x below y?\nflw  fa1, x, t0\nflw  fa2, y, t0\nflt.s a0, fa1, fa2      # a0 = 1\nfeq.s a1, fa1, fa2      # a1 = 0\nbnez a0, 1f\nli   a2, 9              # skipped\n1:\nret\n.data\nx: .float 0.5\ny: .float 0.75', {
    notes: ['No branch looks at floating-point registers. Compare first, then use [[beqz]] or [[bnez]].', 'If an operand is not a number, the answer is 0. So `feq.s a0, fa0, fa0` gives 0 only for something that is not a number.', 'To branch on "not less than", mind this: the opposite of `flt.s` is also true for something that is not a number.', 'Results of calculations are rounded, so test whether two numbers are close rather than equal.'], see: ['fgt.s', 'fclass.s', 'bnez'] }),
  entry('fgt.s fge.s', 'Compare for greater', 'The comparisons that the hardware lacks. The assembler swaps the operands.', [
    short('fgt.s rd, frs1, frs2', 'fgt.s a0, fa1, fa2', ['flt.s rd, frs2, frs1']), short('fge.s rd, frs1, frs2', 'fge.s a0, fa1, fa2', ['fle.s rd, frs2, frs1']),
  ], 'rd = frs1 >  frs2 ? 1 : 0        fgt.s\nrd = frs1 >= frs2 ? 1 : 0        fge.s', 'li   t0, 3\nfcvt.s.w fa1, t0\nfmv.w.x fa2, zero\nfgt.s a0, fa1, fa2      # a0 = 1\nfge.s a1, fa2, fa1      # a1 = 0', 'Pseudo-instruction (F)', { see: ['feq.s'] }),
  group('fclass.s', 'Classify a number', 'Tells what kind of number a register holds, by setting one of ten bits.', 'rd = 1 << class of frs1', 'fmv.w.x fa1, zero\nfclass.s a0, fa1        # a0 = 16\nfdiv.s fa2, fa1, fa1    # 0 / 0\nfclass.s a1, fa2        # a1 = 512', {
    notes: ['The bits, from 0: minus infinity, negative, negative subnormal, -0, +0, positive subnormal, positive, plus infinity, signalling NaN, quiet NaN.', 'Use [[andi]] to test for several kinds at once. The mask for infinity of either sign is `0x81`, and the one for NaN is `0x300`.'], see: ['feq.s', 'andi'] }),
]
const FLOAT_CONVERT: Article[] = [
  group('fcvt.w.s fcvt.wu.s', 'Convert to an integer', 'Rounds a floating-point number to a signed or unsigned integer.', 'rd = round(frs1), from -2147483648 to 2147483647        fcvt.w.s\nrd = round(frs1), from 0 to 4294967295                  fcvt.wu.s', 'flw  fa1, x, t0\nfcvt.w.s a0, fa1        # a0 = -3\nfcvt.w.s a1, fa1, rtz   # a1 = -2\nfcvt.w.s a2, fa1, rup   # a2 = -2\nfcvt.wu.s a3, fa1       # a3 = 0\nret\n.data\nx: .float -2.75', {
    notes: ['C cuts off the digits after the point. Write `rtz` for that. Without a mode, the one in `frm` counts, which is at first to the nearest.', 'A number that is too large gives the nearest integer that fits, and sets the flag NV. Something that is not a number gives the largest integer.'], see: ['fcvt.s.w', 'fmv.x.w'] }),
  group('fcvt.s.w fcvt.s.wu', 'Convert from an integer', 'Turns a signed or unsigned integer into a floating-point number.', 'frd = signed(rs1)        fcvt.s.w\nfrd = rs1                fcvt.s.wu', 'li   a1, -5\nfcvt.s.w fa0, a1        # fa0 = -5\nli   a1, 16777217\nfcvt.s.w fa1, a1        # fa1 = 16777216', {
    notes: ['Integers beyond 16777216, which is 2 to the power 24, may be rounded, since a single-precision number holds only 24 bits.', 'This is also a short way to get whole constants.'], see: ['fcvt.w.s', 'fmv.w.x'] }),
  group('fmv.x.w', 'Copy bits to an integer register', 'Copies the 32 bits of a floating-point register without converting them.', 'rd = bits of frs1', 'li   t0, 1\nfcvt.s.w fa1, t0\nfmv.x.w a0, fa1         # a0 = 0x3f800000', {
    notes: ['Useful for looking at the sign, the exponent or the fraction. [[floating-point]] shows where they are.', 'The old name is [[fmv.x.s]].'], see: ['fmv.w.x', 'fcvt.w.s'] }),
  group('fmv.w.x', 'Copy bits from an integer register', 'Copies 32 bits to a floating-point register without converting them.', 'bits of frd = rs1', 'lui  t0, 0x3fc00\nfmv.w.x fa0, t0         # fa0 = 1.5\nfmv.w.x fa1, zero       # fa1 = 0', {
    notes: ['`fmv.w.x fa0, zero` is the usual way to get 0.', 'Together with [[li]] or [[lui]], it loads any constant if you know its bits.', 'The old name is [[fmv.s.x]].'], see: ['fmv.x.w', 'fcvt.s.w', 'flw'] }),
  entry('fmv.x.s fmv.s.x', 'Old names for copying bits', 'Older programs use these names for [[fmv.x.w]] and [[fmv.w.x]].', [
    short('fmv.x.s rd, frs', 'fmv.x.s a0, fa1', ['fmv.x.w rd, frs']), short('fmv.s.x frd, rs', 'fmv.s.x fa0, a1', ['fmv.w.x frd, rs']),
  ], 'rd = bits of frs        fmv.x.s\nbits of frd = rs        fmv.s.x', 'lui  t0, 0x40000\nfmv.s.x fa0, t0         # fa0 = 2\nfmv.x.s a0, fa0         # a0 = 0x40000000', 'Pseudo-instruction (F)', { see: ['fmv.x.w', 'fmv.w.x'] }),
]
const DOUBLE_WORD = 'The address must be a multiple of 8, or the program stops. Some CPUs only need more time for it.'
const DOUBLE_MEMORY: Article[] = [
  group('fld fsd', 'Load or store a double', 'Copies 64 bits between memory and a floating-point register. The address is in an integer register.', 'frd = mem64[rs1 + sext(imm)]        fld\nmem64[rs1 + sext(imm)] = frs2       fsd', 'la   a1, x\nfld  fa0, 8(a1)         # fa0 = 2.5\nfsd  fa0, 0(a1)\nfld  fa1, x, t0         # fa1 = 2.5\nret\n.data\n.align 3                # a multiple of 8\nx: .double 1, 2.5', {
    forms: [short('fld frd, label, rt', '1: fld fa0, 1b, t0', ['auipc rt, hi', 'fld frd, lo(rt)'], 'loads from a label anywhere; `rt` is a spare integer register'), short('fsd frs2, label, rt', '1: fsd fa0, 1b, t0', ['auipc rt, hi', 'fsd frs2, lo(rt)'], 'stores to a label anywhere')],
    notes: [DOUBLE_WORD, 'The word at the lower address holds the lower half.', 'This is also the only way for the bits of a double to and from integer registers. [[double-precision]] shows how.'], see: ['flw', 'c.fld'] }),
]
const DOUBLE_ARITHMETIC: Article[] = [
  group('fadd.d fsub.d fmul.d fdiv.d', 'Add, subtract, multiply and divide doubles', 'The four basic calculations with double-precision numbers.', 'frd = frs1 + frs2        fadd.d\nfrd = frs1 - frs2        fsub.d\nfrd = frs1 * frs2        fmul.d\nfrd = frs1 / frs2        fdiv.d', 'fld  fa1, x, t0\nfld  fa2, y, t0\nfadd.d fa0, fa1, fa2    # fa0 = 4\nfsub.d fa3, fa1, fa2    # fa3 = -2\nfmul.d fa4, fa1, fa2    # fa4 = 3\nfdiv.d fa5, fa1, fa2    # fa5 = 0.3333333333333333\nret\n.data\n.align 3\nx: .double 1\ny: .double 3', {
    notes: [EXACT, 'Both operands must be doubles. Convert others first, with [[fcvt.d.s]] or [[fcvt.d.w]].', 'Dividing by zero gives infinity and sets the flag DZ.', NAN], see: ['fadd.s', 'fmadd.d', 'fsqrt.d'] }),
  group('fsqrt.d', 'Square root of a double', 'Calculates the square root.', 'frd = sqrt(frs1)', 'li   t0, 2\nfcvt.d.w fa1, t0\nfsqrt.d fa0, fa1        # fa0 = 1.4142135623730951', {
    notes: ['The root of a negative number is not a number, and sets the flag NV. The root of -0 is -0.', EXACT], see: ['fsqrt.s', 'fmul.d'] }),
  group('fmadd.d fmsub.d fnmsub.d fnmadd.d', 'Multiply and add doubles', 'Multiplies two numbers, and adds or subtracts a third in the same step.', 'frd =  (frs1 * frs2) + frs3        fmadd.d\nfrd =  (frs1 * frs2) - frs3        fmsub.d\nfrd = -(frs1 * frs2) + frs3        fnmsub.d\nfrd = -(frs1 * frs2) - frs3        fnmadd.d', '# what does rounding 0.1 * 10 to 1 lose?\nfld  fa1, tenth, t0\nli   t0, 10\nfcvt.d.w fa2, t0\nfmul.d fa3, fa1, fa2    # fa3 = 1\nfmsub.d fa0, fa1, fa2, fa3      # fa0 = 5.551115123125783e-17\nret\n.data\n.align 3\ntenth: .double 0.1', {
    notes: ['The product is not rounded before the addition. In the example, the difference would otherwise be 0.', 'As with [[fmadd.s]], the `n` changes the sign of the whole `fmadd.d` or `fmsub.d`, so `fnmsub.d` adds `frs3`.'], see: ['fmadd.s', 'fmul.d', 'fadd.d'] }),
  group('fmin.d fmax.d', 'Minimum and maximum of two doubles', 'Keeps the smaller or the larger number.', 'frd = frs1 < frs2 ? frs1 : frs2        fmin.d\nfrd = frs1 > frs2 ? frs1 : frs2        fmax.d', 'li   t0, 5\nfcvt.d.w fa1, t0\nli   t0, -3\nfcvt.d.w fa2, t0\nfmin.d fa0, fa1, fa2    # fa0 = -3\nfmax.d fa3, fa1, fa2    # fa3 = 5', {
    notes: ['If one operand is not a number, the result is the other one.', '-0 counts as smaller than +0.'], see: ['fmin.s', 'flt.d'] }),
]
const DOUBLE_SIGNS: Article[] = [
  group('fsgnj.d fsgnjn.d fsgnjx.d', 'Copy a double with a sign', 'Copies the first number, but takes the sign from the second: as it is, inverted, or combined with its own.', 'frd = |frs1| with the sign of frs2             fsgnj.d\nfrd = |frs1| with the opposite sign of frs2    fsgnjn.d\nfrd = frs2 < 0 ? -frs1 : frs1                  fsgnjx.d', 'li   t0, 5\nfcvt.d.w fa1, t0\nli   t0, -2\nfcvt.d.w fa2, t0\nfsgnj.d fa0, fa1, fa2   # fa0 = -5\nfsgnjn.d fa3, fa1, fa2  # fa3 = 5\nfsgnjx.d fa4, fa2, fa2  # fa4 = 2', {
    notes: ['With the same register twice, they are [[fmv.d]], [[fneg.d]] and [[fabs.d]].', 'Only bits are moved. No flags are set.'], see: ['fmv.d', 'fsgnj.s'] }),
  entry('fmv.d fneg.d fabs.d', 'Copy, negate, absolute value of a double', 'Copies a floating-point register, with its sign kept, changed or removed.', [
    short('fmv.d frd, frs', 'fmv.d fa0, fa1', ['fsgnj.d frd, frs, frs']), short('fneg.d frd, frs', 'fneg.d fa0, fa1', ['fsgnjn.d frd, frs, frs']), short('fabs.d frd, frs', 'fabs.d fa0, fa1', ['fsgnjx.d frd, frs, frs']),
  ], 'frd = frs          fmv.d\nfrd = -frs         fneg.d\nfrd = |frs|        fabs.d', 'li   t0, -7\nfcvt.d.w fa1, t0\nfmv.d fa0, fa1          # fa0 = -7\nfneg.d fa2, fa1         # fa2 = 7\nfabs.d fa3, fa1         # fa3 = 7', 'Pseudo-instruction (D)', { notes: ['`fmv.d` copies all 64 bits, so it also copies a single-precision number unchanged. [[fmv.s]] does not copy a double.'], see: ['fsgnj.d', 'fmv.s'] }),
]
const DOUBLE_COMPARE: Article[] = [
  group('feq.d flt.d fle.d', 'Compare two doubles', 'Compares two double-precision numbers, and puts the answer in an integer register: 1 for yes, 0 for no.', 'rd = frs1 == frs2 ? 1 : 0        feq.d\nrd = frs1 <  frs2 ? 1 : 0        flt.d\nrd = frs1 <= frs2 ? 1 : 0        fle.d', '# is 0.1 + 0.2 equal to 0.3?\nfld  fa1, x, t0\nfld  fa2, y, t0\nfld  fa3, z, t0\nfadd.d fa0, fa1, fa2    # fa0 = 0.30000000000000004\nfeq.d a0, fa0, fa3      # a0 = 0\nflt.d a1, fa3, fa0      # a1 = 1\nret\n.data\n.align 3\nx: .double 0.1\ny: .double 0.2\nz: .double 0.3', {
    notes: ['Compare first, then use [[beqz]] or [[bnez]] to branch.', 'If an operand is not a number, the answer is 0.', 'Results are rounded in double precision too, so test whether two numbers are close rather than equal.'], see: ['fgt.d', 'feq.s', 'fclass.d'] }),
  entry('fgt.d fge.d', 'Compare doubles for greater', 'The comparisons that the hardware lacks. The assembler swaps the operands.', [
    short('fgt.d rd, frs1, frs2', 'fgt.d a0, fa1, fa2', ['flt.d rd, frs2, frs1']), short('fge.d rd, frs1, frs2', 'fge.d a0, fa1, fa2', ['fle.d rd, frs2, frs1']),
  ], 'rd = frs1 >  frs2 ? 1 : 0        fgt.d\nrd = frs1 >= frs2 ? 1 : 0        fge.d', 'li   t0, 3\nfcvt.d.w fa1, t0\nfcvt.d.w fa2, zero\nfgt.d a0, fa1, fa2      # a0 = 1\nfge.d a1, fa2, fa1      # a1 = 0', 'Pseudo-instruction (D)', { see: ['feq.d', 'fgt.s'] }),
  group('fclass.d', 'Classify a double', 'Tells what kind of number a register holds, by setting one of ten bits.', 'rd = 1 << class of frs1', 'li   t0, -1\nfcvt.d.w fa1, t0\nfclass.d a0, fa1        # a0 = 2\nfsqrt.d fa2, fa1\nfclass.d a1, fa2        # a1 = 512', {
    notes: ['The bits mean the same as those of [[fclass.s]].', 'A register that holds a single-precision number is a quiet NaN to this instruction. [[double-precision]] says why.'], see: ['fclass.s', 'feq.d'] }),
]
const DOUBLE_CONVERT: Article[] = [
  group('fcvt.s.d fcvt.d.s', 'Convert between single and double', 'Changes the precision of a number. The first letter after the point is the new one, and the second the old one.', 'frd = single(frs1)        fcvt.s.d\nfrd = double(frs1)        fcvt.d.s', 'fld  fa1, x, t0\nfcvt.s.d fa0, fa1       # fa0 = 0.1\nfcvt.d.s fa2, fa0       # fa2 = 0.10000000149011612\nret\n.data\n.align 3\nx: .double 0.1', {
    notes: ['To double is always exact, so it takes no rounding mode. The digits that single precision had lost do not come back, as the example shows.', 'To single usually rounds. A number that is too large becomes infinity, and sets the flags OF and NX.', 'Never leave the conversion out. An instruction for one precision does not understand a number of the other.'], see: ['fcvt.w.d', 'fcvt.d.w', 'fadd.d'] }),
  group('fcvt.w.d fcvt.wu.d', 'Convert a double to an integer', 'Rounds a double-precision number to a signed or unsigned integer.', 'rd = round(frs1), from -2147483648 to 2147483647        fcvt.w.d\nrd = round(frs1), from 0 to 4294967295                  fcvt.wu.d', 'fld  fa1, x, t0\nfcvt.w.d a0, fa1        # a0 = 3\nfcvt.w.d a1, fa1, rtz   # a1 = 2\nfcvt.wu.d a2, fa1, rup  # a2 = 3\nret\n.data\n.align 3\nx: .double 2.75', {
    notes: ['C cuts off the digits after the point. Write `rtz` for that.', 'A number that is too large gives the nearest integer that fits, and sets the flag NV. Something that is not a number gives the largest integer.'], see: ['fcvt.d.w', 'fcvt.w.s'] }),
  group('fcvt.d.w fcvt.d.wu', 'Convert an integer to a double', 'Turns a signed or unsigned integer into a double-precision number.', 'frd = signed(rs1)        fcvt.d.w\nfrd = rs1                fcvt.d.wu', 'li   a1, 16777217\nfcvt.d.w fa0, a1        # fa0 = 16777217\nli   a1, -1\nfcvt.d.wu fa1, a1       # fa1 = 4294967295\nfcvt.d.w fa2, zero      # fa2 = 0', {
    notes: ['A double has 53 bits for the digits, so every integer of 32 bits is exact, and there is no rounding mode. With [[fcvt.s.w]], the first example would be rounded.', '`fcvt.d.w fa0, zero` is the usual way to get 0.'], see: ['fcvt.w.d', 'fcvt.s.w', 'fld'] }),
]
const CONTROL: Article[] = [
  group('csrrw csrrs csrrc', 'Read and change a control register', 'Copies a control and status register to `rd`, and in the same step writes to it, sets bits in it or clears some.', 'rd = csr;  csr = rs1               csrrw\nrd = csr;  csr = csr | rs1         csrrs\nrd = csr;  csr = csr & ~rs1        csrrc', 'li   a1, 0x61\ncsrrw a0, fcsr, a1      # a0 = 0\nli   a1, 0x60\ncsrrc a0, fcsr, a1      # a0 = 0x61\ncsrrs a0, fcsr, zero    # a0 = 1', {
    notes: ['[[rounding]] describes the registers for floating point: `fflags`, `frm` and `fcsr`. [[machine-mode]] lists all others that the simulator has. Any other register is an illegal instruction.', 'With `zero` as the last operand, `csrrs` and `csrrc` only read.', 'With `zero` as the destination, `csrrw` only writes.', 'With a constant as the last operand, the assembler writes the form with an `i` for you.'], see: ['csrrwi', 'csrr', 'frcsr'] }),
  group('csrrwi csrrsi csrrci', 'Change a control register with a constant', 'The same as [[csrrw]], [[csrrs]] and [[csrrc]], with a constant of 5 bits in place of a register.', 'rd = csr;  csr = uimm              csrrwi\nrd = csr;  csr = csr | uimm        csrrsi\nrd = csr;  csr = csr & ~uimm       csrrci', 'csrrwi zero, fflags, 5\ncsrrsi a0, fflags, 2    # a0 = 5\ncsrrci a1, fflags, 1    # a1 = 7\ncsrr a2, fflags         # a2 = 6', {
    notes: ['The constant is not extended with its sign, and takes the place of `rs1` in the machine code.'], see: ['csrrw', 'csrw'] }),
  entry('csrr csrw csrs csrc csrwi csrsi csrci', 'Read or write a control register', 'Reads a control and status register, writes it, or sets or clears bits in it, without the other half of the long forms.', [
    short('csrr rd, csr', 'csrr a0, fcsr', ['csrrs rd, csr, zero']), short('csrw csr, rs', 'csrw fcsr, a0', ['csrrw zero, csr, rs']), short('csrs csr, rs', 'csrs fcsr, a0', ['csrrs zero, csr, rs']), short('csrc csr, rs', 'csrc fcsr, a0', ['csrrc zero, csr, rs']),
    short('csrwi csr, uimm', 'csrwi fcsr, 1', ['csrrwi zero, csr, uimm']), short('csrsi csr, uimm', 'csrsi fcsr, 1', ['csrrsi zero, csr, uimm']), short('csrci csr, uimm', 'csrci fcsr, 1', ['csrrci zero, csr, uimm']),
  ], 'rd = csr                csrr\ncsr = rs                csrw, csrwi\ncsr = csr | rs          csrs, csrsi\ncsr = csr & ~rs         csrc, csrci', 'csrwi frm, 1            # round toward zero\ncsrr a0, fcsr           # a0 = 0x20\ncsrw fcsr, zero\ncsrr a1, frm            # a1 = 0', 'Pseudo-instruction (Zicsr)', { see: ['csrrw', 'frcsr'] }),
  entry('rdcycle rdcycleh rdtime rdtimeh rdinstret rdinstreth', 'Read a counter', 'Reads one of three counters of 64 bits: the cycles of the CPU, the time, or the number of instructions that it has run. The names with `h` at the end read the upper half.', [
    ...['cycle', 'cycleh', 'time', 'timeh', 'instret', 'instreth'].map((n) => short(`rd${n} rd`, `rd${n} a0`, [`csrrs rd, ${n}, zero`])),
  ], 'rd = counter[31:0]         rdcycle, rdtime, rdinstret\nrd = counter[63:32]        with h', '# how many instructions does a loop take?\nrdinstret t1\nli   t0, 10\n1:\naddi t0, t0, -1\nbnez t0, 1b\nrdinstret t2\nsub  a0, t2, t1         # a0 = 22', 'Pseudo-instruction (Zicsr)', {
    notes: ['In the simulator, every instruction takes one cycle and one count of the time. In QEMU, the time runs at 10 MHz.', 'The difference of two readings also counts one of the two instructions that read.', 'If the lower half overflows between two reads, the halves do not belong together. So read the upper half, the lower one, and the upper one again, and repeat if the upper ones differ.', 'User mode may read them only if `mcounteren` allows it. See [[machine-mode]].'], see: ['csrr', 'wfi'] }),
  entry('frcsr fscsr frrm fsrm fsrmi frflags fsflags fsflagsi', 'Read or write the floating-point status', 'Short names for reading (`fr`) and writing (`fs`) the rounding mode, the exception flags, or both. When writing with two operands, the first receives the old value.', [
    short('frcsr rd', 'frcsr a0', ['csrrs rd, fcsr, zero']), short('fscsr rs', 'fscsr a0', ['csrrw zero, fcsr, rs']), short('fscsr rd, rs', 'fscsr a0, a1', ['csrrw rd, fcsr, rs']),
    short('frrm rd', 'frrm a0', ['csrrs rd, frm, zero']), short('fsrm rs', 'fsrm a0', ['csrrw zero, frm, rs']), short('fsrm rd, rs', 'fsrm a0, a1', ['csrrw rd, frm, rs']), short('fsrmi uimm', 'fsrmi 1', ['csrrwi zero, frm, uimm']), short('fsrmi rd, uimm', 'fsrmi a0, 1', ['csrrwi rd, frm, uimm']),
    short('frflags rd', 'frflags a0', ['csrrs rd, fflags, zero']), short('fsflags rs', 'fsflags a0', ['csrrw zero, fflags, rs']), short('fsflags rd, rs', 'fsflags a0, a1', ['csrrw rd, fflags, rs']), short('fsflagsi uimm', 'fsflagsi 1', ['csrrwi zero, fflags, uimm']), short('fsflagsi rd, uimm', 'fsflagsi a0, 1', ['csrrwi rd, fflags, uimm']),
  ], 'rd = fcsr, frm or fflags;  the register = rs or uimm', '# did it round?\nli   t0, 1\nfcvt.s.w fa1, t0\nli   t0, 3\nfcvt.s.w fa2, t0\nfsflagsi 0              # clear the flags\nfdiv.s fa0, fa1, fa2\nfrflags a0              # a0 = 1\nfsrmi a1, 3             # a1 = 0\nfrrm a2                 # a2 = 3', 'Pseudo-instruction (F)', { notes: ['[[rounding]] lists the modes and flags.'], see: ['csrr', 'csrrw'] }),
]

/** Compressed instructions that belong together. */
function short16(samples: Record<string, string>, title: string, about: string, operation: string, example: string, extra: Extra = {}): Article {
  const names = Object.keys(samples)
  return entry(names.join(' '), title, about, names.map((op): Form => [`${op} ${SHORT[op].syntax}`.trim(), `${SHORT[op].syntax.includes('label') ? '1: ' : ''}${op} ${samples[op]}`.trim(), SHORT[op].limits || undefined]), operation, example, 'C extension', extra)
}
const SHORT_VALUES: Article[] = [
  short16({ 'c.li': 'a0, 5', 'c.lui': 'a0, 5', 'c.mv': 'a0, a1' }, 'Load a small constant or copy, compressed', 'Gives a register a small constant, a constant for bits 12 to 17, or the value of another register.', 'rd = sext(imm)              c.li\nrd = sext(imm << 12)        c.lui\nrd = rs2                    c.mv', 'c.li  a0, -7            # a0 = -7\nc.lui a1, 3             # a1 = 0x3000\nc.mv  a2, a0            # a2 = -7', {
    notes: ['The long forms are [[addi]] with `zero`, [[lui]], and [[add]] with `zero`.', 'Together, `c.lui` and [[c.addi]] load some constants of more than 6 bits in 4 bytes.', 'To set a register to 0, use `c.li rd, 0`.'], see: ['li', 'mv', 'lui'] }),
]
const SHORT_ARITHMETIC: Article[] = [
  short16({ 'c.addi': 'a0, 5', 'c.nop': '', 'c.addi16sp': 'sp, -32', 'c.addi4spn': 'a0, sp, 8' }, 'Add a constant, compressed', 'Adds a small constant to a register. Two special forms move the stack pointer and calculate addresses of variables on the stack.', 'rd = rd + sext(imm)         c.addi, c.addi16sp\nrd = sp + imm               c.addi4spn\nnothing                     c.nop', 'li   a0, 40\nc.addi a0, 2            # a0 = 42\nc.addi16sp sp, -32\nc.addi4spn a1, sp, 8\nsub  a1, a1, sp         # a1 = 8\nc.addi16sp sp, 32', {
    notes: ['The long form is [[addi]].', 'Functions keep `sp` at a multiple of 16, so `c.addi16sp` can leave out the lower bits of its constant and reaches further.', '`c.nop` is `c.addi` with `zero`. It fills gaps of 2 bytes.'], see: ['addi', 'c.add', 'c.lwsp'] }),
  short16({ 'c.add': 'a0, a1', 'c.sub': 'a0, a1', 'c.and': 'a0, a1', 'c.or': 'a0, a1', 'c.xor': 'a0, a1' }, 'Calculate with two registers, compressed', 'Combines two registers. The result replaces the first one.', 'rd = rd + rs2               c.add\nrd = rd - rs2               c.sub\nrd = rd & rs2               c.and\nrd = rd | rs2               c.or\nrd = rd ^ rs2               c.xor', 'li   a0, 12\nli   a1, 10\nc.add a0, a1            # a0 = 22\nc.sub a0, a1            # a0 = 12\nc.and a0, a1            # a0 = 8\nc.or  a0, a1            # a0 = 10\nc.xor a0, a1            # a0 = 0', {
    notes: ['Only `c.add` takes all registers.', 'The assembler also shortens `add a0, a1, a0`, since the order does not matter. This does not work for `sub`.'], see: ['add', 'sub', 'and', 'or', 'xor'] }),
  short16({ 'c.andi': 'a0, 15', 'c.slli': 'a0, 4', 'c.srli': 'a0, 4', 'c.srai': 'a0, 4' }, 'Mask and shift by a constant, compressed', 'Combines a register with a small constant, or shifts it.', 'rd = rd & sext(imm)         c.andi\nrd = rd << shamt            c.slli\nrd = rd >> shamt            c.srli\nrd = signed(rd) >> shamt    c.srai', 'li   a0, -100\nc.srai a0, 2            # a0 = -25\nc.andi a0, 15           # a0 = 7\nc.slli a0, 4            # a0 = 112\nc.srli a0, 5            # a0 = 3', {
    notes: ['There is no `c.ori` and no `c.xori`.', 'Only `c.slli` takes all registers.'], see: ['andi', 'slli', 'srli', 'srai'] }),
]
const SHORT_MEMORY: Article[] = [
  short16({ 'c.lw': 'a0, 4(a1)', 'c.sw': 'a0, 4(a1)' }, 'Load or store a word, compressed', 'Copies a word between a register and memory.', 'rd = mem32[rs1 + imm]       c.lw\nmem32[rs1 + imm] = rs2      c.sw', 'la   a1, x\nc.lw a0, 4(a1)          # a0 = 7\nc.addi a0, 1\nc.sw a0, 0(a1)\nlw   a2, x              # a2 = 8\nret\n.data\nx: .word 0, 7', {
    notes: ['The offset is never negative, and always a multiple of 4. Its lowest two bits are 0, so they are not stored.', 'Halfwords and bytes have short forms only in the later extension Zcb, which the simulator does not have.', WORD], see: ['lw', 'sw', 'c.lwsp'] }),
  short16({ 'c.lwsp': 'ra, 12(sp)', 'c.swsp': 'ra, 12(sp)' }, 'Load or store on the stack, compressed', 'Copies a word between a register and the stack. Functions use these to save and restore registers.', 'rd = mem32[sp + imm]        c.lwsp\nmem32[sp + imm] = rs2       c.swsp', 'c.addi16sp sp, -32\nli   s0, 9\nc.swsp s0, 12(sp)\nli   s0, 0\nc.lwsp s0, 12(sp)       # s0 = 9\nc.addi16sp sp, 32', {
    notes: ['Every register can be used, unlike with [[c.lw]], since `sp` is fixed and needs no bits.', WORD], see: ['c.lw', 'lw', 'sw'] }),
]
const SHORT_FLOATS: Article[] = [
  short16({ 'c.flw': 'fa0, 4(a1)', 'c.fsw': 'fa0, 4(a1)', 'c.flwsp': 'fs0, 12(sp)', 'c.fswsp': 'fs0, 12(sp)' }, 'Load or store a floating-point number, compressed', 'Copies a floating-point number between a register and memory, or the stack.', 'frd = mem32[rs1 + imm]       c.flw, c.flwsp\nmem32[rs1 + imm] = frs2      c.fsw, c.fswsp', 'la   a1, x\nc.flw fa0, 4(a1)        # fa0 = 2.5\nc.addi16sp sp, -32\nc.fswsp fa0, 8(sp)\nc.flwsp fs0, 8(sp)      # fs0 = 2.5\nc.addi16sp sp, 32\nret\n.data\nx: .float 1, 2.5', {
    notes: ['Calculations with floating-point numbers have no short forms.', 'These exist only in RV32. RV64 uses their codes for loading and storing 8 bytes in integer registers.', WORD], see: ['flw', 'c.lw', 'c.lwsp'] }),
  short16({ 'c.fld': 'fa0, 8(a1)', 'c.fsd': 'fa0, 8(a1)', 'c.fldsp': 'fs0, 16(sp)', 'c.fsdsp': 'fs0, 16(sp)' }, 'Load or store a double, compressed', 'Copies a double-precision number between a register and memory, or the stack.', 'frd = mem64[rs1 + imm]       c.fld, c.fldsp\nmem64[rs1 + imm] = frs2      c.fsd, c.fsdsp', 'la   a1, x\nc.fld fa0, 8(a1)        # fa0 = 2.5\nc.addi16sp sp, -32\nc.fsdsp fa0, 16(sp)\nc.fldsp fs0, 16(sp)     # fs0 = 2.5\nc.addi16sp sp, 32\nret\n.data\n.align 3\nx: .double 1, 2.5', {
    notes: ['Functions that save `fs0` and others use the forms for the stack.', DOUBLE_WORD], see: ['fld', 'c.flw'] }),
]
const SHORT_FLOW: Article[] = [
  short16({ 'c.j': '1b', 'c.jal': '1b' }, 'Jump to a label, compressed', 'Jumps to a label. `c.jal` also keeps the address of the next instruction in `ra`, so it calls a function.', 'pc = address of label       c.j, c.jal\nra = pc + 2                 c.jal', 'li   a0, 6\nc.jal square\nmv   a1, a0             # a1 = 36\nc.j  1f\nli   a1, 0              # skipped\n1:\nli   a7, 10\necall\n\nsquare:\nmul  a0, a0, a0\nret', {
    notes: ['The return address is 2 bytes on, not 4.', 'If the label is too far away, the assembler uses [[jal]].', '`c.jal` exists only in RV32. RV64 uses its code for `c.addiw`.'], see: ['j', 'jal', 'call', 'c.jr'] }),
  short16({ 'c.jr': 'ra', 'c.jalr': 'a0' }, 'Jump to a register, compressed', 'Jumps to the address in a register. `c.jalr` also keeps the address of the next instruction in `ra`.', 'pc = rs1 & ~1               c.jr, c.jalr\nra = pc + 2                 c.jalr', 'la   t0, three\nc.jalr t0\nmv   a1, a0             # a1 = 3\nli   a7, 10\necall\n\nthree:\nli   a0, 3\nc.jr ra', {
    notes: ['`c.jr ra` is the short form of [[ret]].', 'There is no offset. With one, use [[jalr]].'], see: ['ret', 'jr', 'jalr'] }),
  short16({ 'c.beqz': 'a0, 1b', 'c.bnez': 'a0, 1b' }, 'Compare with zero and branch, compressed', 'Jumps to a label if a register is 0, or if it is not.', 'if (rs1 == 0) goto label        c.beqz\nif (rs1 != 0) goto label        c.bnez', '# 4 + 3 + 2 + 1\nli   a0, 0\nli   a1, 4\n1:\nc.add a0, a1\nc.addi a1, -1\nc.bnez a1, 1b\nmv   a2, a0             # a2 = 10', {
    notes: ['If the label is too far away, the assembler uses [[beq]] or [[bne]].', 'Other comparisons have no short form. Counting down to 0 makes a loop smaller.'], see: ['beqz', 'beq', 'bne', 'c.j'] }),
  short16({ 'c.ebreak': '' }, 'Breakpoint, compressed', 'Stops the program and calls the debugger.', 'raise a breakpoint exception', '', {
    notes: ['A debugger needs it to replace an instruction of 2 bytes without touching the next one.', 'It does not start a semihosting call. That needs the long [[ebreak]].'], see: ['ebreak'] }),
]

export const SECTIONS: Section[] = [
  { title: 'Arithmetic', articles: ARITHMETIC }, { title: 'Comparisons', articles: COMPARE }, { title: 'Logic', articles: LOGIC }, { title: 'Shifts', articles: SHIFTS },
  { title: 'Loads', articles: LOADS }, { title: 'Stores', articles: STORES }, { title: 'Branches', articles: BRANCHES }, { title: 'Jumps', articles: JUMPS },
  { title: 'Multiplication (M)', articles: MULTIPLY }, { title: 'Division (M)', articles: DIVIDE }, { title: 'Atomic (A)', articles: ATOMIC }, { title: 'System', articles: SYSTEM }, { title: 'Machine mode', articles: MACHINE },
  { title: 'Address calculation (Zba)', articles: ADDRESSES }, { title: 'Bit manipulation (Zbb)', articles: BITS }, { title: 'Single bits (Zbs)', articles: SINGLE }, { title: 'Conditional zero (Zicond)', articles: CONDITIONAL },
  { title: 'Floating point: memory (F)', articles: FLOAT_MEMORY }, { title: 'Floating point: arithmetic (F)', articles: FLOAT_ARITHMETIC }, { title: 'Floating point: copies and signs (F)', articles: FLOAT_SIGNS }, { title: 'Floating point: comparisons (F)', articles: FLOAT_COMPARE }, { title: 'Floating point: conversion (F)', articles: FLOAT_CONVERT },
  { title: 'Double precision: memory (D)', articles: DOUBLE_MEMORY }, { title: 'Double precision: arithmetic (D)', articles: DOUBLE_ARITHMETIC }, { title: 'Double precision: copies and signs (D)', articles: DOUBLE_SIGNS }, { title: 'Double precision: comparisons (D)', articles: DOUBLE_COMPARE }, { title: 'Double precision: conversion (D)', articles: DOUBLE_CONVERT },
  { title: 'Control registers (Zicsr)', articles: CONTROL },
  { title: 'Compressed: constants (C)', articles: SHORT_VALUES }, { title: 'Compressed: arithmetic (C)', articles: SHORT_ARITHMETIC }, { title: 'Compressed: memory (C)', articles: SHORT_MEMORY }, { title: 'Compressed: floating point (C)', articles: SHORT_FLOATS }, { title: 'Compressed: jumps (C)', articles: SHORT_FLOW },
  { title: 'Pseudo: constants and registers', articles: VALUES }, { title: 'Pseudo: comparisons', articles: SETS }, { title: 'Pseudo: branches and calls', articles: FLOW },
]
