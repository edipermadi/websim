import { ATOMIC_NAMES } from './isa'

export const SERVICES: [string, string][] = [
  ['svc #0', 'Linux system call, with its number in x8. 64, write: print x2 bytes from the address in x1, with x0 = 1. 93, exit: end with the code in x0'],
  ['svc #1', 'Print the character in x0'], ['svc #2', 'Print x0 as a signed integer'], ['svc #3', 'Print the zero-terminated string at x0'], ['svc #4', 'Print x0 in hexadecimal'],
  ['svc #5', 'Print the single-precision number in s0'], ['svc #6', 'Print the double-precision number in d0'],
  ['svc #7', 'Wait for a character and put it in x0'], ['svc #8', 'Wait for a line and store it at x0, whose size is in x1; x0 becomes its length'], ['svc #9', 'Wait for a line and put the integer in it in x0'],
]
/** Register names, their use and who must preserve them. */
export const ABI: [string, string][] = [
  ['w0-w30', 'The low halves of x0-x30. Writing one clears the upper half'], ['x0-x7', 'Arguments; x0 also holds the result. A function may change them'],
  ['x8', 'The number of a system call, or the address for a large result'], ['x9-x15', 'Temporary; a function may change them'], ['x16-x18', 'Used by linkers and operating systems. Avoid x18'],
  ['x19-x28', 'Saved; a function must preserve them'], ['x29', 'Frame pointer, also called fp; must be preserved'], ['x30', 'Link register, also called lr: the return address, set by bl'],
  ['sp', 'Stack pointer. It must be a multiple of 16 when it is used for memory access'], ['xzr, wzr', 'Always 0; writing to it has no effect'],
  ['v0-v31', 'Vectors of 128 bits. b, h, s, d and q name the low 8 to 128 bits; writing those clears the rest'], ['v0-v7', 'Floating-point arguments; d0 or s0 also holds the result'], ['v8-v15', 'A function must preserve the low halves, d8-d15'], ['v16-v31', 'Temporary; a function may change them'],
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
  { title: 'Atomic access', entries: {
    ldadd: 'Add to memory in one step, and load the old value', ldset: 'Set bits in memory in one step, and load the old value', ldclr: 'Clear bits in memory in one step, and load the old value', ldeor: 'Flip bits in memory in one step, and load the old value',
    'ldsmax, ldumax': 'Keep the larger of memory and a register, signed or unsigned, and load the old value', 'ldsmin, ldumin': 'Keep the smaller of memory and a register, signed or unsigned, and load the old value',
    'stadd, stset, stclr, steor, stsmax, stumax, stsmin, stumin': 'The same without loading the old value', swp: 'Swap a register with memory in one step', cas: 'Store if memory still holds the expected value; the first register becomes what was there', casp: 'The same for two registers at once',
  } },
  { title: 'Branches', entries: {
    b: 'Branch', 'b.cond': 'Branch if the condition is true, for example b.eq', bl: 'Call a function: branch, and put the return address in x30', blr: 'Call the function whose address is in a register', br: 'Branch to the address in a register', ret: 'Return to the address in x30',
    cbz: 'Branch if the register is zero', cbnz: 'Branch if the register is not zero', tbz: 'Branch if one bit is 0', tbnz: 'Branch if one bit is 1',
  } },
  { title: 'System', entries: {
    svc: 'Call the system for a service', brk: 'Stop at a breakpoint', hlt: 'Call the debugger: hlt #0xf000 is semihosting', udf: 'Always undefined', nop: 'Do nothing', 'yield, wfe, wfi, sev, sevl, hint': 'Hints for the processor. Only wfi has an effect here: in programs for EL1, it waits for an interrupt',
    mrs: 'Read a system register, such as nzcv or, at EL1, esr_el1', msr: 'Write a system register, or a constant to daifset, daifclr or spsel', eret: 'Return from an exception: continue at elr_el1 with the state in spsr_el1',
  } },
]
/** The same for floating-point and vector registers, where some names mean something else. */
export const VECTOR_GROUPS: typeof GROUPS = [
  { title: 'Floating-point arithmetic', entries: {
    fadd: 'Add floating-point numbers', fsub: 'Subtract floating-point numbers', fmul: 'Multiply floating-point numbers', fdiv: 'Divide floating-point numbers', fnmul: 'Multiply and negate', fsqrt: 'Square root', fabs: 'Absolute value: clear the sign', fneg: 'Change the sign', fabd: 'Absolute difference',
    fmadd: 'd = a + n * m, rounded once', fmsub: 'd = a - n * m, rounded once', fnmadd: 'd = -a - n * m, rounded once', fnmsub: 'd = -a + n * m, rounded once', fmla: 'Multiply and add to the destination, rounded once', fmls: 'Multiply and subtract from the destination, rounded once',
    'fmax, fmin': 'Larger or smaller number; NaN if either is NaN', 'fmaxnm, fminnm': 'Larger or smaller number; ignores a quiet NaN', fmulx: 'Multiply, where 0 times infinity gives 2',
    'frecpe, frsqrte': 'Estimate of 1/x or 1/sqrt(x), good to about 8 bits', 'frecps, frsqrts': 'Correction step that makes such an estimate better', frecpx: 'Power of two near 1/x, to scale numbers', 'urecpe, ursqrte': 'Estimate of 1/x or 1/sqrt(x) for fixed-point numbers',
  } },
  { title: 'Floating-point moves and conversions', entries: {
    fmov: 'Copy a floating-point register, a constant, or the bits of a general register', fcvt: 'Convert between half, single and double precision', 'scvtf, ucvtf': 'Convert a signed or unsigned integer, or fixed-point number, to floating point',
    'fcvtzs, fcvtzu': 'Convert to a signed or unsigned integer, rounding toward zero', 'fcvtns, fcvtnu': 'Convert to an integer, rounding to nearest, ties to even', 'fcvtas, fcvtau': 'Convert to an integer, rounding to nearest, ties away from zero', 'fcvtps, fcvtpu': 'Convert to an integer, rounding up', 'fcvtms, fcvtmu': 'Convert to an integer, rounding down',
    frintz: 'Round to a whole number, toward zero', frintn: 'Round to the nearest whole number, ties to even', frinta: 'Round to the nearest whole number, ties away from zero', frintp: 'Round up to a whole number', frintm: 'Round down to a whole number', 'frinti, frintx': 'Round to a whole number as fpcr says; frintx reports if that changed it',
    fcvtl: 'Convert each lane to the next larger format', fcvtn: 'Convert each lane to the next smaller format', fcvtxn: 'Convert doubles to singles, rounding to odd, so that a later rounding stays correct',
  } },
  { title: 'Floating-point comparisons', entries: {
    fcmp: 'Compare, and set the flags', fcmpe: 'Compare, and set the flags; any NaN is an invalid operation', 'fccmp, fccmpe': 'If the condition is true, compare; otherwise set the flags to the constant', fcsel: 'Choose one of two registers by a condition',
    'fcmeq, fcmgt, fcmge, fcmlt, fcmle': 'Compare lanes: all ones if true, otherwise 0', 'facgt, facge': 'Compare the absolute values of lanes',
  } },
  { title: 'Vector arithmetic', entries: {
    add: 'Add lanes', sub: 'Subtract lanes', mul: 'Multiply lanes', mla: 'Multiply lanes and add to the destination', mls: 'Multiply lanes and subtract from the destination', neg: 'Negate lanes', abs: 'Absolute value of lanes', pmul: 'Multiply bytes as polynomials, without carries',
    'smax, umax': 'Larger of two lanes, signed or unsigned', 'smin, umin': 'Smaller of two lanes, signed or unsigned', 'sabd, uabd': 'Absolute difference of lanes', 'saba, uaba': 'Absolute difference of lanes, added to the destination', 'shadd, uhadd': 'Average of lanes, rounded down', 'srhadd, urhadd': 'Average of lanes, rounded', 'shsub, uhsub': 'Half of the difference of lanes',
    'sqadd, uqadd': 'Add lanes, stopping at the largest or smallest value', 'sqsub, uqsub': 'Subtract lanes, stopping at the largest or smallest value', 'sqabs, sqneg': 'Absolute value or negation, stopping at the largest value', suqadd: 'Add unsigned lanes to signed ones, stopping at the largest value', usqadd: 'Add signed lanes to unsigned ones, stopping at the limits',
    sqdmulh: 'Upper half of twice the product', sqrdmulh: 'Upper half of twice the product, rounded',
  } },
  { title: 'Vectors: wider and narrower results', entries: {
    'saddl, uaddl': 'Add lanes to a result of twice the size', 'ssubl, usubl': 'Subtract lanes to a result of twice the size', 'saddw, uaddw': 'Add narrow lanes to wide ones', 'ssubw, usubw': 'Subtract narrow lanes from wide ones', 'smull, umull': 'Multiply lanes to a result of twice the size', 'smlal, umlal': 'Multiply lanes and add to lanes of twice the size', 'smlsl, umlsl': 'Multiply lanes and subtract from lanes of twice the size', 'sabdl, uabdl': 'Absolute difference, in lanes of twice the size', 'sabal, uabal': 'Absolute difference, added to lanes of twice the size',
    'sdot, udot': 'Four products of bytes, signed or unsigned, added to each 32-bit lane', sqdmull: 'Twice the product, in lanes of twice the size', sqdmlal: 'Twice the product, added to lanes of twice the size', sqdmlsl: 'Twice the product, subtracted from lanes of twice the size', pmull: 'Multiply lanes as polynomials, to lanes of twice the size', 'sxtl, uxtl': 'Extend lanes to twice the size', 'sshll, ushll': 'Extend lanes to twice the size and shift left', shll: 'Shift left by the size of a lane, into lanes of twice the size',
    'addhn, raddhn': 'Upper halves of the sums; raddhn rounds', 'subhn, rsubhn': 'Upper halves of the differences; rsubhn rounds', xtn: 'Keep the lower half of each lane', 'sqxtn, uqxtn': 'Halve the size of lanes, stopping at the limits', sqxtun: 'Halve the size of signed lanes to unsigned ones, stopping at the limits',
  } },
  { title: 'Vector shifts', entries: {
    shl: 'Shift lanes left by a constant', 'sshr, ushr': 'Shift lanes right by a constant', 'srshr, urshr': 'Shift lanes right by a constant and round', 'ssra, usra': 'Shift lanes right and add to the destination', 'srsra, ursra': 'Shift lanes right, round, and add to the destination', 'sshl, ushl': 'Shift lanes by the lanes of a register; negative is to the right', 'srshl, urshl': 'Shift lanes by a register, and round to the right', 'sqshl, uqshl': 'Shift lanes left, stopping at the limits', sqshlu: 'Shift signed lanes left to unsigned ones, stopping at the limits', 'sqrshl, uqrshl': 'Shift lanes by a register, rounding and stopping at the limits',
    sli: 'Shift left and insert, keeping the low bits of the destination', sri: 'Shift right and insert, keeping the high bits of the destination', 'shrn, rshrn': 'Shift right and halve the size of lanes; rshrn rounds', 'sqshrn, uqshrn, sqrshrn, uqrshrn': 'Shift right and halve the size, stopping at the limits; the names with r round', 'sqshrun, sqrshrun': 'Shift right and halve the size of signed lanes to unsigned ones, stopping at the limits',
  } },
  { title: 'Vector logic and comparisons', entries: {
    and: 'Bitwise AND', orr: 'Bitwise OR', eor: 'Bitwise exclusive OR', bic: 'Clear the bits that are set in the last operand', orn: 'OR with the inverse of the last operand', 'mvn, not': 'Invert all bits', bsl: 'Choose bits of two registers; the destination says which', bit: 'Replace the bits that are set in the last operand', bif: 'Replace the bits that are clear in the last operand',
    'cmeq, cmgt, cmge, cmlt, cmle': 'Compare signed lanes: all ones if true, otherwise 0', 'cmhi, cmhs': 'Compare unsigned lanes: higher; higher or same', cmtst: 'All ones where two lanes have a common bit', cnt: 'Count the ones in each byte', clz: 'Count leading zeros in each lane', cls: 'Count the bits below the sign that are equal to it', rbit: 'Reverse the bits in each byte',
  } },
  { title: 'Across a vector', entries: {
    addv: 'Add all lanes', 'saddlv, uaddlv': 'Add all lanes to a sum of twice the size', 'smaxv, umaxv': 'Largest lane', 'sminv, uminv': 'Smallest lane', 'fmaxv, fminv, fmaxnmv, fminnmv': 'Largest or smallest lane', 'addp, faddp': 'Add neighbouring lanes', 'smaxp, umaxp, sminp, uminp': 'Larger or smaller of neighbouring lanes', 'fmaxp, fminp, fmaxnmp, fminnmp': 'Larger or smaller of neighbouring lanes', 'saddlp, uaddlp': 'Add neighbouring lanes to sums of twice the size', 'sadalp, uadalp': 'Add neighbouring lanes to the wider lanes of the destination',
  } },
  { title: 'Moving lanes', entries: {
    mov: 'Copy a vector or a lane', movi: 'Put a constant in every lane', mvni: 'Put the inverse of a constant in every lane', dup: 'Put one value in every lane', ins: 'Replace one lane', 'umov, smov': 'Copy a lane to a general register, unsigned or signed',
    ext: 'Take 16 bytes from the middle of two registers', 'rev16, rev32, rev64': 'Reverse the lanes in each group of 16, 32 or 64 bits', 'zip1, zip2': 'Interleave the lower or upper halves of two registers', 'uzp1, uzp2': 'Take the even or odd lanes of two registers', 'trn1, trn2': 'Pair up the even or odd lanes of two registers', tbl: 'Look up bytes in a table of 1 to 4 registers', tbx: 'Look up bytes in a table, keeping those out of range',
  } },
  { title: 'Loading and storing vectors', entries: {
    'ld1, st1': 'Load or store 1 to 4 registers, or one lane', 'ld2, st2, ld3, st3, ld4, st4': 'Load or store structures of 2 to 4 elements, with one register for each element', 'ld1r, ld2r, ld3r, ld4r': 'Load one structure and repeat it in every lane',
    'ldr, ldur, ldp, ldnp': 'Load one or two registers and clear the rest of them', 'str, stur, stp, stnp': 'Store one or two registers',
  } },
  { title: 'AES and SHA', entries: {
    aese: 'Combine a block with a round key, then the replacement of bytes and shift of rows of AES', aesd: 'The same for decryption', aesmc: 'Mix the columns of an AES block', aesimc: 'Undo the mixing of columns of an AES block',
    'sha1c, sha1p, sha1m': 'Four rounds of SHA-1, with the function choose, parity or majority', sha1h: 'Rotate a word left by 30 bits, for SHA-1', 'sha1su0, sha1su1': 'First and second step to the next four message words of SHA-1',
    sha256h: 'Four rounds of SHA-256: the first half of the state', sha256h2: 'Four rounds of SHA-256: the second half of the state', 'sha256su0, sha256su1': 'First and second step to the next four message words of SHA-256',
  } },
]
const names = (groups: typeof GROUPS) => new Map(groups.flatMap((g) => Object.entries(g.entries).flatMap(([list, text]) => list.split(', ').map((n) => [n, text] as const))))
const ALL = names(GROUPS)
const VECTOR = names(VECTOR_GROUPS)
/** Whether general registers have an instruction of this name. */
export const isInteger = (name: string): boolean => ALL.has(name) || ATOMIC_NAMES.has(name)
/** What an instruction does, by the name that is shown. `vector` is for floating-point and vector registers. */
export function describeOp(name: string, vector = false): string {
  if (vector) {
    const upper = VECTOR.get(name.replace(/2$/, ''))
    return VECTOR.get(name) ?? (upper ? `${upper}. The 2 stands for the upper half of the narrow register` : 'Not an A64 instruction that this simulator knows')
  }
  const atomic = ATOMIC_NAMES.get(name)
  if (atomic) {
    const { base, acquire, release, size } = atomic
    return `${ALL.get(base)}${size < 0 ? '' : `, for a ${['byte', 'halfword'][size]}`}${acquire && release ? '. In order with all other accesses' : acquire ? '. Before all later accesses' : release ? '. After all earlier accesses' : ''}`
  }
  return ALL.get(/^b\.../.test(name) ? 'b.cond' : name) ?? 'Not an A64 instruction that this simulator knows'
}
