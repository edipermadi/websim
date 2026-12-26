export const SERVICES: [string, string][] = [
  ['svc #0', 'Linux system call, with its number in x8. 64, write: print x2 bytes from the address in x1, with x0 = 1. 93, exit: end with the code in x0'],
  ['svc #1', 'Print the character in x0'], ['svc #2', 'Print x0 as a signed integer'], ['svc #3', 'Print the zero-terminated string at x0'], ['svc #4', 'Print x0 in hexadecimal'],
]
/** Register names, their use and who must preserve them. */
export const ABI: [string, string][] = [
  ['w0-w30', 'The low halves of x0-x30. Writing one clears the upper half'], ['x0-x7', 'Arguments; x0 also holds the result. A function may change them'],
  ['x8', 'The number of a system call, or the address for a large result'], ['x9-x15', 'Temporary; a function may change them'], ['x16-x18', 'Used by linkers and operating systems. Avoid x18'],
  ['x19-x28', 'Saved; a function must preserve them'], ['x29', 'Frame pointer, also called fp; must be preserved'], ['x30', 'Link register, also called lr: the return address, set by bl'],
  ['sp', 'Stack pointer. It must be a multiple of 16 when it is used for memory access'], ['xzr, wzr', 'Always 0; writing to it has no effect'],
]
export const CONDITIONS: [string, string][] = [
  ['eq, ne', 'Equal, not equal'], ['lt, le, gt, ge', 'Signed: less, less or equal, greater, greater or equal'], ['lo, ls, hi, hs', 'Unsigned: lower, lower or same, higher, higher or same. lo is also cc, and hs is cs'],
  ['mi, pl', 'Negative; positive or zero'], ['vs, vc', 'Signed overflow, no overflow'],
]

/** One-line descriptions, shown in the inspector and the reference tab. A key can list several names. */
export const GROUPS: { title: string; entries: Record<string, string> }[] = [
  { title: 'Arithmetic', entries: {
    add: 'Add a register or a constant', adds: 'Add, and set the flags', sub: 'Subtract a register or a constant', subs: 'Subtract, and set the flags',
    cmp: 'Compare: subtract, keeping only the flags', cmn: 'Compare with a negated value: add, keeping only the flags', neg: 'Negate', negs: 'Negate, and set the flags',
    adc: 'Add with the carry flag', adcs: 'Add with the carry flag, and set the flags', sbc: 'Subtract with borrow, which is a clear carry flag', sbcs: 'Subtract with borrow, and set the flags', ngc: 'Negate with borrow', ngcs: 'Negate with borrow, and set the flags',
    adr: 'Put the address of a nearby label in a register', adrp: 'Put the address of the 4 KB page of a label in a register; add :lo12: of the label to complete it',
  } },
  { title: 'Moves and logic', entries: {
    mov: 'Copy a register or a constant', movz: 'Put 16 bits in a register and clear the rest', movn: 'Put the inverse of a shifted 16-bit constant in a register', movk: 'Replace 16 bits of a register and keep the rest', mvn: 'Invert all bits',
    and: 'Bitwise AND', ands: 'Bitwise AND, and set the flags', tst: 'Test bits: AND, keeping only the flags', orr: 'Bitwise OR', eor: 'Bitwise exclusive OR',
    bic: 'Clear the bits that are set in the last operand', bics: 'Clear bits, and set the flags', orn: 'OR with the inverse of the last operand', eon: 'Exclusive OR with the inverse of the last operand',
  } },
  { title: 'Shifts and bit fields', entries: {
    'lsl, lslv': 'Shift left', 'lsr, lsrv': 'Shift right, filling with zeros', 'asr, asrv': 'Shift right, copying the sign', 'ror, rorv': 'Rotate right',
    ubfx: 'Extract a bit field and clear the rest', sbfx: 'Extract a bit field and extend its sign', bfi: 'Insert low bits as a field and keep the rest', bfxil: 'Copy a bit field to the low bits and keep the rest', bfc: 'Clear a bit field',
    ubfiz: 'Move low bits to a field and clear the rest', sbfiz: 'Move low bits to a field, extend their sign and clear the bits below', 'ubfm, sbfm, bfm': 'The general forms behind the shifts and bit field instructions',
    'uxtb, uxth, uxtw': 'Clear the bits above a byte, halfword or word', 'sxtb, sxth, sxtw': 'Extend the sign of a byte, halfword or word', extr: 'Extract a register from the bits of a pair of registers',
    rbit: 'Reverse the order of the bits', 'rev, rev64': 'Reverse the order of the bytes', rev16: 'Reverse the bytes in each halfword', rev32: 'Reverse the bytes in each word', clz: 'Count leading zeros', cls: 'Count the bits below the sign that are equal to it',
  } },
  { title: 'Multiply and divide', entries: {
    mul: 'Multiply', madd: 'Multiply two registers and add a third', msub: 'Multiply two registers and subtract from a third', mneg: 'Multiply and negate',
    'smull, umull': 'Multiply two words to 64 bits, signed or unsigned', 'smnegl, umnegl': 'Multiply two words to 64 bits and negate', 'smaddl, umaddl': 'Multiply two words and add to a 64-bit register', 'smsubl, umsubl': 'Multiply two words and subtract from a 64-bit register',
    'smulh, umulh': 'High 64 bits of a 128-bit product, signed or unsigned', sdiv: 'Signed division, rounding toward zero; by zero gives 0', udiv: 'Unsigned division; by zero gives 0',
    'crc32b, crc32h, crc32w, crc32x': 'Update a CRC-32 checksum with 1, 2, 4 or 8 bytes', 'crc32cb, crc32ch, crc32cw, crc32cx': 'Update a CRC-32C checksum with 1, 2, 4 or 8 bytes',
  } },
  { title: 'Conditions', entries: {
    csel: 'Choose between two registers', csinc: 'Choose a register, or another one plus 1', csinv: 'Choose a register, or the inverse of another', csneg: 'Choose a register, or the negative of another',
    cset: 'Set to 1 if the condition is true, otherwise to 0', csetm: 'Set all bits if the condition is true, otherwise clear them', cinc: 'Add 1 if the condition is true', cinv: 'Invert if the condition is true', cneg: 'Negate if the condition is true',
    'ccmp, ccmn': 'Compare if the condition is true, otherwise set the flags to a constant',
  } },
  { title: 'Loads and stores', entries: {
    ldr: 'Load a register. With =value, load any constant or address', str: 'Store a register', ldrb: 'Load a byte and clear the upper bits', strb: 'Store the low byte', ldrh: 'Load a halfword and clear the upper bits', strh: 'Store the low halfword',
    ldrsb: 'Load a byte and extend its sign', ldrsh: 'Load a halfword and extend its sign', ldrsw: 'Load a word and extend its sign',
    ldp: 'Load two registers', stp: 'Store two registers', ldpsw: 'Load two words and extend their signs', 'ldnp, stnp': 'Load or store two registers, without keeping the data in the cache',
    'ldur, ldurb, ldurh, ldursb, ldursh, ldursw': 'Load with a small offset that need not be a multiple of the size', 'stur, sturb, sturh': 'Store with a small offset that need not be a multiple of the size',
    'ldtr, ldtrb, ldtrh, ldtrsb, ldtrsh, ldtrsw': 'Load with the rights of user mode', 'sttr, sttrb, sttrh': 'Store with the rights of user mode', 'prfm, prfum': 'Ask for data to be put in the cache; no effect here',
  } },
  { title: 'Exclusive and ordered access', entries: {
    'ldxr, ldxrb, ldxrh, ldxp': 'Load and watch the address, to change it in one step', 'stxr, stxrb, stxrh, stxp': 'Store if nothing touched the watched address; the first register becomes 0 on success, 1 on failure',
    'ldaxr, ldaxrb, ldaxrh, ldaxp': 'Load exclusive, before all later accesses', 'stlxr, stlxrb, stlxrh, stlxp': 'Store exclusive, after all earlier accesses', 'ldar, ldarb, ldarh': 'Load, before all later accesses', 'stlr, stlrb, stlrh': 'Store, after all earlier accesses',
    clrex: 'Stop watching the address', 'dmb, dsb': 'Order memory accesses; no effect here', isb: 'Fetch the next instructions again; no effect here',
  } },
  { title: 'Branches', entries: {
    b: 'Branch', 'b.cond': 'Branch if the condition is true, for example b.eq', bl: 'Call a function: branch, and put the return address in x30', blr: 'Call the function whose address is in a register', br: 'Branch to the address in a register', ret: 'Return to the address in x30',
    cbz: 'Branch if the register is zero', cbnz: 'Branch if the register is not zero', tbz: 'Branch if one bit is 0', tbnz: 'Branch if one bit is 1',
  } },
  { title: 'System', entries: {
    svc: 'Call the system for a service', brk: 'Stop at a breakpoint', hlt: 'Call the debugger: hlt #0xf000 is semihosting', udf: 'Always undefined', nop: 'Do nothing', 'yield, wfe, wfi, sev, sevl, hint': 'Hints for the processor; no effect here',
    mrs: 'Read a system register: nzcv, the flags, or tpidr_el0', msr: 'Write a system register: nzcv, the flags, or tpidr_el0',
  } },
]
const ALL = new Map(GROUPS.flatMap((g) => Object.entries(g.entries).flatMap(([names, text]) => names.split(', ').map((n) => [n, text] as const))))
/** What an instruction does, by the name that is shown. */
export const describeOp = (name: string): string => ALL.get(/^b\.../.test(name) ? 'b.cond' : name) ?? 'Not an A64 instruction that this simulator knows'
