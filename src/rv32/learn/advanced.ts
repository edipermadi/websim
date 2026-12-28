import type { Unit } from '../../learn/types'
import { demo, layout, lesson, task, whole } from './frame'
import { LINK, MAIN, MAKEFILE } from './tools'

const BRANCHES = ['beq', 'bne', 'blt', 'bge', 'bltu', 'bgeu', 'bgt', 'beqz', 'j', 'jr', 'jalr']
const DIVIDE = ['div', 'divu', 'rem', 'remu']
const SAVED = Array.from({ length: 12 }, (_, k) => k)

/** Two tasks that take turns. The exercise leaves out the part that keeps the s registers. */
const tasks = (save: string, load: string) => `# print 1a2b3c
# first prepare the switch to the other task
la t0, stack_end - 64
la t1, letters
sw t1, 0(t0)            # its first "return" goes to letters
la t2, task_sp
sw t0, 0(t2)
# the main task prints numbers
li s0, 1
1:
mv a0, s0
li a7, 1
ecall
la a0, main_sp
lw a1, task_sp
call switch
addi s0, s0, 1
li t0, 4
bne s0, t0, 1b
li a7, 10
ecall

# the other task prints letters
letters:
li s0, 'a'
1:
mv a0, s0
li a7, 11
ecall
la a0, task_sp
lw a1, main_sp
call switch
addi s0, s0, 1
j 1b

# save this task, keep its sp at a0, and go on with the one whose sp is a1
switch:
addi sp, sp, -64
sw ra, 0(sp)
${save}sw sp, 0(a0)
mv sp, a1
lw ra, 0(sp)
${load}addi sp, sp, 64
ret

.data
main_sp: .word 0
task_sp: .word 0
.bss
.balign 16
.space 512
stack_end:`
const SWITCHING = tasks(SAVED.map((k) => `sw s${k}, ${4 * k + 4}(sp)\n`).join(''), SAVED.map((k) => `lw s${k}, ${4 * k + 4}(sp)\n`).join(''))

export const ADVANCED: Unit[] = [
  { title: 'Speed and secrets', level: 'Advanced', lessons: [
    lesson('fast-loops', 'Fast loops', 'Count instructions, and do more work in each round.', [
      'Most programs spend nearly all their time in a few short loops. So measure first, find that loop, and leave the rest of the program readable. The simulator counts the instructions. On a simple CPU, most take one cycle. Loads, multiplications and jumps may take more, and divisions many.',
      '**Move work out of the loop.** Constants and addresses that never change belong before it. **Use one register less**: compare the pointer with the end address, and you need no counter.',
      demo('la t0, values\nla t1, end              # one past the last\nli a0, 0\n1:\nlw t2, 0(t0)\nadd a0, a0, t2\naddi t0, t0, 4\nbne t0, t1, 1b          # 4 instructions a round\nli a7, 1\necall                   # print 36', '.data\nvalues: .word 1, 2, 3, 4, 5, 6, 7, 8\nend:'),
      'Only two of the four instructions do real work. **Unrolling** repeats the body, so that the pointer and the branch are needed less often:',
      demo('la t0, values\nla t1, end\nli a0, 0\n1:\nlw t2, 0(t0)\nlw t3, 4(t0)\nlw t4, 8(t0)\nlw t5, 12(t0)\nadd a0, a0, t2\nadd a0, a0, t3\nadd a0, a0, t4\nadd a0, a0, t5\naddi t0, t0, 16\nbne t0, t1, 1b          # 10 for four elements\nli a7, 1\necall                   # print 36', '.data\nvalues: .word 1, 2, 3, 4, 5, 6, 7, 8\nend:'),
      'That is 2.5 instructions for each element instead of 4. The four loads come first for a reason: many CPUs must wait if an instruction needs a value that was loaded just before it. With other work in between, the wait disappears.',
      'If the number of elements is no multiple of 4, handle the last few in a second, simple loop. Unrolling makes code longer, so do it only where it counts.',
      '**Several bytes at once.** A register holds four characters. This formula finds out whether one of the bytes of x is 0: `(x - 0x01010101) AND NOT x AND 0x80808080`. The result is 0 if there is none. Libraries use it to find the end of a string four bytes at a time.',
    ], [
      '**Clearing the screen.** A small display of 128 × 64 dots, one bit each, takes 1024 bytes. Byte by byte, that is 1024 stores. With words and unrolling, 64 rounds are enough:',
      demo('la t0, screen\nla t1, screen_end\nli a0, 0                # counts the rounds\n1:\nsw zero, 0(t0)\nsw zero, 4(t0)\nsw zero, 8(t0)\nsw zero, 12(t0)\naddi a0, a0, 1\naddi t0, t0, 16\nbne t0, t1, 1b\nli a7, 1\necall                   # print 64', '.bss\nscreen: .space 1024\nscreen_end:'),
    ], [
      ['Why not unroll every loop?', 'The code gets longer and harder to change. In a loop that runs rarely, nobody notices the gain.'],
      ['What goes wrong in the unrolled loop with 6 elements?', 'The pointer jumps past the end without ever being equal to it, so the loop goes on through memory.'],
    ], [
      task({ id: 'fast-sum', title: 'A faster sum', task: 'Return the sum of the `a1` words at `a0`. `a1` is a multiple of 4, and at least 4. For 32 words, take at most 90 instructions.', hint: 'Compute the end address first. Then load and add four words in each round.', call: 'sum', doc: 'a0 = sum of the a1 words at a0', sample: 'la a0, values\nli a1, 4', begin: 'li t0, 0\n1:\nlw t1, 0(a0)\nadd t0, t0, t1\naddi a0, a0, 4\naddi a1, a1, -1\nbnez a1, 1b\nmv a0, t0\nret', body: 'slli a1, a1, 2\nadd a1, a0, a1          # end\nli t0, 0\n1:\nlw t1, 0(a0)\nlw t2, 4(a0)\nlw t3, 8(a0)\nlw t4, 12(a0)\nadd t0, t0, t1\nadd t0, t0, t2\nadd t0, t0, t3\nadd t0, t0, t4\naddi a0, a0, 16\nbne a0, a1, 1b\nmv a0, t0\nret', extra: '.data\nvalues: .word 10, 20, 30, 40', steps: 90, cases: [{ args: [[10, 20, 30, 40], 4], result: 100 }, { args: [Array.from({ length: 32 }, (_, k) => k), 32], result: 496 }] }),
      task({ id: 'zero-byte', title: 'A zero among four bytes', task: 'Return 1 if at least one of the four bytes in `a0` is 0, otherwise 0. Do it without branches.', hint: 'Use the formula from the lesson, and `snez` at the end. Both constants need a register.', call: 'has_zero', doc: 'a0 = 1 if a byte of a0 is 0, else 0', sample: 'li a0, 0x41004243', body: 'li t0, 0x01010101\nsub t1, a0, t0\nnot t2, a0\nand t1, t1, t2\nli t0, 0x80808080\nand t1, t1, t0\nsnez a0, t1\nret', avoid: BRANCHES, cases: [{ args: [0x41004243], result: 1 }, { args: [0x41424344], result: 0 }, { args: [0], result: 1 }, { args: [0x80808080], result: 0 }, { args: [0x00ffffff], result: 1 }, { args: [0x01010100], result: 1 }, { args: [0xffffffff], result: 0 }] }),
    ]),
    lesson('constant-time', 'Code without branches', 'Choose with masks, so that the time gives nothing away.', [
      'A branch takes time in two ways. The CPU guesses which way it goes, and loses several cycles if it was wrong. And the time then **depends on the data**. That can be a security hole.',
      'Suppose a program compares a password character by character, and stops at the first difference. Then a wrong guess with a right first letter takes a little longer. An attacker who measures the time finds the password one letter at a time.',
      'Code that handles secrets must therefore always run the same instructions. It chooses with **masks** instead of branches. A mask is 0 or -1, that is, no bits or all bits:',
      demo('li t0, 111\nli t1, 222\nli t2, 1                # the condition: 0 or 1\nneg t2, t2              # t2 = -1\nxor a0, t0, t1\nand a0, a0, t2\nxor a0, a0, t1          # a0 = 111'),
      'This takes t0 if the condition is 1, and t1 if it is 0. If the mask is 0, the middle step gives 0, and `0 XOR t1` is t1. If it is all ones, `t0 XOR t1 XOR t1` is t0.',
      'Comparisons give the condition: [[slt]], [[sltu]], [[seqz]] and [[snez]] all return 0 or 1, always in the same time.',
      '**To compare secrets**, look at all bytes, and collect the differences with [[or]]. Only the final result says whether there were any.',
      '**Addresses leak too.** If a secret is used as an index, other programs may find out from the cache which address was read. And check your CPU: some multiply or divide faster if the numbers are small. The RISC-V extension Zkt is a promise that this does not happen for a list of instructions.',
    ], [
      '**Limiting a value.** Picture and sound programs keep each value between 0 and 255. This happens millions of times, on data that no CPU can predict. Without branches, it always takes the same time:',
      demo('li a0, 300\nsrai t0, a0, 31         # -1 if negative\nnot t0, t0\nand a0, a0, t0          # negative numbers become 0\nli t1, 255\nslt t0, t1, a0          # too large?\nneg t0, t0\nor a0, a0, t0           # then set all bits\nandi a0, a0, 255        # a0 = 255'),
    ], [
      ['Why does the time of a comparison reveal a password?', 'If it stops at the first difference, a longer time means that more characters were right.'],
      ['How do you turn a condition of 0 or 1 into a mask?', 'With `neg`: 0 stays 0, and 1 becomes -1, which is all ones.'],
    ], [
      task({ id: 'select', title: 'Choose without branching', task: 'Return `a0` if `a2` is not 0, otherwise `a1`. Use no branches, and always the same number of instructions. `a2` can be any number.', hint: '`snez` turns `a2` into 0 or 1.', call: 'select', doc: 'a0 = a0 if a2 is not 0, else a1', sample: 'li a0, 10\nli a1, 20\nli a2, 5', body: 'snez t0, a2\nneg t0, t0              # mask\nxor a0, a0, a1\nand a0, a0, t0\nxor a0, a0, a1\nret', avoid: BRANCHES, steady: true, cases: [{ args: [10, 20, 5], result: 10 }, { args: [10, 20, 0], result: 20 }, { args: [-1, 7, -8], result: -1 }, { args: [-1, 7, 0], result: 7 }] }),
      task({ id: 'same-secret', title: 'Compare secrets', task: 'Return 1 if the `a2` bytes at `a0` and at `a1` are the same, otherwise 0. The time may depend on the length, but not on the bytes. `a2` is at least 1.', hint: 'XOR each pair, and collect the results with `or` in one register. Look at it only after the loop, with `seqz`.', call: 'same', doc: 'a0 = 1 if the a2 bytes at a0 and a1 are equal', sample: 'la a0, one\nla a1, two\nli a2, 4', begin: '1:\nlbu t0, 0(a0)\nlbu t1, 0(a1)\nbne t0, t1, 2f\naddi a0, a0, 1\naddi a1, a1, 1\naddi a2, a2, -1\nbnez a2, 1b\nli a0, 1\nret\n2:\nli a0, 0\nret', body: 'li t2, 0                # all differences\n1:\nlbu t0, 0(a0)\nlbu t1, 0(a1)\nxor t0, t0, t1\nor t2, t2, t0\naddi a0, a0, 1\naddi a1, a1, 1\naddi a2, a2, -1\nbnez a2, 1b\nseqz a0, t2\nret', extra: '.data\none: .ascii "1234"\ntwo: .ascii "1234"', steady: true, cases: [{ args: ['1234', '1234', 4], result: 1 }, { args: ['1234', '9234', 4], result: 0 }, { args: ['1234', '1235', 4], result: 0 }, { args: ['1234', '4321', 4], result: 0 }] }),
    ]),
    lesson('fast-division', 'Dividing without dividing', 'Replace a slow division by a multiplication and a shift.', [
      'A division may take 30 cycles or more, a multiplication only a few. Compilers therefore never divide by a constant. They multiply by its **reciprocal**.',
      'To divide by 10, you could multiply by 0.1. There are no fractions here, so scale it up: 0.1 × 2³⁵ is 3435973836.8. Rounded up, that is `0xcccccccd`. Multiply by it, and then divide by 2³⁵, which is a shift. [[mulhu]] returns the upper 32 bits of the product, so it has already shifted by 32. Three more are left:',
      demo('li t0, 1234\nli t1, 0xcccccccd\nmulhu a0, t0, t1\nsrli a0, a0, 3          # a0 = 123'),
      'The rounding makes the result a tiny bit too large, but never enough to matter: this is exact for all 32-bit numbers. That has been proved, and for other divisors you need the right constant and shift:',
      { table: [['Divide by', 'Multiply by', 'Then shift right by'], ['3', '`0xaaaaaaab`', '1'], ['5', '`0xcccccccd`', '2'], ['10', '`0xcccccccd`', '3'], ['100', '`0x51eb851f`', '5'], ['1000', '`0x10624dd3`', '6']] },
      'Not every divisor fits this simple pattern. For 7, the constant would need 33 bits, and compilers add a correction. Let a compiler tell you the numbers.',
      '**The remainder** follows from the quotient: `x - 10 × q`.',
      '**Signed numbers and powers of two.** [[srai]] rounds down, so -7 shifted by 1 gives -4. [[div]] rounds toward zero and gives -3. To get the same with a shift, add the divisor minus 1 first, but only to negative numbers. The sign makes the mask for that:',
      demo('li a0, -7\nsrli t0, a0, 31         # t0 = 1\nadd a0, a0, t0          # a0 = -6\nsrai a0, a0, 1          # a0 = -3'),
    ], [
      '**Reading compiler output.** If you look at the machine code of a C program and find a strange number such as `0x51eb851f`, you have found a division by a constant. Here it splits an amount in cents:',
      demo("li s0, 1995\nli t1, 0x51eb851f\nmulhu a0, s0, t1\nsrli a0, a0, 5          # a0 = 19\nli t2, 100\nmul t2, a0, t2\nsub a1, s0, t2          # a1 = 95"),
    ], [
      ['Why does `mulhu` count as a shift by 32?', 'It drops the lower 32 bits of the 64-bit product.'],
      ['When is `srai` enough for a signed division by 8?', 'If the number is never negative, if it is a multiple of 8, or if you want to round down.'],
    ], [
      task({ id: 'last-digit', title: 'The last digit', task: 'Return the last decimal digit of the unsigned number `a0`, without a division instruction.', hint: 'Get the quotient by 10 as above. Multiply it by 10 and subtract that from the number.', call: 'last_digit', doc: 'a0 = a0 mod 10', sample: 'li a0, 1234', body: 'li t0, 0xcccccccd\nmulhu t0, a0, t0\nsrli t0, t0, 3          # quotient\nli t1, 10\nmul t0, t0, t1\nsub a0, a0, t0\nret', avoid: DIVIDE, steps: 20, cases: [{ args: [1234], result: 4 }, { args: [0], result: 0 }, { args: [10], result: 0 }, { args: [9], result: 9 }, { args: [4294967295], result: 5 }] }),
      task({ id: 'divide-by-eight', title: 'Divide a signed number by 8', task: 'Return `a0` divided by 8, rounded toward zero as `div` does. Use no division and no branches.', hint: 'Add 7 to negative numbers only: `srai` by 31 gives a mask, and `andi` with 7 cuts it.', call: 'eighth', doc: 'a0 = a0 / 8, rounded toward zero', sample: 'li a0, -20', body: 'srai t0, a0, 31\nandi t0, t0, 7          # 7 if negative\nadd a0, a0, t0\nsrai a0, a0, 3\nret', avoid: [...DIVIDE, ...BRANCHES], cases: [{ args: [-20], result: -2 }, { args: [20], result: 2 }, { args: [-8], result: -1 }, { args: [-7], result: 0 }, { args: [0], result: 0 }, { args: [-2147483648], result: -268435456 }] }),
    ]),
    lesson('fixed-point', 'Fractions without floating point', 'Calculate with fixed-point numbers.', [
      'RV32IM has no fractions. You can still calculate with them: agree that a number counts not ones, but smaller units. Prices in cents work like this. Computers prefer a power of two, since shifts are cheap.',
      'In the format **16.16**, a word counts units of 1/65536. The upper 16 bits are the whole part and the lower 16 the fraction. So 1.0 is `0x10000`, 1.5 is `0x18000`, and 0.25 is `0x4000`.',
      { table: [['Operation', 'How'], ['whole number to 16.16', 'shift left by 16'], ['back, rounded down', '`srai` by 16'], ['add, subtract, compare', 'as usual'], ['multiply', 'multiply to 64 bits, then shift right by 16'], ['divide by a whole number', 'as usual']] },
      '**Multiplication** needs care. The product counts units of 1/65536 of 1/65536, so shift it right by 16. But it has 64 bits. [[mulh]] gives the upper half and [[mul]] the lower one. The result is made from the middle:',
      demo('li t0, 0x18000          # 1.5\nli t1, 0x24000          # 2.25\nmulh t2, t0, t1         # upper half\nmul t3, t0, t1          # lower half\nslli t2, t2, 16\nsrli t3, t3, 16\nor a0, t2, t3           # a0 = 0x36000'),
      '`0x36000` is 3.375, as it should be.',
      'The largest number is just below 32768, and the smallest step about 0.000015. If you need other limits, choose another place for the point. **Floating point** moves it by itself, as you saw in the unit about it. But it needs the F extension, or library functions that are much slower.',
    ], [
      '**Smooth movement.** A figure in a game moves 1.25 dots per frame. The position is kept in 16.16, and only the whole part is used for drawing. After 10 frames it has moved by 12 dots, and the half is not lost:',
      demo('li s0, 0                # position\nli s1, 0x14000          # 1.25\nli s2, 10\n1:\nadd s0, s0, s1\naddi s2, s2, -1\nbnez s2, 1b\nsrai a0, s0, 16\nli a7, 1\necall                   # print 12'),
    ], [
      ['What is `0x28000` in 16.16?', '2.5: the whole part is 2, and `0x8000` is half of `0x10000`.'],
      ['How do you round to the nearest whole number?', 'Add a half, `0x8000`, and then shift right by 16.'],
    ], [
      task({ id: 'fixed-multiply', title: 'Multiply 16.16', task: 'Multiply the signed 16.16 numbers `a0` and `a1`. Return the 16.16 result, rounded down. It fits.', hint: 'Take the lower 16 bits of `mulh` and the upper 16 bits of `mul`.', call: 'fixmul', doc: 'a0 = a0 * a1, all in 16.16', sample: 'li a0, 0x18000\nli a1, 0x24000', body: 'mulh t0, a0, a1\nmul t1, a0, a1\nslli t0, t0, 16\nsrli t1, t1, 16\nor a0, t0, t1\nret', hex: true, cases: [{ args: [0x18000, 0x24000], result: 0x36000 }, { args: [-0x18000, 0x20000], result: -0x30000 }, { args: [0x10000, 0x12345], result: 0x12345 }, { args: [0x640000, 0x640000], result: 0x27100000 }, { args: [0, 5], result: 0 }] }),
      task({ id: 'square-root', title: 'Square root', task: 'Return the square root of the unsigned number `a0`, rounded down.', hint: 'Find the bits of the result one by one, from bit 15 down. Set a bit, square the result, and keep the bit if the square is not larger than `a0`.', call: 'root', doc: 'a0 = square root of a0, rounded down', sample: 'li a0, 1000', body: 'li t0, 0                # result\nli t1, 1 << 15          # bit to try\n1:\nor t2, t0, t1\nmul t3, t2, t2\nbgtu t3, a0, 2f\nmv t0, t2               # keep it\n2:\nsrli t1, t1, 1\nbnez t1, 1b\nmv a0, t0\nret', steps: 200, cases: [{ args: [1000], result: 31 }, { args: [0], result: 0 }, { args: [1], result: 1 }, { args: [1024], result: 32 }, { args: [1023], result: 31 }, { args: [4294967295], result: 65535 }] }),
    ]),
    lesson('checksums', 'Checksums and randomness', 'Mix bits with XOR and shifts.', [
      'Data gets damaged on the way: a bad cable, a scratch, a weak battery. So the sender adds a **checksum**, and the receiver computes it again. If the two differ, something is wrong.',
      'The simplest one adds or XORs all bytes. It notices one wrong byte, but not two bytes that changed places:',
      demo('la t0, data\nli t1, 4\nli a0, 0\n1:\nlbu t2, 0(t0)\nxor a0, a0, t2\naddi t0, t0, 1\naddi t1, t1, -1\nbnez t1, 1b\nli a7, 1\necall                   # print 4', '.data\ndata: .byte 1, 2, 3, 4'),
      '**CRC-32** is much better, and used for network packets, ZIP files and PNG pictures. The register starts with all ones. For each byte: XOR it into the lowest 8 bits. Then do this eight times: shift right by 1, and if a 1 fell out, XOR with `0xedb88320`. At the end, invert everything.',
      'The step "if a 1 fell out" needs no branch. The lowest bit makes a mask:',
      demo('li a0, 0x00000003\nli t0, 0xedb88320\nandi t1, a0, 1          # the bit that falls out\nneg t1, t1              # t1 = -1\nsrli a0, a0, 1\nand t1, t1, t0\nxor a0, a0, t1          # a0 = 0xedb88321'),
      'Fast versions prepare a table with 256 words and handle a whole byte in one step. A CRC finds accidents. It does **not** protect against people, who can simply compute it again.',
      '**Random numbers** come from the same tools. A generator keeps one word and mixes it with itself. The numbers look random, but the same start gives the same row. For secrets, use a real source of randomness.',
    ], [
      '**Which list?** To find a name quickly among thousands, programs compute a number from its letters, a **hash**, and look only in the list with that number. A simple hash multiplies by 31 and adds the next letter:',
      demo("la t0, name\nli a0, 0\nli t1, 31\n1:\nlbu t2, 0(t0)\nbeqz t2, 2f\nmul a0, a0, t1\nadd a0, a0, t2\naddi t0, t0, 1\nj 1b\n2:\nandi a0, a0, 15         # one of 16 lists\nli a7, 1\necall                   # print 14", '.data\nname: .asciz "ada"'),
    ], [
      ['Why does an XOR of all bytes not notice two swapped bytes?', 'The order does not matter for XOR. A CRC shifts between the bytes, so there it does.'],
      ['Can the xorshift generator in the exercise ever return 0?', 'Not if it starts with another number. If it starts with 0, it returns nothing but 0.'],
    ], [
      task({ id: 'crc32', title: 'CRC-32', task: 'Return the CRC-32 of the `a1` bytes at `a0`. For the text `123456789`, it is `0xcbf43926`. `a1` may be 0.', hint: 'Two loops: the outer one over the bytes, the inner one eight times. Start with -1 and end with `not`.', call: 'crc', doc: 'a0 = CRC-32 of the a1 bytes at a0', sample: 'la a0, text\nli a1, 9', body: 'li t0, -1               # the CRC\nli t4, 0xedb88320\nbeqz a1, 3f\n1:\nlbu t1, 0(a0)\nxor t0, t0, t1\nli t2, 8\n2:\nandi t3, t0, 1\nneg t3, t3              # mask\nand t3, t3, t4\nsrli t0, t0, 1\nxor t0, t0, t3\naddi t2, t2, -1\nbnez t2, 2b\naddi a0, a0, 1\naddi a1, a1, -1\nbnez a1, 1b\n3:\nnot a0, t0\nret', extra: '.data\ntext: .ascii "123456789"', hex: true, cases: [{ args: ['123456789', 9], result: 0xcbf43926 }, { args: ['', 0], result: 0 }, { args: ['a', 1], result: 0xe8b7be43 }] }),
      task({ id: 'xorshift', title: 'A random generator', task: '`a0` is the address of a word, the state. Change it in three steps: XOR it with itself shifted left by 13, then with itself shifted right by 17 (logical), then with itself shifted left by 5. Store the new state, and return it.', hint: 'Each step uses the result of the one before.', call: 'random', doc: 'a0 = next random number; the state is at a0', sample: 'la a0, state', body: 'lw t0, 0(a0)\nslli t1, t0, 13\nxor t0, t0, t1\nsrli t1, t0, 17\nxor t0, t0, t1\nslli t1, t0, 5\nxor t0, t0, t1\nsw t0, 0(a0)\nmv a0, t0\nret', extra: '.data\nstate: .word 1', cases: [{ args: [[1]], result: 270369, after: { 0: [270369] } }, { args: [[270369]], result: 67634689, after: { 0: [67634689] } }] }),
    ]),
  ] },
  { title: 'Machine code', level: 'Advanced', lessons: [
    lesson('encoding', 'Inside an instruction', 'Put an instruction together from its fields, and take it apart.', [
      'Every RV32IM instruction is one 32-bit word. Its fields always have the same places, which keeps the CPU simple: it can read the registers before it knows what the instruction does.',
      'This is the form for three registers, such as `add a0, a1, a2`:',
      { table: [['Bits', 'Field', 'For `add a0, a1, a2`'], ['31 to 25', 'funct7: which operation', '0'], ['24 to 20', 'second source', '12, since `a2` is x12'], ['19 to 15', 'first source', '11'], ['14 to 12', 'funct3: which operation', '0'], ['11 to 7', 'destination', '10'], ['6 to 0', 'opcode: which group', '`0x33`']] },
      'Together that is `0x00c58533`. A program can read its own code, so we can check:',
      demo('la t0, sample\nlw a0, 0(t0)            # a0 = 0x00c58533\nsrli a1, a0, 7\nandi a1, a1, 31         # a1 = 10\nsrli a2, a0, 20\nandi a2, a2, 31         # a2 = 12\nj 1f\nsample:\nadd a0, a1, a2\n1:'),
      '**Constants.** With an immediate, as in `addi`, the upper 12 bits hold the constant. Its sign is in bit 31, so a single `srai` by 20 unpacks it:',
      demo('la t0, sample\nlw a0, 0(t0)\nsrai a0, a0, 20         # a0 = -7\nj 1f\nsample:\naddi t0, t1, -7\n1:'),
      'Stores and branches have two sources and no destination. Their constant is split over the places that are left. In a branch, the bits even look shuffled. This is on purpose: most bits, and the sign above all, stay in the same place in all forms. Less hardware is needed to pick them out.',
      '[[formats|The reference]] shows all six forms, and each article has a diagram with the bits.',
    ], [
      '**Which instruction crashed?** When a program stops with an error, the system often shows the address and the word found there. With the fields you can tell what it was. This finds out whether a word is a load, whose opcode is 3:',
      demo('li a0, 0x0005a503       # from a crash report\nandi t0, a0, 0x7f\naddi t0, t0, -3\nseqz a1, t0             # a1 = 1\nsrli a2, a0, 15\nandi a2, a2, 31         # a2 = 11'),
      'So it was a load, and the address was in x11, which is `a1`. That register held a bad address.',
    ], [
      ['Why does a register number take 5 bits?', 'There are 32 registers, and 2 to the power 5 is 32.'],
      ['`sub` and `add` have the same opcode and funct3. What tells them apart?', 'Bit 30, in funct7. It is 1 for `sub`.'],
    ], [
      task({ id: 'encode-add', title: 'Build an add', task: 'Return the machine code of `add`. The register numbers are in `a0` (destination), `a1` (first source) and `a2` (second source).', hint: 'Shift each number to its place and join them with `or`. The rest is `0x33`.', call: 'encode_add', doc: 'a0 = code of add xA, xB, xC with A = a0, B = a1, C = a2', sample: 'li a0, 10\nli a1, 11\nli a2, 12', body: 'slli a0, a0, 7\nslli a1, a1, 15\nslli a2, a2, 20\nor a0, a0, a1\nor a0, a0, a2\nori a0, a0, 0x33\nret', hex: true, cases: [{ args: [10, 11, 12], result: 0x00c58533 }, { args: [0, 0, 0], result: 0x33 }, { args: [31, 31, 31], result: 0x01ff8fb3 }] }),
      task({ id: 'branch-distance', title: 'How far does it jump?', task: '`a0` is the machine code of a branch. Return the distance it jumps, in bytes, with its sign. Bit 31 of the code is bit 12 of the distance and its sign. Bits 30 to 25 are bits 10 to 5. Bits 11 to 8 are bits 4 to 1. Bit 7 is bit 11. Bit 0 of the distance is always 0.', hint: 'Unpack each of the four parts with shifts and `andi`, move it to its place, and join them. For the sign, `srai` by 31 and then `slli` by 12.', call: 'distance', doc: 'a0 = distance of the branch with code a0', sample: 'li a0, 0xfe051ee3', body: 'srai t0, a0, 31\nslli t0, t0, 12         # sign and bit 12\nsrli t1, a0, 25\nandi t1, t1, 0x3f\nslli t1, t1, 5          # bits 10 to 5\nor t0, t0, t1\nsrli t1, a0, 8\nandi t1, t1, 0xf\nslli t1, t1, 1          # bits 4 to 1\nor t0, t0, t1\nsrli t1, a0, 7\nandi t1, t1, 1\nslli t1, t1, 11         # bit 11\nor a0, t0, t1\nret', cases: [{ args: [0xfe051ee3 | 0], result: -4 }, { args: [0x00b50463], result: 8 }, { args: [0x000000e3], result: 2048 }, { args: [0x02000063], result: 32 }] }),
    ]),
    lesson('interpreter', 'A machine in the machine', 'Write an interpreter for a tiny language of your own.', [
      'The simulator you are using is a program that reads instructions and does what they say. You can write one too. Python and Java programs run in such an **interpreter**. Its heart is always the same loop:',
      { list: ['**Fetch** the next instruction and move the pointer on.', '**Decode** it: which operation is it?', '**Execute** it, and start again.'] },
      'Our language has instructions of one byte. It is a **stack machine**: values are pushed on a stack, and an operation takes the top two and pushes the result. So `2 + 3` becomes: push 2, push 3, add.',
      { table: [['Byte', 'Does'], ['0', 'stop'], ['1', 'push the next byte'], ['2', 'add the top two'], ['3', 'multiply the top two'], ['4', 'print the top one']] },
      'Here is the whole interpreter. It finds the code for each byte with a jump table:',
      demo('la s0, program          # the pc of our machine\nla s1, stack_end        # its stack pointer\nnext:\nlbu t0, 0(s0)           # fetch\naddi s0, s0, 1\nslli t0, t0, 2          # decode\nla t1, operations\nadd t1, t1, t0\nlw t1, 0(t1)\njr t1                   # execute\npush:\nlbu t0, 0(s0)\naddi s0, s0, 1\naddi s1, s1, -4\nsw t0, 0(s1)\nj next\nplus:\nlw t0, 0(s1)\nlw t1, 4(s1)\nadd t0, t0, t1\naddi s1, s1, 4\nsw t0, 0(s1)\nj next\ntimes:\nlw t0, 0(s1)\nlw t1, 4(s1)\nmul t0, t0, t1\naddi s1, s1, 4\nsw t0, 0(s1)\nj next\nshow:\nlw a0, 0(s1)\nli a7, 1\necall                   # print 20\nj next\nstop:', '.balign 4\noperations: .word stop, push, plus, times, show\n\n.data\nprogram: .byte 1, 2, 1, 3, 2, 1, 4, 3, 4, 0   # (2 + 3) * 4\n.bss\n.balign 4\nstack: .space 64\nstack_end:'),
      'Change the bytes after `program:` and run it again: you are now programming your own machine.',
      'An interpreter spends about ten instructions on each byte. That is why interpreted languages are slower. The remedy is to translate the bytes to machine code once, and then run that. This is what a just-in-time compiler does.',
    ], [
      '**Rules that can change.** Games, spreadsheets and network filters use small languages inside. The rules can then be replaced without a new program, and a mistake in them cannot crash the machine, because the interpreter checks every step. Checking the range of an operation takes two instructions:',
      demo('li t0, 9                # an unknown operation\nli t1, 5                # we know 0 to 4\nli a0, 1\nbltu t0, t1, 1f\nli a0, -1               # report an error\n1:\nli a7, 1\necall                   # print -1'),
    ], [
      ['Which bytes compute 7 × 7 and print it?', '1, 7, 1, 7, 3, 4, 0.'],
      ['Why is a stack machine easy to write a compiler for?', 'No one has to decide which register holds which value. Operands are always on top of the stack.'],
    ], [
      task({ id: 'run-bytes', title: 'Run a program of bytes', task: 'Run the program at `a0`. The bytes mean: 0 return the top of the stack, 1 push the next byte, 2 add, 3 subtract the top from the one below it, 4 multiply. The stack never holds more than 16 values. Return the result.', hint: 'Make room for 64 bytes on the stack and let `t0` be the stack pointer of your machine. With so few operations, a chain of comparisons works as well as a table.', call: 'run', doc: 'a0 = result of the byte program at a0', sample: 'la a0, program', body: 'addi sp, sp, -64\naddi t0, sp, 64         # the stack is empty\nnext:\nlbu t1, 0(a0)\naddi a0, a0, 1\nbeqz t1, stop\nli t2, 1\nbeq t1, t2, push\nlw t3, 0(t0)            # the top\nlw t4, 4(t0)            # the one below\naddi t0, t0, 4\nli t2, 2\nbeq t1, t2, plus\nli t2, 3\nbeq t1, t2, minus\nmul t3, t4, t3\nj store\nplus:\nadd t3, t4, t3\nj store\nminus:\nsub t3, t4, t3\nj store\npush:\nlbu t3, 0(a0)\naddi a0, a0, 1\naddi t0, t0, -4\nstore:\nsw t3, 0(t0)\nj next\nstop:\nlw a0, 0(t0)\naddi sp, sp, 64\nret', extra: '.data\nprogram: .byte 1, 2, 1, 3, 2, 0', cases: [{ args: [{ bytes: [1, 2, 1, 3, 2, 0] }], result: 5 }, { args: [{ bytes: [1, 10, 1, 4, 3, 0] }], result: 6 }, { args: [{ bytes: [1, 2, 1, 3, 2, 1, 4, 4, 0] }], result: 20 }, { args: [{ bytes: [1, 200, 0] }], result: 200 }, { args: [{ bytes: [1, 9, 1, 8, 1, 7, 4, 3, 0] }], result: -47 }] }),
    ]),
  ] },
  { title: 'Inside an operating system', level: 'Advanced', lessons: [
    lesson('allocator', 'Handing out memory', 'Give programs memory when they ask for it, and take it back.', [
      'A program often learns only while running how much memory it needs. A part of the system then hands out pieces of a large area, the **heap**. In C, this is `malloc` and `free`.',
      '**The simplest way** keeps one address: where the free part begins. Each request gets that address and moves it on. Round the size up to a multiple of 8, so that every piece is aligned:',
      demo('li a0, 5\ncall alloc\nmv s0, a0               # first piece\nli a0, 20\ncall alloc\nsub a0, a0, s0          # how far apart?\nli a7, 1\necall                   # print 8', '# a0 = address of a0 bytes\nalloc:\naddi a0, a0, 7\nandi a0, a0, -8         # round up\nlw t0, next\nadd t1, t0, a0\nsw t1, next, t2\nmv a0, t0\nret\n\n.data\nnext: .word heap\n.bss\n.balign 8\nheap: .space 1024'),
      'This is fast, but nothing can be given back, except all at once. For a job with a clear end, such as showing one web page, this is just right.',
      '**A free list.** If all pieces have the same size, giving back is easy. The free pieces form a linked list, and the link is stored in the piece itself, which nobody uses at the moment. To give out a piece, take the first of the list. To take it back, put it in front:',
      demo('la a0, block1\ncall free\nla a0, block2\ncall free\ncall take\nla t0, block2\nsub a0, a0, t0          # a0 = 0', '# give back the piece at a0\nfree:\nlw t0, head\nsw t0, 0(a0)            # it points to the rest\nsw a0, head, t1\nret\n\n# a0 = a free piece, or 0\ntake:\nlw a0, head\nbeqz a0, 1f\nlw t0, 0(a0)\nsw t0, head, t1\n1:\nret\n\n.data\nhead: .word 0\n.bss\n.balign 8\nblock1: .space 32\nblock2: .space 32'),
      'For pieces of any size, real allocators keep a list for each size, or split and join pieces. They also store the size just before each piece. A program that writes beyond its own piece destroys that number, and crashes much later, somewhere else. This makes such bugs hard to find.',
    ], [
      '**Messages.** A network device receives packets at any time. The program that receives them takes a buffer from a pool, fills it and passes it on. The one that handles it puts the buffer back. With a fixed number of buffers, a flood of packets cannot use up all the memory: when none is left, new packets are dropped.',
      demo('li s0, 3                # buffers left\nli s1, 5                # packets that arrive\nli a0, 0                # dropped\n1:\nbeqz s0, 2f\naddi s0, s0, -1         # take one\nj 3f\n2:\naddi a0, a0, 1\n3:\naddi s1, s1, -1\nbnez s1, 1b\nli a7, 1\necall                   # print 2'),
    ], [
      ['Why can the link be stored in the free piece itself?', 'Nobody uses that memory as long as it is free.'],
      ['What happens if a program gives back the same piece twice?', 'The list then contains it twice, and two parts of the program get the same memory.'],
    ], [
      task({ id: 'arena', title: 'Hand out in order', task: '`a0` is the number of bytes wanted, at least 1. `a1` is the address of two words: how many bytes are in use, and how many there are. Round the size up to a multiple of 8. If it fits, add it to the first word and return the old value of that word, which is the offset of the new piece. If not, change nothing and return -1.', hint: 'Compute the new total first, and compare it with the second word, unsigned.', call: 'reserve', doc: 'a0 = offset of a0 new bytes, or -1; a1 = address of used, size', sample: 'li a0, 5\nla a1, area', body: 'addi a0, a0, 7\nandi a0, a0, -8\nlw t0, 0(a1)            # used\nlw t1, 4(a1)            # size\nadd t2, t0, a0\nbgtu t2, t1, 1f\nsw t2, 0(a1)\nmv a0, t0\nret\n1:\nli a0, -1\nret', extra: '.data\narea: .word 16, 64', cases: [{ args: [5, [16, 64]], result: 16, after: { 1: [24, 64] } }, { args: [8, [0, 8]], result: 0, after: { 1: [8, 8] } }, { args: [1, [64, 64]], result: -1, after: { 1: [64, 64] } }, { args: [9, [56, 64]], result: -1, after: { 1: [56, 64] } }] }),
      task({ id: 'bitmap', title: 'A map of free blocks', task: 'The word at `a0` describes 32 blocks. A 1 bit means that the block is free. Find the free block with the lowest number, mark it as used, and return its number. If none is free, return -1.', hint: 'Test bit after bit from 0 up. To clear the lowest 1 bit, use `x AND (x - 1)`.', call: 'take_block', doc: 'a0 = number of a block taken from the map at a0, or -1', sample: 'la a0, map', body: 'lw t0, 0(a0)\nbeqz t0, 3f\naddi t1, t0, -1\nand t1, t0, t1          # clear the lowest 1\nsw t1, 0(a0)\nli a0, 0\n1:\nandi t1, t0, 1\nbnez t1, 2f\nsrli t0, t0, 1\naddi a0, a0, 1\nj 1b\n3:\nli a0, -1\n2:\nret', extra: '.data\nmap: .word 0b101000', cases: [{ args: [[0b101000]], result: 3, after: { 0: [0b100000] } }, { args: [[-1]], result: 0, after: { 0: [-2] } }, { args: [[-2147483648]], result: 31, after: { 0: [0] } }, { args: [[0]], result: -1, after: { 0: [0] } }] }),
    ]),
    lesson('tasks', 'Two tasks, one CPU', 'Switch between programs by exchanging registers and stacks.', [
      'Your computer runs hundreds of programs on a few CPUs. The trick: run one for a moment, store its registers, load those of another, and go on there. Neither notices anything.',
      'What must be stored? A task consists of its registers, its place in the code, and its stack. Suppose a task gives up the CPU by calling a function, `switch`. Then the rules for calls already help: the `a` and `t` registers may change in a call, so nobody expects to find them again. Only `ra`, `sp` and `s0` to `s11` are left: 14 words.',
      '`switch` puts 13 of them on the stack of the old task. Then it changes `sp`, and everything that follows happens on the stack of the new one. It loads the registers from there and returns, but to the place where the **new** task once called `switch`:',
      demoWhole(SWITCHING),
      'It prints `1a2b3c`. Both tasks use `s0`, and neither disturbs the other. Step through a switch and watch `sp` and `ra`.',
      '**The first time** needs preparation, because the new task has never called `switch`. So its stack is filled as if it had, with the start of the task in the place of `ra`.',
      'This is **cooperative**: a task that never calls `switch` keeps the CPU forever. Real systems let a timer interrupt the running task. Since that can happen at any instruction, they must store all 31 registers. You will do that in the lessons of the next unit.',
    ], [
      '**Go and async.** Languages with very light tasks, such as the goroutines of Go, do exactly this in their libraries. A switch costs some 30 instructions, and no call to the operating system. A program can have a hundred thousand of them, each waiting for a different network connection. The price is mostly memory for the stacks:',
      demo('li a0, 100000           # tasks\nsrli a1, a0, 10\nslli a1, a1, 1          # MB with 2 KB each, about\nmv a0, a1\nli a7, 1\necall                   # print 194'),
    ], [
      ['Why does `switch` not store `t0`?', 'It is called like a function, and callers do not rely on `t` registers after a call.'],
      ['Why does each task need its own stack?', 'Otherwise one task would overwrite the return addresses and variables of the other.'],
    ], [
      whole({ id: 'hunt-switch', title: 'Bug hunt: mixed-up tasks', task: 'This program should print `1a2b3c`, but `switch` forgets something: both tasks use `s0`. Repair `switch`. The frame of 64 bytes already has enough room.', hint: 'Store `s0` to `s11` at `4(sp)` to `48(sp)` before `sp` is saved, and load them after it has changed.', begin: tasks('', ''), body: SWITCHING, trials: [{ output: '1a2b3c' }] }),
      task({ id: 'next-task', title: 'Whose turn is it?', task: '`a0` is the number of the current task, 0 to 31. In `a1`, a 1 bit marks each task that is ready to run. Return the next ready task after the current one. After 31 comes 0, and the current task is the last choice. If none is ready, return -1.', hint: 'Add 1 and use `andi` with 31, so that 32 becomes 0. Try at most 32 times.', call: 'next_task', doc: 'a0 = next ready task after a0; ready ones are bits in a1', sample: 'li a0, 1\nli a1, 0b1011', body: 'li t0, 32\n1:\naddi a0, a0, 1\nandi a0, a0, 31\nsrl t1, a1, a0\nandi t1, t1, 1\nbnez t1, 2f\naddi t0, t0, -1\nbnez t0, 1b\nli a0, -1\n2:\nret', cases: [{ args: [1, 0b1011], result: 3 }, { args: [3, 0b1011], result: 0 }, { args: [0, 0b1011], result: 1 }, { args: [5, 1 << 5], result: 5 }, { args: [31, -2147483648], result: 31 }, { args: [7, 0], result: -1 }] }),
    ]),
    lesson('system', 'Asking the system', 'Understand what happens at ecall, and what the remaining instructions are for.', [
      'You have used [[ecall]] since the first lesson. Now to what it really does. A CPU has several **modes**. Your program runs in user mode, where it cannot touch the devices or the memory of other programs. The operating system runs in a mode that may do everything.',
      '`ecall` is the door between them. The CPU changes the mode and jumps to a fixed address in the system, which looks at `a7`, does the work, and returns to the instruction after the `ecall`. Such a planned interruption is a **trap**. The program cannot choose where to enter, and this is what keeps the system safe.',
      'The simulator plays the operating system here; in the next unit, you will. Two of its services are the same as in Linux: 64 writes bytes and 93 ends the program with a code. For 64, `a0` is 1 for the screen, `a1` the address, and `a2` the number of bytes:',
      demo('li a0, 1\nla a1, text\nli a2, 5\nli a7, 64\necall                   # print Hello\nli a0, 0                # 0 means: all went well\nli a7, 93\necall', '.data\ntext: .ascii "Hello, world"'),
      '**Faults are traps too.** If a program loads from a bad address, the CPU also jumps into the system. The system can stop the program, or repair the cause and try again. This is how a computer can pretend to have more memory than it has.',
      '**Three instructions are left:**',
      { table: [['Instruction', 'What for'], ['[[ebreak]]', 'a trap for the debugger. A breakpoint is an `ebreak` that the debugger puts over your instruction'], ['[[unimp]]', 'always an error. Put it where the program must never arrive'], ['[[fence]]', 'puts memory accesses in order, as other CPU cores and devices see them']] },
      '**Why order matters.** A fast CPU may do loads and stores in another order than you wrote them, if its own program cannot tell the difference. Another core can. Suppose one core writes a message and then sets a flag, and another waits for the flag. Without a fence, the flag may arrive before the message:',
      { code: layout('sw a0, 0(s0)            # the message\nfence rw, w             # everything before it first\nli t0, 1\nsw t0, 0(s1)            # the flag') },
      'The simulator has one core and keeps the order, so there `fence` does nothing. On a real computer, a missing one is a bug that shows up once a week.',
    ], [
      '**Exit codes.** Scripts and build tools decide by this number whether to go on: 0 means success, and anything else is an error. In a shell, `$?` shows it. A test program returns the number of failed tests:',
      demo('li s0, 0                # failures\nli a0, 6\nli t0, 7\nmul a0, a0, t0\nli t0, 42\nbeq a0, t0, 1f\naddi s0, s0, 1\n1:\nmv a0, s0               # a0 = 0\nli a7, 93\necall'),
    ], [
      ['Why can a program not simply jump into the operating system?', 'It could then enter in the middle, behind the checks. `ecall` always arrives at the same address.'],
      ['Where would you put `unimp`?', 'After a call that never returns, or in the case of a jump table that cannot happen. The program then stops right there, instead of running into the next function.'],
    ], [
      task({ id: 'write-text', title: 'Print with one service', task: 'Print the string at `a0`, which ends with a zero, using service 64 just once.', hint: 'Count the characters first. Then set `a0` to 1, `a1` to the address, `a2` to the length and `a7` to 64.', call: 'write_text', doc: 'print the string at a0', sample: 'la a0, text', then: '# nothing is returned', body: 'mv a1, a0\nli a2, 0\n1:\nadd t0, a1, a2\nlbu t0, 0(t0)\nbeqz t0, 2f\naddi a2, a2, 1\nj 1b\n2:\nli a0, 1\nli a7, 64\necall\nret', extra: '.data\ntext: .asciz "Done.\\n"', needs: ['ecall'], cases: [{ args: ['Done.'], output: 'Done.' }, { args: [''], output: '' }, { args: ['two words'], output: 'two words' }] }),
      task({ id: 'own-services', title: 'Your own system', task: 'Write the part of a system that chooses the service. `a7` is the number: 0 returns `a0` + `a1`, 1 returns the larger of the two (signed), 2 returns 0. For any other number, return -38, which is the code of Linux for "no such service".', hint: '`a7` is the eighth argument here. Its value may be anything, also negative.', call: 'serve', doc: 'a0 = result of service a7 for a0 and a1', sample: 'li a0, 3\nli a1, 4\nli a7, 0', body: 'li t0, 1\nbeqz a7, 1f\nbeq a7, t0, 2f\nli t0, 2\nli a0, 0\nbeq a7, t0, 3f\nli a0, -38\nret\n1:\nadd a0, a0, a1\nret\n2:\nbge a0, a1, 3f\nmv a0, a1\n3:\nret', cases: [{ args: [3, 4, 0, 0, 0, 0, 0, 0], result: 7 }, { args: [3, 4, 0, 0, 0, 0, 0, 1], result: 4 }, { args: [-3, -4, 0, 0, 0, 0, 0, 1], result: -3 }, { args: [3, 4, 0, 0, 0, 0, 0, 2], result: 0 }, { args: [3, 4, 0, 0, 0, 0, 0, 3], result: -38 }, { args: [3, 4, 0, 0, 0, 0, 0, -1], result: -38 }] }),
    ]),
  ] },
  { title: 'After the course', lessons: [
    { id: 'tools', title: 'On your own computer', goal: 'Build a program with GNU tools, run it in QEMU and debug it with GDB.', blocks: [
      'So far, everything ran in this page. Real projects use separate tools: an **assembler** makes object files, a **linker** joins them and places them in memory, and the result runs on a board or in an emulator. QEMU can emulate a whole RISC-V computer, so you need no hardware.',
      '**The short way.** The **QEMU** button of the simulator downloads your program with everything around it: start code, a Makefile, the services of `ecall`, and a C library with `printf`. Unpack it and type `make run`. The rest of this section does the same by hand, so that you know what is needed.',
      'On Debian or Ubuntu, this installs what you need. The tools are named after the 64-bit version, but they also build for 32 bits.',
      { plain: true, code: 'sudo apt install make gcc-riscv64-unknown-elf \\\n                 qemu-system-misc gdb-multiarch' },
      'Put these three files in an empty folder. `main.s` is your program. The others stay the same from one project to the next.',
      { file: 'main.s', plain: true, code: MAIN },
      { file: 'link.ld', plain: true, code: LINK },
      { file: 'Makefile', plain: true, code: MAKEFILE },
      'The indented lines in the `Makefile` must start with a tab. The download keeps the tabs, but copying the text through some editors does not.',
      '**There is no system here.** Your program is the only one on this computer, so nobody answers an [[ecall]]. It talks to the devices itself. To print a character, it stores it at the address `0x10000000`, where the serial port of this machine is. To switch the computer off, it stores `0x5555` at `0x100000`. It must also set `sp` itself.',
      '**Run it.** This prints `The sum is 100` and returns to the shell. If a program of yours never ends, press Ctrl-A and then X to leave QEMU.',
      { plain: true, code: 'make run' },
      '**Debug it.** QEMU waits before the first instruction, and GDB connects to it. Use two terminals:',
      { plain: true, code: 'make debug      # first terminal\nmake gdb        # second terminal' },
      { table: [['GDB command', 'Does'], ['`layout regs`', 'shows the registers above the source; Ctrl-X and then A closes the view'], ['`break sum`', 'stops when the program gets to `sum`'], ['`continue`', 'runs on to the next stop'], ['`info registers a0 a1`', 'prints registers; without names, all of them'], ['`x/4dw $a0`', 'prints 4 words in decimal from the address in `a0`'], ['`stepi`', 'runs one instruction; Enter repeats it'], ['`nexti`', 'the same, but runs a whole function at a `call`']] },
    ], quiz: [
      ['Why does `ecall` not print anything here?', 'There is no operating system to answer it. The CPU jumps to the address for traps, and nothing useful is there.'],
    ], exercises: [] },
    { id: 'next', title: 'Where to go from here', goal: 'Know what else there is.', blocks: [
      'You now know the whole of RV32IM, and the extensions for atomic instructions (A), floating point (F, D and Zfh), bit manipulation (Zba, Zbb, Zbc, Zbs and Zicond), short instructions (C and Zcb), code that changes (Zifencei), and integers in vectors (V). RISC-V grows by adding such **extensions**. What you learned stays valid in all of them. [[extensions|The reference]] has the list.',
      { table: [['Name', 'Adds'], ['Zicsr', 'all control registers, for timers, interrupts and modes. You have met those for floating point'], ['V', 'more for vectors: comparisons, sums over a register, moving elements, and floating point'], ['Zvbb, Zvkned', 'bit manipulation and encryption with vectors']] },
      '**64 bits.** RV64 is the same instruction set with wider registers. `ld` and `sd` load and store 8 bytes, and names with a `w` at the end, such as `addw`, calculate with 32 bits. Computers that run Linux use this version.',
      '**Things to do next:**',
      { list: ['Read the output of a compiler. Write a small C function and build it with `-O2 -S`. You can now follow every line.', 'Get a small board with a RISC-V microcontroller, and let a lamp blink without any library.', 'Take the interpreter from this course, and extend it until it runs a few RV32 instructions. You know all of their fields.', 'If you know ARM or want to, [[from-arm|compare the two]].'] },
    ], quiz: [], exercises: [] },
  ] },
]
/** A program with its own ending. */
function demoWhole(code: string) {
  return { code: layout(code), run: true as const }
}
