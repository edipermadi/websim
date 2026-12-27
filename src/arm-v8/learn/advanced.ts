import type { Unit } from '../../learn/types'
import { demo, layout, lesson, task, whole } from './frame'
import { LINK, LINUX, MAIN, MAKEFILE } from './tools'

const PAIRS = [[21, 22, 16], [23, 24, 32], [25, 26, 48], [27, 28, 64], [29, 30, 80]]

/** Two tasks that take turns. The exercise leaves out some of the registers. */
const tasks = (pairs: number[][]) => `// print 1a2b3c
// first prepare the switch to the other task
ldr x9, =stack_end - 96
adr x10, letters
str x10, [x9, #88]      // its first "return" goes to letters
ldr x11, =task_sp
str x9, [x11]
// the main task prints numbers
mov x19, #1
1:
mov x0, x19
svc #2
ldr x0, =main_sp
ldr x1, =task_sp
ldr x1, [x1]
bl switch
add x19, x19, #1
cmp x19, #4
b.ne 1b
mov x8, #93
svc #0

// the other task prints letters
letters:
mov x19, #'a'
1:
mov x0, x19
svc #1
ldr x0, =task_sp
ldr x1, =main_sp
ldr x1, [x1]
bl switch
add x19, x19, #1
b 1b

// save this task, keep its sp at x0, and go on with the one whose sp is x1
switch:
sub sp, sp, #96
${pairs.map(([a, b, at]) => `stp x${a}, x${b}, [sp, #${at}]\n`).join('')}mov x9, sp
str x9, [x0]
mov sp, x1
${pairs.map(([a, b, at]) => `ldp x${a}, x${b}, [sp, #${at}]\n`).join('')}add sp, sp, #96
ret

.data
main_sp: .xword 0
task_sp: .xword 0
.bss
.balign 16
.space 512
stack_end:`
const SWITCHING = tasks([[19, 20, 0], ...PAIRS])

export const ADVANCED: Unit[] = [
  { title: 'Speed and secrets', level: 'Advanced', lessons: [
    lesson('fast-loops', 'Fast loops', 'Count instructions, and do more work in each round.', [
      'Most programs spend nearly all their time in a few short loops. So measure first, find that loop, and leave the rest of the program readable. The simulator counts the instructions. A large CPU runs several of them per cycle, but only if they do not wait for each other.',
      '**Move work out of the loop.** Constants and addresses that never change belong before it. **Load and move on in one**: the forms with an offset after the brackets save an addition.',
      demo('ldr x1, =values\nmov x2, #8\nmov x0, #0\n1:\nldr x3, [x1], #8\nadd x0, x0, x3\nsubs x2, x2, #1\nb.ne 1b                 // 4 instructions a round\nsvc #2                  // print 36', '.data\nvalues: .xword 1, 2, 3, 4, 5, 6, 7, 8'),
      'Only two of the four instructions do real work. **Unrolling** repeats the body, so that the counter and the branch are needed less often. With [[ldp]], one load gets two values:',
      demo('ldr x1, =values\nmov x2, #8\nmov x0, #0\nmov x9, #0\n1:\nldp x3, x4, [x1], #32\nldp x5, x6, [x1, #-16]\nadd x0, x0, x3\nadd x9, x9, x4\nadd x0, x0, x5\nadd x9, x9, x6\nsubs x2, x2, #4\nb.ne 1b                 // 8 for four elements\nadd x0, x0, x9\nsvc #2                  // print 36', '.data\nvalues: .xword 1, 2, 3, 4, 5, 6, 7, 8'),
      'There are now **two sums**, `x0` and `x9`. Why? Each addition to a sum must wait for the one before it. With two sums, two chains run side by side. On a large CPU this matters more than the number of instructions.',
      'If the number of elements is no multiple of 4, handle the last few in a second, simple loop. Unrolling makes code longer, so do it only where it counts. And for rows of small numbers, [[vectors|NEON]] beats it.',
      '**Memory is slow.** A load that misses all caches costs as much as hundreds of additions. Going through memory in order is fast, because the CPU sees the pattern and loads ahead. Jumping around in it is slow, whatever the instructions.',
    ], [
      '**Clearing memory.** New memory must be cleared, and programs ask for a lot of it. [[stp]] with the zero register clears 16 bytes in one instruction, without any other register:',
      demo('ldr x1, =buffer\nmov x2, #1024\nmov x0, #0              // counts the rounds\n1:\nstp xzr, xzr, [x1], #16\nadd x0, x0, #1\nsubs x2, x2, #16\nb.ne 1b\nsvc #2                  // print 64', '.bss\nbuffer: .space 1024'),
    ], [
      ['Why not unroll every loop?', 'The code gets longer and harder to change. In a loop that runs rarely, nobody notices the gain.'],
      ['Why can two sums be faster than one, with the same number of additions?', 'The CPU can do two additions at once if neither needs the result of the other.'],
    ], [
      task({ id: 'fast-sum', title: 'A faster sum', task: 'Return the sum of the `x1` doublewords at `x0`, without NEON. `x1` is a multiple of 4, and at least 4. For 32 elements, take at most 75 instructions.', hint: 'Load four elements with two `ldp` in each round.', call: 'sum', doc: 'x0 = sum of the x1 doublewords at x0', sample: 'ldr x0, =values\nmov x1, #4', begin: 'mov x2, #0\n1:\nldr x3, [x0], #8\nadd x2, x2, x3\nsubs x1, x1, #1\nb.ne 1b\nmov x0, x2\nret', body: 'mov x2, #0\nmov x7, #0\n1:\nldp x3, x4, [x0], #16\nldp x5, x6, [x0], #16\nadd x2, x2, x3\nadd x7, x7, x4\nadd x2, x2, x5\nadd x7, x7, x6\nsubs x1, x1, #4\nb.ne 1b\nadd x0, x2, x7\nret', extra: '.data\nvalues: .xword 10, 20, 30, 40', steps: 75, avoid: ['addv', 'addp', 'add-vector'], cases: [{ args: [[10, 20, 30, 40], 4], result: 100 }, { args: [Array.from({ length: 32 }, (_, k) => k), 32], result: 496 }] }),
    ]),
    lesson('constant-time', 'Code that keeps secrets', 'Let the time of a function give nothing away.', [
      'A branch takes time in two ways. The CPU guesses which way it goes, and loses many cycles if it was wrong. And the time then **depends on the data**. That can be a security hole.',
      'Suppose a program compares a password character by character, and stops at the first difference. Then a wrong guess with a right first letter takes a little longer. An attacker who measures the time finds the password one letter at a time.',
      'Code that handles secrets must therefore always run the same instructions. [[csel]] and its relatives are made for this: they always read both values.',
      demo('mov x1, #111\nmov x2, #222\nmov x3, #1              // the secret condition\ncmp x3, #0\ncsel x0, x1, x2, ne     // x0 = 111'),
      '**Masks** do the same for longer data. [[csetm]] turns a condition into all ones or all zeros. This swaps two values if the mask is set, and does the same work if not:',
      demo('mov x0, #111\nmov x1, #222\nmov x3, #1\ncmp x3, #0\ncsetm x4, ne            // x4 = -1\neor x5, x0, x1\nand x5, x5, x4\neor x0, x0, x5          // x0 = 222\neor x1, x1, x5          // x1 = 111'),
      '**To compare secrets**, look at all bytes, and collect the differences with [[orr]]. Only the final result says whether there were any.',
      '**Addresses leak too.** If a secret is used as an index, other programs may find out from the cache which address was read. So a table of secrets must be read as a whole. And some CPUs multiply or divide faster if the numbers are small. ARM lists the instructions whose time never depends on the data, and newer CPUs have a switch for it, called DIT.',
    ], [
      '**Encryption** often swaps two numbers or not, depending on one bit of the key. The attacker must not learn which. Real libraries contain the swap above, for numbers of four registers or more. A choice between two registers is the simplest case:',
      demo('mov x9, #0b1011         // the key\nmov x0, #1\nmov x10, #4             // bits, always all of them\n1:\nlsl x1, x0, #1          // one way\nadd x2, x1, #1          // the other way\ntst x9, #1\ncsel x0, x2, x1, ne\nlsr x9, x9, #1\nsubs x10, x10, #1\nb.ne 1b\nmov x3, x0              // x3 = 0b11101'),
      'The branch of the loop is harmless: how often it runs does not depend on the key.',
    ], [
      ['Why does the time of a comparison reveal a password?', 'If it stops at the first difference, a longer time means that more characters were right.'],
      ['Is every branch forbidden in such code?', 'No, only those that depend on a secret. A loop over a fixed length is fine.'],
    ], [
      task({ id: 'same-secret', title: 'Compare secrets', task: 'Return 1 if the `x2` bytes at `x0` and at `x1` are the same, otherwise 0. The time may depend on the length, but not on the bytes. `x2` is at least 1.', hint: 'XOR each pair, and collect the results with `orr` in one register. Look at it only after the loop, with `cset`.', call: 'same', doc: 'x0 = 1 if the x2 bytes at x0 and x1 are equal', sample: 'ldr x0, =one\nldr x1, =two\nmov x2, #4', begin: '1:\nldrb w3, [x0], #1\nldrb w4, [x1], #1\ncmp w3, w4\nb.ne 2f\nsubs x2, x2, #1\nb.ne 1b\nmov x0, #1\nret\n2:\nmov x0, #0\nret', body: 'mov w5, #0              // all differences\n1:\nldrb w3, [x0], #1\nldrb w4, [x1], #1\neor w3, w3, w4\norr w5, w5, w3\nsubs x2, x2, #1\nb.ne 1b\ncmp w5, #0\ncset x0, eq\nret', extra: '.data\none: .ascii "1234"\ntwo: .ascii "1234"', steady: true, cases: [{ args: ['1234', '1234', 4], result: 1 }, { args: ['1234', '9234', 4], result: 0 }, { args: ['1234', '1235', 4], result: 0 }, { args: ['1234', '4321', 4], result: 0 }] }),
      task({ id: 'maybe-swap', title: 'Swap, or not', task: 'If `x2` is not 0, exchange the doublewords at the addresses `x0` and `x1`. If it is 0, change nothing. Always run the same instructions, and do not branch.', hint: 'Load both. After `cmp x2, #0`, two `csel` choose what to store at each place. Then store both, in any case.', call: 'maybe_swap', doc: 'exchange the doublewords at x0 and x1 if x2 is not 0', sample: 'ldr x0, =first\nldr x1, =second\nmov x2, #1', then: 'ldr x1, =first\nldr x0, [x1]\nsvc #2                  // should print 222', body: 'ldr x3, [x0]\nldr x4, [x1]\ncmp x2, #0\ncsel x5, x4, x3, ne\ncsel x6, x3, x4, ne\nstr x5, [x0]\nstr x6, [x1]\nret', extra: '.data\nfirst:  .xword 111\nsecond: .xword 222', steady: true, avoid: ['b', 'b.eq', 'cbz', 'tbz'], cases: [{ args: [[111], [222], 1], after: { 0: [222], 1: [111] } }, { args: [[111], [222], 0], after: { 0: [111], 1: [222] } }, { args: [[-1], [5], 0x100000000], after: { 0: [5], 1: [-1] } }] }),
    ]),
    lesson('fast-division', 'Dividing without dividing', 'Replace a slow division by a multiplication and a shift.', [
      'A division takes several times as long as a multiplication. Compilers therefore never divide by a constant. They multiply by its **reciprocal**.',
      'To divide by 10, you could multiply by 0.1. There are no fractions here, so scale it up: 0.1 × 2⁶⁷, rounded up, is `0xcccccccccccccccd`. Multiply by it, and then divide by 2⁶⁷, which is a shift. `umulh` returns the upper 64 bits of the product, so it has already shifted by 64. Three more are left:',
      demo('mov x1, #1234\nldr x2, =0xcccccccccccccccd\numulh x0, x1, x2\nlsr x0, x0, #3          // x0 = 123'),
      'The rounding makes the result a tiny bit too large, but never enough to matter: this is exact for all 64-bit numbers. That has been proved, and for other divisors you need the right constant and shift:',
      { table: [['Divide by', 'Multiply by', 'Then shift right by'], ['3', '`0xaaaaaaaaaaaaaaab`', '1'], ['5', '`0xcccccccccccccccd`', '2'], ['10', '`0xcccccccccccccccd`', '3'], ['100', 'shift right by 2 first, then `0x28f5c28f5c28f5c3`', '2']] },
      'Not every divisor is this simple. Let a compiler tell you the numbers.',
      '**The remainder** follows from the quotient with [[msub]], as always.',
      '**Signed numbers and powers of two.** [[asr]] rounds down, so -7 shifted by 1 gives -4. [[sdiv]] rounds toward zero and gives -3. To get the same with a shift, add the divisor minus 1 first, but only to negative numbers:',
      demo('mov x1, #-20            // divide by 8\nadd x2, x1, #7\ncmp x1, #0\ncsel x1, x2, x1, lt     // x1 = -13\nasr x0, x1, #3          // x0 = -2'),
    ], [
      '**Reading compiler output.** If you look at the machine code of a C program and find a strange number such as `0x28f5c28f5c28f5c3`, you have found a division by a constant. Here it splits an amount in cents:',
      demo('mov x1, #1995\nldr x2, =0x28f5c28f5c28f5c3\nlsr x0, x1, #2\numulh x0, x0, x2\nlsr x0, x0, #2          // x0 = 19\nmov x3, #100\nmsub x1, x0, x3, x1     // x1 = 95'),
    ], [
      ['Why does `umulh` count as a shift by 64?', 'It drops the lower 64 bits of the 128-bit product.'],
      ['When is `asr` enough for a signed division by 8?', 'If the number is never negative, if it is a multiple of 8, or if you want to round down.'],
    ], [
      task({ id: 'last-digit', title: 'The last digit', task: 'Return the last decimal digit of the unsigned number `x0`, without a division instruction.', hint: 'Get the quotient by 10 as above. Then use `msub` for the remainder.', call: 'last_digit', doc: 'x0 = x0 mod 10', sample: 'mov x0, #1234', body: 'ldr x1, =0xcccccccccccccccd\numulh x1, x0, x1\nlsr x1, x1, #3          // quotient\nmov x2, #10\nmsub x0, x1, x2, x0\nret', avoid: ['udiv', 'sdiv'], steps: 20, cases: [{ args: [1234], result: 4 }, { args: [0], result: 0 }, { args: [10], result: 0 }, { args: [9], result: 9 }, { args: [-1], result: 5 }] }),
    ]),
    lesson('checksums', 'Checksums and hashes', 'Protect data with CRC instructions, and mix bits.', [
      'Data gets damaged on the way: a bad cable, a scratch, a weak battery. So the sender adds a **checksum**, and the receiver computes it again. If the two differ, something is wrong.',
      'The simplest one adds or XORs all bytes. It notices one wrong byte, but not two bytes that changed places. **CRC-32** is much better, and used for network packets, ZIP files and PNG pictures.',
      'ARMv8 has instructions for it. [[crc32b]] takes the checksum so far and one byte. `crc32h`, `crc32w` and `crc32x` take 2, 4 or 8 bytes at once:',
      demo("mov w0, #-1             // start with all ones\nmov w1, #'a'\ncrc32b w0, w0, w1\nmvn w0, w0              // x0 = 0xe8b7be43"),
      'By convention, a CRC-32 starts with all ones, and is inverted at the end.',
      'There is a second version with another formula, CRC-32C, for storage and networks: [[crc32cb]] and its relatives. The two give different results, so both sides must use the same.',
      demo("mov w0, #-1\nmov w1, #'a'\ncrc32cb w0, w0, w1\nmvn w0, w0              // x0 = 0xc1d04330"),
      'A CRC finds accidents. It does **not** protect against people, who can simply compute it again.',
      '**Hashes** mix the bits of a value so that similar inputs give very different results. Programs use them to find things quickly in large tables. A good mixer needs only a few shifts, XORs and multiplications:',
      demo('mov x0, #1\neor x0, x0, x0, lsr #33\nldr x1, =0xff51afd7ed558ccd\nmul x0, x0, x1\neor x0, x0, x0, lsr #33 // x0 = 0xff51afd792fd5b26'),
    ], [
      '**Which list?** To find a name quickly among thousands, programs compute a hash from its letters, and look only in the list with that number. This simple hash multiplies by 31 and adds the next letter. `x × 31 + c` is `(x << 5) - x + c`:',
      demo('ldr x1, =name\nmov x0, #0\n1:\nldrb w2, [x1], #1\ncbz w2, 2f\nsub x2, x2, x0\nadd x0, x2, x0, lsl #5\nb 1b\n2:\nand x0, x0, #15         // one of 16 lists\nsvc #2                  // print 14', '.data\nname: .asciz "ada"'),
    ], [
      ['Why does an XOR of all bytes not notice two swapped bytes?', 'The order does not matter for XOR. A CRC shifts between the bytes, so there it does.'],
      ['Can `crc32x` replace eight `crc32b`?', 'Yes, for the eight bytes of a doubleword as they lie in memory. The result is the same.'],
    ], [
      task({ id: 'crc32', title: 'CRC-32', task: 'Return the CRC-32 of the `x1` bytes at `x0` in `w0`. For the text `123456789`, it is `0xcbf43926`. `x1` may be 0.', hint: 'Start with -1, use `crc32b` for each byte, and end with `mvn`.', call: 'crc', doc: 'w0 = CRC-32 of the x1 bytes at x0', sample: 'ldr x0, =text\nmov x1, #9', body: 'mov w2, #-1\ncbz x1, 2f\n1:\nldrb w3, [x0], #1\ncrc32b w2, w2, w3\nsubs x1, x1, #1\nb.ne 1b\n2:\nmvn w0, w2\nret', extra: '.data\ntext: .ascii "123456789"', hex: true, needs: ['crc32b'], cases: [{ args: ['123456789', 9], w: 0xcbf43926 }, { args: ['', 0], w: 0 }, { args: ['a', 1], w: 0xe8b7be43 }] }),
      task({ id: 'fast-crc', title: 'CRC-32, eight bytes at a time', task: 'Do the same for `x1` bytes, where `x1` is a multiple of 8 and at least 8. For 64 bytes, take at most 40 instructions.', hint: 'Load doublewords and use `crc32x w2, w2, x3`.', call: 'crc_fast', doc: 'w0 = CRC-32 of the x1 bytes at x0', sample: 'ldr x0, =text\nmov x1, #8', body: 'mov w2, #-1\n1:\nldr x3, [x0], #8\ncrc32x w2, w2, x3\nsubs x1, x1, #8\nb.ne 1b\nmvn w0, w2\nret', extra: '.data\ntext: .ascii "12345678"', hex: true, steps: 40, cases: [{ args: ['12345678', 8], w: 0x9ae0daaf }, { args: [{ bytes: Array(64).fill(0) }, 64], w: 0x758d6336 }] }),
    ]),
    lesson('encryption', 'Encryption and secure hashes', 'Use the AES and SHA instructions.', [
      'A CRC finds accidents, but does not stop people. **Encryption** hides data from everybody without the key, and a **secure hash** is a fingerprint that nobody can forge. Every web page you open uses both.',
      'The usual method for encryption is **AES**. It turns 16 bytes into 16 others, in 10 rounds that each use another **round key**. A round replaces every byte with the help of a table, shifts the rows, and mixes the columns. Two instructions do all of it: [[aese]] and [[aesmc]].',
      demo('ldr q0, block\nldr q1, key\naese v0.16b, v1.16b\naesmc v0.16b, v0.16b    // q0 = 0x4c2606287ad3f8489a19cbe0e5816604', '.balign 16\nblock: .byte 0x32, 0x43, 0xf6, 0xa8, 0x88, 0x5a, 0x30, 0x8d\n       .byte 0x31, 0x31, 0x98, 0xa2, 0xe0, 0x37, 0x07, 0x34\nkey:   .byte 0x2b, 0x7e, 0x15, 0x16, 0x28, 0xae, 0xd2, 0xa6\n       .byte 0xab, 0xf7, 0x15, 0x88, 0x09, 0xcf, 0x4f, 0x3c'),
      'This is the first round of the example in the AES standard, which has the same bytes. In memory the first byte comes first, but `q0` shows it at the end.',
      '`aese` combines the block with the round key **before** the rest. Nine rounds need a pair of `aese` and `aesmc`. The last round has only `aese`, and one more round key is combined with [[eor-vector|eor]]. That makes 11 round keys, which are calculated from the real key once.',
      'To decrypt, go backwards with [[aesd]] and [[aesimc]].',
      '**Why not write it with a table?** Loading from a table takes longer if the entry is not in the cache. Others can measure that and learn the key, as the lesson "Code that keeps secrets" shows. The instructions always take the same time, and are much faster.',
      '**SHA-256** reads 64 bytes at a time and stirs them into a state of 8 words. [[sha256h]] and `sha256h2` do four rounds: one gives the first half of the new state, and the other the second. Both need the old state, so keep a copy:',
      demo('ldr q0, abcd\nldr q1, efgh\nldr q2, words\nmov v3.16b, v0.16b      // keep the old half\nsha256h q0, q1, v2.4s\nsha256h2 q1, q3, v2.4s\nfmov w0, s0             // w0 = 0xd550f666\nfmov w1, s1             // w1 = 0x24e00850', '.balign 16\nabcd:  .word 0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a\nefgh:  .word 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19\nwords: .word 0xa3ec9318, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5'),
      'The third operand holds four words of the message with four constants added. [[sha256su0]] and `sha256su1` calculate the words for later rounds. SHA-1 is an older hash with instructions of its own, such as [[sha1c]], [[sha1h]] and [[sha1su0]]. It is no longer safe.',
      '**Two warnings.** Not every CPU has these instructions: the Raspberry Pi 3 and 4 do not. And in real programs, use a well-known library. Encryption that works can still be unsafe, for example if each block is encrypted by itself.',
    ], [
      '**Checking a password.** A server does not store passwords, only their hashes. Two hashes must be compared in the same time whether they differ early or late. [[cmeq]] compares all 16 bytes at once, and [[uminv]] tells whether all were equal:',
      demo('ldr q0, stored\nldr q1, given\ncmeq v0.16b, v0.16b, v1.16b\numinv b0, v0.16b\nfmov w0, s0\nand x0, x0, #1          // 1 if equal\nsvc #2                  // print 0', '.balign 16\nstored: .byte 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16\ngiven:  .byte 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17'),
    ], [
      ['Why does AES with 10 rounds need 11 round keys?', '`aese` combines a key at the start of each round, and one more follows after the last round. Otherwise anybody could undo the last steps without a key.'],
      ['What goes wrong if you call `sha256h` and then `sha256h2` without a copy?', '`sha256h` has already replaced the first half of the state, and `sha256h2` needs the old one.'],
    ], [
      task({ id: 'aes-block', title: 'Encrypt a block', task: 'Encrypt the 16 bytes at `x0` with AES, in place. The 11 round keys of 16 bytes lie one after the other at `x1`.', hint: 'Nine times `aese` and `aesmc` with the next key. Then `aese` with the tenth key, and `eor` with the last one.', call: 'encrypt', doc: 'encrypt the 16 bytes at x0 with the 11 round keys at x1', sample: 'ldr x0, =block\nldr x1, =keys', then: 'ldr x1, =block\nldr x0, [x1]\nrev x0, x0\nsvc #4                  // should print 0x69c4e0d86a7b0430', body: 'ldr q0, [x0]\nmov x2, #9\n1:\nldr q1, [x1], #16\naese v0.16b, v1.16b\naesmc v0.16b, v0.16b\nsubs x2, x2, #1\nb.ne 1b\nldp q1, q2, [x1]\naese v0.16b, v1.16b\neor v0.16b, v0.16b, v2.16b\nstr q0, [x0]\nret', extra: '.data\n.balign 16\nblock: .byte 0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77\n       .byte 0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff\nkeys:\n       .byte 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07\n       .byte 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f\n       .byte 0xd6, 0xaa, 0x74, 0xfd, 0xd2, 0xaf, 0x72, 0xfa\n       .byte 0xda, 0xa6, 0x78, 0xf1, 0xd6, 0xab, 0x76, 0xfe\n       .byte 0xb6, 0x92, 0xcf, 0x0b, 0x64, 0x3d, 0xbd, 0xf1\n       .byte 0xbe, 0x9b, 0xc5, 0x00, 0x68, 0x30, 0xb3, 0xfe\n       .byte 0xb6, 0xff, 0x74, 0x4e, 0xd2, 0xc2, 0xc9, 0xbf\n       .byte 0x6c, 0x59, 0x0c, 0xbf, 0x04, 0x69, 0xbf, 0x41\n       .byte 0x47, 0xf7, 0xf7, 0xbc, 0x95, 0x35, 0x3e, 0x03\n       .byte 0xf9, 0x6c, 0x32, 0xbc, 0xfd, 0x05, 0x8d, 0xfd\n       .byte 0x3c, 0xaa, 0xa3, 0xe8, 0xa9, 0x9f, 0x9d, 0xeb\n       .byte 0x50, 0xf3, 0xaf, 0x57, 0xad, 0xf6, 0x22, 0xaa\n       .byte 0x5e, 0x39, 0x0f, 0x7d, 0xf7, 0xa6, 0x92, 0x96\n       .byte 0xa7, 0x55, 0x3d, 0xc1, 0x0a, 0xa3, 0x1f, 0x6b\n       .byte 0x14, 0xf9, 0x70, 0x1a, 0xe3, 0x5f, 0xe2, 0x8c\n       .byte 0x44, 0x0a, 0xdf, 0x4d, 0x4e, 0xa9, 0xc0, 0x26\n       .byte 0x47, 0x43, 0x87, 0x35, 0xa4, 0x1c, 0x65, 0xb9\n       .byte 0xe0, 0x16, 0xba, 0xf4, 0xae, 0xbf, 0x7a, 0xd2\n       .byte 0x54, 0x99, 0x32, 0xd1, 0xf0, 0x85, 0x57, 0x68\n       .byte 0x10, 0x93, 0xed, 0x9c, 0xbe, 0x2c, 0x97, 0x4e\n       .byte 0x13, 0x11, 0x1d, 0x7f, 0xe3, 0x94, 0x4a, 0x17\n       .byte 0xf3, 0x07, 0xa7, 0x8b, 0x4d, 0x2b, 0x30, 0xc5', needs: ['aese', 'aesmc'], cases: [{ args: [{ bytes: [0, 17, 34, 51, 68, 85, 102, 119, 136, 153, 170, 187, 204, 221, 238, 255] }, { bytes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 214, 170, 116, 253, 210, 175, 114, 250, 218, 166, 120, 241, 214, 171, 118, 254, 182, 146, 207, 11, 100, 61, 189, 241, 190, 155, 197, 0, 104, 48, 179, 254, 182, 255, 116, 78, 210, 194, 201, 191, 108, 89, 12, 191, 4, 105, 191, 65, 71, 247, 247, 188, 149, 53, 62, 3, 249, 108, 50, 188, 253, 5, 141, 253, 60, 170, 163, 232, 169, 159, 157, 235, 80, 243, 175, 87, 173, 246, 34, 170, 94, 57, 15, 125, 247, 166, 146, 150, 167, 85, 61, 193, 10, 163, 31, 107, 20, 249, 112, 26, 227, 95, 226, 140, 68, 10, 223, 77, 78, 169, 192, 38, 71, 67, 135, 53, 164, 28, 101, 185, 224, 22, 186, 244, 174, 191, 122, 210, 84, 153, 50, 209, 240, 133, 87, 104, 16, 147, 237, 156, 190, 44, 151, 78, 19, 17, 29, 127, 227, 148, 74, 23, 243, 7, 167, 139, 77, 43, 48, 197] }], after: { 0: { bytes: [105, 196, 224, 216, 106, 123, 4, 48, 216, 205, 183, 128, 112, 180, 197, 90] } } }, { args: [{ bytes: [50, 67, 246, 168, 136, 90, 48, 141, 49, 49, 152, 162, 224, 55, 7, 52] }, { bytes: [43, 126, 21, 22, 40, 174, 210, 166, 171, 247, 21, 136, 9, 207, 79, 60, 160, 250, 254, 23, 136, 84, 44, 177, 35, 163, 57, 57, 42, 108, 118, 5, 242, 194, 149, 242, 122, 150, 185, 67, 89, 53, 128, 122, 115, 89, 246, 127, 61, 128, 71, 125, 71, 22, 254, 62, 30, 35, 126, 68, 109, 122, 136, 59, 239, 68, 165, 65, 168, 82, 91, 127, 182, 113, 37, 59, 219, 11, 173, 0, 212, 209, 198, 248, 124, 131, 157, 135, 202, 242, 184, 188, 17, 249, 21, 188, 109, 136, 163, 122, 17, 11, 62, 253, 219, 249, 134, 65, 202, 0, 147, 253, 78, 84, 247, 14, 95, 95, 201, 243, 132, 166, 79, 178, 78, 166, 220, 79, 234, 210, 115, 33, 181, 141, 186, 210, 49, 43, 245, 96, 127, 141, 41, 47, 172, 119, 102, 243, 25, 250, 220, 33, 40, 209, 41, 65, 87, 92, 0, 110, 208, 20, 249, 168, 201, 238, 37, 137, 225, 63, 12, 200, 182, 99, 12, 166] }], after: { 0: { bytes: [57, 37, 132, 29, 2, 220, 9, 251, 220, 17, 133, 151, 25, 106, 11, 50] } } }] }),
      task({ id: 'aes-undo', title: 'Undo a round', task: 'The 16 bytes at `x0` have gone through `aese` with the round key at `x1`, and then through `aesmc`. Get the old bytes back, in place.', hint: 'Undo the last step first, with `aesimc`. `aesd` combines the key **before** the rest, but here it must come after. So give it a key of zeros, and use `eor` at the end.', call: 'undo', doc: 'undo one round of AES at x0 with the key at x1', sample: 'ldr x0, =block\nldr x1, =key', then: 'ldr x1, =block\nldr x0, [x1]\nrev x0, x0\nsvc #4                  // should print 0x3243f6a8885a308d', body: 'ldr q0, [x0]\nldr q1, [x1]\nmovi v2.2d, #0\naesimc v0.16b, v0.16b\naesd v0.16b, v2.16b\neor v0.16b, v0.16b, v1.16b\nstr q0, [x0]\nret', extra: '.data\n.balign 16\nblock: .byte 0x04, 0x66, 0x81, 0xe5, 0xe0, 0xcb, 0x19, 0x9a\n       .byte 0x48, 0xf8, 0xd3, 0x7a, 0x28, 0x06, 0x26, 0x4c\nkey:   .byte 0x2b, 0x7e, 0x15, 0x16, 0x28, 0xae, 0xd2, 0xa6\n       .byte 0xab, 0xf7, 0x15, 0x88, 0x09, 0xcf, 0x4f, 0x3c', needs: ['aesmc', 'aese'], cases: [{ args: [{ bytes: [4, 102, 129, 229, 224, 203, 25, 154, 72, 248, 211, 122, 40, 6, 38, 76] }, { bytes: [43, 126, 21, 22, 40, 174, 210, 166, 171, 247, 21, 136, 9, 207, 79, 60] }], after: { 0: { bytes: [50, 67, 246, 168, 136, 90, 48, 141, 49, 49, 152, 162, 224, 55, 7, 52] } } }] }),
      task({ id: 'sha-rounds', title: 'Four rounds of SHA-256', task: 'The state at `x0` has 8 words: a to d, then e to h. Do four rounds with the four words at `x1`, to which the constants are already added, and store the new state in place.', hint: 'Load both halves with `ldp q0, q1, [x0]`. Copy `v0` before `sha256h` changes it.', call: 'rounds', doc: 'four rounds of SHA-256 for the state at x0, with the words at x1', sample: 'ldr x0, =state\nldr x1, =words', then: 'ldr x1, =state\nldr w0, [x1]\nsvc #4                  // should print 0x00000000d550f666', body: 'ldp q0, q1, [x0]\nldr q2, [x1]\nmov v3.16b, v0.16b\nsha256h q0, q1, v2.4s\nsha256h2 q1, q3, v2.4s\nstp q0, q1, [x0]\nret', extra: '.data\n.balign 16\nstate: .word 0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a\n       .word 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19\nwords: .word 0xa3ec9318, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5', needs: ['sha256h'], cases: [{ args: [{ words: [1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225] }, { words: [2750190360, 1899447441, 3049323471, 3921009573] }], after: { 0: { words: [3578852966, 3368241063, 1516951981, 1567288269, 618661968, 4180228587, 2026797449, 4197074466] } } }, { args: [{ words: [3578852966, 3368241063, 1516951981, 1567288269, 618661968, 4180228587, 2026797449, 4197074466] }, { words: [961987163, 1508970993, 2453635748, 2870763221] }], after: { 0: { words: [2241887071, 3842179968, 725748213, 71342698, 207977081, 2603066369, 1900175533, 1135452741] } } }] }),
    ]),
  ] },
  { title: 'Machine code', level: 'Advanced', lessons: [
    lesson('encoding', 'Inside an instruction', 'Put an instruction together from its fields, and take it apart.', [
      'Every A64 instruction is one word of 32 bits. A register number always takes 5 bits. The destination is at the bottom, in bits 0 to 4, and the first source above it.',
      'This is the form for three registers, such as `add x0, x1, x2`:',
      { table: [['Bits', 'Field', 'For `add x0, x1, x2`'], ['31', 'size: 1 for `x`, 0 for `w`', '1'], ['30, 29', 'subtract; set the flags', '0, 0'], ['28 to 21', 'the group, with the kind of shift', '`01011000`'], ['20 to 16', 'second source', '2'], ['15 to 10', 'distance of the shift', '0'], ['9 to 5', 'first source', '1'], ['4 to 0', 'destination', '0']] },
      'Together that is `0x8b020020`. A program can read its own code, so we can check:',
      demo('ldr w0, sample          // x0 = 0x8b020020\nubfx w1, w0, #5, #5     // x1 = 1\nubfx w2, w0, #16, #5    // x2 = 2\nlsr w3, w0, #31         // x3 = 1\nb 1f\nsample:\nadd x0, x1, x2\n1:'),
      'Register number 31 means `xzr` in some instructions and `sp` in others. This is why you cannot use `sp` everywhere.',
      '**Constants.** An addition has 12 bits for one, which gives 0 to 4095, and one bit that shifts it by 12. The logical instructions use 13 bits in a clever way: they describe a row of ones, its position, and how often it repeats. So `0xff00ff00ff00ff00` fits, and 5 does not.',
      '**Branches** hold the distance, not the address, counted in instructions. [[b]] has 26 bits for it, which reaches 128 MB. The conditional ones have 19 bits, in bits 5 to 23, for 1 MB. [[tbz]] has only 14 bits, for 32 KB.',
      demo('ldr w0, sample          // x0 = 0xb5ffffe0\nsbfx x1, x0, #5, #19    // x1 = -1\nlsl x1, x1, #2          // x1 = -4\nb 1f\nbefore:\nnop\nsample:\ncbnz x0, before\n1:'),
      '[[formats|The reference]] shows the groups, and each article has a diagram with the bits.',
    ], [
      '**Which instruction crashed?** When a program stops with an error, the report often shows the word found there. With the fields you can tell what it was. Bits 5 to 9 name the register that held the address in a load:',
      demo('ldr x1, =0xf9400660     // from a crash report\nubfx x0, x1, #5, #5     // x0 = 19\nubfx x2, x1, #0, #5     // x2 = 0\nubfx x3, x1, #10, #12\nlsl x3, x3, #3          // x3 = 8'),
      'It was `ldr x0, [x19, #8]`. So `x19` held a bad address.',
    ], [
      ['Why does a register number take 5 bits?', 'There are 32 possible names, `x0` to `x30` and `xzr` or `sp`, and 2 to the power 5 is 32.'],
      ['Why can `cbz` jump farther than `tbz`?', '`tbz` needs 6 bits for the number of the bit to test, so fewer are left for the distance.'],
    ], [
      task({ id: 'encode-add', title: 'Build an add', task: 'Return the machine code of `add` for three `x` registers. Their numbers are in `x0` (destination), `x1` (first source) and `x2` (second source).', hint: 'Put `0x8b000000` in a register with `ldr` or `movz`. Then insert the three numbers with `bfi` or `orr`.', call: 'encode_add', doc: 'x0 = code of add xA, xB, xC with A = x0, B = x1, C = x2', sample: 'mov x0, #0\nmov x1, #1\nmov x2, #2', body: 'movz x3, #0x8b00, lsl #16\norr x0, x3, x0\norr x0, x0, x1, lsl #5\norr x0, x0, x2, lsl #16\nret', hex: true, cases: [{ args: [0, 1, 2], result: 0x8b020020 }, { args: [0, 0, 0], result: 0x8b000000 }, { args: [30, 29, 28], result: 0x8b1c03be }] }),
      task({ id: 'branch-distance', title: 'How far does it jump?', task: '`w0` is the machine code of a conditional branch. Return the distance it jumps, in bytes, with its sign.', hint: 'Bits 5 to 23 hold a signed number of instructions. An instruction has 4 bytes.', call: 'distance', doc: 'x0 = distance of the conditional branch with code w0', sample: 'ldr w0, =0xb5ffffe0', body: 'sbfx x0, x0, #5, #19\nlsl x0, x0, #2\nret', cases: [{ args: [{ w: 0xb5ffffe0 }], result: -4 }, { args: [{ w: 0x54000040 }], result: 8 }, { args: [{ w: 0x547fffe0 }], result: 1048572 }] }),
      task({ id: 'find-returns', title: 'Count the functions', task: 'Machine code of `x1` words is at `x0`. Return how many of them are `ret`, whose code is `0xd65f03c0`. A disassembler does this to guess where functions end.', hint: 'Load the code of `ret` into `w3` first. Then compare each word and use `cinc`.', call: 'count_ret', doc: 'x0 = how many of the x1 words at x0 are ret', sample: 'adr x0, count_ret\nmov x1, #9', body: 'ldr w3, =0xd65f03c0\nmov x2, #0\n1:\nldr w4, [x0], #4\ncmp w4, w3\ncinc x2, x2, eq\nsubs x1, x1, #1\nb.ne 1b\nmov x0, x2\nret', cases: [{ args: [{ words: [0xd65f03c0, 0x8b020020, 0xd65f03c0] }, 3], result: 2 }, { args: [{ words: [0x8b020020] }, 1], result: 0 }] }),
    ]),
    lesson('interpreter', 'A machine in the machine', 'Write an interpreter for a tiny language of your own.', [
      'The simulator you are using is a program that reads instructions and does what they say. You can write one too. Python and Java programs run in such an **interpreter**. Its heart is always the same loop:',
      { list: ['**Fetch** the next instruction and move the pointer on.', '**Decode** it: which operation is it?', '**Execute** it, and start again.'] },
      'Our language has instructions of one byte. It is a **stack machine**: values are pushed on a stack, and an operation takes the top two and pushes the result. So `2 + 3` becomes: push 2, push 3, add.',
      { table: [['Byte', 'Does'], ['0', 'stop'], ['1', 'push the next byte'], ['2', 'add the top two'], ['3', 'multiply the top two'], ['4', 'print the top one']] },
      'Here is the whole interpreter. It finds the code for each byte with a jump table:',
      demo('ldr x19, =program       // the pc of our machine\nldr x20, =stack_end     // its stack pointer\nadr x21, operations\nnext:\nldrb w1, [x19], #1      // fetch\nldr x1, [x21, x1, lsl #3]       // decode\nbr x1                   // execute\npush:\nldrb w2, [x19], #1\nstr x2, [x20, #-8]!\nb next\nplus:\nldp x2, x3, [x20], #8\nadd x2, x2, x3\nstr x2, [x20]\nb next\ntimes:\nldp x2, x3, [x20], #8\nmul x2, x2, x3\nstr x2, [x20]\nb next\nshow:\nldr x0, [x20]\nsvc #2                  // print 20\nb next\nstop:', '.balign 8\noperations: .xword stop, push, plus, times, show\n\n.data\nprogram: .byte 1, 2, 1, 3, 2, 1, 4, 3, 4, 0   // (2 + 3) * 4\n.bss\n.balign 8\nstack: .space 128\nstack_end:'),
      'Change the bytes after `program:` and run it again: you are now programming your own machine.',
      'An interpreter spends several instructions on each byte. That is why interpreted languages are slower. The remedy is to translate the bytes to machine code once, and then run that. This is what a just-in-time compiler does.',
    ], [
      '**Rules that can change.** Games, spreadsheets and network filters use small languages inside. The rules can then be replaced without a new program, and a mistake in them cannot crash the machine, because the interpreter checks every step. Checking the range of an operation takes one comparison:',
      demo('mov x1, #9              // an unknown operation\nmov x0, #1\ncmp x1, #5              // we know 0 to 4\ncsinv x0, x0, xzr, lo   // x0 = -1\nsvc #2                  // print -1'),
    ], [
      ['Which bytes compute 7 × 7 and print it?', '1, 7, 1, 7, 3, 4, 0.'],
      ['Why is a stack machine easy to write a compiler for?', 'No one has to decide which register holds which value. Operands are always on top of the stack.'],
    ], [
      task({ id: 'run-bytes', title: 'Run a program of bytes', task: 'Run the program at `x0`. The bytes mean: 0 return the top of the stack, 1 push the next byte, 2 add, 3 subtract the top from the one below it, 4 multiply. The stack never holds more than 16 values. Return the result.', hint: 'Make room for 128 bytes on the stack and let `x1` be the stack pointer of your machine. With so few operations, a chain of comparisons works as well as a table.', call: 'run', doc: 'x0 = result of the byte program at x0', sample: 'ldr x0, =program', body: 'sub sp, sp, #128\nadd x1, sp, #128        // the stack is empty\nnext:\nldrb w2, [x0], #1\ncbz w2, stop\ncmp w2, #1\nb.eq push\nldp x3, x4, [x1], #8    // the top, and the one below\ncmp w2, #3\nb.lo plus\nb.eq minus\nmul x3, x4, x3\nb store\nplus:\nadd x3, x4, x3\nb store\nminus:\nsub x3, x4, x3\nstore:\nstr x3, [x1]\nb next\npush:\nldrb w3, [x0], #1\nstr x3, [x1, #-8]!\nb next\nstop:\nldr x0, [x1]\nadd sp, sp, #128\nret', extra: '.data\nprogram: .byte 1, 2, 1, 3, 2, 0', cases: [{ args: [{ bytes: [1, 2, 1, 3, 2, 0] }], result: 5 }, { args: [{ bytes: [1, 10, 1, 4, 3, 0] }], result: 6 }, { args: [{ bytes: [1, 2, 1, 3, 2, 1, 4, 4, 0] }], result: 20 }, { args: [{ bytes: [1, 200, 0] }], result: 200 }, { args: [{ bytes: [1, 9, 1, 8, 1, 7, 4, 3, 0] }], result: -47 }] }),
    ]),
  ] },
  { title: 'Inside an operating system', level: 'Advanced', lessons: [
    lesson('allocator', 'Handing out memory', 'Give programs memory when they ask for it, and take it back.', [
      'A program often learns only while running how much memory it needs. A part of the system then hands out pieces of a large area, the **heap**. In C, this is `malloc` and `free`.',
      '**The simplest way** keeps one address: where the free part begins. Each request gets that address and moves it on. Round the size up to a multiple of 16, so that every piece is aligned:',
      demo('mov x0, #5\nbl alloc\nmov x19, x0             // first piece\nmov x0, #20\nbl alloc\nsub x0, x0, x19         // how far apart?\nsvc #2                  // print 16', '// x0 = address of x0 bytes\nalloc:\nadd x0, x0, #15\nand x0, x0, #~15        // round up\nldr x1, =next\nldr x2, [x1]\nadd x3, x2, x0\nstr x3, [x1]\nmov x0, x2\nret\n\n.data\nnext: .xword heap\n.bss\n.balign 16\nheap: .space 1024'),
      'This is fast, but nothing can be given back, except all at once. For a job with a clear end, such as showing one web page, this is just right.',
      '**A free list.** If all pieces have the same size, giving back is easy. The free pieces form a linked list, and the link is stored in the piece itself, which nobody uses at the moment. To give out a piece, take the first of the list. To take it back, put it in front:',
      demo('ldr x0, =block1\nbl free\nldr x0, =block2\nbl free\nbl take\nldr x1, =block2\nsub x0, x0, x1          // x0 = 0', '// give back the piece at x0\nfree:\nldr x1, =head\nldr x2, [x1]\nstr x2, [x0]            // it points to the rest\nstr x0, [x1]\nret\n\n// x0 = a free piece, or 0\ntake:\nldr x1, =head\nldr x0, [x1]\ncbz x0, 1f\nldr x2, [x0]\nstr x2, [x1]\n1:\nret\n\n.data\nhead: .xword 0\n.bss\n.balign 16\nblock1: .space 32\nblock2: .space 32'),
      'For pieces of any size, real allocators keep a list for each size, or split and join pieces. Many store the size just before each piece. A program that writes beyond its own piece destroys that number, and crashes much later, somewhere else. This makes such bugs hard to find.',
    ], [
      '**Messages.** A network device receives packets at any time. The program that receives them takes a buffer from a pool, fills it and passes it on. The one that handles it puts the buffer back. With a fixed number of buffers, a flood of packets cannot use up all the memory: when none is left, new packets are dropped.',
      demo('mov x1, #3              // buffers left\nmov x2, #5              // packets that arrive\nmov x0, #0              // dropped\n1:\nsubs x1, x1, #1         // take one\ncinc x0, x0, lt         // there was none\ncsel x1, xzr, x1, lt\nsubs x2, x2, #1\nb.ne 1b\nsvc #2                  // print 2'),
    ], [
      ['Why can the link be stored in the free piece itself?', 'Nobody uses that memory as long as it is free.'],
      ['What happens if a program gives back the same piece twice?', 'The list then contains it twice, and two parts of the program get the same memory.'],
    ], [
      task({ id: 'arena', title: 'Hand out in order', task: '`x0` is the number of bytes wanted, at least 1. `x1` is the address of two doublewords: how many bytes are in use, and how many there are. Round the size up to a multiple of 16. If it fits, add it to the first doubleword and return the old value of that, which is the offset of the new piece. If not, change nothing and return -1.', hint: 'Compute the new total first, and compare it with the second doubleword, unsigned.', call: 'reserve', doc: 'x0 = offset of x0 new bytes, or -1; x1 = address of used, size', sample: 'mov x0, #5\nldr x1, =area', body: 'add x0, x0, #15\nand x0, x0, #~15\nldp x2, x3, [x1]        // used, size\nadd x4, x2, x0\ncmp x4, x3\nb.hi 1f\nstr x4, [x1]\nmov x0, x2\nret\n1:\nmov x0, #-1\nret', extra: '.data\narea: .xword 16, 64', cases: [{ args: [5, [16, 64]], result: 16, after: { 1: [32, 64] } }, { args: [16, [0, 16]], result: 0, after: { 1: [16, 16] } }, { args: [1, [64, 64]], result: -1, after: { 1: [64, 64] } }, { args: [17, [48, 64]], result: -1, after: { 1: [48, 64] } }] }),
      task({ id: 'bitmap', title: 'A map of free blocks', task: 'The doubleword at `x0` describes 64 blocks. A 1 bit means that the block is free. Find the free block with the lowest number, mark it as used, and return its number. If none is free, return -1. Do it without a loop.', hint: '`rbit` and `clz` give the number of the lowest 1 bit. `x AND (x - 1)` clears it.', call: 'take_block', doc: 'x0 = number of a block taken from the map at x0, or -1', sample: 'ldr x0, =map', body: 'ldr x1, [x0]\ncbz x1, 1f\nsub x2, x1, #1\nand x2, x1, x2          // clear the lowest 1\nstr x2, [x0]\nrbit x0, x1\nclz x0, x0\nret\n1:\nmov x0, #-1\nret', extra: '.data\nmap: .xword 0b101000', needs: ['clz'], steps: 10, cases: [{ args: [[0b101000]], result: 3, after: { 0: [0b100000] } }, { args: [[-1]], result: 0, after: { 0: [-2] } }, { args: [[0x8000000000000000n]], result: 63, after: { 0: [0] } }, { args: [[0]], result: -1, after: { 0: [0] } }] }),
    ]),
    lesson('tasks', 'Two tasks, one CPU', 'Switch between programs by exchanging registers and stacks.', [
      'Your computer runs hundreds of programs on a few CPUs. The trick: run one for a moment, store its registers, load those of another, and go on there. Neither notices anything.',
      'What must be stored? A task consists of its registers, its place in the code, and its stack. Suppose a task gives up the CPU by calling a function, `switch`. Then the rules for calls already help: `x0` to `x17` may change in a call, so nobody expects to find them again. Only `x19` to `x30` and `sp` are left, and `d8` to `d15` if the tasks use floating point.',
      '`switch` puts the registers on the stack of the old task. Then it changes `sp`, and everything that follows happens on the stack of the new one. It loads the registers from there and returns, but to the place where the **new** task once called `switch`:',
      { code: layout(SWITCHING), run: true },
      'Both tasks use `x19`, and neither disturbs the other. Step through a switch and watch `sp` and `x30`. Note that `sp` cannot be stored directly, so it goes through `x9`.',
      '**The first time** needs preparation, because the new task has never called `switch`. So its stack is filled as if it had, with the start of the task in the place of `x30`.',
      'This is **cooperative**: a task that never calls `switch` keeps the CPU forever. Real systems let a timer interrupt the running task. Since that can happen at any instruction, they must store all registers.',
    ], [
      '**Go and async.** Languages with very light tasks, such as the goroutines of Go, do this in their libraries. A switch costs some 20 instructions, and no call to the operating system. A program can have a hundred thousand of them, each waiting for a different network connection. The price is mostly memory for the stacks:',
      demo('mov x0, #100000 & 0xffff\nmovk x0, #100000 >> 16, lsl #16 // tasks\nlsl x0, x0, #11         // 2 KB each\nlsr x0, x0, #20         // in MB\nsvc #2                  // print 195'),
    ], [
      ['Why does `switch` not store `x9`?', 'It is called like a function, and callers do not rely on `x9` after a call.'],
      ['Why does each task need its own stack?', 'Otherwise one task would overwrite the return addresses and variables of the other.'],
    ], [
      whole({ id: 'hunt-switch', title: 'Bug hunt: mixed-up tasks', task: 'This program should print `1a2b3c`, but `switch` forgets something: both tasks use `x19`. Repair `switch`. The frame of 96 bytes already has enough room.', hint: 'Store `x19` and `x20` at `[sp]` before `sp` is saved, and load them after it has changed.', begin: tasks(PAIRS), body: SWITCHING, trials: [{ output: '1a2b3c' }] }),
      task({ id: 'next-task', title: 'Whose turn is it?', task: '`x0` is the number of the current task, 0 to 63. In `x1`, a 1 bit marks each task that is ready to run. Return the next ready task after the current one. After 63 comes 0, and the current task is the last choice. If none is ready, return -1. Do it without a loop.', hint: 'Rotate `x1` right by x0 + 1. The next task is now the lowest 1 bit, which `rbit` and `clz` find. Add x0 + 1 again and keep the lowest 6 bits.', call: 'next_task', doc: 'x0 = next ready task after x0; ready ones are bits in x1', sample: 'mov x0, #1\nmov x1, #11', body: 'cbz x1, 1f\nadd x0, x0, #1\nror x1, x1, x0\nrbit x1, x1\nclz x1, x1\nadd x0, x0, x1\nand x0, x0, #63\nret\n1:\nmov x0, #-1\nret', steps: 10, cases: [{ args: [1, 0b1011], result: 3 }, { args: [3, 0b1011], result: 0 }, { args: [0, 0b1011], result: 1 }, { args: [5, 1 << 5], result: 5 }, { args: [63, 0x8000000000000000n], result: 63 }, { args: [7, 0], result: -1 }] }),
    ]),
    lesson('sharing', 'Sharing memory between cores', 'Change memory safely while other cores use it too.', [
      'A phone has eight cores that run at the same time and share one memory. This brings two new problems.',
      '**Problem 1: steps in between.** Adding 1 to a counter takes a load, an addition and a store. If two cores do it at once, both may load 5, and both store 6. One count is lost.',
      'The answer is a pair of instructions. [[ldxr]], load exclusive, loads and starts to watch the address. [[stxr]] stores only if nobody else has written there since. It reports the outcome: 0 for success, and 1 if you must try again.',
      demo('ldr x1, =counter\n1:\nldxr x0, [x1]\nadd x0, x0, #1          // x0 = 42\nstxr w2, x0, [x1]       // x2 = 0\ncbnz w2, 1b             // somebody was faster', '.data\n.balign 8\ncounter: .xword 41'),
      '**Problem 2: the order.** A fast CPU may do loads and stores in another order than you wrote them, if its own program cannot tell the difference. Another core can. Suppose one core writes a message and then sets a flag, and another waits for the flag. The flag may arrive before the message.',
      'Two instructions keep the order. [[stlr]], store release, waits until everything before it has been written. [[ldar]], load acquire, holds back everything after it:',
      demo('ldr x1, =message\nmov x2, #77\nstr x2, [x1], #8\nmov x3, #1\nstlr x3, [x1]           // the flag, after the message\n// another core would do this:\n1:\nldar x4, [x1]\ncbz x4, 1b              // wait for the flag\nldr x0, [x1, #-8]       // x0 = 77', '.data\n.balign 8\nmessage: .xword 0\nflag:    .xword 0'),
      'A **barrier** orders all accesses, in both directions: [[dmb]] with `ish` for all cores of the system. It is the heavier tool.',
      '**A lock** combines both. Only one core at a time may hold it. Taking it needs an exclusive load that also acquires, [[ldaxr]]. Giving it back is a simple `stlr`:',
      demo('ldr x1, =lock\nmov w3, #1\n1:\nldaxr w2, [x1]\ncbnz w2, 1b             // somebody holds it\nstxr w2, w3, [x1]\ncbnz w2, 1b\nldr w0, [x1]            // x0 = 1\n// ... here is our turn ...\nstlr wzr, [x1]          // give it back\nldr w4, [x1]            // x4 = 0', '.data\n.balign 4\nlock: .word 0'),
      'There are forms for bytes, for pairs ([[ldxp]] and [[stxp]]) and with a release ([[stlxr]]). [[clrex]] stops watching without a store. Newer CPUs can also do the whole step in one instruction. That is the next lesson.',
      demo('ldr x1, =pair\n1:\nldxp x2, x3, [x1]       // x2 = 10\nadd x2, x2, #1\nadd x3, x3, #1\nstxp w4, x2, x3, [x1]   // both or none\ncbnz w4, 1b\ndmb ish                 // before anything that follows\nldr x0, [x1, #8]        // x0 = 21', '.data\n.balign 16\npair: .xword 10, 20'),
      'The simulator has one core and keeps the order, so nothing can go wrong here. On a real machine, a missing barrier is a bug that shows up once a week.',
    ], [
      '**Only once.** Several threads need the same table, and the first one that arrives must build it. A flag that is changed exclusively decides who that is: the one that finds 0 and manages to store 1. This prints 1 for the winner and 0 for everybody after it:',
      demo('bl first\nsvc #2                  // print 1\nbl first\nsvc #2                  // print 0', '// x0 = 1 for the first caller, else 0\nfirst:\nldr x1, =flag\nmov w2, #1\n1:\nldaxr w0, [x1]\nstlxr w3, w2, [x1]\ncbnz w3, 1b\neor w0, w0, #1\nret\n\n.data\n.balign 4\nflag: .word 0'),
    ], [
      ['Why must the loop go back to `ldxr` and not to `stxr`?', 'The value has changed in the meantime. You must load the new one and add to that.'],
      ['Why is a plain `str` not enough to give back a lock?', 'What you wrote before might reach other cores after it. They would take the lock and see old data.'],
    ], [
      task({ id: 'atomic-add', title: 'Add in one step', task: 'Add `x1` to the doubleword at `x0` so that no other core can get in between, and return the **old** value. Threads use this to share out work.', hint: 'Load the old value with `ldxr` into a register of its own. Put the sum in another, and store that with `stxr`.', call: 'fetch_add', doc: 'add x1 to the doubleword at x0, x0 = the old value', sample: 'ldr x0, =counter\nmov x1, #5', body: '1:\nldxr x2, [x0]\nadd x3, x2, x1\nstxr w4, x3, [x0]\ncbnz w4, 1b\nmov x0, x2\nret', extra: '.data\n.balign 8\ncounter: .xword 41', needs: ['ldxr', 'stxr'], cases: [{ args: [[41], 5], result: 41, after: { 0: [46] } }, { args: [[-1], 1], result: -1, after: { 0: [0] } }] }),
      task({ id: 'try-lock', title: 'Try to take a lock', task: 'The word at `x0` is 0 if the lock is free. If so, store 1 there with exclusive instructions and return 1. If it is taken, return 0 at once, without waiting.', hint: 'Load with `ldaxr`. If the store fails although the lock was free, try again.', call: 'try_lock', doc: 'x0 = 1 if the lock at x0 was free and is now ours, else 0', sample: 'ldr x0, =lock', body: 'mov w2, #1\n1:\nldaxr w1, [x0]\ncbnz w1, 2f\nstxr w3, w2, [x0]\ncbnz w3, 1b\nmov x0, #1\nret\n2:\nclrex\nmov x0, #0\nret', extra: '.data\n.balign 4\nlock: .word 0', needs: ['ldaxr', 'stxr'], cases: [{ args: [{ words: [0] }], result: 1, after: { 0: { words: [1] } } }, { args: [{ words: [1] }], result: 0, after: { 0: { words: [1] } } }] }),
    ]),
    lesson('atomics', 'Changing memory in one instruction', 'Replace loops with exclusive access by atomic instructions.', [
      'A server has 100 cores or more. If all of them add to one counter with `ldxr` and `stxr`, most attempts fail and start again. ARMv8.1 therefore has **atomic instructions**, which load, change and store in one step. Phones since about 2018, the Raspberry Pi 5 and Apple\'s computers have them.',
      '[[ldadd]] adds a register to memory and loads the **old** value. There is no loop, since it cannot fail:',
      demo('ldr x1, =counter\nmov x2, #5\nldadd x2, x0, [x1]      // x0 = 41\nldr x3, [x1]            // x3 = 46', '.data\n.balign 8\ncounter: .xword 41'),
      'The first register is what to add, and the second gets the old value. If you do not need that, [[stadd]] takes only one register.',
      'There are more of this kind. [[ldset]], [[ldclr]] and [[ldeor]] set, clear and flip bits. [[ldsmax]] and [[ldumax]] keep the larger number, signed or unsigned, and `ldsmin` and `ldumin` the smaller one:',
      demo('ldr x1, =flags\nmov w2, #0b0110\nldset w2, w0, [x1]      // w0 = 0b0011\nldclr w2, w0, [x1]      // w0 = 0b0111\nldeor w2, w0, [x1]      // w0 = 0b0001\nldr w3, [x1], #4        // w3 = 0b0111\nmov w2, #30\nldumax w2, w0, [x1]     // w0 = 20\nldsmax w2, w0, [x1]     // w0 = 30\nstadd w2, [x1]\nldr w3, [x1]            // w3 = 60', '.data\n.balign 4\nflags: .word 0b0011\nhighest: .word 20'),
      '**Order.** Letters after the name keep other accesses in order: `a` is acquire, `l` is release, and `al` is both, as in `ldaddal`. A simple counter needs none of them. A `b` or `h` at the end makes it a byte or a halfword.',
      '**A lock in three lines.** [[swp]] stores a register and loads what was there. Put in a 1. If a 0 comes out, the lock was free and is now yours:',
      demo('ldr x1, =lock\nmov w2, #1\n1:\nswpa w2, w0, [x1]       // w0 = 0\ncbnz w0, 1b             // somebody holds it\n// ... here is our turn ...\nstlr wzr, [x1]          // give it back', '.data\n.balign 4\nlock: .word 0'),
      '**Everything else** can be done with [[cas]], compare and swap. It stores the second register only if memory still holds what is in the first one. The first register then always becomes what was in memory. So keep a copy, and compare afterwards:',
      demo('ldr x1, =price\nldr x0, [x1]            // what we expect\n1:\nmov x2, x0              // keep a copy\nlsl x3, x0, #1          // any calculation\ncas x0, x3, [x1]\ncmp x0, x2\nb.ne 1b                 // changed meanwhile: again, with the new value\nldr x4, [x1]            // x4 = 150', '.data\n.balign 8\nprice: .xword 75'),
      '[[casp]] does the same with two pairs of registers, for 128 bits. Each pair starts at an even number:',
      demo('ldr x4, =pair\nldp x0, x1, [x4]        // what we expect\nadd x2, x0, #1\nadd x3, x1, #1\ncasp x0, x1, x2, x3, [x4]       // x0 = 10\nldp x5, x6, [x4]        // x6 = 21', '.data\n.balign 16\npair: .xword 10, 20'),
      'On your own computer, GNU `as` accepts these instructions after `.arch armv8.1-a`.',
    ], [
      '**A list that many cores add to.** A new element points to the first one, and then becomes the first one itself. If another core was faster, `cas` finds a different first element, and we try again. No lock is needed:',
      demo('ldr x0, =one\nbl push\nldr x0, =two\nbl push\nldr x1, =first\nldr x1, [x1]            // the element added last\nldr x0, [x1, #8]\nsvc #2                  // print 2\nldr x1, [x1]            // the one before\nldr x0, [x1, #8]\nsvc #2                  // print 1', '// adds the element at x0 to the front of the list\npush:\nldr x1, =first\nldr x2, [x1]\n1:\nstr x2, [x0]            // next element\nmov x3, x2\ncasl x2, x0, [x1]\ncmp x2, x3\nb.ne 1b\nret\n\n.data\n.balign 8\nfirst: .xword 0\none:   .xword 0, 1\ntwo:   .xword 0, 2'),
    ], [
      ['What is in `x0` after `ldadd x2, x0, [x1]`?', 'The value from before the addition. For the new one, add `x2` to it.'],
      ['How do you know whether `cas` has stored something?', 'Its first register then still has the expected value. Compare it with a copy.'],
    ], [
      task({ id: 'ticket', title: 'Take a number', task: 'The doubleword at `x0` is the next free number. Return it, and add 1 for the next caller, in one step. Use at most 3 instructions, `ret` included.', hint: '`ldadd` needs the 1 in a register. It loads the old value, which is the result.', call: 'ticket', doc: 'x0 = next number from the counter at x0', sample: 'ldr x0, =counter', body: 'mov x1, #1\nldadd x1, x0, [x0]\nret', extra: '.data\n.balign 8\ncounter: .xword 7', needs: ['ldadd'], steps: 3, cases: [{ args: [[7]], result: 7, after: { 0: [8] } }, { args: [[0]], result: 0, after: { 0: [1] } }] }),
      task({ id: 'swap-lock', title: 'Try a lock without a loop', task: 'The word at `x0` is 0 if the lock is free. Try to take it by storing 1, in one step and with acquire order. Return 1 if it was free, otherwise 0. Use no branches and no exclusive instructions.', hint: '`swpa` gives you the old word: 0 if you got the lock. The result is the opposite, so flip bit 0.', call: 'try_swap', doc: 'x0 = 1 if the lock at x0 was free and is now ours, else 0', sample: 'ldr x0, =lock', body: 'mov w1, #1\nswpa w1, w0, [x0]\neor w0, w0, #1\nret', extra: '.data\n.balign 4\nlock: .word 0', needs: ['swp'], avoid: ['ldaxr', 'ldxr', 'cbz', 'cbnz', 'b.eq', 'b.ne'], cases: [{ args: [{ words: [0] }], result: 1, after: { 0: { words: [1] } } }, { args: [{ words: [1] }], result: 0, after: { 0: { words: [1] } } }] }),
      task({ id: 'free-seats', title: 'The last seat', task: 'The doubleword at `x0` counts the sold seats, and `x1` is how many there are. If a seat is left, add 1 in one step and return 1. Otherwise return 0 and change nothing. Two cores must never sell the last seat twice, so use `cas`.', hint: 'Load the count. If it has reached `x1`, return 0. Otherwise use `cas` with the count and the count + 1. If the count has changed meanwhile, check again from the start.', call: 'sell', doc: 'x0 = 1 if one of x1 seats was left, counted at x0', sample: 'ldr x0, =sold\nmov x1, #100', body: 'ldr x2, [x0]\n1:\ncmp x2, x1\nb.hs 2f                 // none left\nmov x3, x2\nadd x4, x2, #1\ncas x2, x4, [x0]\ncmp x2, x3\nb.ne 1b                 // somebody was faster\nmov x0, #1\nret\n2:\nmov x0, #0\nret', extra: '.data\n.balign 8\nsold: .xword 99', needs: ['cas'], cases: [{ args: [[99], 100], result: 1, after: { 0: [100] } }, { args: [[100], 100], result: 0, after: { 0: [100] } }, { args: [[0], 0], result: 0, after: { 0: [0] } }, { args: [[3], 8], result: 1, after: { 0: [4] } }] }),
    ]),
    lesson('system', 'Asking the system', 'Understand what happens at svc, and what the remaining instructions are for.', [
      'You have used [[svc]] since the first lesson. Now to what it really does. An ARMv8 CPU has four **exception levels**. Your program runs in EL0, where it cannot touch the devices or the memory of other programs. The operating system runs in EL1, which may do more. EL2 is for a hypervisor that runs several systems, and EL3 for security firmware.',
      '`svc` is the door from EL0 to EL1. The CPU changes the level and jumps to a fixed address in the system, which looks at `x8`, does the work, and returns to the instruction after the `svc`. The program cannot choose where to enter, and this is what keeps the system safe.',
      'Linux has several hundred **system calls**. The simulator has two of them: 64 writes bytes and 93 ends the program with a code. For 64, `x0` is 1 for the screen, `x1` the address, and `x2` the number of bytes. The result comes back in `x0`:',
      demo('mov x0, #1\nadr x1, text\nmov x2, #5\nmov x8, #64\nsvc #0                  // print Hello\nmov x3, x0              // x3 = 5\nmov x0, #0              // 0 means: all went well', 'text: .ascii "Hello, world"'),
      'This program runs unchanged on any 64-bit ARM computer with Linux. The services 1 to 6 exist only here.',
      '**Faults work the same way.** If a program loads from a bad address, the CPU also jumps into the system. The system can stop the program, or repair the cause and try again. This is how a computer can pretend to have more memory than it has.',
      '**These instructions are left:**',
      { table: [['Instruction', 'What for'], ['[[brk]]', 'stops for the debugger. A breakpoint is a `brk` that the debugger puts over your instruction'], ['[[hlt]]', 'stops for an external debugger; also used to print through one'], ['[[udf]]', 'always an error. Put it where the program must never arrive'], ['[[dsb]], [[isb]]', 'wait until memory accesses are done, or until the CPU has read its instructions again. Needed after changing code or page tables'], ['[[yield]], `wfe`, `wfi`', 'tell the CPU that the program is waiting, to save power'], ['[[nop]]', 'does nothing'], ['[[mrs]], [[msr]]', 'read and write system registers']] },
      'Few system registers are open to EL0. One is `tpidr_el0`, where each thread keeps the address of its own data. The flags are another:',
      demo('mov x0, #1234\nmsr tpidr_el0, x0\nmrs x1, tpidr_el0       // x1 = 1234\ncmp x0, x0\nmrs x2, nzcv            // x2 = 0x60000000\ndsb ish                 // these have no visible effect here\nisb\nyield\nnop'),
    ], [
      '**Exit codes.** Scripts and build tools decide by the exit code whether to go on: 0 means success, and anything else is an error. In a shell, `$?` shows it. A test program returns the number of failed tests:',
      demo('mov x19, #0             // failures\nmov x1, #6\nmov x2, #7\nmul x1, x1, x2\ncmp x1, #42\ncinc x19, x19, ne\nmov x0, x19             // x0 = 0'),
    ], [
      ['Why can a program not simply jump into the operating system?', 'It could then enter in the middle, behind the checks. `svc` always arrives at the same address.'],
      ['Where would you put `udf`?', 'After a call that never returns, or in the case of a jump table that cannot happen. The program then stops right there, instead of running into the next function.'],
    ], [
      task({ id: 'write-text', title: 'Print with Linux', task: 'Print the string at `x0`, which ends with a zero, using the system call 64 just once.', hint: 'Count the characters first. Then set `x0` to 1, `x1` to the address, `x2` to the length and `x8` to 64.', call: 'write_text', doc: 'print the string at x0', sample: 'ldr x0, =text', then: '// nothing is returned', body: 'mov x1, x0\nmov x2, #0\n1:\nldrb w3, [x1, x2]\ncbz w3, 2f\nadd x2, x2, #1\nb 1b\n2:\nmov x0, #1\nmov x8, #64\nsvc #0\nret', extra: '.data\ntext: .asciz "Done.\\n"', needs: ['svc'], cases: [{ args: ['Done.'], output: 'Done.' }, { args: [''], output: '' }, { args: ['two words'], output: 'two words' }] }),
      task({ id: 'own-services', title: 'Your own system', task: 'Write the part of a system that chooses the service. `x2` is the number: 0 returns `x0` + `x1`, 1 returns the larger of the two (signed), 2 returns 0. For any other number, return -38, which is the code of Linux for "no such call".', hint: 'The number may be anything, also negative. Compare it with each one you know.', call: 'serve', doc: 'x0 = result of service x2 for x0 and x1', sample: 'mov x0, #3\nmov x1, #4\nmov x2, #0', body: 'cbz x2, 1f\ncmp x2, #1\nb.eq 2f\ncmp x2, #2\nmov x3, #-38\ncsel x0, xzr, x3, eq\nret\n1:\nadd x0, x0, x1\nret\n2:\ncmp x0, x1\ncsel x0, x0, x1, gt\nret', cases: [{ args: [3, 4, 0], result: 7 }, { args: [3, 4, 1], result: 4 }, { args: [-3, -4, 1], result: -3 }, { args: [3, 4, 2], result: 0 }, { args: [3, 4, 3], result: -38 }, { args: [3, 4, -1], result: -38 }] }),
    ]),
  ] },
  { title: 'After the course', lessons: [
    { id: 'tools', title: 'On your own computer', goal: 'Build programs with GNU tools, run them on Linux or in QEMU, and debug them with GDB.', blocks: [
      'So far, everything ran in this page. Real projects use separate tools: an **assembler** makes object files, a **linker** joins them and places them in memory, and the result runs on a computer or in an emulator.',
      '**If you have a 64-bit ARM computer with Linux**, such as a Raspberry Pi with a 64-bit system, you have all you need. This program uses only Linux system calls:',
      { file: 'hello.s', plain: true, code: LINUX },
      { plain: true, code: 'as -g -o hello.o hello.s\nld -o hello hello.o\n./hello\necho $?         # shows the exit code' },
      'On a Mac with an Apple chip, the instructions are the same, but the system calls, the names of labels and the ways to get an address differ.',
      '**The short way.** The **QEMU** button of the simulator downloads your program with everything around it: start code, a Makefile, the services such as `svc #2`, and a C library with `printf`. Unpack it and type `make run`. The rest of this section does the same by hand, so that you know what is needed.',
      '**On any other computer**, QEMU can emulate a whole ARM machine. On Debian or Ubuntu, this installs what you need:',
      { plain: true, code: 'sudo apt install make binutils-aarch64-linux-gnu \\\n                 qemu-system-arm gdb-multiarch' },
      'Put these three files in an empty folder. `main.s` is your program. The others stay the same from one project to the next.',
      { file: 'main.s', plain: true, code: MAIN },
      { file: 'link.ld', plain: true, code: LINK },
      { file: 'Makefile', plain: true, code: MAKEFILE },
      'The indented lines in the `Makefile` must start with a tab. The download keeps the tabs, but copying the text through some editors does not.',
      '**There is no system here.** Your program is the only one on this machine, so nobody answers `svc`. It talks to the devices itself. To print a character, it stores it at the address `0x09000000`, where the serial port of this machine is. To switch the machine off, it asks the firmware with `hvc`, a call to the level above. It must also set `sp` itself.',
      '**Run it.** This prints `The sum is 100` and returns to the shell. If a program of yours never ends, press Ctrl-A and then X to leave QEMU.',
      { plain: true, code: 'make run' },
      '**Debug it.** QEMU waits before the first instruction, and GDB connects to it. Use two terminals:',
      { plain: true, code: 'make debug      # first terminal\nmake gdb        # second terminal' },
      { table: [['GDB command', 'Does'], ['`layout regs`', 'shows the registers above the source; Ctrl-X and then A closes the view'], ['`break sum`', 'stops when the program gets to `sum`'], ['`continue`', 'runs on to the next stop'], ['`info registers x0 x1`', 'prints registers; without names, all of them'], ['`x/4dg $x0`', 'prints 4 doublewords in decimal from the address in `x0`'], ['`stepi`', 'runs one instruction; Enter repeats it'], ['`nexti`', 'the same, but runs a whole function at a `bl`']] },
    ], quiz: [
      ['Why does `svc` not print anything in the QEMU program?', 'There is no operating system to answer it. The CPU jumps to the address for exceptions, and nothing useful is there.'],
    ], exercises: [] },
    { id: 'next', title: 'Where to go from here', goal: 'Know what lies beyond this course.', blocks: [
      'You now know the instructions that nearly every program is made of. ARM keeps adding **extensions**. What you learned stays valid in all of them. [[extensions|The reference]] has a list.',
      { table: [['Version', 'Adds, among others'], ['ARMv8.2', 'calculating with half precision, and dot products for neural networks'], ['ARMv8.3', 'signed return addresses, against attacks on the stack'], ['ARMv9', 'SVE2: vectors whose length depends on the CPU']] },
      '**Things to do next:**',
      { list: ['Read the output of a compiler. Write a small C function and build it with `-O2 -S`. You can now follow nearly every line.', 'Open a program in GDB or another debugger, and find your way with `x29`, `x30` and the stack.', 'Take a slow loop from a program of yours, and rewrite it with NEON intrinsics. Measure before and after.', 'Take the interpreter from this course, and extend it until it runs a few A64 instructions. You know their fields.', 'If you know 32-bit ARM or want to, [[from-arm32|compare the two]].'] },
    ], quiz: [], exercises: [] },
  ] },
]
