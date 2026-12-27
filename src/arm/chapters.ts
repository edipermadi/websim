import { CHAPTERS as THUMB_CHAPTERS } from '../thumb2/chapters'
import type { Block, Chapter } from '../thumb2/types'

/** A chapter that holds in both states, with the parts that differ replaced. */
function shared(id: string, changes: [from: string | RegExp, to: string][] = [], drop: string[] = []): Chapter {
  const c = THUMB_CHAPTERS.find((x) => x.id === id)!
  const used = new Set<unknown>()
  const starts = (b: Block, t: string) => (typeof b === 'string' ? b : 'table' in b ? b.table[0].join() : '').startsWith(t)
  const blocks = c.blocks.filter((b) => !drop.some((t) => starts(b, t) && used.add(t))).map((b): Block => {
    const change = (text: string) => changes.reduce((t, [from, to]) => { const r = t.replace(from, to); if (r !== t) used.add(from); return r }, text)
    if (typeof b === 'string') return change(b)
    if (!('code' in b)) return b
    const code = change(b.code)
    return b.run ? { ...b, code: code.startsWith('.cpu') ? code.replace('.thumb\n', '') : `.cpu cortex-a15\n${code}` } : { ...b, code }
  })
  // A replacement that no longer matches would leave text about Thumb state here.
  if (used.size !== changes.length + drop.length) throw new Error(`The changes to chapter "${id}" no longer fit its text`)
  return { ...c, blocks }
}

export const CHAPTERS: Chapter[] = [
  { id: 'overview', title: 'What the ARM instruction set is', blocks: [
    'This is the original instruction set of ARM processors, also called A32. Every instruction is 32 bits long and starts at a multiple of 4. The same CPUs can switch to [[interworking|Thumb state]], where instructions are 16 or 32 bits long and work on the same registers.',
    'What sets ARM state apart:',
    { list: ['Almost every instruction can be [[conditional|conditional]].', 'The last operand of a data instruction can be [[operand2|shifted]] on the way, even by an amount in a register.', 'Loads and stores can add or subtract a shifted register and [[addressing|update the base]].', 'Nearly every field reaches all 16 registers.'] },
    'In return, code is larger than in Thumb state. Cortex-M CPUs do not have ARM state at all, while ARMv7-A and ARMv7-R CPUs have both. In this simulator, `.cpu cortex-a15` selects it.',
    'This reference covers the core and DSP instructions, floating point and [[neon|NEON]], as far as user code can use them. It leaves out what needs an operating system mode, such as `cps`, `rfe`, `srs`, `eret` and `smc`.',
  ] },
  { id: 'reading', title: 'How to read an article', blocks: [
    THUMB_CHAPTERS.find((c) => c.id === 'reading')!.blocks[0],
    'A condition such as `eq` can follow the mnemonic: `addeq`, or `addseq` with `s`. The syntax leaves this out, and each encoding says whether it can be conditional. See [[conditional]].',
    'Bit diagrams have bit 31 on the left, and show bits 31-16 and 15-0 as two groups. The number of each bit is above it. Digits are fixed, and named fields vary. [[register-fields]] explains fields such as `Rd` and `Vd`, and [[layout]] gives an overview of the encoding.',
    'The label next to the title says which CPUs have the instruction. "All ARM CPUs" means ARMv4 and later.',
  ] },
  { id: 'registers', title: 'Registers', blocks: [
    { table: [['Register', 'Use'], ['`r0`-`r3`', 'Arguments and results; a called function may change them'], ['`r4`-`r11`', 'A called function must preserve them'], ['`r12`', 'Scratch, also called `ip`'], ['`r13` / `sp`', 'Stack pointer; keep it a multiple of 4'], ['`r14` / `lr`', 'Return address, written by [[bl]]'], ['`r15` / `pc`', 'Program counter; reads as the instruction\'s address plus 8']] },
    'The usage column is the ARM procedure call standard, a convention the hardware does not enforce. See [[calls]].',
    'The CPU treats `sp` as an ordinary register in most instructions. Writing `pc` branches: `mov pc, lr` returns from a function, though [[bx]] is better. The 8 bytes come from the first ARM processors, which fetched two instructions ahead.',
  ] },
  { id: 'conditional', title: 'Conditional execution', blocks: [
    'The top four bits of almost every instruction hold a condition. If it does not match the [[flags|flags]], the instruction does nothing. This avoids short branches:',
    { code: '.cpu cortex-a15\nmov   r0, #48\nmov   r1, #18\ngcd:\ncmp   r0, r1\nsubgt r0, r0, r1       @ only if r0 > r1\nsublt r1, r1, r0       @ only if r0 < r1\nbne   gcd\nsvc   #2               @ print 6\nsvc   #0', run: true },
    'Neither `sub` changes the flags, so one `cmp` decides three instructions. With an `s`, as in `subsgt`, the later ones would see new flags.',
    { table: [['`cond`', 'Name', '`cond`', 'Name'], ['`0000`', '`eq`', '`1000`', '`hi`'], ['`0001`', '`ne`', '`1001`', '`ls`'], ['`0010`', '`hs` / `cs`', '`1010`', '`ge`'], ['`0011`', '`lo` / `cc`', '`1011`', '`lt`'], ['`0100`', '`mi`', '`1100`', '`gt`'], ['`0101`', '`pl`', '`1101`', '`le`'], ['`0110`', '`vs`', '`1110`', '`al`, always'], ['`0111`', '`vc`', '`1111`', 'no condition; see below']] },
    'The lowest bit inverts the condition, except for the last two. [[flags]] says what each name means.',
    { table: [['Instruction', 'Encoding'], ['`add r0, r1, r2`', '`e0810002`'], ['`addeq r0, r1, r2`', '`00810002`'], ['`addne r0, r1, r2`', '`10810002`']] },
    'The value `1111` marks instructions that always run: [[neon|NEON]], [[blx]] with a label, the [[dmb|barriers]], [[pld]], [[setend]] and [[clrex]]. [[bkpt]] and [[udf]] cannot have a condition either.',
    'Long runs of conditional instructions are slow, because skipped ones still take up time. Beyond three or four, a branch is usually better.',
  ] },
  shared('flags'),
  { id: 'layout', title: 'How instructions are laid out', blocks: [
    'After the [[conditional|condition]], bits 27 to 25 tell the main groups apart:',
    { table: [['Bits', 'Group'], ['`000`', 'data instructions with a register operand; also [[mul|multiplication]], [[ldrh]], [[ldrd]], [[ldrex]] and [[bx]]'], ['`001`', 'data instructions with a constant; also [[movw]], [[movt]], [[msr]] and hints such as [[nop]]'], ['`010`', '[[ldr]], [[ldrb]], [[str]] and [[strb]] with a constant offset'], ['`011`', 'the same with a register offset if bit 4 is 0; otherwise DSP, [[ubfx|bit fields]], [[sxtb|extension]] and [[udiv|division]]'], ['`100`', '[[ldm]], [[stm]], [[push]] and [[pop]]'], ['`101`', '[[b]] and [[bl]]'], ['`110`', 'floating-point and coprocessor loads and stores'], ['`111`', 'floating-point and coprocessor operations; [[svc]] if bit 24 is 1']] },
    '**Data instructions** share one layout. Bits 24 to 21 select the operation, bit 20 is `S`, then come `Rn`, `Rd` and [[operand2|operand 2]]:',
    { table: [['Bits 24-21', 'Instruction', 'Bits 24-21', 'Instruction'], ['`0000`', '[[and]]', '`1000`', '[[tst]]'], ['`0001`', '[[eor]]', '`1001`', '[[teq]]'], ['`0010`', '[[sub]]', '`1010`', '[[cmp]]'], ['`0011`', '[[rsb]]', '`1011`', '[[cmn]]'], ['`0100`', '[[add]]', '`1100`', '[[orr]]'], ['`0101`', '[[adc]]', '`1101`', '[[mov]], and the shifts'], ['`0110`', '[[sbc]]', '`1110`', '[[bic]]'], ['`0111`', '[[rsc]]', '`1111`', '[[mvn]]']] },
    'The four comparisons always have `S` = 1. The codes they would have with `S` = 0 belong to other instructions, such as [[movw]] and [[bx]].',
    '**Loads and stores** use single bits for the [[addressing|addressing mode]]:',
    { table: [['Bit', 'Name', 'When 1'], ['24', '`P`', 'the offset is applied before the access'], ['23', '`U`', 'the offset is added, not subtracted'], ['22', '`B`', 'byte instead of word'], ['21', '`W`', 'the base is updated; with `P` = 0 it always is, and `W` marks [[ldrt]] and its relatives'], ['20', '`L`', 'load instead of store']] },
    '[[ldrh]], [[ldrd]] and similar use bit 22 for something else: 1 for a constant offset, 0 for a register.',
  ] },
  { id: 'register-fields', title: 'How registers are encoded', blocks: [
    'Fields such as `Rd` and `Vm` in the bit diagrams hold register numbers. `R` means a core register, and `V` a floating-point or [[neon|NEON]] one. The second letter gives its role:',
    { table: [['Field', 'Role'], ['`Rd`, `Vd`', 'destination'], ['`Rn`, `Vn`', 'first source, or the base address'], ['`Rm`, `Vm`', 'second source'], ['`Rs`', 'register with a shift amount'], ['`Rt`', 'register loaded or stored'], ['`Ra`', 'register added in']] },
    '**Core registers.** The field is always 4 bits: the register number in binary. `sp` is 13, `lr` is 14 and `pc` is 15. In most data instructions `Rn` is in bits 19-16, `Rd` in 15-12 and `Rm` in 3-0. Multiplications differ: there, `Rd` is in bits 19-16.',
    { table: [['Instruction', 'Encoding', 'Fields'], ['`add r1, r2, r3`', '`e0821003`', 'Rn = `0010`, Rd = `0001`, Rm = `0011`'], ['`add r9, r10, r11`', '`e08a900b`', 'Rn = `1010`, Rd = `1001`, Rm = `1011`'], ['`mul r9, r10, r11`', '`e0090b9a`', 'Rd = `1001`, Rm = `1011`, Rn = `1010`']] },
    ...THUMB_CHAPTERS.find((c) => c.id === 'register-fields')!.blocks.slice(6, 9),
    'A `q` register is encoded as the lower of its two `d` registers, so the number is always even. In NEON instructions that take either kind, the `Q` bit is 1 for `q` registers. In scalar floating-point instructions, bit 8 tells `d` (1) from `s` (0).',
    { table: [['Instruction', 'Encoding', 'Fields'], ['`vadd.f32 s5, s6, s7`', '`ee732a23`', 'D = 1, Vd = 2; N = 0, Vn = 3; M = 1, Vm = 3'], ['`vadd.f64 d21, d6, d7`', '`ee765b07`', 'D = 1, Vd = 5; N = 0, Vn = 6; M = 0, Vm = 7'], ['`vadd.i32 q9, q1, q2`', '`f2622844`', 'D = 1, Vd = 2; N = 0, Vn = 2; M = 0, Vm = 4; Q = 1']] },
    'Lists of registers work differently; see [[register-lists]].',
  ] },
  { id: 'operand2', title: 'Operand 2: constants and shifts', blocks: [
    'The last operand of a data instruction is flexible: a constant, a register, or a register that is shifted first. The shift costs no extra instruction: `add r0, r1, r1, lsl #2` multiplies by 5.',
    '**Constants** are stored as 8 bits (`imm`) and a rotation (`rot`). The value is `imm` rotated right by twice `rot`:',
    { table: [['Instruction', 'Encoding', 'rot', 'imm'], ['`mov r0, #0xff`', '`e3a000ff`', '0', '`0xff`'], ['`mov r0, #0x104`', '`e3a00f41`', '15, so 30 places', '`0x41`'], ['`mov r0, #0xff00`', '`e3a00cff`', '12, so 24 places', '`0xff`'], ['`mov r0, #0xff000000`', '`e3a004ff`', '4, so 8 places', '`0xff`'], ['`mov r0, #0xf000000f`', '`e3a002ff`', '2, so 4 places', '`0xff`']] },
    'So a constant fits if its 1 bits lie within 8 neighbouring places, starting at an even one, where the top and bottom of the word count as neighbours. `0x101` is too wide, and `0x1fe` starts at an odd place. Thumb state has different rules, so some constants work in only one of the two.',
    'If a constant does not fit, the assembler tries the opposite instruction: [[mvn]] for [[mov]], [[sub]] for [[add]], [[cmn]] for [[cmp]], [[bic]] for [[and]]. For the rest, use [[movw]] and [[movt]], or [[literals|`ldr Rd, =value`]].'.replace('[[literals|`ldr Rd, =value`]]', '`ldr Rd, =value`; see [[literals]]'),
    '**Shifts.** The amount is a constant or the low byte of a register `Rs`:',
    { table: [['Shift', 'Type bits', 'Constant amount', 'Carry out'], ['`lsl`', '`00`', '0 to 31', 'last bit shifted out'], ['`lsr`', '`01`', '1 to 32, with 32 stored as 0', 'last bit shifted out'], ['`asr`', '`10`', '1 to 32, with 32 stored as 0', 'last bit shifted out'], ['`ror`', '`11`', '1 to 31', 'last bit rotated'], ['`rrx`', '`11`, amount 0', 'always 1', 'bit 0']] },
    'A shift by register needs a fourth register number, so none of the four can be `pc`.',
    '**The carry flag.** Logical instructions with `s` copy the carry out to C. It is unchanged for a shift by 0. For a constant with a rotation, it is bit 31 of the constant; without one, C is unchanged. Additions and subtractions set C from their own result.',
  ] },
  { id: 'special-registers', title: 'The status register', blocks: [
    '[[mrs]] and [[msr]] read and write the status register. User code sees it as `apsr`; `cpsr` is the older name for the whole register.',
    { table: [['Bits', 'Name', 'Holds'], ['31-28', 'N, Z, C, V', 'the [[flags|flags]]'], ['27', 'Q', 'saturation or overflow; see [[dsp-state]]'], ['19-16', 'GE', 'one result per byte lane; see [[sel]]'], ['9', 'E', 'byte order for data; see [[setend]]'], ['5', 'T', 'Thumb state; changed only by [[bx]] and similar'], ['4-0', 'M', 'processor mode']] },
    'When `msr` writes it, the `mask` field says which flags change:',
    { table: [['Operand', 'mask', 'Writes'], ['`apsr_nzcvq`', '`10`', 'N, Z, C, V and Q'], ['`apsr_g`', '`01`', 'GE'], ['`apsr_nzcvqg`', '`11`', 'both']] },
    'The rest can only be changed by an operating system, or by other instructions. In this simulator, `mrs` returns the flags and the mode, which is always `10000` for user mode.',
  ] },
  { id: 'branch-offsets', title: 'How branches encode distance', blocks: [
    'A branch stores the distance from its own address plus 8 to the target. ARM instructions start at multiples of 4, so the lowest two bits are always 0 and are not stored. The rest is a signed number in the 24 bits of `imm`:',
    { table: [['Value', 'Computed as'], ['distance', '`sign_extend(imm : 00)`'], ['target', 'address of the branch + 8 + distance']] },
    'This gives a reach of about 32 MB either way. The condition has its own bits, so conditional branches reach as far as others.',
    { table: [['Distance', 'imm', 'Encoding of `bl`'], ['`0x1000`', '`0x000400`', '`eb000400`'], ['-8, a call to itself', '`0xfffffe`', '`ebfffffe`'], ['`-0x2000000`, the furthest back', '`0x800000`', '`eb800000`'], ['`0x1fffffc`, the furthest ahead', '`0x7fffff`', '`eb7fffff`']] },
    '**Switching to Thumb state.** [[blx]] with a label jumps to Thumb code, which can start at any even address. The extra bit is `H`, and the distance is `sign_extend(imm : H : 0)`. `blx` has no condition; its top bits are `1111`.',
    'For a target further away, load the address into a register and use [[bx]] or [[blx]], or load it straight into `pc` with [[ldr]].',
  ] },
  { id: 'interworking', title: 'Switching between ARM and Thumb', blocks: [
    'A CPU with both instruction sets decodes code according to its current state. The bits of an instruction do not show which set it belongs to, so every switch must be deliberate.',
    'Instructions never start at odd addresses, which leaves bit 0 of a code address free. It selects the state: 0 for ARM, 1 for Thumb. The CPU clears it before jumping.',
    { table: [['Instruction', 'State afterwards'], ['[[b]], [[bl]]', 'unchanged'], ['[[blx]] with a label', 'always the other one'], ['[[bx]], [[blx]] with a register', 'from bit 0 of the register'], ['[[ldr]], [[ldm]], [[pop]] into `pc`', 'from bit 0 of the loaded value'], ['data instructions that write `pc`, such as [[mov]]', 'from bit 0 in ARM state; unchanged in Thumb state']] },
    'Returning works by itself. [[bl]] and [[blx]] put the caller\'s state in bit 0 of `lr`, so `bx lr` and `pop {pc}` go back to the right one.',
    { code: '.cpu cortex-a15\nmov   r0, #14\nblx   triple           @ to Thumb state\nsvc   #2               @ print 42\nldr   r3, =triple      @ bit 0 is set\nblx   r3\nsvc   #2               @ print 126\nsvc   #0\n\n.thumb\n.thumb_func\ntriple:\nadd   r0, r0, r0, lsl #1\nbx    lr               @ back to ARM state', run: true },
    '`.thumb` tells the assembler to produce Thumb code, but does not switch the CPU. `.thumb_func` makes the assembler set bit 0 when you take the address of the label; see [[directives]].',
    'When the parts are in different files, write `bl` for every call. The linker knows the state of each function and changes `bl` to `blx` where needed.',
  ] },
  { id: 'register-lists', title: 'How register lists are encoded', blocks: [
    'The list in [[ldm]], [[stm]], [[push]] and [[pop]] is stored as a bitmap in the low 16 bits: bit k is 1 if register k is in the list. For `{r1, r3, r5}`, bits 1, 3 and 5 are set, which gives `0x002a`.',
    { table: [['Instruction', 'List bits', 'Encoding'], ['`ldm r0!, {r1, r3, r5}`', '1, 3, 5', '`e8b0002a`'], ['`push {r4, r5, lr}`', '4, 5, 14', '`e92d4030`'], ['`pop {r4, r5, pc}`', '4, 5, 15', '`e8bd8030`'], ['`ldmdb r0, {r1, r2}`', '1, 2', '`e9100006`']] },
    '**Order.** A bitmap cannot record the order you wrote. The lowest-numbered register always uses the lowest address, so `{r5, r3, r1}` means the same as `{r1, r3, r5}`.',
    '**Base register.** The `W` bit is 1 if the instruction has `!`. The `P` and `U` bits hold the direction; see [[block-transfer]].',
    '**One register.** `push {r4}` becomes `str r4, [sp, #-4]!`, and `pop {r4}` becomes `ldr r4, [sp], #4`. Other instructions with one register stay as they are.',
    '**Floating-point lists** are different. [[vldm]], [[vstm]] and [[vpush]] store the first register and the number of words, so the registers must be consecutive.',
  ] },
  { id: 'block-transfer', title: 'Multiple transfers and kinds of stack', blocks: [
    '[[ldm]] and [[stm]] come in four variants, which differ in the addresses they use. The base moves by 4 bytes per register if there is a `!`.',
    { table: [['Suffix', 'Meaning', 'Lowest address used, for n registers', 'P U'], ['`ia`', 'increment after; the default', '`Rn`', '`01`'], ['`ib`', 'increment before', '`Rn + 4`', '`11`'], ['`da`', 'decrement after', '`Rn - 4n + 4`', '`00`'], ['`db`', 'decrement before', '`Rn - 4n`', '`10`']] },
    'Whatever the variant, the lowest-numbered register goes with the lowest address.',
    '**Stack names.** The same instructions have a second set of names that describe a stack. It is full (`f`) if `sp` points to the last item, or empty (`e`) if it points to the next free place. It is descending (`d`) if it grows down, or ascending (`a`) if it grows up. A push and its pop then have the same suffix:',
    { table: [['Stack', 'Push', 'Pop'], ['full descending', '`stmfd` = `stmdb`', '`ldmfd` = `ldmia`'], ['full ascending', '`stmfa` = `stmib`', '`ldmfa` = `ldmda`'], ['empty descending', '`stmed` = `stmda`', '`ldmed` = `ldmib`'], ['empty ascending', '`stmea` = `stmia`', '`ldmea` = `ldmdb`']] },
    'ARM systems use a full descending stack, and [[push]] and [[pop]] are short names for it. The other three are only for stacks you manage yourself.',
    { code: '.cpu cortex-a15\nldr   r4, =stack       @ empty ascending, starts at the bottom\nmov   r0, #7\nmov   r1, #8\nstmea r4!, {r0, r1}\nldmea r4!, {r2, r3}\nadd   r0, r2, r3, lsl #4\nsvc   #4               @ print 0x00000087\nsvc   #0\n.bss\nstack: .space 64', run: true },
  ] },
  shared('memory'),
  { id: 'addressing', title: 'Addressing modes', blocks: [
    { table: [['Syntax', 'Address used', 'Rn afterwards'], ['`[Rn]`', 'Rn', 'unchanged'], ['`[Rn, #±imm]`', 'Rn ± imm', 'unchanged'], ['`[Rn, #±imm]!`', 'Rn ± imm', 'Rn ± imm (pre-indexed)'], ['`[Rn], #±imm`', 'Rn', 'Rn ± imm (post-indexed)'], ['`[Rn, ±Rm, shift #n]`', 'Rn ± shifted Rm', 'unchanged'], ['`[Rn, ±Rm, shift #n]!`', 'Rn ± shifted Rm', 'Rn ± shifted Rm'], ['`[Rn], ±Rm, shift #n`', 'Rn', 'Rn ± shifted Rm'], ['`label`', 'pc-relative', '']] },
    'Post-indexing suits walking through an array, and pre-indexing suits pushing onto a stack that grows down. With `lsl #2`, `Rm` can be the index of a word.',
    'What is available depends on the instruction:',
    { table: [['Instructions', 'Constant offset', 'Register offset'], ['[[ldr]], [[str]], [[ldrb]], [[strb]]', '-4095 to 4095', 'with any constant [[operand2|shift]]'], ['[[ldrh]], [[ldrsb]], [[ldrsh]], [[strh]], [[ldrd]], [[strd]]', '-255 to 255', 'without a shift'], ['[[vldr]], [[vstr]]', '-1020 to 1020 in steps of 4, no writeback', 'none'], ['[[ldrex]], [[strex]], [[swp]]', 'none', 'none']] },
    'The sign is a separate bit in the encoding, so negative offsets reach as far as positive ones.',
  ] },
  { id: 'literals', title: 'Constants, labels and literal pools', blocks: [
    '`ldr r0, =value` puts any 32-bit constant or address in a register. The assembler uses a single [[mov]] or [[mvn]] if one can hold it. Otherwise it stores the value in a literal pool, a small table after the code, and loads it relative to `pc`.',
    { code: '.cpu cortex-a15\nldr r0, =0x12345678    @ from the literal pool\nldr r1, =buffer        @ the address of a label\nldr r2, =200           @ becomes mov r2, #200\nsvc #0\n.data\nbuffer: .word 0' },
    'The pool goes at the end of the section, or wherever you write `.ltorg`; see [[directives]]. It must be within 4095 bytes. [[movw]] and [[movt]] build the same value without a memory access.',
  ] },
  shared('directives', [['Marking a function matters when you take its address.', 'For Thumb code, marking a function matters when you take its address.'], [/which \[\[bx\]\] and \[\[blx\]\] need to stay in Thumb state\. A direct \[\[bl\]\] works without it\./, 'which [[bx]] and [[blx]] need to enter Thumb state. ARM functions need no mark; see [[interworking]].'],
    [/^Naming a Cortex-A CPU starts the program in ARM state, so add `\.thumb` after it to write Thumb code\./, 'Without a `.cpu` line this simulator assumes a Cortex-M, so ARM programs start with `.cpu cortex-a15`.']]),
  shared('calls', [[/Bit 0 of the address must be 1.*$/, 'ARM functions need nothing special. A Thumb function must be marked, so that bit 0 of its address is 1; see [[interworking]].'], ['The function returns with `bx lr`.', 'The function returns with `bx lr`. The rules are the same in ARM and Thumb state, so the two can call each other.'], [/ldrd +r1, r4, \[sp, #8\] +@ above/, 'ldr   r1, [sp, #8]      @ above'], ['two saved registers\n', 'two saved registers\nldr   r4, [sp, #12]\n']]),
  shared('library', [
    ['its code runs in the simulator like yours.', 'its code runs in the simulator like yours. It is Thumb code, and the assembler turns [[bl]] into [[blx]] to call it. That call cannot have a condition.'],
    [/ldr {3}r1, =0x40004000[^]*r0, \[r1\] {10}/, "ldr   r1, =0x1c090000   @ the UART, a PL011\nmov   r0, #'A'\nstr   r0, [r1]          "],
    ['The simulator has the same one as a board of QEMU, so your code can also use it directly.', 'The simulator has the same one as the board `vexpress-a15` of QEMU, a PL011 at `0x1c090000`, so your code can also use it directly.'],
  ], ['CMSDK register', 'CPU,Board']),
  shared('exclusive'),
  { id: 'dsp-state', title: 'DSP: the Q and GE flags', blocks: [
    'The DSP instructions treat a register as two halfwords or four bytes. They came with ARMv5TE and ARMv6, so every ARMv7-A CPU has them.',
    'Q records that an instruction saturated or that an accumulation overflowed. It is sticky: only [[msr]] clears it, so you can check once after a long calculation.',
    THUMB_CHAPTERS.find((c) => c.id === 'dsp-state')!.blocks[2],
  ] },
  shared('fp-registers', [[/^There are 32 single-precision registers, `s0`-`s31`\. The double-precision registers overlap them: `d0` is `s1:s0`, `d1` is `s3:s2`, up to `d15`\./, 'There are 32 single-precision registers, `s0`-`s31`. The double-precision registers overlap them: `d0` is `s1:s0`, `d1` is `s3:s2`, up to `d15`. CPUs with [[neon|NEON]] also have `d16`-`d31`, which no `s` register reaches. Some others stop at `d15`.']], ['CPU,FPU here', 'An FPU without double-precision']),
  shared('fpscr'),
  shared('neon', [['so Cortex-M CPUs do not have it', 'where it is optional but common']]),
]
