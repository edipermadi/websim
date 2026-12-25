import { demo, layout, lesson, task, withUse } from './frame'
import type { Exercise, Trial, Unit } from './types'

/** An exercise about a part of a whole program. */
const whole = (p: { id: string; title: string; task: string; hint: string; trials: Trial[]; body: string; begin?: string }, program: (part: string) => string): Exercise => {
  const { body, begin = '@ your code here\nbx lr', ...rest } = p
  return { ...rest, starter: `${layout(program(begin))}\n`, solution: `${layout(program(body))}\n` }
}
const VTOR = 'ldr r0, =0xe000ed08     @ VTOR\nldr r1, =vectors\nstr r1, [r0]\n'

const pool = (give: string) => `bl setup
bl take
mov r4, r0              @ the first block
bl take
subs r0, r0, r4
svc #2                  @ print 16: the distance
mov r0, r4
bl give
bl take                 @ the same block again?
cmp r0, r4
ite eq
moveq r0, #1
movne r0, #0
svc #2                  @ print 1 if it is
bl take
bl take                 @ none left
svc #2                  @ print 0
svc #0

@ link the three blocks to a list
setup:
ldr r0, =blocks
ldr r1, =free
str r0, [r1]
add r2, r0, #16
str r2, [r0]
add r3, r2, #16
str r3, [r2]
movs r2, #0
str r2, [r3]
bx lr

@ r0 = a block, or 0
take:
ldr r1, =free
ldr r0, [r1]
cbz r0, 1f
ldr r2, [r0]
str r2, [r1]
1:
bx lr

@ give back the block at r0
give:
${give}

.data
free: .word 0
blocks: .space 48`

const vm = (jump: string) => `ldr r4, =code            @ the next byte
ldr r5, =handlers
next:
ldrb r0, [r4], #1
ldr r1, [r5, r0, lsl #2]
bx r1

.thumb_func
op_halt:
svc #0
.thumb_func
op_push:
ldrb r0, [r4], #1
push {r0}
b next
.thumb_func
op_sub:
pop {r0, r1}
subs r0, r1, r0
push {r0}
b next
.thumb_func
op_dup:
ldr r0, [sp]
push {r0}
b next
.thumb_func
op_print:
pop {r0}
svc #2
b next
.thumb_func
op_jump:
${jump}

.data
code:
.byte 1, 3              @ push 3
.byte 3, 4              @ dup, print
.byte 1, 1, 2           @ push 1, sub
.byte 3, 5, -8          @ dup, jump back 8 if not 0
.byte 0                 @ halt
.align 2
handlers: .word op_halt, op_push, op_sub, op_dup, op_print, op_jump`

const threeTasks = (yieldCode: string) => `ldr r0, =stack_b_end
ldr r1, =task_b
movs r2, #1
bl prepare
ldr r0, =stack_c_end
ldr r1, =task_c
movs r2, #2
bl prepare
movs r4, #3
1:
movs r0, #'A'
svc #1
bl yield
subs r4, r4, #1
bne 1b
svc #0

.thumb_func
task_b:
movs r4, #'b'           @ in the same register as A's counter
1:
mov r0, r4
svc #1
bl yield
b 1b

.thumb_func
task_c:
movs r0, #'c'
svc #1
bl yield
b task_c

@ make a stack that yield can start: end r0, code r1, number r2
prepare:
str r1, [r0, #-4]       @ goes to pc
subs r0, r0, #36
ldr r3, =contexts
str r0, [r3, r2, lsl #2]
bx lr

@ let the next of the three tasks run
yield:
${yieldCode}

.data
current: .word 0
contexts: .word 0, 0, 0   @ the saved sp of each task
.align 3
.space 64
stack_b_end:
.space 64
stack_c_end:
.word 0`

const services = (handler: string) => `${VTOR}ldr r0, =stack_end
msr psp, r0
movs r0, #3
msr control, r0         @ unprivileged, on psp
isb
movs r0, #20
movs r1, #22
svc #1                  @ add
ldr r1, =sum
str r0, [r1]
svc #9                  @ no such service
ldr r1, =refused
str r0, [r1]
bx lr                   @ ends the program

.thumb_func
on_svc:
mrs r0, psp             @ the caller's frame
ldr r1, [r0, #24]       @ return address
ldrb r1, [r1, #-2]      @ number of the service
${handler}

.thumb_func
add_two:
ldr r1, [r0]
ldr r2, [r0, #4]
adds r1, r1, r2
str r1, [r0]            @ the caller's r0
bx lr

.align 8
vectors:
.word 0x20010000
.fill 10, 4, 0
.word on_svc            @ number 11

.data
services: .word 0, add_two
sum: .word 0
refused: .word 0
.align 3
.space 128
stack_end:
.word 0`

const kernel = (main: string, other: string, pend: string, data: string) => `${VTOR}ldr r0, =0xe000ed20
movs r1, #0xff
strb r1, [r0, #2]       @ PendSV: lowest priority
ldr r0, =stack_b_end    @ prepare the frame of B
mov r1, #0x01000000
str r1, [r0, #-4]       @ xPSR: Thumb
ldr r1, =task_b
str r1, [r0, #-8]       @ pc
subs r0, r0, #64
ldr r1, =other
str r0, [r1]
ldr r0, =stack_a_end    @ go on as task A
msr psp, r0
movs r0, #2
msr control, r0
isb
ldr r0, =0xe000e010     @ SysTick
movs r1, #99
str r1, [r0, #4]        @ every 100 ticks
movs r1, #0
str r1, [r0, #8]
movs r1, #7
str r1, [r0]
${main}

.thumb_func
task_b:
${other}

.thumb_func
on_tick:
ldr r0, =0xe000ed04     @ ICSR
mov r1, #0x10000000     @ make PendSV pending
str r1, [r0]
bx lr

.thumb_func
on_pend:
${pend}

.align 8
vectors:
.word 0x20010000
.fill 13, 4, 0
.word on_pend, on_tick  @ numbers 14 and 15

.data
other: .word 0           @ psp of the task that waits
${data}
.align 3
.space 256
stack_a_end:
.space 256
stack_b_end:
.word 0`
const SWITCH = 'mrs r0, psp\nstmdb r0!, {r4-r11}\nldr r1, =other\nldr r2, [r1]\nstr r0, [r1]\nldmia r2!, {r4-r11}\nmsr psp, r2\nbx lr'

const stepOver = (handler: string) => `${VTOR}ldr r1, =0xf0000000     @ nothing is there
ldr r0, [r1]            @ fails: 2 bytes long
ldr r0, [r1, #400]      @ fails: 4 bytes long
movs r0, #7
svc #2                  @ should print 7
svc #0

.thumb_func
on_fault:
${handler}

.align 8
vectors:
.word 0x20010000, 0, 0
.word on_fault          @ number 3: HardFault`

/** Fast code, and the parts an operating system is made of. */
export const SYSTEM_UNIT: Unit = { title: 'Speed and systems', level: 'Advanced', lessons: [
  withUse(lesson('speed', 'Making code fast', 'Find out what costs time, and do less of it.', [
    'The first rule of speed is to **measure**. Most of the time goes to a few inner loops, and guesses about which ones are often wrong. The second rule is that a better method beats clever instructions: binary search in slow code still beats a fast plain search.',
    'The simulator counts instructions, but a real processor counts **clock cycles**. On a Cortex-M4 with fast memory they compare like this:',
    { table: [['Instruction', 'Cycles'], ['`add`, `mov`, `cmp`, shifts, `mul`, `smull`', '1'], ['`ldr`', '2, but 1 for each further one right after it'], ['`ldm`, `stm` with n registers', '1 + n'], ['a branch that is taken, `bl`, `bx`', '2 to 4'], ['a branch that is not taken', '1'], ['`udiv`, `sdiv`', '2 to 12, depending on the numbers']] },
    'Flash memory is often slower than the processor and adds waiting. Larger processors such as the Cortex-A15 run several instructions at once and guess branches ahead. There only a measurement tells the truth.',
    '**A stopwatch.** SysTick counts down, so read it before and after. On a real chip, the cycle counter DWT_CYCCNT is more convenient, but the simulator does not have it. This measures a loop that adds up 8 words. The last `subs` takes away the cost of measuring:',
    demo('ldr r4, =0xe000e010     @ SysTick\nldr r0, =0xffffff\nstr r0, [r4, #4]\nstr r0, [r4, #8]\nmovs r0, #5\nstr r0, [r4]            @ start, without interrupts\nldr r1, =list\nmovs r2, #8\nmovs r3, #0\nldr r5, [r4, #8]        @ begin\n1:\nldr r0, [r1], #4\nadds r3, r3, r0\nsubs r2, r2, #1\nbne 1b\nldr r6, [r4, #8]        @ end\nsubs r0, r5, r6\nsubs r0, r0, #1\nsvc #2                  @ print 32\nsvc #0\n\n.data\nlist: .word 1, 2, 3, 4, 5, 6, 7, 8'),
    'Only 16 of these 32 instructions do the real work. The others count and branch.',
    '**What helps in loops**',
    { list: ['**Move work out.** Whatever is the same in every round belongs before the loop, such as loading a constant or an address.', '**Unroll.** Do four elements in each round, and you count and branch only a quarter as often.', '**Load in blocks.** `ldm` with four registers replaces four loads.', '**Count down to 0.** `subs` sets the flags, so you save a `cmp`.', '**Keep values in registers.** Each trip to memory costs more than any calculation.', '**Work on several values at once**, with DSP or NEON instructions.'] },
    '**Several fields in one register.** Even without such instructions, a register can hold many small numbers. To count the ones in a word, add neighbouring bits in pairs, then the pairs in fours, and then the fours in bytes. All fields are added at the same time. A multiplication by `0x01010101` finally adds up the four bytes in the top one:',
    { table: [['Step', 'Each field', 'Formula'], ['1', '2 bits, up to 2', '`x - ((x >> 1) & 0x55555555)`'], ['2', '4 bits, up to 4', '`(x & 0x33333333) + ((x >> 2) & 0x33333333)`'], ['3', '8 bits, up to 8', '`(x + (x >> 4)) & 0x0f0f0f0f`'], ['4', 'the sum', '`(x * 0x01010101) >> 24`']] },
    'Unrolling has a price: the code gets longer and harder to read, and the elements left over need their own loop. So do it only where a measurement says that it matters.',
  ], [
    ['A loop takes 90 % of the time, and you make it twice as fast. How much faster is the program?', 'It takes 55 % of the old time, so about 1.8 times as fast. Doubling the speed of the other 10 % would hardly be noticed.'],
    ['Why is a taken branch slow?', 'The processor has already fetched the instructions after it. It must throw them away and fetch from the new place.'],
  ], [
    task({ id: 'sum-fast', title: 'Add up in fours', task: 'Add up the `r1` words at `r0`. The number is a multiple of 4, and at least 4. The check allows 75 instructions for 32 words, where a plain loop takes about 130.', hint: 'Load four registers with `ldmia r0!, {...}` in each round. You need five registers in all, so push some.', call: 'sum', doc: 'r0 = sum of the r1 words at r0', sample: 'ldr r0, =list\nmovs r1, #4', then: 'svc #2                  @ should print 100', steps: 75, body: 'push {r4, r5}\nmovs r5, #0\n1:\nldmia r0!, {r2, r3, r4, r12}\nadd r5, r5, r2\nadd r5, r5, r3\nadd r5, r5, r4\nadd r5, r5, r12\nsubs r1, r1, #4\nbne 1b\nmov r0, r5\npop {r4, r5}\nbx lr', extra: '.data\nlist: .word 10, 20, 30, 40', cases: [{ args: [[10, 20, 30, 40], 4], result: 100 }, { args: [Array.from({ length: 32 }, (_, k) => k * k - 100), 32], result: 7216 }] }),
    task({ id: 'ones-at-once', title: 'Count the ones at once', task: 'Return the number of ones in `r0`, in at most 14 instructions with `bx lr`. A loop cannot do that.', hint: 'Follow the four steps in the table. All the masks fit in an instruction.', call: 'ones', doc: 'r0 = number of ones in r0', sample: 'ldr r0, =0xf00f0001', then: 'svc #2                  @ should print 9', steps: 14, body: 'and r1, r0, #0xaaaaaaaa\nsub r0, r0, r1, lsr #1  @ pairs\nand r1, r0, #0xcccccccc\nand r0, r0, #0x33333333\nadd r0, r0, r1, lsr #2  @ fours\nadd r0, r0, r0, lsr #4\nand r0, r0, #0x0f0f0f0f @ bytes\nmov r1, #0x01010101\nmul r0, r0, r1\nlsrs r0, r0, #24\nbx lr', cases: [{ args: [0xf00f0001], result: 9 }, { args: [0], result: 0 }, { args: [0xffffffff], result: 32 }, { args: [0x80000001], result: 2 }] }),
  ]), [
    '**A deadline.** Sound at 48,000 samples per second leaves a 100 MHz processor 2083 cycles for each sample. An effect that takes 2200 does not play a little slower. It crackles all the time. So audio programmers know the cost of each loop, and compare it with this **budget**:',
    demo('ldr r0, =100000000      @ cycles per second\nldr r1, =48000          @ samples per second\nudiv r0, r0, r1         @ r0 = 2083\nmovs r1, #9             @ cycles per filter step\nudiv r0, r0, r1         @ r0 = 231\nsvc #0'),
    'At 9 cycles a step, a filter can have 231 steps. With `smlad`, which does two at once, nearly twice as many. The same calculation applies to motors, radios and games, where each picture has 16.7 milliseconds.',
  ]),

  withUse(lesson('branch-free', 'Code without branches', 'Choose between values with masks, in constant time.', [
    'Branches have two problems. Fast processors guess which way they go, and lose 10 or more cycles when they guess wrong. And the time a program takes reveals which way it went. For code that handles **secrets**, that is a security hole.',
    'The answer is to compute both results and pick one with a **mask**: all ones or all zeros. There are two good ways to make a mask:',
    { table: [['Mask of all ones if', 'Code'], ['`r0` is negative', '`asr r2, r0, #31`'], ['`r0` is below `r1`, unsigned', '`cmp r0, r1` and `sbc r2, r2, r2`']] },
    'The second trick subtracts a register from itself. That leaves only the borrow of the comparison: 0 or -1. The old value of `r2` does not matter.',
    demo('movs r0, #5\nmovs r1, #9\ncmp r0, r1\nsbc r2, r2, r2          @ r2 = -1\ncmp r1, r0\nsbc r2, r2, r2          @ r2 = 0\nsvc #0'),
    'With a mask m, the choice between a and b is `(a & m) | (b & ~m)`, which is `and`, `bic` and `orr`. Here is the absolute value: if the mask is -1, `eor` flips all bits, and subtracting -1 adds 1. That is just how a number is negated:',
    demo('mov r0, #-7\nasr r1, r0, #31         @ r1 = -1\neor r0, r0, r1          @ r0 = 6\nsubs r0, r0, r1         @ r0 = 7\nsvc #0'),
    '**Constant time.** Code for passwords and keys must follow three rules:',
    { list: ['No branch may depend on a secret.', 'No address may depend on a secret, because the cache makes some loads faster than others. This rules out tables.', 'No instruction whose time depends on its operands, such as `udiv`.'] },
    'Conditional instructions such as `movne` take the same time either way on Cortex-M, so they are allowed there. On larger processors, masks are the safer choice.',
    'The check for the first exercise counts instructions, and accepts your code only if every input takes the same number.',
  ], [
    ['What does `bic r0, r0, r0, asr #31` compute?', 'The larger of `r0` and 0. For a negative number the mask is all ones, and `bic` clears everything.'],
    ['Why is a normal string comparison unsafe for passwords?', 'It stops at the first difference. An attacker tries first letters until the answer takes slightly longer, then second letters, and so on.'],
  ], [
    task({ id: 'same-secret', title: 'Compare a secret', task: 'Return 1 if the `r2` bytes at `r0` and at `r1` are equal, otherwise 0. The number of instructions must depend only on the length, not on the bytes.', hint: 'Never leave the loop early. Collect all differences: `eor` two bytes, and `orr` that into a register. At the end, `clz` tells whether it is 0.', call: 'same', doc: 'r0 = 1 if the r2 bytes at r0 and r1 are equal', sample: 'ldr r0, =right\nldr r1, =typed\nmovs r2, #4', then: 'svc #2                  @ should print 0', steady: true, body: 'push {r4, lr}\nmovs r3, #0             @ all differences\n1:\nldrb r4, [r0], #1\nldrb r12, [r1], #1\neor r4, r4, r12\norrs r3, r3, r4\nsubs r2, r2, #1\nbne 1b\nclz r0, r3              @ 32 only for 0\nlsrs r0, r0, #5\npop {r4, pc}', extra: '.data\nright: .ascii "7391"\ntyped: .ascii "7319"', cases: [{ args: [{ bytes: [7, 3, 9, 1] }, { bytes: [7, 3, 9, 1] }, 4], result: 1 }, { args: [{ bytes: [7, 3, 9, 1] }, { bytes: [0, 3, 9, 1] }, 4], result: 0 }, { args: [{ bytes: [7, 3, 9, 1] }, { bytes: [7, 3, 9, 2] }, 4], result: 0 }, { args: [{ bytes: [1, 2, 3, 4] }, { bytes: [4, 3, 2, 1] }, 4], result: 0 }] }),
    task({ id: 'choose', title: 'Choose with a mask', task: 'Return `r0` if `r2` is not 0, and `r1` if it is, without branches or conditional instructions.', hint: '`cmp r2, #1` borrows only if `r2` is 0.', call: 'choose', doc: 'r0 = r2 ? r0 : r1', sample: 'movs r0, #10\nmovs r1, #20\nmovs r2, #0', then: 'svc #2                  @ should print 20', steady: true, avoid: ['it', 'b', 'cbz'], body: 'cmp r2, #1\nsbc r3, r3, r3          @ -1 if r2 is 0\nbic r0, r0, r3\nand r1, r1, r3\norrs r0, r0, r1\nbx lr', cases: [{ args: [10, 20, 0], result: 20 }, { args: [10, 20, 1], result: 10 }, { args: [-5, 6, -1], result: -5 }, { args: [-5, -6, 0], result: -6 }] }),
  ]), [
    '**Sorting without guesses.** Sorting is the worst case for branch prediction: whether two elements must change places is pure chance. A branch-free exchange always does the same work. The mask selects the bits in which the two differ, and `eor` swaps just those:',
    demo('movs r0, #30\nmovs r1, #12\ncmp r1, r0\nsbc r2, r2, r2          @ -1 if they are in the wrong order\neor r3, r0, r1\nand r3, r3, r2          @ the bits to change, or none\neors r0, r0, r3         @ r0 = 12\neors r1, r1, r3         @ r1 = 30\nsvc #0'),
    'Cryptographic code uses this under the name **conditional swap**: it exchanges two large numbers, or appears to, depending on a bit of the secret key.',
  ]),

  withUse(lesson('big-numbers', 'Numbers of any size', 'Add and multiply numbers of hundreds of digits.', [
    'You know 64-bit numbers in two registers. Larger ones lie in memory as an array of words, the lowest first. You calculate as on paper, but each **digit** is a whole word, and the carry goes from one to the next.',
    'With a fixed size, load everything and chain the additions:',
    demo('ldr r0, =a\nldr r1, =b\nldmia r0, {r2-r5}\nldmia r1, {r6-r9}\nadds r2, r2, r6         @ r2 = 0\nadcs r3, r3, r7         @ r3 = 0\nadcs r4, r4, r8         @ r4 = 0\nadcs r5, r5, r9         @ r5 = 6\nsvc #0\n\n.data\na: .word 0xffffffff, 0xffffffff, 0xffffffff, 5\nb: .word 1, 0, 0, 0'),
    '**The carry in a loop.** For any size you need a loop, and there lies a trap: `subs` and `cmp` for counting destroy the carry. Count with instructions that leave C alone. `sub` without `s` changes no flags, and [[teq]] with 0 sets only N and Z:',
    demo('ldr r0, =a\nmovs r1, #3             @ words\nadds r2, r1, #0         @ clears C\n1:\nldr r2, [r0]\nadcs r2, r2, r2         @ double it, with the carry\nstr r2, [r0], #4\nsub r1, r1, #1          @ keeps C\nteq r1, #0              @ keeps C too\nbne 1b\nldr r2, [r0, #-4]       @ r2 = 3\nsvc #0\n\n.data\na: .word 0x80000000, 0x80000000, 1'),
    'Another way is to keep the carry in a register between rounds, with `adc r3, r3, #0` or a [[mrs]].',
    '**Multiplying by one word.** Each word gives a 64-bit product. Add the carry from the previous word. The low half is the result, and the high half is the next carry. This never overflows, even with the largest numbers.',
    '**Multiplying two large numbers** repeats this for every word of the second one, and adds up the rows. `umaal` was made for it: it multiplies, and adds **two** words, one from the row above and one carry:',
    demo('mov r0, #-1             @ a = 0xffffffff_ffffffff\nmov r1, #-1\numull r4, r5, r0, r0    @ r4 = 1\nmovs r6, #0\numaal r5, r6, r0, r1\nmovs r7, #0\numaal r5, r7, r1, r0    @ r5 = 0\numaal r6, r7, r1, r1    @ r6 = 0xfffffffe\nmov r0, r7              @ r0 = 0xffffffff\nsvc #0'),
    'That is the largest 64-bit number times itself, with 128 bits in `r7`, `r6`, `r5` and `r4`.',
  ], [
    ['Why can product + word + word never overflow 64 bits?', 'With n = 2³², the largest case is (n - 1)² + 2 × (n - 1) = n² - 1, which is exactly the largest 64-bit number.'],
    ['How many multiplications do two numbers of 64 words need?', '64 × 64 = 4096 with this method. For much larger numbers there are cleverer ones, such as that of Karatsuba.'],
  ], [
    task({ id: 'add-big', title: 'Add large numbers', task: 'Add the number at `r1` to the one at `r0`, in place. Both have `r2` words, at least one, with the lowest first. Return the final carry, 0 or 1.', hint: 'Clear C before the loop. In the loop only `adcs` may change it.', call: 'add_big', doc: 'add the r2 words at r1 to those at r0; r0 = carry', sample: 'ldr r0, =a\nldr r1, =b\nmovs r2, #2', then: 'ldr r1, =a\nldr r0, [r1, #4]\nsvc #2                  @ should print 8', body: 'push {r4}\nadds r3, r2, #0         @ clears C\n1:\nldr r3, [r0]\nldr r4, [r1], #4\nadcs r3, r3, r4\nstr r3, [r0], #4\nsub r2, r2, #1\nteq r2, #0\nbne 1b\nmov r0, #0\nadc r0, r0, #0\npop {r4}\nbx lr', extra: '.data\na: .word 0xffffffff, 5\nb: .word 1, 2', cases: [{ args: [[-1, 5], [1, 2], 2], result: 0, after: { 0: [0, 8] } }, { args: [[-1, -1, -1], [1, 0, 0], 3], result: 1, after: { 0: [0, 0, 0] } }, { args: [[7], [8], 1], result: 0, after: { 0: [15] } }, { args: [[-1, 1, 5], [-1, 2, 6], 3], result: 0, after: { 0: [-2, 4, 11] } }] }),
    task({ id: 'times-word', title: 'Multiply by a word', task: 'Multiply the number of `r1` words at `r0` by `r2`, in place. All are unsigned. Return the word that does not fit any more.', hint: 'Keep the carry in a register, 0 at first. For each word: `umull`, then add the carry with `adds`, and `adc` 0 to the high half.', call: 'times', doc: 'multiply the r1 words at r0 by r2; r0 = overflow', sample: 'ldr r0, =a\nmovs r1, #2\nmovs r2, #10', then: 'ldr r1, =a\nldr r0, [r1, #4]\nsvc #2                  @ should print 9', body: 'push {r4, lr}\nmovs r3, #0             @ carry\n1:\nldr r12, [r0]\numull r4, lr, r12, r2\nadds r4, r4, r3\nadc r3, lr, #0\nstr r4, [r0], #4\nsubs r1, r1, #1\nbne 1b\nmov r0, r3\npop {r4, pc}', extra: '.data\na: .word 0xffffffff, 0', cases: [{ args: [[-1, 0], 2, 10], result: 0, after: { 0: [-10, 9] } }, { args: [[-1, -1], 2, 0xffffffff], result: -2, after: { 0: [1, -1] } }, { args: [[5, 6, 7], 3, 2], result: 0, after: { 0: [10, 12, 14] } }, { args: [[0, -2147483648], 2, 6], result: 3, after: { 0: [0, 0] } }] }),
  ]), [
    '**Secure web pages.** An RSA key has 2048 bits, or 64 words. To check a signature, a browser multiplies numbers of this size many times over. Nearly all the time goes to a loop of `umaal`.',
    '**Money and time.** 128 bits are enough for exact sums that a `double` would round. Printing works with the reverse operation: divide the whole number by 10, from the highest word down, and the remainder is the last digit. Here two words of 16 bits show how the remainder moves on:',
    demo('movs r1, #10\nldr r0, =3              @ the number is 3 * 65536 + 1\nudiv r2, r0, r1         @ r2 = 0\nmls r3, r2, r1, r0      @ r3 = 3\nmovw r0, #1\norr r0, r0, r3, lsl #16 @ the remainder goes in front\nudiv r2, r0, r1         @ r2 = 19660\nmls r3, r2, r1, r0      @ r3 = 9\nsvc #0'),
    '3 × 65536 + 1 is 196,609. The last digit is 9, and 19660 remains for the next round.',
  ]),

  withUse(lesson('allocator', 'Handing out memory', 'Write the functions behind malloc and free.', [
    'Often a program knows only while it runs how much memory it needs. An **allocator** hands out pieces of a large area. In C it is called `malloc`. There are several kinds, and they differ in what they can do and what they cost.',
    { table: [['Kind', 'Taking', 'Giving back', 'Good for'], ['bump', 'add to a pointer', 'only all at once', 'work that ends together, such as one picture'], ['pool', 'take the first of a list', 'put it in front', 'many blocks of the same size'], ['general', 'search for a gap', 'join it with its neighbours', 'everything else']] },
    '**Bump.** A pointer marks the start of the free part. To hand out a piece, return the pointer and move it on. Round the size up to a multiple of 8, so that every piece is aligned:',
    demo('movs r1, #13            @ bytes wanted\nbl alloc\nmov r4, r0\nmovs r1, #1\nbl alloc\nsubs r0, r0, r4         @ r0 = 16\nsvc #0\n\n@ r0 = address of r1 new bytes\nalloc:\nldr r2, =top\nldr r0, [r2]\nadds r1, r1, #7\nbic r1, r1, #7          @ a multiple of 8\nadds r1, r1, r0\nstr r1, [r2]\nbx lr\n\n.data\ntop: .word heap\n.align 3\nheap: .space 64'),
    '**Pool.** All blocks have the same size. The free ones form a linked list, and here is the trick: the link needs no extra memory, because it is stored **in the free block itself**. Nobody else uses that at the time.',
    demo('bl take\nmov r4, r0\nldr r1, =block_b\nsubs r0, r0, r1         @ r0 = 0\nldr r1, =free\nldr r0, [r1]            @ the next one is now first\nldr r1, =block_a\nsubs r0, r0, r1         @ r0 = 0\nsvc #0\n\n@ r0 = a block, or 0 if none is left\ntake:\nldr r1, =free\nldr r0, [r1]\ncbz r0, 1f\nldr r2, [r0]            @ the link in the block\nstr r2, [r1]\n1:\nbx lr\n\n.data\nfree: .word block_b\nblock_a: .word 0, 0      @ the last one\nblock_b: .word block_a, 0'),
    'Taking and giving back need a handful of instructions, however many blocks there are.',
    '**General allocators** put a header with the size in front of each block. When a block is given back, it is joined with free neighbours. Even so, memory can end up as many small gaps, none large enough: **fragmentation**. This is why devices that must run for years often use only pools.',
    '**The classic mistakes:** using a block after giving it back, giving it back twice, and never giving it back. The first two damage the list, and the program fails much later in a different place.',
  ], [
    ['What happens in a pool if a block is given back twice?', 'Its link then points to itself or into the list a second time. Later, two parts of the program get the same block.'],
    ['Why is each piece aligned to 8?', 'The caller may store anything there, such as a 64-bit number, for which `ldrd` and the calling rules expect alignment.'],
  ], [
    task({ id: 'bump-limit', title: 'Bump with a limit', task: '`r0` is the address of two words: the start of the free memory, and its end. Hand out `r1` bytes, rounded up to a multiple of 8: return the old start and move it on. If there is not enough left, return 0 and change nothing.', hint: 'Compute the new start and compare it with the end, unsigned, before you store it.', call: 'bump', doc: 'r0 = address of r1 bytes from the area at r0, or 0', sample: 'ldr r0, =area\nmovs r1, #13', then: 'svc #2                  @ should print 1000', body: 'adds r1, r1, #7\nbic r1, r1, #7\nldr r2, [r0]\nldr r3, [r0, #4]\nadds r1, r1, r2\ncmp r1, r3\nbhi 1f\nstr r1, [r0]\nmov r0, r2\nbx lr\n1:\nmovs r0, #0\nbx lr', extra: '.data\narea: .word 1000, 1040', cases: [{ args: [[1000, 1040], 13], result: 1000, after: { 0: [1016, 1040] } }, { args: [[1016, 1040], 24], result: 1016, after: { 0: [1040, 1040] } }, { args: [[1016, 1040], 25], result: 0, after: { 0: [1016, 1040] } }, { args: [[1040, 1040], 1], result: 0, after: { 0: [1040, 1040] } }] }),
    whole({ id: 'pool-give', title: 'Give back a block', task: 'The program has a pool of three blocks of 16 bytes. Write `give`, which puts the block at `r0` at the front of the list `free`.', hint: 'Store the old first block as the link in this block, then make this block the first.', trials: [{ output: '1610' }], body: 'ldr r1, =free\nldr r2, [r1]\nstr r2, [r0]            @ link to the old first block\nstr r0, [r1]\nbx lr' }, pool),
  ]), [
    '**Messages between tasks.** A network driver takes a block for each arriving packet and passes its address on through a queue. The packet itself is never copied. Whoever handles it gives the block back. If the pool is empty, the driver drops the packet, and the sender repeats it.',
    '**Everything at once.** A game or a compiler takes many small pieces with a bump allocator while it works on one picture or one function. Then it puts the pointer back to the start, and all of them are free, in one instruction:',
    demo('ldr r1, =top\nldr r4, [r1]            @ remember the start\nadd r0, r4, #40         @ 40 bytes get used\nstr r0, [r1]\nstr r4, [r1]            @ everything is free again\nldr r0, [r1]\nsubs r0, r0, r4         @ r0 = 0\nsvc #0\n\n.data\ntop: .word heap\nheap: .space 64'),
  ]),

  withUse(lesson('interpreter', 'A tiny interpreter', 'Build a machine inside the machine.', [
    'Python, JavaScript and many games run on an **interpreter**: a program that reads instructions of an invented machine and carries them out. Those instructions usually take one byte each, hence the name **bytecode**. You now know all you need to build one.',
    'This machine has no registers, only a stack. To compute (2 + 3) × 4, it pushes 2 and 3, adds, pushes 4 and multiplies:',
    { table: [['Byte', 'Name', 'Does'], ['0', 'halt', 'ends the program'], ['1 n', 'push', 'pushes the next byte'], ['2', 'add', 'replaces the top two by their sum'], ['3', 'mul', 'replaces the top two by their product'], ['4', 'print', 'takes the top one and prints it']] },
    'The heart is the **dispatch**: three instructions that fetch the next byte, look up its handler in a table, and jump there. `r4` is the program counter of the invented machine:',
    demo('ldr r4, =code           @ the next byte\nldr r5, =handlers\nnext:\nldrb r0, [r4], #1\nldr r1, [r5, r0, lsl #2]\nbx r1\n\n.thumb_func\nop_halt:\nsvc #0\n.thumb_func\nop_push:\nldrb r0, [r4], #1\npush {r0}\nb next\n.thumb_func\nop_add:\npop {r0, r1}\nadds r0, r0, r1\npush {r0}\nb next\n.thumb_func\nop_mul:\npop {r0, r1}\nmul r0, r0, r1\npush {r0}\nb next\n.thumb_func\nop_print:\npop {r0}\nsvc #2                  @ print 20\nb next\n\n.data\ncode: .byte 1, 2, 1, 3, 2, 1, 4, 3, 4, 0\n.align 2\nhandlers: .word op_halt, op_push, op_add, op_mul, op_print'),
    'Step through it, and watch two programs run at once: yours, and the one in `code`.',
    '**Making it faster**',
    { list: ['**Repeat the dispatch.** Put its three instructions at the end of each handler instead of `b next`. That saves a branch every time, and helps processors that predict branches.', '**Keep the top of the stack in a register.** Then `add` needs only one `pop` and no `push`.', '**Join frequent pairs.** A single instruction for "push 1, add" saves a whole dispatch.', '**Compile.** The fastest interpreters write real machine code while the program runs, a method called JIT.'] },
    'A real interpreter must also check its input. A byte without a handler would jump to a random address.',
  ], [
    ['How many real instructions does one `add` of the invented machine take?', '7: three for the dispatch, and `pop`, `adds`, `push` and `b`. This is why interpreted programs are slow.'],
    ['Why does subtraction need care on a stack machine?', 'The order matters. The top of the stack is the **second** operand, as it was pushed last.'],
  ], [
    task({ id: 'postfix', title: 'A calculator', task: 'Evaluate the string at `r0`, where the operators follow their operands: `23+4*` means (2 + 3) × 4. It holds single digits and `+`, `-` and `*`. Return the result.', hint: 'Push each digit. For an operator, `pop {r1, r2}` puts the second operand in `r1`. At the end, pop the result, and `sp` is as before.', call: 'evaluate', doc: 'r0 = value of the expression at r0', sample: 'ldr r0, =text', then: 'svc #2                  @ should print 20', body: "1:\nldrb r1, [r0], #1\ncbz r1, 5f\ncmp r1, #'+'\nbeq 2f\ncmp r1, #'-'\nbeq 3f\ncmp r1, #'*'\nbeq 4f\nsubs r1, r1, #'0'\npush {r1}\nb 1b\n2:\npop {r1, r2}\nadds r1, r2, r1\npush {r1}\nb 1b\n3:\npop {r1, r2}\nsubs r1, r2, r1\npush {r1}\nb 1b\n4:\npop {r1, r2}\nmul r1, r2, r1\npush {r1}\nb 1b\n5:\npop {r0}\nbx lr", extra: '.data\ntext: .asciz "23+4*"', cases: [{ args: ['23+4*'], result: 20 }, { args: ['7'], result: 7 }, { args: ['95-2-'], result: 2 }, { args: ['952--'], result: 6 }] }),
    whole({ id: 'jump-back', title: 'Teach it to loop', task: 'This machine counts down from 3, but its jump is missing. Write `op_jump`: take the top of the stack, and read the next byte as a **signed** distance. If the value was not 0, add the distance to `r4`. The machine should print `321`.', hint: 'Read the distance in any case, or the machine would run it as an instruction. `ldrsb` loads it with its sign.', trials: [{ output: '321' }], begin: '@ your code here\nb next', body: 'pop {r0}\nldrsb r1, [r4], #1\ncmp r0, #0\nit ne\naddne r4, r4, r1\nb next' }, vm),
  ]), [
    '**Rules that arrive later.** A device in the field should learn a new behaviour without new firmware. So it contains a small interpreter, and the rules are bytes sent over the network. A mistake in them cannot crash the device, since the interpreter allows only harmless actions. Linux does this in its kernel, where small checked programs filter network packets.',
    '**A calculator in few bytes.** Bytecode is also compact. The rule "print 1 if the reading times 2 is at least 100" could be this, with the comparison as another instruction:',
    demo('ldr r1, =rule\nldrb r2, [r1, #1]       @ r2 = 2\nldrb r3, [r1, #4]       @ r3 = 100\nmovs r0, #60            @ the reading\nmul r0, r0, r2\ncmp r0, r3\nite hs\nmovhs r0, #1            @ r0 = 1\nmovlo r0, #0\nsvc #0\n\n.data\nrule: .byte 1, 2, 3, 1, 100, 5, 4, 0'),
    'The rule takes 8 bytes, and a new one can replace it while the program stays the same.',
  ]),

  withUse(lesson('coroutines', 'Two flows in one program', 'Switch stacks to pause a function and continue it later.', [
    'A function normally runs to its end. A **coroutine** can pause in the middle, let another one run, and later go on where it was, with all its variables. What does it take to pause a function? You need its registers, its stack and the place where it stopped, and nothing else.',
    'So give each flow its own stack. To switch, push the registers on the present stack, exchange `sp` for that of the other flow, and pop its registers. The last `pop` loads `pc`, and the other flow continues:',
    demo("ldr r0, =stack_end      @ prepare the stack of B\nldr r1, =task_b\nstr r1, [r0, #-4]       @ goes to pc\nsubs r0, r0, #36        @ room for r4-r11 and pc\nldr r1, =other\nstr r0, [r1]\nmovs r4, #3\n1:\nmovs r0, #'A'\nsvc #1                  @ print AbAbAb\nbl yield\nsubs r4, r4, #1\nbne 1b\nsvc #0\n\n.thumb_func\ntask_b:\nmovs r0, #'b'\nsvc #1\nbl yield\nb task_b\n\n@ let the other flow run\nyield:\npush {r4-r11, lr}\nldr r1, =other\nldr r0, [r1]\nstr sp, [r1]            @ this flow waits\nmov sp, r0\npop {r4-r11, pc}        @ the other one goes on\n\n.data\nother: .word 0           @ the saved sp of the one that waits\n.align 3\n.space 64\nstack_end:\n.word 0"),
    'For the caller, `yield` is an ordinary function that takes a while. This is why it saves only `r4` to `r11` and `lr`: the calling rules say that a function may change the others.',
    '**The first start** needs a trick. B has never paused, so nothing is on its stack. The first lines write a frame by hand that looks as if B had just called `yield`. Its `pc` is the start of `task_b`, with bit 0 set by `.thumb_func`.',
    'Choose the stack size with care. It must hold the deepest calls of that flow, and no error appears if it is too small. The stack just grows into whatever lies below.',
  ], [
    ['Why does `yield` not save `r0` to `r3`?', 'Its caller does not expect them to survive a function call.'],
    ['A flow never calls `yield`. What happens?', 'The others never run. This is **cooperative** switching. The next but one lesson shows how a timer can force the switch.'],
  ], [
    whole({ id: 'three-tasks', title: 'Three in turn', task: 'Three flows take turns. `contexts` holds the saved `sp` of each, and `current` the number of the one that runs, 0 to 2. Write `yield`: save the present flow, go on to the next number, and continue that one. The program should print `AbcAbcAbc`.', hint: 'Push, then store `sp` at `contexts` + 4 × `current`. Count on, with 0 after 2. Load `sp` from the new place and pop.', trials: [{ output: 'AbcAbcAbc' }], body: 'push {r4-r11, lr}\nldr r1, =current\nldr r2, [r1]\nldr r3, =contexts\nstr sp, [r3, r2, lsl #2]\nadds r2, r2, #1\ncmp r2, #3\nit eq\nmoveq r2, #0\nstr r2, [r1]\nldr sp, [r3, r2, lsl #2]\npop {r4-r11, pc}' }, threeTasks),
  ]), [
    '**Producing on demand.** Python has `yield`, and many languages have `async` and `await`. A function produces one value after another, and pauses in between. Without coroutines, it would have to store its whole state in a structure. Here `r0` carries the value across the switch:',
    demo('ldr r0, =stack_end\nldr r1, =squares\nstr r1, [r0, #-4]\nsubs r0, r0, #36\nldr r1, =other\nstr r0, [r1]\nbl swap\nmov r5, r0              @ r5 = 1\nbl swap\nmov r5, r0              @ r5 = 4\nbl swap\nsvc #2                  @ print 9\nsvc #0\n\n@ produces 1, 4, 9 and so on\n.thumb_func\nsquares:\nmovs r4, #1\n1:\nmul r0, r4, r4\nbl swap\nadds r4, r4, #1\nb 1b\n\n@ switch, and leave r0 as it is\nswap:\npush {r4-r11, lr}\nldr r1, =other\nldr r2, [r1]\nstr sp, [r1]\nmov sp, r2\npop {r4-r11, pc}\n\n.data\nother: .word 0\n.align 3\n.space 64\nstack_end:\n.word 0'),
  ]),

  withUse(lesson('system-calls', 'System calls', 'Separate a program from the system that serves it.', [
    'An operating system must not let a faulty program stop everything. So a Cortex-M has two levels. **Privileged** code may do anything. **Unprivileged** code cannot change the system registers, and with a protection unit also not touch the memory of others. When it needs a service, it asks with [[svc]].',
    'Until now, `svc` led to services of the simulator. If you set entry 11 of the vector table, it leads to **your** handler. From then on `svc #2` no longer prints, so these programs show their results in registers and memory. `bx lr` ends them.',
    { table: [['Register', 'Use'], ['`msp`', 'the main stack, for handlers and the system'], ['`psp`', 'the process stack, for programs'], ['`control` bit 0', '1: unprivileged'], ['`control` bit 1', '1: the program uses `psp`']] },
    'The number of the service is part of the instruction. The handler finds the instruction through the return address, which is in the frame that the CPU pushed. The arguments are there too, and the result goes back the same way:',
    demo(`${VTOR}ldr r0, =stack_end\nmsr psp, r0\nmovs r0, #3\nmsr control, r0         @ unprivileged, on psp\nisb\nmovs r0, #20\nmovs r1, #22\nsvc #1                  @ ask for service 1\nmov r4, r0              @ r4 = 42\nbx lr\n\n.thumb_func\non_svc:\nmrs r0, psp             @ the caller's frame\nldr r1, [r0, #24]       @ return address\nldrb r1, [r1, #-2]      @ r1 = 1\nldr r2, =services\nldr r2, [r2, r1, lsl #2]\nbx r2                   @ the service returns with bx lr\n\n.thumb_func\nadd_two:\nldr r1, [r0]            @ r1 = 20\nldr r2, [r0, #4]        @ r2 = 22\nadds r1, r1, r2\nstr r1, [r0]            @ the caller's r0\nbx lr\n\n.align 8\nvectors:\n.word 0x20010000\n.fill 10, 4, 0\n.word on_svc            @ number 11\n\n.data\nservices: .word 0, add_two\n.align 3\n.space 128\nstack_end:\n.word 0`),
    '**Why not use r0 directly?** At entry the registers still hold the caller\'s values, but if another interrupt comes first, they may not. The frame is always right. And the CPU restores `r0` from the frame at the end, so a result anywhere else would be lost.',
    '**Trust nothing.** The caller may be faulty or hostile. A real system checks the number of the service, and every address it is given: does this memory belong to the caller? Many security holes in operating systems are missing checks of this kind.',
    'There is no way for unprivileged code to write `control` back. Only a handler can, which is the point. See [[exceptions]] for the details.',
  ], [
    ['Why does the handler subtract 2 from the return address?', 'It points after the `svc`, which is 2 bytes long. The number is in its low byte, which comes first in memory.'],
    ['What would happen without `isb` after writing `control`?', 'Some of the next instructions could still run with the old settings.'],
  ], [
    whole({ id: 'check-service', title: 'Refuse unknown services', task: 'The program asks for service 1, which exists, and for service 9, which does not. The handler jumps to whatever it finds in the table. Complete it: for a number other than 1, the caller must get -1 in `r0`.', hint: 'Compare `r1` before you use the table. For a refusal, write -1 to the first word of the frame at `r0`.', trials: [{ words: { sum: 42, refused: -1 } }], begin: '@ your code here\nldr r2, =services\nldr r2, [r2, r1, lsl #2]\nbx r2', body: 'cmp r1, #1\nbne 1f\nldr r2, =services\nldr r2, [r2, r1, lsl #2]\nbx r2\n1:\nmov r2, #-1\nstr r2, [r0]            @ the caller gets -1\nbx lr' }, services),
  ]), [
    '**Every program you use.** When a program on a phone opens a file, it puts a number in `r7`, arguments in `r0` and up, and executes `svc #0`. Linux has more than 400 services. The C function `write` is little more than this. The next program shows the idea of passing the number in a register, which spares the handler the search for the instruction:',
    demo(`${VTOR}movs r7, #4             @ service 4, as for write on Linux\nmovs r0, #1\nsvc #0\nmov r4, r0              @ r4 = 5\nbx lr\n\n.thumb_func\non_svc:\nldr r0, [sp]            @ r0 = 1\nadds r0, r0, r7         @ just to show both arrived\nstr r0, [sp]\nbx lr\n\n.align 8\nvectors:\n.word 0x20010000\n.fill 10, 4, 0\n.word on_svc`),
    'Here the program runs on `msp`, so the frame is at `sp`.',
  ]),

  withUse(lesson('scheduler', 'A small operating system', 'Let a timer switch between tasks that know nothing of each other.', [
    'Coroutines must be polite and call `yield`. An operating system does not rely on that. A timer interrupts whatever is running, and the handler continues with another task. This is **preemptive** multitasking, and you know all its parts.',
    'When an interrupt arrives, the CPU itself pushes `r0` to `r3`, `r12`, `lr`, `pc` and the flags on the task\'s stack. The handler only has to add `r4` to `r11`, and exchange `psp`. On return, the CPU pops the frame of the **other** task.',
    { table: [['On the stack of a waiting task', 'Pushed by'], ['xPSR, `pc`, `lr`, `r12`, `r3` to `r0`', 'the CPU'], ['`r11` to `r4`', 'the handler, below that']] },
    'The switch does not happen in the timer handler itself, as that might have interrupted another handler. It only marks **PendSV**, an exception made for this purpose. With the lowest priority, it runs when all other handlers are done.',
    'Here two tasks count, each in an endless loop, and neither ever gives way. After 1000 rounds, A looks at how far B has come:',
    demo(kernel('ldr r1, =count_b\nmovw r4, #1000\n1:\nsubs r4, r4, #1\nbne 1b\nldr r0, [r1]            @ how far has B come?\nsvc #2                  @ print 645\nsvc #0', 'ldr r1, =count_b\nmovs r5, #0\n1:\nadds r5, r5, #1\nstr r5, [r1]\nb 1b', SWITCH, 'count_b: .word 0')),
    'It is long, but most of it is preparation. The heart is the 8 lines of `on_pend`.',
    '**What is missing for a real system**',
    { list: ['**More tasks**: a table of saved stack pointers, and a rule for choosing the next. Usually that is the most important task that is ready.', '**Waiting**: a task that waits for data should not get any time. Mark it as not ready until the data arrives.', '**An idle task** for when all are waiting. It executes `wfi` and saves power.', '**The floating-point registers**: if a task uses them, `s16` to `s31` must be saved too. Bit 4 of `lr` in the handler tells you.', '**Protection**, with unprivileged tasks and a memory protection unit.'] },
    'FreeRTOS and Zephyr, which run in billions of devices, switch tasks with nearly the same lines.',
  ], [
    ['Why does the prepared frame of B contain `0x01000000`?', 'It is the xPSR with only the T bit set. Without it, the CPU would try to run ARM code, and stop with a fault.'],
    ['Task A is in the middle of `ldr`, `adds`, `str` on a shared variable. What can happen now?', 'A switch can come between them, and B changes the variable. Then A overwrites that change. Use `ldrex` and `strex`, or block interrupts for a moment.'],
  ], [
    whole({ id: 'task-switch', title: 'Write the switch', task: 'Task A waits until task B has computed an answer. Write `on_pend`, which switches between them, without looking at the lesson. The register `r8` of task A must survive. The program should print `42`.', hint: 'Get `psp` with `mrs`, store `r4` to `r11` below it with `stmdb`, and exchange the result with the word at `other`. Then the same backwards.', trials: [{ output: '42' }], body: SWITCH }, (pend) => kernel('mov r8, #2\nldr r1, =answer\n1:\nldr r0, [r1]\ncmp r0, #0\nbeq 1b                  @ wait for B\nadd r0, r0, r8\nsvc #2                  @ should print 42\nsvc #0', 'movs r4, #0\nmovs r5, #4\nmov r8, #1000           @ the same register as in A\n1:\nadds r4, r4, #10\nsubs r5, r5, #1\nbne 1b\nldr r1, =answer\nstr r4, [r1]            @ 40\n2:\nb 2b', pend, 'answer: .word 0')),
  ]), [
    '**A drone.** One task reads the motion sensors and corrects the motors 1000 times a second. Another listens to the remote control, a third stores the flight on a memory card. Storing may take 50 milliseconds, but the motors cannot wait that long. With a scheduler, the important task interrupts the slow one, and each is written as if it were alone.',
    '**How much does it cost?** On a real Cortex-M4 a switch takes roughly 60 to 100 cycles. At 1000 switches a second and 100 MHz, that is a tenth of a percent:',
    demo('movs r0, #100           @ cycles per switch\nmov r1, #1000           @ switches per second\nmul r0, r0, r1\nldr r1, =100000         @ a thousandth of the cycles in a second\nudiv r0, r0, r1         @ r0 = 1\nsvc #0'),
  ]),

  withUse(lesson('crash-reports', 'Reports after a crash', 'Find out where and why a program failed.', [
    'A device fails at a customer\'s home, a thousand miles from your debugger. What do you wish to know? Which instruction failed, who called that function, and why. The processor knows all of it at the moment of the crash. You only have to write it down.',
    'A failed memory access, an unknown instruction and similar errors raise a **fault**. Without other settings it is a HardFault, entry 3 of the vector table. The frame on the stack tells **where**, and two registers tell **why**:',
    { table: [['Source', 'Tells you'], ['frame, offset 24', '`pc`: the instruction that failed'], ['frame, offset 20', '`lr`: usually where the function was called from'], ['CFSR at `0xe000ed28`', 'the kind of fault, one bit for each'], ['BFAR at `0xe000ed38`', 'the address it tried to use, if bit 15 of CFSR is set']] },
    demo(`${VTOR}ldr r1, =0xf0000000     @ nothing is there\nbad:\nldr r0, [r1]\nsvc #0\n\n.thumb_func\non_fault:\nldr r4, [sp, #24]       @ the instruction that failed\nldr r5, =bad\nsubs r5, r4, r5         @ r5 = 0\nldr r6, =0xe000ed28     @ CFSR\nldr r0, [r6]\nsvc #4                  @ print 0x00008200\nldr r0, [r6, #16]       @ BFAR\nsvc #4                  @ print 0xf0000000\nsvc #0\n\n.align 8\nvectors:\n.word 0x20010000, 0, 0\n.word on_fault          @ number 3: HardFault`),
    'Bit 9 of CFSR means a precise data bus error, and bit 15 that BFAR is valid. [[interrupts|The reference]] lists all bits.',
    'From an address to a line of source is one command: `arm-none-eabi-addr2line -e main.elf 0x1da`. Keep the `.elf` file of every version you hand out, or the addresses will tell you nothing.',
    '**Typical causes**',
    { table: [['What you see', 'What probably happened'], ['BFAR close to 0', 'a field of a structure was read through a null pointer'], ['`pc` is even, or INVSTATE is set', 'a jump to an address without bit 0, such as a missing `.thumb_func`'], ['`pc` is not in the code at all', 'the return address on the stack was overwritten'], ['STKERR is set', 'the stack has overflowed'], ['UNDEFINSTR is set', 'the CPU ran into data, or the FPU was not enabled']] },
    '**A robust handler** does as little as possible. The stack may be damaged, so it should check `sp`, write the values to a place that survives a restart, and then restart the device. It also tests bit 2 of `lr` to learn whether the frame is on `msp` or `psp`.',
  ], [
    ['`lr` in the frame is no help if the function had called another one before. Why?', 'That call overwrote `lr`. The way back is then on the stack, where the function saved it.'],
    ['Why must the handler not simply return?', 'It would return to the instruction that failed, which would fail again, forever.'],
  ], [
    whole({ id: 'step-over', title: 'Skip what failed', task: 'Two loads in this program fail. Write a handler that skips the instruction that failed and goes on. It may be 2 or 4 bytes long: it has 4 if the upper 5 bits of its first halfword are 29 or more. The program should print `7`.', hint: 'Load the address from `[sp, #24]`, and the halfword from there. Shift that right by 11 and compare with 29. Store the new address in the frame.', trials: [{ output: '7' }], body: 'ldr r0, [sp, #24]\nldrh r1, [r0]\nlsrs r1, r1, #11\ncmp r1, #29\nite hs\naddhs r0, r0, #4\naddlo r0, r0, #2\nstr r0, [sp, #24]\nbx lr' }, stepOver),
  ]), [
    '**How much memory does this chip have?** Start-up code sometimes tries it out: it reads at larger and larger addresses until a fault comes. The handler notes the failure and skips the load. In this simulator, RAM starts at `0x20000000` and has 64 KB:',
    demo(`${VTOR}mov r4, #0x20000000\nmovs r5, #0             @ set by the handler\n1:\nldr r0, [r4]\ncbnz r5, 2f\nadd r4, r4, #0x4000     @ 16 KB further\nb 1b\n2:\nsub r0, r4, #0x20000000\nlsrs r0, r0, #10        @ in KB\nsvc #2                  @ print 64\nsvc #0\n\n.thumb_func\non_fault:\nmovs r5, #1\nldr r0, [sp, #24]\nadds r0, r0, #2         @ this load has 2 bytes\nstr r0, [sp, #24]\nbx lr\n\n.align 8\nvectors:\n.word 0x20010000, 0, 0\n.word on_fault`),
    'The handler changes `r5` on purpose, to tell the program something. Normally it must preserve it.',
  ]),
] }
