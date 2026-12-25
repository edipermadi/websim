/** One-line descriptions, shown in the inspector and the reference tab. */
export const GROUPS: { title: string; entries: Record<string, string> }[] = [
  { title: 'Move and arithmetic', entries: {
    mov: 'Copy a register or constant into Rd', mvn: 'Write the bitwise NOT of the operand to Rd',
    movw: 'Write a 16-bit constant to Rd and clear the top half', movt: 'Write a 16-bit constant to the top half of Rd',
    add: 'Add', adc: 'Add with carry in', sub: 'Subtract', sbc: 'Subtract with borrow (inverted carry)', rsb: 'Reverse subtract: operand 2 minus Rn', rsc: 'Reverse subtract with borrow (ARM state only)',
    addw: 'Add a 12-bit constant', subw: 'Subtract a 12-bit constant', adr: 'Form a pc-relative address',
    mul: 'Multiply, keeping the low 32 bits', mla: 'Multiply, then add Ra', mls: 'Multiply, then subtract from Ra',
    umull: 'Unsigned 32×32 multiply, 64-bit result', smull: 'Signed 32×32 multiply, 64-bit result',
    umlal: 'Unsigned multiply, add to a 64-bit value', smlal: 'Signed multiply, add to a 64-bit value',
    udiv: 'Unsigned divide; dividing by zero gives 0', sdiv: 'Signed divide; dividing by zero gives 0' } },
  { title: 'Logic and shifts', entries: {
    and: 'Bitwise AND', orr: 'Bitwise OR', eor: 'Bitwise exclusive OR', bic: 'Clear the bits that are set in operand 2', orn: 'OR with the complement of operand 2',
    lsl: 'Logical shift left', lsr: 'Logical shift right, filling with zeros', asr: 'Arithmetic shift right, copying the sign bit', ror: 'Rotate right', rrx: 'Rotate right by one through carry' } },
  { title: 'Compare', entries: {
    cmp: 'Set flags from Rn minus operand 2', cmn: 'Set flags from Rn plus operand 2', tst: 'Set flags from Rn AND operand 2', teq: 'Set flags from Rn EOR operand 2' } },
  { title: 'Bits and bytes', entries: {
    ubfx: 'Extract a bit field, zero-extended', sbfx: 'Extract a bit field, sign-extended', bfi: 'Insert low bits of Rn into a field of Rd', bfc: 'Clear a bit field',
    sxtb: 'Sign-extend a byte', sxth: 'Sign-extend a halfword', uxtb: 'Zero-extend a byte', uxth: 'Zero-extend a halfword',
    clz: 'Count leading zeros', rbit: 'Reverse the bit order', rev: 'Reverse the byte order', rev16: 'Swap the bytes in each halfword', revsh: 'Swap the low two bytes and sign-extend',
    ssat: 'Saturate to a signed width; sets Q if it clips', usat: 'Saturate to an unsigned width; sets Q if it clips' } },
  { title: 'Load and store', entries: {
    ldr: 'Load a word', ldrb: 'Load a byte, zero-extended', ldrh: 'Load a halfword, zero-extended', ldrsb: 'Load a byte, sign-extended', ldrsh: 'Load a halfword, sign-extended',
    str: 'Store a word', strb: 'Store the low byte', strh: 'Store the low halfword', ldrd: 'Load two words into two registers', strd: 'Store two registers',
    ldm: 'Load several registers, going up in memory', stm: 'Store several registers, going up in memory', ldmdb: 'Load several registers from below the base', stmdb: 'Store several registers below the base',
    ldmib: 'Load several registers from just above the base (ARM state only)', stmib: 'Store several registers just above the base (ARM state only)',
    ldmda: 'Load several registers ending at the base (ARM state only)', stmda: 'Store several registers ending at the base (ARM state only)',
    push: 'Store registers on the stack', pop: 'Load registers from the stack',
    ldrex: 'Load a word and start exclusive access', ldrexb: 'Load a byte and start exclusive access', ldrexh: 'Load a halfword and start exclusive access',
    strex: 'Store if access is still exclusive; status 0 means success', strexb: 'Exclusive byte store', strexh: 'Exclusive halfword store', clrex: 'Drop exclusive access' } },
  { title: 'Branch and control', entries: {
    b: 'Branch, optionally on a condition', bl: 'Call: save the return address in lr, then branch', bx: 'Branch to the address in a register', blx: 'Call the address in a register, or a label in the other instruction set',
    cbz: 'Branch forward if the register is zero', cbnz: 'Branch forward if the register is not zero', tbb: 'Branch through a table of byte offsets', tbh: 'Branch through a table of halfword offsets',
    it: 'Make the next one to four instructions conditional', svc: 'Call a simulator service', bkpt: 'Pause; on ARMv7-M, #0xAB makes a semihosting call', udf: 'Permanently undefined; always faults' } },
  { title: 'System', entries: {
    mrs: 'Read a special register', msr: 'Write a special register', cpsid: 'Set PRIMASK or FAULTMASK', cpsie: 'Clear PRIMASK or FAULTMASK',
    dmb: 'Data memory barrier (no effect here)', dsb: 'Data synchronisation barrier (no effect here)', isb: 'Instruction synchronisation barrier (no effect here)',
    nop: 'Do nothing', wfi: 'Wait for interrupt (no effect here)', wfe: 'Wait for event (no effect here)', sev: 'Send event (no effect here)', yield: 'Yield hint (no effect here)',
    pld: 'Preload data hint (no effect here)', pli: 'Preload instruction hint (no effect here)' } },
]

const ALL: Record<string, string> = Object.assign({}, ...GROUPS.map((g) => g.entries))
export const describeOp = (op: string): string => ALL[op] ?? (ALL[op.replace(/t$/, '')] ? `${ALL[op.replace(/t$/, '')]} (unprivileged)` : 'Undefined instruction')

export const TARGETS = [
  ['.thumb', 'Thumb-2 code. The default, for Cortex-M3 (ARMv7-M)'],
  ['.arm', '32-bit ARM code. Selects ARMv7-A, which runs both ARM and Thumb'],
  ['.cpu', 'Names the target: cortex-m3, or cortex-a15, which starts in ARM state'],
  ['blx label', 'Calls code in the other instruction set; bx lr returns and switches back'],
] as const

export const SERVICES = [
  ['svc #0', 'Exit; r0 is the exit code'],
  ['svc #1', 'Print the character in r0'],
  ['svc #2', 'Print r0 as a signed integer'],
  ['svc #3', 'Print the zero-terminated string at r0'],
  ['svc #4', 'Print r0 in hexadecimal'],
] as const
