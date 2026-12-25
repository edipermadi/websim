import { demo, layout, lesson, task } from './frame'
import type { Lesson, Unit } from './types'

/** What the first units leave out of the integer instruction set. */
export const INTEGER_UNIT: Unit = { title: 'The rest of the integer set', lessons: [
  lesson('making-values', 'Making values and addresses', 'Build any constant or address, and know what each way costs.', [
    'You have used `ldr r0, =value` for large constants. It is a request to the assembler, not an instruction. This lesson shows the instructions behind it, and some relatives.',
    '**Two halves.** [[movw]] writes the low 16 bits of a register and clears the rest. [[movt]], "move top", writes the high 16 bits and keeps the low ones. Together they make any 32-bit value:',
    demo('movw r0, #0x5678        @ r0 = 0x00005678\nmovt r0, #0x1234        @ r0 = 0x12345678\nmovt r0, #0             @ r0 = 0x00005678\nsvc #0'),
    'The order matters, because `movw` clears the top half. The pair takes 8 bytes. `ldr r0, =value` takes 2 or 4 bytes for the load and 4 for the value, but it reads memory. Compilers for Cortex-M mostly choose the pair.',
    '**Patterns.** [[mvn]] writes the inverse of its operand, so it reaches constants such as `0xffffff00`. [[orn]] is "or not": it sets every bit that is **0** in the mask. It is to [[orr]] what [[bic]] is to [[and]].',
    demo('mvn r0, #0xff           @ r0 = 0xffffff00\nmovs r1, #0x12\norn r0, r1, #0xff       @ r0 = 0xffffff12\nsvc #0'),
    '**Addresses in the code.** [[adr]] computes the address of a label that is near, by adding a distance to `pc`. It needs no constant in memory. It works for tables placed in the code, not for `.data`, which is too far away.',
    demo('adr r1, squares\nldr r0, [r1, #12]       @ r0 = 9\nsvc #0\n\n.align 2\nsquares: .word 0, 1, 4, 9, 16'),
    '**Awkward constants.** `add r0, r1, #n` takes only constants of [[operand2|certain shapes]]. `addw` and `subw` take any value from 0 to 4095, and cannot set flags. The assembler picks them for you when you write `add` or `sub` without `s`.',
    demo('mov r1, #1000\naddw r0, r1, #2345      @ r0 = 3345\nsubw r0, r0, #345       @ r0 = 3000\nneg r0, r0              @ r0 = -3000\nsvc #0'),
    '`neg r0, r1` is another way to write `rsb r0, r1, #0`. Several names in the reference are such aliases: one instruction, two spellings.',
    '[[nop]] does nothing. It fills space, for example to align a loop, or gives a debugger a place to stop.',
  ], [
    ['What is in `r0` after `movt r0, #1`, if it was 5?', '`0x00010005`. The low half stays.'],
    ['Why can `adds r0, r1, #2345` fail when `add r0, r1, #2345` works?', 'The version for any constant up to 4095 is `addw`, and it has no form that sets the flags.'],
  ], [
    task({ id: 'new-top', title: 'A new upper half', task: 'Replace the upper 16 bits of `r0` by `0xcafe`. Keep the lower 16 bits.', hint: 'One instruction does it.', call: 'new_top', doc: 'upper half of r0 = 0xcafe', sample: 'ldr r0, =0x12345678', then: 'svc #4                  @ print r0 in hexadecimal', body: 'movt r0, #0xcafe\nbx lr', hex: true, bytes: 6, cases: [{ args: [0x12345678], result: 0xcafe5678 }, { args: [0], result: 0xcafe0000 }, { args: [0xffffffff], result: 0xcafeffff }] }),
    task({ id: 'month-days', title: 'Days in a month', task: '`r0` is a month, 1 to 12. Return its number of days in a normal year. The table of bytes stands in the code after your function.', hint: 'Get the table with `adr r1, days`. Month 1 is byte 0, so subtract 1 first.', call: 'month_days', doc: 'r0 = number of days in month r0', sample: 'movs r0, #4', body: 'adr r1, days\nsubs r0, r0, #1\nldrb r0, [r1, r0]\nbx lr', extra: '.align 2\ndays: .byte 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31\n.align 2', cases: [{ args: [4], result: 30 }, { args: [1], result: 31 }, { args: [2], result: 28 }, { args: [12], result: 31 }] }),
  ]),
  lesson('rotations', 'Rotations and the bit that falls out', 'Know all five shifts, and use the carry flag as a 33rd bit.', [
    'You know `lsl`, `lsr` and `asr`. Two more complete the set.',
    { table: [['Instruction', 'Name', 'What comes in'], ['[[lsl]]', 'logical shift left', 'zeros at the bottom'], ['[[lsr]]', 'logical shift right', 'zeros at the top'], ['[[asr]]', 'arithmetic shift right', 'copies of the sign'], ['[[ror]]', 'rotate right', 'the bits that fell out at the bottom'], ['[[rrx]]', 'rotate right with extend, by 1', 'the C flag']] },
    demo('ldr r1, =0x92345678\nlsl r0, r1, #8          @ r0 = 0x34567800\nlsr r0, r1, #8          @ r0 = 0x00923456\nasr r0, r1, #8          @ r0 = 0xff923456\nror r0, r1, #8          @ r0 = 0x78923456\nsvc #0'),
    'There is no rotate left. You do not need one: rotating left by n is the same as rotating right by 32 - n.',
    '**Distances in a register.** All but `rrx` also take the distance from a register. Only its lowest byte counts. A shift by 32 or more moves everything out: `lsl` and `lsr` give 0, and `asr` gives 0 or -1. This is a trap when you come from C, where such a shift is undefined.',
    '**The last bit out goes to C** if you write the `s` form. So `lsrs r0, r0, #1` followed by `bcs` jumps if the number was odd: one instruction halves and tests.',
    '**Shifting 64 bits.** `rrx` moves everything right by one place. The C flag enters at the top. After `lsrs` on the high half, that is exactly the bit that has to move over:',
    demo('movs r1, #3             @ high half\nmovs r0, #8             @ low half\nlsrs r1, r1, #1         @ r1 = 1\nrrx r0, r0              @ r0 = 0x80000004\nsvc #0'),
    'As with other shifts, `ror` and `rrx` also work on the last operand: `eor r0, r1, r2, ror #7`. Hash functions and ciphers such as SHA-256 consist largely of such instructions.',
  ], [
    ['What does `ror r0, r0, #16` do?', 'It swaps the two halfwords.'],
    ['How do you go from the high half to the low half when shifting 64 bits **left** by one?', '`adds r0, r0, r0` for the low half, then `adc r1, r1, r1`. The carry takes the bit across.'],
  ], [
    task({ id: 'rotate-left', title: 'Rotate left', task: 'Rotate `r0` left by `r1` places, 0 to 31.', hint: 'Compute 32 - `r1` with `rsb`, then use `ror`. A rotation by 32 changes nothing, which is right for 0.', call: 'rotate_left', doc: 'r0 = r0 rotated left by r1', sample: 'ldr r0, =0x12345678\nmovs r1, #8', then: 'svc #4                  @ print r0 in hexadecimal', body: 'rsb r1, r1, #32\nror r0, r0, r1\nbx lr', hex: true, cases: [{ args: [0x12345678, 8], result: 0x34567812 }, { args: [1, 31], result: 0x80000000 }, { args: [5, 0], result: 5 }, { args: [0x80000001, 1], result: 3 }] }),
    task({ id: 'halve64', title: 'Halve 64 bits', task: 'Shift the 64-bit unsigned number in `r0` (low) and `r1` (high) right by one place.', hint: 'High half first, with `lsrs`. Then `rrx`.', call: 'halve64', doc: 'r1:r0 = r1:r0 / 2', sample: 'movs r0, #0\nmovs r1, #1', then: 'svc #4                  @ print r0 in hexadecimal', body: 'lsrs r1, r1, #1\nrrx r0, r0\nbx lr', hex: true, cases: [{ args: [0, 1], result: 0x80000000, high: 0 }, { args: [7, 0], result: 3, high: 0 }, { args: [0xffffffff, 0xffffffff], result: 0xffffffff, high: 0x7fffffff }] }),
    task({ id: 'xorshift', title: 'Random numbers', task: 'The generator "xorshift" turns one number into the next: x = x EOR (x shifted left by 13), then x = x EOR (x shifted right by 17), then x = x EOR (x shifted left by 5). Do it to `r0`.', hint: 'Three instructions: each is an `eor` with a shifted last operand.', call: 'random', doc: 'r0 = the random number after r0', sample: 'movs r0, #1', body: 'eor r0, r0, r0, lsl #13\neor r0, r0, r0, lsr #17\neor r0, r0, r0, lsl #5\nbx lr', cases: [{ args: [1], result: 270369 }, { args: [270369], result: 67634689 }, { args: [0], result: 0 }] }),
  ]),
  lesson('more-tests', 'Every comparison and condition', 'Use the two remaining comparisons, all conditions, and tables of branches.', [
    'Four instructions exist only to set flags. Each works like a calculation whose result is thrown away.',
    { table: [['Instruction', 'Sets the flags of', 'Asks'], ['[[cmp]]', 'subtraction', 'is one larger?'], ['[[cmn]]', 'addition', 'is r0 equal to -n?'], ['[[tst]]', 'and', 'is any of these bits set?'], ['[[teq]]', 'eor', 'are they the same? Do they differ in sign?']] },
    '`cmp r0, #-5` has no encoding of its own. The assembler writes `cmn r0, #5`, which is the same question: is r0 + 5 zero? You will see it in disassembled code.',
    '[[teq]] compares for equality and leaves C and V alone. The N flag tells more: it is 1 if the top bits differ, which means that one number is negative and the other is not.',
    demo("mov r0, #-3\nmovs r1, #7\ncmn r0, #3              @ is r0 equal to -3?\nite eq\nmoveq r2, #1            @ r2 = 1\nmovne r2, #0\nteq r0, r1              @ different signs?\nite mi\nmovmi r3, #1            @ r3 = 1\nmovpl r3, #0\nsvc #0"),
    '**All conditions.** Each tests the flags in one way. The last bit of the condition number inverts it, which is why they come in pairs.',
    { table: [['Condition', 'True if', 'After `cmp`'], ['`eq`, `ne`', 'Z = 1, Z = 0', 'equal, not equal'], ['`hs` or `cs`, `lo` or `cc`', 'C = 1, C = 0', 'unsigned ≥, <'], ['`mi`, `pl`', 'N = 1, N = 0', 'the difference is negative, or not'], ['`vs`, `vc`', 'V = 1, V = 0', 'the subtraction overflowed, or not'], ['`hi`, `ls`', 'C = 1 and Z = 0, or not', 'unsigned >, ≤'], ['`ge`, `lt`', 'N = V, N ≠ V', 'signed ≥, <'], ['`gt`, `le`', 'Z = 0 and N = V, or not', 'signed >, ≤'], ['`al`', 'always', '']] },
    'Use `mi` and `pl` right after a calculation with `s`, to ask for its sign. After `cmp`, use `lt` and `ge` instead: they are still right when the subtraction overflows.',
    '**Jump if zero, or not.** You know [[cbz]]. Its twin `cbnz` jumps if the register is not 0. Both only jump forward, at most 126 bytes, and only for `r0` to `r7`. So neither can close a loop.',
    '**Tables of branches.** [[tbb]] reads a byte from a table and jumps ahead by twice that much. `tbh` does the same with halfwords, for larger distances. This is how compilers translate a `switch`.',
    demo("movs r0, #1             @ which case\ntbh [pc, r0, lsl #1]\ntable:\n.hword (zero - table) / 2\n.hword (one - table) / 2\nzero:\nmovs r0, #'z'\nb show\none:\nmovs r0, #'o'\nshow:\nsvc #1                  @ print o\nsvc #0"),
    'Check the range before you use a table, with `cmp r0, #count` and `bhs`. Otherwise a number that is too large jumps to a random place.',
  ], [
    ['Why is `bmi` after `cmp r0, r1` a poor test for r0 < r1?', 'For `0x80000000` and 1, the subtraction overflows to a positive number, so N is 0. `blt` also looks at V and gets it right.'],
    ['Which flags does `teq r0, r0` give?', 'Z = 1 and N = 0. C and V stay as they were.'],
  ], [
    task({ id: 'same-sign', title: 'The same sign?', task: 'Return 1 if `r0` and `r1` are both negative or both not negative, otherwise 0. Use one comparison and no branches.', hint: '`teq` sets N if the top bits differ. Then `ite pl`.', call: 'same_sign', doc: 'r0 = 1 if r0 and r1 have the same sign, else 0', sample: 'mov r0, #-4\nmov r1, #-9', body: 'teq r0, r1\nite pl\nmovpl r0, #1\nmovmi r0, #0\nbx lr', avoid: ['b', 'eor'], cases: [{ args: [-4, -9], result: 1 }, { args: [-4, 9], result: 0 }, { args: [0, 7], result: 1 }, { args: [0x80000000, 0x7fffffff], result: 0 }] }),
    task({ id: 'four-operations', title: 'A switch', task: 'Do what `r2` says with `r0` and `r1`: 0 adds, 1 subtracts, 2 multiplies, 3 divides (signed). For any other `r2`, return 0. Use `tbb` or `tbh`.', hint: 'Check the range first with `cmp r2, #3` and `bhi`. After `tbb [pc, r2]` comes the table: `.byte (plus - table) / 2` and so on.', call: 'operate', doc: 'r0 = r0 op r1, where r2 selects the operation', sample: 'movs r0, #20\nmovs r1, #4\nmovs r2, #3', body: 'cmp r2, #3\nbhi other\ntbb [pc, r2]\ntable:\n.byte (plus - table) / 2\n.byte (minus - table) / 2\n.byte (times - table) / 2\n.byte (over - table) / 2\nplus:\nadds r0, r0, r1\nbx lr\nminus:\nsubs r0, r0, r1\nbx lr\ntimes:\nmul r0, r0, r1\nbx lr\nover:\nsdiv r0, r0, r1\nbx lr\nother:\nmovs r0, #0\nbx lr', cases: [{ args: [20, 4, 3], result: 5 }, { args: [20, 4, 0], result: 24 }, { args: [20, 4, 1], result: 16 }, { args: [20, 4, 2], result: 80 }, { args: [20, 4, 4], result: 0 }, { args: [20, 4, -1], result: 0 }] }),
  ]),
  lesson('widening', 'Widening values and bit fields', 'Turn bytes, halfwords and bit fields into full numbers, and put them back.', [
    'A byte in a register may have old bits above it. Before you calculate with it, make it a full 32-bit number. **Zero extension** clears the upper bits. **Sign extension** copies the sign into them, so that a byte `0xff` becomes -1.',
    { table: [['', 'Byte', 'Halfword', 'Any field'], ['unsigned', '[[uxtb]]', '[[uxth]]', '[[ubfx]]'], ['signed', '[[sxtb]]', '[[sxth]]', '[[sbfx]]']] },
    demo('ldr r1, =0x1234f680\nuxtb r0, r1             @ r0 = 0x80\nsxtb r0, r1             @ r0 = -128\nuxth r0, r1             @ r0 = 0xf680\nsxth r0, r1             @ r0 = -2432\nuxtb r0, r1, ror #8     @ r0 = 0xf6\nsvc #0'),
    'The last line picks another byte: the register is first rotated right by 8, 16 or 24.',
    'When the value comes from memory, `ldrsb`, `ldrb`, `ldrsh` and `ldrh` extend while loading, for free. You need the instructions above after a calculation on small types, for example when a sum of bytes has to wrap at 256.',
    '**Bit fields.** The two field instructions take the lowest bit and the width. [[bfi]] works in the other direction: it copies the low bits of a register into the middle of another. [[bfc]] clears a field.',
    demo('ldr r1, =0x1234f680\nubfx r0, r1, #12, #4    @ r0 = 15\nsbfx r0, r1, #12, #4    @ r0 = -1\nmovs r2, #0x12\nmvn r0, #0\nbfi r0, r2, #4, #8      @ r0 = 0xfffff12f\nbfc r0, #0, #8          @ r0 = 0xfffff100\nsvc #0'),
    '`bfi` changes only the field and takes just the bits it needs. Without it you would write three instructions: clear, mask and combine. Hardware registers, file formats and network packets are full of such fields.',
  ], [
    ['r0 is `0x000001ff`. What do `uxtb` and `sxtb` give?', '255 and -1. Bit 8 is ignored by both.'],
    ['Which instruction does the same as `uxth r0, r1`?', '`ubfx r0, r1, #0, #16`. `uxth` has a 2-byte form, so it is shorter.'],
  ], [
    task({ id: 'pack-date', title: 'Pack a date', task: 'File systems on memory cards store a date in 16 bits: the day in bits 0 to 4, the month in bits 5 to 8 and the years since 1980 in bits 9 to 15. The day is in `r0`, the month in `r1` and the years in `r2`. Return the packed date.', hint: 'The day is already in place. Insert the other two with `bfi`.', call: 'pack_date', doc: 'r0 = packed date from day r0, month r1, year r2', sample: 'movs r0, #25\nmovs r1, #12\nmovs r2, #46', body: 'bfi r0, r1, #5, #4\nbfi r0, r2, #9, #7\nbx lr', cases: [{ args: [25, 12, 46], result: 23961 }, { args: [1, 1, 0], result: 33 }, { args: [31, 12, 127], result: 65439 }] }),
    task({ id: 'two-nibbles', title: 'Two small numbers', task: 'The low byte of `r0` holds two signed 4-bit numbers, -8 to 7 each. Return their sum. The upper bits of `r0` can hold anything.', hint: 'Use `sbfx` twice, with a width of 4.', call: 'add_nibbles', doc: 'r0 = sum of the two signed 4-bit numbers in r0', sample: 'movs r0, #0x7f', body: 'sbfx r1, r0, #4, #4\nsbfx r0, r0, #0, #4\nadds r0, r0, r1\nbx lr', cases: [{ args: [0x7f], result: 6 }, { args: [0x88], result: -16 }, { args: [0], result: 0 }, { args: [0xabcd1234], result: 7 }] }),
  ]),
  lesson('byte-order', 'Byte order', 'Read data that was stored the other way round.', [
    'A word takes four bytes in memory. ARM normally puts the lowest byte first, which is called **little-endian**. Network protocols, and many file formats such as PNG, put the highest byte first: **big-endian**. If you load such a value, its bytes come out reversed.',
    { table: [['Instruction', 'Does', '`0x11223344` becomes'], ['[[rev]]', 'reverses the four bytes', '`0x44332211`'], ['[[rev16]]', 'swaps the bytes in each halfword', '`0x22114433`'], ['[[revsh]]', 'swaps the bytes of the low halfword and extends its sign', '`0x00004433`'], ['[[rbit]]', 'reverses all 32 bits', '`0x22cc4488`']] },
    demo('ldr r1, =0x11223344\nrev r0, r1              @ r0 = 0x44332211\nrev16 r0, r1            @ r0 = 0x22114433\nrevsh r0, r1            @ r0 = 0x4433\nrbit r0, r1             @ r0 = 0x22cc4488\nmovs r1, #0xff\nrevsh r0, r1            @ r0 = -256\nsvc #0'),
    'To read a big-endian word, load it and use `rev`. To write one, use `rev` and store it. For halfwords, use `ldrh` and `rev16`, or `revsh` for signed ones.',
    'Byte order matters only between registers and memory. Inside a register there is no first byte, and shifts always mean the same thing.',
    '[[rbit]] is for formats that send the lowest bit first, for some checksums, and for finding the lowest 1 bit together with [[clz]].',
  ], [
    ['The bytes `12 34` lie in memory. What does `ldrh` give?', '`0x3412`: the first byte is the lowest.'],
    ['What do two `rev` in a row do?', 'Nothing. The second undoes the first.'],
  ], [
    task({ id: 'read-header', title: 'Read a header', task: '`r0` points to a network header. It starts with a 16-bit type, followed by a 32-bit length, both big-endian. Return the length.', hint: 'The length starts at offset 2. `ldr` can load from there, although it is not a multiple of 4.', call: 'read_length', doc: 'r0 = big-endian word at r0 + 2', sample: 'ldr r0, =header', body: 'ldr r0, [r0, #2]\nrev r0, r0\nbx lr', extra: '.data\nheader: .byte 0, 1, 0, 0, 0x12, 0x34', cases: [{ args: [{ bytes: [0, 1, 0, 0, 0x12, 0x34] }], result: 4660 }, { args: [{ bytes: [9, 9, 1, 2, 3, 4] }], result: 16909060 }] }),
    task({ id: 'mirror-byte', title: 'Mirror a byte', task: '`r0` is a byte, 0 to 255. Return it with its 8 bits in reverse order.', hint: '`rbit` moves the byte to the top of the register.', call: 'mirror', doc: 'r0 = the byte r0 with its bits reversed', sample: 'movs r0, #0xb0', then: 'svc #4                  @ print r0 in hexadecimal', body: 'rbit r0, r0\nlsrs r0, r0, #24\nbx lr', hex: true, cases: [{ args: [0xb0], result: 0x0d }, { args: [1], result: 0x80 }, { args: [0xff], result: 0xff }, { args: [0], result: 0 }] }),
  ]),
  lesson('long-multiply', 'Long products and fractions', 'Multiply without losing bits, and calculate with fixed-point numbers.', [
    'Two 32-bit numbers can have a 64-bit product. `mul` keeps only the low half. The long forms keep everything, in two registers. Here signed and unsigned differ, because the high half does.',
    { table: [['', 'Product', 'Product added to a 64-bit sum'], ['unsigned', '[[umull]]', '[[umlal]]'], ['signed', '[[smull]]', '[[smlal]]'], ['32 bits only', '[[mul]]', '[[mla]], or [[mls]] to subtract']] },
    'The operands come in this order: low half, high half, then the two factors.',
    demo('ldr r0, =-100000\nldr r1, =100000\nsmull r2, r3, r0, r1    @ r3 = -3\numull r2, r3, r0, r1    @ r3 = 99997\nsvc #0'),
    'The first result is right: -10,000,000,000 is -3 × 2³² + 2,884,901,888. For `umull`, r0 is not -100000 but 4,294,867,296.',
    '**Fixed-point numbers.** Without floating point, you can count in fractions: let the integer 65536 stand for 1. Then 1.5 is `0x18000`. This format has 16 bits before and 16 after the point, and is called Q16.16. Adding works as usual. After multiplying, the point has moved, so shift right by 16. The product needs 64 bits before that shift:',
    demo('ldr r0, =0x18000        @ 1.5\nldr r1, =0x24000        @ 2.25\nsmull r2, r3, r0, r1\nlsr r0, r2, #16\norr r0, r0, r3, lsl #16 @ r0 = 0x36000\nsvc #0'),
    'The result `0x36000` is 3.375. The two last instructions take the middle 32 bits out of the 64.',
    '**Signed division** with [[sdiv]] rounds toward zero, as in C. An arithmetic shift rounds down. For negative numbers that makes a difference:',
    demo('mov r1, #-7\nmovs r2, #2\nsdiv r0, r1, r2         @ r0 = -3\nasr r0, r1, #1          @ r0 = -4\nsvc #0'),
  ], [
    ['Why is there no signed `mul`?', 'The low 32 bits of the product are the same for signed and unsigned numbers.'],
    ['What is 0.25 in Q16.16?', '`0x4000`, which is 65536 / 4.'],
  ], [
    task({ id: 'dot64', title: 'A long dot product', task: '`r0` and `r1` point to arrays of `r2` signed words, at least one. Multiply them pairwise and return the sum of the products as a 64-bit number: low half in `r0`, high half in `r1`.', hint: 'Keep the sum in `r4` and `r5`, and use `smlal r4, r5, r3, r12`.', call: 'dot64', doc: 'r1:r0 = sum of products of the r2 words at r0 and r1', sample: 'ldr r0, =first\nldr r1, =second\nmovs r2, #3', body: 'push {r4, r5, r6, lr}\nmovs r4, #0\nmovs r5, #0\n1:\nldr r3, [r0], #4\nldr r12, [r1], #4\nsmlal r4, r5, r3, r12\nsubs r2, r2, #1\nbne 1b\nmov r0, r4\nmov r1, r5\npop {r4, r5, r6, pc}', extra: '.data\nfirst: .word 1, 2, 3\nsecond: .word 4, 5, 6', cases: [{ args: [[1, 2, 3], [4, 5, 6], 3], result: 32, high: 0 }, { args: [[100000, -100000], [100000, 100000], 2], result: 0, high: 0 }, { args: [[-100000], [100000], 1], result: -1410065408, high: -3 }] }),
    task({ id: 'fixed-multiply', title: 'Multiply fractions', task: '`r0` and `r1` are signed Q16.16 numbers. Return their product in the same format.', hint: '`smull`, then join the upper half of the low word with the lower half of the high word.', call: 'fixed_multiply', doc: 'r0 = r0 * r1 in Q16.16', sample: 'ldr r0, =0x18000\nldr r1, =0x24000', then: 'svc #4                  @ print r0 in hexadecimal', body: 'smull r2, r3, r0, r1\nlsr r0, r2, #16\norr r0, r0, r3, lsl #16\nbx lr', hex: true, cases: [{ args: [0x18000, 0x24000], result: 0x36000 }, { args: [-0x8000, 0x30000], result: -0x18000 }, { args: [0x640000, 0x640000], result: 0x27100000 }, { args: [0x10000, 0x12345678], result: 0x12345678 }] }),
  ]),
  lesson('every-load', 'Every load and store', 'See the whole family at once, with all its forms.', [
    'You have met the loads and stores one by one. This is the complete set for single values. Loads of small values must say how to fill the upper bits. Stores have nothing to fill, so there is only one of each.',
    { table: [['Size', 'Load', 'Load, signed', 'Store'], ['byte', '[[ldrb]]', '[[ldrsb]]', '[[strb]]'], ['halfword', '[[ldrh]]', '[[ldrsh]]', '[[strh]]'], ['word', '[[ldr]]', '', '[[str]]'], ['two words', '[[ldrd]]', '', '[[strd]]']] },
    'All of them take the same [[addressing|addressing modes]], except that `ldrd` and `strd` have no register offset:',
    { table: [['Form', 'Address used', 'Base register afterwards'], ['`[r1]`', 'r1', 'unchanged'], ['`[r1, #8]`, `[r1, #-8]`', 'r1 ± 8', 'unchanged'], ['`[r1, r2, lsl #2]`', 'r1 + 4 × r2; the shift is 0 to 3', 'unchanged'], ['`[r1, #8]!`', 'r1 + 8', 'r1 + 8'], ['`[r1], #8`', 'r1', 'r1 + 8'], ['`label`', 'near the code', '']] },
    demo('ldr r1, =values\nldrsh r0, [r1]          @ r0 = -2\nldrh r0, [r1]           @ r0 = 65534\nldrsh r0, [r1, #2]!     @ r0 = 300\nldr r0, [r1, #2]        @ r0 = 0x11223344\nmovs r2, #7\nstrh r2, [r1], #-2\nldr r0, [r1]            @ r0 = 0x0007fffe\nsvc #0\n\n.data\nvalues: .hword -2, 300\n.word 0x11223344'),
    '**Alignment.** `ldr`, `str` and the halfword forms work at any address, though a multiple of the size is faster. `ldrd`, `strd`, `ldm`, `stm`, `push` and `pop` need a multiple of 4, or the program faults.',
    '**Blocks.** [[ldm]] and [[stm]] go upward from the base. [[ldmdb]] and [[stmdb]] go downward: "decrement before". Each has a second name from its use as a stack, which you will meet in older code:',
    { table: [['Name', 'Also called', 'Note'], ['`ldmia`, `ldm`', '`ldmfd`', '`pop` is `ldmia sp!`'], ['`stmdb`', '`stmfd`', '`push` is `stmdb sp!`'], ['`stmia`, `stm`', '`stmea`', ''], ['`ldmdb`', '`ldmea`', '']] },
    demo('ldr r0, =end\nmovs r1, #1\nmovs r2, #2\nstmdb r0!, {r1, r2}     @ stores 1, then 2, below end\nldr r3, [r0]            @ r3 = 1\nadds r0, r0, #8\nldmdb r0, {r4, r5}      @ r5 = 2\nsvc #0\n\n.data\n.word 0, 0\nend:'),
    '**For operating systems.** The forms with a `t` at the end, [[ldrt]], `ldrbt`, `ldrht`, `ldrsbt`, `ldrsht`, `strt`, `strbt` and `strht`, access memory with the rights of a normal program, even when the system runs them. A kernel uses them on addresses it got from a program, so that it cannot be tricked into reading secrets.',
    '**Hints for the cache.** [[pld]] says that data will be read soon, `pldw` that it will be written, and `pli` that code will run. The processor may start to fetch it. They change no register and never fault. A Cortex-M3 or M4 has no data cache, so there they do nothing.',
  ], [
    ['Why is there no `strsb`?', 'A store writes just the 8 bits. There is nothing to extend.'],
    ['After `ldr r0, [r1], #4`, which address was read?', 'The old value of r1. The 4 is added afterwards.'],
  ], [
    task({ id: 'mix-channels', title: 'Mix two sounds', task: '`r1` and `r2` point to sounds: arrays of `r3` signed halfwords, at least one. Store the average of each pair, rounded down, in the array at `r0`.', hint: '`ldrsh` with a step of 2, `add`, `asr #1`, `strh`. You need one more register than `r12`: save `r4`, and `lr` with it.', call: 'mix', doc: 'average r3 halfwords at r1 and r2 into r0', sample: 'ldr r0, =target\nldr r1, =left\nldr r2, =right\nmovs r3, #2', then: 'ldr r1, =target\nldrsh r0, [r1, #2]\nsvc #2                  @ should print -150', body: 'push {r4, lr}\n1:\nldrsh r4, [r1], #2\nldrsh r12, [r2], #2\nadd r4, r4, r12\nasr r4, r4, #1\nstrh r4, [r0], #2\nsubs r3, r3, #1\nbne 1b\npop {r4, pc}', extra: '.data\nleft: .hword 100, -200\nright: .hword 300, -100\ntarget: .hword 0, 0', cases: [{ args: [{ halves: [0, 0] }, { halves: [100, -200] }, { halves: [300, -100] }, 2], after: { 0: { halves: [200, -150] } } }, { args: [{ halves: [0, 9] }, { halves: [-3] }, { halves: [0] }, 1], after: { 0: { halves: [-2, 9] } } }, { args: [{ halves: [0, 0, 0] }, { halves: [32767, -32768, 1] }, { halves: [32767, -32768, 2] }, 3], after: { 0: { halves: [32767, -32768, 1] } } }] }),
  ]),
] }

/** Follow the lesson on interrupts. */
export const SYSTEM_LESSONS: Lesson[] = [
  lesson('system-instructions', 'Special registers and system instructions', 'Read the flags as a number, switch interrupts off, and know the remaining small instructions.', [
    'Besides `r0` to `r15`, the CPU has [[special-registers|special registers]]. Ordinary instructions cannot touch them. [[mrs]] copies one into a normal register, and [[msr]] writes one.',
    { table: [['Register', 'Holds'], ['`apsr`', 'the flags N, Z, C, V, Q and GE'], ['`ipsr`', 'the number of the exception being handled, 0 for none'], ['`msp`, `psp`', 'the main and the process stack pointer'], ['`primask`', '1 stops all interrupts'], ['`basepri`', 'stops interrupts below a priority'], ['`faultmask`', '1 stops everything but the NMI'], ['`control`', 'which stack is used, and whether the code is privileged']] },
    demo('movs r1, #5\ncmp r1, #5\nmrs r0, apsr            @ r0 = 0x60000000\nmov r2, #0x80000000\nmsr apsr_nzcvq, r2      @ now only N is 1\nite mi\nmovmi r0, #1            @ r0 = 1\nmovpl r0, #0\nsvc #0'),
    'After the comparison, Z (bit 30) and C (bit 29) are set. `apsr_nzcvq` names the part of the register that is written.',
    '**Switching interrupts off.** The interrupts lesson warned about data shared with a handler. The simplest protection is to let no handler run for a moment. `cpsid i` sets `primask` and `cpsie i` clears it. With `f` in place of `i`, they do the same to `faultmask`; see [[cpsid]].',
    demo('cpsid i\nmrs r0, primask         @ r0 = 1\ncpsie i\nmrs r0, primask         @ r0 = 0\nsvc #0'),
    'A function should not simply end with `cpsie i`. Its caller may have switched interrupts off already, and would not expect them back. Save `primask` first and restore it at the end:',
    { code: layout('mrs r3, primask\ncpsid i\n@ ... change the shared data ...\nmsr primask, r3') },
    'Keep that part short. Nothing else can react meanwhile. In unprivileged code, writes to these registers are ignored.',
    '**Waiting.** [[wfi]] sleeps until an interrupt. [[wfe]] sleeps until an **event**, which an interrupt or another processor can cause. [[sev]] sends one. An event that comes early is remembered, so the next `wfe` does not sleep. `yield` tells the processor that this code is only waiting. [[dbg]] is a hint to a debugger.',
    demo("sev\nwfe                     @ does not sleep\nyield\nnop\ndbg #0\nmovs r0, #'k'\nsvc #1                  @ print k\nsvc #0"),
    '**Stopping on purpose.** Three instructions cause an exception:',
    { table: [['Instruction', 'Used for'], ['[[svc]]', 'asking the system for a service'], ['[[bkpt]]', 'stopping in the debugger. Without one, it is a fault'], ['[[udf]]', 'marking a place that must never be reached. It is guaranteed to be undefined on every ARM processor']] },
  ], [
    ['Why save `primask` rather than always end with `cpsie i`?', 'If the caller had interrupts off, they must stay off. Restoring the saved value is right in both cases.'],
    ['What does `mrs r0, ipsr` give in a SysTick handler?', '15, the number of SysTick.'],
  ], [
    task({ id: 'flag-number', title: 'The flags as a number', task: 'Compare `r0` with `r1` and return the four flags as a number: N is worth 8, Z 4, C 2 and V 1.', hint: 'The flags are bits 31 to 28 of `apsr`. Shift them down.', call: 'flags', doc: 'r0 = NZCV after cmp r0, r1', sample: 'movs r0, #5\nmovs r1, #5', body: 'cmp r0, r1\nmrs r0, apsr\nlsrs r0, r0, #28\nbx lr', cases: [{ args: [5, 5], result: 6 }, { args: [3, 5], result: 8 }, { args: [5, 3], result: 2 }, { args: [0x80000000, 1], result: 3 }] }),
    task({ id: 'protected-add', title: 'Add without being interrupted', task: 'Add `r1` to the word at `r0`, and return the new value. No interrupt may come in between, and `primask` must be as before when you return.', hint: 'Use the four-line pattern above.', call: 'protected_add', doc: 'word at r0 += r1; r0 = the new value', sample: 'ldr r0, =counter\nmovs r1, #2', body: 'mrs r3, primask\ncpsid i\nldr r2, [r0]\nadds r2, r2, r1\nstr r2, [r0]\nmsr primask, r3\nmov r0, r2\nbx lr', extra: '.data\ncounter: .word 40', cases: [{ args: [[40], 2], result: 42, after: { 0: [42] } }, { args: [[0], -1], result: -1, after: { 0: [-1] } }] }),
  ]),
  lesson('atomics', 'Sharing data safely', 'Change shared memory without losing updates, on one processor or several.', [
    'Adding 1 to a word in memory takes three steps: load, add, store. If something else changes the word in between, that change is lost. Switching interrupts off helps on a single processor, but not when another one uses the same memory.',
    '**Exclusive access** takes another approach: do it, and find out whether anyone interfered. [[ldrex]] loads a word and remembers the address. [[strex]] stores only if nothing happened since, and says so in a register: 0 means stored, 1 means not. If it failed, start again.',
    demo('ldr r1, =counter\nagain:\nldrex r0, [r1]          @ r0 = 41\nadds r0, r0, #1\nstrex r2, r0, [r1]      @ r2 = 0\ncmp r2, #0\nbne again\nldr r0, [r1]            @ r0 = 42\nsvc #0\n\n.data\ncounter: .word 41'),
    'An exception in between also makes the store fail. So this protects against interrupt handlers too, without ever delaying them.',
    'Keep the loop short, with no other memory access between the two. If you decide not to store, [[clrex]] gives up the claim:',
    demo('ldr r1, =counter\nldrex r0, [r1]\nclrex\nstrex r2, r0, [r1]      @ r2 = 1\nsvc #0\n\n.data\ncounter: .word 41'),
    { table: [['Size', 'Load', 'Store'], ['word', '`ldrex`', '`strex`'], ['byte', '`ldrexb`', '`strexb`'], ['halfword', '`ldrexh`', '`strexh`'], ['two words', '`ldrexd`', '`strexd`; ARMv7-A only']] },
    '**A lock** lets only one task at a time use something. It is a word that is 0 when free. To take it, change 0 to 1 exclusively. To release it, store 0.',
    '**Barriers.** For speed, a processor may let memory accesses finish in another order than written. One processor never notices this in its own data, but others can: they might see the lock as free before they see the data it protects.',
    { table: [['Instruction', 'Guarantees', 'Needed'], ['[[dmb]]', 'accesses before it are seen before those after it', 'after taking a lock and before releasing it'], ['`dsb`', 'accesses before it are complete', 'before `wfi`, or after changing system registers'], ['`isb`', 'later instructions are fetched anew', 'after changing how code runs, such as `control`']] },
    'The simulator runs one instruction after the other, so barriers do nothing here. On a real multi-core processor, a missing `dmb` causes rare errors that are very hard to find. [[exclusive|The reference]] has more.',
  ], [
    ['What does `strex` do if it fails?', 'It leaves memory alone and puts 1 in its first register.'],
    ['Why is `ldrex` with `strex` better than `cpsid i` for a counter?', 'Interrupts are never delayed, unprivileged code can do it, and it works with several processors.'],
  ], [
    task({ id: 'atomic-max', title: 'Keep the largest', task: 'If the signed `r1` is larger than the word at `r0`, store it there. Return the old value of the word. Use exclusive access.', hint: 'After `ldrex r2, [r0]`, compare. If there is nothing to store, use `clrex`.', call: 'atomic_max', doc: 'word at r0 = max(word, r1); r0 = the old word', sample: 'ldr r0, =highest\nmovs r1, #70', body: '1:\nldrex r2, [r0]\ncmp r1, r2\nble 2f\nstrex r3, r1, [r0]\ncmp r3, #0\nbne 1b\nb 3f\n2:\nclrex\n3:\nmov r0, r2\nbx lr', extra: '.data\nhighest: .word 50', cases: [{ args: [[50], 70], result: 50, after: { 0: [70] } }, { args: [[50], 20], result: 50, after: { 0: [50] } }, { args: [[-5], -2], result: -5, after: { 0: [-2] } }] }),
    task({ id: 'try-lock', title: 'Take a lock', task: '`r0` points to a lock. If it is 0, change it to 1 with exclusive access and return 1. If it is taken already, leave it alone and return 0.', hint: '`cbnz` leaves if the lock is taken. After success, add a `dmb`.', call: 'try_lock', doc: 'r0 = 1 if the lock at r0 was taken now, else 0', sample: 'ldr r0, =lock', body: 'movs r1, #1\n1:\nldrex r2, [r0]\ncbnz r2, 2f\nstrex r3, r1, [r0]\ncmp r3, #0\nbne 1b\ndmb\nmovs r0, #1\nbx lr\n2:\nclrex\nmovs r0, #0\nbx lr', extra: '.data\nlock: .word 0', cases: [{ args: [[0]], result: 1, after: { 0: [1] } }, { args: [[1]], result: 0, after: { 0: [1] } }] }),
  ]),
]
