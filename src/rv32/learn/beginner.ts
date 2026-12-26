import type { Unit } from '../../learn/types'
import { demo, layout, lesson, task, whole } from './frame'

const SPACE = "li a0, ' '\nli a7, 11\necall"
const LETTER = 'li a7, 11\necall                   # print a0 as a character'

export const BEGINNER: Unit[] = [
  { title: 'First steps', level: 'Beginner', lessons: [
    lesson('first-program', 'Your first program', 'Write, run and step through a program of a few instructions.', [
      'A CPU does one small thing at a time: add two numbers, copy a value, jump to another place. Each of these steps is an **instruction**. Assembly language is a way to write them down, one per line.',
      'The CPU works on **registers**: 32 places inside it that each hold one 32-bit number. Their names tell what they are used for by convention. For now you need `a0` to `a7`, and `t0` to `t6` for temporary values.',
      demo('li a0, 42               # put 42 in a0\nli a7, 1                # service 1: print a number\necall                   # print 42'),
      'Every line has the same shape. First comes the **mnemonic**, the name of the instruction. Then come its **operands**, with the destination first: `li a0, 42` puts 42 into `a0`. The name is short for load immediate, and an immediate is a constant in the instruction itself. Everything after `#` is a comment.',
      '[[ecall]] asks the system for a service. The number in `a7` selects which one. These are enough for a start:',
      { table: [['`a7`', 'Does'], ['1', 'prints the number in `a0`'], ['11', 'prints the character whose code is in `a0`'], ['34', 'prints `a0` in hexadecimal'], ['10', 'ends the program']] },
      '**Try it.** Open the program in the simulator and press Step instead of Run. After each step, look at the registers: the ones that changed are highlighted. Step back undoes a step. This is the best tool you have. Whenever a program surprises you, step through it.',
      'A character is also just a number. You can write `\'A\'` instead of looking up that its code is 65.',
    ], [
      '**A sign of life.** A new circuit board often has no screen. The first thing its program does is send a character or two over a cable. If they arrive, the processor, its clock and the cable all work:',
      demo("li a7, 11               # stays the same for both\nli a0, 'O'\necall                   # print O\nli a0, 'K'\necall                   # print K"),
    ], [
      ['What does `li t3, 7` do?', 'It puts the number 7 into register `t3`. Nothing else changes.'],
      ['Why does the program need the service with number 10?', 'The CPU never stops by itself. Without it, it would go on to whatever comes next in memory.'],
    ], [
      whole({ id: 'print-100', title: 'Print a number', task: 'Write a program that prints 100.', hint: 'It is the program above with another number.', begin: '# your code here\n\nli a7, 10\necall', body: 'li a0, 100\nli a7, 1\necall\nli a7, 10\necall', trials: [{ output: '100' }] }),
      whole({ id: 'print-hi', title: 'Say hi', task: 'Print the two letters `Hi`, using service 11 for each.', hint: "Put `'H'` in `a0` and 11 in `a7`, and use `ecall`. Then do the same with `'i'`.", begin: '# your code here\n\nli a7, 10\necall', body: "li a7, 11\nli a0, 'H'\necall\nli a0, 'i'\necall\nli a7, 10\necall", trials: [{ output: 'Hi' }] }),
    ]),
    lesson('arithmetic', 'Registers and arithmetic', 'Compute a formula step by step.', [
      'Arithmetic instructions take two inputs and a destination: `add a0, a1, a2` means a0 = a1 + a2.',
      { table: [['Instruction', 'Result'], ['`add a0, a1, a2`', 'a0 = a1 + a2'], ['`addi a0, a1, 5`', 'a0 = a1 + 5'], ['`addi a0, a1, -5`', 'a0 = a1 - 5; there is no `subi`'], ['`sub a0, a1, a2`', 'a0 = a1 - a2'], ['`mul a0, a1, a2`', 'a0 = a1 × a2; both must be registers'], ['`neg a0, a1`', 'a0 = -a1'], ['`mv a0, a1`', 'a0 = a1']] },
      'An `i` at the end stands for immediate: the last operand is a constant. It goes from -2048 to 2047.',
      'One instruction does one operation, so you break a formula into steps. This computes 6 × 7 + 8:',
      demo('li t0, 6\nli t1, 7\nmul a0, t0, t1          # a0 = 42\naddi a0, a0, 8\nli a7, 1\necall                   # print 50'),
      'The destination may be one of the inputs, as in `addi a0, a0, 8`. The old value is then gone. If you still need it, put the result in another register.',
      '**The register that is always 0.** `zero` reads as 0, and whatever you write to it is lost. RISC-V uses it to save instructions: `neg a0, a1` is really `sub a0, zero, a1`, and `mv a0, a1` is `addi a0, a1, 0`. The simulator shows these as you wrote them.',
      '**About the exercises.** From here on they give you a frame. The first lines set up an example and run your code with [[call]]. Your code starts at the label, a name with a colon, and [[ret]] goes back. The check runs it again with other numbers. Use only the registers whose names start with `a` or `t`. How calls work is the subject of a later unit.',
    ], [
      '**Reading a thermometer chip.** Many sensors do not give degrees, but a raw number. The data sheet says how to convert it, for example: multiply by 5, then subtract 400 to get tenths of a degree.',
      demo('li a0, 130              # the raw number\nli t0, 5\nmul a0, a0, t0          # a0 = 650\naddi a0, a0, -400       # a0 = 250\nli a7, 1\necall                   # print 250'),
      '250 tenths are 25.0 degrees.',
    ], [
      ['`a1` is 10 and `a2` is 3. What is in `a2` after `sub a2, a1, a2`?', '7. Both inputs are read before the destination is written.'],
      ['How do you compute 5 - `a0`?', 'In two steps: put 5 in a register with `li t0, 5`, then `sub a0, t0, a0`.'],
    ], [
      task({ id: 'perimeter', title: 'Around a rectangle', task: 'The width is in `a0` and the height in `a1`. Put the perimeter, 2 × (width + height), in `a0`.', hint: 'Add the two first. Then add the sum to itself.', call: 'perimeter', doc: 'a0 = 2 * (a0 + a1)', sample: 'li a0, 3\nli a1, 4', body: 'add a0, a0, a1\nadd a0, a0, a0\nret', cases: [{ args: [3, 4], result: 14 }, { args: [10, 0], result: 20 }, { args: [1000, 234], result: 2468 }] }),
      task({ id: 'formula', title: 'A formula', task: 'x is in `a0`. Compute x² + 3x + 1 in `a0`.', hint: 'You need x twice, so compute x² into `t0`. The 3 for `mul` must be in a register.', call: 'formula', doc: 'a0 = a0 * a0 + 3 * a0 + 1', sample: 'li a0, 5', body: 'mul t0, a0, a0          # x * x\nli t1, 3\nmul a0, a0, t1          # 3x\nadd a0, a0, t0\naddi a0, a0, 1\nret', cases: [{ args: [5], result: 41 }, { args: [0], result: 1 }, { args: [100], result: 10301 }, { args: [-2], result: -1 }] }),
    ]),
    lesson('numbers', 'Hexadecimal and negative numbers', 'Read hexadecimal, and see how one register can hold 4294967295 or -1.', [
      'A register is 32 **bits**, each 0 or 1. Long rows of bits are hard to read, so programmers write them in **hexadecimal**: one digit from 0 to f for every four bits. In `0x2f`, the `2` is `0010` and the `f` is `1111`, so the value is 2 × 16 + 15 = 47.',
      { table: [['Decimal', 'Hexadecimal', 'Binary'], ['5', '`0x5`', '`0b0101`'], ['10', '`0xa`', '`0b1010`'], ['15', '`0xf`', '`0b1111`'], ['16', '`0x10`', '`0b10000`'], ['255', '`0xff`', '`0b11111111`']] },
      '**Negative numbers.** Registers wrap around: one less than 0 is `0xffffffff`, all bits set. So that pattern can stand for -1. This is called two\'s complement. The top bit is 1 exactly for the negative numbers.',
      demo(`li a0, 0\naddi a0, a0, -1\nli a7, 1\necall                   # print -1\nmv t0, a0\n${SPACE}\nmv a0, t0\nli a7, 34\necall                   # print 0xffffffff`),
      'The register does not know which of the two you mean. Adding, subtracting and multiplying give the right bits either way. Only comparing, dividing, shifting right and widening need separate signed and unsigned instructions.',
      'To negate a number, invert all its bits and add 1. [[not]] inverts the bits, and [[neg]] does the whole job.',
      '**Large constants.** An instruction has 32 bits, and some of them must say what to do. So a 32-bit constant cannot fit inside one. [[li]] takes any constant all the same: for a large one, the assembler writes two instructions, [[lui]] for the upper 20 bits and [[addi]] for the rest. In the Machine code tab you can see both.',
      demo('li a0, 0x12345678       # becomes lui and addi\nli a7, 34\necall                   # print 0x12345678'),
    ], [
      '**Error codes.** Functions often return a useful number if they succeed and a negative one if they fail. Linux returns -2 for "file not found". In a debugger you see it as `0xfffffffe`, so it helps to recognise small negative numbers in hexadecimal.',
      demo('li a0, 1\nnot a0, a0              # a0 = -2\nli a7, 34\necall                   # print 0xfffffffe'),
      'Hexadecimal is also the usual way to write addresses and colours, because two digits are exactly one byte.',
    ], [
      ['What is `0x64` in decimal?', '100: 6 × 16 + 4.'],
      ['Which number is `0xfffffffe`, read as signed?', '-2. It is one less than `0xffffffff`, which is -1.'],
    ], [
      task({ id: 'orange', title: 'A big constant', task: 'Return the colour orange, `0x00ff8040`, in `a0`.', hint: 'One `li` is enough.', call: 'orange', doc: 'a0 = 0x00ff8040', sample: '', body: 'li a0, 0x00ff8040\nret', hex: true, cases: [{ args: [], result: 0xff8040 }] }),
      task({ id: 'negate', title: 'Negate by hand', task: 'Return the negative of `a0`, without `neg` or `sub`. Use the rule about inverting bits.', hint: '`not a0, a0`, then add 1.', call: 'negate', doc: 'a0 = -a0', sample: 'li a0, 9', body: 'not a0, a0\naddi a0, a0, 1\nret', avoid: ['neg', 'sub', 'mul'], cases: [{ args: [9], result: -9 }, { args: [-1], result: 1 }, { args: [0], result: 0 }, { args: [123456], result: -123456 }] }),
    ]),
    lesson('masks', 'Working on single bits', 'Set, clear, flip and pick out bits.', [
      'Bits often have separate meanings: one switches a motor on, another says a key is pressed. **Logical instructions** work on all 32 bits side by side.',
      { table: [['Instruction', 'Each result bit is 1 if', 'Used to'], ['[[and]], [[andi]]', 'both input bits are 1', 'keep some bits and clear the rest'], ['[[or]], [[ori]]', 'at least one is 1', 'set bits'], ['[[xor]], [[xori]]', 'exactly one is 1', 'flip bits'], ['[[not]]', 'the input bit is 0', 'invert a mask']] },
      'The second input is called a **mask**. Its 1 bits mark the places you care about. Bit 0 is the lowest and has the value 1, bit 1 has 2, bit 2 has 4, and so on. The mask for bit n is `1 << n`, a 1 moved n places to the left, and the assembler works it out for you.',
      { table: [['To', 'Write', 'Example with bit 5'], ['set bit n', '`ori a0, a0, 1 << n`', '`0x41` becomes `0x61`'], ['clear bit n', '`andi a0, a0, ~(1 << n)`', '`0x61` becomes `0x41`'], ['flip bit n', '`xori a0, a0, 1 << n`', '`0x41` becomes `0x61`, and back']] },
      demo(`li t0, 0x41             # 0100 0001\nori t0, t0, 1 << 5      # t0 = 0x61\nandi t0, t0, ~(1 << 0)  # t0 = 0x60\nmv a0, t0\nli a7, 34\necall                   # print 0x00000060`),
      'To **clear** a bit, you keep all the others. So the mask has a 0 at that bit and ones everywhere else. The sign `~` tells the assembler to invert it.',
      '**The constant is small.** Like that of `addi`, it goes from -2048 to 2047, so it reaches bits 0 to 10. Above that, put the mask in a register with [[li]]:',
      demo('li a0, 0x1234\nli t0, 1 << 15\nor a0, a0, t0           # set bit 15\nli a7, 34\necall                   # print 0x00009234'),
      'Do not set a bit by adding. If bit 5 is already 1, adding `0x20` clears it and carries into bit 6. `or` is right in both cases.',
      'Characters give a nice example. The code of a small letter is that of the capital plus `0x20`: `A` is `0x41` and `a` is `0x61`. So flipping bit 5 changes the case.',
    ], [
      '**Switching lamps.** On a microcontroller, each bit of a hardware register controls one pin. To switch one lamp without disturbing the others, you change a single bit. Here `t0` stands for the register, with a green lamp on bit 5 and a red one on bit 6:',
      demo('li t0, 0x03             # other pins in use\nori t0, t0, 1 << 5      # t0 = 0x23\nori t0, t0, 1 << 6      # t0 = 0x63\nandi t0, t0, ~(1 << 5)  # t0 = 0x43\nxori t0, t0, 1 << 6     # t0 = 0x03'),
      '`ori` switches on, `andi` off, and `xori` changes over, as for blinking. The two lowest bits never changed.',
    ], [
      ['Which mask selects bits 4 to 7?', '`0xf0`: `1111 0000` in binary.'],
      ['Why does `andi a0, a0, -4` clear bits 0 and 1?', '-4 is `0xfffffffc`: all ones except the two lowest bits.'],
      ['What does `xor a0, a0, a0` give?', '0, because no bit differs from itself.'],
    ], [
      task({ id: 'settings', title: 'Change some settings', task: 'In `a0`, set bit 3 and clear bits 0 and 1. Leave all other bits alone.', hint: 'Bit 3 has the value 8. Bits 0 and 1 together are 3. Use `ori`, and `andi` with `~3`.', call: 'settings', doc: 'set bit 3 of a0, clear bits 0 and 1', sample: 'li a0, 0x47', body: 'ori a0, a0, 8\nandi a0, a0, ~3\nret', hex: true, cases: [{ args: [0x47], result: 0x4c }, { args: [0], result: 8 }, { args: [0xffffffff], result: 0xfffffffc }, { args: [0x80000008], result: 0x80000008 }] }),
      task({ id: 'swap-case', title: 'Swap the case', task: '`a0` holds the code of a letter. Return the same letter in the other case.', hint: 'One `xori` is enough.', call: 'swap_case', doc: 'a0 = the letter in a0, in the other case', sample: "li a0, 'g'", then: LETTER, body: 'xori a0, a0, 0x20\nret', cases: [{ args: [103], result: 71 }, { args: [65], result: 97 }, { args: [122], result: 90 }] }),
    ]),
    lesson('shifts', 'Shifts and bit fields', 'Move bits, multiply by constants, and unpack values.', [
      'A **shift** moves all bits to the left or right. Moving left by one place doubles a number, just as adding a 0 at the end of a decimal number multiplies it by ten.',
      { table: [['By a constant', 'By a register', 'Effect'], ['[[slli]]', '[[sll]]', 'left; multiplies by 2 to the power n'], ['[[srli]]', '[[srl]]', 'right, filling with zeros; divides an unsigned number'], ['[[srai]]', '[[sra]]', 'right, filling with copies of the sign; for signed numbers']] },
      'The names are built from parts: shift, left or right, logical or arithmetic, immediate. Two shifts and an addition can replace a multiplication. This computes 5 × 9 as 4 × 9 + 9:',
      demo('li t0, 9\nslli a0, t0, 2          # a0 = 36\nadd a0, a0, t0\nli a7, 1\necall                   # print 45'),
      '**A bit number in a register.** In the last lesson, the assembler computed the mask `1 << n`. If n is known only when the program runs, make the mask yourself: put 1 in a register and shift it left by n.',
      demo('li t0, 6                # bit number\nli t1, 1\nsll t1, t1, t0          # t1 = 64\nor a0, zero, t1         # set the bit in an empty register\nli a7, 1\necall                   # print 64'),
      '**Bit fields.** Several small values are often packed into one register. A colour may be `0x00RRGGBB`: 8 bits each for red, green and blue. To unpack one, shift it down to bit 0 and clear the rest with `andi`:',
      demo('li t0, 0x00336699\nsrli a0, t0, 16\nandi a0, a0, 0xff       # a0 = 0x33'),
      'The mask must fit in `andi`. For wider fields, shift twice: `slli` pushes out everything above the field, and `srli` brings it down to bit 0. With `srai` in the second step, the field becomes a signed number.',
      demo('li t0, 0x12345678       # we want bits 4 to 19\nslli a0, t0, 12         # drop the 12 bits above\nsrli a0, a0, 16         # a0 = 0x4567'),
    ], [
      '**Unpacking a time.** Memory cards store the time of a file in 16 bits: 5 for the hour, 6 for the minute and 5 for the seconds divided by two:',
      demo('li t0, 0x6caf           # the packed time\nsrli a0, t0, 11         # a0 = 13\nsrli a1, t0, 5\nandi a1, a1, 0x3f       # a1 = 37\nandi a2, t0, 0x1f       # a2 = 15\nslli a2, a2, 1          # a2 = 30'),
      'The file was written at 13:37:30.',
    ], [
      ['`a0` is 3. What is it after `slli a0, a0, 4`?', '48: 3 × 16.'],
      ['Why is `srli` wrong for halving -8?', 'It moves a 0 into the sign bit and gives a huge positive number. `srai` keeps the sign and gives -4.'],
      ['What does `sll` do if the distance is 33?', 'It shifts by 1. Only the lowest five bits of the distance count.'],
    ], [
      task({ id: 'times-ten', title: 'Ten times, without multiplying', task: 'Return 10 × `a0` without a multiply instruction.', hint: '10 is 8 + 2. Make both parts with shifts and add them.', call: 'times_ten', doc: 'a0 = 10 * a0', sample: 'li a0, 7', body: 'slli t0, a0, 3          # 8x\nslli t1, a0, 1          # 2x\nadd a0, t0, t1\nret', avoid: ['mul'], cases: [{ args: [7], result: 70 }, { args: [0], result: 0 }, { args: [-3], result: -30 }, { args: [123456], result: 1234560 }] }),
      task({ id: 'green', title: 'How green?', task: '`a0` is a colour of the form `0x00RRGGBB`. Return its green part, 0 to 255.', hint: 'Green starts at bit 8 and is 8 bits wide.', call: 'green', doc: 'a0 = green part of the colour in a0', sample: 'li a0, 0x00336699', body: 'srli a0, a0, 8\nandi a0, a0, 0xff\nret', hex: true, cases: [{ args: [0x336699], result: 0x66 }, { args: [0xff00ff], result: 0 }, { args: [0xffffff], result: 0xff }, { args: [0x000180], result: 1 }] }),
      task({ id: 'set-bit', title: 'Set any bit', task: 'Set the bit of `a0` whose number, 0 to 31, is in `a1`. Leave all other bits alone.', hint: 'Make the mask in `t0`: start with 1 and shift it left by `a1`. Then use `or`.', call: 'set_bit', doc: 'set bit number a1 of a0', sample: 'li a0, 0x41\nli a1, 5', body: 'li t0, 1\nsll t0, t0, a1          # mask\nor a0, a0, t0\nret', hex: true, cases: [{ args: [0x41, 5], result: 0x61 }, { args: [0x61, 5], result: 0x61 }, { args: [0, 0], result: 1 }, { args: [1, 31], result: 0x80000001 }] }),
      task({ id: 'clear-bit', title: 'Clear any bit', task: 'Clear the bit of `a0` whose number, 0 to 31, is in `a1`. Leave all other bits alone.', hint: 'Make the same mask as for setting. Then invert it with `not`, and use `and`.', call: 'clear_bit', doc: 'clear bit number a1 of a0', sample: 'li a0, 0x61\nli a1, 5', body: 'li t0, 1\nsll t0, t0, a1          # mask\nnot t0, t0\nand a0, a0, t0\nret', hex: true, cases: [{ args: [0x61, 5], result: 0x41 }, { args: [0x41, 5], result: 0x41 }, { args: [0xffffffff, 0], result: 0xfffffffe }, { args: [0x80000001, 31], result: 1 }] }),
    ]),
  ] },
  { title: 'Decisions and loops', level: 'Beginner', lessons: [
    lesson('branches', 'Comparing and branching', 'Choose between two paths.', [
      'Normally the CPU runs one instruction after the other. A **jump** makes it continue somewhere else: `j done` goes on at the label `done`.',
      'A **branch** jumps only if a condition holds. It compares two registers itself, in one instruction:',
      demo('li a0, 12\nli a1, 30\nbge a0, a1, done        # if a0 >= a1, keep a0\nmv a0, a1               # otherwise take a1\ndone:\nli a7, 1\necall                   # print 30'),
      { table: [['Jump if', 'Signed', 'Unsigned'], ['a = b', '[[beq]]', '[[beq]]'], ['a ≠ b', '[[bne]]', '[[bne]]'], ['a < b', '[[blt]]', '[[bltu]]'], ['a ≥ b', '[[bge]]', '[[bgeu]]'], ['a > b', '[[bgt]]', '[[bgtu]]'], ['a ≤ b', '[[ble]]', '[[bleu]]']] },
      'Signed and unsigned differ because `0xffffffff` is either -1 or a very large number. Choosing the wrong one is a classic mistake.',
      'To compare with 0, there are short forms with one register: [[beqz]], [[bnez]], [[bltz]], [[bgez]], [[bgtz]] and [[blez]]. For any other constant, load it into a register first.',
      'Notice the shape: assembly often tests the opposite condition, in order to jump **over** the code that belongs to the `if`.',
      '**An if with an else** needs a jump at the end of the first part, so that it does not run into the second:',
      demo('li t0, 7\nandi t1, t0, 1          # the lowest bit: 1 if odd\nbeqz t1, even\nli a0, 100              # odd\nj show\neven:\nli a0, 200\nshow:\nli a7, 1\necall                   # print 100'),
      'If you know another CPU, you may be looking for **flags**. RISC-V has none. What a branch needs is in its two registers. [[comparing|The reference]] tells more.',
    ], [
      '**A thermostat.** The heater goes on when it is too cold. This runs again and again in the device. Here `a0` is the temperature and 1 means on:',
      demo('li a0, 17\nli t0, 20\nli a1, 0                # off\nbge a0, t0, 1f\nli a1, 1                # a1 = 1\n1:\nmv a0, a1\nli a7, 1\necall                   # print 1'),
      'The label `1:` is a **numeric label**. It can be used many times in a program. `1f` means the next one forward, and `1b` the last one before. They suit short jumps that need no name.',
    ], [
      ['`a0` is -1 and `a1` is 1. Does `bgtu a0, a1, x` jump?', 'Yes. Unsigned, -1 counts as 4294967295. `bgt` would not jump.'],
      ['What runs after a branch whose condition is false?', 'Simply the next instruction.'],
      ['How do you branch if `a0` is less than 10?', '`li t0, 10`, then `blt a0, t0, label`.'],
    ], [
      task({ id: 'smaller', title: 'The smaller one', task: 'Return the smaller of the signed numbers `a0` and `a1`.', hint: 'If `a0` is already the smaller one, jump over a `mv`.', call: 'smaller', doc: 'a0 = the smaller of a0 and a1', sample: 'li a0, 20\nli a1, 8', body: 'ble a0, a1, 1f\nmv a0, a1\n1:\nret', cases: [{ args: [20, 8], result: 8 }, { args: [8, 20], result: 8 }, { args: [-5, 3], result: -5 }, { args: [3, -5], result: -5 }, { args: [4, 4], result: 4 }] }),
      task({ id: 'sign', title: 'The sign of a number', task: 'Return 1 if `a0` is positive, -1 if it is negative and 0 if it is zero.', hint: 'There are three cases, so you need two branches: `beqz` and `bltz`.', call: 'sign', doc: 'a0 = 1, 0 or -1: the sign of a0', sample: 'li a0, -30', body: 'beqz a0, done\nbltz a0, negative\nli a0, 1\nret\nnegative:\nli a0, -1\ndone:\nret', cases: [{ args: [-30], result: -1 }, { args: [30], result: 1 }, { args: [0], result: 0 }, { args: [0x80000000], result: -1 }, { args: [0x7fffffff], result: 1 }] }),
    ]),
    lesson('loops', 'Loops', 'Repeat code, and get the number of rounds right.', [
      'A loop is a branch that goes backward. The simplest one counts down:',
      demo('li t0, 3\nagain:\nmv a0, t0\nli a7, 1\necall                   # print 321\naddi t0, t0, -1\nbnez t0, again          # until t0 is 0'),
      'This runs the body before it tests, so it always runs at least once. If the count may be 0, test before the first round:',
      { code: layout('beqz a1, done\nagain:\n# ... the body ...\naddi a1, a1, -1\nbnez a1, again\ndone:') },
      '**Counting up** needs the limit in a register, since a branch compares two registers:',
      demo('li t0, 0                # counter\nli t1, 5                # limit\nli a0, 0\n1:\nadd a0, a0, t0\naddi t0, t0, 1\nblt t0, t1, 1b          # 0 + 1 + 2 + 3 + 4\nli a7, 1\necall                   # print 10'),
      'Mistakes in loops are usually off by one. Before you run a loop, go through it on paper for 0, 1 and 2 rounds. In the simulator, put a breakpoint at the label by clicking left of the line number, then press Run repeatedly.',
    ], [
      '**Waiting.** A program for a small device often has to let some time pass, for example so that a blinking lamp can be seen. The simplest way is a loop that does nothing but count. If one round takes 2 cycles and the CPU does 16 million cycles per second, 8000 rounds take a millisecond.',
      demo('li t0, 8000\n1:\naddi t0, t0, -1\nbnez t0, 1b\nmv a0, t0               # a0 = 0'),
      'Real programs prefer a timer, so that the CPU can sleep or do something useful meanwhile.',
    ], [
      ['How often does a countdown loop run if the counter starts at 0?', '4294967296 times. 0 - 1 wraps to `0xffffffff`, which is not 0, so it keeps going.'],
      ['Why does the loop that counts up not need a test after the last round?', 'The branch at the end is the test. If it does not jump, the CPU goes on after the loop.'],
    ], [
      task({ id: 'sum-to', title: 'Add them up', task: 'Return 1 + 2 + … + `a0`. For 0, return 0. Use a loop.', hint: 'Keep the sum in `t0`, starting at 0. Add `a0`, then count it down.', call: 'sum_to', doc: 'a0 = 1 + 2 + ... + a0', sample: 'li a0, 10', body: 'li t0, 0\nbeqz a0, 2f\n1:\nadd t0, t0, a0\naddi a0, a0, -1\nbnez a0, 1b\n2:\nmv a0, t0\nret', cases: [{ args: [10], result: 55 }, { args: [1], result: 1 }, { args: [0], result: 0 }, { args: [1000], result: 500500 }] }),
      task({ id: 'power', title: 'Powers', task: 'Return `a0` to the power `a1`, by multiplying repeatedly. Anything to the power 0 is 1.', hint: 'Start the result at 1 in `t0` and multiply it by `a0` as often as `a1` says.', call: 'power', doc: 'a0 = a0 to the power a1', sample: 'li a0, 3\nli a1, 4', body: 'li t0, 1\nbeqz a1, 2f\n1:\nmul t0, t0, a0\naddi a1, a1, -1\nbnez a1, 1b\n2:\nmv a0, t0\nret', cases: [{ args: [3, 4], result: 81 }, { args: [2, 10], result: 1024 }, { args: [7, 1], result: 7 }, { args: [9, 0], result: 1 }, { args: [-2, 3], result: -8 }] }),
    ]),
    lesson('division', 'Division and remainders', 'Take numbers apart with division.', [
      'There are four instructions: two for the quotient, which drop the fraction, and two for what is left over.',
      { table: [['', 'Signed', 'Unsigned'], ['quotient', '[[div]]', '[[divu]]'], ['remainder', '[[rem]]', '[[remu]]']] },
      demo(`li t0, 47\nli t1, 10\ndivu a0, t0, t1\nli a7, 1\necall                   # print 4\n${SPACE}\nremu a0, t0, t1\nli a7, 1\necall                   # print 7`),
      'With negative numbers, the division rounds toward zero, and the remainder has the sign of the number you divide:',
      demo('li t0, -7\nli t1, 2\ndiv a0, t0, t1          # a0 = -3\nrem a1, t0, t1          # a1 = -1'),
      'Dividing by 10 splits off the last decimal digit. Repeat it until nothing is left, and you have all the digits, from right to left.',
      '**Dividing by 0** does not stop the program. The quotient is -1, which is all ones, and the remainder is the number itself. If 0 is possible, test for it with [[beqz]].',
      'Division is slow: many small CPUs need more than 30 cycles for it. To divide an unsigned number by a power of two, use [[srli]]. For the remainder by a power of two, use [[andi]]: `andi a0, a0, 7` is the remainder by 8.',
    ], [
      '**Hours, minutes, seconds.** Computers count time in plain seconds. To show it, divide by 60 twice. The remainders are the seconds and minutes:',
      demo('li a0, 7384             # seconds\nli t0, 60\nremu a3, a0, t0         # a3 = 4\ndivu a0, a0, t0         # a0 = 123\nremu a2, a0, t0         # a2 = 3\ndivu a1, a0, t0         # a1 = 2'),
      'That is 2:03:04.',
    ], [
      ['What are the quotient and the remainder of -20 divided by 6?', '-3 and -2: -3 × 6 is -18, and -2 is left.'],
      ['How do you test whether a number is even?', 'Look at bit 0: `andi t0, a0, 1`, then `beqz t0`.'],
    ], [
      task({ id: 'digit-sum', title: 'Sum of digits', task: 'Return the sum of the decimal digits of the unsigned number `a0`. For 472 that is 13.', hint: 'In a loop: add the remainder by 10 to the sum, and continue with the quotient until it is 0.', call: 'digit_sum', doc: 'a0 = sum of the decimal digits of a0', sample: 'li a0, 472', body: 'li t0, 0                # sum\nli t1, 10\n1:\nremu t2, a0, t1         # last digit\nadd t0, t0, t2\ndivu a0, a0, t1\nbnez a0, 1b\nmv a0, t0\nret', cases: [{ args: [472], result: 13 }, { args: [0], result: 0 }, { args: [1000000], result: 1 }, { args: [4294967295], result: 57 }] }),
      task({ id: 'gcd', title: 'Greatest common divisor', task: 'Return the greatest common divisor of the positive numbers `a0` and `a1`. Euclid\'s method: replace (a, b) by (b, a mod b) until b is 0. Then a is the answer.', hint: 'Compute the remainder into `t0`. Then move `a1` to `a0` and `t0` to `a1`.', call: 'gcd', doc: 'a0 = greatest common divisor of a0 and a1', sample: 'li a0, 48\nli a1, 18', body: '1:\nremu t0, a0, a1\nmv a0, a1\nmv a1, t0\nbnez a1, 1b\nret', cases: [{ args: [48, 18], result: 6 }, { args: [18, 48], result: 6 }, { args: [17, 5], result: 1 }, { args: [100, 100], result: 100 }, { args: [1000000, 35], result: 5 }] }),
    ]),
    lesson('answers', 'Answers as numbers', 'Turn a comparison into 0 or 1, and combine conditions without branches.', [
      'Often you do not want to jump, but to know: is it smaller, yes or no? [[slt]], "set if less than", gives the answer as a number: 1 for yes and 0 for no.',
      demo('li t0, 5\nli t1, 9\nslt a0, t0, t1          # a0 = 1\nslt a1, t1, t0          # a1 = 0\nslti a2, t0, 100        # a2 = 1'),
      { table: [['Question', 'Instruction'], ['a < b, signed or unsigned', '[[slt]], [[sltu]]'], ['a < constant', '[[slti]], [[sltiu]]'], ['a = 0, a ≠ 0', '[[seqz]], [[snez]]'], ['a < 0, a > 0', '[[sltz]], [[sgtz]]']] },
      '**The other comparisons** come from these. For a > b, swap the operands. For a ≥ b, ask for a < b and flip the answer with `xori` and 1. To compare for equality, subtract first and see whether the result is 0:',
      demo('li t0, 7\nli t1, 7\nsub a0, t0, t1\nseqz a0, a0             # a0 = 1\nslt a1, t0, t1\nxori a1, a1, 1          # a1 = 1'),
      '**Two conditions** combine with [[and]] and [[or]], since 0 and 1 are single bits. This often saves a branch, and branches are what makes code slow and hard to follow.',
      'You can also **calculate** with the answers. Adding the result of a comparison to a counter counts how often it was true.',
    ], [
      '**Is it a digit?** Programs that read text ask this all the time. The characters from `0` to `9` have neighbouring codes. After subtracting the code of `0`, a digit is less than 10. Everything below becomes a huge unsigned number, so one unsigned comparison is enough:',
      demo("li a0, '7'\naddi t0, a0, -'0'       # t0 = 7\nsltiu a0, t0, 10        # a0 = 1\nli t0, '+'\naddi t0, t0, -'0'       # t0 = -5\nsltiu a1, t0, 10        # a1 = 0"),
    ], [
      ['What does `sltu a0, zero, a1` tell?', 'Whether `a1` is not 0. Every other unsigned number is larger than 0. This is what [[snez]] stands for.'],
      ['`a0` and `a1` are 0 or 1. How do you get "exactly one of them"?', 'With `xor a0, a0, a1`.'],
    ], [
      task({ id: 'between', title: 'Is it between?', task: 'Return 1 if `a0` is at least `a1` and at most `a2` (signed), otherwise 0. Do it without branches.', hint: 'Find out whether it is too small, and whether it is too large. If neither is true, the answer is 1.', call: 'between', doc: 'a0 = 1 if a1 <= a0 <= a2, else 0', sample: 'li a0, 5\nli a1, 1\nli a2, 10', body: 'slt t0, a0, a1          # too small?\nslt t1, a2, a0          # too large?\nor a0, t0, t1\nxori a0, a0, 1          # neither\nret', avoid: ['beq', 'bne', 'blt', 'bge', 'bgt', 'beqz', 'j'], cases: [{ args: [5, 1, 10], result: 1 }, { args: [1, 1, 10], result: 1 }, { args: [10, 1, 10], result: 1 }, { args: [11, 1, 10], result: 0 }, { args: [-3, -5, -1], result: 1 }, { args: [-6, -5, 5], result: 0 }] }),
      task({ id: 'how-many-negative', title: 'How many are negative?', task: 'Return how many of the numbers `a0`, `a1` and `a2` are negative, without branches.', hint: '`sltz` gives 1 for a negative number. Add the three answers.', call: 'negatives', doc: 'a0 = how many of a0, a1 and a2 are negative', sample: 'li a0, -5\nli a1, 3\nli a2, -1', body: 'sltz a0, a0\nsltz a1, a1\nsltz a2, a2\nadd a0, a0, a1\nadd a0, a0, a2\nret', avoid: ['beq', 'bne', 'blt', 'bge', 'bgt', 'beqz', 'j'], cases: [{ args: [-5, 3, -1], result: 2 }, { args: [0, 0, 0], result: 0 }, { args: [-1, -2, 0x80000000], result: 3 }, { args: [1, 2, -3], result: 1 }] }),
    ]),
  ] },
  { title: 'Memory', level: 'Beginner', lessons: [
    lesson('memory', 'Loading and storing', 'Keep values in memory and change them there.', [
      'The registers are soon full. Everything else lives in **memory**, a long row of bytes, each with a number: its **address**. A 32-bit value, called a **word**, takes four bytes.',
      'RISC-V can only calculate in registers. To change something in memory, you load it, change it and store it back:',
      demo('la t0, counter          # the address\nlw a0, 0(t0)            # load the word there\naddi a0, a0, 1\nsw a0, 0(t0)            # store it back\nlw a0, 0(t0)\nli a7, 1\necall                   # print 42', '.data\ncounter: .word 41'),
      'The parentheses mean "the memory at this address". So `t0` holds where the value is, and `0(t0)` is the value. A register used like this is a **pointer**. Mixing up the two is the most common mistake of all.',
      'The number before the parentheses is an **offset** in bytes, from -2048 to 2047. It is added to the address: `4(t0)` is the next word after `0(t0)`.',
      demo('la t0, pair\nlw a0, 0(t0)            # a0 = 10\nlw a1, 4(t0)            # a1 = 20\nadd a0, a0, a1\nsw a0, 8(t0)\nlw a2, 8(t0)            # a2 = 30', '.data\npair: .word 10, 20\nsum:  .word 0'),
      'Note the direction of [[sw]]: the register comes first and is the source.',
      '`.data` switches from code to variables. `counter:` names a place, and `.word 41` puts a word there. [[la]], load address, puts the address of a label in a register.',
      'In the simulator, open the Memory tab and step through the program. The bytes of a word appear lowest first, so 42, or `0x0000002a`, shows as `2a 00 00 00`. This order is called little-endian.',
    ], [
      '**A high score.** Values that must outlive a function are kept in memory. A game compares each new score with the best one, and replaces it if it is higher:',
      demo('li a0, 1250             # the new score\nla t0, best\nlw t1, 0(t0)            # t1 = 990\nble a0, t1, 1f\nsw a0, 0(t0)\n1:\nlw a0, 0(t0)\nli a7, 1\necall                   # print 1250', '.data\nbest: .word 990'),
    ], [
      ['What is the difference between `la t0, counter` and `lw a0, 0(t0)`?', 'The first puts the address of `counter` in `t0`. The second loads the word that `t0` points to.'],
      ['Two words follow each other in memory. How far apart are their addresses?', '4, because a word is four bytes.'],
    ], [
      whole({ id: 'total', title: 'Price times quantity', task: 'Load the words `price` and `quantity`, multiply them, and store the product in `total`. The check tries other values.', hint: 'Load an address with `la`, then the value with `lw`. You need the address of all three.', trials: [{ words: { total: 84 } }, { set: { price: 250, quantity: 4 }, words: { total: 1000 } }, { set: { price: 99, quantity: 0 }, words: { total: 0 } }],
        begin: '# your code here\n\nli a7, 10\necall\n\n.data\nprice:    .word 12\nquantity: .word 7\ntotal:    .word 1', body: 'la t0, price\nlw a0, 0(t0)\nla t0, quantity\nlw a1, 0(t0)\nmul a0, a0, a1\nla t0, total\nsw a0, 0(t0)\nli a7, 10\necall\n\n.data\nprice:    .word 12\nquantity: .word 7\ntotal:    .word 1' }),
      task({ id: 'swap', title: 'Swap two words', task: '`a0` and `a1` are the addresses of two words. Exchange the words.', hint: 'Load both words into `t0` and `t1` before you store anything.', call: 'swap', doc: 'exchange the words at the addresses a0 and a1', sample: 'la a0, first\nla a1, second', then: 'la t0, first\nlw a0, 0(t0)\nli a7, 1\necall                   # should print 222', body: 'lw t0, 0(a0)\nlw t1, 0(a1)\nsw t1, 0(a0)\nsw t0, 0(a1)\nret', extra: '.data\nfirst:  .word 111\nsecond: .word 222', cases: [{ args: [[111], [222]], after: { 0: [222], 1: [111] } }, { args: [[-1], [0]], after: { 0: [0], 1: [-1] } }] }),
    ]),
    lesson('arrays', 'Arrays', 'Walk through many values with a pointer.', [
      'An **array** is a row of values of the same size. If the first word is at address A, the next ones are at A + 4, A + 8 and so on. Element i is at A + 4 × i.',
      '**With a pointer.** To visit all elements, load from the pointer and then move it on by 4:',
      demo('la t0, values\nli t1, 4                # how many\n1:\nlw a0, 0(t0)\nli a7, 1\necall                   # print 5678\naddi t0, t0, 4          # next element\naddi t1, t1, -1\nbnez t1, 1b', '.data\nvalues: .word 5, 6, 7, 8'),
      '**With an index.** To get one element by its number, calculate the address. A shift by 2 multiplies by 4:',
      demo('la t0, values\nli t1, 2                # index\nslli t1, t1, 2          # 8 bytes\nadd t0, t0, t1\nlw a0, 0(t0)\nli a7, 1\necall                   # print 7', '.data\nvalues: .word 5, 6, 7, 8'),
      'Loads have no form that adds an index, so this always takes three instructions. That is why loops usually move a pointer.',
      '**Where does it end?** The CPU does not know how long an array is. If you go too far, you read whatever comes next. So a function gets the number of elements along with the address.',
    ], [
      '**Smoothing a sensor.** Measurements jump around a little. Programs often take several and use the average:',
      demo('la t0, samples\nli t1, 4\nli a0, 0\n1:\nlw t2, 0(t0)\nadd a0, a0, t2\naddi t0, t0, 4\naddi t1, t1, -1\nbnez t1, 1b\nsrai a0, a0, 2          # divide by 4\nli a7, 1\necall                   # print 22', '.data\nsamples: .word 21, 23, 20, 24'),
      'Taking 4, 8 or 16 of them makes the division a simple shift.',
    ], [
      ['`t0` points to an array of words. How do you load element 3?', '`lw a0, 12(t0)`. If the index is a constant, the offset does the work.'],
      ['What happens if you add 1 instead of 4 to the pointer?', 'The next load is not at a multiple of 4, and the simulator stops with "misaligned".'],
    ], [
      task({ id: 'sum-array', title: 'Sum of an array', task: 'Return the sum of the `a1` words at the address in `a0`. There may be none.', hint: 'Keep the sum in `t0`. Leave the loop at once if `a1` is 0.', call: 'sum', doc: 'a0 = sum of the a1 words at a0', sample: 'la a0, values\nli a1, 4', body: 'li t0, 0\nbeqz a1, 2f\n1:\nlw t1, 0(a0)\nadd t0, t0, t1\naddi a0, a0, 4\naddi a1, a1, -1\nbnez a1, 1b\n2:\nmv a0, t0\nret', extra: '.data\nvalues: .word 10, 20, 30, 40', cases: [{ args: [[10, 20, 30, 40], 4], result: 100 }, { args: [[-5], 1], result: -5 }, { args: [[7, 7], 0], result: 0 }] }),
      task({ id: 'largest', title: 'The largest', task: 'Return the largest of the `a1` signed words at `a0`. There is at least one.', hint: 'Start with the first element as the largest so far. Replace it whenever you find a larger one.', call: 'largest', doc: 'a0 = largest of the a1 signed words at a0', sample: 'la a0, values\nli a1, 5', body: 'lw t0, 0(a0)            # largest so far\n1:\nlw t1, 0(a0)\nble t1, t0, 2f\nmv t0, t1\n2:\naddi a0, a0, 4\naddi a1, a1, -1\nbnez a1, 1b\nmv a0, t0\nret', extra: '.data\nvalues: .word 3, 17, -40, 8, 12', cases: [{ args: [[3, 17, -40, 8, 12], 5], result: 17 }, { args: [[-9, -2, -30], 3], result: -2 }, { args: [[5], 1], result: 5 }, { args: [[1, 2, 3], 3], result: 3 }] }),
    ]),
    lesson('strings', 'Text and bytes', 'Read and change text, one byte at a time.', [
      'Text is an array of bytes, one for each character of the English alphabet. A zero byte marks the end. `.asciz` writes text with that zero, and `.string` means the same.',
      '[[lbu]] loads one byte and clears the upper 24 bits of the register. [[sb]] stores the lowest byte. Since a character is one byte long, the pointer moves by 1:',
      demo('la t0, text\n1:\nlbu a0, 0(t0)\nbeqz a0, 2f             # the zero at the end\nli a7, 11\necall                   # print Hey!\naddi t0, t0, 1\nj 1b\n2:', '.data\ntext: .asciz "Hey!"'),
      'Service 4 does all this for you. It prints the string at the address in `a0`:',
      demo('la a0, text\nli a7, 4\necall                   # print Hey!', '.data\ntext: .asciz "Hey!"'),
      'In a string, `\\n` stands for a new line. It is one byte with the value 10.',
      '**Changing text** in place works as long as it does not get longer. This replaces the first letter:',
      demo("la a0, text\nli t0, 'J'\nsb t0, 0(a0)\nli a7, 4\necall                   # print Jello", '.data\ntext: .asciz "Hello"'),
    ], [
      '**Reading commands.** A device that is controlled over a cable receives text such as `L1`: a letter for the lamp and a digit for on or off. The program looks at single characters:',
      demo("la t0, command\nlbu t1, 0(t0)\nli t2, 'L'\nli a0, -1               # unknown command\nbne t1, t2, 1f\nlbu a0, 1(t0)\naddi a0, a0, -'0'       # a0 = 1\n1:\nli a7, 1\necall                   # print 1", '.data\ncommand: .asciz "L1"'),
    ], [
      ['How many bytes does `.asciz "cat"` take?', 'Four: three letters and the zero.'],
      ['Why does this need `lbu` and not `lw`?', '`lw` would load four characters at once, and only from addresses that are multiples of 4.'],
    ], [
      task({ id: 'length', title: 'How long is it?', task: 'Return the number of characters in the string at `a0`, without the zero at the end.', hint: 'Move a copy of the pointer until it finds the zero. The difference of the two pointers is the length.', call: 'length', doc: 'a0 = length of the string at a0', sample: 'la a0, text', body: 'mv t0, a0\n1:\nlbu t1, 0(t0)\nbeqz t1, 2f\naddi t0, t0, 1\nj 1b\n2:\nsub a0, t0, a0\nret', extra: '.data\ntext: .asciz "RISC-V"', cases: [{ args: ['RISC-V'], result: 6 }, { args: [''], result: 0 }, { args: ['a longer line of text'], result: 21 }] }),
      task({ id: 'upper', title: 'Capital letters', task: 'Turn all small letters of the string at `a0` into capitals. Leave all other characters alone.', hint: "A small letter is between `'a'` and `'z'`. Subtract 32 from it and store it back.", call: 'upper', doc: 'turn the string at a0 into capitals', sample: 'la a0, text', then: 'la a0, text\nli a7, 4\necall                   # should print RV32!', body: "li t1, 'a'\nli t2, 'z'\n1:\nlbu t0, 0(a0)\nbeqz t0, 3f\nbltu t0, t1, 2f\nbgtu t0, t2, 2f\naddi t0, t0, -32\nsb t0, 0(a0)\n2:\naddi a0, a0, 1\nj 1b\n3:\nret", extra: '.data\ntext: .asciz "rv32!"', cases: [{ args: ['Route 66, west'], after: { 0: 'ROUTE 66, WEST' } }, { args: ['{az}`'], after: { 0: '{AZ}`' } }, { args: [''], after: { 0: '' } }] }),
    ]),
    lesson('sizes', 'Bytes, halfwords and words', 'Choose the right load, and keep the sign of small numbers.', [
      'Memory can also hold numbers of 8 and 16 bits. This saves space in large arrays. A number of 16 bits is called a **halfword**.',
      { table: [['Size', 'Load signed', 'Load unsigned', 'Store', 'Directive'], ['byte', '[[lb]]', '[[lbu]]', '[[sb]]', '`.byte`'], ['halfword', '[[lh]]', '[[lhu]]', '[[sh]]', '`.half`'], ['word', '[[lw]]', '[[lw]]', '[[sw]]', '`.word`']] },
      'A register always has 32 bits, so the upper ones must come from somewhere. The unsigned loads fill them with zeros. The signed loads copy the sign bit into them. The same byte gives two different numbers:',
      demo('la t0, x\nlb a0, 0(t0)            # a0 = -2\nlbu a1, 0(t0)           # a1 = 254\nlh a2, 2(t0)            # a2 = -1000\nlhu a3, 2(t0)           # a3 = 64536', '.data\nx: .byte 0xfe, 0\n   .half -1000'),
      'Stores have no such choice. They write the low bits and ignore the rest.',
      '**Alignment.** A word belongs at an address that is a multiple of 4, and a halfword at a multiple of 2. This simulator stops at other addresses, and so do many small CPUs. After an odd number of bytes in `.data`, write `.balign 4` before the next word.',
      demo('la t0, value\nlw a0, 0(t0)            # a0 = 5', '.data\nname:  .asciz "ab"       # 3 bytes\n.balign 4                # skips one\nvalue: .word 5'),
      '**Byte order.** The lowest byte of a word has the lowest address. You notice this only if you store a word and load it back in pieces:',
      demo('la t0, x\nlbu a0, 0(t0)           # a0 = 0x78\nlbu a1, 3(t0)           # a1 = 0x12', '.data\nx: .word 0x12345678'),
    ], [
      '**Sound** on a computer is a long row of signed 16-bit samples. To make it quieter, load each with `lh`, shift it right with `srai`, and store it back with `sh`:',
      demo('la t0, samples\nli t1, 3\n1:\nlh t2, 0(t0)\nsrai t2, t2, 1          # half as loud\nsh t2, 0(t0)\naddi t0, t0, 2\naddi t1, t1, -1\nbnez t1, 1b\nlh a0, -4(t0)           # a0 = -400', '.data\nsamples: .half 1000, -800, 60'),
      'With `lhu`, the negative samples would turn into loud noise.',
    ], [
      ['A byte in memory is `0x80`. What do `lb` and `lbu` load?', '-128 and 128.'],
      ['By how much does a pointer to halfwords move?', 'By 2.'],
    ], [
      task({ id: 'sum-halves', title: 'Sum of halfwords', task: 'Return the sum of the `a1` signed halfwords at `a0`. There is at least one.', hint: 'It is the loop for words with another load and another step.', call: 'sum_halves', doc: 'a0 = sum of the a1 signed halfwords at a0', sample: 'la a0, values\nli a1, 3', body: 'li t0, 0\n1:\nlh t1, 0(a0)\nadd t0, t0, t1\naddi a0, a0, 2\naddi a1, a1, -1\nbnez a1, 1b\nmv a0, t0\nret', extra: '.data\nvalues: .half 1000, -300, 5', cases: [{ args: [{ halves: [1000, -300, 5] }, 3], result: 705 }, { args: [{ halves: [-1] }, 1], result: -1 }, { args: [{ halves: [32767, 32767, 2] }, 3], result: 65536 }] }),
      task({ id: 'join-bytes', title: 'A word at any address', task: 'Return the little-endian word at the address in `a0`, which may not be a multiple of 4. Load it byte by byte.', hint: 'Load the four bytes with `lbu`. Shift the second left by 8, the third by 16 and the fourth by 24. Join them with `or`.', call: 'load_word', doc: 'a0 = the word at a0, which need not be aligned', sample: 'la a0, data + 1', body: 'lbu t0, 0(a0)\nlbu t1, 1(a0)\nslli t1, t1, 8\nor t0, t0, t1\nlbu t1, 2(a0)\nslli t1, t1, 16\nor t0, t0, t1\nlbu t1, 3(a0)\nslli t1, t1, 24\nor a0, t0, t1\nret', extra: '.data\ndata: .byte 0, 0x78, 0x56, 0x34, 0x12', hex: true, avoid: ['lw'], cases: [{ args: [{ bytes: [0x78, 0x56, 0x34, 0x12] }], result: 0x12345678 }, { args: [{ bytes: [255, 0, 255, 255] }], result: 0xffff00ff }] }),
    ]),
  ] },
  { title: 'Functions', level: 'Beginner', lessons: [
    lesson('functions', 'Calling functions', 'Split a program into functions that follow the common rules.', [
      'You have been writing functions since the second lesson. Now to what makes them work. [[call]] jumps to a label, but first it puts the address of the next instruction in `ra`, the **return address**. [[ret]] jumps to the address in `ra`, back to the caller.',
      demo(`li a0, 7\ncall double\nli a7, 1\necall                   # print 14\n${SPACE}\nli a0, 50\ncall double\nli a7, 1\necall                   # print 100`, 'double:\nadd a0, a0, a0\nret'),
      'Step through it and watch `ra` and `pc`. The program counter `pc` holds the address of the current instruction. A jump is nothing but a change of `pc`.',
      'For functions by different people to work together, everyone follows [[calls|the same rules]]:',
      { table: [['Registers', 'In a call'], ['`a0` to `a7`', 'the first eight arguments; the result comes back in `a0`'], ['`a0` to `a7`, `t0` to `t6`', 'a function may change them freely'], ['`s0` to `s11`, `sp`', 'a function must leave them as they were']] },
      'The letters stand for argument, temporary and saved. So after a `call`, assume that all `a` and `t` registers hold junk, apart from the result, even if you can see that the function does not touch them today.',
      'A good comment above a function says what goes in, in which registers, and what comes out.',
    ], [
      '**One place to fix.** The conversion of the thermometer from the second lesson may be needed in many places. As a function, it exists only once. If the sensor is replaced, you change it here:',
      demo('li a0, 130\ncall to_tenths\nmv t0, a0               # t0 = 250\nli a0, 100\ncall to_tenths\nli a7, 1\necall                   # print 100', '# a0 = raw number, returns tenths of a degree\nto_tenths:\nli t1, 5\nmul a0, a0, t1\naddi a0, a0, -400\nret'),
      'Did you notice the mistake? The caller keeps a value in `t0` over the second call. It works only because `to_tenths` happens not to use `t0`. The next lesson shows how to do it properly.',
    ], [
      ['Where does execution continue after `ret`?', 'At the instruction after the `call` that called the function.'],
      ['You need a value again after a call. Is `t2` a good place for it?', 'No, the function may change it. Use one of `s0` to `s11`, or the stack, which is next.'],
    ], [
      task({ id: 'distance', title: 'How far apart?', task: 'Return the distance between the signed numbers `a0` and `a1`, which is never negative.', hint: 'Subtract. If the result is negative, negate it.', call: 'distance', doc: 'a0 = distance between a0 and a1', sample: 'li a0, 3\nli a1, 10', body: 'sub a0, a0, a1\nbgez a0, 1f\nneg a0, a0\n1:\nret', cases: [{ args: [3, 10], result: 7 }, { args: [10, 3], result: 7 }, { args: [-4, 4], result: 8 }, { args: [5, 5], result: 0 }] }),
      task({ id: 'middle', title: 'The middle one', task: 'Return the middle value of the three signed numbers in `a0`, `a1` and `a2`.', hint: 'Swap `a0` and `a1` if needed, so that a0 ≤ a1. If a2 is at least a1, the answer is a1. Otherwise it is the larger of a0 and a2.', call: 'middle', doc: 'a0 = middle value of a0, a1 and a2', sample: 'li a0, 9\nli a1, 2\nli a2, 5', body: 'ble a0, a1, 1f\nmv t0, a0               # swap a0 and a1\nmv a0, a1\nmv a1, t0\n1:\nbge a2, a1, 2f\nbge a0, a2, 3f          # a0 is the larger one\nmv a0, a2\nret\n2:\nmv a0, a1\n3:\nret', cases: [{ args: [9, 2, 5], result: 5 }, { args: [1, 2, 3], result: 2 }, { args: [3, 2, 1], result: 2 }, { args: [2, 3, 1], result: 2 }, { args: [1, 3, 2], result: 2 }, { args: [-1, -1, 4], result: -1 }] }),
    ]),
    lesson('stack', 'The stack', 'Save registers, and call functions from functions.', [
      'There is only one `ra`. If a function calls another, `call` overwrites it, and the first function can no longer return. It must save `ra` first.',
      'The place for this is the **stack**, an area of memory that grows downward. `sp`, the stack pointer, holds its lowest used address. Subtract from `sp` to make room, and add the same number to give it back:',
      demo('li a0, 3\ncall add_twice\nli a7, 1\necall                   # print 23', '# a0 = a0 + 20\nadd_twice:\naddi sp, sp, -16        # make room\nsw ra, 12(sp)           # save the return address\ncall add_ten\ncall add_ten\nlw ra, 12(sp)           # get it back\naddi sp, sp, 16         # give up the room\nret\n\nadd_ten:\naddi a0, a0, 10\nret'),
      'By convention, `sp` stays a multiple of 16. So make room for 16, 32 or 48 bytes, even if you need only four.',
      '**Keeping a value over a call.** The `s` registers survive calls, because every function that uses one restores it. This includes yours: save the old value on the stack first.',
      demo('li a0, 6\ncall square_plus\nli a7, 1\necall                   # print 42', '# a0 = a0 * a0 + a0\nsquare_plus:\naddi sp, sp, -16\nsw ra, 12(sp)\nsw s0, 8(sp)            # the caller may need its s0\nmv s0, a0               # keep the number\ncall square\nadd a0, a0, s0\nlw s0, 8(sp)\nlw ra, 12(sp)\naddi sp, sp, 16\nret\n\nsquare:\nmul a0, a0, a0\nret'),
      'The lines at the start and end of a function are its **prologue** and **epilogue**. They mirror each other. Copy this pattern: nearly every function that calls another looks like this.',
      'A function that calls no other is a **leaf**. If the `a` and `t` registers are enough for it, it needs no stack at all.',
    ], [
      '**Finding out who called.** When a program crashes, a debugger shows the chain of calls that led there. It finds the return addresses that the functions saved on the stack. This is also why some attacks try to overwrite them: whoever controls the saved `ra` decides where the program goes on.',
      demo('call outer\nli a7, 1\necall                   # print 1', '# returns 1 if the saved address is still in ra after a call\nouter:\naddi sp, sp, -16\nsw ra, 12(sp)\ncall inner\nlw t0, 12(sp)           # the way back to the start\nsub a0, t0, ra          # inner was called from here\nsnez a0, a0             # so the two differ\nmv ra, t0\naddi sp, sp, 16\nret\n\ninner:\nret'),
    ], [
      ['What happens if a function calls another without saving `ra`?', 'Its own `ret` jumps back to just after its `call`, and does so forever.'],
      ['Why does the function save `s0` if it is going to overwrite it?', 'Its caller may keep something there and relies on finding it unchanged.'],
    ], [
      task({ id: 'sum-of-squares', title: 'Sum of squares', task: 'Return a0² + a1². Call the function `square` for both. It may change every `a` and `t` register.', hint: 'Save `ra`, `s0` and `s1`. Keep `a1` in `s0` during the first call, and the first square in `s1` during the second.', call: 'sum_of_squares', doc: 'a0 = a0 * a0 + a1 * a1', sample: 'li a0, 3\nli a1, 4', body: 'addi sp, sp, -16\nsw ra, 12(sp)\nsw s0, 8(sp)\nsw s1, 4(sp)\nmv s0, a1\ncall square\nmv s1, a0               # first square\nmv a0, s0\ncall square\nadd a0, a0, s1\nlw s1, 4(sp)\nlw s0, 8(sp)\nlw ra, 12(sp)\naddi sp, sp, 16\nret', extra: 'square:\nmul a0, a0, a0\nli a1, -1               # junk, as the rules allow\nli t0, -1\nli t1, -1\nret', needs: ['call'], cases: [{ args: [3, 4], result: 25 }, { args: [0, 0], result: 0 }, { args: [-5, 12], result: 169 }] }),
      task({ id: 'print-list', title: 'Print a list', task: 'Print the `a1` words at `a0`, each followed by a space. Use the function `print_number`, which may change every `a` and `t` register. `a1` is at least 1.', hint: 'Keep the pointer in `s0` and the count in `s1`.', call: 'print_list', doc: 'print the a1 words at a0', sample: 'la a0, values\nli a1, 3', then: '# nothing is returned', body: 'addi sp, sp, -16\nsw ra, 12(sp)\nsw s0, 8(sp)\nsw s1, 4(sp)\nmv s0, a0\nmv s1, a1\n1:\nlw a0, 0(s0)\ncall print_number\naddi s0, s0, 4\naddi s1, s1, -1\nbnez s1, 1b\nlw s1, 4(sp)\nlw s0, 8(sp)\nlw ra, 12(sp)\naddi sp, sp, 16\nret', extra: "# print a0 and a space\nprint_number:\nli a7, 1\necall\nli a0, ' '\nli a7, 11\necall\nli a1, -1\nli t0, -1\nli t1, -1\nret\n\n.data\nvalues: .word 4, 8, 15", needs: ['call'], cases: [{ args: [[4, 8, 15], 3], output: '4 8 15 ' }, { args: [[-7], 1], output: '-7 ' }] }),
    ]),
    lesson('recursion', 'Recursion', 'Let a function call itself.', [
      'A function may call itself. Each call has its own place on the stack, so the values do not get mixed up. This suits problems that contain a smaller copy of themselves.',
      'n factorial is n × (n - 1) factorial, and 1 for n = 0. In assembly:',
      demo('li a0, 5\ncall factorial\nli a7, 1\necall                   # print 120', '# a0 = 1 * 2 * ... * a0\nfactorial:\nbeqz a0, 1f\naddi sp, sp, -16\nsw ra, 12(sp)\nsw a0, 8(sp)            # keep n\naddi a0, a0, -1\ncall factorial\nlw t0, 8(sp)            # n again\nmul a0, a0, t0\nlw ra, 12(sp)\naddi sp, sp, 16\nret\n1:\nli a0, 1\nret'),
      'Open the Stack tab and step through it. Five blocks of 16 bytes pile up, each with its own n. Then the multiplications happen on the way back.',
      'Two things must be right: there is a case **without** a further call, and each call gets closer to it. Otherwise the stack grows until it runs out of memory.',
      'Here the function saves `a0` itself on the stack, not an `s` register. Both work. Saving the value directly is shorter if you need it only once after the call.',
      'A loop is usually faster than recursion and needs no memory. Recursion is worth it if a function calls itself **more than once**, as for trees, or if it needs the results in reverse order.',
    ], [
      '**Folders in folders.** To add up the size of a folder, add the sizes of its files, and do the same for every folder in it. Programs walk through trees of any depth in this way. Here each record has a size and the addresses of up to two parts:',
      demo('la a0, root\ncall total\nli a7, 1\necall                   # print 60', '# a0 = size of the tree at a0; 0 means no tree\ntotal:\nbeqz a0, 1f\naddi sp, sp, -16\nsw ra, 12(sp)\nsw s0, 8(sp)\nsw s1, 4(sp)\nmv s0, a0\nlw a0, 4(s0)            # left part\ncall total\nmv s1, a0\nlw a0, 8(s0)            # right part\ncall total\nadd a0, a0, s1\nlw t0, 0(s0)            # its own size\nadd a0, a0, t0\nlw s1, 4(sp)\nlw s0, 8(sp)\nlw ra, 12(sp)\naddi sp, sp, 16\n1:\nret\n\n.data\nroot:  .word 10, left, right\nleft:  .word 20, 0, 0\nright: .word 25, small, 0\nsmall: .word 5, 0, 0'),
    ], [
      ['How much stack does `factorial` need for n = 1000?', '16000 bytes: 16 for each level. The simulator has 64 KB in total.'],
      ['Why can the case for 0 skip the prologue?', 'It calls nothing and changes no `s` register, so there is nothing to save.'],
    ], [
      task({ id: 'fibonacci', title: 'Fibonacci', task: 'Return Fibonacci number `a0`: F(0) = 0, F(1) = 1, and F(n) = F(n - 1) + F(n - 2). Let the function call itself.', hint: 'If n is less than 2, return it as it is. Keep n in `s0` and the first result in `s1`.', call: 'fib', doc: 'a0 = Fibonacci number a0', sample: 'li a0, 10', body: 'li t0, 2\nblt a0, t0, 1f\naddi sp, sp, -16\nsw ra, 12(sp)\nsw s0, 8(sp)\nsw s1, 4(sp)\nmv s0, a0\naddi a0, a0, -1\ncall fib\nmv s1, a0\naddi a0, s0, -2\ncall fib\nadd a0, a0, s1\nlw s1, 4(sp)\nlw s0, 8(sp)\nlw ra, 12(sp)\naddi sp, sp, 16\n1:\nret', needs: ['call'], cases: [{ args: [10], result: 55 }, { args: [0], result: 0 }, { args: [1], result: 1 }, { args: [2], result: 1 }, { args: [15], result: 610 }] }),
      task({ id: 'print-digits', title: 'Print a number yourself', task: 'Print the unsigned number `a0` in decimal, using only service 11, which prints one character. Recursion puts the digits in the right order.', hint: 'Split off the last digit. If the quotient is not 0, print that first by calling yourself. Then print the digit you kept.', call: 'print_digits', doc: 'print the unsigned number a0', sample: 'li a0, 40302', then: '# nothing is returned', body: "addi sp, sp, -16\nsw ra, 12(sp)\nsw s0, 8(sp)\nli t0, 10\nremu s0, a0, t0         # last digit\ndivu a0, a0, t0\nbeqz a0, 1f\ncall print_digits       # the digits before it\n1:\naddi a0, s0, '0'\nli a7, 11\necall\nlw s0, 8(sp)\nlw ra, 12(sp)\naddi sp, sp, 16\nret", needs: ['call'], cases: [{ args: [40302], output: '40302' }, { args: [0], output: '0' }, { args: [4294967295], output: '4294967295' }] }),
    ]),
  ] },
  { title: 'Technique', level: 'Beginner', lessons: [
    lesson('debugging', 'Finding mistakes', 'Hunt bugs with a method instead of guessing.', [
      'Every programmer makes mistakes. Good ones find them quickly, because they do not guess. They look.',
      { list: ['**Make it fail.** Find an input that gives a wrong result. The checks in this course show you one.', '**Say what you expect.** Before each step, say what the registers should hold after it.', '**Step until it differs.** The instruction where reality leaves your expectation is the bug, or very close to it.', '**Change one thing**, and check again.'] },
      'Under a failed check, "Step through this case" opens the simulator with exactly that input. Press Run: the program stops just before your function. Then press Step.',
      '**What the message tells you:**',
      { table: [['Message', 'Look for'], ['misaligned', 'a pointer that moved by the wrong amount, or a missing `.balign`'], ['nothing is mapped at', 'a register that never got an address. `0xbad0…` is the junk that the checks put in unused registers'], ['read-only', 'a variable that is not in `.data`'], ['ran past the end', 'a missing `ret` or a missing exit'], ['still running', 'a loop whose counter does not change, or a function that did not save `ra`']] },
      'These are the usual suspects in RISC-V code:',
      { list: ['`blt` where `bltu` was meant, or the other way round.', '`lb` where `lbu` was meant.', 'An offset or index in elements instead of bytes.', 'A value kept in a `t` or `a` register over a call.', 'A path through a function that skips the epilogue.'] },
      demo('la t0, x\nlb a0, 0(t0)            # a0 = -56\nlbu a0, 0(t0)           # a0 = 200\nli a7, 1\necall                   # print 200', '.data\nx: .byte 200'),
    ], [
      '**Checks in the program.** You can let a program watch itself: test what must always be true, and stop if it is not. This finds a bug close to its cause. [[ebreak]] stops the simulator like a breakpoint, and under a debugger it does the same on real hardware.',
      { code: layout('# a1 must not be 0 here\nbnez a1, 1f\nebreak\n1:\ndivu a0, a0, a1') },
    ], [
      ['A function works when you call it once, but the program hangs when another function calls it. What do you suspect?', 'The other function did not save `ra`.'],
      ['Why change only one thing at a time?', 'With two changes you do not know which one helped, or whether one of them did harm.'],
    ], [
      task({ id: 'hunt-larger', title: 'Bug hunt: the larger address', task: 'This function should return the larger of two **unsigned** numbers. It works for small ones. Find the mistake.', hint: 'Look at the failed case in hexadecimal. How does each branch read the top bit?', call: 'larger', doc: 'a0 = the larger of the unsigned numbers a0 and a1', sample: 'li a0, 5\nli a1, 9', begin: 'bge a0, a1, 1f\nmv a0, a1\n1:\nret', body: 'bgeu a0, a1, 1f\nmv a0, a1\n1:\nret', hex: true, cases: [{ args: [5, 9], result: 9 }, { args: [0x80000000, 1], result: 0x80000000 }, { args: [1, 0xffffffff], result: 0xffffffff }] }),
      task({ id: 'hunt-count', title: 'Bug hunt: count the zeros', task: 'This function should return how many of the `a1` words at `a0` are 0. It stops with an error. Find the mistake.', hint: 'Watch the address in `a0` in the second round.', call: 'count_zeros', doc: 'a0 = how many of the a1 words at a0 are 0', sample: 'la a0, values\nli a1, 4', begin: 'li t0, 0\n1:\nlw t1, 0(a0)\nbnez t1, 2f\naddi t0, t0, 1\n2:\naddi a0, a0, 1\naddi a1, a1, -1\nbnez a1, 1b\nmv a0, t0\nret', body: 'li t0, 0\n1:\nlw t1, 0(a0)\nbnez t1, 2f\naddi t0, t0, 1\n2:\naddi a0, a0, 4\naddi a1, a1, -1\nbnez a1, 1b\nmv a0, t0\nret', extra: '.data\nvalues: .word 0, 5, 0, 7', cases: [{ args: [[0, 5, 0, 7], 4], result: 2 }, { args: [[1, 2], 2], result: 0 }] }),
      task({ id: 'hunt-return', title: 'Bug hunt: no way back', task: 'This function should return a0 × 4 by calling `double` twice. It never ends. Find the mistake and repair it.', hint: 'Watch `ra` when `ret` runs for the second time. Then add a prologue and an epilogue.', call: 'times_four', doc: 'a0 = a0 * 4', sample: 'li a0, 5', begin: 'call double\ncall double\nret', body: 'addi sp, sp, -16\nsw ra, 12(sp)\ncall double\ncall double\nlw ra, 12(sp)\naddi sp, sp, 16\nret', extra: 'double:\nadd a0, a0, a0\nret', needs: ['call'], cases: [{ args: [5], result: 20 }, { args: [-1], result: -4 }] }),
    ]),
  ] },
]
