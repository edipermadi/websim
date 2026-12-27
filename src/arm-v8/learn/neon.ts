import type { Unit } from '../../learn/types'
import { demo, lesson, task } from './frame'

const PIXELS = Array.from({ length: 48 }, (_, k) => k)

export const NEON: Unit = { title: 'Vectors with NEON', level: 'Advanced', lessons: [
  lesson('vectors', 'Four numbers at once', 'Load, add and sum up vectors.', [
    'Pictures, sound and measurements are long rows of small numbers. **NEON** calculates with several of them in one instruction. It uses the floating-point registers in full width: `v0` to `v31`, with 128 bits each.',
    'A register is divided into **lanes**. The ending says how. `v0.4s` means four lanes of 32 bits, `v0.8h` eight of 16 bits, `v0.16b` sixteen bytes, and `v0.2d` two of 64 bits. One [[add-vector|add]] then does four additions:',
    demo('ldr q1, first\nldr q2, second\nadd v0.4s, v1.4s, v2.4s // v0.4s = 11, 22, 33, 44\nmul v3.4s, v1.4s, v2.4s // v3.4s = 10, 40, 90, 160\naddv s4, v0.4s          // s4 = 110\nfmov w0, s4             // x0 = 110\nsvc #2                  // print 110', '.balign 16\nfirst:  .word 1, 2, 3, 4\nsecond: .word 10, 20, 30, 40'),
    '`q1` names all 128 bits of `v1`, for [[ldr-vector|loads]] and [[str-vector|stores]]. Lane 0 is the lowest part and comes from the lowest address. [[addv]] adds up the lanes of one register. [[fmov]] copies the sum to a general register.',
    '**Constants.** [[movi]] puts the same small number in every lane, and [[dup]] copies a register into every lane:',
    demo('movi v0.4s, #5          // v0.4s = 5, 5, 5, 5\nmov w1, #1000\ndup v1.4s, w1           // v1.4s = 1000, 1000, 1000, 1000\nmovi v2.2d, #0          // v2.2d = 0, 0'),
    '**A loop** keeps a sum in each lane, and adds up the lanes at the end. [[mul-vector|mla]] multiplies and adds in one step:',
    demo('ldr x1, =values\nmov x2, #8              // a multiple of 4\nmovi v0.4s, #0\n1:\nldr q1, [x1], #16\nmla v0.4s, v1.4s, v1.4s // add the squares\nsubs x2, x2, #4\nb.ne 1b\naddv s0, v0.4s          // s0 = 204\nfmov w0, s0\nsvc #2                  // print 204', '.data\n.balign 16\nvalues: .word 1, 2, 3, 4, 5, 6, 7, 8'),
    'If the number of elements is no multiple of 4, handle the last ones in a normal loop.',
  ], [
    '**Mixing sound.** To play two sounds at once, add their samples. Eight samples of 16 bits fit in a register. [[sqadd]] stays at the limit if a sum gets too loud, instead of wrapping around to a loud crack:',
    demo('ldr q1, voice\nldr q2, music\nsqadd v0.4h, v1.4h, v2.4h       // v0.4h = 1500, 32767, -32768, 0', '.balign 16\nvoice: .hword 1000, 30000, -30000, 5, 0, 0, 0, 0\nmusic: .hword 500, 9000, -9000, -5, 0, 0, 0, 0'),
  ], [
    ['How many bytes can one `add v0.16b, v1.16b, v2.16b` add?', '16, each on its own. No carry goes from one lane to the next.'],
    ['Why can `addv` only stand at the end of the loop?', 'It could stand inside, but it is slow and gives one number. One sum per lane keeps all lanes busy.'],
  ], [
    task({ id: 'vector-sum', title: 'Sum with NEON', task: 'Return the 32-bit sum of the `x1` words at `x0` in `w0`. `x1` is a multiple of 4 and at least 4. For 32 words, take at most 40 instructions.', hint: 'Use the loop above with `add` in place of `mla`.', call: 'sum', doc: 'w0 = sum of the x1 words at x0', sample: 'ldr x0, =values\nmov x1, #4', begin: 'mov w2, #0\n1:\nldr w3, [x0], #4\nadd w2, w2, w3\nsubs x1, x1, #1\nb.ne 1b\nmov w0, w2\nret', body: 'movi v0.4s, #0\n1:\nldr q1, [x0], #16\nadd v0.4s, v0.4s, v1.4s\nsubs x1, x1, #4\nb.ne 1b\naddv s0, v0.4s\nfmov w0, s0\nret', extra: '.data\n.balign 16\nvalues: .word 10, 20, 30, 40', steps: 40, cases: [{ args: [{ words: [10, 20, 30, 40] }, 4], w: 100 }, { args: [{ words: Array.from({ length: 32 }, (_, k) => k - 3) }, 32], w: 400 }] }),
    task({ id: 'brighten', title: 'A brighter picture', task: 'Add `w2` to each of the `x1` unsigned bytes at `x0`, in place. Values above 255 become 255. `x1` is a multiple of 16 and at least 16.', hint: 'Copy `w2` to all lanes with `dup v1.16b, w2`. The unsigned relative of `sqadd` is `uqadd`.', call: 'brighten', doc: 'add w2 to the x1 bytes at x0, at most 255', sample: 'ldr x0, =pixels\nmov x1, #16\nmov w2, #100', then: 'ldr x1, =pixels\nldrb w0, [x1, #1]\nsvc #2                  // should print 255', body: 'dup v1.16b, w2\n1:\nldr q0, [x0]\nuqadd v0.16b, v0.16b, v1.16b\nstr q0, [x0], #16\nsubs x1, x1, #16\nb.ne 1b\nret', extra: '.data\n.balign 16\npixels: .byte 0, 200, 10, 20, 30, 40, 50, 60, 70, 80, 90, 1, 2, 3, 4, 5', needs: ['sqadd'], cases: [{ args: [{ bytes: [0, 200, 10, 20, 30, 40, 50, 60, 70, 80, 90, 1, 2, 3, 4, 155] }, 16, { w: 100 }], after: { 0: { bytes: [100, 255, 110, 120, 130, 140, 150, 160, 170, 180, 190, 101, 102, 103, 104, 255] } } }, { args: [{ bytes: Array(32).fill(250) }, 32, { w: 3 }], after: { 0: { bytes: Array(32).fill(253) } } }] }),
  ]),
  lesson('vector-choices', 'Decisions in every lane', 'Replace branches by comparisons, masks and selection.', [
    'Four lanes may need four different decisions, so there can be no branch. Instead, a comparison makes a **mask**: all ones in the lanes where it is true, and 0 elsewhere.',
    demo('ldr q1, a\nldr q2, b\ncmgt v0.4s, v1.4s, v2.4s        // v0.4s = 0, -1, 0, -1\ncmeq v3.4s, v1.4s, v2.4s        // v3.4s = 0, 0, -1, 0', '.balign 16\na: .word 1, 20, 7, 9\nb: .word 5, 6, 7, 8'),
    'The instructions are [[cmeq]], and for signed numbers `cmgt` and `cmge`. For unsigned ones, take `cmhi` (higher) and `cmhs` (higher or same). [[cmtst]] asks whether any bit is set in both.',
    '**Select.** [[bsl]] uses the mask to choose, bit by bit: where the mask is 1, it takes the second operand, elsewhere the third. The mask is overwritten by the result. This replaces negative numbers by 100:',
    demo('ldr q1, a\nmovi v2.4s, #100\ncmlt v0.4s, v1.4s, #0\nbsl v0.16b, v2.16b, v1.16b      // v0.4s = 5, 100, 7, 100', '.balign 16\na: .word 5, -6, 7, -8'),
    'With a mask you can also use [[and-vector|and]] to turn unwanted lanes into 0, `bic` for the opposite, and [[mvn-vector|mvn]] to invert the mask.',
    '**Often there is a ready instruction.** [[smax]] and `smin` take the larger or smaller number in each lane, [[abs]] drops the sign, and [[sabd]] gives the distance. The unsigned ones start with `u`. This limits numbers to the range 0 to 255:',
    demo('ldr q1, a\nmovi v2.4s, #0\nmovi v3.4s, #255\nsmax v0.4s, v1.4s, v2.4s\nsmin v0.4s, v0.4s, v3.4s        // v0.4s = 0, 12, 255, 255\nsmaxv s4, v1.4s         // s4 = 300', '.balign 16\na: .word -5, 12, 255, 300'),
    '[[smaxv]] finds the largest lane of a register. On a mask, it tells whether any lane was true.',
  ], [
    '**Searching text.** Fast libraries look at 16 characters at a time. Compare them all, and squeeze the mask into 64 bits, 4 for each character, with [[shrn]]. Then [[rbit]] and [[clz]] find the first one:',
    demo("ldr q0, text\nmovi v1.16b, #'o'\ncmeq v0.16b, v0.16b, v1.16b\nshrn v0.8b, v0.8h, #4\nfmov x0, d0             // x0 = 0xf00f0000\nrbit x0, x0\nclz x0, x0\nlsr x0, x0, #2\nsvc #2                  // print 4", '.balign 16\ntext: .ascii "hello world, abc"'),
    'If the character does not occur, the mask is 0, and the result is 16.',
  ], [
    ['Why is a true lane -1 and not 1?', 'All bits are ones, so it works as a mask for whole lanes with `and`, `bic` and `bsl`.'],
    ['How do you count the true lanes of a mask?', 'Each counts as -1. Subtract the mask from a counter, or add up the lanes and negate.'],
  ], [
    task({ id: 'count-byte', title: 'How often does it occur?', task: 'Return how many of the `x1` bytes at `x0` are equal to `w2`. `x1` is a multiple of 16 and at least 16. For 64 bytes, take at most 50 instructions.', hint: 'Compare with `cmeq` and turn -1 into 1 with `and` and a register of ones. `addv b1, v1.16b` adds up to 16 ones. Take that to a general register with `umov w3, v1.b[0]`.', call: 'count', doc: 'x0 = how many of the x1 bytes at x0 equal w2', sample: "ldr x0, =text\nmov x1, #16\nmov w2, #'o'", body: 'dup v2.16b, w2\nmovi v3.16b, #1\nmov x4, #0\n1:\nldr q1, [x0], #16\ncmeq v1.16b, v1.16b, v2.16b\nand v1.16b, v1.16b, v3.16b\naddv b1, v1.16b\numov w3, v1.b[0]\nadd x4, x4, x3\nsubs x1, x1, #16\nb.ne 1b\nmov x0, x4\nret', extra: '.data\n.balign 16\ntext: .ascii "hello world, foo"', steps: 50, needs: ['cmeq'], cases: [{ args: [{ bytes: [1, 2, 1, 3, 4, 5, 6, 7, 1, 8, 9, 10, 11, 12, 13, 1] }, 16, { w: 1 }], result: 4 }, { args: [{ bytes: Array(64).fill(200) }, 64, { w: 200 }], result: 64 }, { args: [{ bytes: Array(16).fill(0) }, 16, { w: 5 }], result: 0 }] }),
    task({ id: 'difference', title: 'How different are two pictures?', task: 'Return the sum of the distances between the 16 unsigned bytes at `x0` and the 16 at `x1`. Video compression does this to find a block that moved. Use no loop.', hint: '`uabd` gives the distance in each lane. The sum can be more than 255, so add up with `uaddlv h0, v0.16b`, which widens.', call: 'difference', doc: 'x0 = sum of |a - b| for the 16 bytes at x0 and x1', sample: 'ldr x0, =one\nldr x1, =two', body: 'ldr q0, [x0]\nldr q1, [x1]\nuabd v0.16b, v0.16b, v1.16b\nuaddlv h0, v0.16b\numov w0, v0.h[0]\nret', extra: '.data\n.balign 16\none: .byte 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16\ntwo: .byte 2, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0', needs: ['sabd'], steps: 8, cases: [{ args: [{ bytes: Array(16).fill(255) }, { bytes: Array(16).fill(0) }], result: 4080 }, { args: [{ bytes: Array(16).fill(9) }, { bytes: Array(16).fill(9) }], result: 0 }, { args: [{ bytes: PIXELS.slice(0, 16) }, { bytes: PIXELS.slice(16, 32) }], result: 256 }] }),
  ]),
  lesson('vector-widths', 'Growing and shrinking lanes', 'Widen numbers before they overflow, and narrow the results.', [
    'The product of two bytes needs 16 bits. So vector code often widens small numbers, calculates, and narrows the result again.',
    '**Long** instructions take the lower half of their registers and fill a whole one. [[sshll|uxtl]] only widens. [[smull-vector|umull]] multiplies and widens, `umlal` also adds to a sum, and [[saddl|uaddl]] adds:',
    demo('ldr q1, a\nldr q2, b\nuxtl v0.8h, v1.8b       // v0.8h = 1, 2, 3, 4, 5, 6, 7, 200\numull v3.8h, v1.8b, v2.8b       // v3.8h = 100, 200, 0, 0, 0, 0, 0, 40000\numull2 v4.8h, v1.16b, v2.16b    // v4.8h = 0, 0, 0, 0, 0, 0, 0, 32', '.balign 16\na: .byte 1, 2, 3, 4, 5, 6, 7, 200, 9, 10, 11, 12, 13, 14, 15, 16\nb: .byte 100, 100, 0, 0, 0, 0, 0, 200, 0, 0, 0, 0, 0, 0, 0, 2'),
    'The names with a `2` at the end take the upper half. So the pair of them handles a full register.',
    '**Narrow** instructions write half a register. [[xtn]] keeps the low half of each lane. [[shrn]] shifts right first, which divides, and [[xtn|sqxtun]] and its relatives limit the number to what fits:',
    demo('ldr q1, a\nxtn v0.8b, v1.8h        // v0.8b = 0, 1, 44, 255, 16, 0, 0, 0\nshrn v2.8b, v1.8h, #4   // v2.8b = 16, 0, 18, 255, 1, 0, 0, 0\nsqxtun v3.8b, v1.8h     // v3.8b = 255, 1, 255, 0, 16, 0, 0, 0', '.balign 16\na: .hword 256, 1, 300, -1, 16, 0, 0, 0'),
    '**Shifts** by a constant are [[shl]] to the left, and [[sshr]] or `ushr` to the right. With an `r` in the name, as in `urshr`, the result is rounded and not cut off.',
    '**Pairs.** [[addp]] adds neighbours, and `uaddlp` widens as it does so. Repeated, it adds up a register step by step:',
    demo('ldr q1, a\naddp v0.4s, v1.4s, v1.4s        // v0.4s = 3, 7, 3, 7\nuaddlp v2.2d, v1.4s     // v2.2d = 3, 7\naddv s3, v1.4s          // s3 = 10', '.balign 16\na: .word 1, 2, 3, 4'),
  ], [
    '**Fading.** To mix two pictures, calculate a × part + b × (256 - part) for every pixel and divide by 256. Here the part is 64, a quarter of the first picture:',
    demo('ldr d1, a\nldr d2, b\nmovi v3.8b, #64\nmovi v4.8b, #192\numull v0.8h, v1.8b, v3.8b\numlal v0.8h, v2.8b, v4.8b\nshrn v0.8b, v0.8h, #8   // v0.8b = 175, 50, 0, 255, 100, 25, 75, 1', '.balign 8\na: .byte 100, 200, 0, 255, 100, 100, 0, 4\nb: .byte 200, 0, 0, 255, 100, 0, 100, 0'),
  ], [
    ['Why does `umull` use only half of its input registers?', 'The results are twice as wide, so only half as many fit in one register.'],
    ['What is the difference between `xtn` and `sqxtn`?', '`xtn` drops the upper bits. `sqxtn` limits a number that does not fit to the largest or smallest that does.'],
  ], [
    task({ id: 'grey', title: 'From colour to grey', task: 'At `x0`, `x1` and `x2` are 8 bytes each: red, green and blue. Store 8 grey bytes at `x3`: (77 × red + 150 × green + 29 × blue) / 256, rounded down.', hint: 'Put the factors in registers with `movi v3.8b, #77`. Then one `umull`, two `umlal` and a `shrn` by 8.', call: 'grey', doc: 'grey values at x3 from 8 pixels: red x0, green x1, blue x2', sample: 'ldr x0, =red\nldr x1, =green\nldr x2, =blue\nldr x3, =result', then: 'ldr x1, =result\nldrb w0, [x1]\nsvc #2                  // should print 76', body: 'ldr d0, [x0]\nldr d1, [x1]\nldr d2, [x2]\nmovi v3.8b, #77\nmovi v4.8b, #150\nmovi v5.8b, #29\numull v6.8h, v0.8b, v3.8b\numlal v6.8h, v1.8b, v4.8b\numlal v6.8h, v2.8b, v5.8b\nshrn v6.8b, v6.8h, #8\nstr d6, [x3]\nret', extra: '.data\nred:    .byte 255, 0, 0, 255, 1, 2, 3, 4\ngreen:  .byte 0, 255, 0, 255, 1, 2, 3, 4\nblue:   .byte 0, 0, 255, 255, 1, 2, 3, 4\nresult: .space 8', needs: ['smull-vector', 'shrn'], cases: [{ args: [{ bytes: [255, 0, 0, 255, 1, 2, 3, 4] }, { bytes: [0, 255, 0, 255, 1, 2, 3, 4] }, { bytes: [0, 0, 255, 255, 1, 2, 3, 4] }, { bytes: Array(8).fill(0) }], after: { 3: { bytes: [76, 149, 28, 255, 1, 2, 3, 4] } } }] }),
    task({ id: 'sum-shorts', title: 'A sum that needs more room', task: 'Return the 64-bit sum of the `x1` signed halfwords at `x0`. `x1` is a multiple of 8 and at least 8. The sum fits in 32 bits, but not in 16.', hint: 'Keep four sums of 32 bits. `sadalp v0.4s, v1.8h` adds neighbours and adds that to the sums. At the end, use `addv`, then `sxtw`.', call: 'sum_halves', doc: 'x0 = sum of the x1 signed halfwords at x0', sample: 'ldr x0, =values\nmov x1, #8', body: 'movi v0.4s, #0\n1:\nldr q1, [x0], #16\nsadalp v0.4s, v1.8h\nsubs x1, x1, #8\nb.ne 1b\naddv s0, v0.4s\nfmov w0, s0\nsxtw x0, w0\nret', extra: '.data\n.balign 16\nvalues: .hword 30000, 30000, 30000, 30000, -1, -2, -3, -4', steps: 60, cases: [{ args: [{ halves: [30000, 30000, 30000, 30000, -1, -2, -3, -4] }, 8], result: 119990 }, { args: [{ halves: Array(64).fill(-32768) }, 64], result: -2097152 }] }),
  ]),
  lesson('vector-floats', 'Vectors of floating-point numbers', 'Calculate sums of products, distances and matrices.', [
    'The floating-point instructions work on vectors as well. Write the lanes, and [[fadd]] adds four singles or two doubles. [[fmla]] multiplies and adds to the destination:',
    demo('ldr q1, a\nldr q2, b\nfadd v0.4s, v1.4s, v2.4s        // v0.4s = 1.5, 2.5, 3.5, 4.5\nfmla v0.4s, v1.4s, v2.4s        // v0.4s = 2.0, 3.5, 5.0, 6.5\nfaddp v3.4s, v0.4s, v0.4s       // v3.4s = 5.5, 11.5, 5.5, 11.5\nfaddp s3, v3.2s         // s3 = 17.0', '.balign 16\na: .float 1, 2, 3, 4\nb: .float 0.5, 0.5, 0.5, 0.5'),
    'There is no `faddv`. Add neighbours twice with [[faddp]] instead.',
    '**One lane for all.** `v4.s[1]` is a single lane. [[fmul]] and `fmla` can multiply a whole vector by it. A matrix times a vector is built from this: each column times one number of the vector.',
    demo('ldr x1, =m\nld1 {v0.4s-v3.4s}, [x1] // four columns\nldr q4, v\nfmul v5.4s, v0.4s, v4.s[0]\nfmla v5.4s, v1.4s, v4.s[1]\nfmla v5.4s, v2.4s, v4.s[2]\nfmla v5.4s, v3.4s, v4.s[3]      // v5.4s = 12.0, 14.0, 16.0, 1.0', '.balign 16\nv: .float 1, 2, 3, 1\n.data\n.balign 16\nm: .float 2, 0, 0, 0\n   .float 0, 2, 0, 0\n   .float 0, 0, 2, 0\n   .float 10, 10, 10, 1'),
    '[[ld1]] loads up to four registers in one go. This matrix doubles a point and moves it by 10. Every 3D game does this for each corner of each object.',
    '**Convert and compare** in lanes: [[scvtf]] and [[fcvtzs]] work on vectors, and [[fcmeq|fcmgt]] and its relatives make masks for [[bsl]].',
    '**Quick estimates.** A division is slow. [[frecpe]] estimates 1 / x to about 8 bits, and [[frecpe|frecps]] helps to improve it: each step doubles the number of correct bits. [[frsqrte]] does the same for 1 / sqrt(x):',
    demo('fmov v1.2s, #4.0\nfrecpe v0.2s, v1.2s     // v0.2s = 0.24951172, 0.24951172\nfrecps v2.2s, v0.2s, v1.2s\nfmul v0.2s, v0.2s, v2.2s\nfrecps v2.2s, v0.2s, v1.2s\nfmul v0.2s, v0.2s, v2.2s        // v0.2s = 0.25, 0.25'),
  ], [
    '**Neural networks** spend most of their time in one operation: multiply two rows of numbers in pairs, and add up the products. This is the **dot product**. Each round here handles four pairs:',
    demo('ldr x1, =inputs\nldr x2, =weights\nmov x3, #8\nmovi v0.4s, #0\n1:\nldr q1, [x1], #16\nldr q2, [x2], #16\nfmla v0.4s, v1.4s, v2.4s\nsubs x3, x3, #4\nb.ne 1b\nfaddp v0.4s, v0.4s, v0.4s\nfaddp s0, v0.2s         // s0 = 18.0\nsvc #5                  // print 18', '.data\n.balign 16\ninputs:  .float 1, 2, 3, 4, 5, 6, 7, 8\nweights: .float 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5'),
  ], [
    ['Can a vector sum differ from that of a simple loop?', 'Yes, in the last digits. The numbers are added in another order, and each addition rounds.'],
    ['How many `fmla` does a 4 by 4 matrix times a vector need?', 'Three, after one `fmul` for the first column.'],
  ], [
    task({ id: 'dot-product', title: 'Dot product', task: 'Multiply the `x2` singles at `x0` with those at `x1` in pairs, and return the sum of the products in `s0`. `x2` is a multiple of 4 and at least 4. For 16 pairs, take at most 35 instructions.', hint: 'It is the loop from the use case.', call: 'dot', doc: 's0 = dot product of the x2 singles at x0 and x1', sample: 'ldr x0, =a\nldr x1, =b\nmov x2, #4', then: 'svc #5                  // should print 20', body: 'movi v0.4s, #0\n1:\nldr q1, [x0], #16\nldr q2, [x1], #16\nfmla v0.4s, v1.4s, v2.4s\nsubs x2, x2, #4\nb.ne 1b\nfaddp v0.4s, v0.4s, v0.4s\nfaddp s0, v0.2s\nret', extra: '.data\n.balign 16\na: .float 1, 2, 3, 4\nb: .float 2, 2, 2, 2', steps: 35, needs: ['fmla'], cases: [{ args: [{ floats: [1, 2, 3, 4] }, { floats: [2, 2, 2, 2] }, 4], single: 20 }, { args: [{ floats: Array.from({ length: 16 }, (_, k) => k) }, { floats: Array(16).fill(0.5) }, 16], single: 60 }] }),
    task({ id: 'volume', title: 'Turn the volume down', task: 'Multiply each of the `x1` singles at `x0` by `s0`, in place. `x1` is a multiple of 4 and at least 4.', hint: 'Multiply by one lane: `fmul v1.4s, v1.4s, v0.s[0]`.', call: 'scale', doc: 'multiply the x1 singles at x0 by s0', sample: 'ldr x0, =samples\nmov x1, #4\nfmov s0, #0.5', then: 'ldr x1, =samples\nldr s0, [x1, #4]\nsvc #5                  // should print 4', body: '1:\nldr q1, [x0]\nfmul v1.4s, v1.4s, v0.s[0]\nstr q1, [x0], #16\nsubs x1, x1, #4\nb.ne 1b\nret', extra: '.data\n.balign 16\nsamples: .float 1, 8, -2, 0', steps: 20, cases: [{ args: [{ floats: [1, 8, -2, 0] }, 4], singles: [0.5], after: { 0: { floats: [0.5, 4, -1, 0] } } }, { args: [{ floats: [1, 2, 3, 4, 5, 6, 7, 8] }, 8], singles: [2], after: { 0: { floats: [2, 4, 6, 8, 10, 12, 14, 16] } } }] }),
  ]),
  lesson('vector-layout', 'Moving lanes around', 'Take interleaved data apart, and put lanes in another order.', [
    'Data is seldom arranged as vector code wants it. A colour picture stores red, green, blue, red, green, blue and so on. [[ld3|ld2]], `ld3` and `ld4` take such data apart while loading, and [[st2]], `st3` and `st4` put it together again:',
    demo('ldr x1, =pixels\nld3 {v0.8b-v2.8b}, [x1] // v0.8b = 1, 2, 3, 4, 5, 6, 7, 8\nld1r {v3.4h}, [x1]      // v3.4h = 2817, 2817, 2817, 2817', '.data\npixels: .byte 1, 11, 21, 2, 12, 22, 3, 13, 23, 4, 14, 24\n        .byte 5, 15, 25, 6, 16, 26, 7, 17, 27, 8, 18, 28'),
    'After this, `v0` has all the reds, `v1` the greens and `v2` the blues. [[ld1r]] loads one element into all lanes.',
    '**Single lanes.** [[umov]] copies a lane to a general register, [[ins]] the other way, and [[mov-vector|mov]] is a name for both:',
    demo('ldr q0, a\nmov w0, v0.s[2]         // x0 = 30\nmov w1, #99\nmov v0.s[0], w1         // v0.4s = 99, 20, 30, 40\nins v0.s[3], v0.s[1]    // v0.4s = 99, 20, 30, 20\nsmov x2, v0.h[0]        // x2 = 99', '.balign 16\na: .word 10, 20, 30, 40'),
    '**Rearranging two registers:**',
    demo('ldr q1, a\nldr q2, b\nzip1 v0.4s, v1.4s, v2.4s        // v0.4s = 1, 5, 2, 6\nuzp1 v3.4s, v1.4s, v2.4s        // v3.4s = 1, 3, 5, 7\ntrn1 v4.4s, v1.4s, v2.4s        // v4.4s = 1, 5, 3, 7\next v5.16b, v1.16b, v2.16b, #4  // v5.4s = 2, 3, 4, 5\nrev64 v6.4s, v1.4s      // v6.4s = 2, 1, 4, 3', '.balign 16\na: .word 1, 2, 3, 4\nb: .word 5, 6, 7, 8'),
    { table: [['Instruction', 'Does'], ['[[zip1]], `zip2`', 'takes lanes in turn from both, like a zip'], ['`uzp1`, `uzp2`', 'the reverse: the even or odd lanes of both'], ['`trn1`, `trn2`', 'swaps lanes in pairs; the building block to turn a matrix'], ['[[ext]]', 'a window that slides over two registers'], ['[[rev64-vector|rev64]]', 'reverses the lanes in each half'], ['[[tbl]]', 'any order you like, from a table of positions']] },
    demo('ldr q1, text\nldr q2, order\ntbl v0.16b, {v1.16b}, v2.16b\nstr q0, [sp, #-16]!\nmov x0, sp\nsvc #3                  // print olleh\nadd sp, sp, #16', '.balign 16\ntext:  .ascii "hello___________"\norder: .byte 4, 3, 2, 1, 0, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99'),
    'A position beyond the table gives 0. Here that ends the string.',
  ], [
    '**Hexadecimal output** of 8 digits without a loop: split each byte into two digits, and let [[tbl]] look up the characters. `rev` puts the highest digit first:',
    demo('ldr w1, =0xdeadbeef\nrev w1, w1\nfmov s1, w1\nushr v2.8b, v1.8b, #4   // upper digits\nmovi v3.8b, #15\nand v1.8b, v1.8b, v3.8b // lower digits\nzip1 v1.8b, v2.8b, v1.8b\nldr q4, digits\ntbl v0.8b, {v4.16b}, v1.8b\nstr q0, [sp, #-16]!     // the upper half is 0\nmov x0, sp\nsvc #3                  // print deadbeef\nadd sp, sp, #16', '.balign 16\ndigits: .ascii "0123456789abcdef"'),
  ], [
    ['What does `ext v0.16b, v1.16b, v1.16b, #8` do?', 'It swaps the two halves of `v1`, since both operands are the same register.'],
    ['When is `ld3` better than `ld1`?', 'When the elements come in groups of three, as red, green and blue do.'],
  ], [
    task({ id: 'swap-colours', title: 'Swap red and blue', task: 'A picture has 16 pixels of three bytes each at `x0`: red, green, blue. Exchange red and blue in all of them, in place.', hint: '`ld3 {v0.16b-v2.16b}, [x0]` separates the colours. Exchange `v0` and `v2` with three `mov`, and store with `st3`.', call: 'swap_colours', doc: 'exchange red and blue in the 16 pixels at x0', sample: 'ldr x0, =picture', then: 'ldr x1, =picture\nldrb w0, [x1]\nsvc #2                  // should print 3', body: 'ld3 {v0.16b-v2.16b}, [x0]\nmov v3.16b, v0.16b\nmov v0.16b, v2.16b\nmov v2.16b, v3.16b\nst3 {v0.16b-v2.16b}, [x0]\nret', extra: '.data\npicture: .byte 1, 2, 3, 4, 5, 6\n         .space 42', needs: ['ld2', 'st2'], cases: [{ args: [{ bytes: PIXELS }], after: { 0: { bytes: PIXELS.map((k) => k + [2, 0, -2][k % 3]) } } }] }),
    task({ id: 'reverse-vector', title: 'Back to front', task: 'Reverse the order of the 16 bytes at `x0`, in place, without a loop.', hint: '`rev64` reverses each half. Then `ext` with `#8` swaps the halves.', call: 'reverse16', doc: 'reverse the 16 bytes at x0', sample: 'ldr x0, =text', then: 'ldr x1, =text\nldrb w0, [x1]\nsvc #1                  // should print p', body: 'ldr q0, [x0]\nrev64 v0.16b, v0.16b\next v0.16b, v0.16b, v0.16b, #8\nstr q0, [x0]\nret', extra: '.data\n.balign 16\ntext: .ascii "abcdefghijklmnop"', steps: 6, cases: [{ args: [{ bytes: PIXELS.slice(0, 16) }], after: { 0: { bytes: PIXELS.slice(0, 16).reverse() } } }] }),
  ]),
  lesson('vector-map', 'Finding the right instruction', 'Read the names of vector instructions, and know what else there is.', [
    'NEON has hundreds of instructions, but their names are built from few parts. If you can read them, you need not learn them.',
    { table: [['Part', 'Means', 'Example'], ['`s`, `u`, `f` in front', 'signed, unsigned, floating point', '[[smax]], `umax`, [[fmax]]'], ['`q`', 'stays at the limits', '[[sqadd]]'], ['`r`', 'rounds', '`urshr`'], ['`h`', 'half: the sum or difference divided by 2', '[[shadd]]'], ['`d`', 'doubles', '[[sqdmulh]]'], ['`l` at the end', 'long: the result is wider', '[[saddl]]'], ['`w` at the end', 'wide: one operand is wide already', '[[saddw]]'], ['`n` at the end', 'narrow: the result is narrower', '[[xtn]]'], ['`p` at the end', 'pairs of neighbours', '[[addp]]'], ['`v` at the end', 'across the whole vector', '[[addv]]'], ['`2` at the end', 'uses the upper half of the narrow register', '`umull2`']] },
    'So `sqrshrn2` is: signed, saturating, rounded shift right, narrow, into the upper half. And `urhadd` is the rounded average of unsigned numbers:',
    demo('movi v1.8b, #10\nmovi v2.8b, #13\nurhadd v0.8b, v1.8b, v2.8b      // v0.8b = 12, 12, 12, 12, 12, 12, 12, 12\nuhadd v3.8b, v1.8b, v2.8b       // v3.8b = 11, 11, 11, 11, 11, 11, 11, 11\ncnt v4.8b, v2.8b        // v4.8b = 3, 3, 3, 3, 3, 3, 3, 3'),
    'This is the rest of the family, by purpose. You can look them up when you need them:',
    { table: [['For', 'Look at'],
      ['shifts by a different distance in each lane', '[[sshl]], and [[sqshl]] with limits'],
      ['shifting and adding, shifting and inserting', '[[ssra]], [[sli]]'],
      ['narrowing with limits after a shift', '[[sqshrn]]'],
      ['the upper half of a sum', '[[addhn]]'],
      ['fixed-point products', '[[sqdmulh]], [[sqdmull]]'],
      ['adding signed to unsigned numbers', '[[suqadd]]'],
      ['distances that widen', '[[sabdl]]'],
      ['largest and smallest of neighbours', '[[smaxp]], [[fmaxp]], and [[fmaxv]] across a vector'],
      ['counting ones and zeros', '[[cnt]]'],
      ['products without carries, for checksums and encryption', '[[pmul]]'],
      ['encryption and secure hashes', '[[aese]], [[sha256h]]'],
      ['comparing sizes without the sign', '[[facgt]]'],
      ['between half, single and double precision', '[[fcvtl]], [[fcvtxn]]'],
      ['rare forms for estimates', '[[urecpe]], [[fmulx]]'],
      ['loading and storing two registers', '[[ldp-vector|ldp]], [[stp-vector|stp]]']] },
    'A good way to learn more is to look at what a compiler makes of a simple loop with the option `-O3`. Or use **intrinsics**: functions in C, such as `vaddq_s32`, that stand for one instruction each. The compiler then takes care of the registers.',
  ], [
    '**Counting ones** in a general register has no instruction of its own in ARMv8.0. The usual way goes through a vector register:',
    demo('ldr x1, =0xff00000000000101\nfmov d0, x1\ncnt v0.8b, v0.8b        // v0.8b = 1, 1, 0, 0, 0, 0, 0, 8\naddv b0, v0.8b          // b0 = 10\nfmov w0, s0\nsvc #2                  // print 10'),
  ], [
    ['What does `uqsub` do?', 'It subtracts unsigned numbers and stays at 0 if the result would be negative.'],
    ['What does `smlal2` do?', 'It multiplies the upper halves of two registers, signed, and adds the wide products to the destination.'],
  ], [
    task({ id: 'blend', title: 'The average of two pictures', task: 'Store the average of the 16 unsigned bytes at `x0` and the 16 at `x1` in place of those at `x0`. Round halves up: the average of 10 and 13 is 12.', hint: 'The name has the parts unsigned, rounded, half and add.', call: 'blend', doc: 'average the 16 bytes at x0 with those at x1', sample: 'ldr x0, =one\nldr x1, =two', then: 'ldr x1, =one\nldrb w0, [x1]\nsvc #2                  // should print 12', body: 'ldr q0, [x0]\nldr q1, [x1]\nurhadd v0.16b, v0.16b, v1.16b\nstr q0, [x0]\nret', extra: '.data\n.balign 16\none: .byte 10, 0, 255\n     .space 13\ntwo: .byte 13, 0, 255\n     .space 13', steps: 6, cases: [{ args: [{ bytes: [10, 0, 255, 254, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }, { bytes: [13, 0, 255, 255, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 100] }], after: { 0: { bytes: [12, 0, 255, 255, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 56] } } }] }),
  ]),
] }
