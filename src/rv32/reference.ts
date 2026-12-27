export const SERVICES: [string, string][] = [
  ['1', 'Print a0 as a signed integer'], ['4', 'Print the zero-terminated string at a0'], ['10', 'Exit'], ['11', 'Print the character in a0'],
  ['34', 'Print a0 in hexadecimal'], ['35', 'Print a0 in binary'], ['36', 'Print a0 as an unsigned integer'],
  ['64', 'Print a2 bytes from the address in a1, with a0 = 1, as on Linux'], ['93', 'Exit with the code in a0, as on Linux'],
]

/** Register names, their numbers, their use and who must preserve them. */
export const ABI: [string, string][] = [
  ['zero', 'x0. Always 0; writing to it has no effect'], ['ra', 'x1. Return address, set by call and jal'], ['sp', 'x2. Stack pointer; a function must preserve it'],
  ['gp, tp', 'x3, x4. Used by compilers and operating systems'], ['t0-t6', 'x5-x7, x28-x31. Temporary; a function may change them'],
  ['s0-s11', 'x8, x9, x18-x27. Saved; a function must preserve them. s0 is also called fp'], ['a0-a7', 'x10-x17. Arguments; a0 and a1 also hold the result. A function may change them'],
]

/** One-line descriptions, shown in the inspector and the reference tab. */
export const GROUPS: { title: string; entries: Record<string, string> }[] = [
  { title: 'Arithmetic', entries: {
    add: 'Add two registers', addi: 'Add a constant, -2048 to 2047', sub: 'Subtract rs2 from rs1',
    lui: 'Put a constant in the upper 20 bits and clear the lower 12', auipc: 'Add a constant for the upper 20 bits to the pc',
    slt: 'Set rd to 1 if rs1 < rs2, signed, otherwise to 0', slti: 'Set rd to 1 if rs1 is less than a constant, signed, otherwise to 0',
    sltu: 'Set rd to 1 if rs1 < rs2, unsigned, otherwise to 0', sltiu: 'Set rd to 1 if rs1 is less than a constant, unsigned, otherwise to 0',
  } },
  { title: 'Logic and shifts', entries: {
    and: 'Bitwise AND', andi: 'Bitwise AND with a constant', or: 'Bitwise OR', ori: 'Bitwise OR with a constant', xor: 'Bitwise exclusive OR', xori: 'Bitwise exclusive OR with a constant',
    sll: 'Shift left by the low 5 bits of rs2', slli: 'Shift left by a constant', srl: 'Shift right by the low 5 bits of rs2, filling with zeros', srli: 'Shift right by a constant, filling with zeros',
    sra: 'Shift right by the low 5 bits of rs2, copying the sign', srai: 'Shift right by a constant, copying the sign',
  } },
  { title: 'Loads and stores', entries: {
    lw: 'Load a word', lh: 'Load a halfword and extend its sign', lhu: 'Load a halfword and clear the upper bits', lb: 'Load a byte and extend its sign', lbu: 'Load a byte and clear the upper bits',
    sw: 'Store a word', sh: 'Store the low halfword of rs2', sb: 'Store the low byte of rs2',
  } },
  { title: 'Branches and jumps', entries: {
    beq: 'Branch if equal', bne: 'Branch if not equal', blt: 'Branch if rs1 < rs2, signed', bge: 'Branch if rs1 ≥ rs2, signed', bltu: 'Branch if rs1 < rs2, unsigned', bgeu: 'Branch if rs1 ≥ rs2, unsigned',
    jal: 'Jump, and put the address of the next instruction in rd', jalr: 'Jump to an address in a register, and put the address of the next instruction in rd',
  } },
  { title: 'Multiply and divide (M)', entries: {
    mul: 'Multiply, keeping the low 32 bits', mulh: 'High 32 bits of a signed product', mulhu: 'High 32 bits of an unsigned product', mulhsu: 'High 32 bits of signed rs1 times unsigned rs2',
    div: 'Signed division, rounding toward zero; by zero gives -1', divu: 'Unsigned division; by zero gives 0xffffffff', rem: 'Signed remainder; by zero gives rs1', remu: 'Unsigned remainder; by zero gives rs1',
  } },
  { title: 'Address calculation (Zba)', entries: { sh1add: 'Add rs1 * 2 to rs2', sh2add: 'Add rs1 * 4 to rs2', sh3add: 'Add rs1 * 8 to rs2' } },
  { title: 'Bit manipulation (Zbb)', entries: {
    andn: 'AND with the inverse of rs2', orn: 'OR with the inverse of rs2', xnor: 'Inverse of exclusive OR',
    clz: 'Count the zeros above the highest 1 bit', ctz: 'Count the zeros below the lowest 1 bit', cpop: 'Count the bits that are 1',
    min: 'Smaller of two signed numbers', minu: 'Smaller of two unsigned numbers', max: 'Larger of two signed numbers', maxu: 'Larger of two unsigned numbers',
    rol: 'Rotate left by the low 5 bits of rs2', ror: 'Rotate right by the low 5 bits of rs2', rori: 'Rotate right by a constant',
    rev8: 'Reverse the order of the bytes', 'orc.b': 'Set each byte that is not 0 to 0xff',
    'sext.b': 'Extend the sign of the low byte', 'sext.h': 'Extend the sign of the low halfword', 'zext.h': 'Keep the low halfword and clear the upper bits',
  } },
  { title: 'Single bits (Zbs)', entries: {
    bset: 'Set the bit that rs2 gives', bseti: 'Set one bit', bclr: 'Clear the bit that rs2 gives', bclri: 'Clear one bit', binv: 'Invert the bit that rs2 gives', binvi: 'Invert one bit', bext: 'Get the bit that rs2 gives, as 0 or 1', bexti: 'Get one bit, as 0 or 1',
  } },
  { title: 'Conditional zero (Zicond)', entries: { 'czero.eqz': 'Set rd to 0 if rs2 is 0, otherwise to rs1', 'czero.nez': 'Set rd to 0 if rs2 is not 0, otherwise to rs1' } },
  { title: 'Compressed (C)', entries: {
    'c.li': 'Load a constant from -32 to 31', 'c.lui': 'Put a constant in bits 12 to 17 and extend its sign', 'c.mv': 'Copy a register',
    'c.addi': 'Add a constant, -32 to 31', 'c.nop': 'Do nothing', 'c.addi16sp': 'Move the stack pointer by a multiple of 16', 'c.addi4spn': 'Calculate an address on the stack',
    'c.add': 'Add rs2 to rd', 'c.sub': 'Subtract rs2 from rd', 'c.and': 'Bitwise AND of rd and rs2', 'c.or': 'Bitwise OR of rd and rs2', 'c.xor': 'Bitwise exclusive OR of rd and rs2',
    'c.andi': 'Bitwise AND with a constant, -32 to 31', 'c.slli': 'Shift rd left by a constant', 'c.srli': 'Shift rd right by a constant, filling with zeros', 'c.srai': 'Shift rd right by a constant, copying the sign',
    'c.lw': 'Load a word', 'c.sw': 'Store a word', 'c.lwsp': 'Load a word from the stack', 'c.swsp': 'Store a word on the stack',
    'c.j': 'Jump', 'c.jal': 'Jump, and put the address of the next instruction in ra', 'c.jr': 'Jump to the address in a register', 'c.jalr': 'Jump to the address in a register, and put the address of the next instruction in ra',
    'c.beqz': 'Branch if a register is 0', 'c.bnez': 'Branch if a register is not 0', 'c.ebreak': 'Stop at a breakpoint',
  } },
  { title: 'System', entries: {
    ecall: 'Ask the system for a service, chosen by a7', ebreak: 'Stop at a breakpoint', fence: 'Order memory accesses; no effect here',
  } },
  { title: 'Pseudo-instructions', entries: {
    'li rd, n': 'Load any 32-bit constant: addi, lui, or both', 'la rd, label': 'Load an address: auipc and addi', 'mv rd, rs': 'Copy a register: addi with 0', 'nop': 'Do nothing: addi zero, zero, 0',
    'not, neg': 'Invert all bits: xori with -1; negate: sub from zero', 'seqz, snez': 'Set rd to 1 if rs is zero, or not zero', 'sltz, sgtz': 'Set rd to 1 if rs is negative, or positive',
    'j label': 'Jump: jal zero', 'jr rs': 'Jump to an address: jalr zero', 'call label': 'Call a function: jal ra', 'ret': 'Return: jalr zero, 0(ra)', 'tail label': 'Jump to a function that returns to your caller',
    'beqz, bnez': 'Compare with zero and branch; also blez, bgez, bltz, bgtz', 'bgt, ble': 'blt and bge with the registers swapped; also bgtu, bleu', 'lw rd, label': 'Load from a label: auipc and lw', 'sw rs, label, t0': 'Store to a label, using t0 for the address',
    'sext.b, zext.b': 'Extend a byte to 32 bits, signed or unsigned; also sext.h, zext.h',
  } },
]
const ALL = new Map(GROUPS.flatMap((g) => Object.entries(g.entries)))
export const describeOp = (op: string): string => ALL.get(op) ?? 'Not an instruction that the simulator knows'
