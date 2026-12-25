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
  { title: 'Floating point', entries: {
    vmov: 'Copy between floating-point and core registers, or load a small constant', vldr: 'Load a floating-point register', vstr: 'Store a floating-point register',
    vldmia: 'Load consecutive floating-point registers', vldmdb: 'Load consecutive floating-point registers from below the base', vstmia: 'Store consecutive floating-point registers', vstmdb: 'Store consecutive floating-point registers below the base',
    vpush: 'Store floating-point registers on the stack', vpop: 'Load floating-point registers from the stack',
    vadd: 'Add', vsub: 'Subtract', vmul: 'Multiply', vnmul: 'Multiply and negate', vdiv: 'Divide', vsqrt: 'Square root', vabs: 'Absolute value', vneg: 'Negate',
    vmla: 'Multiply, round, then add to the destination', vmls: 'Multiply, round, then subtract from the destination', vnmla: 'Negated multiply-accumulate', vnmls: 'Multiply, then subtract the destination',
    vfma: 'Fused multiply-add with a single rounding', vfms: 'Fused multiply-subtract with a single rounding', vfnma: 'Negated fused multiply-add', vfnms: 'Fused multiply, minus the destination',
    vcmp: 'Compare and set the FPSCR flags', vcmpe: 'Compare, raising invalid operation for any NaN', vcvt: 'Convert between types, destination first; to integer it truncates', vcvtr: 'Convert to integer using the FPSCR rounding mode',
    vmrs: 'Read FPSCR, or copy its flags to the core flags', vmsr: 'Write FPSCR' } },
  { title: 'NEON arithmetic (ARMv7-A only)', entries: {
    vaddl: 'Add, giving lanes twice as wide', vaddw: 'Add narrow lanes to wide ones', vsubl: 'Subtract, giving lanes twice as wide', vsubw: 'Subtract narrow lanes from wide ones',
    vhadd: 'Add and halve', vrhadd: 'Add and halve, rounding', vhsub: 'Subtract and halve', vqadd: 'Add, saturating', vqsub: 'Subtract, saturating',
    vaddhn: 'Add and keep the top half of each lane', vraddhn: 'Add and keep the rounded top half', vsubhn: 'Subtract and keep the top half of each lane', vrsubhn: 'Subtract and keep the rounded top half',
    vpadd: 'Add neighbouring lanes', vpaddl: 'Add neighbouring lanes into wider ones', vpadal: 'Add neighbouring lanes, then accumulate', vpmax: 'Larger of each pair of neighbours', vpmin: 'Smaller of each pair of neighbours',
    vmax: 'Larger of two lanes', vmin: 'Smaller of two lanes', vabd: 'Absolute difference', vabdl: 'Absolute difference, giving wider lanes', vaba: 'Absolute difference, then accumulate', vabal: 'Absolute difference, then accumulate in wider lanes',
    vmull: 'Multiply, giving lanes twice as wide', vmlal: 'Multiply, then add to wider lanes', vmlsl: 'Multiply, then subtract from wider lanes',
    vqdmulh: 'Double the product and keep the top half, saturating', vqrdmulh: 'Double the product and keep the rounded top half, saturating', vqdmull: 'Double the product in wider lanes, saturating', vqdmlal: 'Double the product, then add to wider lanes, saturating', vqdmlsl: 'Double the product, then subtract from wider lanes, saturating',
    vqabs: 'Absolute value, saturating', vqneg: 'Negate, saturating', vrecpe: 'Estimate 1/x', vrecps: 'Refine a 1/x estimate: 2 - a*b', vrsqrte: 'Estimate 1/sqrt(x)', vrsqrts: 'Refine a 1/sqrt(x) estimate: (3 - a*b) / 2' } },
  { title: 'NEON logic, compare and shift', entries: {
    vand: 'Bitwise AND', vorr: 'Bitwise OR', veor: 'Bitwise exclusive OR', vbic: 'Clear the bits that are set in the operand', vorn: 'OR with the complement of the operand', vmvn: 'Bitwise NOT',
    vbsl: 'Select bits: the destination chooses first or second operand', vbit: 'Insert bits where the second operand is 1', vbif: 'Insert bits where the second operand is 0',
    vceq: 'All ones in lanes that are equal, otherwise zero', vcge: 'All ones where greater or equal, otherwise zero', vcgt: 'All ones where greater, otherwise zero', vcle: 'All ones where less or equal, otherwise zero', vclt: 'All ones where less, otherwise zero',
    vacge: 'Compare magnitudes: greater or equal', vacgt: 'Compare magnitudes: greater', vtst: 'All ones where the operands share a set bit',
    vshl: 'Shift left; a negative register amount shifts right', vrshl: 'Shift by a register, rounding', vqshl: 'Shift left, saturating', vqshlu: 'Shift signed lanes left, saturating to unsigned', vqrshl: 'Shift by a register, rounding and saturating', vshll: 'Shift left into wider lanes',
    vshr: 'Shift right', vrshr: 'Shift right, rounding', vsra: 'Shift right, then accumulate', vrsra: 'Shift right with rounding, then accumulate', vsli: 'Shift left and insert, keeping the low bits', vsri: 'Shift right and insert, keeping the high bits',
    vshrn: 'Shift right into narrower lanes', vrshrn: 'Shift right with rounding into narrower lanes', vqshrn: 'Shift right into narrower lanes, saturating', vqrshrn: 'Shift right with rounding into narrower lanes, saturating', vqshrun: 'Shift right into narrower unsigned lanes, saturating', vqrshrun: 'Shift right with rounding into narrower unsigned lanes, saturating',
    vcls: 'Count leading bits equal to the sign', vclz: 'Count leading zeros in each lane', vcnt: 'Count set bits in each byte' } },
  { title: 'NEON data movement', entries: {
    vld1: 'Load elements in order', vld2: 'Load pairs, splitting them over two registers', vld3: 'Load triples, splitting them over three registers', vld4: 'Load groups of four, splitting them over four registers',
    vst1: 'Store elements in order', vst2: 'Store two registers interleaved', vst3: 'Store three registers interleaved', vst4: 'Store four registers interleaved',
    vdup: 'Copy one value to every lane', vext: 'Extract a register from the middle of a pair', vswp: 'Swap two registers', vtrn: 'Transpose pairs of lanes', vzip: 'Interleave two registers', vuzp: 'Separate interleaved lanes',
    vrev16: 'Reverse lanes within halfwords', vrev32: 'Reverse lanes within words', vrev64: 'Reverse lanes within doublewords', vtbl: 'Look up bytes in a table; out of range gives 0', vtbx: 'Look up bytes in a table; out of range keeps the old byte',
    vmovl: 'Widen each lane', vmovn: 'Narrow each lane, dropping the top half', vqmovn: 'Narrow each lane, saturating', vqmovun: 'Narrow signed lanes to unsigned, saturating' } },
  { title: 'System', entries: {
    mrs: 'Read a special register', msr: 'Write a special register', cpsid: 'Set PRIMASK or FAULTMASK', cpsie: 'Clear PRIMASK or FAULTMASK',
    dmb: 'Data memory barrier (no effect here)', dsb: 'Data synchronisation barrier (no effect here)', isb: 'Instruction synchronisation barrier (no effect here)',
    nop: 'Do nothing', wfi: 'Wait for interrupt (no effect here)', wfe: 'Wait for event (no effect here)', sev: 'Send event (no effect here)', yield: 'Yield hint (no effect here)',
    pld: 'Preload data hint (no effect here)', pli: 'Preload instruction hint (no effect here)' } },
]

const ALL: Record<string, string> = Object.assign({}, ...GROUPS.map((g) => g.entries))
export const describeOp = (op: string): string => ALL[op.replace(/^(vmov|vdup)(core|pair|lane)$/, '$1')] ?? (ALL[op.replace(/t$/, '')] ? `${ALL[op.replace(/t$/, '')]} (unprivileged)` : 'Undefined instruction')

export const TARGETS = [
  ['.thumb', 'Thumb-2 code. The default, for Cortex-M3 (ARMv7-M)'],
  ['.arm', '32-bit ARM code. Selects ARMv7-A, which runs both ARM and Thumb'],
  ['.cpu', 'Names the target: cortex-m3, cortex-m4, cortex-m7, or cortex-a15, which starts in ARM state'],
  ['.fpu', 'Names the FPU: fpv4-sp-d16 (single precision), fpv5-d16 (with double), or neon-vfpv4 (with double and NEON, Cortex-A only)'],
  ['blx label', 'Calls code in the other instruction set; bx lr returns and switches back'],
] as const

export const SERVICES = [
  ['svc #0', 'Exit; r0 is the exit code'],
  ['svc #1', 'Print the character in r0'],
  ['svc #2', 'Print r0 as a signed integer'],
  ['svc #3', 'Print the zero-terminated string at r0'],
  ['svc #4', 'Print r0 in hexadecimal'],
  ['svc #5', 'Print s0 as a decimal number'],
  ['svc #6', 'Print d0 as a decimal number'],
] as const
