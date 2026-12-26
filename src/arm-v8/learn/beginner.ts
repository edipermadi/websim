import type { Unit } from '../../learn/types'
import { demo, layout, lesson, task, whole } from './frame'

const SPACE = "mov x0, #' '\nsvc #1"
const LETTER = 'svc #1                  // print the character'

export const BEGINNER: Unit[] = [
  { title: 'First steps', level: 'Beginner', lessons: [
    lesson('first-program', 'Your first program', 'Write, run and step through a program of a few instructions.', [
      'A CPU does one small thing at a time: add two numbers, copy a value, jump to another place. Each of these steps is an **instruction**. Assembly language is a way to write them down, one per line.',
      'The CPU works on **registers**: places inside it that each hold one number of 64 bits. There are 31 of them for general use, called `x0` to `x30`.',
      demo('mov x0, #42             // put 42 in x0\nsvc #2                  // print 42'),
      'Every line has the same shape. First comes the **mnemonic**, the name of the instruction. Then come its **operands**, with the destination first: `mov x0, #42` puts 42 into `x0`. Constants may start with `#`. Everything after `//` is a comment.',
      '[[svc]] asks the system for a service. In this simulator, its number selects which one:',
      { table: [['Service', 'Does'], ['`svc #1`', 'prints the character whose code is in `x0`'], ['`svc #2`', 'prints the number in `x0`'], ['`svc #4`', 'prints `x0` in hexadecimal'], ['`svc #0`', 'calls the operating system; 93 in `x8` ends the program']] },
      '**Try it.** Open the program in the simulator and press Step instead of Run. After each step, look at the registers: the ones that changed are highlighted. Step back undoes a step. This is the best tool you have. Whenever a program surprises you, step through it.',
      'A character is also just a number. You can write `#\'A\'` instead of looking up that its code is 65.',
    ], [
      '**A sign of life.** A new circuit board often has no screen. The first thing its program does is send a character or two over a cable. If they arrive, the processor, its clock and the cable all work:',
      demo("mov x0, #'O'\nsvc #1                  // print O\nmov x0, #'K'\nsvc #1                  // print K"),
    ], [
      ['What does `mov x5, #7` do?', 'It puts the number 7 into register `x5`. Nothing else changes.'],
      ['Why does the program need the last two lines?', 'The CPU never stops by itself. Without them, it would go on to whatever comes next in memory.'],
    ], [
      whole({ id: 'print-100', title: 'Print a number', task: 'Write a program that prints 100.', hint: 'It is the program above with another number.', begin: '// your code here\n\nmov x8, #93\nsvc #0', body: 'mov x0, #100\nsvc #2\nmov x8, #93\nsvc #0', trials: [{ output: '100' }] }),
      whole({ id: 'print-hi', title: 'Say hi', task: 'Print the two letters `Hi`, using `svc #1` for each.', hint: "Put `#'H'` in `x0` and use `svc #1`. Then do the same with `#'i'`.", begin: '// your code here\n\nmov x8, #93\nsvc #0', body: "mov x0, #'H'\nsvc #1\nmov x0, #'i'\nsvc #1\nmov x8, #93\nsvc #0", trials: [{ output: 'Hi' }] }),
    ]),
    lesson('arithmetic', 'Registers and arithmetic', 'Compute a formula step by step.', [
      'Arithmetic instructions take two inputs and a destination: `add x0, x1, x2` means x0 = x1 + x2.',
      { table: [['Instruction', 'Result'], ['`add x0, x1, x2`', 'x0 = x1 + x2'], ['`add x0, x1, #5`', 'x0 = x1 + 5'], ['`sub x0, x1, x2`', 'x0 = x1 - x2'], ['`mul x0, x1, x2`', 'x0 = x1 × x2; both must be registers'], ['`madd x0, x1, x2, x3`', 'x0 = x1 × x2 + x3'], ['`neg x0, x1`', 'x0 = -x1'], ['`mov x0, x1`', 'x0 = x1']] },
      'A constant in [[add]] or [[sub]] goes from 0 to 4095. To add a negative number, subtract a positive one.',
      'One instruction does one operation, so you break a formula into steps. This computes 6 × 7 + 8:',
      demo('mov x1, #6\nmov x2, #7\nmul x0, x1, x2          // x0 = 42\nadd x0, x0, #8\nsvc #2                  // print 50'),
      'The destination may be one of the inputs, as in `add x0, x0, #8`. The old value is then gone. If you still need it, put the result in another register.',
      'Multiplying and adding is so common that [[madd]] does both at once. [[msub]] subtracts the product: `msub x0, x1, x2, x3` is x3 - x1 × x2.',
      demo('mov x1, #6\nmov x2, #7\nmov x3, #8\nmadd x0, x1, x2, x3     // x0 = 50\nmsub x4, x1, x2, x3     // x4 = -34'),
      '**About the exercises.** From here on they give you a frame. The first lines set up an example and run your code with [[bl]]. Your code starts at the label, a name with a colon, and [[ret]] goes back. The check runs it again with other numbers. Use only the registers `x0` to `x15`. How calls work is the subject of a later unit.',
    ], [
      '**Reading a thermometer chip.** Many sensors do not give degrees, but a raw number. The data sheet says how to convert it, for example: multiply by 5, then subtract 400 to get tenths of a degree.',
      demo('mov x0, #130            // the raw number\nmov x1, #5\nmul x0, x0, x1          // x0 = 650\nsub x0, x0, #400        // x0 = 250\nsvc #2                  // print 250'),
      '250 tenths are 25.0 degrees.',
    ], [
      ['`x1` is 10 and `x2` is 3. What is in `x2` after `sub x2, x1, x2`?', '7. Both inputs are read before the destination is written.'],
      ['How do you compute 5 - `x0`?', 'In two steps: put 5 in a register with `mov x1, #5`, then `sub x0, x1, x0`.'],
    ], [
      task({ id: 'perimeter', title: 'Around a rectangle', task: 'The width is in `x0` and the height in `x1`. Put the perimeter, 2 × (width + height), in `x0`.', hint: 'Add the two first. Then add the sum to itself.', call: 'perimeter', doc: 'x0 = 2 * (x0 + x1)', sample: 'mov x0, #3\nmov x1, #4', body: 'add x0, x0, x1\nadd x0, x0, x0\nret', cases: [{ args: [3, 4], result: 14 }, { args: [10, 0], result: 20 }, { args: [5000000000, 1], result: 10000000002 }] }),
      task({ id: 'formula', title: 'A formula', task: 'x is in `x0`. Compute x² + 3x + 1 in `x0`.', hint: 'You need x twice, so compute 3x into another register first. Then `madd` can do the square and the addition.', call: 'formula', doc: 'x0 = x0 * x0 + 3 * x0 + 1', sample: 'mov x0, #5', body: 'mov x1, #3\nmul x1, x0, x1          // 3x\nmadd x0, x0, x0, x1     // x * x + 3x\nadd x0, x0, #1\nret', cases: [{ args: [5], result: 41 }, { args: [0], result: 1 }, { args: [100], result: 10301 }, { args: [-2], result: -1 }] }),
    ]),
    lesson('widths', 'Numbers of 32 and 64 bits', 'Read hexadecimal and negative numbers, and use the w registers.', [
      'A register is 64 **bits**, each 0 or 1. Long rows of bits are hard to read, so programmers write them in **hexadecimal**: one digit from 0 to f for every four bits. In `0x2f`, the `2` is `0010` and the `f` is `1111`, so the value is 2 × 16 + 15 = 47.',
      { table: [['Decimal', 'Hexadecimal', 'Binary'], ['5', '`0x5`', '`0b0101`'], ['10', '`0xa`', '`0b1010`'], ['15', '`0xf`', '`0b1111`'], ['16', '`0x10`', '`0b10000`'], ['255', '`0xff`', '`0b11111111`']] },
      '**Negative numbers.** Registers wrap around: one less than 0 is all ones, sixteen times the digit f. So that pattern can stand for -1. This is called two\'s complement. The top bit is 1 exactly for the negative numbers.',
      demo('mov x0, #0\nsub x0, x0, #1\nsvc #2                  // print -1\nsvc #4                  // print 0xffffffffffffffff'),
      '**Half a register.** Many numbers need only 32 bits, such as an `int` in C. The lower half of `x0` has a name of its own: `w0`. With `w` registers, the same instructions calculate with 32 bits.',
      demo('mov x0, #-1             // all 64 bits are 1\nmov w1, #-1             // x1 = 0xffffffff\nadd w2, w1, #1          // x2 = 0\nadd x3, x1, #1          // x3 = 0x100000000'),
      'Remember this rule: **writing a w register clears the upper half** of the x register. The old upper half is lost.',
      'So `w1` can be -1 while `x1` is 4294967295. To make a 64-bit number from a signed 32-bit one, use [[sxtw]], which copies the sign upward. An unsigned number needs nothing, since its upper half is already 0.',
      demo('mov w1, #-5\nsxtw x0, w1             // x0 = -5\nsvc #2                  // print -5'),
      'If you do not know which to take, use `x`. Addresses always have 64 bits, and this course uses `x` unless a value is really 32 bits long.',
    ], [
      '**Error codes.** Linux functions return a useful number if they succeed and a small negative one if they fail. For example, -2 means "file not found". In a debugger you see it as `0xfffffffffffffffe`, so it helps to recognise such numbers:',
      demo('mov x0, #-2\nsvc #4                  // print 0xfffffffffffffffe\nneg x0, x0              // x0 = 2\nsvc #2                  // print 2'),
    ], [
      ['What is `0x64` in decimal?', '100: 6 × 16 + 4.'],
      ['`x3` is -1. What is it after `mov w3, w3`?', '`0xffffffff`, or 4294967295. The lower half stays and the upper half is cleared.'],
    ], [
      task({ id: 'negate', title: 'Negate by hand', task: 'To negate a number, invert all its bits and add 1. Return the negative of `x0` in this way, without `neg` or `sub`. [[mvn]] inverts the bits.', hint: '`mvn x0, x0`, then add 1.', call: 'negate', doc: 'x0 = -x0', sample: 'mov x0, #9', body: 'mvn x0, x0\nadd x0, x0, #1\nret', avoid: ['neg', 'sub', 'mul', 'mneg'], cases: [{ args: [9], result: -9 }, { args: [-1], result: 1 }, { args: [0], result: 0 }, { args: [123456789012], result: -123456789012 }] }),
      task({ id: 'add-ints', title: 'Add two ints', task: '`w0` and `w1` are signed 32-bit numbers. The upper halves of `x0` and `x1` hold junk. Return the sum as a 64-bit number in `x0`. It must be right even if it does not fit in 32 bits.', hint: 'Extend both numbers with `sxtw` first. Then add the x registers.', call: 'add_ints', doc: 'x0 = w0 + w1, as 64 bits', sample: 'mov w0, #-3\nmov w1, #10', body: 'sxtw x0, w0\nsxtw x1, w1\nadd x0, x0, x1\nret', cases: [{ args: [{ w: -3 }, { w: 10 }], result: 7 }, { args: [{ w: 2000000000 }, { w: 2000000000 }], result: 4000000000 }, { args: [{ w: -5 }, { w: -6 }], result: -11 }] }),
    ]),
    lesson('constants', 'Loading constants', 'Put any number in a register.', [
      'An instruction has 32 bits, and some of them must say what to do. So a constant of 64 bits can never fit inside one. Which way to take depends on the **value**.',
      { table: [['Way', 'Holds', 'Example'], ['one [[mov]]', '0 to 65535, small negative numbers, and many bit patterns', '`mov x0, #1000`'], ['[[movz]] and [[movk]]', 'anything, 16 bits at a time', '`movk x0, #0x1234, lsl #16`'], ['[[ldr]] with `=`', 'anything, also addresses', '`ldr x0, =123456789`']] },
      '**One mov.** Write the value, and the assembler finds an encoding or reports an error. Among the patterns that fit are all rows of neighbouring ones, such as `0xff0000`, and patterns that repeat.',
      demo('mov x0, #65535          // x0 = 65535\nmov x1, #-300           // x1 = -300\nmov x2, #0xff0000       // x2 = 0xff0000\nmov x3, #0x5555555555555555'),
      '**Piece by piece.** [[movz]] writes 16 bits and clears all others. [[movk]], move and keep, then replaces 16 more, and leaves the rest alone. `lsl` says where they go: 16, 32 or 48 places up.',
      demo('movz x0, #0x5678        // x0 = 0x5678\nmovk x0, #0x1234, lsl #16       // x0 = 0x12345678\nmovk x0, #0xabcd, lsl #32       // x0 = 0xabcd12345678'),
      '[[movn]] writes the inverse: `movn x0, #299` gives -300. You rarely need it by name, because `mov` uses it for you.',
      '**From memory.** `ldr x0, =value` puts the value after your program and loads it from there. The place with such values is called the literal pool. If one `mov` can do it, the assembler takes that instead. So this form is never wrong:',
      demo('ldr x0, =123456789012\nsvc #2                  // print 123456789012'),
      'In the simulator, look at the Machine code tab to see what became of each line.',
    ], [
      '**Magic numbers.** Files often begin with a fixed number that tells their type. Every PNG picture starts with the same 8 bytes. A program loads the expected number and compares it with the first 8 bytes of the file:',
      demo('ldr x1, =0x0a1a0a0d474e5089\nldr x2, =file\nldr x2, [x2]\nsub x0, x1, x2          // x0 = 0', '.data\nfile: .byte 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a'),
      'The first byte of the file is the lowest one of the number. A later lesson explains why.',
    ], [
      ['What is in `x0` after `movz x0, #1, lsl #32`?', '4294967296, or `0x100000000`.'],
      ['What happens if you use `movk` without a `movz` before it?', 'The other 48 bits keep what was in the register before.'],
    ], [
      task({ id: 'orange', title: 'A big constant', task: 'Return the number `0x00ff8040c0de0001` in `x0`. Use `movz` and `movk`, not `ldr`.', hint: 'Split the number into four groups of four digits: `0x00ff`, `0x8040`, `0xc0de` and `0x0001`.', call: 'constant', doc: 'x0 = 0x00ff8040c0de0001', sample: '', body: 'movz x0, #0x0001\nmovk x0, #0xc0de, lsl #16\nmovk x0, #0x8040, lsl #32\nmovk x0, #0x00ff, lsl #48\nret', hex: true, needs: ['movk'], avoid: ['ldr'], cases: [{ args: [], result: 0x00ff8040c0de0001n }] }),
    ]),
    lesson('masks', 'Working on single bits', 'Set, clear, flip and pick out bits.', [
      'Bits often have separate meanings: one switches a motor on, another says a key is pressed. **Logical instructions** work on all bits side by side.',
      { table: [['Instruction', 'Each result bit is 1 if', 'Used to'], ['[[and]]', 'both input bits are 1', 'keep some bits and clear the rest'], ['[[orr]]', 'at least one is 1', 'set bits'], ['[[eor]]', 'exactly one is 1', 'flip bits'], ['[[bic]]', 'the first is 1 and the second is 0', 'clear bits'], ['[[mvn]]', 'the input bit is 0', 'invert everything']] },
      'The second input is called a **mask**. Its 1 bits mark the places you care about. Bit 0 is the lowest and has the value 1, bit 1 has 2, bit 2 has 4, and so on. The mask for bit n is `1 << n`, a 1 moved n places to the left, and the assembler works it out for you.',
      { table: [['To', 'Write', 'Example with bit 5'], ['set bit n', '`orr x0, x0, #(1 << n)`', '`0x41` becomes `0x61`'], ['clear bit n', '`and x0, x0, #~(1 << n)`', '`0x61` becomes `0x41`'], ['flip bit n', '`eor x0, x0, #(1 << n)`', '`0x41` becomes `0x61`, and back']] },
      demo('mov x0, #0x41           // 0100 0001\norr x0, x0, #(1 << 5)   // x0 = 0x61\nand x0, x0, #~(1 << 0)  // x0 = 0x60\neor x0, x0, #(1 << 6)   // x0 = 0x20'),
      'To **clear** a bit, you keep all the others. So the mask has a 0 at that bit and ones everywhere else. The sign `~` tells the assembler to invert it.',
      '**Which masks fit?** A logical instruction takes a constant if its ones are neighbours, such as `0xff00` or a single bit, or if it is such a pattern repeated or inverted. `0x41` does not fit. Put such a mask in a register first. With registers, [[bic]] saves you from inverting it:',
      demo('mov x0, #0xff\nmov x1, #0x41           // bits 6 and 0\nbic x0, x0, x1          // x0 = 0xbe'),
      'Do not set a bit by adding. If bit 5 is already 1, adding `0x20` clears it and carries into bit 6. `orr` is right in both cases.',
      'Characters give a nice example. The code of a small letter is that of the capital plus `0x20`: `A` is `0x41` and `a` is `0x61`. So flipping bit 5 changes the case.',
    ], [
      '**File permissions.** Linux keeps the rights to a file in one number: bit 8 lets the owner read, bit 7 lets them write, and lower bits do the same for others. The usual rights, written `rw-r--r--`, are `0b110100100`. This takes away the right to read from everybody but the owner:',
      demo('mov x0, #0b110100100\nand x0, x0, #~(1 << 5)  // the group\nand x0, x0, #~(1 << 2)  // everybody else\nmov x1, x0              // x1 = 0b110000000'),
    ], [
      ['Which mask selects bits 4 to 7?', '`0xf0`: `1111 0000` in binary.'],
      ['Why does `and x0, x0, #-4` clear bits 0 and 1?', '-4 is all ones except the two lowest bits.'],
      ['What does `eor x0, x0, x0` give?', '0, because no bit differs from itself.'],
    ], [
      task({ id: 'settings', title: 'Change some settings', task: 'In `x0`, set bit 3 and clear bits 0 and 1. Leave all other bits alone.', hint: 'Bit 3 has the value 8. Bits 0 and 1 together are 3. Use `orr`, and `and` with `#~3`.', call: 'settings', doc: 'set bit 3 of x0, clear bits 0 and 1', sample: 'mov x0, #0x47', body: 'orr x0, x0, #8\nand x0, x0, #~3\nret', hex: true, cases: [{ args: [0x47], result: 0x4c }, { args: [0], result: 8 }, { args: [-1], result: -4 }, { args: [0x8000000000000008n], result: 0x8000000000000008n }] }),
      task({ id: 'swap-case', title: 'Swap the case', task: '`x0` holds the code of a letter. Return the same letter in the other case.', hint: 'One `eor` is enough.', call: 'swap_case', doc: 'x0 = the letter in x0, in the other case', sample: "mov x0, #'g'", then: LETTER, body: 'eor x0, x0, #0x20\nret', cases: [{ args: [103], result: 71 }, { args: [65], result: 97 }, { args: [122], result: 90 }] }),
    ]),
    lesson('shifts', 'Shifts and bit fields', 'Move bits, multiply by constants, and unpack values.', [
      'A **shift** moves all bits to the left or right. Moving left by one place doubles a number, just as adding a 0 at the end of a decimal number multiplies it by ten.',
      { table: [['Instruction', 'Effect'], ['[[lsl]]', 'left; multiplies by 2 to the power n'], ['[[lsr]]', 'right, filling with zeros; divides an unsigned number'], ['[[asr]]', 'right, filling with copies of the sign; for signed numbers'], ['[[ror]]', 'right, and what falls out comes back in at the top']] },
      'The distance is a constant or a register. If n is known only when the program runs, you can make the mask for bit n like this:',
      demo('mov x1, #6              // bit number\nmov x2, #1\nlsl x2, x2, x1          // x2 = 64\nmov x3, #-8\nasr x4, x3, #1          // x4 = -4'),
      '**Shift and add in one.** [[add]], [[sub]] and the logical instructions can shift their last register first. This computes 5 × 9 as 9 + 4 × 9:',
      demo('mov x1, #9\nadd x0, x1, x1, lsl #2  // x0 = 45\nsvc #2                  // print 45'),
      '**Bit fields.** Several small values are often packed into one register. A colour may be `0x00RRGGBB`: 8 bits each for red, green and blue. [[ubfx]] takes out a field. You give it the lowest bit and the width:',
      demo('ldr x1, =0x00336699\nubfx x0, x1, #16, #8    // x0 = 0x33\nubfx x2, x1, #8, #8     // x2 = 0x66'),
      'The name means unsigned bit field extract. For a field with a signed number, take [[sbfx]].',
      '**Packing** goes the other way: shift each part to its place and join them with [[orr]].',
      demo('mov x1, #0x33\nmov x2, #0x66\nmov x3, #0x99\norr x0, x3, x2, lsl #8\norr x0, x0, x1, lsl #16 // x0 = 0x336699'),
    ], [
      '**Unpacking a time.** Memory cards store the time of a file in 16 bits: 5 for the hour, 6 for the minute and 5 for the seconds divided by two:',
      demo('mov x4, #0x6caf         // the packed time\nubfx x0, x4, #11, #5    // x0 = 13\nubfx x1, x4, #5, #6     // x1 = 37\nubfx x2, x4, #0, #5     // x2 = 15\nlsl x2, x2, #1          // x2 = 30'),
      'The file was written at 13:37:30.',
    ], [
      ['`x0` is 3. What is it after `lsl x0, x0, #4`?', '48: 3 × 16.'],
      ['Why is `lsr` wrong for halving -8?', 'It moves a 0 into the sign bit and gives a huge positive number. `asr` keeps the sign and gives -4.'],
    ], [
      task({ id: 'times-ten', title: 'Ten times, without multiplying', task: 'Return 10 × `x0` without a multiply instruction. Two instructions and the return are enough.', hint: '10 × x is 2 × (x + 4 × x).', call: 'times_ten', doc: 'x0 = 10 * x0', sample: 'mov x0, #7', body: 'add x0, x0, x0, lsl #2  // 5x\nlsl x0, x0, #1\nret', avoid: ['mul', 'madd'], cases: [{ args: [7], result: 70 }, { args: [0], result: 0 }, { args: [-3], result: -30 }, { args: [12345678901], result: 123456789010 }] }),
      task({ id: 'green', title: 'How green?', task: '`x0` is a colour of the form `0x00RRGGBB`. Return its green part, 0 to 255.', hint: 'Green starts at bit 8 and is 8 bits wide.', call: 'green', doc: 'x0 = green part of the colour in x0', sample: 'ldr x0, =0x00336699', body: 'ubfx x0, x0, #8, #8\nret', hex: true, cases: [{ args: [0x336699], result: 0x66 }, { args: [0xff00ff], result: 0 }, { args: [0xffffff], result: 0xff }, { args: [0x000180], result: 1 }] }),
      task({ id: 'set-bit', title: 'Set any bit', task: 'Set the bit of `x0` whose number, 0 to 63, is in `x1`. Leave all other bits alone.', hint: 'Make the mask in `x2`: start with 1 and shift it left by `x1`. Then use `orr`.', call: 'set_bit', doc: 'set bit number x1 of x0', sample: 'mov x0, #0x41\nmov x1, #5', body: 'mov x2, #1\nlsl x2, x2, x1          // mask\norr x0, x0, x2\nret', hex: true, cases: [{ args: [0x41, 5], result: 0x61 }, { args: [0x61, 5], result: 0x61 }, { args: [0, 0], result: 1 }, { args: [1, 63], result: 0x8000000000000001n }] }),
    ]),
  ] },
  { title: 'Decisions and loops', level: 'Beginner', lessons: [
    lesson('branches', 'Comparing and branching', 'Choose between two paths.', [
      'Normally the CPU runs one instruction after the other. A **branch** makes it continue somewhere else: `b done` goes on at the label `done`.',
      'A **conditional branch** jumps only if something is true. This takes two steps. [[cmp]] compares two numbers and notes the outcome in the **flags**. Then `b.` with a condition looks at the flags:',
      demo('mov x0, #12\nmov x1, #30\ncmp x0, x1\nb.ge done               // if x0 >= x1, keep x0\nmov x0, x1              // otherwise take x1\ndone:\nsvc #2                  // print 30'),
      { table: [['After `cmp a, b`, jump if', 'Signed', 'Unsigned'], ['a = b', '`b.eq`', '`b.eq`'], ['a ≠ b', '`b.ne`', '`b.ne`'], ['a < b', '`b.lt`', '`b.lo`'], ['a ≤ b', '`b.le`', '`b.ls`'], ['a > b', '`b.gt`', '`b.hi`'], ['a ≥ b', '`b.ge`', '`b.hs`']] },
      'Signed and unsigned differ because all ones is either -1 or the largest number. Choosing the wrong one is a classic mistake. [[b.eq|The reference]] lists all conditions.',
      'Notice the shape: assembly often tests the opposite condition, in order to jump **over** the code that belongs to the `if`.',
      '**Comparing with 0** needs no flags. [[cbz]] jumps if a register is zero, and `cbnz` if it is not.',
      '**An if with an else** needs a jump at the end of the first part, so that it does not run into the second:',
      demo('mov x1, #7\nand x2, x1, #1          // the lowest bit: 1 if odd\ncbz x2, even\nmov x0, #100            // odd\nb show\neven:\nmov x0, #200\nshow:\nsvc #2                  // print 100'),
      'There are four flags: N for a negative result, Z for zero, C for a carry, and V for a signed overflow. You seldom need to think about them, because the conditions do. [[flags|This chapter]] explains them.',
    ], [
      '**A thermostat.** The heater goes on when it is too cold. This runs again and again in the device. Here `x1` is the temperature, and 1 means on:',
      demo('mov x1, #17\nmov x0, #0              // off\ncmp x1, #20\nb.ge 1f\nmov x0, #1              // x0 = 1\n1:\nsvc #2                  // print 1'),
      'The label `1:` is a **numeric label**. It can be used many times in a program. `1f` means the next one forward, and `1b` the last one before. They suit short jumps that need no name.',
    ], [
      ['`x0` is -1 and `x1` is 1. Does `b.hi` jump after `cmp x0, x1`?', 'Yes. Unsigned, -1 counts as the largest number. `b.gt` would not jump.'],
      ['What runs after a branch whose condition is false?', 'Simply the next instruction.'],
    ], [
      task({ id: 'smaller', title: 'The smaller one', task: 'Return the smaller of the signed numbers `x0` and `x1`.', hint: 'If `x0` is already the smaller one, jump over a `mov`.', call: 'smaller', doc: 'x0 = the smaller of x0 and x1', sample: 'mov x0, #20\nmov x1, #8', body: 'cmp x0, x1\nb.le 1f\nmov x0, x1\n1:\nret', cases: [{ args: [20, 8], result: 8 }, { args: [8, 20], result: 8 }, { args: [-5, 3], result: -5 }, { args: [3, -5], result: -5 }, { args: [4, 4], result: 4 }] }),
      task({ id: 'sign', title: 'The sign of a number', task: 'Return 1 if `x0` is positive, -1 if it is negative and 0 if it is zero.', hint: 'There are three cases. After one `cmp x0, #0` you can branch twice: `b.eq` and `b.lt`.', call: 'sign', doc: 'x0 = 1, 0 or -1: the sign of x0', sample: 'mov x0, #-30', body: 'cmp x0, #0\nb.eq done\nb.lt negative\nmov x0, #1\nret\nnegative:\nmov x0, #-1\ndone:\nret', cases: [{ args: [-30], result: -1 }, { args: [30], result: 1 }, { args: [0], result: 0 }, { args: [-0x8000000000000000n], result: -1 }, { args: [0x100000000], result: 1 }] }),
    ]),
    lesson('loops', 'Loops', 'Repeat code, and get the number of rounds right.', [
      'A loop is a branch that goes backward. The simplest one counts down:',
      demo('mov x0, #3\nagain:\nsvc #2                  // print 321\nsub x0, x0, #1\ncbnz x0, again          // until x0 is 0'),
      'This runs the body before it tests, so it always runs at least once. If the count may be 0, test before the first round:',
      { code: layout('cbz x1, done\nagain:\n// ... the body ...\nsub x1, x1, #1\ncbnz x1, again\ndone:') },
      '**Counting up** compares with a limit:',
      demo('mov x1, #0              // counter\nmov x0, #0              // sum\n1:\nadd x0, x0, x1\nadd x1, x1, #1\ncmp x1, #5\nb.lt 1b                 // 0 + 1 + 2 + 3 + 4\nsvc #2                  // print 10'),
      '**One instruction less.** [[subs|sub]] with an `s` at the end, `subs`, subtracts and sets the flags as `cmp` does. A countdown then needs no comparison. This is useful if you go down in steps, or want to stop below 0:',
      demo('mov x1, #10\nmov x0, #0              // rounds\n1:\nadd x0, x0, #1\nsubs x1, x1, #4         // 6, 2, -2\nb.gt 1b                 // while it is above 0\nsvc #2                  // print 3'),
      'In fact, `cmp x1, #5` is `subs` that throws the result away.',
      'Mistakes in loops are usually off by one. Before you run a loop, go through it on paper for 0, 1 and 2 rounds. In the simulator, put a breakpoint at the label by clicking left of the line number, then press Run repeatedly.',
    ], [
      '**Trying again.** A sensor or a network may not answer the first time. Programs try a few times and then give up. Here the device answers at the third attempt:',
      demo('mov x1, #5              // attempts left\nmov x0, #0              // attempts made\n1:\nadd x0, x0, #1\ncmp x0, #3              // did it answer?\nb.eq 2f\nsubs x1, x1, #1\nb.ne 1b\nmov x0, #-1             // give up\n2:\nsvc #2                  // print 3'),
    ], [
      ['How often does a countdown loop with `cbnz` run if the counter starts at 0?', '2 to the power 64 times. 0 - 1 is all ones, which is not 0, so it keeps going, practically forever.'],
      ['What is the difference between `sub` and `subs`?', '`subs` also sets the flags. The result is the same.'],
    ], [
      task({ id: 'sum-to', title: 'Add them up', task: 'Return 1 + 2 + … + `x0`. For 0, return 0. Use a loop.', hint: 'Keep the sum in `x1`, starting at 0. Add `x0`, then count it down.', call: 'sum_to', doc: 'x0 = 1 + 2 + ... + x0', sample: 'mov x0, #10', body: 'mov x1, #0\ncbz x0, 2f\n1:\nadd x1, x1, x0\nsub x0, x0, #1\ncbnz x0, 1b\n2:\nmov x0, x1\nret', cases: [{ args: [10], result: 55 }, { args: [1], result: 1 }, { args: [0], result: 0 }, { args: [1000], result: 500500 }] }),
      task({ id: 'power', title: 'Powers', task: 'Return `x0` to the power `x1`, by multiplying repeatedly. Anything to the power 0 is 1.', hint: 'Start the result at 1 in `x2` and multiply it by `x0` as often as `x1` says.', call: 'power', doc: 'x0 = x0 to the power x1', sample: 'mov x0, #3\nmov x1, #4', body: 'mov x2, #1\ncbz x1, 2f\n1:\nmul x2, x2, x0\nsub x1, x1, #1\ncbnz x1, 1b\n2:\nmov x0, x2\nret', cases: [{ args: [3, 4], result: 81 }, { args: [2, 40], result: 1099511627776 }, { args: [7, 1], result: 7 }, { args: [9, 0], result: 1 }, { args: [-2, 3], result: -8 }] }),
    ]),
    lesson('division', 'Division and remainders', 'Take numbers apart with division.', [
      '[[udiv]] divides unsigned numbers and [[sdiv]] signed ones. Both drop the fraction: 47 divided by 10 is 4.',
      '**The remainder** has no instruction of its own. Multiply the quotient by the divisor and subtract that from the number. [[msub]] does both in one step:',
      demo(`mov x1, #47\nmov x2, #10\nudiv x3, x1, x2         // x3 = 4\nmsub x0, x3, x2, x1     // x0 = 7\nsvc #2                  // print 7`),
      'Read `msub x0, x3, x2, x1` as: x0 = x1 - x3 × x2. You will write this pair often.',
      'Dividing by 10 splits off the last decimal digit. Repeat it until nothing is left, and you have all the digits, from right to left.',
      '**Dividing by 0** does not stop the program. The result is 0. If 0 is possible, test for it with [[cbz]].',
      'Division is slower than other calculations. To divide an unsigned number by a power of two, use [[lsr]]. For the remainder by a power of two, use [[and]]: `and x0, x0, #7` is the remainder by 8.',
    ], [
      '**Hours, minutes, seconds.** Computers count time in plain seconds. To show it, divide by 60 twice. The remainders are the seconds and minutes:',
      demo('mov x0, #7384           // seconds\nmov x4, #60\nudiv x1, x0, x4         // x1 = 123\nmsub x2, x1, x4, x0     // x2 = 4\nudiv x0, x1, x4         // x0 = 2\nmsub x1, x0, x4, x1     // x1 = 3'),
      'That is 2:03:04.',
    ], [
      ['What is -7 divided by 2 with `sdiv`?', '-3. The division rounds toward zero. The remainder, -7 - (-3 × 2), is -1.'],
      ['How do you test whether a number is even?', 'Look at bit 0: `and x1, x0, #1`, then `cbz x1`.'],
    ], [
      task({ id: 'digit-sum', title: 'Sum of digits', task: 'Return the sum of the decimal digits of the unsigned number `x0`. For 472 that is 13.', hint: 'In a loop: add the remainder by 10 to the sum, and continue with the quotient until it is 0.', call: 'digit_sum', doc: 'x0 = sum of the decimal digits of x0', sample: 'mov x0, #472', body: 'mov x1, #0              // sum\nmov x2, #10\n1:\nudiv x3, x0, x2\nmsub x4, x3, x2, x0     // last digit\nadd x1, x1, x4\nmov x0, x3\ncbnz x0, 1b\nmov x0, x1\nret', cases: [{ args: [472], result: 13 }, { args: [0], result: 0 }, { args: [1000000000000], result: 1 }, { args: [0xffffffffffffffffn], result: 87 }] }),
      task({ id: 'gcd', title: 'Greatest common divisor', task: 'Return the greatest common divisor of the positive numbers `x0` and `x1`. Euclid\'s method: replace (a, b) by (b, a mod b) until b is 0. Then a is the answer.', hint: 'Compute the remainder into `x3`. Then move `x1` to `x0` and `x3` to `x1`.', call: 'gcd', doc: 'x0 = greatest common divisor of x0 and x1', sample: 'mov x0, #48\nmov x1, #18', body: '1:\nudiv x2, x0, x1\nmsub x3, x2, x1, x0     // remainder\nmov x0, x1\nmov x1, x3\ncbnz x1, 1b\nret', cases: [{ args: [48, 18], result: 6 }, { args: [18, 48], result: 6 }, { args: [17, 5], result: 1 }, { args: [100, 100], result: 100 }, { args: [1000000000000, 35], result: 5 }] }),
    ]),
    lesson('choices', 'Choosing without a branch', 'Select values with csel and its relatives.', [
      'Many decisions only pick a value. For these, A64 has [[csel]], conditional select. It takes one of two registers, depending on the flags:',
      demo('mov x1, #12\nmov x2, #30\ncmp x1, x2\ncsel x0, x1, x2, gt     // x0 = 30\ncsel x3, x1, x2, lt     // x3 = 12'),
      'Read it as: x0 = if greater, then x1, else x2. There is nothing to jump over, no label, and the CPU need not guess which way the program goes.',
      '**Yes or no as a number.** [[cset]] gives 1 if the condition holds and 0 if not:',
      demo('mov x1, #5\ncmp x1, #9\ncset x0, lt             // x0 = 1\ncset x2, eq             // x2 = 0'),
      '**Small changes.** Two more change a value only if the condition holds, and copy it otherwise:',
      { table: [['Instruction', 'If the condition holds', 'Otherwise'], ['`csel x0, x1, x2, eq`', 'x0 = x1', 'x0 = x2'], ['`cset x0, eq`', 'x0 = 1', 'x0 = 0'], ['`cinc x0, x1, eq`', 'x0 = x1 + 1', 'x0 = x1'], ['`cneg x0, x1, eq`', 'x0 = -x1', 'x0 = x1']] },
      demo('mov x1, #-42\ncmp x1, #0\ncneg x0, x1, lt         // x0 = 42\ncinc x2, x1, lt         // x2 = -41'),
      '`cneg` after a comparison with 0 gives the **absolute value**, the number without its sign.',
      'Use a branch if there is real work to skip, and `csel` if both values are at hand. Loads, calls and divisions belong behind a branch.',
    ], [
      '**Keeping a value in range.** The brightness of a screen goes from 0 to 100. Whatever the user asks for, two comparisons keep it there. `xzr` is a register that always reads as 0:',
      demo('mov x0, #130            // too bright\nmov x1, #100\ncmp x0, x1\ncsel x0, x1, x0, gt     // x0 = 100\ncmp x0, #0\ncsel x0, xzr, x0, lt    // x0 = 100\nsvc #2                  // print 100'),
    ], [
      ['What does `cset x0, ne` give after `cmp x1, x1`?', '0. A number is equal to itself, so the condition does not hold.'],
      ['Can `csel` take a constant?', 'No, both values must be in registers. `xzr` helps out for 0.'],
    ], [
      task({ id: 'larger', title: 'The larger one', task: 'Return the larger of the signed numbers `x0` and `x1`, without a branch.', hint: '`cmp`, then `csel` with `gt`.', call: 'larger', doc: 'x0 = the larger of x0 and x1', sample: 'mov x0, #20\nmov x1, #8', body: 'cmp x0, x1\ncsel x0, x0, x1, gt\nret', needs: ['csel'], avoid: ['b', 'b.eq', 'cbz'], cases: [{ args: [20, 8], result: 20 }, { args: [8, 20], result: 20 }, { args: [-5, 3], result: 3 }, { args: [-5, -9], result: -5 }] }),
      task({ id: 'distance', title: 'How far apart?', task: 'Return the distance between the signed numbers `x0` and `x1`, which is never negative. Do it without a branch.', hint: 'Subtract with `subs`, which also sets the flags. Then use `cneg`.', call: 'distance', doc: 'x0 = distance between x0 and x1', sample: 'mov x0, #3\nmov x1, #10', body: 'subs x0, x0, x1\ncneg x0, x0, lt\nret', avoid: ['b', 'b.eq', 'cbz'], cases: [{ args: [3, 10], result: 7 }, { args: [10, 3], result: 7 }, { args: [-4, 4], result: 8 }, { args: [5, 5], result: 0 }] }),
      task({ id: 'leap-year', title: 'Leap years', task: 'Return 1 if the year `x0` is a leap year, otherwise 0. A leap year is divisible by 4, but not by 100, unless it is divisible by 400.', hint: 'For 4, look at the two lowest bits. For 100 and 400 you need division and `msub`. A few branches are fine.', call: 'is_leap', doc: 'x0 = 1 if the year x0 is a leap year, else 0', sample: 'mov x0, #2024', body: 'and x1, x0, #3\ncbnz x1, no\nmov x2, #100\nudiv x1, x0, x2\nmsub x1, x1, x2, x0     // remainder by 100\ncbnz x1, yes\nmov x2, #400\nudiv x1, x0, x2\nmsub x1, x1, x2, x0     // remainder by 400\ncbz x1, yes\nno:\nmov x0, #0\nret\nyes:\nmov x0, #1\nret', cases: [{ args: [2024], result: 1 }, { args: [2023], result: 0 }, { args: [1900], result: 0 }, { args: [2000], result: 1 }] }),
    ]),
  ] },
  { title: 'Memory', level: 'Beginner', lessons: [
    lesson('memory', 'Loading and storing', 'Keep values in memory and change them there.', [
      'The registers are soon full. Everything else lives in **memory**, a long row of bytes, each with a number: its **address**. A 64-bit value, called a **doubleword**, takes eight bytes.',
      'ARM can only calculate in registers. To change something in memory, you load it, change it and store it back:',
      demo('ldr x1, =counter        // the address\nldr x0, [x1]            // load the value there\nadd x0, x0, #1\nstr x0, [x1]            // store it back\nldr x0, [x1]\nsvc #2                  // print 42', '.data\ncounter: .xword 41'),
      'The square brackets mean "the memory at this address". So `x1` holds where the value is, and `[x1]` is the value. A register used like this is a **pointer**. Mixing up the two is the most common mistake of all.',
      'A number in the brackets is an **offset** in bytes, which is added to the address: `[x1, #8]` is the next doubleword after `[x1]`.',
      demo('ldr x3, =pair\nldr x0, [x3]            // x0 = 10\nldr x1, [x3, #8]        // x1 = 20\nadd x0, x0, x1\nstr x0, [x3, #16]\nldr x2, [x3, #16]       // x2 = 30', '.data\npair: .xword 10, 20\nsum:  .xword 0'),
      'Note the direction of [[str]]: the register comes first and is the source.',
      '`.data` switches from code to variables. `counter:` names a place, and `.xword 41` puts a doubleword there. Labels in `.data` are addresses, which is why it takes `ldr x1, =counter` to get one.',
      'In the simulator, open the Memory tab and step through the program. The bytes of a number appear lowest first, so 42 shows as `2a` followed by seven times `00`. This order is called little-endian.',
    ], [
      '**A high score.** Values that must outlive a function are kept in memory. A game compares each new score with the best one, and replaces it if it is higher:',
      demo('mov x0, #1250           // the new score\nldr x1, =best\nldr x2, [x1]            // x2 = 990\ncmp x0, x2\nb.le 1f\nstr x0, [x1]\n1:\nldr x0, [x1]\nsvc #2                  // print 1250', '.data\nbest: .xword 990'),
    ], [
      ['What is the difference between `ldr x1, =counter` and `ldr x0, [x1]`?', 'The first puts the address of `counter` in `x1`. The second loads the value that `x1` points to.'],
      ['Two doublewords follow each other in memory. How far apart are their addresses?', '8, because each has eight bytes.'],
    ], [
      whole({ id: 'total', title: 'Price times quantity', task: 'Load the numbers `price` and `quantity`, multiply them, and store the product in `total`. The check tries other values.', hint: 'Load an address with `=`, then the value with `[ ]`. You need the address of all three.', trials: [{ words: { total: 84 } }, { set: { price: 250, quantity: 4 }, words: { total: 1000 } }, { set: { price: 99, quantity: 0 }, words: { total: 0 } }],
        begin: '// your code here\n\nmov x8, #93\nsvc #0\n\n.data\nprice:    .xword 12\nquantity: .xword 7\ntotal:    .xword 1', body: 'ldr x1, =price\nldr x0, [x1]\nldr x1, =quantity\nldr x2, [x1]\nmul x0, x0, x2\nldr x1, =total\nstr x0, [x1]\nmov x8, #93\nsvc #0\n\n.data\nprice:    .xword 12\nquantity: .xword 7\ntotal:    .xword 1' }),
      task({ id: 'swap', title: 'Swap two numbers', task: '`x0` and `x1` are the addresses of two doublewords. Exchange the numbers.', hint: 'Load both numbers into `x2` and `x3` before you store anything.', call: 'swap', doc: 'exchange the numbers at the addresses x0 and x1', sample: 'ldr x0, =first\nldr x1, =second', then: 'ldr x1, =first\nldr x0, [x1]\nsvc #2                  // should print 222', body: 'ldr x2, [x0]\nldr x3, [x1]\nstr x3, [x0]\nstr x2, [x1]\nret', extra: '.data\nfirst:  .xword 111\nsecond: .xword 222', cases: [{ args: [[111], [222]], after: { 0: [222], 1: [111] } }, { args: [[-1], [0]], after: { 0: [0], 1: [-1] } }] }),
    ]),
    lesson('arrays', 'Arrays', 'Walk through many values with a pointer or an index.', [
      'An **array** is a row of values of the same size. If the first doubleword is at address A, the next ones are at A + 8, A + 16 and so on. Element i is at A + 8 × i.',
      '**With a pointer.** To visit all elements, load and move the pointer on in one instruction. The number after the brackets is added to the address **after** loading:',
      demo('ldr x1, =values\nmov x2, #4              // how many\n1:\nldr x0, [x1], #8        // load, then x1 = x1 + 8\nsvc #2                  // print 5678\nsubs x2, x2, #1\nb.ne 1b', '.data\nvalues: .xword 5, 6, 7, 8'),
      '**With an index.** To get one element by its number, put the index in the brackets. `lsl #3` multiplies it by 8:',
      demo('ldr x1, =values\nmov x2, #2              // index\nldr x0, [x1, x2, lsl #3]        // x0 = 7\nsvc #2                  // print 7', '.data\nvalues: .xword 5, 6, 7, 8'),
      'There are three ways to use an offset. They look alike, so compare them well:',
      { table: [['Written', 'Loads from', 'Afterwards, x1 is'], ['`ldr x0, [x1, #8]`', 'x1 + 8', 'unchanged'], ['`ldr x0, [x1, #8]!`', 'x1 + 8', 'x1 + 8'], ['`ldr x0, [x1], #8`', 'x1', 'x1 + 8']] },
      '**Where does it end?** The CPU does not know how long an array is. If you go too far, you read whatever comes next. So a function gets the number of elements along with the address.',
    ], [
      '**Smoothing a sensor.** Measurements jump around a little. Programs often take several and use the average:',
      demo('ldr x1, =samples\nmov x2, #4\nmov x0, #0\n1:\nldr x3, [x1], #8\nadd x0, x0, x3\nsubs x2, x2, #1\nb.ne 1b\nasr x0, x0, #2          // divide by 4\nsvc #2                  // print 22', '.data\nsamples: .xword 21, 23, 20, 24'),
      'Taking 4, 8 or 16 of them makes the division a simple shift.',
    ], [
      ['`x1` points to an array of doublewords. How do you load element 3?', '`ldr x0, [x1, #24]`. If the index is a constant, the offset does the work.'],
      ['What goes wrong if you add 1 instead of 8 to the pointer?', 'The next load takes seven bytes of the first element and one of the second. The result is nonsense, and nothing warns you.'],
    ], [
      task({ id: 'sum-array', title: 'Sum of an array', task: 'Return the sum of the `x1` doublewords at the address in `x0`. There may be none.', hint: 'Keep the sum in `x2`. Leave the loop at once if `x1` is 0.', call: 'sum', doc: 'x0 = sum of the x1 doublewords at x0', sample: 'ldr x0, =values\nmov x1, #4', body: 'mov x2, #0\ncbz x1, 2f\n1:\nldr x3, [x0], #8\nadd x2, x2, x3\nsub x1, x1, #1\ncbnz x1, 1b\n2:\nmov x0, x2\nret', extra: '.data\nvalues: .xword 10, 20, 30, 40', cases: [{ args: [[10, 20, 30, 40], 4], result: 100 }, { args: [[-5], 1], result: -5 }, { args: [[7, 7], 0], result: 0 }] }),
      task({ id: 'largest', title: 'The largest', task: 'Return the largest of the `x1` signed doublewords at `x0`. There is at least one.', hint: 'Start with the first element as the largest so far. For each element, `cmp` and `csel` keep the larger one.', call: 'largest', doc: 'x0 = largest of the x1 signed doublewords at x0', sample: 'ldr x0, =values\nmov x1, #5', body: 'ldr x2, [x0]            // largest so far\n1:\nldr x3, [x0], #8\ncmp x3, x2\ncsel x2, x3, x2, gt\nsubs x1, x1, #1\nb.ne 1b\nmov x0, x2\nret', extra: '.data\nvalues: .xword 3, 17, -40, 8, 12', cases: [{ args: [[3, 17, -40, 8, 12], 5], result: 17 }, { args: [[-9, -2, -30], 3], result: -2 }, { args: [[5], 1], result: 5 }, { args: [[1, 2, 3], 3], result: 3 }] }),
    ]),
    lesson('strings', 'Text and bytes', 'Read and change text, one byte at a time.', [
      'Text is an array of bytes, one for each character of the English alphabet. A zero byte marks the end. `.asciz` writes text with that zero.',
      '[[ldrb]] loads one byte into a `w` register and clears the rest of it. [[strb]] stores the lowest byte. Since a character is one byte long, the pointer moves by 1:',
      demo('ldr x1, =text\n1:\nldrb w0, [x1], #1\ncbz w0, 2f              // the zero at the end\nsvc #1                  // print Hey!\nb 1b\n2:', '.data\ntext: .asciz "Hey!"'),
      '`svc #3` does all this for you. It prints the string at the address in `x0`:',
      demo('ldr x0, =text\nsvc #3                  // print Hey!', '.data\ntext: .asciz "Hey!"'),
      'In a string, `\\n` stands for a new line. It is one byte with the value 10.',
      '**Changing text** in place works as long as it does not get longer. This replaces the first letter:',
      demo("ldr x0, =text\nmov w1, #'J'\nstrb w1, [x0]\nsvc #3                  // print Jello", '.data\ntext: .asciz "Hello"'),
    ], [
      '**Reading commands.** A device that is controlled over a cable receives text such as `L1`: a letter for the lamp and a digit for on or off. The program looks at single characters:',
      demo("ldr x1, =command\nmov x0, #-1             // unknown command\nldrb w2, [x1]\ncmp w2, #'L'\nb.ne 1f\nldrb w0, [x1, #1]\nsub w0, w0, #'0'        // x0 = 1\n1:\nsvc #2                  // print 1", '.data\ncommand: .asciz "L1"'),
    ], [
      ['How many bytes does `.asciz "cat"` take?', 'Four: three letters and the zero.'],
      ['Why does this need `ldrb` and not `ldr`?', '`ldr x0` would load eight characters at once.'],
    ], [
      task({ id: 'length', title: 'How long is it?', task: 'Return the number of characters in the string at `x0`, without the zero at the end.', hint: 'Count in `x1`, and load with `[x0, x1]`, which adds the count to the address.', call: 'length', doc: 'x0 = length of the string at x0', sample: 'ldr x0, =text', body: 'mov x1, #0\n1:\nldrb w2, [x0, x1]\ncbz w2, 2f\nadd x1, x1, #1\nb 1b\n2:\nmov x0, x1\nret', extra: '.data\ntext: .asciz "AArch64"', cases: [{ args: ['AArch64'], result: 7 }, { args: [''], result: 0 }, { args: ['a longer line of text'], result: 21 }] }),
      task({ id: 'upper', title: 'Capital letters', task: 'Turn all small letters of the string at `x0` into capitals. Leave all other characters alone.', hint: "A small letter is between `'a'` and `'z'`. Subtract 32 from it and store it back.", call: 'upper', doc: 'turn the string at x0 into capitals', sample: 'ldr x0, =text', then: 'ldr x0, =text\nsvc #3                  // should print ARM64!', body: "1:\nldrb w1, [x0]\ncbz w1, 3f\ncmp w1, #'a'\nb.lo 2f\ncmp w1, #'z'\nb.hi 2f\nsub w1, w1, #32\nstrb w1, [x0]\n2:\nadd x0, x0, #1\nb 1b\n3:\nret", extra: '.data\ntext: .asciz "arm64!"', cases: [{ args: ['Route 66, west'], after: { 0: 'ROUTE 66, WEST' } }, { args: ['{az}`'], after: { 0: '{AZ}`' } }, { args: [''], after: { 0: '' } }] }),
    ]),
    lesson('sizes', 'Bytes, halfwords and words', 'Choose the right load, and keep the sign of small numbers.', [
      'Memory can hold numbers of 8, 16, 32 and 64 bits. Smaller ones save space in large arrays. An `int` in C is a **word** of 32 bits, and a `short` is a **halfword** of 16.',
      { table: [['Size', 'Load unsigned', 'Load signed', 'Store', 'Directive'], ['byte', '`ldrb w0`', '[[ldrsb]] `x0`', '`strb w0`', '`.byte`'], ['halfword', '[[ldrh]] `w0`', '[[ldrsh]] `x0`', '[[strh]] `w0`', '`.hword`'], ['word', '`ldr w0`', '[[ldrsw]] `x0`', '`str w0`', '`.word`'], ['doubleword', '`ldr x0`', '`ldr x0`', '`str x0`', '`.xword`']] },
      'For words and doublewords, the name of the register gives the size: `ldr w0` loads 4 bytes and `ldr x0` loads 8. A register is wider than the small sizes, so the upper bits must come from somewhere. The unsigned loads fill them with zeros. The signed loads copy the sign bit into them. The same byte gives two different numbers:',
      demo('ldr x4, =x\nldrsb x0, [x4]          // x0 = -2\nldrb w1, [x4]           // x1 = 254\nldrsh x2, [x4, #2]      // x2 = -1000\nldrh w3, [x4, #2]       // x3 = 64536\nldrsw x5, [x4, #4]      // x5 = -7\nldr w6, [x4, #4]        // x6 = 4294967289', '.data\nx: .byte 0xfe, 0\n   .hword -1000\n   .word -7'),
      'Stores have no such choice. They write the low bits and ignore the rest.',
      'With an index, the shift must fit the size: `lsl #2` for words, `lsl #1` for halfwords, and none for bytes.',
      '**Alignment.** A number is best placed at a multiple of its size. Other addresses work for ordinary loads, but may be slower. `.balign 8` skips to the next multiple of 8.',
      '**Byte order.** The lowest byte of a number has the lowest address. You notice this only if you store a number and load it back in pieces:',
      demo('ldr x2, =x\nldrb w0, [x2]           // x0 = 0x78\nldrb w1, [x2, #3]       // x1 = 0x12', '.data\nx: .word 0x12345678'),
    ], [
      '**Sound** on a computer is a long row of signed 16-bit samples. To make it quieter, load each with `ldrsh`, shift it right with `asr`, and store it back with `strh`:',
      demo('ldr x1, =samples\nmov x2, #3\n1:\nldrsh w3, [x1]\nasr w3, w3, #1          // half as loud\nstrh w3, [x1], #2\nsubs x2, x2, #1\nb.ne 1b\nldr x1, =samples\nldrsh x0, [x1, #2]      // x0 = -400', '.data\nsamples: .hword 1000, -800, 60'),
      'With `ldrh`, the negative samples would turn into loud noise.',
    ], [
      ['A byte in memory is `0x80`. What do `ldrsb x0` and `ldrb w0` load?', '-128 and 128.'],
      ['An array holds signed words. Which load gives a 64-bit number to calculate with?', '`ldrsw x0, [x1]`. `ldr w0` would leave 0 in the upper half, so -1 would turn into 4294967295.'],
    ], [
      task({ id: 'sum-ints', title: 'Sum of ints', task: 'Return the 64-bit sum of the `x1` signed words at `x0`. There is at least one.', hint: 'It is the loop for doublewords with another load and another step.', call: 'sum_ints', doc: 'x0 = sum of the x1 signed words at x0', sample: 'ldr x0, =values\nmov x1, #3', body: 'mov x2, #0\n1:\nldrsw x3, [x0], #4\nadd x2, x2, x3\nsubs x1, x1, #1\nb.ne 1b\nmov x0, x2\nret', extra: '.data\nvalues: .word 1000, -300, 5', cases: [{ args: [{ words: [1000, -300, 5] }, 3], result: 705 }, { args: [{ words: [-1] }, 1], result: -1 }, { args: [{ words: [2147483647, 2147483647, 2] }, 3], result: 4294967296 }] }),
      task({ id: 'average-bytes', title: 'Average of pixels', task: 'A grey picture has one unsigned byte per pixel. Return the average of the `x1` bytes at `x0`, rounded down. There is at least one.', hint: 'Keep the number of pixels, because you need it for the division.', call: 'average', doc: 'x0 = average of the x1 unsigned bytes at x0', sample: 'ldr x0, =pixels\nmov x1, #4', body: 'mov x2, #0              // sum\nmov x3, #0              // index\n1:\nldrb w4, [x0, x3]\nadd x2, x2, x4\nadd x3, x3, #1\ncmp x3, x1\nb.lo 1b\nudiv x0, x2, x1\nret', extra: '.data\npixels: .byte 200, 250, 0, 30', cases: [{ args: [{ bytes: [200, 250, 0, 30] }, 4], result: 120 }, { args: [{ bytes: [255] }, 1], result: 255 }, { args: [{ bytes: [1, 2] }, 2], result: 1 }] }),
    ]),
  ] },
  { title: 'Functions', level: 'Beginner', lessons: [
    lesson('functions', 'Calling functions', 'Split a program into functions that follow the common rules.', [
      'You have been writing functions since the second lesson. Now to what makes them work. [[bl]], branch with link, jumps to a label, but first it puts the address of the next instruction in `x30`, the **link register**. [[ret]] jumps to the address in `x30`, back to the caller.',
      demo(`mov x0, #7\nbl double\nsvc #2                  // print 14\n${SPACE}\nmov x0, #50\nbl double\nsvc #2                  // print 100`, 'double:\nadd x0, x0, x0\nret'),
      'Step through it and watch `x30` and `pc`. The program counter `pc` holds the address of the current instruction. A branch is nothing but a change of `pc`.',
      'For functions by different people to work together, everyone follows [[calls|the same rules]]:',
      { table: [['Registers', 'In a call'], ['`x0` to `x7`', 'the first eight arguments; the result comes back in `x0`'], ['`x0` to `x17`', 'a function may change them freely, and the flags too'], ['`x18`', 'reserved on some systems; leave it alone'], ['`x19` to `x29`, `sp`', 'a function must leave them as they were']] },
      'So after a `bl`, assume that `x0` to `x17` hold junk, apart from the result, even if you can see that the function does not touch them today.',
      'A good comment above a function says what goes in, in which registers, and what comes out.',
    ], [
      '**One place to fix.** The conversion of the thermometer from the second lesson may be needed in many places. As a function, it exists only once. If the sensor is replaced, you change it here:',
      demo('mov x0, #130\nbl to_tenths\nmov x9, x0              // x9 = 250\nmov x0, #100\nbl to_tenths\nsvc #2                  // print 100', '// x0 = raw number, returns tenths of a degree\nto_tenths:\nadd x0, x0, x0, lsl #2  // times 5\nsub x0, x0, #400\nret'),
      'Did you notice the mistake? The caller keeps a value in `x9` over the second call. It works only because `to_tenths` happens not to use `x9`. The next lesson shows how to do it properly.',
    ], [
      ['Where does execution continue after `ret`?', 'At the instruction after the `bl` that called the function.'],
      ['You need a value again after a call. Is `x2` a good place for it?', 'No, the function may change it. Use one of `x19` to `x28`, or the stack, which is next.'],
    ], [
      task({ id: 'between', title: 'Is it between?', task: 'Return 1 if `x0` is at least `x1` and at most `x2` (signed), otherwise 0.', hint: 'Compare twice, and jump to a common "no" ending if either fails.', call: 'between', doc: 'x0 = 1 if x1 <= x0 <= x2, else 0', sample: 'mov x0, #5\nmov x1, #1\nmov x2, #10', body: 'cmp x0, x1\nb.lt 1f\ncmp x0, x2\nb.gt 1f\nmov x0, #1\nret\n1:\nmov x0, #0\nret', cases: [{ args: [5, 1, 10], result: 1 }, { args: [1, 1, 10], result: 1 }, { args: [10, 1, 10], result: 1 }, { args: [11, 1, 10], result: 0 }, { args: [-3, -5, -1], result: 1 }, { args: [-6, -5, 5], result: 0 }] }),
      task({ id: 'middle', title: 'The middle one', task: 'Return the middle value of the three signed numbers in `x0`, `x1` and `x2`.', hint: 'With `csel`, put the smaller of x0 and x1 in `x3` and the larger in `x4`. The answer is x4, unless x2 is smaller than it: then it is the larger of x2 and x3.', call: 'middle', doc: 'x0 = middle value of x0, x1 and x2', sample: 'mov x0, #9\nmov x1, #2\nmov x2, #5', body: 'cmp x0, x1\ncsel x3, x0, x1, lt     // the smaller\ncsel x4, x0, x1, gt     // the larger\ncmp x2, x4\ncsel x4, x2, x4, lt     // smaller of x2 and x4\ncmp x3, x4\ncsel x0, x3, x4, gt     // larger of that and x3\nret', cases: [{ args: [9, 2, 5], result: 5 }, { args: [1, 2, 3], result: 2 }, { args: [3, 2, 1], result: 2 }, { args: [2, 3, 1], result: 2 }, { args: [1, 3, 2], result: 2 }, { args: [-1, -1, 4], result: -1 }] }),
    ]),
    lesson('stack', 'The stack', 'Save registers, and call functions from functions.', [
      'There is only one `x30`. If a function calls another, `bl` overwrites it, and the first function can no longer return. It must save `x30` first.',
      'The place for this is the **stack**, an area of memory that grows downward. `sp`, the stack pointer, holds its lowest used address. [[stp]] stores two registers at once, and [[ldp]] loads two:',
      demo('mov x0, #3\nbl add_twice\nsvc #2                  // print 23', '// x0 = x0 + 20\nadd_twice:\nstp x29, x30, [sp, #-16]!       // make room and save\nbl add_ten\nbl add_ten\nldp x29, x30, [sp], #16         // get them back\nret\n\nadd_ten:\nadd x0, x0, #10\nret'),
      'The `!` moves `sp` down by 16 first, and then stores there. The load does the reverse: it loads, and then moves `sp` up. These two lines stand at the start and end of nearly every function.',
      '**The stack pointer must be a multiple of 16**, always. The hardware checks it. Two registers have 16 bytes, so save them in pairs. `x29` is a good partner for `x30`; its use is the subject of a later lesson.',
      '**Keeping a value over a call.** The registers `x19` to `x28` survive calls, because every function that uses one restores it. This includes yours: save the old value on the stack first.',
      demo('mov x0, #6\nbl square_plus\nsvc #2                  // print 42', '// x0 = x0 * x0 + x0\nsquare_plus:\nstp x19, x30, [sp, #-16]!       // the caller may need its x19\nmov x19, x0             // keep the number\nbl square\nadd x0, x0, x19\nldp x19, x30, [sp], #16\nret\n\nsquare:\nmul x0, x0, x0\nret'),
      'For more registers, make room once, and store the other pairs at offsets:',
      { code: layout('stp x19, x30, [sp, #-32]!       // 32 bytes for four registers\nstp x20, x21, [sp, #16]\n// ... the function ...\nldp x20, x21, [sp, #16]\nldp x19, x30, [sp], #32\nret') },
      'A function that calls no other is a **leaf**. If `x0` to `x17` are enough for it, it needs no stack at all.',
    ], [
      '**Finding out who called.** When a program crashes, a debugger shows the chain of calls that led there. It finds the return addresses that the functions saved on the stack. This is also why some attacks try to overwrite them: whoever controls the saved `x30` decides where the program goes on.',
      demo('bl outer\nsvc #2                  // print 1', '// returns 1 if a call has changed x30\nouter:\nstp x29, x30, [sp, #-16]!\nbl inner\nldr x1, [sp, #8]        // the way back to the start\ncmp x1, x30             // inner was called from here\ncset x0, ne\nldp x29, x30, [sp], #16\nret\n\ninner:\nret'),
    ], [
      ['What happens if a function calls another without saving `x30`?', 'Its own `ret` jumps back to just after its `bl`, and does so forever.'],
      ['Why does the function save `x19` if it is going to overwrite it?', 'Its caller may keep something there and relies on finding it unchanged.'],
    ], [
      task({ id: 'sum-of-squares', title: 'Sum of squares', task: 'Return x0² + x1². Call the function `square` for both. It may change every register from `x0` to `x17`.', hint: 'Save `x19`, `x20` and `x30`. Keep `x1` in `x19` during the first call, and the first square in `x20` during the second.', call: 'sum_of_squares', doc: 'x0 = x0 * x0 + x1 * x1', sample: 'mov x0, #3\nmov x1, #4', body: 'stp x29, x30, [sp, #-32]!\nstp x19, x20, [sp, #16]\nmov x19, x1\nbl square\nmov x20, x0             // first square\nmov x0, x19\nbl square\nadd x0, x0, x20\nldp x19, x20, [sp, #16]\nldp x29, x30, [sp], #32\nret', extra: 'square:\nmul x0, x0, x0\nmov x1, #-1             // junk, as the rules allow\nmov x9, #-1\nmov x17, #-1\nret', needs: ['bl'], cases: [{ args: [3, 4], result: 25 }, { args: [0, 0], result: 0 }, { args: [-5, 12], result: 169 }] }),
      task({ id: 'print-list', title: 'Print a list', task: 'Print the `x1` doublewords at `x0`, each followed by a space. Use the function `print_number`, which may change every register from `x0` to `x17`. `x1` is at least 1.', hint: 'Keep the pointer in `x19` and the count in `x20`.', call: 'print_list', doc: 'print the x1 doublewords at x0', sample: 'ldr x0, =values\nmov x1, #3', then: '// nothing is returned', body: 'stp x29, x30, [sp, #-32]!\nstp x19, x20, [sp, #16]\nmov x19, x0\nmov x20, x1\n1:\nldr x0, [x19], #8\nbl print_number\nsubs x20, x20, #1\nb.ne 1b\nldp x19, x20, [sp, #16]\nldp x29, x30, [sp], #32\nret', extra: "// print x0 and a space\nprint_number:\nsvc #2\nmov x0, #' '\nsvc #1\nmov x1, #-1\nmov x9, #-1\nret\n\n.data\nvalues: .xword 4, 8, 15", needs: ['bl'], cases: [{ args: [[4, 8, 15], 3], output: '4 8 15 ' }, { args: [[-7], 1], output: '-7 ' }] }),
    ]),
    lesson('recursion', 'Recursion', 'Let a function call itself.', [
      'A function may call itself. Each call has its own place on the stack, so the values do not get mixed up. This suits problems that contain a smaller copy of themselves.',
      'n factorial is n × (n - 1) factorial, and 1 for n = 0. In assembly:',
      demo('mov x0, #5\nbl factorial\nsvc #2                  // print 120', '// x0 = 1 * 2 * ... * x0\nfactorial:\ncbz x0, 1f\nstp x19, x30, [sp, #-16]!\nmov x19, x0             // keep n\nsub x0, x0, #1\nbl factorial\nmul x0, x0, x19\nldp x19, x30, [sp], #16\nret\n1:\nmov x0, #1\nret'),
      'Open the Stack tab and step through it. Five blocks of 16 bytes pile up. Then the multiplications happen on the way back.',
      'Two things must be right: there is a case **without** a further call, and each call gets closer to it. Otherwise the stack grows until it runs out of memory.',
      'A loop is usually faster than recursion and needs no memory. Recursion is worth it if a function calls itself **more than once**, as for trees, or if it needs the results in reverse order.',
    ], [
      '**Folders in folders.** To add up the size of a folder, add the sizes of its files, and do the same for every folder in it. Programs walk through trees of any depth in this way. Here each record has a size and the addresses of up to two parts:',
      demo('ldr x0, =root\nbl total\nsvc #2                  // print 60', '// x0 = size of the tree at x0; 0 means no tree\ntotal:\ncbz x0, 1f\nstp x29, x30, [sp, #-32]!\nstp x19, x20, [sp, #16]\nmov x19, x0\nldr x20, [x19]          // its own size\nldr x0, [x19, #8]       // left part\nbl total\nadd x20, x20, x0\nldr x0, [x19, #16]      // right part\nbl total\nadd x0, x20, x0\nldp x19, x20, [sp, #16]\nldp x29, x30, [sp], #32\n1:\nret\n\n.data\nroot:  .xword 10, left, right\nleft:  .xword 20, 0, 0\nright: .xword 25, small, 0\nsmall: .xword 5, 0, 0'),
    ], [
      ['How much stack does `factorial` need for n = 1000?', '16000 bytes: 16 for each level. The simulator has 64 KB in total.'],
      ['Why can the case for 0 skip the stack?', 'It calls nothing and changes no register that must be kept, so there is nothing to save.'],
    ], [
      task({ id: 'fibonacci', title: 'Fibonacci', task: 'Return Fibonacci number `x0`: F(0) = 0, F(1) = 1, and F(n) = F(n - 1) + F(n - 2). Let the function call itself.', hint: 'If n is less than 2, return it as it is. Keep n in `x19` and the first result in `x20`.', call: 'fib', doc: 'x0 = Fibonacci number x0', sample: 'mov x0, #10', body: 'cmp x0, #2\nb.lo 1f\nstp x29, x30, [sp, #-32]!\nstp x19, x20, [sp, #16]\nmov x19, x0\nsub x0, x0, #1\nbl fib\nmov x20, x0\nsub x0, x19, #2\nbl fib\nadd x0, x0, x20\nldp x19, x20, [sp, #16]\nldp x29, x30, [sp], #32\n1:\nret', needs: ['bl'], cases: [{ args: [10], result: 55 }, { args: [0], result: 0 }, { args: [1], result: 1 }, { args: [2], result: 1 }, { args: [15], result: 610 }] }),
      task({ id: 'print-digits', title: 'Print a number yourself', task: 'Print the unsigned number `x0` in decimal, using only `svc #1`, which prints one character. Recursion puts the digits in the right order.', hint: 'Split off the last digit. If the quotient is not 0, print that first by calling yourself. Then print the digit you kept.', call: 'print_digits', doc: 'print the unsigned number x0', sample: 'mov x0, #40302', then: '// nothing is returned', body: "stp x19, x30, [sp, #-16]!\nmov x1, #10\nudiv x2, x0, x1\nmsub x19, x2, x1, x0    // last digit\nmov x0, x2\ncbz x0, 1f\nbl print_digits         // the digits before it\n1:\nadd x0, x19, #'0'\nsvc #1\nldp x19, x30, [sp], #16\nret", needs: ['bl'], cases: [{ args: [40302], output: '40302' }, { args: [0], output: '0' }, { args: [0xffffffffffffffffn], output: '18446744073709551615' }] }),
    ]),
  ] },
  { title: 'Technique', level: 'Beginner', lessons: [
    lesson('debugging', 'Finding mistakes', 'Hunt bugs with a method instead of guessing.', [
      'Every programmer makes mistakes. Good ones find them quickly, because they do not guess. They look.',
      { list: ['**Make it fail.** Find an input that gives a wrong result. The checks in this course show you one.', '**Say what you expect.** Before each step, say what the registers should hold after it.', '**Step until it differs.** The instruction where reality leaves your expectation is the bug, or very close to it.', '**Change one thing**, and check again.'] },
      'Under a failed check, "Step through this case" opens the simulator with exactly that input. Press Run: the program stops just before your function. Then press Step.',
      '**What the message tells you:**',
      { table: [['Message', 'Look for'], ['nothing is mapped at', 'a register that never got an address. `0x0bad…` is the junk that the checks put in unused registers'], ['read-only', 'a variable that is not in `.data`'], ['Stack alignment fault', '`sp` moved by something other than a multiple of 16'], ['ran past the end', 'a missing `ret` or a missing exit'], ['still running', 'a loop whose counter does not change, or a function that did not save `x30`']] },
      'These are the usual suspects in A64 code:',
      { list: ['`b.lt` where `b.lo` was meant, or the other way round.', 'A `w` register where the value has 64 bits, or `ldr w` for a signed number.', 'The wrong step or shift for the size of the elements.', 'A value kept in `x0` to `x17` over a call.', 'A path through a function that skips the `ldp` at the end.'] },
      demo('ldr x1, =x\nldr w0, [x1]            // x0 = 4294967291\nldrsw x0, [x1]          // x0 = -5\nsvc #2                  // print -5', '.data\nx: .word -5'),
    ], [
      '**Checks in the program.** You can let a program watch itself: test what must always be true, and stop if it is not. This finds a bug close to its cause. [[brk]] stops the simulator like a breakpoint, and under a debugger it does the same on real hardware.',
      { code: layout('// x1 must not be 0 here\ncbnz x1, 1f\nbrk #1\n1:\nudiv x0, x0, x1') },
    ], [
      ['A function works when you call it once, but the program hangs when another function calls it. What do you suspect?', 'The other function did not save `x30`.'],
      ['Why change only one thing at a time?', 'With two changes you do not know which one helped, or whether one of them did harm.'],
    ], [
      task({ id: 'hunt-larger', title: 'Bug hunt: the larger address', task: 'This function should return the larger of two **unsigned** numbers. It works for small ones. Find the mistake.', hint: 'Look at the failed case in hexadecimal. How does the condition read the top bit?', call: 'max_unsigned', doc: 'x0 = the larger of the unsigned numbers x0 and x1', sample: 'mov x0, #5\nmov x1, #9', begin: 'cmp x0, x1\ncsel x0, x0, x1, gt\nret', body: 'cmp x0, x1\ncsel x0, x0, x1, hi\nret', hex: true, cases: [{ args: [5, 9], result: 9 }, { args: [0x8000000000000000n, 1], result: 0x8000000000000000n }, { args: [1, -1], result: -1 }] }),
      task({ id: 'hunt-count', title: 'Bug hunt: count the negatives', task: 'This function should return how many of the `x1` signed **words** at `x0` are negative. It always returns 0. Find the mistake.', hint: 'Watch `x3` after the load of a negative number. What is in its upper half?', call: 'count_negative', doc: 'x0 = how many of the x1 signed words at x0 are negative', sample: 'ldr x0, =values\nmov x1, #4', begin: 'mov x2, #0\n1:\nldr w3, [x0], #4\ncmp x3, #0\ncinc x2, x2, lt\nsubs x1, x1, #1\nb.ne 1b\nmov x0, x2\nret', body: 'mov x2, #0\n1:\nldrsw x3, [x0], #4\ncmp x3, #0\ncinc x2, x2, lt\nsubs x1, x1, #1\nb.ne 1b\nmov x0, x2\nret', extra: '.data\nvalues: .word 1, -5, 0, -7', cases: [{ args: [{ words: [1, -5, 0, -7] }, 4], result: 2 }, { args: [{ words: [1, 2] }, 2], result: 0 }] }),
      task({ id: 'hunt-return', title: 'Bug hunt: no way back', task: 'This function should return x0 × 4 by calling `double` twice. It never ends. Find the mistake and repair it.', hint: 'Watch `x30` when `ret` runs for the second time. Then save it at the start and load it at the end.', call: 'times_four', doc: 'x0 = x0 * 4', sample: 'mov x0, #5', begin: 'bl double\nbl double\nret', body: 'stp x29, x30, [sp, #-16]!\nbl double\nbl double\nldp x29, x30, [sp], #16\nret', extra: 'double:\nadd x0, x0, x0\nret', needs: ['bl'], cases: [{ args: [5], result: 20 }, { args: [-1], result: -4 }] }),
    ]),
  ] },
]
