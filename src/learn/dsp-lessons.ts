import { demo, lesson, task } from './frame'
import type { Unit } from './types'

/** The DSP extension of the Cortex-M4, M7 and ARMv7-A. */
export const DSP_UNIT: Unit = { title: 'Several values at once (DSP)', level: 'Intermediate', lessons: [
  lesson('saturation', 'Saturation', 'Stop at the limit instead of wrapping around.', [
    'Normal arithmetic wraps: one more than the largest number is the smallest. In sound that is a loud crack, and in a picture a black dot in the brightest spot. **Saturating** arithmetic stops at the limit instead.',
    '[[ssat]] limits a signed number to a range given in bits. [[usat]] does it for an unsigned range, so negative numbers become 0. Both are on the Cortex-M3 too.',
    demo('mov r1, #300\nssat r0, #8, r1         @ r0 = 127\nusat r0, #8, r1         @ r0 = 255\nmov r1, #-5\nusat r0, #8, r1         @ r0 = 0\nssat r0, #8, r1         @ r0 = -5\nsvc #0'),
    '8 signed bits hold -128 to 127, and 8 unsigned bits hold 0 to 255. Both instructions can shift the number first, as in `ssat r0, #16, r1, asr #15`. That suits fixed-point products.',
    'The other instructions of this unit are the **DSP extension**, for digital signal processing. The Cortex-M4 and M7 have it, and so do ARMv7-A processors. In the simulator, using one selects a Cortex-M4. For GNU `as`, start the program with `.cpu cortex-m4`.',
    { table: [['Instruction', 'Result, limited to 32 signed bits'], ['`qadd r0, r1, r2`', 'r1 + r2'], ['`qsub r0, r1, r2`', 'r1 - r2'], ['`qdadd r0, r1, r2`', 'r1 + 2 × r2, where the doubling saturates too'], ['`qdsub r0, r1, r2`', 'r1 - 2 × r2'], ['`ssat16 r0, #8, r1`', 'both halfwords of r1, limited separately'], ['`usat16 r0, #8, r1`', 'the same for an unsigned range']] },
    demo('mvn r1, #0x80000000     @ r1 = 0x7fffffff\nmovs r2, #1\nadd r0, r1, r2          @ r0 = 0x80000000\nqadd r0, r1, r2         @ r0 = 0x7fffffff\nmvn r3, #1              @ r3 = -2\nqsub r0, r3, r1         @ r0 = 0x80000000\nqdadd r0, r2, r2        @ r0 = 3\nqdsub r0, r2, r2        @ r0 = -1\nldr r1, =0x012cfe00     @ 300 and -512\nssat16 r0, #8, r1       @ r0 = 0x007fff80\nusat16 r0, #8, r1       @ r0 = 0x00ff0000\nsvc #0'),
    '**The Q flag** records that something saturated. It is bit 27 of `apsr`. Unlike the other flags it stays set until you clear it, so you can check once after a long calculation. No condition tests it: read it with [[mrs]]. See [[dsp-state]].',
    demo('mov r1, #300\nssat r0, #8, r1\nssat r0, #8, r0         @ r0 = 127\nmrs r2, apsr\nubfx r2, r2, #27, #1    @ r2 = 1\nmovs r2, #0\nmsr apsr_nzcvq, r2      @ clears Q, and the other flags\nsvc #0'),
  ], [
    ['What is the range of `ssat` with `#16`?', '-32768 to 32767, a signed halfword.'],
    ['Why does `qdadd` double?', 'The product of two fractions in the format Q15 has its point one place too low. Doubling puts it right.'],
  ], [
    task({ id: 'clip-samples', title: 'Clip a sound', task: 'Limit each of the `r1` words at `r0`, at least one, to the range of a signed 16-bit number, in place.', hint: 'In the loop: `ldr`, `ssat` with `#16`, and `str` with a step of 4.', call: 'clip', doc: 'limit the r1 words at r0 to 16 bits', sample: 'ldr r0, =sound\nmovs r1, #3', then: 'ldr r1, =sound\nldr r0, [r1, #4]\nsvc #2                  @ should print 32767', body: '1:\nldr r2, [r0]\nssat r2, #16, r2\nstr r2, [r0], #4\nsubs r1, r1, #1\nbne 1b\nbx lr', extra: '.data\nsound: .word 100, 50000, -70000', cases: [{ args: [[100, 50000, -70000], 3], after: { 0: [100, 32767, -32768] } }, { args: [[-32768], 1], after: { 0: [-32768] } }] }),
    task({ id: 'pack-colour', title: 'Pack a colour', task: 'A picture filter has computed red in `r0`, green in `r1` and blue in `r2`. Each can be negative or above 255. Limit each to 0 to 255, and return the colour as `0x00RRGGBB`.', hint: 'Three `usat`, then combine with `orr` and a shifted operand.', call: 'pack_colour', doc: 'r0 = 0x00RRGGBB from r0, r1 and r2', sample: 'mov r0, #300\nmov r1, #-5\nmovs r2, #128', then: 'svc #4                  @ print r0 in hexadecimal', body: 'usat r0, #8, r0\nusat r1, #8, r1\nusat r2, #8, r2\norr r0, r1, r0, lsl #8\norr r0, r2, r0, lsl #8\nbx lr', hex: true, cases: [{ args: [300, -5, 128], result: 0xff0080 }, { args: [1, 2, 3], result: 0x010203 }, { args: [-1, 256, 255], result: 0x00ffff }] }),
  ]),
  lesson('packed-bytes', 'Four bytes in one register', 'Add, compare and select four bytes with one instruction.', [
    'A register holds 32 bits, but a pixel or a character needs only 8. **Packed** instructions treat a register as four separate bytes, called **lanes**. No carry goes from one lane to the next.',
    demo('ldr r1, =0x01ff1020\nldr r2, =0x01020304\nuadd8 r0, r1, r2        @ r0 = 0x02011324\nuqadd8 r0, r1, r2       @ r0 = 0x02ff1324\nuhadd8 r0, r1, r2       @ r0 = 0x01800912\nsvc #0'),
    'The second byte from the top shows the difference. `0xff` + `0x02` is `0x101`. `uadd8` wraps to `0x01`, `uqadd8` stops at `0xff`, and `uhadd8` halves the sum, giving `0x80`. Halving can never overflow, and it is an average.',
    'The names are built from parts. A prefix says how to treat the numbers, and the rest says what to do. All 36 combinations exist:',
    { table: [['', 'signed', 'signed, saturating', 'signed, halving', 'unsigned', 'unsigned, saturating', 'unsigned, halving'],
      ['add bytes', '`sadd8`', '`qadd8`', '`shadd8`', '`uadd8`', '`uqadd8`', '`uhadd8`'],
      ['subtract bytes', '`ssub8`', '`qsub8`', '`shsub8`', '`usub8`', '`uqsub8`', '`uhsub8`'],
      ['add halfwords', '`sadd16`', '`qadd16`', '`shadd16`', '`uadd16`', '`uqadd16`', '`uhadd16`'],
      ['subtract halfwords', '`ssub16`', '`qsub16`', '`shsub16`', '`usub16`', '`uqsub16`', '`uhsub16`'],
      ['add and subtract crosswise', '`sasx`', '`qasx`', '`shasx`', '`uasx`', '`uqasx`', '`uhasx`'],
      ['subtract and add crosswise', '`ssax`', '`qsax`', '`shsax`', '`usax`', '`uqsax`', '`uhsax`']] },
    'The next lesson covers the halfwords and the crosswise forms.',
    '**A flag for each lane.** Four lanes need four answers, so the plain signed and unsigned forms set four extra flags called GE. After `usub8 r3, r0, r1`, the GE flag of a lane is 1 if r0 was greater or equal there. [[sel]] then picks each byte from one of two registers: from the first where GE is 1, otherwise from the second. The two together give the larger byte in every lane, without a branch:',
    demo('ldr r0, =0x10ff2030\nldr r1, =0x20014020\nusub8 r3, r0, r1        @ compare four bytes\nsel r2, r0, r1          @ r2 = 0x20ff4030\nsvc #0'),
    '**Adding up differences.** [[usad8]] subtracts four pairs of bytes, makes each difference positive and adds the four. `usada8` also adds a running sum. This measures how much two pieces of a picture differ, which is the heart of video compression.',
    demo('ldr r0, =0x10ff2030\nldr r1, =0x20014020\nusad8 r2, r0, r1        @ r2 = 318\nusada8 r2, r0, r1, r2   @ r2 = 636\nsvc #0'),
  ], [
    ['Which instruction subtracts four unsigned bytes and stops at 0?', '`uqsub8`.'],
    ['How do you get the smaller bytes with `usub8` and `sel`?', 'Swap the last two operands of `sel`: `sel r2, r1, r0`.'],
  ], [
    task({ id: 'brighten', title: 'Brighten four pixels', task: '`r0` holds four pixels of one byte each. Add the byte in `r1` to each. A pixel that would go above 255 becomes 255.', hint: 'First copy the byte in `r1` into all four lanes: `orr r1, r1, r1, lsl #8`, then the same with 16.', call: 'brighten', doc: 'add r1 to the four bytes in r0, up to 255', sample: 'ldr r0, =0x10f08000\nmovs r1, #0x20', then: 'svc #4                  @ print r0 in hexadecimal', body: 'orr r1, r1, r1, lsl #8\norr r1, r1, r1, lsl #16\nuqadd8 r0, r0, r1\nbx lr', hex: true, cases: [{ args: [0x10f08000, 0x20], result: 0x30ffa020 }, { args: [0x01020304, 0], result: 0x01020304 }, { args: [0x01020304, 0xff], result: 0xffffffff }] }),
    task({ id: 'smaller-bytes', title: 'The smaller bytes', task: 'Return in each byte of `r0` the smaller of the unsigned bytes there in `r0` and `r1`.', hint: '`usub8`, then `sel` with the registers swapped.', call: 'smaller_bytes', doc: 'each byte of r0 = the smaller of r0 and r1', sample: 'ldr r0, =0x10ff2030\nldr r1, =0x20014020', then: 'svc #4                  @ print r0 in hexadecimal', body: 'usub8 r2, r0, r1\nsel r0, r1, r0\nbx lr', hex: true, cases: [{ args: [0x10ff2030, 0x20014020], result: 0x10012020 }, { args: [0, 0xffffffff], result: 0 }, { args: [0x80808080, 0x7f817f81], result: 0x7f807f80 }] }),
  ]),
  lesson('packed-halfwords', 'Pairs of halfwords', 'Pack, unpack and combine two 16-bit values.', [
    'Sound samples usually have 16 bits, so a register holds two: for example the left and the right channel, or two samples in a row. One `ldr` loads both.',
    '**Packing.** [[pkhbt]] takes the bottom half of the first register and the top half of the second, which can be shifted left. [[pkhtb]] takes the top half of the first and the bottom half of the second, which can be shifted right.',
    demo('movs r1, #3\nmovs r2, #5\npkhbt r0, r1, r2, lsl #16       @ r0 = 0x00050003\npkhtb r3, r0, r0, asr #16       @ r3 = 0x00050005\nsvc #0'),
    '**Unpacking bytes.** [[uxtb16]] turns bytes 0 and 2 into two halfwords. With `ror #8` it takes bytes 1 and 3. `sxtb16` extends the sign. Now there is room to calculate without overflow.',
    demo('ldr r1, =0x44332211\nuxtb16 r0, r1           @ r0 = 0x00330011\nuxtb16 r0, r1, ror #8   @ r0 = 0x00440022\nldr r1, =0x00fe0001\nsxtb16 r0, r1           @ r0 = 0xfffe0001\nsvc #0'),
    '**Extending and adding** in one step saves an instruction in many loops:',
    { table: [['Adds', 'signed', 'unsigned'], ['a byte', '[[sxtab]]', '[[uxtab]]'], ['a halfword', '`sxtah`', '`uxtah`'], ['two bytes to two halfwords', '`sxtab16`', '`uxtab16`']] },
    demo('movs r1, #100\nldr r2, =0x0003fffe\nsxtab r0, r1, r2        @ r0 = 98\nuxtab r0, r1, r2        @ r0 = 354\nsxtah r0, r1, r2, ror #16       @ r0 = 103\nldr r1, =0x00100020\nuxtab16 r0, r1, r2      @ r0 = 0x0013011e\nsvc #0'),
    '**Crosswise.** `sasx` swaps the halves of the second register, then adds the top halves and subtracts the bottom ones. `ssax` subtracts at the top and adds at the bottom. The use is complex numbers, with the real part at the bottom and the imaginary part at the top: `sasx` computes x + i × y.',
    demo('ldr r1, =0x00020001     @ x = 1 + 2i\nldr r2, =0x00040003     @ y = 3 + 4i\nsadd16 r0, r1, r2       @ r0 = 0x00060004\nssub16 r0, r1, r2       @ r0 = 0xfffefffe\nsasx r0, r1, r2         @ r0 = 0x0005fffd\nssax r0, r1, r2         @ r0 = 0xffff0005\nsvc #0'),
    'The first two are the ordinary sum 4 + 6i and difference -2 - 2i. `sasx` gives -3 + 5i: i × y is -4 + 3i, and 1 + 2i is added. `ssax` gives x - i × y = 5 - i.',
  ], [
    ['Which instruction averages two stereo samples, left with left and right with right?', '`shadd16`: add the signed halfwords and halve.'],
    ['How do you swap the halves of a register?', '`ror r0, r0, #16`.'],
  ], [
    task({ id: 'to-stereo', title: 'One sound, two channels', task: 'The left sample is the low halfword of `r0`, and the right one the low halfword of `r1`. The upper halves hold anything. Return both in one register, with the left sample at the bottom.', hint: 'One `pkhbt` with a shift.', call: 'to_stereo', doc: 'r0 = right sample r1 at the top, left r0 below', sample: 'ldr r0, =0xffffff38\nmovs r1, #100', then: 'svc #4                  @ print r0 in hexadecimal', body: 'pkhbt r0, r0, r1, lsl #16\nbx lr', hex: true, cases: [{ args: [0xffffff38, 100], result: 0x0064ff38 }, { args: [0x12345678, 0xabcdef01], result: 0xef015678 }] }),
    task({ id: 'sum-four-bytes', title: 'Add four signed bytes', task: 'Return the sum of the four signed bytes in `r0`, without a branch and in at most five instructions besides `bx lr`.', hint: 'Unpack with `sxtb16`, once plain and once with `ror #8`. Add the pairs with `sadd16`. Then add the two halves: `sxth` and `add` with `asr #16`.', call: 'sum_bytes', doc: 'r0 = sum of the four signed bytes in r0', sample: 'ldr r0, =0x01020304', body: 'sxtb16 r1, r0\nsxtb16 r0, r0, ror #8\nsadd16 r0, r0, r1\nsxth r1, r0\nadd r0, r1, r0, asr #16\nbx lr', bytes: 20, cases: [{ args: [0x01020304], result: 10 }, { args: [0xffffffff], result: -4 }, { args: [0x80808080], result: -512 }, { args: [0x7f7f7f7f], result: 508 }] }),
  ]),
  lesson('halfword-multiply', 'Multiplying halfwords', 'Choose the halves to multiply, and scale samples by a fraction.', [
    'With two samples in a register, you want to multiply one half without first unpacking it. The names say which halves: `b` for bottom and `t` for top, first for the first factor and then for the second.',
    demo('ldr r1, =0x00030002     @ 3 and 2\nldr r2, =0x00050004     @ 5 and 4\nsmulbb r0, r1, r2       @ r0 = 8\nsmulbt r0, r1, r2       @ r0 = 10\nsmultb r0, r1, r2       @ r0 = 12\nsmultt r0, r1, r2       @ r0 = 15\nmovs r3, #100\nsmlatt r0, r1, r2, r3   @ r0 = 115\nsvc #0'),
    'The product of two halfwords always fits in a word. The other families add it to something, or multiply a whole word:',
    { table: [['Family', 'Computes', 'All forms'], ['[[smulbb]]', 'half × half', '`smulbb` `smulbt` `smultb` `smultt`'], ['[[smlabb]]', 'half × half + word', '`smlabb` `smlabt` `smlatb` `smlatt`'], ['[[smlalbb]]', 'half × half + 64-bit sum', '`smlalbb` `smlalbt` `smlaltb` `smlaltt`'], ['[[smulwb]]', 'upper 32 of the 48 bits of word × half', '`smulwb` `smulwt`'], ['[[smlawb]]', 'the same + word', '`smlawb` `smlawt`']] },
    '**Fractions in 16 bits.** Sound programs count from -1 to nearly 1, with 32768 standing for 1. The format is called Q15. Multiply, then shift right by 15. Half the volume is a factor of `0x4000`:',
    demo('ldr r1, =1000\nldr r2, =0x4000         @ 0.5\nsmulbb r0, r1, r2\nasr r0, r0, #15         @ r0 = 500\nldr r1, =1000000\nsmulwb r0, r1, r2       @ r0 = 250000\nsmlawb r0, r1, r2, r0   @ r0 = 500000\nsvc #0'),
    '`smulwb` drops 16 bits, not 15, so 0.5 becomes a quarter. Either double the result, or see the factor as Q16.',
    'If adding overflows a word, the `smla` forms wrap and set the Q flag. For long sums, use the forms with a 64-bit sum:',
    demo('movs r0, #0             @ low half\nmovs r1, #0             @ high half\nldr r2, =0x80007fff\nsmlaltt r0, r1, r2, r2  @ r0 = 0x40000000\nsmlaltb r0, r1, r2, r2  @ r0 = 0x8000\nsvc #0'),
  ], [
    ['Which form multiplies the top half of r1 by the bottom half of r2?', '`smultb r0, r1, r2`.'],
    ['What is `0x2000` in Q15?', '0.25: 8192 / 32768.'],
  ], [
    task({ id: 'volume', title: 'Turn the volume down', task: '`r0` points to `r1` samples, signed halfwords, at least one. Multiply each by the Q15 factor in `r2`, in place. Round down.', hint: '`ldrsh`, `smulbb`, `asr #15`, and `strh` with a step of 2.', call: 'volume', doc: 'scale the r1 halfwords at r0 by r2 in Q15', sample: 'ldr r0, =sound\nmovs r1, #2\nldr r2, =0x4000', then: 'ldr r1, =sound\nldrsh r0, [r1, #2]\nsvc #2                  @ should print -500', body: '1:\nldrsh r3, [r0]\nsmulbb r3, r3, r2\nasr r3, r3, #15\nstrh r3, [r0], #2\nsubs r1, r1, #1\nbne 1b\nbx lr', extra: '.data\nsound: .hword 1000, -1000', cases: [{ args: [{ halves: [1000, -1000, 32767] }, 3, 0x4000], after: { 0: { halves: [500, -500, 16383] } } }, { args: [{ halves: [-32768, 5] }, 1, 0x7fff], after: { 0: { halves: [-32767, 5] } } }] }),
  ]),
  lesson('dual-multiply', 'Two products at once', 'Write the inner loop of a filter, and multiply complex numbers.', [
    'Filters, correlation and neural networks all do the same thing: multiply pairs of numbers and add up the products. [[smlad]] does two such steps in one instruction. On a Cortex-M4 it takes one cycle.',
    demo('ldr r1, =0x00030002     @ 3 and 2\nldr r2, =0x00050004     @ 5 and 4\nsmuad r0, r1, r2        @ r0 = 23\nsmusd r0, r1, r2        @ r0 = -7\nsmuadx r0, r1, r2       @ r0 = 22\nsmusdx r0, r1, r2       @ r0 = -2\nmovs r3, #100\nsmlad r0, r1, r2, r3    @ r0 = 123\nsmlsd r0, r1, r2, r3    @ r0 = 93\nsvc #0'),
    '`smuad` is 2 × 4 + 3 × 5. `smusd` subtracts the top product from the bottom one. An `x` swaps the halves of the second factor first, so `smuadx` is 2 × 5 + 3 × 4.',
    { table: [['Family', 'Computes', 'All forms'], ['[[smuad]]', 'two products, added or subtracted', '`smuad` `smuadx` `smusd` `smusdx`'], ['[[smlad]]', 'the same + word', '`smlad` `smladx` `smlsd` `smlsdx`'], ['[[smlald]]', 'the same + 64-bit sum', '`smlald` `smlaldx` `smlsld` `smlsldx`']] },
    'With a 64-bit sum, the low and the high half come first, and the sum is never lost:',
    demo('movs r0, #0             @ low half\nmovs r1, #1             @ high half\nldr r2, =0x7fff7fff\nsmlald r0, r1, r2, r2   @ r0 = 0x7ffe0002\nsmlald r0, r1, r2, r2   @ r0 = 0xfffc0004\nsmlald r0, r1, r2, r2   @ r1 = 2\nsvc #0'),
    '**Complex numbers.** (a + bi)(c + di) is (ac - bd) + (ad + bc)i. With the real parts at the bottom, `smusd` gives the real part and `smuadx` the imaginary one. Two instructions replace four multiplications and two additions.',
    '**The most significant word.** [[smmul]] multiplies two words and keeps only the high half of the product. With an `r` at the end, it rounds rather than cutting off. `smmla` adds that half to a third register, and `smmls` subtracts it.',
    demo('mov r1, #0x40000000\nldr r2, =0x40000003\nsmmul r0, r1, r2        @ r0 = 0x10000000\nsmmulr r0, r1, r2       @ r0 = 0x10000001\nmovs r3, #5\nsmmla r0, r1, r2, r3    @ r0 = 0x10000005\nsmmls r0, r1, r2, r3    @ r0 = 0xf0000004\nsvc #0'),
    '`smmla` and `smmls` have rounding forms too: `smmlar` and `smmlsr`.',
    '**Very long numbers.** [[umaal]] multiplies two words and adds **two** more words. The result always fits in 64 bits, even if every input is as large as possible. That makes it the ideal step for multiplying numbers of 256 bits or more, as cryptography does.',
    demo('mvn r0, #0\nmvn r1, #0\nmvn r2, #0\numaal r0, r1, r2, r2    @ r1 = 0xffffffff\nadds r0, r0, #1         @ r0 = 0\nsvc #0'),
  ], [
    ['How many multiplications does `smlald` do?', 'Two, and it adds both products to a 64-bit sum.'],
    ['Why does `smmls` give `0xf0000004` above and not `0xf0000005`?', 'It subtracts the whole 64-bit product from r3 with 32 zeros below it, then takes the high half. The low half of the product is not zero, so there is a borrow.'],
  ], [
    task({ id: 'dot16', title: 'The core of a filter', task: '`r0` and `r1` point to arrays of `r2` signed halfwords. `r2` is even and at least 2. Return the sum of the products of all pairs. Handle two pairs in each round.', hint: 'Load a whole word from each array, then use `smlad`. Count down by 2.', call: 'dot16', doc: 'r0 = sum of products of the r2 halfwords at r0 and r1', sample: 'ldr r0, =first\nldr r1, =second\nmovs r2, #4', body: 'push {r4, lr}\nmovs r3, #0\n1:\nldr r4, [r0], #4\nldr r12, [r1], #4\nsmlad r3, r4, r12, r3\nsubs r2, r2, #2\nbne 1b\nmov r0, r3\npop {r4, pc}', extra: '.data\nfirst: .hword 1, 2, 3, 4\nsecond: .hword 5, 6, 7, 8', cases: [{ args: [{ halves: [1, 2, 3, 4] }, { halves: [5, 6, 7, 8] }, 4], result: 70 }, { args: [{ halves: [-1, 1000] }, { halves: [500, -3] }, 2], result: -3500 }] }),
    task({ id: 'complex-multiply', title: 'Multiply complex numbers', task: '`r0` and `r1` are complex numbers, each with a real part in the low halfword and an imaginary part in the high one. Return the product in the same form. The parts fit in 16 bits.', hint: '`smusd` for the real part, `smuadx` for the imaginary one, then `pkhbt`.', call: 'complex_multiply', doc: 'r0 = r0 * r1 as complex numbers', sample: 'ldr r0, =0x00020001\nldr r1, =0x00040003', then: 'svc #4                  @ print r0 in hexadecimal', body: 'smusd r2, r0, r1\nsmuadx r3, r0, r1\npkhbt r0, r2, r3, lsl #16\nbx lr', hex: true, cases: [{ args: [0x00020001, 0x00040003], result: 0x000afffb }, { args: [0x00010000, 0x00010000], result: 0x0000ffff }, { args: [0x00000007, 0x00020003], result: 0x000e0015 }] }),
  ]),
] }
