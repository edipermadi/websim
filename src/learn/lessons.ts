import { demo, layout, lesson, task } from './frame'
import { ARM_UNIT } from './arm-lessons'
import MAKEFILE from './qemu/Makefile?raw'
import LINK from './qemu/link.ld?raw'
import MAIN from './qemu/main.s?raw'
import STARTUP from './qemu/startup.s?raw'
import type { Unit } from './types'

/** The course. Links lead to the Thumb-2 reference, and in the ARM unit to the ARM one. Every program, exercise and solution here is run by the tests. */
export const UNITS: Unit[] = [
  { title: 'First steps', lessons: [
    lesson('first-program', 'Your first program', 'Write, run and step through a program of a few instructions.', [
      'A CPU does one small thing at a time: add two numbers, copy a value, jump to another place. Each of these steps is an **instruction**. Assembly language is a way to write them down, one per line.',
      'The CPU works on **registers**: a handful of places inside it that each hold one 32-bit number. You will mostly use `r0` to `r12`.',
      demo('movs r0, #42            @ put 42 in r0\nsvc #2                  @ print 42\nmovs r0, #0\nsvc #0                  @ end the program'),
      'Every line has the same shape. First comes the **mnemonic**, the name of the instruction. Then come its **operands**, with the destination first: `movs r0, #42` moves 42 into `r0`. A `#` marks a constant. Everything after `@` is a comment.',
      '[[svc]] asks the system for a service, chosen by its number. In this simulator:',
      { table: [['Instruction', 'Does'], ['`svc #0`', 'ends the program'], ['`svc #1`', 'prints the character whose code is in `r0`'], ['`svc #2`', 'prints the number in `r0`'], ['`svc #4`', 'prints `r0` in hexadecimal']] },
      '**Try it.** Open the program in the simulator and press Step instead of Run. After each step, look at the registers: the ones that changed are highlighted. Step back undoes a step. This is the best tool you have. Whenever a program surprises you, step through it.',
      'A character is also just a number. You can write it as `#\'A\'` instead of looking up that its code is 65.',
    ], [
      ['What does `movs r3, #7` do?', 'It puts the number 7 into register `r3`. Nothing else changes, except the flags, which come later.'],
      ['Why does the program need `svc #0`?', 'The CPU never stops by itself. Without it, it would go on to whatever comes next in memory.'],
    ], [
      { id: 'print-100', title: 'Print a number', task: 'Write a program that prints 100.', hint: 'It is the program above with another number. Remember `svc #0` at the end.', starter: layout('@ your code here\n\nsvc #0') + '\n', solution: layout('movs r0, #100\nsvc #2\nsvc #0') + '\n', trials: [{ output: '100' }] },
      { id: 'print-hi', title: 'Say hi', task: 'Print the two letters `Hi`, using `svc #1` for each.', hint: 'Put `#\'H\'` in `r0`, print it, then do the same with `#\'i\'`.', starter: layout('@ your code here\n\nsvc #0') + '\n', solution: layout("movs r0, #'H'\nsvc #1\nmovs r0, #'i'\nsvc #1\nsvc #0") + '\n', trials: [{ output: 'Hi' }] },
    ]),
    lesson('arithmetic', 'Registers and arithmetic', 'Compute a formula step by step.', [
      'Arithmetic instructions take two inputs and a destination: `adds r0, r1, r2` means r0 = r1 + r2. The last input can also be a constant.',
      { table: [['Instruction', 'Result'], ['`adds r0, r1, r2`', 'r0 = r1 + r2'], ['`subs r0, r1, #5`', 'r0 = r1 - 5'], ['`rsbs r0, r1, #0`', 'r0 = 0 - r1, the negative of r1'], ['`mul r0, r1, r2`', 'r0 = r1 × r2; both must be registers'], ['`mov r0, r1`', 'r0 = r1']] },
      'One instruction does one operation, so you break a formula into steps. This computes 6 × 7 + 8:',
      demo('movs r0, #6\nmovs r1, #7\nmul r0, r0, r1          @ r0 = 42\nadds r0, r0, #8\nsvc #2                  @ print 50\nsvc #0'),
      'The destination may be one of the inputs, as in `adds r0, r0, #8`. The old value is then gone. If you still need it, put the result in another register.',
      'The `s` at the end of `adds` means that the instruction also sets the **flags**, which you will need for decisions. For now, write it wherever you see it here. [[mul]] has no `s` in most forms.',
      '**About the exercises.** From here on they give you a frame. The first lines set up an example and call your code with [[bl]]. Your code starts at the label, a name with a colon, and `bx lr` returns from it. The check calls it again with other numbers. Use only `r0` to `r3`. How calls work is the subject of a later unit.',
    ], [
      ['r1 is 10 and r2 is 3. What is in r2 after `subs r2, r1, r2`?', '7. Both inputs are read before the destination is written.'],
      ['How do you compute 5 - r0 in one instruction?', '`rsbs`, or `rsb r0, r0, #5`. The name means reverse subtract.'],
    ], [
      task({ id: 'perimeter', title: 'Around a rectangle', task: 'The width is in `r0` and the height in `r1`. Put the perimeter, 2 × (width + height), in `r0`.', hint: 'Add the two first. Then add the sum to itself.', call: 'perimeter', doc: 'r0 = 2 * (r0 + r1)', sample: 'movs r0, #3\nmovs r1, #4', body: 'adds r0, r0, r1\nadds r0, r0, r0\nbx lr', cases: [{ args: [3, 4], result: 14 }, { args: [10, 0], result: 20 }, { args: [1000, 234], result: 2468 }] }),
      task({ id: 'formula', title: 'A formula', task: 'x is in `r0`. Compute x² + 3x + 1 in `r0`.', hint: 'You need x twice, so compute x² into `r1`. A constant for `mul` must be in a register.', call: 'formula', doc: 'r0 = r0 * r0 + 3 * r0 + 1', sample: 'movs r0, #5', body: 'mul r1, r0, r0          @ x * x\nmovs r2, #3\nmul r0, r0, r2          @ 3x\nadds r0, r0, r1\nadds r0, r0, #1\nbx lr', cases: [{ args: [5], result: 41 }, { args: [0], result: 1 }, { args: [100], result: 10301 }, { args: [-2], result: -1 }] }),
    ]),
    lesson('numbers', 'Hexadecimal and negative numbers', 'Read hexadecimal, and see how one register can hold 4294967295 or -1.', [
      'A register is 32 **bits**, each 0 or 1. Long rows of bits are hard to read, so programmers write them in **hexadecimal**: one digit from 0 to f for every four bits. In `0x2f`, the `2` is `0010` and the `f` is `1111`, so the value is 2 × 16 + 15 = 47.',
      { table: [['Decimal', 'Hexadecimal', 'Binary'], ['5', '`0x5`', '`0101`'], ['10', '`0xa`', '`1010`'], ['15', '`0xf`', '`1111`'], ['16', '`0x10`', '`1 0000`'], ['255', '`0xff`', '`1111 1111`']] },
      '**Negative numbers.** Registers wrap around: one less than 0 is `0xffffffff`, all bits set. So that pattern can stand for -1. This is called two\'s complement. The top bit is 1 exactly for the negative numbers.',
      demo("movs r0, #0\nsubs r0, r0, #1\nsvc #2                  @ print -1\nmov r4, r0\nmovs r0, #' '\nsvc #1\nmov r0, r4\nsvc #4                  @ print 0xffffffff\nsvc #0"),
      'The register does not know which of the two you mean. Adding, subtracting and multiplying give the right bits either way. Only comparing, dividing, shifting right and widening need separate signed and unsigned instructions.',
      'To negate a number, invert all its bits and add 1. [[mvn]] inverts bits, and `rsbs r0, r0, #0` does the whole job.',
      '**Large constants.** `movs` can hold 0 to 255. [[movw]] goes up to 65535. For any other value, write `ldr r0, =0x12345678` and the assembler finds a way; see [[literals|how it does that]].',
    ], [
      ['What is `0x64` in decimal?', '100: 6 × 16 + 4.'],
      ['Which number is `0xfffffffe`, read as signed?', '-2. It is one less than `0xffffffff`, which is -1.'],
    ], [
      task({ id: 'orange', title: 'A big constant', task: 'Return the colour orange, `0x00ff8040`, in `r0`.', hint: 'Use `ldr` with `=`.', call: 'orange', doc: 'r0 = 0x00ff8040', sample: '', then: 'svc #4                  @ print r0 in hexadecimal', body: 'ldr r0, =0x00ff8040\nbx lr', hex: true, cases: [{ args: [], result: 0xff8040 }] }),
      task({ id: 'negate', title: 'Negate by hand', task: 'Return the negative of `r0`, without `rsb` or `sub`. Use the rule about inverting bits.', hint: '`mvn r0, r0`, then add 1.', call: 'negate', doc: 'r0 = -r0', sample: 'movs r0, #9', body: 'mvn r0, r0\nadds r0, r0, #1\nbx lr', avoid: ['rsb', 'sub', 'mul'], cases: [{ args: [9], result: -9 }, { args: [-1], result: 1 }, { args: [0], result: 0 }, { args: [123456], result: -123456 }] }),
    ]),
    lesson('masks', 'Working on single bits', 'Set, clear, flip and pick out bits.', [
      'Bits often have separate meanings: one switches a motor on, another says a key is pressed. **Logical instructions** work on all 32 bits side by side.',
      { table: [['Instruction', 'Each result bit is 1 if', 'Used to'], ['[[and]]', 'both input bits are 1', 'keep some bits and clear the rest'], ['[[orr]]', 'at least one is 1', 'set bits'], ['[[eor]]', 'exactly one is 1', 'flip bits'], ['[[bic]]', 'the first is 1 and the second is 0', 'clear bits']] },
      'The second input is called a **mask**. Its 1 bits mark the places you care about. Bit 0 is the lowest and has the value 1, bit 1 has 2, bit 2 has 4, and so on.',
      demo("movw r4, #0x1234\nand r0, r4, #0xff       @ keep the low 8 bits\nsvc #4                  @ print 0x00000034\nmovs r0, #' '\nsvc #1\norr r0, r4, #0x8000     @ set bit 15\nsvc #4                  @ print 0x00009234\nsvc #0"),
      'Characters give a nice example. The code of a small letter is that of the capital plus `0x20`: `A` is `0x41` and `a` is `0x61`. So flipping bit 5 with `eor` changes the case.',
      'Not every mask fits into an instruction. If the assembler complains, load it into a register with `ldr r2, =mask` first. [[operand2|The reference]] has the rules.',
    ], [
      ['Which mask selects bits 4 to 7?', '`0xf0`: `1111 0000` in binary.'],
      ['What does `eor r0, r0, r0` give?', '0, because no bit differs from itself.'],
    ], [
      task({ id: 'settings', title: 'Change some settings', task: 'In `r0`, set bit 3 and clear bits 0 and 1. Leave all other bits alone.', hint: 'Bit 3 has the value 8. Bits 0 and 1 together are 3. Use `orr` and `bic`.', call: 'settings', doc: 'set bit 3 of r0, clear bits 0 and 1', sample: 'movs r0, #0x47', then: 'svc #4                  @ print r0 in hexadecimal', body: 'orr r0, r0, #8\nbic r0, r0, #3\nbx lr', hex: true, cases: [{ args: [0x47], result: 0x4c }, { args: [0], result: 8 }, { args: [0xffffffff], result: 0xfffffffc }, { args: [0x80000008], result: 0x80000008 }] }),
      task({ id: 'swap-case', title: 'Swap the case', task: '`r0` holds the code of a letter. Return the same letter in the other case.', hint: 'One `eor` is enough.', call: 'swap_case', doc: 'r0 = the letter in r0, in the other case', sample: "movs r0, #'g'", then: 'svc #1                  @ print a character', body: 'eor r0, r0, #0x20\nbx lr', cases: [{ args: [103], result: 71 }, { args: [65], result: 97 }, { args: [122], result: 90 }] }),
    ]),
    lesson('shifts', 'Shifts and bit fields', 'Move bits, multiply by constants, and unpack values.', [
      'A **shift** moves all bits to the left or right. Moving left by one place doubles a number, just as adding a 0 at the end of a decimal number multiplies it by ten.',
      { table: [['Instruction', 'Effect'], ['`lsls r0, r1, #n`', 'left; multiplies by 2 to the power n'], ['`lsrs r0, r1, #n`', 'right, filling with zeros; divides an unsigned number'], ['`asrs r0, r1, #n`', 'right, filling with copies of the sign; for signed numbers']] },
      'Better still, many instructions can shift their last operand on the way. `add r0, r1, r1, lsl #2` computes r1 + 4 × r1, which is 5 × r1, in one go:',
      demo('movs r1, #9\nadd r0, r1, r1, lsl #2  @ 9 + 36\nsvc #2                  @ print 45\nsvc #0'),
      '**Bit fields.** Several small values are often packed into one register. A colour may be `0x00RRGGBB`: 8 bits each for red, green and blue. To unpack one, shift it down and mask it. [[ubfx]] does both: `ubfx r0, r1, #16, #8` takes the 8 bits that start at bit 16. [[bfi]] puts a field back.',
    ], [
      ['r0 is 3. What is it after `lsls r0, r0, #4`?', '48: 3 × 16.'],
      ['Why is `lsr` wrong for halving -8?', 'It moves a 0 into the sign bit and gives a huge positive number. `asr` keeps the sign and gives -4.'],
    ], [
      task({ id: 'times-ten', title: 'Ten times, without multiplying', task: 'Return 10 × `r0` without a multiply instruction.', hint: 'First make 5 × r0 as above, then double it.', call: 'times_ten', doc: 'r0 = 10 * r0', sample: 'movs r0, #7', body: 'add r0, r0, r0, lsl #2  @ 5x\nlsls r0, r0, #1         @ 10x\nbx lr', avoid: ['mul', 'mla', 'umull', 'smull'], cases: [{ args: [7], result: 70 }, { args: [0], result: 0 }, { args: [-3], result: -30 }, { args: [123456], result: 1234560 }] }),
      task({ id: 'green', title: 'How green?', task: '`r0` is a colour of the form `0x00RRGGBB`. Return its green part, 0 to 255.', hint: 'Green starts at bit 8 and is 8 bits wide.', call: 'green', doc: 'r0 = green part of the colour in r0', sample: 'ldr r0, =0x00336699', then: 'svc #4                  @ print r0 in hexadecimal', body: 'ubfx r0, r0, #8, #8\nbx lr', hex: true, cases: [{ args: [0x336699], result: 0x66 }, { args: [0xff00ff], result: 0 }, { args: [0xffffff], result: 0xff }, { args: [0x000180], result: 1 }] }),
    ]),
  ] },
  { title: 'Decisions and loops', lessons: [
    lesson('branches', 'Comparing and branching', 'Choose between two paths.', [
      'Normally the CPU runs one instruction after the other. A **branch** makes it continue somewhere else: `b done` jumps to the label `done`.',
      'A conditional branch jumps only if a condition holds. You compare first, then branch on the result:',
      demo('movs r0, #12\nmovs r1, #30\ncmp r0, r1              @ compare r0 with r1\nbge done                @ if r0 >= r1, keep r0\nmov r0, r1              @ otherwise take r1\ndone:\nsvc #2                  @ print 30\nsvc #0'),
      '[[cmp]] subtracts the second value from the first, throws the result away and keeps four [[flags|flags]]: was it zero (Z), negative (N), was there a carry (C) or an overflow (V)? The condition tests them. You rarely need to think of the flags themselves:',
      { table: [['After `cmp r0, r1`', 'Signed', 'Unsigned'], ['r0 = r1', '`beq`', '`beq`'], ['r0 ≠ r1', '`bne`', '`bne`'], ['r0 < r1', '`blt`', '`blo`'], ['r0 ≤ r1', '`ble`', '`bls`'], ['r0 > r1', '`bgt`', '`bhi`'], ['r0 ≥ r1', '`bge`', '`bhs`']] },
      'Signed and unsigned differ because `0xffffffff` is either -1 or a very large number. Choosing the wrong column is a classic mistake.',
      'Notice the shape: assembly often tests the opposite condition, in order to jump **over** the code that belongs to the `if`.',
      'Instructions ending in `s` set the flags too. After `subs r0, r0, #1`, `beq` jumps if the result was 0, with no `cmp` needed.',
    ], [
      ['r0 is -1 and r1 is 1. After `cmp r0, r1`, does `bhi` jump?', 'Yes. `hi` is unsigned, where -1 counts as 4294967295. `bgt` would not jump.'],
      ['What runs after a branch whose condition is false?', 'Simply the next instruction.'],
    ], [
      task({ id: 'smaller', title: 'The smaller one', task: 'Return the smaller of the signed numbers `r0` and `r1`.', hint: 'Compare them. If `r0` is already the smaller one, jump over a `mov`.', call: 'smaller', doc: 'r0 = the smaller of r0 and r1', sample: 'movs r0, #20\nmovs r1, #8', body: 'cmp r0, r1\nble 1f\nmov r0, r1\n1:\nbx lr', cases: [{ args: [20, 8], result: 8 }, { args: [8, 20], result: 8 }, { args: [-5, 3], result: -5 }, { args: [3, -5], result: -5 }, { args: [4, 4], result: 4 }] }),
      task({ id: 'sign', title: 'The sign of a number', task: 'Return 1 if `r0` is positive, -1 if it is negative and 0 if it is zero.', hint: 'Compare with 0. That gives three cases, so you need two conditional branches. `mov r0, #-1` works.', call: 'sign', doc: 'r0 = 1, 0 or -1: the sign of r0', sample: 'mov r0, #-30', body: 'cmp r0, #0\nbeq done\nblt negative\nmovs r0, #1\nb done\nnegative:\nmov r0, #-1\ndone:\nbx lr', cases: [{ args: [-30], result: -1 }, { args: [30], result: 1 }, { args: [0], result: 0 }, { args: [0x80000000], result: -1 }, { args: [0x7fffffff], result: 1 }] }),
    ]),
    lesson('loops', 'Loops', 'Repeat code, and get the number of rounds right.', [
      'A loop is a branch that goes backward. The simplest one counts down, because `subs` sets the flags for free:',
      demo('movs r4, #3\nagain:\nmov r0, r4\nsvc #2                  @ print 321\nsubs r4, r4, #1\nbne again               @ until r4 is 0\nsvc #0'),
      'This runs the body before it tests, so it always runs at least once. If the count may be 0, test before the first round:',
      { code: layout('cmp r1, #0\nbeq done\nagain:\n@ ... the body ...\nsubs r1, r1, #1\nbne again\ndone:') },
      '[[cbz]] combines the first two lines: `cbz r1, done` jumps if `r1` is zero, without touching the flags.',
      'Mistakes in loops are usually off by one. Before you run a loop, go through it on paper for 0, 1 and 2 rounds. In the simulator, put a breakpoint at the label by clicking left of the line number, then press Run repeatedly.',
      'A name like `again` can exist only once in a program. For small jumps there are **numeric labels**: `1:` can be reused, `1b` means the last one before, and `1f` the next one after.',
    ], [
      ['How often does a countdown loop run if the counter starts at 0?', '4294967296 times. 0 - 1 wraps to `0xffffffff`, which is not 0, so it keeps going.'],
      ['Why does `subs` need its `s` here?', 'Without it the flags would not change, and `bne` would test something older.'],
    ], [
      task({ id: 'sum-to', title: 'Add them up', task: 'Return 1 + 2 + … + `r0`. For 0, return 0. Use a loop.', hint: 'Keep the sum in `r1`, starting at 0. Add `r0`, then count it down.', call: 'sum_to', doc: 'r0 = 1 + 2 + ... + r0', sample: 'movs r0, #10', body: 'movs r1, #0\ncbz r0, 2f\n1:\nadds r1, r1, r0\nsubs r0, r0, #1\nbne 1b\n2:\nmov r0, r1\nbx lr', cases: [{ args: [10], result: 55 }, { args: [1], result: 1 }, { args: [0], result: 0 }, { args: [1000], result: 500500 }] }),
      task({ id: 'power', title: 'Powers', task: 'Return `r0` to the power `r1`, by multiplying repeatedly. Anything to the power 0 is 1.', hint: 'Start the result at 1 in `r2` and multiply it by `r0` as often as `r1` says.', call: 'power', doc: 'r0 = r0 to the power r1', sample: 'movs r0, #3\nmovs r1, #4', body: 'movs r2, #1\ncbz r1, 2f\n1:\nmul r2, r2, r0\nsubs r1, r1, #1\nbne 1b\n2:\nmov r0, r2\nbx lr', cases: [{ args: [3, 4], result: 81 }, { args: [2, 10], result: 1024 }, { args: [7, 1], result: 7 }, { args: [9, 0], result: 1 }, { args: [-2, 3], result: -8 }] }),
    ]),
    lesson('division', 'Division and remainders', 'Take numbers apart with division.', [
      '[[udiv]] divides unsigned numbers and [[sdiv]] signed ones. Both drop the fraction. Dividing by 0 gives 0 here.',
      'There is no instruction for the remainder. You compute it: multiply the quotient back and subtract. [[mls]] does exactly that: `mls r3, r2, r1, r0` is r3 = r0 - r2 × r1.',
      demo("movs r0, #47\nmovs r1, #10\nudiv r2, r0, r1         @ 4\nmls r3, r2, r1, r0      @ 47 - 4 * 10\nmov r0, r2\nsvc #2                  @ print 4\nmovs r0, #' '\nsvc #1\nmov r0, r3\nsvc #2                  @ print 7\nsvc #0"),
      'Dividing by 10 splits off the last decimal digit. Repeat it until nothing is left, and you have all the digits, from right to left.',
      'Division is slow compared with other instructions, up to 12 cycles on a Cortex-M4. To divide an unsigned number by a power of two, use `lsrs`. For the remainder by a power of two, use `and`: `and r0, r0, #7` is the remainder by 8.',
    ], [
      ['How do you test whether a number is even?', 'Look at bit 0: `tst r0, #1`, then `beq` for even. [[tst]] is an `and` that only sets the flags.'],
      ['What is -7 divided by 2 with `sdiv`?', '-3. It rounds toward zero, while `asr` would give -4.'],
    ], [
      task({ id: 'digit-sum', title: 'Sum of digits', task: 'Return the sum of the decimal digits of the unsigned number `r0`. For 472 that is 13.', hint: 'In a loop: divide by 10, add the remainder to the sum, continue with the quotient until it is 0.', call: 'digit_sum', doc: 'r0 = sum of the decimal digits of r0', sample: 'mov r0, #472', body: 'movs r1, #0             @ sum\nmovs r2, #10\n1:\nudiv r3, r0, r2         @ quotient\nmls r0, r3, r2, r0      @ last digit\nadds r1, r1, r0\nmovs r0, r3\nbne 1b\nmov r0, r1\nbx lr', cases: [{ args: [472], result: 13 }, { args: [0], result: 0 }, { args: [1000000], result: 1 }, { args: [4294967295], result: 57 }] }),
      task({ id: 'gcd', title: 'Greatest common divisor', task: 'Return the greatest common divisor of the positive numbers `r0` and `r1`. Euclid\'s method: replace (a, b) by (b, a mod b) until b is 0. Then a is the answer.', hint: 'Compute the remainder into `r3`. Then move `r1` to `r0` and `r3` to `r1`.', call: 'gcd', doc: 'r0 = greatest common divisor of r0 and r1', sample: 'movs r0, #48\nmovs r1, #18', body: '1:\nudiv r2, r0, r1\nmls r3, r2, r1, r0      @ r0 mod r1\nmov r0, r1\nmovs r1, r3\nbne 1b\nbx lr', cases: [{ args: [48, 18], result: 6 }, { args: [18, 48], result: 6 }, { args: [17, 5], result: 1 }, { args: [100, 100], result: 100 }, { args: [1000000, 35], result: 5 }] }),
    ]),
    lesson('it', 'Conditional instructions', 'Make short decisions without branching.', [
      'Jumping over a single `mov` feels clumsy. Thumb-2 has a better way for short cases: the [[it]] instruction, for "if-then". It makes the next one to four instructions conditional.',
      demo('movs r0, #12\nmovs r1, #30\ncmp r0, r1\nit lt\nmovlt r0, r1            @ only if r0 < r1\nsvc #2                  @ print 30\nsvc #0'),
      'The instructions carry the condition in their name, as in `movlt`. For an if with an else, add an `e`: `ite` is followed by one instruction for the condition and one for its opposite.',
      { code: layout('cmp r0, r1\nite eq\nmoveq r0, #1            @ if equal\nmovne r0, #0            @ if not') },
      'More letters cover more instructions: `itt` is two for the condition, `ittee` two for each side. The conditions are the same as for branches. [[it-blocks|The details]] have some limits: for example, a branch can only come last.',
      'An instruction whose condition is false still takes a cycle. So `it` suits one or two instructions, and a branch suits more.',
    ], [
      ['Which condition goes on the third instruction after `itte gt`?', '`le`, the opposite of `gt`.'],
      ['Why not write `movslt` inside the block?', 'It would change the flags, and a second instruction in the block would test the new ones.'],
    ], [
      task({ id: 'absolute', title: 'Absolute value', task: 'Return the absolute value of the signed number `r0`, without any branch.', hint: 'Compare with 0. If it is less, negate with `rsblt r0, r0, #0`.', call: 'absolute', doc: 'r0 = absolute value of r0', sample: 'mov r0, #-25', body: 'cmp r0, #0\nit lt\nrsblt r0, r0, #0\nbx lr', avoid: ['b', 'cbz'], cases: [{ args: [-25], result: 25 }, { args: [25], result: 25 }, { args: [0], result: 0 }, { args: [-100000], result: 100000 }] }),
      task({ id: 'clamp', title: 'Keep it in range', task: 'Limit the signed number `r0` to the range 0 to 255: smaller numbers become 0, larger ones 255. No branches. (There is an instruction for exactly this, [[usat]]. Do it without.)', hint: 'Two comparisons, each followed by an `it` with one `mov`.', call: 'clamp', doc: 'r0 = r0, limited to 0..255', sample: 'mov r0, #300', body: 'cmp r0, #0\nit lt\nmovlt r0, #0\ncmp r0, #255\nit gt\nmovgt r0, #255\nbx lr', avoid: ['b', 'cbz', 'usat'], cases: [{ args: [300], result: 255 }, { args: [-4], result: 0 }, { args: [128], result: 128 }, { args: [255], result: 255 }, { args: [0], result: 0 }] }),
    ]),
    lesson('find-bugs', 'Finding bugs', 'Track down a mistake step by step instead of guessing.', [
      'Every programmer writes bugs. Finding them is a skill of its own, and it is mostly method:',
      { list: ['**Repeat it.** Find an input that gives a wrong result, the smaller the better.', '**Predict.** Before each step, say what the registers should hold afterwards.', '**Compare.** Step, and look. The first difference is where the bug shows itself. The cause is there or shortly before.', '**Explain.** Change the code only when you can say why it went wrong. Then run all the checks again.'] },
      'This program should add 4 + 3 + 2 + 1, but the result is too small:',
      demo('movs r1, #4             @ counter\nmovs r0, #0             @ sum\nagain:\nsubs r1, r1, #1\nbeq done\nadds r0, r0, r1\nb again\ndone:\nsvc #2                  @ print 6 but should be 10\nsvc #0'),
      'Step through the first round and predict `r0`. It should be 4 after the addition, but it is 3. The counter went down before it was added, so the 4 is lost. Adding first and counting down afterwards repairs it.',
      'Three suspects come up again and again in decisions and loops:',
      { table: [['Suspect', 'Question to ask'], ['The condition', 'Signed or unsigned? Should it include "equal"?'], ['The flags', 'Which instruction set them last, just before the branch?'], ['The ends', 'What happens for 0, for 1, and exactly at the limit?']] },
      '**About these exercises.** The code is complete but has one bug. Press Check, then follow "Step through this case" at a failed check. It opens the simulator with exactly that input. One small change is enough each time, so do not rewrite the function.',
    ], [
      ['A function works for the example you tried. Is it correct?', 'You only know that it works for that input. Try the ends of the range, negative numbers and values right at each limit.'],
      ['Why not just change things until the checks pass?', 'You may hide the bug instead of removing it, and you learn nothing about the next one.'],
    ], [
      task({ id: 'hunt-larger', title: 'Bug hunt: the larger one', task: 'This function should return the larger of the signed numbers `r0` and `r1`. It works for the example, but not for all numbers. Find the bug and fix it.', hint: 'Look at which cases fail: what do their numbers have in common? Then look at the table of conditions in the lesson on branching.', call: 'larger', doc: 'r0 = the larger of the signed numbers r0 and r1', sample: 'movs r0, #3\nmovs r1, #9', begin: 'cmp r0, r1\nbhs 1f\nmov r0, r1\n1:\nbx lr', body: 'cmp r0, r1\nbge 1f                  @ signed, so not bhs\nmov r0, r1\n1:\nbx lr', cases: [{ args: [3, 9], result: 9 }, { args: [9, 3], result: 9 }, { args: [-5, 2], result: 2 }, { args: [2, -5], result: 2 }, { args: [-1, -8], result: -1 }] }),
      task({ id: 'hunt-squares', title: 'Bug hunt: the loop that goes on', task: 'This function should return 1² + 2² + … + `r0`², for `r0` of at least 1. The loop does not stop when it should. Find the bug and fix it.', hint: 'Step to the `bne` in the round where `r0` becomes 0. Which instruction set the Z flag last?', call: 'squares', doc: 'r0 = 1*1 + 2*2 + ... + r0*r0', sample: 'movs r0, #3', begin: 'movs r1, #0             @ sum\n1:\nmul r2, r0, r0\nsubs r0, r0, #1\nadds r1, r1, r2\nbne 1b\nmov r0, r1\nbx lr', body: 'movs r1, #0             @ sum\n1:\nmul r2, r0, r0\nadds r1, r1, r2\nsubs r0, r0, #1         @ last, so that bne tests it\nbne 1b\nmov r0, r1\nbx lr', cases: [{ args: [3], result: 14 }, { args: [1], result: 1 }, { args: [10], result: 385 }] }),
      task({ id: 'hunt-digits', title: 'Bug hunt: how many digits?', task: 'This function should return how many decimal digits the unsigned number `r0` has. 472 has 3, and 0 has 1. It is right for most numbers. Find the bug and fix it.', hint: 'Step through the case 10. What should the comparison decide there?', call: 'digits', doc: 'r0 = number of decimal digits of r0', sample: 'mov r0, #472', begin: 'movs r1, #1             @ digits so far\nmovs r2, #10\n1:\ncmp r0, #10\nbls 2f                  @ one digit left\nudiv r0, r0, r2\nadds r1, r1, #1\nb 1b\n2:\nmov r0, r1\nbx lr', body: 'movs r1, #1             @ digits so far\nmovs r2, #10\n1:\ncmp r0, #10\nblo 2f                  @ one digit left: 0 to 9\nudiv r0, r0, r2\nadds r1, r1, #1\nb 1b\n2:\nmov r0, r1\nbx lr', cases: [{ args: [472], result: 3 }, { args: [7], result: 1 }, { args: [0], result: 1 }, { args: [10], result: 2 }, { args: [1000], result: 4 }, { args: [4294967295], result: 10 }] }),
    ]),
  ] },
  { title: 'Memory', lessons: [
    lesson('memory', 'Loading and storing', 'Keep values in memory and change them there.', [
      'Thirteen registers are soon full. Everything else lives in **memory**, a long row of bytes, each with a number: its **address**. A 32-bit value, called a **word**, takes four bytes.',
      'ARM can only calculate in registers. To change something in memory, you load it, change it and store it back:',
      demo('ldr r1, =counter        @ the address\nldr r0, [r1]            @ load the word there\nadds r0, r0, #1\nstr r0, [r1]            @ store it back\nldr r0, [r1]\nsvc #2                  @ print 42\nsvc #0\n\n.data\ncounter: .word 41'),
      'The square brackets mean "the memory at this address". So `r1` holds where the value is, and `[r1]` is the value. A register used like this is a **pointer**. Mixing up the two is the most common mistake of all.',
      'Note the direction of [[str]]: the register comes first and is the source.',
      '`.data` switches from code to variables. `counter:` names a place, and `.word 41` puts a word there. The [[directives|reference]] lists other kinds of data. Labels in `.data` are addresses, which is why it takes `ldr r1, =counter` to get one.',
      'In the simulator, open the Memory tab and step through the program. The bytes of a word appear lowest first, so 42, or `0x0000002a`, shows as `2a 00 00 00`. This order is called little-endian.',
    ], [
      ['What is the difference between `ldr r0, =counter` and `ldr r0, [r1]`?', 'The first puts the address of `counter` in `r0`. The second loads the word that `r1` points to.'],
      ['Two words follow each other in memory. How far apart are their addresses?', '4, because a word is four bytes.'],
    ], [
      { id: 'total', title: 'Price times quantity', task: 'Load the words `price` and `quantity`, multiply them, and store the product in `total`. The check tries other values.', hint: 'Load an address with `=`, then the value with `[ ]`. You need this three times.', trials: [{ words: { total: 84 } }, { set: { price: 250, quantity: 4 }, words: { total: 1000 } }, { set: { price: 99, quantity: 0 }, words: { total: 0 } }],
        starter: layout('@ your code here\n\nsvc #0\n\n.data\nprice:    .word 12\nquantity: .word 7\ntotal:    .word 1') + '\n', solution: layout('ldr r1, =price\nldr r0, [r1]\nldr r1, =quantity\nldr r2, [r1]\nmul r0, r0, r2\nldr r1, =total\nstr r0, [r1]\nsvc #0\n\n.data\nprice:    .word 12\nquantity: .word 7\ntotal:    .word 1') + '\n' },
      task({ id: 'swap', title: 'Swap two words', task: '`r0` and `r1` are the addresses of two words. Exchange the words.', hint: 'Load both words into `r2` and `r3` before you store anything.', call: 'swap', doc: 'exchange the words at the addresses r0 and r1', sample: 'ldr r0, =first\nldr r1, =second', then: 'ldr r1, =first\nldr r0, [r1]\nsvc #2                  @ should print 222', body: 'ldr r2, [r0]\nldr r3, [r1]\nstr r3, [r0]\nstr r2, [r1]\nbx lr', extra: '.data\nfirst:  .word 111\nsecond: .word 222', cases: [{ args: [[111], [222]], after: { 0: [222], 1: [111] } }, { args: [[-1], [0]], after: { 0: [0], 1: [-1] } }] }),
    ]),
    lesson('arrays', 'Arrays', 'Walk through a list of values.', [
      'An **array** is a row of values of the same size, one after the other. If `r1` points to the first word, the next is at `r1 + 4`, then `r1 + 8`, and so on.',
      { table: [['Form', 'Loads from', 'And then'], ['`ldr r0, [r1, #8]`', 'r1 + 8', ''], ['`ldr r0, [r1, r2, lsl #2]`', 'r1 + 4 × r2: the word with index r2', ''], ['`ldr r0, [r1], #4`', 'r1', 'adds 4 to r1'], ['`ldr r0, [r1, #4]!`', 'r1 + 4', 'keeps r1 + 4 in r1']] },
      'The form with `#4` after the brackets, called **post-indexed**, is made for walking: load a word and move the pointer to the next.',
      demo('ldr r1, =values\nmovs r2, #4             @ how many\nmovs r0, #0             @ sum\n1:\nldr r3, [r1], #4\nadds r0, r0, r3\nsubs r2, r2, #1\nbne 1b\nsvc #2                  @ print 100\nsvc #0\n\n.data\nvalues: .word 10, 20, 30, 40'),
      'The form with `!` is called **pre-indexed**. It moves the pointer first and then loads from the new place. The `!` means that the new address is written back to `r1`; without it, `r1` stays as it was. In C, post-indexed is `*p++` and pre-indexed is `*++p`.',
      'With a negative offset, it walks backward. Start just past the last word, and each round steps back before it loads:',
      demo('ldr r1, =end            @ just past the last word\nmovs r2, #3\n1:\nldr r0, [r1, #-4]!      @ step back, then load\nsvc #2                  @ print 321\nsubs r2, r2, #1\nbne 1b\nsvc #0\n\n.data\nvalues: .word 1, 2, 3\nend:'),
      'Pre-indexed also helps when you change a word in place: after the load, the pointer still points to that word, so a plain `str r0, [r1]` puts it back.',
      'Memory does not record how long an array is. The program must keep track, usually by passing the length along with the address. Reading past the end gives whatever is stored there, without any warning.',
      '[[addressing|All addressing modes]] work for storing too.',
    ], [
      ['`r1` points to an array of words. How do you load the fifth?', '`ldr r0, [r1, #16]`. The first is at offset 0, so the fifth is at 4 × 4.'],
      ['After the loop that adds up the four values, where does `r1` point?', 'Just past the last word, at `values + 16`.'],
      ['`r1` is `0x20000000`. Which address do `ldr r0, [r1], #4` and `ldr r0, [r1, #4]!` load from, and what is `r1` afterwards?', 'The first loads from `0x20000000`, the second from `0x20000004`. Afterwards `r1` is `0x20000004` in both cases.'],
    ], [
      task({ id: 'largest', title: 'The largest value', task: '`r0` points to an array of signed words and `r1` is their number, at least 1. Return the largest.', hint: 'Start with the first word as the largest so far. Compare each of the others with it.', call: 'largest', doc: 'r0 = largest of the r1 words at r0', sample: 'ldr r0, =values\nmovs r1, #5', body: 'ldr r2, [r0], #4        @ largest so far\nb 2f\n1:\nldr r3, [r0], #4\ncmp r3, r2\nit gt\nmovgt r2, r3\n2:\nsubs r1, r1, #1\nbne 1b\nmov r0, r2\nbx lr', extra: '.data\nvalues: .word 3, 17, -40, 8, 12', cases: [{ args: [[3, 17, -40, 8, 12], 5], result: 17 }, { args: [[-7], 1], result: -7 }, { args: [[-7, -3, -9], 3], result: -3 }, { args: [[1, 2, 3], 3], result: 3 }] }),
      task({ id: 'count-value', title: 'How many times?', task: '`r0` points to an array of `r1` words, and the array may be empty. Return how many of them equal `r2`.', hint: 'Count in `r3`. For another scratch register, use `r12`.', call: 'count_value', doc: 'r0 = how many of the r1 words at r0 equal r2', sample: 'ldr r0, =values\nmovs r1, #6\nmovs r2, #5', body: 'movs r3, #0\ncbz r1, 2f\n1:\nldr r12, [r0], #4\ncmp r12, r2\nit eq\naddeq r3, r3, #1\nsubs r1, r1, #1\nbne 1b\n2:\nmov r0, r3\nbx lr', extra: '.data\nvalues: .word 5, 1, 5, 5, 2, 0', cases: [{ args: [[5, 1, 5, 5, 2, 0], 6, 5], result: 3 }, { args: [[5, 1, 5], 3, 9], result: 0 }, { args: [[1], 0, 1], result: 0 }, { args: [[0, 0], 2, 0], result: 2 }] }),
      task({ id: 'running-total', title: 'Running totals', task: 'Replace each of the `r1` words at `r0`, at least one, by the sum of itself and all words before it. So 1, 2, 3 becomes 1, 3, 6. Use the pre-indexed form to move through the array.', hint: 'The first word stays as it is, so load it as the total so far. Then `ldr r3, [r0, #4]!` moves to the next word and loads it. Add it to the total and store the total with `str r2, [r0]`.', call: 'running_total', doc: 'each of the r1 words at r0 += all words before it', sample: 'ldr r0, =values\nmovs r1, #4', then: 'ldr r1, =values\nldr r0, [r1, #12]\nsvc #2                  @ should print 10', body: 'ldr r2, [r0]            @ total so far\nb 2f\n1:\nldr r3, [r0, #4]!       @ move on, then load\nadds r2, r2, r3\nstr r2, [r0]            @ back to the same place\n2:\nsubs r1, r1, #1\nbne 1b\nbx lr', extra: '.data\nvalues: .word 1, 2, 3, 4', cases: [{ args: [[1, 2, 3, 4], 4], after: { 0: [1, 3, 6, 10] } }, { args: [[5, -5, 7], 3], after: { 0: [5, 0, 7] } }, { args: [[9], 1], after: { 0: [9] } }] }),
      task({ id: 'reverse', title: 'Back to front', task: 'Reverse the array of `r1` words at `r0`, in place.', hint: 'Compute the address of the last word. Swap the outer two, move both pointers inward, and stop when they meet. `ldr r3, [r1]` and `str r3, [r1], #-4` can also walk backward.', call: 'reverse', doc: 'reverse the r1 words at r0', sample: 'ldr r0, =values\nmovs r1, #4', then: 'ldr r1, =values\nldr r0, [r1]\nsvc #2                  @ should print 4', body: 'add r1, r0, r1, lsl #2\nsubs r1, r1, #4         @ the last word\n1:\ncmp r0, r1\nbhs 2f\nldr r2, [r0]\nldr r3, [r1]\nstr r3, [r0], #4\nstr r2, [r1], #-4\nb 1b\n2:\nbx lr', extra: '.data\nvalues: .word 1, 2, 3, 4', cases: [{ args: [[1, 2, 3, 4], 4], after: { 0: [4, 3, 2, 1] } }, { args: [[1, 2, 3], 3], after: { 0: [3, 2, 1] } }, { args: [[9], 1], after: { 0: [9] } }] }),
    ]),
    lesson('strings', 'Bytes and strings', 'Work with text, one character at a time.', [
      'A character takes one byte, so text is an array of bytes. [[ldrb]] loads a single byte and clears the rest of the register. [[strb]] stores the lowest byte of a register.',
      'How long is a string? By a common convention, it ends with a byte of value 0. The directive `.asciz` adds one for you. A loop then runs until it finds the zero:',
      demo('ldr r4, =text\n1:\nldrb r0, [r4], #1       @ one byte further each time\ncbz r0, 2f              @ the end\nsvc #1                  @ print Hello\nb 1b\n2:\nsvc #0\n\n.data\ntext: .asciz "Hello"'),
      'The simulator also has `svc #3`, which prints the whole string at the address in `r0`.',
      'Characters are in order, so you can compare them: a code from `#\'a\'` to `#\'z\'` is a small letter. For a digit, subtracting `#\'0\'` gives its value.',
      'For 16-bit values there are [[ldrh]] and [[strh]]. If small values are signed, load them with [[ldrsb]] or [[ldrsh]], which extend the sign. Loading the byte `0xff` with `ldrb` gives 255, and with `ldrsb` -1.',
    ], [
      ['How many bytes does `.asciz "cat"` take?', '4: three letters and the zero.'],
      ['Why does the pointer move by 1 here and by 4 in the last lesson?', 'Because it moves by the size of one element: a byte here, a word there.'],
    ], [
      task({ id: 'string-length', title: 'Length of a string', task: '`r0` points to a string that ends with a zero byte. Return its length without the zero.', hint: 'Count the characters, or remember where the string started and subtract at the end.', call: 'length', doc: 'r0 = length of the string at r0', sample: 'ldr r0, =text', body: 'mov r1, r0\n1:\nldrb r2, [r1], #1\ncmp r2, #0\nbne 1b\nsubs r0, r1, r0\nsubs r0, r0, #1         @ do not count the zero\nbx lr', extra: '.data\ntext: .asciz "assembly"', cases: [{ args: ['assembly'], result: 8 }, { args: [''], result: 0 }, { args: ['a'], result: 1 }, { args: ['two words'], result: 9 }] }),
      task({ id: 'upper', title: 'Capital letters', task: 'Change all small letters in the string at `r0` to capitals, in place. Leave other characters alone.', hint: 'A small letter is at least `#\'a\'` and at most `#\'z\'`. Subtract `0x20` and store the byte back.', call: 'upper', doc: 'change the string at r0 to capitals', sample: 'ldr r0, =text', then: 'ldr r0, =text\nsvc #3                  @ print a string', body: "1:\nldrb r1, [r0]\ncbz r1, 3f\ncmp r1, #'a'\nblo 2f\ncmp r1, #'z'\nbhi 2f\nsubs r1, r1, #0x20\n2:\nstrb r1, [r0], #1\nb 1b\n3:\nbx lr", extra: '.data\ntext: .asciz "Route 66, west"', cases: [{ args: ['Route 66, west'], after: { 0: 'ROUTE 66, WEST' } }, { args: ['`az{'], after: { 0: '`AZ{' } }, { args: [''], after: { 0: '' } }] }),
    ]),
    lesson('structures', 'Structures and linked lists', 'Give fields names, and follow pointers.', [
      'A **structure** groups values that belong together, each at a fixed offset from the start. Give the offsets names with `.equ`, and the code explains itself:',
      demo('.equ POINT_X, 0\n.equ POINT_Y, 4\nldr r1, =corner\nldr r0, [r1, #POINT_X]\nldr r2, [r1, #POINT_Y]\nadds r0, r0, r2\nsvc #2                  @ print 37\nsvc #0\n\n.data\ncorner: .word 25, 12'),
      'This is all that `corner.x` means in a language like C: an address plus a constant.',
      '[[ldrd]] loads two neighbouring words at once, and [[ldm]] loads several: `ldm r1, {r2, r3}` puts the first word in `r2` and the second in `r3`.',
      '**Linked lists.** A field can hold the address of another structure. In a linked list, each node has a value and the address of the next node, or 0 at the end. To go to the next node, load the pointer over itself:',
      { code: layout('.equ NODE_VALUE, 0\n.equ NODE_NEXT, 4\nldr r0, [r0, #NODE_NEXT]') },
      'The address 0 is never a valid node, so 0 can mark the end.',
    ], [
      ['A structure has a word, then a byte, then another word. At which offset is the last one?', '8. It could be at 5, but words are kept at multiples of 4, so three bytes stay unused.'],
      ['What happens in the simulator if you load from address 0?', 'The program stops with a bus fault, because there is no memory there.'],
    ], [
      task({ id: 'area', title: 'Area of a rectangle', task: '`r0` points to a rectangle of four words: x, y, width, height. Return width × height.', hint: 'The offsets of the last two are 8 and 12.', call: 'area', doc: 'r0 = area of the rectangle at r0', sample: 'ldr r0, =window', body: 'ldr r1, [r0, #8]\nldr r2, [r0, #12]\nmul r0, r1, r2\nbx lr', extra: '.data\nwindow: .word 5, 6, 30, 20      @ x, y, width, height', cases: [{ args: [[5, 6, 30, 20]], result: 600 }, { args: [[1, 2, 3, 4]], result: 12 }] }),
      task({ id: 'list-sum', title: 'Sum of a linked list', task: '`r0` is the address of the first node of a list, or 0 for an empty one. Each node is a value followed by the address of the next node. Return the sum of the values.', hint: 'Loop: if the pointer is 0, finish. Otherwise load the value, add it, and load the next pointer.', call: 'list_sum', doc: 'r0 = sum of the list that starts at r0', sample: 'ldr r0, =node1', body: 'movs r1, #0\n1:\ncbz r0, 2f\nldr r2, [r0]\nadds r1, r1, r2\nldr r0, [r0, #4]\nb 1b\n2:\nmov r0, r1\nbx lr', extra: '.data\nnode1: .word 10, node2\nnode3: .word 30, 0\nnode2: .word 20, node3', cases: [{ args: [[10, { to: 4 }, 30, 0, 20, { to: 2 }]], result: 60 }, { args: [[7, 0]], result: 7 }, { args: [0], result: 0 }] }),
    ]),
  ] },
  { title: 'Functions', lessons: [
    lesson('functions', 'Calling functions', 'Split a program into functions that follow the common rules.', [
      'You have been writing functions since the second lesson. Now to what makes them work. [[bl]] jumps to a label, but first it puts the address of the next instruction in `lr`, the **link register**. `bx lr` jumps to that address, back to the caller.',
      demo("movs r0, #7\nbl double\nsvc #2                  @ print 14\nmovs r0, #' '\nsvc #1\nmovs r0, #50\nbl double\nsvc #2                  @ print 100\nsvc #0\n\ndouble:\nadds r0, r0, r0\nbx lr"),
      'Step through it and watch `lr` and `pc`. The register `pc`, the program counter, holds the address of the current instruction. A branch is nothing but a change of `pc`.',
      'For functions by different people to work together, everyone follows [[calls|the same rules]]:',
      { table: [['Registers', 'In a call'], ['`r0`-`r3`', 'the first four arguments; the result comes back in `r0`'], ['`r0`-`r3`, `r12`', 'a function may change them freely'], ['`r4`-`r11`, `sp`', 'a function must leave them as they were']] },
      'So after a `bl`, assume that `r0` to `r3` and `r12` hold junk, even if you can see that the function does not touch them today.',
      'A good comment above a function says what goes in, in which registers, and what comes out.',
    ], [
      ['Where does execution continue after `bx lr`?', 'At the instruction after the `bl` that called the function.'],
      ['You need a value again after a call. Is `r2` a good place for it?', 'No, the function may change it. Use one of `r4` to `r11`, or the stack, which is next.'],
    ], [
      task({ id: 'between', title: 'Is it between?', task: 'Return 1 if `r0` is at least `r1` and at most `r2` (signed), otherwise 0.', hint: 'Compare twice, and jump to a common "no" ending if either fails.', call: 'between', doc: 'r0 = 1 if r1 <= r0 <= r2, else 0', sample: 'movs r0, #5\nmovs r1, #1\nmovs r2, #10', body: 'cmp r0, r1\nblt 1f\ncmp r0, r2\nbgt 1f\nmovs r0, #1\nbx lr\n1:\nmovs r0, #0\nbx lr', cases: [{ args: [5, 1, 10], result: 1 }, { args: [1, 1, 10], result: 1 }, { args: [10, 1, 10], result: 1 }, { args: [11, 1, 10], result: 0 }, { args: [-3, -5, -1], result: 1 }, { args: [-6, -5, 5], result: 0 }] }),
      task({ id: 'middle', title: 'The middle one', task: 'Return the middle value of the three signed numbers in `r0`, `r1` and `r2`.', hint: 'Sort as far as needed: make r0 ≤ r1 by swapping if necessary. The answer is then r1, unless r2 is smaller than it: then it is the larger of r0 and r2.', call: 'middle', doc: 'r0 = middle value of r0, r1 and r2', sample: 'movs r0, #9\nmovs r1, #2\nmovs r2, #5', body: 'cmp r0, r1\nble 1f\nmov r3, r0              @ swap r0 and r1\nmov r0, r1\nmov r1, r3\n1:\ncmp r2, r1\nit lt\nmovlt r1, r2            @ smaller of r1 and r2\ncmp r0, r1\nit lt\nmovlt r0, r1            @ larger of r0 and that\nbx lr', cases: [{ args: [9, 2, 5], result: 5 }, { args: [1, 2, 3], result: 2 }, { args: [3, 2, 1], result: 2 }, { args: [2, 3, 1], result: 2 }, { args: [1, 3, 2], result: 2 }, { args: [-1, -1, 4], result: -1 }] }),
    ]),
    lesson('stack', 'The stack', 'Save registers, and call functions from functions.', [
      'There is only one `lr`. If a function calls another, `bl` overwrites it, and the first function can no longer return. It must save `lr` first.',
      'The place for this is the **stack**, a part of memory for short-term storage. The register `sp` points to its top. [[push]] stores registers there and moves `sp` down. [[pop]] loads them and moves it back up. The last thing pushed is the first popped.',
      demo('movs r0, #3\nbl plus_one_doubled\nsvc #2                  @ print 8\nsvc #0\n\nplus_one_doubled:\npush {r4, lr}           @ save what we will change\nadds r0, r0, #1\nbl double\npop {r4, pc}            @ restore, and return\n\ndouble:\nadds r0, r0, r0\nbx lr'),
      'The last line is a neat trick: the saved `lr` is popped straight into `pc`, which is a return. This is how most functions begin and end.',
      '**Keeping values across a call.** Once you have saved `r4`, you may use it. The functions you call must preserve it too, so it is a safe place for a value you need later.',
      'Why push `r4` here, although it is not used? Because `sp` should be a multiple of 8 at every call, so an even number of registers is pushed.',
      'In the simulator, the Stack tab shows all this as it happens.',
    ], [
      ['What goes wrong if a function pushes `{r4, lr}` and ends with `bx lr` after a call?', 'Two things. `lr` now points into the function itself, so it does not return to the caller. And `sp` is 8 bytes too low.'],
      ['Does a function that calls nothing need to push `lr`?', 'No. As long as nothing changes `lr`, `bx lr` works.'],
    ], [
      task({ id: 'sum-of-squares', title: 'Sum of two squares', task: 'Return `r0`² + `r1`² by calling the function `square` twice. Do not change `square`. It destroys `r1`, `r2`, `r3` and `r12`, as functions may.', hint: 'Push `{r4, lr}`. Keep `r1` in `r4` during the first call. For the second call, `r4` is free to hold the first result.', call: 'sum_of_squares', doc: 'r0 = r0 * r0 + r1 * r1', sample: 'movs r0, #3\nmovs r1, #4', body: 'push {r4, lr}\nmov r4, r1\nbl square\nmov r1, r0\nmov r0, r4\nmov r4, r1              @ first square\nbl square\nadds r0, r0, r4\npop {r4, pc}', extra: '@ r0 = r0 * r0\nsquare:\nmul r0, r0, r0\nmovs r1, #0\nmovs r2, #0\nmovs r3, #0\nmov r12, r3\nbx lr', cases: [{ args: [3, 4], result: 25 }, { args: [-2, 10], result: 104 }, { args: [0, 0], result: 0 }] }),
      task({ id: 'total-of', title: 'A call in a loop', task: '`r0` points to an array of `r1` words, at least one. Call `score` for each word and return the sum of the results.', hint: 'You need three values that survive the calls: the pointer, the count and the sum. Push `{r4, r5, r6, lr}`.', call: 'total_score', doc: 'r0 = sum of score(x) for the r1 words x at r0', sample: 'ldr r0, =values\nmovs r1, #3', body: 'push {r4, r5, r6, lr}\nmov r4, r0              @ pointer\nmov r5, r1              @ count\nmovs r6, #0             @ sum\n1:\nldr r0, [r4], #4\nbl score\nadds r6, r6, r0\nsubs r5, r5, #1\nbne 1b\nmov r0, r6\npop {r4, r5, r6, pc}', extra: '@ r0 = 3 * r0 + 1\nscore:\nmovs r1, #3\nmul r0, r0, r1\nadds r0, r0, #1\nmovs r2, #0\nmovs r3, #0\nmov r12, r3\nbx lr\n\n.data\nvalues: .word 1, 2, 3', cases: [{ args: [[1, 2, 3], 3], result: 21 }, { args: [[10], 1], result: 31 }, { args: [[-1, 0, 5, 7], 4], result: 37 }] }),
    ]),
    lesson('recursion', 'Recursion', 'Write a function that calls itself.', [
      'A function may call itself. Each call pushes its own copy of the registers, so the calls do not disturb each other. The factorial of n is n times the factorial of n - 1, and the factorial of 1 is 1:',
      demo('movs r0, #5\nbl factorial\nsvc #2                  @ print 120\nsvc #0\n\nfactorial:\ncmp r0, #1\nbls 1f                  @ small enough: no more calls\npush {r4, lr}\nmov r4, r0              @ keep n\nsubs r0, r0, #1\nbl factorial\nmul r0, r0, r4\npop {r4, pc}\n1:\nmovs r0, #1\nbx lr'),
      'Every recursive function needs a case that ends without another call. If it is missing, the stack grows until it runs out of memory.',
      'Step through this with the Stack tab open. The saved values of `r4` and `lr` pile up on the way in and disappear on the way out.',
      'Recursion is elegant for trees and nested things. For simple repetition, a loop is faster and needs no stack.',
    ], [
      ['How much stack does `factorial` use for n = 5?', '32 bytes: four calls push two registers each. The call with n = 1 pushes nothing.'],
      ['Why is n kept in `r4` rather than `r1`?', 'The inner call may change `r1`. It must preserve `r4`.'],
    ], [
      task({ id: 'fibonacci', title: 'Fibonacci numbers', task: 'Return the Fibonacci number `r0`, by recursion: fib(0) = 0, fib(1) = 1, and otherwise fib(n) = fib(n - 1) + fib(n - 2).', hint: 'Two values must survive: n during the first call, and the first result during the second call. Push `{r4, r5, r6, lr}` or reuse `r4` for both.', call: 'fib', doc: 'r0 = Fibonacci number r0', sample: 'movs r0, #10', body: 'cmp r0, #2\nblo 1f                  @ 0 and 1 are their own results\npush {r4, lr}\nmov r4, r0\nsubs r0, r0, #1\nbl fib\nmov r1, r4\nmov r4, r0              @ fib(n - 1)\nsubs r0, r1, #2\nbl fib\nadds r0, r0, r4\npop {r4, pc}\n1:\nbx lr', cases: [{ args: [10], result: 55 }, { args: [0], result: 0 }, { args: [1], result: 1 }, { args: [2], result: 1 }, { args: [15], result: 610 }] }),
    ]),
    lesson('function-pointers', 'Function pointers and jump tables', 'Decide at run time which code to call.', [
      'Code has addresses too, so a register can point to a function. [[blx]] calls it: `blx r3`.',
      'There is one catch. Bit 0 of a code address must be 1, which tells the CPU to run Thumb code. Mark the function with `.thumb_func`, and the assembler sets the bit whenever you take the address. Without it, the call faults on a Cortex-M.',
      'With several addresses in a table, a number selects the function:',
      demo('movs r2, #1             @ which one\nldr r1, =actions\nldr r3, [r1, r2, lsl #2]\nmovs r0, #20\nblx r3\nsvc #2                  @ print 40\nsvc #0\n\n.thumb_func\nadd_one:\nadds r0, r0, #1\nbx lr\n.thumb_func\ntwice:\nadds r0, r0, r0\nbx lr\n\n.data\nactions: .word add_one, twice'),
      'Always check first that the number is in range. Otherwise the CPU jumps to whatever follows the table.',
      'For a `switch` inside one function, there is a compact form: [[tbb]] takes a table of byte offsets and jumps forward. The simulator\'s example "Jump table with TBB" shows it.',
      'Function pointers are how a sort routine can take any comparison, and how the CPU itself finds interrupt handlers.',
    ], [
      ['What is the difference between `bl twice` and `blx r3`?', '`bl` has the target built into the instruction. `blx` takes it from a register, so it can differ each time.'],
      ['What does `lsl #2` do in the table lookup?', 'It multiplies the index by 4, the size of an address.'],
    ], [
      task({ id: 'apply-all', title: 'Do it to all', task: '`r0` points to an array of `r1` words, at least one, and `r2` is the address of a function. Replace each word by the result of calling the function on it.', hint: 'Keep pointer, count and function address in `r4`, `r5` and `r6`. After the call, `str r0, [r4], #4` stores and moves on.', call: 'apply_all', doc: 'x = function(x) for the r1 words at r0; r2 = function', sample: 'ldr r0, =values\nmovs r1, #3\nldr r2, =negate', then: 'ldr r1, =values\nldr r0, [r1]\nsvc #2                  @ should print -1', body: 'push {r4, r5, r6, lr}\nmov r4, r0\nmov r5, r1\nmov r6, r2\n1:\nldr r0, [r4]\nblx r6\nstr r0, [r4], #4\nsubs r5, r5, #1\nbne 1b\npop {r4, r5, r6, pc}', extra: '.thumb_func\nnegate:\nrsbs r0, r0, #0\nmovs r1, #0\nmovs r2, #0\nmovs r3, #0\nbx lr\n.thumb_func\nadd_ten:\nadds r0, r0, #10\nmovs r1, #0\nmovs r2, #0\nmovs r3, #0\nbx lr\n\n.data\nvalues: .word 1, 2, 3', cases: [{ args: [[1, 2, 3], 3, { label: 'negate' }], after: { 0: [-1, -2, -3] } }, { args: [[5], 1, { label: 'add_ten' }], after: { 0: [15] } }] }),
      task({ id: 'calculator', title: 'A small calculator', task: '`r2` selects the operation: 0 returns `r0` + `r1`, 1 returns `r0` - `r1`, 2 returns `r0` × `r1`. For any other `r2`, return 0. Use comparisons or a table, as you like.', hint: 'With comparisons: `cmp r2, #1`, then `blo` is the case 0, `beq` the case 1. With `tbb`, check for `r2` above 2 first.', call: 'calculate', doc: 'r0 = r0 op r1, where r2 selects + (0), - (1) or * (2)', sample: 'movs r0, #6\nmovs r1, #7\nmovs r2, #2', body: 'cmp r2, #2\nbhi other\ntbb [pc, r2]\ntable:\n.byte (plus - table) / 2, (minus - table) / 2, (times - table) / 2, 0\nplus:\nadds r0, r0, r1\nbx lr\nminus:\nsubs r0, r0, r1\nbx lr\ntimes:\nmul r0, r0, r1\nbx lr\nother:\nmovs r0, #0\nbx lr', cases: [{ args: [6, 7, 2], result: 42 }, { args: [6, 7, 0], result: 13 }, { args: [6, 7, 1], result: -1 }, { args: [6, 7, 3], result: 0 }, { args: [6, 7, -1], result: 0 }] }),
    ]),
    lesson('find-more-bugs', 'Bugs with memory and calls', 'Recognise common bugs by their symptoms.', [
      'Bugs with memory and calls often show up far from their cause. But they have typical symptoms, and knowing them saves a lot of time:',
      { table: [['Symptom', 'Likely cause'],
        ['A huge number instead of a small one', 'An address was used as a value, or a word was loaded where a byte or another word was meant'],
        ['A register that starts with `bad0`', 'It was never set. The checks fill registers with such values on purpose'],
        ['A value is gone after a `bl`', 'It was in `r0` to `r3` or `r12`, which a function may change'],
        ['The function never returns', '`lr` was overwritten by a `bl` and not saved'],
        ['A fault at a load or store', 'The register in the brackets does not hold a valid address']] },
      'This one shows the first symptom:',
      demo('ldr r0, =counter\nsvc #2                  @ print 536870912 but should be 41\nsvc #0\n\n.data\ncounter: .word 41'),
      'In hexadecimal, 536870912 is `0x20000000`, the start of `.data`. That gives it away: `r0` holds the address of `counter`, and the `ldr r0, [r0]` that loads the value is missing.',
      'To find out where a value is lost, look at the register before and after each `bl`. Step over runs a whole call at once, so you see only what changed. For memory, compare the address in the register with the Memory tab: does it point to the start of an element?',
      'As before, each function has one bug. This time the repair may take more than one line.',
    ], [
      ['A result is `0x20000010`. What do you suspect?', 'That it is an address in `.data` and not a value. A load is probably missing.'],
      ['A value in `r2` was right before a `bl` and is wrong after it. Which function has the bug?', 'The caller. The called function may change `r2`, so the caller must keep the value in `r4` to `r11` or on the stack.'],
    ], [
      task({ id: 'hunt-letters', title: 'Bug hunt: count a letter', task: 'This function should return how often the character in `r1` occurs in the string at `r0`. Find the bug and fix it.', hint: 'Step over the first load and look at `r3`. How many characters did it load?', call: 'count_char', doc: 'r0 = how often the character r1 is in the string at r0', sample: "ldr r0, =text\nmovs r1, #'a'", begin: 'movs r2, #0             @ count\n1:\nldr r3, [r0], #1\ncbz r3, 2f\ncmp r3, r1\nit eq\naddeq r2, r2, #1\nb 1b\n2:\nmov r0, r2\nbx lr', body: 'movs r2, #0             @ count\n1:\nldrb r3, [r0], #1       @ one byte, not a word\ncbz r3, 2f\ncmp r3, r1\nit eq\naddeq r2, r2, #1\nb 1b\n2:\nmov r0, r2\nbx lr', extra: '.data\ntext: .asciz "banana"', cases: [{ args: ['banana', 97], result: 3 }, { args: ['', 97], result: 0 }, { args: ['xyz', 97], result: 0 }, { args: ['a', 97], result: 1 }] }),
      task({ id: 'hunt-index', title: 'Bug hunt: sum by index', task: 'This function should return the sum of the `r1` words at `r0`, at least one. It uses an index that counts 0, 1, 2 and so on. Find the bug and fix it.', hint: 'At which address is the word with index 1? Which address does the second round load from?', call: 'sum_words', doc: 'r0 = sum of the r1 words at r0', sample: 'ldr r0, =values\nmovs r1, #3', begin: 'movs r2, #0             @ index\nmovs r3, #0             @ sum\n1:\nldr r12, [r0, r2]\nadds r3, r3, r12\nadds r2, r2, #1\ncmp r2, r1\nblo 1b\nmov r0, r3\nbx lr', body: 'movs r2, #0             @ index\nmovs r3, #0             @ sum\n1:\nldr r12, [r0, r2, lsl #2]       @ a word has 4 bytes\nadds r3, r3, r12\nadds r2, r2, #1\ncmp r2, r1\nblo 1b\nmov r0, r3\nbx lr', extra: '.data\nvalues: .word 10, 20, 30', cases: [{ args: [[10, 20, 30], 3], result: 60 }, { args: [[7], 1], result: 7 }, { args: [[1, -1, 5, 5], 4], result: 10 }] }),
      task({ id: 'hunt-lost', title: 'Bug hunt: the lost sum', task: 'This function should call `absolute` for each of the `r1` words at `r0`, at least one, and return the sum of the results. It works for a single word. Find the bug and fix it, without changing `absolute`.', hint: 'Look at `r3` before and after the `bl` in the second round. Which register is saved at the start, but never used?', call: 'sum_absolute', doc: 'r0 = sum of the absolute values of the r1 words at r0', sample: 'ldr r0, =values\nmovs r1, #3', begin: 'push {r4, r5, r6, lr}\nmov r4, r0              @ pointer\nmov r5, r1              @ count\nmovs r3, #0             @ sum\n1:\nldr r0, [r4], #4\nbl absolute\nadds r3, r3, r0\nsubs r5, r5, #1\nbne 1b\nmov r0, r3\npop {r4, r5, r6, pc}', body: 'push {r4, r5, r6, lr}\nmov r4, r0              @ pointer\nmov r5, r1              @ count\nmovs r6, #0             @ sum, safe during the call\n1:\nldr r0, [r4], #4\nbl absolute\nadds r6, r6, r0\nsubs r5, r5, #1\nbne 1b\nmov r0, r6\npop {r4, r5, r6, pc}', extra: '@ r0 = absolute value of r0\nabsolute:\ncmp r0, #0\nit lt\nrsblt r0, r0, #0\nmovs r1, #0\nmovs r2, #0\nmovs r3, #0\nmov r12, r3\nbx lr\n\n.data\nvalues: .word 3, -4, 5', cases: [{ args: [[3, -4, 5], 3], result: 12 }, { args: [[-1], 1], result: 1 }, { args: [[-10, -20], 2], result: 30 }] }),
      task({ id: 'hunt-return', title: 'Bug hunt: no way back', task: 'This function should return 4 × `r0` by calling `double` twice. It never returns. Find the bug and fix it, without changing `double`.', hint: 'Write down `lr` when the function starts, and look at it again at the `bx lr`. The lesson on the stack shows the repair.', call: 'quadruple', doc: 'r0 = 4 * r0', sample: 'movs r0, #5', begin: 'bl double\nbl double\nbx lr', body: 'push {r4, lr}           @ bl overwrites lr\nbl double\nbl double\npop {r4, pc}', extra: '@ r0 = 2 * r0\ndouble:\nadds r0, r0, r0\nbx lr', cases: [{ args: [5], result: 20 }, { args: [0], result: 0 }, { args: [-3], result: -12 }] }),
    ]),
  ] },
  { title: 'Technique', lessons: [
    lesson('wide-numbers', '64-bit numbers', 'Calculate with numbers that need two registers.', [
      'A 64-bit number takes two registers, one for each half. To add two of them, add the low halves first. If that carries out, the high halves need one more. The C flag remembers the carry, and [[adc]] adds it in:',
      demo('mvn r0, #0              @ low half: 0xffffffff\nmovs r1, #2             @ high half\nadds r0, r0, #1         @ low: wraps to 0, carry set\nadc r1, r1, #0          @ high: 2 + 0 + carry\nmov r0, r1\nsvc #2                  @ print 3\nsvc #0'),
      'The `s` on the first addition matters: without it there is no carry to add. Nothing between the two may change the flags. Subtraction works the same way with `subs` and [[sbc]].',
      'Multiplying two words gives up to 64 bits. [[umull]] returns both halves: `umull r0, r1, r2, r3` puts the low half in `r0` and the high half in `r1`. [[smull]] is the signed version, and [[umlal]] adds the product to a 64-bit sum.',
      'By convention, a 64-bit argument or result has its low half in the lower register, such as `r0` with the high half in `r1`.',
    ], [
      ['How would you add 96-bit numbers?', '`adds` for the lowest words, `adcs` for the middle ones and `adc` for the highest. The middle one needs its `s` to pass on the carry.'],
      ['Is there a signed and an unsigned `adc`?', 'No. As with `add`, the bits are the same either way.'],
    ], [
      task({ id: 'add64', title: 'Add two 64-bit numbers', task: 'Add the number in `r0` (low) and `r1` (high) to the one in `r2` (low) and `r3` (high). Return the sum in `r0` and `r1`.', hint: 'Two instructions are enough.', call: 'add64', doc: 'r1:r0 = r1:r0 + r3:r2', sample: 'mvn r0, #0\nmovs r1, #0\nmovs r2, #1\nmovs r3, #0', then: 'mov r0, r1\nsvc #2                  @ should print 1', body: 'adds r0, r0, r2\nadc r1, r1, r3\nbx lr', hex: true, cases: [{ args: [0xffffffff, 0, 1, 0], result: 0, high: 1 }, { args: [1, 2, 3, 4], result: 4, high: 6 }, { args: [0x80000000, 1, 0x80000000, 1], result: 0, high: 3 }] }),
      task({ id: 'sum64', title: 'A long total', task: '`r0` points to `r1` unsigned words, at least one. Return their sum as a 64-bit number: low half in `r0`, high half in `r1`.', hint: 'Keep the sum in `r2` and `r3`. After `adds` to the low half, `adc r3, r3, #0` collects the carry.', call: 'sum64', doc: 'r1:r0 = sum of the r1 unsigned words at r0', sample: 'ldr r0, =values\nmovs r1, #3', then: 'mov r0, r1\nsvc #2                  @ should print 1', body: 'movs r2, #0\nmovs r3, #0\n1:\nldr r12, [r0], #4\nadds r2, r2, r12\nadc r3, r3, #0\nsubs r1, r1, #1\nbne 1b\nmov r0, r2\nmov r1, r3\nbx lr', extra: '.data\nvalues: .word 0x80000000, 0x80000000, 5', hex: true, cases: [{ args: [[0x80000000, 0x80000000, 5], 3], result: 5, high: 1 }, { args: [[7], 1], result: 7, high: 0 }, { args: [[0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff], 4], result: 0xfffffffc, high: 3 }] }),
    ]),
    lesson('bit-tricks', 'Bit tricks', 'Replace loops with a few clever instructions.', [
      'Some questions about bits have surprisingly short answers. They are worth knowing, because you will meet them in real code.',
      '**The lowest set bit.** Subtracting 1 clears the lowest 1 bit and sets all the zeros below it. So `x AND (x - 1)` is x without its lowest 1 bit.',
      '**The highest set bit.** [[clz]] counts the zeros at the top. `31 - clz(x)` is the number of the highest 1 bit, which is also the logarithm to base 2, rounded down:',
      demo('mov r1, #1000\nclz r0, r1              @ 22 zeros\nrsb r0, r0, #31\nsvc #2                  @ print 9\nsvc #0'),
      '**The lowest bit\'s number.** [[rbit]] reverses all 32 bits, so `rbit` followed by `clz` counts the zeros at the bottom.',
      '**A mask from the sign.** `asrs r1, r0, #31` gives 0 for positive numbers and -1, all ones, for negative ones. With it, the absolute value is `(x EOR mask) - mask`, with no comparison at all.',
      'Use such tricks where they matter, and leave a comment. The next reader may be you.',
    ], [
      ['What does `x AND (x - 1)` give if x is a power of two?', '0, because a power of two has only one 1 bit.'],
      ['What is `clz` of 0?', '32: all bits are zeros.'],
    ], [
      task({ id: 'power-of-two', title: 'Power of two?', task: 'Return 1 if the unsigned number `r0` is a power of two (1, 2, 4, 8, …), otherwise 0. Beware of 0, which is not one.', hint: 'Handle 0 first. Then `subs r1, r0, #1` and `tst r0, r1`.', call: 'is_power', doc: 'r0 = 1 if r0 is a power of two, else 0', sample: 'movs r0, #64', body: 'cbz r0, 1f\nsubs r1, r0, #1\ntst r0, r1\nite eq\nmoveq r0, #1\nmovne r0, #0\n1:\nbx lr', cases: [{ args: [64], result: 1 }, { args: [1], result: 1 }, { args: [0], result: 0 }, { args: [96], result: 0 }, { args: [0x80000000], result: 1 }, { args: [0xffffffff], result: 0 }] }),
      task({ id: 'count-bits', title: 'Count the ones', task: 'Return how many bits of `r0` are 1.', hint: 'Clear the lowest 1 bit until nothing is left, and count the rounds.', call: 'count_bits', doc: 'r0 = number of 1 bits in r0', sample: 'movs r0, #0xb7', body: 'movs r1, #0\n1:\ncbz r0, 2f\nsubs r2, r0, #1\nands r0, r0, r2         @ clear the lowest 1\nadds r1, r1, #1\nb 1b\n2:\nmov r0, r1\nbx lr', cases: [{ args: [0xb7], result: 6 }, { args: [0], result: 0 }, { args: [0xffffffff], result: 32 }, { args: [0x80000001], result: 2 }] }),
    ]),
    lesson('code-size', 'Machine code and size', 'See what the assembler produces, and make it smaller.', [
      'The assembler turns each line into a number, the **machine code**. That is what the CPU reads. The Machine code tab of the simulator shows it next to your source.',
      'Thumb-2 instructions are 16 or 32 bits long. Small microcontrollers have little memory, and shorter code can also run faster, so 16 bits are better where possible. The assembler picks the short form if your instruction has one. [[width|The short forms]] have limits:',
      { list: ['Most reach only `r0` to `r7`.', 'Constants are small: up to 255 for `movs` and `adds` to the same register.', 'Outside an `it` block, arithmetic must set the flags. This is why you have been writing `adds` and not `add`.'] },
      demo('movs r0, #1             @ 16 bits\nmov r1, #1              @ 32 bits: does not set flags\nadds r0, r0, r1         @ 16 bits\nadd r0, r0, r1          @ 16 bits: this form is an exception\nadd r0, r0, #300        @ 32 bits: large constant\nsvc #2                  @ print 303\nsvc #0'),
      'Every article in the reference shows which encodings an instruction has. Try [[add]], which has nine. The bit diagrams there also explain where the limits come from: a register number from 0 to 7 needs three bits, while one from 0 to 15 needs four.',
    ], [
      ['Why does the 16-bit `movs` stop at 255?', 'It has 8 bits for the constant. 5 bits are the operation and 3 the register.'],
      ['Is `subs r1, r1, #1` followed by `cmp r1, #0` useful?', 'Not if you test for zero: `subs` has already set the Z flag. Leave out the `cmp`.'],
    ], [
      task({ id: 'shrink', title: 'Make it smaller', task: 'This function adds up `r1` words, at least one, from the address in `r0`. It works, but takes 22 bytes. Get it down to 16 or fewer. Can you reach 14?', hint: 'Use the forms with `s`, and drop the comparison that is not needed. For 14 bytes, `ldm r0!, {r3}` loads a word and moves the pointer in 16 bits.', call: 'sum', doc: 'r0 = sum of the r1 words at r0', sample: 'ldr r0, =values\nmovs r1, #4', begin: 'mov r2, #0\n1:\nldr r3, [r0], #4\nadd r2, r2, r3\nsub r1, r1, #1\ncmp r1, #0\nbne 1b\nmov r0, r2\nbx lr', body: 'movs r2, #0\n1:\nldm r0!, {r3}\nadds r2, r2, r3\nsubs r1, r1, #1\nbne 1b\nmov r0, r2\nbx lr', extra: '.data\nvalues: .word 10, 20, 30, 40', bytes: 16, cases: [{ args: [[10, 20, 30, 40], 4], result: 100 }, { args: [[-5], 1], result: -5 }] }),
    ]),
    lesson('projects', 'Three projects', 'Combine everything in functions that real programs need.', [
      'You now have all the tools. Every standard library has code for these three jobs. They are longer than the exercises so far, so work in steps:',
      { list: ['Write down in words, or in a language you know, what the function does.', 'Decide which register holds what, and note it in comments.', 'Write a small part, and step through it in the simulator before going on.', 'Try the edge cases: zero, one, empty, negative.'] },
      '**Printing a number** means splitting off digits with division. They come out last digit first, so store them somewhere and print them in reverse. The stack is made for reversing. To get space for a few bytes there, subtract from `sp`, and add it back at the end.',
      '**Reading a number** goes the other way: for each digit, multiply the result so far by 10 and add the digit.',
      demo("ldr r1, =text\nmovs r0, #0             @ result so far\nmovs r3, #10\n1:\nldrb r2, [r1], #1\ncbz r2, 2f\nsubs r2, r2, #'0'       @ value of the digit\nmla r0, r0, r3, r2      @ r0 * 10 + digit\nb 1b\n2:\nadds r0, r0, #1\nsvc #2                  @ print 1235\nsvc #0\n\n.data\ntext: .asciz \"1234\""),
      '**Sorting** has many methods. Insertion sort is short and good for small arrays: take each element in turn, and move the larger ones before it up by one place until it fits.',
      'If you get stuck, look at the hint, and then at the solution. Then close it and write the function again on your own.',
    ], [
      ['Why print the digits in reverse?', 'Dividing by 10 yields the last digit first, but people read the first digit first.'],
    ], [
      task({ id: 'parse-number', title: 'Read a number', task: 'The string at `r0` holds a decimal number, with a `-` in front if it is negative. Return its value.', hint: 'Check the first character for `-` and remember it. Then use the loop above, and negate at the end if needed.', call: 'parse', doc: 'r0 = value of the decimal number in the string at r0', sample: 'ldr r0, =text', body: "mov r1, r0              @ pointer\nmovs r0, #0             @ result\nmovs r3, #10\nldrb r12, [r1]          @ keeps the first character\ncmp r12, #'-'\nit eq\naddeq r1, r1, #1        @ skip the sign\n1:\nldrb r2, [r1], #1\ncbz r2, 2f\nsubs r2, r2, #'0'\nmla r0, r0, r3, r2\nb 1b\n2:\ncmp r12, #'-'\nit eq\nrsbeq r0, r0, #0\nbx lr", extra: '.data\ntext: .asciz "-273"', cases: [{ args: ['-273'], result: -273 }, { args: ['0'], result: 0 }, { args: ['12345678'], result: 12345678 }, { args: ['-1'], result: -1 }] }),
      task({ id: 'print-number', title: 'Print a number', task: 'Print the unsigned number `r0` in decimal, using only `svc #1`, which prints one character.', hint: 'Reserve 16 bytes with `sub sp, sp, #16`. Fill them from the end with digits plus `#\'0\'`. Then print from the last one stored up to the end. 0 must print one digit.', call: 'print_number', doc: 'print the unsigned number r0', sample: 'ldr r0, =40302', then: "movs r0, #'!'\nsvc #1", body: "push {r4, r5, r6, lr}\nsub sp, sp, #16\nadd r4, sp, #16         @ just past the space\nmov r5, r4\nmovs r1, #10\n1:\nudiv r2, r0, r1\nmls r3, r2, r1, r0      @ last digit\nadds r3, r3, #'0'\nstrb r3, [r4, #-1]!\nmovs r0, r2\nbne 1b\n2:\nldrb r0, [r4], #1\nsvc #1\ncmp r4, r5\nbne 2b\nadd sp, sp, #16\npop {r4, r5, r6, pc}", cases: [{ args: [40302], output: '40302' }, { args: [0], output: '0' }, { args: [7], output: '7' }, { args: [4294967295], output: '4294967295' }] }),
      task({ id: 'sort', title: 'Sort an array', task: 'Sort the `r1` signed words at `r0` in ascending order, in place. Use any method. The number of words may be 0.', hint: 'Insertion sort: for i from 1 to n - 1, load element i. While the element before the gap is larger, move it up. Then store the loaded one in the gap.', call: 'sort', doc: 'sort the r1 signed words at r0', sample: 'ldr r0, =values\nmovs r1, #5', then: 'ldr r1, =values\nldr r0, [r1]\nsvc #2                  @ should print -8', body: 'push {r4, r5, r6, lr}\nmovs r2, #1             @ i\n1:\ncmp r2, r1\nbge 4f\nldr r3, [r0, r2, lsl #2]        @ the one to insert\nmov r4, r2              @ the gap\n2:\ncbz r4, 3f\nsubs r5, r4, #1\nldr r6, [r0, r5, lsl #2]        @ the one before it\ncmp r6, r3\nble 3f\nstr r6, [r0, r4, lsl #2]        @ move it up\nmov r4, r5\nb 2b\n3:\nstr r3, [r0, r4, lsl #2]\nadds r2, r2, #1\nb 1b\n4:\npop {r4, r5, r6, pc}', extra: '.data\nvalues: .word 5, -8, 40, 0, 3', cases: [{ args: [[5, -8, 40, 0, 3], 5], after: { 0: [-8, 0, 3, 5, 40] } }, { args: [[2, 1], 2], after: { 0: [1, 2] } }, { args: [[1, 2, 3], 3], after: { 0: [1, 2, 3] } }, { args: [[7, 7, -7, 7], 4], after: { 0: [-7, 7, 7, 7] } }, { args: [[4], 0], after: { 0: [4] } }] }),
    ]),
  ] },
  { title: 'Closer to the hardware', lessons: [
    lesson('interrupts', 'Interrupts', 'Let the hardware call your code.', [
      'So far, your code ran only when something called it. On a microcontroller, events such as a timer, a button or arriving data can **interrupt** the program at any moment. The CPU saves some registers, runs a function called a **handler**, and continues as if nothing had happened.',
      'The CPU finds the handlers through a **vector table**, a list of function addresses with a fixed order. Entry 15 belongs to SysTick, a timer in every Cortex-M. [[exceptions|The reference]] has the full list.',
      'A handler is an ordinary function that ends with `bx lr`. The CPU has already saved `r0` to `r3`, `r12` and `lr`, which are just the registers a function may change. That is no coincidence.',
      { list: ['Handlers take no arguments and return nothing. They communicate through memory.', 'Keep them short, because the main program is waiting.', 'If the main program and a handler change the same variable, one can undo the work of the other. See [[interrupts|sharing data]].'] },
      'This program starts the timer, then sleeps with [[wfi]] until an interrupt arrives. The first lines tell the CPU where the table is and set up the timer.',
      demo('ldr r0, =0xe000ed08     @ VTOR: where the table is\nldr r1, =vectors\nstr r1, [r0]\nldr r0, =0xe000e010     @ SysTick\nmovs r1, #99\nstr r1, [r0, #4]        @ every 100 ticks\nmovs r1, #7\nstr r1, [r0]            @ start it\nwfi                     @ sleep until it fires\nsvc #0\n\n.thumb_func\non_tick:\nmovs r0, #42\nsvc #2                  @ print 42\nbx lr\n\n.align 8\nvectors:\n.word 0x20010000        @ 0: initial stack pointer\n.fill 14, 4, 0          @ 1 to 14: not used here\n.word on_tick           @ 15: SysTick'),
      'In the simulator the timer counts one per instruction, so every run is the same. Real hardware counts clock cycles.',
    ], [
      ['Why can a handler use `r0` without saving it?', 'The CPU saved it on entry and restores it on return.'],
      ['The main program keeps a value in `r4`. Can a handler use `r4`?', 'Only if it pushes and pops it, like any function.'],
    ], [
      { id: 'tick-count', title: 'Count the ticks', task: 'The main program sleeps until `ticks` reaches 5, then prints it. The handler does nothing yet, so the program never ends. Make the handler add 1 to `ticks`.', hint: 'Load the address, load the word, add 1 and store it, in `r0` to `r3`.', trials: [{ output: '5', words: { ticks: 5 } }],
        ...(() => { const program = (handler: string) => layout(`ldr r0, =0xe000ed08     @ VTOR\nldr r1, =vectors\nstr r1, [r0]\nldr r0, =0xe000e010     @ SysTick\nmovs r1, #99\nstr r1, [r0, #4]\nmovs r1, #7\nstr r1, [r0]\nldr r4, =ticks\nwait:\nwfi\nldr r0, [r4]\ncmp r0, #5\nblo wait\nsvc #2                  @ print r0\nsvc #0\n\n.thumb_func\non_tick:\n${handler}\nbx lr\n\n.align 8\nvectors:\n.word 0x20010000\n.fill 14, 4, 0\n.word on_tick\n\n.data\nticks: .word 0`) + '\n'; return { starter: program('@ your code here'), solution: program('ldr r1, =ticks\nldr r0, [r1]\nadds r0, r0, #1\nstr r0, [r1]') } })() },
    ]),
  ] },
  ARM_UNIT,
  { title: 'After the course', lessons: [
    lesson('qemu', 'On your own computer', 'Build a program with GNU tools, print with printf, run it in QEMU and debug it with GDB.', [
      'So far, everything ran in this page. Real projects use separate tools: an **assembler** makes object files, a **linker** joins them and places them in memory, and the result runs on a board or in an emulator. QEMU can emulate a whole Cortex-M3 board, so you need no hardware.',
      'On Debian or Ubuntu, this installs what you need. Other systems have the same tools, though GDB may be called `arm-none-eabi-gdb` there.',
      { plain: true, code: 'sudo apt install make gcc-arm-none-eabi libnewlib-arm-none-eabi \\\n                 qemu-system-arm gdb-multiarch' },
      'It includes **newlib**, a standard C library for small systems. Your assembly code can call its functions, such as `printf`, like any other function.',
      'Put these four files in an empty folder. `main.s` is your program. The others stay the same from one project to the next.',
      { file: 'main.s', code: MAIN },
      { file: 'startup.s', code: STARTUP },
      { file: 'link.ld', plain: true, code: LINK },
      { file: 'Makefile', plain: true, code: MAKEFILE },
      'The indented lines in the `Makefile` must start with a tab. The download keeps the tabs, but copying the text through some editors does not.',
      '**From reset to main.** After a reset, the CPU loads `sp` from address 0 and jumps to the address stored at 4. `startup.s` provides these words, and `link.ld` puts them first. The second one is `_start`, a part of newlib that prepares the library and then calls `main`. When `main` returns, the program ends, with `r0` as its exit code.',
      '**Calling printf.** It follows [[calls|the usual rules]]: the format goes in `r0`, and the values for each `%` in `r1`, `r2` and `r3`. Further values go on the stack. Remember that the call may change `r0` to `r3` and `r12`.',
      { table: [['Format', 'Prints'], ['`%d`, `%u`', 'a signed or unsigned number'], ['`%x`', 'hexadecimal; `%08x` always prints 8 digits'], ['`%c`, `%s`', 'a character; the string at an address'], ['`\\n`', 'a new line. End your text with it, or the output may appear only when the program ends']] },
      'To use another function, such as `malloc`, `strlen` or `memcpy`, just call it with `bl`. The linker finds it in newlib.',
      '**What is different from the simulator here**',
      { list: [
        'The services `svc #1` to `svc #4` belong to this site. In QEMU, newlib prints through **semihosting**: `bkpt 0xab` asks the emulator to do it. On a real board this works only with a debugger attached.',
        'QEMU loads `.data` straight into RAM. On a real chip, only flash memory keeps its content without power, so the start code must first copy `.data` from there.',
      ] },
      '**Run it.** This prints `The sum of 4 numbers is 100` and returns to the shell. If a program of yours never ends, press Ctrl-A and then X to leave QEMU.',
      { plain: true, code: 'make run' },
      '**When something goes wrong**, `fault` in `startup.s` tells you where. To see it, change the first `ldr` in `sum` to `ldr r3, [r2]` with `ldr r2, =0xf0000000` before it. The program then prints `Exception 3` and an address, and `make` reports exit code 1. This command turns the address into a line number; put yours in place of `0x1da`:',
      { plain: true, code: 'arm-none-eabi-addr2line -e main.elf 0x1da' },
      '**Debug it.** QEMU waits before the first instruction. GDB connects to it and runs on to `main`. Use two terminals:',
      { plain: true, code: 'make debug      # first terminal\nmake gdb        # second terminal' },
      'These commands are enough for most hunts. Try them in this order:',
      { table: [['GDB command', 'Does'],
        ['`layout regs`', 'shows the registers above the source; Ctrl-X and then A closes the view'],
        ['`break sum`', 'stops when the program gets to `sum`'],
        ['`continue`', 'runs on to the next stop'],
        ['`info registers r0 r1`', 'prints registers; without names, all of them'],
        ['`x/4dw $r0`', 'prints 4 words in decimal from the address in `r0`; `x` in place of `d` prints hexadecimal'],
        ['`stepi`', 'runs one instruction; Enter repeats it'],
        ['`nexti`', 'the same, but runs a whole function at a `bl`, which is what you want at `printf`'],
        ['`advance 13`', 'runs on to line 13 of the source, just after the call'],
        ['`watch *(int*)&result`', 'stops when the word at `result` changes'],
        ['`break fault`', 'stops at an exception, before the message'],
        ['`kill`', 'ends the program and QEMU; `quit` then leaves GDB']] },
      'To try your own functions from this course, put one in place of `sum`, keep `.thumb_func` before its label, and change the call.',
    ], [
      ['Why does the `Makefile` use the option `-g`?', 'It records which source line each instruction came from. Without it, GDB could show only addresses and machine code, not your lines and comments.'],
      ['Why does `main` push `r4` and `lr`?', '`bl` overwrites `lr`, which `main` needs to return, and `r4` belongs to the caller. Together they also keep `sp` a multiple of 8, as `printf` expects.'],
    ], []),
    lesson('next', 'Where to go next', 'Choose what to learn after this course.', [
      'You can now read and write Thumb-2 and ARM code, follow the calling rules and handle an interrupt. That is the core of assembly programming. What comes next depends on your interest.',
      '**Read compiler output.** This is the best practice there is. Compile a small C function with `arm-none-eabi-gcc -mcpu=cortex-m4 -O2 -S` and explain every line. Look up what you do not know in the reference.',
      '**Go deeper into Cortex-M.** Read [[exceptions|exceptions]] and [[interrupts|interrupts and faults]], then the simulator\'s example "Interrupts: two tasks with PendSV". It switches between two tasks, the heart of an operating system. Then get a cheap development board and blink an LED without a library.',
      '**Write programs for Linux.** On a Raspberry Pi with a 32-bit system, `as` and `ld` turn your code into a real program. The instructions are the same, but the services differ: the number of the service goes in `r7`, and `svc #0` calls it.',
      '**Calculate with fractions.** The [[fp-registers|floating-point registers]] and instructions such as [[vadd]] and [[vmul]] follow the patterns you know. The example "Floating point: quadratic roots" is a good start.',
      '**Process many values at once.** The DSP instructions, such as [[uadd8]], work on four bytes in one register. [[neon|NEON]] does the same on 16 bytes at a time, on larger CPUs. Take the array sum from this course and see how much faster you can make it.',
      '**Ideas for small projects**',
      { list: ['Copy a block of memory as fast as possible, using [[ldm]] and [[stm]].', 'Draw a triangle of stars, with the size as an argument.', 'Search a sorted array by halving it, and compare the number of steps with a plain search.', 'Encode a string so that each letter moves by 13 places. Applying it twice gives the original.', 'Compute the CRC-32 of a string, then compare with the simulator\'s example.'] },
      'The reference in this site covers every instruction the simulator knows. You do not need to memorise it. Knowing what exists, and where to look it up, is enough.',
    ], [], []),
  ] },
]

export const LESSONS = UNITS.flatMap((u) => u.lessons)
export const EXERCISES = LESSONS.flatMap((l) => l.exercises)
