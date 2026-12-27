import type { Unit } from '../../learn/types'
import { demo, lesson, task } from './frame'

const BRANCHES = ['beq', 'bne', 'blt', 'bge', 'bltu', 'bgeu', 'bgt', 'beqz', 'j', 'jr', 'jalr']

export const EXTENSIONS: Unit = { title: 'Smarter and shorter code', level: 'Advanced', lessons: [
  lesson('bit-tools', 'Bits in one step', 'Count, find, turn and combine bits with single instructions.', [
    'You have counted bits in a loop and chosen between numbers with masks. The extension **Zbb** has instructions for this. Most new CPUs have it, and compilers use it if you allow it. The simulator always knows it.',
    '**Counting.** [[clz]] counts the zeros at the top of a number, [[ctz]] those at the bottom, and [[cpop]] the ones:',
    demo('li t0, 0b10110000\nclz a0, t0              # a0 = 24\nctz a1, t0              # a1 = 4\ncpop a2, t0             # a2 = 3\nctz a3, zero            # a3 = 32'),
    'So `ctz` is the number of the lowest 1 bit, and 31 - `clz` that of the highest. If there is none, both give 32.',
    '**Choosing.** [[min]] and [[max]] keep one of two signed numbers, [[minu]] and [[maxu]] one of two unsigned ones. Limiting a value to 0 to 255 took eight instructions with masks. Now it takes two and a constant:',
    demo('li a0, 300\nmax a0, a0, zero\nli t0, 255\nmin a0, a0, t0          # a0 = 255'),
    '**Rotating** is a shift where the bits that fall out come back in at the other end. [[rol]] goes to the left, [[ror]] to the right, and [[rori]] takes a constant. There is no `roli`: 8 to the left is 24 to the right.',
    '**Bytes.** [[rev8]] reverses the four bytes of a word. [[orc.b]] looks at each byte on its own: 0 stays 0, and all others become `0xff`.',
    demo('li t0, 0x12004478\nrori a0, t0, 8          # a0 = 0x78120044\nrev8 a1, t0             # a1 = 0x78440012\norc.b a2, t0            # a2 = 0xff00ffff'),
    '**Inverted.** [[andn]] is AND with the second operand inverted, so it clears the bits of a mask. [[orn]] and [[xnor]] invert in the same way.',
    demo('li t0, 0xff\nli t1, 0x0f\nandn a0, t0, t1         # a0 = 0xf0\norn a1, zero, t1        # a1 = 0xfffffff0\nxnor a2, t0, t0         # a2 = -1'),
    '**Extending.** You know [[sext.b]], [[sext.h]] and [[zext.h]] as pairs of shifts. With Zbb, each is one instruction. The assembler uses it only if the program says that the CPU has Zbb:',
    demo('li t0, 0x80\n.option arch, +zbb\nsext.b a0, t0           # a0 = -128'),
    'GNU `as` needs this line for all instructions of this lesson, or the option `-march=rv32im_zbb`.',
  ], [
    '**Network numbers.** Computers on the Internet send the highest byte of a number first. RISC-V has the lowest byte first in memory, so every address and length must be turned around. This is a port number that has just arrived:',
    demo('lw t0, packet\nrev8 t0, t0\nsrli a0, t0, 16         # the first two bytes\nli a7, 1\necall                   # print 443', '.data\n.align 2\npacket: .byte 0x01, 0xbb, 0, 0'),
    'The numbers `0x01` and `0xbb` stand for 1 × 256 + 187.',
  ], [
    ['How do you rotate left by 5 with a constant?', '`rori` by 27, since 32 - 5 is 27.'],
    ['What does `clz` give for a negative number?', '0, because the highest bit is 1.'],
  ], [
    task({ id: 'bit-length', title: 'How many bits?', task: 'Return how many bits the unsigned number `a0` needs: 8 for 255, 9 for 256, and 0 for 0. Use at most 4 instructions, `ret` included.', hint: 'It is 32 minus the zeros at the top.', call: 'bit_length', doc: 'a0 = number of bits that a0 needs', sample: 'li a0, 255', body: 'clz t0, a0\nli a0, 32\nsub a0, a0, t0\nret', steps: 4, cases: [{ args: [255], result: 8 }, { args: [256], result: 9 }, { args: [0], result: 0 }, { args: [1], result: 1 }, { args: [-1], result: 32 }] }),
    task({ id: 'first-zero-byte', title: 'The first zero byte', task: 'Libraries find the end of a text four bytes at a time. Return the number of the first byte of `a0` that is 0, counted from the lowest one: 0 to 3, or 4 if there is none. Use no branches, and at most 5 instructions.', hint: '`orc.b` marks the bytes that are not 0. Invert that, and `ctz` finds the first mark. A byte has 8 bits.', call: 'zero_byte', doc: 'a0 = number of the first zero byte of a0, or 4', sample: 'li a0, 0x41004243', body: 'orc.b t0, a0\nnot t0, t0\nctz t0, t0\nsrli a0, t0, 3\nret', avoid: BRANCHES, steps: 5, hex: true, cases: [{ args: [0x41004243], result: 2 }, { args: [0x41424344], result: 4 }, { args: [0], result: 0 }, { args: [0x00424344], result: 3 }, { args: [0x01010001], result: 1 }] }),
  ]),
  lesson('single-bits', 'Single bits, addresses and choices', 'Use the smaller extensions Zbs, Zba and Zicond.', [
    '**Single bits.** To set bit 20, you needed a mask in a register. **Zbs** takes the number of the bit instead. [[bset]] sets it, [[bclr]] clears it, [[binv]] flips it, and [[bext]] reads it as 0 or 1. Each has a form with a constant: [[bseti]], [[bclri]], [[binvi]] and [[bexti]].',
    demo('li a0, 0\nbseti a0, a0, 20        # a0 = 0x100000\nbexti a1, a0, 20        # a1 = 1\nbinvi a2, a0, 0         # a2 = 0x100001\nbclri a3, a2, 20        # a3 = 1\nli t0, 31\nbset a4, zero, t0       # a4 = 0x80000000'),
    'Only the lowest five bits of the number count, as with shifts, so bit 33 is bit 1.',
    '**Addresses.** The address of a word in an array is the start plus 4 times the index. That was a shift and an addition. **Zba** does both: [[sh2add]] shifts its first operand left by 2 and adds the second. [[sh1add]] is for halfwords, and [[sh3add]] for doubles.',
    demo('la t0, primes\nli t1, 3\nsh2add t2, t1, t0\nlw a0, 0(t2)            # a0 = 7\nsh1add a1, a0, a0       # a1 = 21\nsh3add a2, a0, a0       # a2 = 63', '.data\nprimes: .word 2, 3, 5, 7, 11'),
    'With the same register twice, they multiply by 3, 5 and 9.',
    '**Choices.** **Zicond** has just two instructions. [[czero.eqz]] gives 0 if its last operand is 0, and otherwise the first one. [[czero.nez]] is the opposite. Do both and combine them with [[or]], and you have chosen without a branch or a mask:',
    demo('li t0, 111\nli t1, 222\nli t2, 5                # the condition\nczero.eqz a0, t0, t2    # a0 = 111\nczero.nez a1, t1, t2    # a1 = 0\nor a0, a0, a1           # a0 = 111'),
    'The names say when the result is zero: `czero.eqz` when the condition is equal to zero.',
    '**Which CPUs?** Zba, Zbb and Zbs together are called **B**. A program that uses them stops with an illegal instruction on a CPU without them. So distribute a second version, or stay with RV32IM.',
  ], [
    '**Add only if.** Often a value is added in some rounds and not in others. Turn it into 0 for the others, and add always. This sums up the even numbers, without a branch that the CPU could guess wrong:',
    demo('la t0, values\nli t1, 5\nli a0, 0\n1:\nlw t2, 0(t0)\nbexti t3, t2, 0         # 1 if odd\nczero.nez t2, t2, t3    # odd numbers become 0\nadd a0, a0, t2\naddi t0, t0, 4\naddi t1, t1, -1\nbnez t1, 1b\nli a7, 1\necall                   # print 14', '.data\nvalues: .word 3, 4, 7, 10, 9'),
  ], [
    ['How do you multiply by 10 with `sh2add` and one shift?', '`sh2add t0, a0, a0` gives 5 times the number, and a shift left by 1 doubles it.'],
    ['What is the result of `czero.nez a0, a1, zero`?', '`a1`. The condition is 0, so nothing is replaced.'],
  ], [
    task({ id: 'select-fast', title: 'Choose in four instructions', task: 'Return `a0` if `a2` is not 0, otherwise `a1`. Use no branches, and at most 4 instructions, `ret` included.', hint: 'Turn the number that you do not want into 0, for both, and combine them.', call: 'select', doc: 'a0 = a0 if a2 is not 0, else a1', sample: 'li a0, 10\nli a1, 20\nli a2, 5', body: 'czero.eqz t0, a0, a2\nczero.nez t1, a1, a2\nor a0, t0, t1\nret', avoid: BRANCHES, steps: 4, cases: [{ args: [10, 20, 5], result: 10 }, { args: [10, 20, 0], result: 20 }, { args: [-1, 7, -8], result: -1 }, { args: [0, 7, 1], result: 0 }] }),
    task({ id: 'table-row', title: 'A table with three columns', task: 'A table at `a0` has rows of three words. Return the first word of row `a1`, counted from 0. Use no multiplication, and at most 4 instructions.', hint: 'Row `a1` starts after 3 × `a1` words. `sh1add` multiplies by 3, and `sh2add` does the rest.', call: 'row', doc: 'a0 = first word of row a1 in the table at a0', sample: 'la a0, table\nli a1, 2', body: 'sh1add t0, a1, a1\nsh2add t0, t0, a0\nlw a0, 0(t0)\nret', extra: '.data\ntable: .word 1, 2, 3, 4, 5, 6, 7, 8, 9', avoid: ['mul'], steps: 4, cases: [{ args: [[1, 2, 3, 4, 5, 6, 7, 8, 9], 2], result: 7 }, { args: [[1, 2, 3, 4, 5, 6], 0], result: 1 }, { args: [[1, 2, 3, 4, 5, 6], 1], result: 4 }] }),
    task({ id: 'bitmap-fast', title: 'Free blocks without a loop', task: 'In the word at `a0`, a 1 bit marks a free block. Find the free block with the lowest number, clear its bit, and return its number. If none is free, return -1. Use no branches, and at most 9 instructions.', hint: '`ctz` finds the block and `bclr` clears the bit. If the word is 0, `ctz` gives 32, and clearing a bit does no harm. OR with -1 gives -1: make a mask with `seqz` and `neg`.', call: 'take_block', doc: 'a0 = number of a block taken from the map at a0, or -1', sample: 'la a0, map', body: 'lw t0, 0(a0)\nctz t1, t0\nbclr t2, t0, t1\nsw t2, 0(a0)\nseqz t0, t0             # 1 if none was free\nneg t0, t0\nor a0, t1, t0\nret', extra: '.data\nmap: .word 0b101000', avoid: BRANCHES, steps: 9, cases: [{ args: [[0b101000]], result: 3, after: { 0: [0b100000] } }, { args: [[-1]], result: 0, after: { 0: [-2] } }, { args: [[-2147483648]], result: 31, after: { 0: [0] } }, { args: [[0]], result: -1, after: { 0: [0] } }] }),
  ]),
  lesson('small-code', 'Half the size', 'Let the assembler use instructions of 16 bits, and write code that suits them.', [
    'Memory for programs costs money, and a smaller program also runs faster if it has to be fetched from slow memory. The extension **C** has 16-bit versions of the most common instructions. They do nothing new. Nearly all RISC-V CPUs have it.',
    'You do not have to write them. After `.option rvc`, the assembler takes the short form wherever one fits. This program measures itself:',
    demo("li a0, end1 - begin1\nli a7, 1\necall                   # print 12\nli a0, ' '\nli a7, 11\necall\nli a0, end2 - begin2\nli a7, 1\necall                   # print 6\nli a7, 10\necall\n\nbegin1:\naddi a0, a0, 1\nadd a0, a0, a1\nlw a2, 4(a0)\nend1:\n.option rvc\nbegin2:\naddi a0, a0, 1\nadd a0, a0, a1\nlw a2, 4(a0)\nend2:\n.option norvc"),
    'The tab **Compare** in the simulator shows any program in both versions, side by side.',
    '**What fits?** 16 bits do not have room for three registers and a large constant. Each short form gives something up:',
    { table: [['Instruction', 'Is short if'], ['[[c.addi|addi]], [[c.add|add]], [[c.slli|slli]]', 'the result goes to the first source, as in `add a0, a0, a1`; constants from -32 to 31'], ['[[c.li|li]], [[c.mv|mv]]', 'always for `mv`; for `li`, from -32 to 31'], ['[[c.sub|sub]], [[c.and|and, or, xor]], [[c.andi|andi]], [[c.srli|srli, srai]]', 'the same, and only with the eight registers below'], ['[[c.lw|lw, sw]]', 'both registers are among the eight, and the offset is from 0 to 124'], ['[[c.lwsp|lw, sw]] with `sp`', 'any register, and an offset from 0 to 252'], ['[[c.beqz|beqz, bnez]]', 'one of the eight, and the label is within 256 bytes'], ['[[c.j|j, call]], [[c.jr|ret, jr]]', 'the label is within 2 KB; always for `ret`']] },
    '**The eight registers** are `s0`, `s1` and `a0` to `a5`. They need only three bits. So use `a` registers for your calculations, and the `t` registers only when these run out.',
    '**Compare with zero.** `beqz` and `bnez` have short forms, but [[blt]] and the others do not. A loop that counts down to 0 is smaller than one that counts up to a limit.',
    'Names such as `c.addi` demand the short form, and are an error where it does not fit. You see them in the machine code, but rarely write them:',
    demo('c.li a0, 5\nc.addi a0, 3\nc.slli a0, 2\nc.mv a1, a0             # a1 = 32'),
    '**How does the CPU know?** The lowest two bits of every long instruction are `11`. If they are anything else, the instruction has 16 bits. Long ones may then start at any even address.',
  ], [
    '**Room for one more feature.** A cheap microcontroller has 16 KB for its program. If yours has 18 KB, and three quarters of the instructions become short, it needs only 5/8 of that:',
    demo('li t0, 18 * 1024 / 4    # instructions\nsrli t1, t0, 2          # these stay long\nsub t2, t0, t1\nslli t1, t1, 2\nslli t2, t2, 1\nadd a0, t1, t2\nli a7, 1\necall                   # print 11520'),
  ], [
    ['Why is `add a0, a1, a2` never short?', 'It has three different registers. The short form has room for two, and one of them is also the destination.'],
    ['How many bytes does `lw t0, 0(t1)` take?', '4, because `t0` and `t1` are not among the eight registers. `lw a4, 0(a5)` takes 2.'],
  ], [
    task({ id: 'small-sum', title: 'A smaller sum', task: 'This function returns the sum of the `a1` words at `a0`, at least one. It takes 28 bytes. Rewrite it so that it takes at most 16. `.option rvc` is already at the top.', hint: 'Use registers such as `a4` and `a5`, move `a0` itself through the array, and count `a1` down to 0.', call: 'sum', doc: 'a0 = sum of the a1 words at a0', sample: '.option rvc\nla a0, values\nli a1, 3', begin: 'li t0, 0                # sum\nli t1, 0                # index\n1:\nslli t2, t1, 2\nadd t2, t2, a0\nlw t3, 0(t2)\nadd t0, t0, t3\naddi t1, t1, 1\nblt t1, a1, 1b\nmv t4, t0\nmv a0, t4\nret', body: 'li a5, 0                # sum\n1:\nlw a4, 0(a0)\nadd a5, a5, a4\naddi a0, a0, 4\naddi a1, a1, -1\nbnez a1, 1b\nmv a0, a5\nret', extra: '.data\nvalues: .word 1, 2, 3', bytes: 16, cases: [{ args: [[1, 2, 3], 3], result: 6 }, { args: [[-5], 1], result: -5 }, { args: [[10, 20, 30, 40], 2], result: 30 }] }),
    task({ id: 'count-instructions', title: 'Count the instructions', task: 'There are `a1` bytes of machine code at `a0`, with long and short instructions. Return how many instructions they are.', hint: 'Load a halfword with `lhu`. If its lowest two bits are both 1, the instruction has 4 bytes, otherwise 2.', call: 'count', doc: 'a0 = number of instructions in the a1 bytes at a0', sample: 'la a0, code\nli a1, 8', body: 'add a1, a0, a1          # end\nli t0, 0\nli t3, 3\n1:\nbgeu a0, a1, 3f\nlhu t1, 0(a0)\nandi t1, t1, 3\naddi a0, a0, 2\nbne t1, t3, 2f\naddi a0, a0, 2          # a long one\n2:\naddi t0, t0, 1\nj 1b\n3:\nmv a0, t0\nret', extra: '.data\n.align 2\ncode: .half 0x4505, 0x0513, 0x0050, 0x8082', cases: [{ args: [{ halves: [0x4505, 0x0513, 0x0050, 0x8082] }, 8], result: 3 }, { args: [{ halves: [0x4505, 0x8082] }, 4], result: 2 }, { args: [{ halves: [0x0513, 0x0053] }, 4], result: 1 }, { args: [{ halves: [0x8082] }, 0], result: 0 }] }),
  ]),
] }
