import { NEON } from './neon'
import { CALLS, DIRECTIVES } from './programming'
import type { Chapter } from './types'

export const CHAPTERS: Chapter[] = [
  { id: 'overview', title: 'What Thumb-2 is', blocks: [
    'ARM processors have two 32-bit instruction sets that work on the same registers. In ARM state every instruction is 32 bits long. In Thumb state, instructions are 16 or 32 bits and can be mixed freely.',
    'The original Thumb had almost only 16-bit instructions: compact, but limited to low registers and small constants. Thumb-2 added a full range of 32-bit ones, along with [[it]], [[cbz]] and [[tbb]]. Code is close to the size of the old Thumb and close to the speed of ARM. ARMv7-M CPUs, such as the Cortex-M3, M4 and M7, run nothing else.',
    'This reference covers the core instructions, the DSP extension, floating point and [[neon|NEON]], as implemented by this simulator. It does not cover privileged instructions that need an operating system mode, such as `eret` and `smc`.',
  ] },
  { id: 'reading', title: 'How to read an article', blocks: [
    { table: [['Notation', 'Meaning'], ['`Rd`', 'Destination register'], ['`Rn`, `Rm`, `Rs`', 'Source registers'], ['`Rdn`', 'One register that is both destination and first source'], ['`Rt`, `Rt2`', 'Registers loaded or stored'], ['`Ra`', 'Register added in'], ['`RdHi:RdLo`', 'A 64-bit value in two registers'], ['`{s}`', 'Optional: write `s` to set the flags'], ['`{, shift #n}`', 'Optional shift; see [[operand2]]'], ['`x[7:0]`', 'Bits 7 down to 0 of x'], ['`a : b`', 'Bits of a followed by bits of b'], ['`Mem32[x]`', 'The word in memory at address x']] },
    'Bit diagrams have bit 15 of each halfword on the left. 32-bit instructions are shown as two halfwords, first the one at the lower address. Digits are fixed, and named fields vary.',
  ] },
  { id: 'registers', title: 'Registers', blocks: [
    { table: [['Register', 'Use'], ['`r0`-`r3`', 'Arguments and results; a called function may change them'], ['`r4`-`r11`', 'A called function must preserve them'], ['`r12`', 'Scratch, also called `ip`'], ['`r13` / `sp`', 'Stack pointer; always a multiple of 4'], ['`r14` / `lr`', 'Return address, written by [[bl]]'], ['`r15` / `pc`', 'Program counter; reads as the instruction\'s address plus 4']] },
    'The usage column is the ARM procedure call standard, a convention the hardware does not enforce. See [[calls]].',
    'Most 16-bit instructions reach only `r0`-`r7`, the low registers, because they have 3 bits for each register number. Most 32-bit instructions accept any register except `sp` and `pc`.',
  ] },
  { id: 'flags', title: 'Flags and conditions', blocks: [
    { table: [['Flag', 'Set when'], ['N', 'the result is negative (bit 31 is 1)'], ['Z', 'the result is zero'], ['C', 'an addition carries out, a subtraction does not borrow, or a shift moves out a 1'], ['V', 'a signed addition or subtraction overflows'], ['Q', 'something saturated or overflowed; see [[dsp-state]]']] },
    'An instruction changes N, Z, C and V only if it ends in `s`, or is [[cmp]], [[cmn]], [[tst]] or [[teq]].',
    { table: [['Condition', 'Meaning after `cmp a, b`', 'Test'], ['`eq`', 'equal', 'Z'], ['`ne`', 'not equal', 'not Z'], ['`hs` / `cs`', 'a ≥ b, unsigned', 'C'], ['`lo` / `cc`', 'a < b, unsigned', 'not C'], ['`mi`', 'negative', 'N'], ['`pl`', 'zero or positive', 'not N'], ['`vs`', 'overflow', 'V'], ['`vc`', 'no overflow', 'not V'], ['`hi`', 'a > b, unsigned', 'C and not Z'], ['`ls`', 'a ≤ b, unsigned', 'not C or Z'], ['`ge`', 'a ≥ b, signed', 'N = V'], ['`lt`', 'a < b, signed', 'N ≠ V'], ['`gt`', 'a > b, signed', 'not Z and N = V'], ['`le`', 'a ≤ b, signed', 'Z or N ≠ V'], ['`al`', 'always', 'none']] },
  ] },
  { id: 'width', title: '16-bit and 32-bit encodings', blocks: [
    'The CPU looks at the top five bits of a halfword. If they are `11101`, `11110` or `11111`, it is the first half of a 32-bit instruction. Anything else is a complete 16-bit instruction. Instructions only need to be aligned to 2 bytes.',
    'The assembler picks the shortest encoding that fits. Add `.w` to force the 32-bit form, or `.n` to require the 16-bit one.',
    'Most 16-bit arithmetic sets the flags outside an [[it-blocks|IT block]] and leaves them alone inside one. So `adds r0, r1, r2` is 16-bit outside a block, while `add r0, r1, r2` needs 32 bits. Inside a block it is the other way round.',
    { code: 'adds r0, r1, r2        @ 16 bits\nadd  r0, r1, r2        @ 32 bits\nadds.w r0, r1, r2      @ 32 bits' },
  ] },
  { id: 'branch-offsets', title: 'How branches encode distance', blocks: [
    'A branch stores the distance from its own address plus 4 to the target. Instructions start at even addresses, so the lowest bit is always 0 and is not stored. The rest is a signed number spread over the instruction.',
    '**Long branches.** For [[bl]] and the 32-bit [[b]], the distance is a signed 25-bit number, which reaches about 16 MB either way. Its bits come from these fields, highest first:',
    { table: [['Field', 'Bits of the distance'], ['`S`, the sign', '24 and everything above'], ['`J1`, the higher J bit', '23, scrambled'], ['`J2`, the lower J bit', '22, scrambled'], ['`imm10`, first halfword', '21 to 12'], ['`imm11`, second halfword', '11 to 1']] },
    '**The J bits** are combined with the sign. To decode them:',
    { table: [['Value', 'Computed as'], ['I1', '`NOT (J1 XOR S)`'], ['I2', '`NOT (J2 XOR S)`'], ['distance', '`sign_extend(S : I1 : I2 : imm10 : imm11 : 0)`'], ['target', 'address of the branch + 4 + distance']] },
    'The reason is compatibility. In the original Thumb, both J bits of `bl` were always 1, and it reached 4 MB. With J = 1 the formula makes I equal to the sign, so the extra bits only extend the sign and old code keeps its meaning. J is 0 only when the distance is beyond 4 MB.',
    { table: [['Distance', 'S', 'I1 I2', 'J1 J2', 'Encoding of `bl`'], ['`0x1000`', '0', '0 0', '1 1', '`f001 f800`'], ['-4, a call to itself', '1', '1 1', '1 1', '`f7ff fffe`'], ['`0x400000`, 4 MB', '0', '0 1', '1 0', '`f000 f000`'], ['`-0x1000000`, the furthest back', '1', '0 0', '0 0', '`f400 d000`'], ['`0xfffffe`, the furthest ahead', '0', '1 1', '0 0', '`f3ff d7ff`']] },
    '**Conditional branches.** In the 32-bit [[b]] with a condition, four bits hold the condition, so fewer are left for the distance. Its J bits are stored as they are, but in the other order: the distance is `S : J2 : J1 : imm6 : imm11 : 0`, which reaches about 1 MB.',
    '**Switching to ARM state.** [[blx]] with a label works like `bl`, but the target is ARM code. The distance counts from the address plus 4 rounded down to a multiple of 4, and is itself a multiple of 4.',
    '**16-bit branches** simply store the signed distance directly, in 11 bits, or 8 bits with a condition.',
  ] },
  { id: 'register-lists', title: 'How register lists are encoded', blocks: [
    'The list in [[ldm]], [[stm]], [[push]] and [[pop]] is stored as a bitmap: bit k of the `list` field is 1 if register k is in the list.',
    '**An example.** To build the field for `{r1, r3, r5}`, set bits 1, 3 and 5:',
    { table: [['Register', 'r7', 'r6', 'r5', 'r4', 'r3', 'r2', 'r1', 'r0'], ['Bit', '0', '0', '1', '0', '1', '0', '1', '0']] },
    'That is `00101010`, or `0x2a`. `ldm r0!, {list}` is `0xc800`, plus the base register number shifted left by 8, plus the list. The result is `0xc82a`.',
    '**Which registers fit** depends on the encoding:',
    { table: [['Encoding', 'List field'], ['16-bit [[ldm]], [[stm]]', '8 bits for `r0`-`r7`'], ['16-bit [[push]]', '8 bits for `r0`-`r7`, and bit 8 of the instruction for `lr`'], ['16-bit [[pop]]', '8 bits for `r0`-`r7`, and bit 8 of the instruction for `pc`'], ['32-bit, all of them', 'the whole second halfword: bits 0 to 12 for `r0`-`r12`, bit 13 (`sp`) always 0, bit 14 for `lr`, bit 15 for `pc`, which only loads can use']] },
    { table: [['Instruction', 'List bits', 'Encoding'], ['`ldm r0!, {r1, r3, r5}`', '1, 3, 5', '`c82a`'], ['`push {r4, r5, lr}`', '4, 5 and the `lr` bit', '`b530`'], ['`pop {r4, r5, pc}`', '4, 5 and the `pc` bit', '`bd30`'], ['`ldm r0!, {r4-r6, r8, lr}`', '4, 5, 6, 8, 14', '`e8b0 4170`'], ['`push {r4-r8, lr}`', '4, 5, 6, 7, 8, 14', '`e92d 41f0`']] },
    '**Order.** A bitmap cannot record the order you wrote. The lowest-numbered register always uses the lowest address, so `{r5, r3, r1}` means the same as `{r1, r3, r5}`.',
    '**Base register.** The 16-bit `ldm` has no bit for writeback. It writes back exactly when the base is not in the list. For `ldm r0, {r1, r2}`, without `!`, the assembler therefore needs the 32-bit form, where the `W` bit says whether to write back.',
    '**One register.** The 32-bit forms need at least two registers. For a single one, the assembler uses a 16-bit form if one fits, or a plain [[ldr]] or [[str]].',
    '**Floating-point lists** are different. [[vldm]], [[vstm]] and [[vpush]] store the first register and the number of words, so the registers must be consecutive.',
  ] },
  { id: 'operand2', title: 'Operand 2: constants and shifts', blocks: [
    'The last operand of most data instructions is flexible. In 32-bit forms it is either a register with an optional constant shift, or a modified immediate.',
    { table: [['Shift', 'Amount', 'Carry out'], ['`lsl #n`', '1 to 31', 'last bit shifted out'], ['`lsr #n`', '1 to 32', 'last bit shifted out'], ['`asr #n`', '1 to 32', 'last bit shifted out'], ['`ror #n`', '1 to 31', 'last bit rotated'], ['`rrx`', '1', 'bit 0']] },
    'Unlike ARM state, Thumb state cannot shift operand 2 by a register amount. Use a separate [[lsl]], [[lsr]], [[asr]] or [[ror]].',
    'A modified immediate is a 12-bit code for a 32-bit constant. It can hold any of these:',
    { table: [['Pattern', 'Example'], ['`0x000000XY`', '`0x000000ff`'], ['`0x00XY00XY`', '`0x00ab00ab`'], ['`0xXY00XY00`', '`0xab00ab00`'], ['`0xXYXYXYXY`', '`0xabababab`'], ['8 bits, the top one set, at any position above', '`0x0003fc00`']] },
    'If `s` is used with a logical instruction and a constant of the last kind, C becomes bit 31 of the constant. With the first four, C is unchanged.',
  ] },
  { id: 'it-blocks', title: 'IT blocks', blocks: [
    'In Thumb state only [[b]] has a condition built in. To make other instructions conditional, put [[it]] before them. It covers up to four instructions, each following the condition (`t`) or its opposite (`e`).',
    { code: 'cmp   r0, r1\nite   ge\nmovge r2, r0           @ then\nmovlt r2, r1           @ else' },
    { list: ['An instruction whose condition fails does nothing but still takes up its place.', 'A branch may only be the last instruction in the block.', 'Do not jump into the middle of a block.', '[[cbz]], `cbnz`, `b<cond>`, [[cpsid]], [[setend]] and another [[it]] are not allowed inside.', 'Most 16-bit arithmetic does not set the flags inside a block; [[cmp]] and the other comparisons still do, which can change the conditions of the rest.'] },
  ] },
  { id: 'memory', title: 'Memory, alignment and byte order', blocks: [
    'A word is 4 bytes, a halfword 2. Memory is little-endian: the lowest byte is at the lowest address. ARMv7-A can switch data accesses to big-endian with [[setend]].',
    { table: [['Instructions', 'Unaligned address'], ['[[ldr]], [[ldrh]], [[ldrsh]], [[str]], [[strh]]', 'allowed'], ['[[ldrb]], [[ldrsb]], [[strb]]', 'always aligned'], ['[[ldrd]], [[strd]], [[ldm]], [[stm]], [[push]], [[pop]]', 'faults unless a multiple of 4'], ['[[ldrex]], [[strex]]', 'faults unless a multiple of the size'], ['[[vldr]], [[vstr]], [[vldm]], [[vstm]]', 'faults unless a multiple of 4']] },
    'In this simulator, code starts at `0x00008000` and is read-only, and 64 KB of RAM starts at `0x20000000`.',
  ] },
  { id: 'addressing', title: 'Addressing modes', blocks: [
    { table: [['Syntax', 'Address used', 'Rn afterwards'], ['`[Rn]`', 'Rn', 'unchanged'], ['`[Rn, #imm]`', 'Rn + imm', 'unchanged'], ['`[Rn, #imm]!`', 'Rn + imm', 'Rn + imm (pre-indexed)'], ['`[Rn], #imm`', 'Rn', 'Rn + imm (post-indexed)'], ['`[Rn, Rm, lsl #n]`', 'Rn + (Rm << n)', 'unchanged'], ['`label`', 'pc-relative', '']] },
    'Post-indexing suits walking through an array, and pre-indexing suits pushing onto a stack that grows down. With `lsl #n`, `Rm` can be an array index: n is 1 for halfwords, 2 for words and 3 for doublewords.',
    'Pre- and post-indexed offsets are limited to 255 either way, while a plain positive offset can reach 4095.',
  ] },
  { id: 'literals', title: 'Constants, labels and literal pools', blocks: [
    '`ldr r0, =value` puts any 32-bit constant or address in a register. The assembler uses a single [[mov]], [[mvn]] or [[movw]] if one can hold it. Otherwise it stores the value in a literal pool, a small table after the code, and loads it relative to `pc`.',
    { code: 'ldr r0, =0x12345678    @ from the literal pool\nldr r1, =buffer        @ the address of a label\nldr r2, =200           @ becomes mov r2, #200\nsvc #0\n.data\nbuffer: .word 0' },
    'The pool goes at the end of the section, or wherever you write `.ltorg`; see [[directives]]. It must be within 4095 bytes. [[movw]] and [[movt]] build the same value without a memory access.',
  ] },
  DIRECTIVES,
  CALLS,
  { id: 'exclusive', title: 'Exclusive access', blocks: [
    'Changing a shared variable takes three steps: load, modify, store. If another thread or CPU writes to it in between, that write is lost. [[ldrex]] and [[strex]] detect this. The load marks the address, and the store succeeds only if the mark is still there.',
    { code: 'ldr   r1, =counter\nretry: ldrex r0, [r1]\nadds  r0, r0, #1\nstrex r2, r0, [r1]     @ r2 = 0 on success\ncmp   r2, #0\nbne   retry\nsvc   #0\n.data\ncounter: .word 0' },
    'Keep the code between the two short, with no other memory accesses. On systems with several CPUs, add a [[dmb]] after taking a lock and before releasing it.',
  ] },
  { id: 'dsp-state', title: 'DSP: the Q and GE flags', blocks: [
    'The DSP extension treats a register as two halfwords or four bytes. It is part of ARMv7-A, and of ARMv7E-M (Cortex-M4 and M7), but not of the Cortex-M3.',
    'Q records that an instruction saturated or that an accumulation overflowed. It is sticky: only [[msr]] clears it, so you can check once after a long calculation. [[ssat]] and [[usat]] set it even on a Cortex-M3.',
    'The four GE flags hold one result per byte lane for the [[sadd8|parallel]] instructions that start with plain `s` or `u`. Halfword operations set them in pairs. [[sel]] then picks bytes according to these flags.',
  ] },
  { id: 'fp-registers', title: 'Floating-point registers', blocks: [
    'There are 32 single-precision registers, `s0`-`s31`. The double-precision registers overlap them: `d0` is `s1:s0`, `d1` is `s3:s2`, up to `d15`.',
    { table: [['CPU', 'FPU here', 'Registers', 'Precision'], ['Cortex-M3', 'none', '', ''], ['Cortex-M4', 'FPv4', '`s0`-`s31`', 'single'], ['Cortex-M7', 'FPv5', '`s0`-`s31`, `d0`-`d15`', 'single and double'], ['Cortex-A15', 'VFPv4', '`s0`-`s31`, `d0`-`d31`', 'single and double']] },
    'An FPU without double-precision arithmetic can still move, load and store `d` registers.',
    'Functions pass floating-point arguments in `s0`-`s15` and must preserve `s16`-`s31`, under the hard-float calling convention. On real hardware, software must first enable the FPU; this simulator starts with it on.',
  ] },
  { id: 'fpscr', title: 'FPSCR: rounding and exceptions', blocks: [
    { table: [['Bits', 'Name', 'Meaning'], ['31-28', 'N, Z, C, V', 'result of the last [[vcmp]]'], ['26', 'AHP', 'alternative half-precision format'], ['25', 'DN', 'every NaN result is the default NaN'], ['24', 'FZ', 'treat denormal numbers as zero'], ['23-22', 'RMode', '`00` nearest, `01` up, `10` down, `11` toward zero'], ['7', 'IDC', 'a denormal input was treated as zero'], ['4', 'IXC', 'a result was rounded'], ['3', 'UFC', 'a result was too small'], ['2', 'OFC', 'a result was too large'], ['1', 'DZC', 'division by zero'], ['0', 'IOC', 'invalid operation, such as 0/0']] },
    'The exception bits are sticky: they stay set until [[vmrs|vmsr]] clears them. Floating-point exceptions do not interrupt the program.',
  ] },
  NEON,
]
