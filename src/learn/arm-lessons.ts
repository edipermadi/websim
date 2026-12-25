import { armDemo, armLesson, armTask, layout } from './frame'
import type { Unit } from './types'

/** The part of the course on ARM state. Links lead to the ARM reference. */
export const ARM_UNIT: Unit = { title: 'The ARM instruction set', level: 'Intermediate', lessons: [
  armLesson('arm-state', 'From Thumb-2 to ARM', 'Write your first ARM code, and see what carries over.', [
    'Larger ARMv7 processors, such as the Cortex-A series in older phones and the Raspberry Pi 2, understand two instruction sets. One is Thumb-2, which you know. The other is the original **ARM** instruction set, also called ARM32 or A32. Cortex-M microcontrollers do not have it.',
    'You already know most of it. The registers, the flags, the calling rules and nearly all instruction names are the same:',
    armDemo('ldr r1, =values\nmov r2, #4              @ how many\nmov r0, #0              @ sum\n1:\nldr r3, [r1], #4\nadd r0, r0, r3\nsubs r2, r2, #1\nbne 1b\nsvc #2                  @ print 100\nsvc #0\n\n.data\nvalues: .word 10, 20, 30, 40'),
    '`.cpu cortex-a15` chooses a processor that has both sets, and `.arm` asks the assembler for ARM code. In this unit, every program starts with these two lines.',
    { table: [['', 'Thumb-2', 'ARM'], ['Size of an instruction', '2 or 4 bytes', 'always 4 bytes'], ['Short forms and their limits', 'yes', 'none'], ['Conditions', 'with `it`', 'on almost every instruction'], ['Operand shifted by a register', 'no', 'yes'], ['`cbz`, `tbb`, `orn`', 'yes', 'no']] },
    '**Set flags only when you need them.** In Thumb, `adds` was often shorter than `add`. In ARM state both take 4 bytes. So use `add` normally, and keep `s` for the places where you test the result. In the program above that is only `subs`.',
    'The price is size. ARM code is usually clearly larger than the same Thumb-2 code, which is why Thumb is the more common choice today. ARM code remains in system startup code, in older programs and in hand-written routines.',
  ], [
    ['How many bytes do ten ARM instructions take?', '40. Every one takes 4.'],
    ['What replaces `cbz r0, done` in ARM state?', '`cmp r0, #0` and `beq done`. Unlike `cbz`, this changes the flags.'],
  ], [
    armTask({ id: 'arm-perimeter', title: 'A first ARM function', task: 'The width is in `r0` and the height in `r1`. Return 2 × (width + height). Leave the flags alone: do not use the `s` forms.', hint: '`add r0, r0, r1`, then add the result to itself.', call: 'perimeter', doc: 'r0 = 2 * (r0 + r1)', sample: 'mov r0, #3\nmov r1, #4', body: 'add r0, r0, r1\nadd r0, r0, r0\nbx lr', cases: [{ args: [3, 4], result: 14 }, { args: [10, 0], result: 20 }, { args: [1000, 234], result: 2468 }] }),
    armTask({ id: 'port-spaces', title: 'Translate from Thumb', task: 'The comments show a Thumb-2 function that counts the spaces in the string at `r0`. Write it for ARM state, where there is no `cbz` and no need for `it`.', hint: 'Replace `cbz` by `cmp` and `beq`. Then `it eq` can simply go: `addeq` works on its own.', call: 'count_spaces', doc: 'r0 = number of spaces in the string at r0', sample: 'ldr r0, =text',
      begin: '@       movs    r1, #0\n@ 1:    ldrb    r2, [r0], #1\n@       cbz     r2, 2f\n@       cmp     r2, #\' \'\n@       it      eq\n@       addeq   r1, r1, #1\n@       b       1b\n@ 2:    mov     r0, r1\n@       bx      lr\n@ your code here\nbx lr',
      body: "mov r1, #0\n1:\nldrb r2, [r0], #1\ncmp r2, #' '\naddeq r1, r1, #1\ncmp r2, #0\nbne 1b\nmov r0, r1\nbx lr", extra: '.data\ntext: .asciz "one two  three"', cases: [{ args: ['one two  three'], result: 3 }, { args: [''], result: 0 }, { args: [' '], result: 1 }, { args: ['none'], result: 0 }] }),
  ]),
  armLesson('arm-conditions', 'Conditions everywhere', 'Replace short branches by conditional instructions.', [
    'Almost every ARM instruction can carry a condition, without `it`. The condition uses 4 bits of the instruction; [[conditional|the reference]] shows how. If it does not hold, the instruction does nothing.',
    'Here is Euclid\'s algorithm in its subtracting form: take the smaller number away from the larger until both are equal.',
    armDemo('mov r0, #48\nmov r1, #18\n1:\ncmp r0, r1\nsubgt r0, r0, r1        @ if r0 is larger\nsublt r1, r1, r0        @ if r1 is larger\nbne 1b                  @ until they are equal\nsvc #2                  @ print 6\nsvc #0'),
    'One `cmp` decides three instructions. This works only because `subgt` has no `s` and leaves the flags alone.',
    '**Comparisons can have conditions too.** This joins tests as with "and" and "or". To check for r0 = 3 **or** r0 = 5, do the second comparison only if the first failed:',
    armDemo('mov r0, #5\ncmp r0, #3\ncmpne r0, #5            @ only if it was not 3\nmoveq r0, #1            @ one of them matched\nmovne r0, #0\nsvc #2                  @ print 1\nsvc #0'),
    'If r0 is 3, the second comparison is skipped and the flags still say "equal". For **and**, use the opposite: `cmp r0, #3` and then `cmpeq r1, #5` leaves "equal" only if both match.',
    'Returns and calls can be conditional as well: `bxeq lr` returns early, and `blne handle` calls only if not equal.',
    'Skipped instructions still cost time. Up to three or so in a row, conditions are usually a good choice. Beyond that, branch.',
  ], [
    ['What does `cmp r0, #0` followed by `rsblt r0, r0, #0` compute?', 'The absolute value of r0, in two instructions.'],
    ['After `cmp r0, r1`, can you write `addeqs`?', 'In the modern syntax the `s` comes first: `addseq`. It is allowed, but later conditions then test the result of the addition.'],
  ], [
    armTask({ id: 'largest-of-three', title: 'Largest of three', task: 'Return the largest of the signed numbers in `r0`, `r1` and `r2`, without any branch.', hint: 'Compare `r0` with `r1` and take `r1` if it is larger. Repeat with `r2`.', call: 'largest3', doc: 'r0 = largest of r0, r1 and r2', sample: 'mov r0, #4\nmov r1, #19\nmov r2, #7', body: 'cmp r0, r1\nmovlt r0, r1\ncmp r0, r2\nmovlt r0, r2\nbx lr', avoid: ['b'], cases: [{ args: [4, 19, 7], result: 19 }, { args: [1, 2, 3], result: 3 }, { args: [9, 2, 3], result: 9 }, { args: [-5, -2, -9], result: -2 }, { args: [6, 6, 6], result: 6 }] }),
    armTask({ id: 'vowel', title: 'Is it a vowel?', task: '`r0` holds the code of a small letter. Return 1 for a, e, i, o or u, and 0 for any other. No branches.', hint: 'One `cmp`, then four `cmpne`. At the end, "equal" means that one of them matched.', call: 'is_vowel', doc: 'r0 = 1 if the letter in r0 is a vowel, else 0', sample: "mov r0, #'o'", body: "cmp r0, #'a'\ncmpne r0, #'e'\ncmpne r0, #'i'\ncmpne r0, #'o'\ncmpne r0, #'u'\nmoveq r0, #1\nmovne r0, #0\nbx lr", avoid: ['b'], cases: [{ args: [97], result: 1 }, { args: [101], result: 1 }, { args: [105], result: 1 }, { args: [111], result: 1 }, { args: [117], result: 1 }, { args: [98], result: 0 }, { args: [122], result: 0 }] }),
  ]),
  armLesson('arm-operand', 'The flexible operand', 'Combine a shift with a calculation, and know which constants fit.', [
    'The last operand of most calculations can be shifted on the way, as you saw in Thumb-2. ARM state goes further: the distance may come from a register.',
    { table: [['Instruction', 'Result'], ['`add r0, r1, r2, lsl #3`', 'r1 + 8 × r2'], ['`add r0, r1, r2, lsl r3`', 'r1 + r2 shifted left by r3 places'], ['`rsb r0, r1, r1, lsl #4`', '16 × r1 - r1, so 15 × r1'], ['`mov r0, r1, ror #8`', 'r1 rotated right: bits that fall out come back at the top']] },
    'This makes a set bit with a variable number easy:',
    armDemo('mov r0, #0\nmov r1, #1\nmov r2, #5              @ the number of the bit\norr r0, r0, r1, lsl r2  @ set bit 5\nsvc #2                  @ print 32\nsvc #0'),
    '**Constants.** A 32-bit instruction has no room for a 32-bit constant. ARM stores 8 bits and a rotation by an even number of places. So `#0xff`, `#0xff00` and `#0xff000000` fit, but `#0x101` does not, because its 1 bits are 9 places wide.',
    'You need not work this out by hand. The assembler tries related instructions, such as `mvn` for `mov`, and tells you if nothing fits. Then use `ldr r1, =value`. [[operand2|The reference]] has the exact rules. Thumb-2 has slightly different ones, so a constant may fit in one state only.',
    'Only the last operand can be shifted. For subtraction this matters: to shift the number you subtract **from**, use [[rsb]], which swaps the two.',
  ], [
    ['How do you compute 7 × r0 in one instruction?', '`rsb r0, r0, r0, lsl #3`: 8 × r0 - r0.'],
    ['Does `#0x3fc00` fit?', 'Yes. It is `0xff` moved left by 10 places, which is even.'],
  ], [
    armTask({ id: 'pick-byte', title: 'Pick a byte', task: 'Return byte number `r1` of `r0`, where 0 is the lowest and 3 the highest.', hint: 'The distance is 8 × r1. Compute it first, then shift by that register and mask.', call: 'pick_byte', doc: 'r0 = byte number r1 of r0', sample: 'ldr r0, =0x11223344\nmov r1, #2', then: 'svc #4                  @ print r0 in hexadecimal', body: 'mov r1, r1, lsl #3      @ bytes to bits\nmov r2, #0xff\nand r0, r2, r0, lsr r1\nbx lr', hex: true, cases: [{ args: [0x11223344, 2], result: 0x22 }, { args: [0x11223344, 0], result: 0x44 }, { args: [0xfe000000, 3], result: 0xfe }, { args: [0xffff00ff, 1], result: 0 }] }),
    armTask({ id: 'hash', title: 'Hash a string', task: 'A hash turns a text into a number. This one starts with h = 5381. For each character c of the string at `r0`, h becomes 33 × h + c. Return h. Do it without a multiply instruction.', hint: '33 × h is h + 32 × h, which is one `add` with a shift. 5381 needs `ldr` with `=`, or `movw`.', call: 'hash', doc: 'r0 = hash of the string at r0', sample: 'ldr r0, =text', body: 'ldr r1, =5381\n1:\nldrb r2, [r0], #1\ncmp r2, #0\naddne r1, r1, r1, lsl #5        @ 33h\naddne r1, r1, r2\nbne 1b\nmov r0, r1\nbx lr', extra: '.data\ntext: .asciz "abc"', avoid: ['mul', 'mla', 'umull', 'smull'], cases: [{ args: ['abc'], result: 193485963 }, { args: [''], result: 5381 }, { args: ['a'], result: 177670 }] }),
  ]),
  armLesson('arm-blocks', 'Moving blocks of memory', 'Load and store many registers at once.', [
    '[[ldm]] and [[stm]] transfer any set of registers with one instruction. The lowest register always goes with the lowest address. A `!` after the base register moves it past the block.',
    { table: [['Name', 'Meaning', 'Where the block lies'], ['`ia`', 'increment after', 'starts at the base; the usual choice'], ['`ib`', 'increment before', 'starts at base + 4'], ['`da`', 'decrement after', 'ends at the base'], ['`db`', 'decrement before', 'ends at base - 4']] },
    'Thumb-2 has only `ia` and `db`. With them you can see what the stack instructions really are: `push {r4, lr}` is `stmdb sp!, {r4, lr}`, and `pop {r4, pc}` is `ldmia sp!, {r4, pc}`.',
    'This copies four words with two instructions:',
    armDemo('ldr r0, =target\nldr r1, =source\nldmia r1!, {r2, r3, r4, r5}\nstmia r0!, {r2, r3, r4, r5}\nldr r0, =target\nldr r0, [r0, #12]       @ the last word\nsvc #2                  @ print 40\nsvc #0\n\n.data\nsource: .word 10, 20, 30, 40\ntarget: .word 0, 0, 0, 0'),
    '**A step from a register.** After a load, ARM state can also add a register to the pointer: `ldr r3, [r0], r2` loads the word at r0 and then adds r2. In Thumb-2, the step must be a constant.',
    'That suits tables. A table with rows and columns is stored row by row, so going down one column means a step of one whole row, and the size of a row may be known only at run time. [[addressing|All addressing modes]] are in the reference.',
  ], [
    ['Does `ldmia r0, {r3, r1}` put the first word in `r3`?', 'No, in `r1`. The order of writing does not matter: the lowest register gets the lowest address.'],
    ['r0 is `0x20000010`. What is it after `stmdb r0!, {r1, r2, r3}`?', '`0x20000004`: three words lower.'],
  ], [
    armTask({ id: 'column-sum', title: 'Sum of a column', task: '`r0` points to the first word of a column in a table, `r1` is the number of rows, at least 1, and `r2` is the size of one row in bytes. Return the sum of the column.', hint: 'Load with `ldr r12, [r0], r2` in a loop, and keep the sum in `r3`.', call: 'column_sum', doc: 'r0 = sum of r1 words, r2 bytes apart, from r0', sample: 'ldr r0, =table\nmov r1, #3\nmov r2, #12', body: 'mov r3, #0\n1:\nldr r12, [r0], r2\nadd r3, r3, r12\nsubs r1, r1, #1\nbne 1b\nmov r0, r3\nbx lr', extra: '.data\ntable:\n.word 1, 2, 3\n.word 4, 5, 6\n.word 7, 8, 9', cases: [{ args: [[1, 2, 3, 4, 5, 6, 7, 8, 9], 3, 12], result: 12 }, { args: [[1, 2, 3, 4], 2, 8], result: 4 }, { args: [[5, 6, 7], 3, 4], result: 18 }, { args: [[42], 1, 100], result: 42 }] }),
    armTask({ id: 'block-copy', title: 'Copy blocks', task: 'Copy `r2` words from the address in `r1` to the address in `r0`. `r2` is a multiple of 4 and at least 4, so move four words in each round with `ldm` and `stm`.', hint: 'Only `r3` and `r12` are free, so save two or more of `r4` to `r11`. Pushing `{r4, r5, r6, lr}` keeps `sp` a multiple of 8.', call: 'copy_blocks', doc: 'copy r2 words from r1 to r0', sample: 'ldr r0, =target\nldr r1, =source\nmov r2, #4', then: 'ldr r1, =target\nldr r0, [r1, #12]\nsvc #2                  @ should print 40', body: 'push {r4, r5, r6, lr}\n1:\nldmia r1!, {r3, r4, r5, r6}\nstmia r0!, {r3, r4, r5, r6}\nsubs r2, r2, #4\nbne 1b\npop {r4, r5, r6, pc}', extra: '.data\nsource: .word 10, 20, 30, 40\ntarget: .word 0, 0, 0, 0', cases: [{ args: [[0, 0, 0, 0], [10, 20, 30, 40], 4], after: { 0: [10, 20, 30, 40], 1: [10, 20, 30, 40] } }, { args: [[0, 0, 0, 0, 0, 0, 0, 0, 99], [1, 2, 3, 4, 5, 6, 7, 8], 8], after: { 0: [1, 2, 3, 4, 5, 6, 7, 8, 99] } }] }),
  ]),
  armLesson('arm-only', 'Only in ARM state', 'Learn the instructions that Thumb-2 left out.', [
    'A handful of instructions exist only in the ARM instruction set. Some are useful, others are history that you may meet in old code.',
    '**Reverse subtract with carry.** [[rsc]] is to [[rsb]] what [[sbc]] is to [[sub]]. It computes the last operand minus the first, minus the borrow. Together with `rsbs`, it negates a 64-bit number:',
    armDemo('mov r0, #5              @ low half\nmov r1, #0              @ high half\nrsbs r0, r0, #0         @ r0 = -5\nrsc r1, r1, #0          @ r1 = -1\nsvc #0'),
    '**All four directions of blocks.** You saw the endings `ia`, `ib`, `da` and `db`. The older names describe a stack instead: does it grow down or up, and does `sp` point at the last item (full) or at the free place after it (empty)? A load and a store with the same stack name match each other.',
    { table: [['Load', 'Store that matches', 'Stack'], ['`ldmia` = `ldmfd`', '`stmdb` = `stmfd`', 'full, descending: the one everybody uses'], ['[[ldmib]] = `ldmed`', '[[stmda]] = `stmed`', 'empty, descending'], ['[[ldmda]] = `ldmfa`', '[[stmib]] = `stmfa`', 'full, ascending'], ['`ldmdb` = `ldmea`', '`stmia` = `stmea`', 'empty, ascending']] },
    armDemo('ldr r0, =area\nmov r1, #1\nmov r2, #2\nstmib r0!, {r1, r2}     @ skips the first word\nldr r3, [r0]            @ r3 = 2\nldmda r0!, {r4, r5}     @ r5 = 2\nldr r0, =area\nldmib r0, {r4, r5}      @ r4 = 1\nadd r0, r0, #8\nstmda r0, {r1, r2}      @ ends at area + 8\nldr r3, [r0, #-4]       @ r3 = 1\nsvc #0\n\n.data\narea: .word 0, 0, 0'),
    '**Swap.** [[swp]] exchanges a register with a word in memory in one step, and `swpb` does it with a byte. Before `ldrex` existed, locks were built on it. It is deprecated: with several processors it holds up all of them.',
    armDemo('ldr r1, =lock\nmov r0, #1\nswp r2, r0, [r1]        @ r2 = 0\nswp r2, r0, [r1]        @ r2 = 1\nswpb r2, r0, [r1]       @ r2 = 1\nsvc #0\n\n.data\nlock: .word 0'),
    'The first swap found the lock free, and the second found it taken.',
    '**Byte order of data.** [[setend]] makes all following loads and stores big-endian, or little-endian again. Thumb code on ARMv7-A can use it too, but Cortex-M cannot. It affects data only, never instructions. [[rev]] is usually the better tool, and newer processors may not support `setend`.',
    armDemo('ldr r1, =number\nldr r0, [r1]            @ r0 = 0x78563412\nsetend be\nldr r0, [r1]            @ r0 = 0x12345678\nsetend le\nsvc #0\n\n.data\nnumber: .byte 0x12, 0x34, 0x56, 0x78'),
    '**Jazelle.** [[bxj]] was made to switch to a third state that ran Java code directly. Nobody uses that any more, and on current processors `bxj` does the same as `bx`.',
    armDemo('adr r3, next\nbxj r3\nmov r0, #1\nnext:\nmov r0, #2              @ r0 = 2\nsvc #0'),
  ], [
    ['Which load belongs to a stack that was filled with `stmda`?', '`ldmib`. Under their stack names, both end in `ed`.'],
    ['What replaces `rsc` in Thumb-2?', 'Put 0 in a register and use `sbc` with it as the first operand.'],
  ], [
    armTask({ id: 'negate64', title: 'Negate 64 bits', task: 'Negate the 64-bit number in `r0` (low) and `r1` (high), in two instructions besides `bx lr`.', hint: '`rsbs`, then `rsc`.', call: 'negate64', doc: 'r1:r0 = -r1:r0', sample: 'mov r0, #5\nmov r1, #0', bytes: 12, body: 'rsbs r0, r0, #0\nrsc r1, r1, #0\nbx lr', cases: [{ args: [5, 0], result: -5, high: -1 }, { args: [0, 0], result: 0, high: 0 }, { args: [0, 1], result: 0, high: -1 }, { args: [-1, -1], result: 1, high: 0 }] }),
  ]),
  armLesson('coprocessors', 'Coprocessors', 'Read the system registers of larger processors.', [
    'ARM reserved part of its instruction set for **coprocessors**: up to 16 helpers, each with registers of its own. The FPU and NEON are numbers 10 and 11. Their `v` instructions are coprocessor instructions with nicer names. Number 15 is the **system control** of ARMv7-A: it sets up caches, memory protection and more.',
    'The CPU knows nothing about what a coprocessor does. So the instructions are general, and the manual of the processor tells you which numbers to write:',
    { table: [['Instruction', 'Does'], ['[[mrc]]', 'copies a coprocessor register to a normal one'], ['`mcr`', 'copies a normal register to the coprocessor'], ['[[mrrc]], `mcrr`', 'the same with two registers, for 64 bits'], ['[[cdp]]', 'makes the coprocessor calculate'], ['[[ldc]], `stc`', 'moves data between coprocessor and memory; `ldcl` and `stcl` move a longer piece']] },
    'Each has a second form with a 2 at the end, for even more instructions: `mrc2`, `mcr2`, `mrrc2`, `mcrr2`, `cdp2`, `ldc2`, `ldc2l`, `stc2` and `stc2l`.',
    'Read `mcr p15, 0, r0, c13, c0, 2` like this: coprocessor 15, operation 0, from `r0`, register 13, with 0 and 2 to select which of several registers with that number is meant.',
    'Normal programs may touch very little of this. One useful case is the **thread ID register**. An operating system keeps it separate for each thread, so a program can find the data of the running thread. Linux programs read `c13, c0, 3` for this. The one ending in 2 can also be written:',
    armDemo('ldr r0, =1234\nmcr p15, 0, r0, c13, c0, 2\nmrc p15, 0, r1, c13, c0, 2      @ r1 = 1234\nsvc #0'),
    'Reading anything else in a normal program is an undefined instruction, both here and on hardware. An operating system that runs in a privileged mode can use them all. That is also where you would go on to learn about caches and the MMU.',
  ], [
    ['Why do floating-point instructions exist as `vadd` and not as `cdp`?', 'They are the same to the CPU. The names are for people: `cdp p10, …` would be unreadable.'],
    ['What is the difference between `mrc` and `mrs`?', '`mrs` reads a special register of the CPU itself. `mrc` reads a register of a coprocessor.'],
  ], []),
  armLesson('arm-interworking', 'Mixing ARM and Thumb', 'Call Thumb functions from ARM code, and the other way round.', [
    'A program can contain both kinds of code. The CPU is always in one of two **states**, and reads instructions accordingly. Running Thumb code in ARM state gives nonsense, so every switch must be right.',
    'Instructions never start at an odd address, so bit 0 of a code address is free to hold the state: 0 for ARM, 1 for Thumb. You met this bit with function pointers. Now you know what it is for.',
    { table: [['Instruction', 'State afterwards'], ['`b label`, `bl label`', 'the same'], ['`blx label`', 'the other one'], ['`bx r3`, `blx r3`', 'from bit 0 of the register'], ['`pop {pc}`', 'from bit 0 of the loaded address']] },
    armDemo('mov r0, #7\nblx double              @ switches to Thumb\nsvc #2                  @ print 14\nsvc #0\n\n.thumb\n.thumb_func\ndouble:\nadds r0, r0, r0\nbx lr                   @ switches back'),
    'Returning needs no thought: [[bl]] and [[blx]] save the caller\'s state in bit 0 of `lr`, and `bx lr` restores it.',
    '`.thumb` and `.arm` only tell the assembler which code to produce from here on. They do not switch the CPU. `.thumb_func` marks the next label as Thumb code, so that its address gets the 1 in bit 0.',
    'Step through the program and watch the state shown next to the registers. When functions are in different files, you write `bl` everywhere and the linker inserts `blx` where it is needed. [[interworking|The reference]] has more.',
  ], [
    ['Why is `mov pc, lr` a poor way to return?', 'In Thumb state it ignores bit 0 and never switches to ARM. `bx lr` works in both states.'],
    ['What if you branch from ARM code to a Thumb function with bit 0 clear?', 'The CPU stays in ARM state and reads pairs of Thumb instructions as single ARM ones. Almost anything can happen.'],
  ], [
    armTask({ id: 'call-twice', title: 'Whatever state it is in', task: '`r0` is a number and `r1` the address of a function, which may be ARM or Thumb code. Call it with the number, call it again with the result, and return the second result.', hint: 'Keep the address in `r4`, because the function may destroy `r1`. `blx r4` handles both states.', call: 'call_twice', doc: 'r0 = f(f(r0)), where r1 is the address of f', sample: 'mov r0, #5\nldr r1, =triple', body: 'push {r4, lr}\nmov r4, r1\nblx r4\nblx r4\npop {r4, pc}', extra: '@ ARM code\nadd_ten:\nadd r0, r0, #10\nmov r1, #0\nmov r2, #0\nmov r3, #0\nbx lr\n\n.thumb\n.thumb_func\ntriple:\nadd r0, r0, r0, lsl #1\nmovs r1, #0\nmovs r2, #0\nmovs r3, #0\nbx lr', cases: [{ args: [5, { label: 'triple' }], result: 45 }, { args: [5, { label: 'add_ten' }], result: 25 }, { args: [-1, { label: 'triple' }], result: -9 }] }),
  ]),
  armLesson('arm-division', 'Project: dividing without a divider', 'Write the routine that many ARM processors need.', [
    'Not every ARMv7 processor can divide. The Cortex-A8 and A9, for example, have no `udiv`, so compilers call a function instead. This project writes one, and it uses most of what this unit covered.',
    '**A fixed divisor** needs no division at all. Multiply by the reciprocal and keep the high half. For 10, the magic number is `0xcccccccd`, which is 2 to the power 35 divided by 10, rounded up:',
    armDemo('ldr r0, =1234\nldr r1, =0xcccccccd\numull r2, r3, r0, r1    @ r3 = high half\nmov r0, r3, lsr #3      @ 32 + 3 = 35 places\nsvc #2                  @ print 123\nsvc #0'),
    'This gives the exact quotient for every unsigned 32-bit number.',
    '**Any divisor** takes long division, as on paper but in binary. Go through the bits of the number from the top. For each:',
    { list: ['Double the remainder, and bring in the next bit of the number.', 'If the remainder is now at least the divisor, subtract the divisor and write a 1 into the quotient. Otherwise write a 0.'] },
    'A neat trick saves a register. Shifting the number left pushes its top bit into the carry flag, and frees a place at the bottom for a bit of the quotient. After 32 rounds, the number is gone and the quotient stands in its place:',
    { code: layout('adds r0, r0, r0         @ top bit goes to C\nadc r2, r2, r2          @ remainder * 2 + C') },
    'Try it on paper with 4 bits first, for example 13 divided by 3.',
  ], [
    ['Why does each binary digit need at most one subtraction?', 'A binary digit is 0 or 1. In decimal long division, a digit goes up to 9, so you may subtract up to nine times.'],
    ['How do you get the remainder by 10 from the quotient?', 'Multiply back and subtract, with [[mls]]: number - quotient × 10.'],
  ], [
    armTask({ id: 'last-digit', title: 'The last digit', task: 'Return the last decimal digit of the unsigned number `r0`, without a divide instruction.', hint: 'Compute the quotient by 10 as above, but keep `r0`. Then use `mls` with 10 in a register.', call: 'last_digit', doc: 'r0 = last decimal digit of r0', sample: 'ldr r0, =9876', body: 'ldr r1, =0xcccccccd\numull r2, r3, r0, r1\nmov r3, r3, lsr #3      @ r0 / 10\nmov r1, #10\nmls r0, r3, r1, r0\nbx lr', avoid: ['udiv', 'sdiv'], cases: [{ args: [9876], result: 6 }, { args: [0], result: 0 }, { args: [10], result: 0 }, { args: [4294967295], result: 5 }, { args: [4294967289], result: 9 }] }),
    armTask({ id: 'long-division', title: 'Long division', task: 'Divide the unsigned number `r0` by `r1`, which is not 0. Return the quotient in `r0` and the remainder in `r1`, without a divide instruction.', hint: 'Start with remainder `r2` = 0 and counter `r3` = 32. In each round, do the two instructions above, then `cmp r2, r1`, `subhs r2, r2, r1` and `addhs r0, r0, #1`.', call: 'divide', doc: 'r0 = r0 / r1, r1 = remainder', sample: 'mov r0, #100\nmov r1, #7', body: 'mov r2, #0              @ remainder\nmov r3, #32             @ bits to go\n1:\nadds r0, r0, r0         @ top bit goes to C\nadc r2, r2, r2          @ remainder * 2 + C\ncmp r2, r1\nsubhs r2, r2, r1\naddhs r0, r0, #1        @ a 1 in the quotient\nsubs r3, r3, #1\nbne 1b\nmov r1, r2\nbx lr', avoid: ['udiv', 'sdiv'], cases: [{ args: [100, 7], result: 14, high: 2 }, { args: [5, 9], result: 0, high: 5 }, { args: [0, 3], result: 0, high: 0 }, { args: [3000000000, 1000], result: 3000000, high: 0 }, { args: [3000000000, 2900000000], result: 1, high: 100000000 }] }),
  ]),
] }
