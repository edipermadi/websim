import type { Example } from '../examples'

export const examples: Example[] = [
  {
    id: 'hello', title: 'Hello, world', output: 'Hello, A64!\n',
    source: `// Prints a string one character at a time.
// Services: svc #1 character, #2 integer, #3 string, #4 hex.
// svc #0 is a Linux system call, with its number in x8.

        .text
        .global _start
_start:
        ldr     x19, =message   // address of the first character
next:
        ldrb    w0, [x19], #1   // load a byte, then move on
        cbz     w0, done        // stop at the zero terminator
        svc     #1              // print the character in x0
        b       next
done:
        mov     x0, #0          // exit code
        mov     x8, #93         // exit
        svc     #0

        .data
message:
        .asciz  "Hello, A64!\\n"
`,
  },
  {
    id: 'linux', title: 'Hello from Linux', output: 'Hello, Linux!\n',
    source: `// Uses only Linux system calls, so it also runs on a real 64-bit ARM computer:
//   as -o hello.o hello.s && ld -o hello hello.o && ./hello

        .global _start
_start:
        mov     x0, #1          // 1 is the standard output
        adr     x1, message     // address of the text
        mov     x2, #length     // number of bytes
        mov     x8, #64         // write
        svc     #0

        mov     x0, #0          // exit code
        mov     x8, #93         // exit
        svc     #0

message:
        .ascii  "Hello, Linux!\\n"
        .equ    length, . - message
`,
  },
  {
    id: 'printf', title: 'C library: printf',
    output: 'The C library prints through a serial port.\n 1 squared is  1\n 2 squared is  4\n 3 squared is  9\nresult of copy: "AArch64", 7 characters\nhalf of 5 is 2.50\n',
    source: `// Calls functions of newlib, a C library for small systems. It prints through the serial port.
// The QEMU button downloads this program, ready to run in QEMU with the same library.

        .text
        .global main
main:
        stp     x19, x30, [sp, #-16]!   // sp stays a multiple of 16
        ldr     x0, =title
        bl      puts                    // prints a string and a new line

        mov     w19, #1
1:
        ldr     x0, =line               // first argument: the format
        mov     w1, w19                 // for the first %2d
        mul     w2, w19, w19            // for the second
        bl      printf                  // may change x0-x18, but not x19
        add     w19, w19, #1
        cmp     w19, #3
        b.le    1b

        ldr     x0, =copy               // to
        ldr     x1, =name               // from
        mov     x2, #8                  // bytes, with the 0 at the end
        bl      memcpy
        ldr     x0, =copy
        bl      strlen
        mov     x2, x0
        ldr     x1, =copy
        ldr     x0, =result
        bl      printf

        ldr     x0, =half
        fmov    d0, #2.5                // %f takes a double, in d0
        bl      printf

        mov     w0, #0                  // the exit code
        ldp     x19, x30, [sp], #16
        ret                             // returning from main ends the program

        .section .rodata
title:  .asciz  "The C library prints through a serial port."
line:   .asciz  "%2d squared is %2d\\n"
result: .asciz  "result of copy: \\"%s\\", %ld characters\\n"
half:   .asciz  "half of 5 is %.2f\\n"
name:   .asciz  "AArch64"

        .bss
copy:   .space  8
`,
  },
  {
    id: 'input', title: 'Keyboard input: guess the number',
    input: '50\n30\n42\n',
    output: 'Guess a number from 1 to 100: 50\nToo high. Try again: 30\nToo low. Try again: 42\nRight! Guesses: 3\n',
    source: `// Reads numbers from the line below the output. The program waits there until you press Enter.
// svc #7 reads a character, svc #8 a line, and svc #9 a number.
        .equ    SECRET, 42

        .text
        .global main
main:
        mov     x19, #0                 // number of guesses
        ldr     x0, =question
ask:
        svc     #3                      // print the string at x0
        svc     #9                      // wait for a number, in x0
        add     x19, x19, #1
        cmp     x0, #SECRET
        b.eq    right
        ldr     x1, =high
        ldr     x2, =low
        csel    x0, x1, x2, gt
        b       ask
right:
        ldr     x0, =done
        svc     #3
        mov     x0, x19
        svc     #2
        mov     x0, #'\\n'
        svc     #1
        mov     x0, #0
        ret

        .section .rodata
question: .asciz "Guess a number from 1 to 100: "
high:   .asciz  "Too high. Try again: "
low:    .asciz  "Too low. Try again: "
done:   .asciz  "Right! Guesses: "
`,
  },
  {
    id: 'uart', title: 'Serial port without a library',
    output: 'Hello, UART!\n',
    source: `// Drives the serial port of QEMU's virt board, a PL011, by its registers.
        .equ    UART, 0x09000000
        .equ    DATA, 0x00              // write a byte to send it
        .equ    FLAGS, 0x18             // bit 5: the sender is full
        .equ    CONTROL, 0x30           // bits 0, 8 and 9: UART, sender and receiver on

        .text
        .global main
main:
        ldr     x1, =UART
        mov     w0, #0x301
        str     w0, [x1, #CONTROL]
        ldr     x2, =message
next:
        ldrb    w0, [x2], #1
        cbz     w0, done
wait:
        ldr     w3, [x1, #FLAGS]
        tbnz    w3, #5, wait            // no space for another byte yet
        str     w0, [x1, #DATA]
        b       next
done:
        mov     x0, #0
        ret

        .section .rodata
message: .asciz "Hello, UART!\\n"
`,
  },
  {
    id: 'fibonacci', title: 'Fibonacci', output: '0 1 1 2 3 5 8 13 21 34 55 89 \nF(90) = 2880067194370816120\n',
    source: `// Fibonacci numbers. The 90th one needs 64 bits.
        .equ    COUNT, 12

_start:
        mov     x19, #0         // current
        mov     x20, #1         // next
        mov     w21, #0         // index
loop:
        cmp     w21, #COUNT
        b.hs    quiet
        mov     x0, x19
        svc     #2              // print integer
        mov     x0, #' '
        svc     #1              // print character
quiet:
        add     x9, x19, x20    // step the pair forward
        mov     x19, x20
        mov     x20, x9
        add     w21, w21, #1
        cmp     w21, #90
        b.ne    loop

        ldr     x0, =label
        svc     #3              // print string
        mov     x0, x19
        svc     #2
        mov     x0, #'\\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93
        svc     #0

        .data
label:  .asciz  "\\nF(90) = "
`,
  },
  {
    id: 'array-sum', title: 'Sum of an array', output: 'sum = 100\n',
    source: `// Adds signed words to a 64-bit total.
_start:
        ldr     x0, =values
        mov     x1, #5
        bl      sum
        mov     x19, x0         // printing uses x0

        ldr     x0, =label
        svc     #3
        mov     x0, x19
        svc     #2
        mov     x0, #'\\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93
        svc     #0

// x0 = sum of the x1 words at x0
sum:
        mov     x9, #0
1:      ldrsw   x10, [x0], #4   // load a word with its sign, then move on
        add     x9, x9, x10
        subs    x1, x1, #1      // sets the flags
        b.ne    1b
        mov     x0, x9
        ret

        .data
values: .word   10, 20, -30, 40, 60
label:  .asciz  "sum = "
`,
  },
  {
    id: 'factorial', title: 'Recursive factorial', output: '20! = 2432902008176640000\n',
    source: `// Each call keeps its argument and return address on the stack.
// Watch the Stack tab while it runs.
_start:
        ldr     x0, =label
        svc     #3
        mov     x0, #20         // the largest factorial that fits in 64 bits
        bl      factorial
        svc     #2
        mov     x0, #'\\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93
        svc     #0

// x0 = x0!
factorial:
        cmp     x0, #1
        b.ls    1f
        stp     x29, x30, [sp, #-32]!   // sp must stay a multiple of 16
        mov     x29, sp
        str     x19, [sp, #16]
        mov     x19, x0
        sub     x0, x0, #1
        bl      factorial
        mul     x0, x0, x19
        ldr     x19, [sp, #16]
        ldp     x29, x30, [sp], #32
        ret
1:      mov     x0, #1
        ret

        .data
label:  .asciz  "20! = "
`,
  },
  {
    id: 'gcd', title: 'Greatest common divisor', output: 'gcd = 21\n',
    source: `// Euclid's algorithm. There is no remainder instruction:
// msub subtracts quotient times divisor instead.
_start:
        mov     x19, #1071
        mov     x20, #462
loop:
        udiv    x9, x19, x20            // quotient
        msub    x10, x9, x20, x19       // remainder = x19 - x9 * x20
        mov     x19, x20
        mov     x20, x10
        cbnz    x20, loop

        ldr     x0, =label
        svc     #3
        mov     x0, x19
        svc     #2
        mov     x0, #'\\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93
        svc     #0

        .data
label:  .asciz  "gcd = "
`,
  },
  {
    id: 'select', title: 'Conditions without branches', output: 'min -7, max 12, |min| 7\n',
    source: `// csel and its relatives choose a value by the flags, so there is nothing to jump over.
_start:
        mov     x19, #12
        mov     x20, #-7
        cmp     x19, x20
        csel    x21, x19, x20, lt       // the smaller one
        csel    x22, x19, x20, gt       // the larger one
        cmp     x21, #0
        cneg    x23, x21, lt            // negate if negative

        ldr     x0, =first
        svc     #3
        mov     x0, x21
        svc     #2
        ldr     x0, =second
        svc     #3
        mov     x0, x22
        svc     #2
        ldr     x0, =third
        svc     #3
        mov     x0, x23
        svc     #2
        mov     x0, #'\\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93
        svc     #0

        .data
first:  .asciz  "min "
second: .asciz  ", max "
third:  .asciz  ", |min| "
`,
  },
  {
    id: 'wide', title: '128-bit arithmetic', output: '0x0000000000000001 0x0000000000000000\n0xfffffffffffffffe 0x0000000000000001\n',
    source: `// Two registers hold a 128-bit number. The carry flag links the halves.
_start:
        mov     x9, #-1                 // low half: all ones
        mov     x10, #0                 // high half
        adds    x20, x9, #1             // add to the low half and set the carry
        adc     x19, x10, xzr           // add the carry to the high half
        bl      print

        mul     x20, x9, x9             // low half of a product
        umulh   x19, x9, x9             // high half
        bl      print

        mov     x0, #0
        mov     x8, #93
        svc     #0

// Prints x19 and x20 in hexadecimal.
print:
        mov     x0, x19
        svc     #4
        mov     x0, #' '
        svc     #1
        mov     x0, x20
        svc     #4
        mov     x0, #'\\n'
        svc     #1
        ret
`,
  },
  {
    id: 'bit-fields', title: 'Bit fields', output: 'red 18, green 52, blue 86\nswapped 0x0000000000563412\n',
    source: `// Takes a colour apart and puts it together in another order.
_start:
        ldr     w19, =0x123456
        ubfx    w20, w19, #16, #8       // 8 bits from bit 16
        ubfx    w21, w19, #8, #8
        and     w22, w19, #0xff

        ldr     x0, =red
        svc     #3
        mov     w0, w20
        svc     #2
        ldr     x0, =green
        svc     #3
        mov     w0, w21
        svc     #2
        ldr     x0, =blue
        svc     #3
        mov     w0, w22
        svc     #2

        mov     w23, w20                // red goes to the bottom
        bfi     w23, w21, #8, #8        // green stays in the middle
        bfi     w23, w22, #16, #8       // blue goes to the top
        ldr     x0, =swapped
        svc     #3
        mov     w0, w23
        svc     #4
        mov     x0, #'\\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93
        svc     #0

        .data
red:     .asciz "red "
green:   .asciz ", green "
blue:    .asciz ", blue "
swapped: .asciz "\\nswapped "
`,
  },
  {
    id: 'sort', title: 'Bubble sort', output: '-8 1 3 5 9 42 ',
    source: `// Sorts words in memory. ldp and stp handle two neighbours at once.
_start:
        ldr     x19, =values
        mov     x20, #6                 // number of elements
outer:
        subs    x20, x20, #1
        b.eq    print
        mov     x9, x19
        mov     x10, x20
inner:
        ldp     w11, w12, [x9]
        cmp     w11, w12
        b.le    1f
        stp     w12, w11, [x9]          // wrong order: store them swapped
1:      add     x9, x9, #4
        subs    x10, x10, #1
        b.ne    inner
        b       outer

print:
        mov     x20, #0
2:      ldrsw   x0, [x19, x20, lsl #2]  // index times 4
        svc     #2
        mov     x0, #' '
        svc     #1
        add     x20, x20, #1
        cmp     x20, #6
        b.ne    2b
        mov     x0, #0
        mov     x8, #93
        svc     #0

        .data
values: .word   5, 42, -8, 9, 1, 3
`,
  },
  {
    id: 'primes', title: 'Sieve of Eratosthenes', output: '2 3 5 7 11 13 17 19 23 29 31 37 41 43 47 53 59 61 ',
    source: `// Primes below 64. One register holds the whole sieve, a bit for each number.
_start:
        mov     x19, #-1                // every number may be prime
        mov     x20, #2
next:
        lsr     x9, x19, x20
        tbz     x9, #0, skip            // crossed out already
        mov     x0, x20
        svc     #2
        mov     x0, #' '
        svc     #1

        mov     x10, #1
        add     x11, x20, x20           // the first multiple
cross:
        cmp     x11, #64
        b.hs    skip
        lsl     x12, x10, x11
        bic     x19, x19, x12           // clear its bit
        add     x11, x11, x20
        b       cross
skip:
        add     x20, x20, #1
        cmp     x20, #64
        b.ne    next
        mov     x0, #0
        mov     x8, #93
        svc     #0
`,
  },
  {
    id: 'jump-table', title: 'Jump table', output: '12 + 4 = 16\n12 - 4 = 8\n12 * 4 = 48\n',
    source: `// Calls functions through a table of their addresses.
_start:
        mov     x19, #0
loop:
        mov     x0, #12
        svc     #2
        ldr     x0, =signs
        ldrb    w0, [x0, x19]
        bl      spaced
        mov     x0, #4
        svc     #2
        mov     x0, #'='
        bl      spaced

        ldr     x9, =table
        ldr     x9, [x9, x19, lsl #3]   // an address has 8 bytes
        mov     x0, #12
        mov     x1, #4
        blr     x9                      // call it
        svc     #2
        mov     x0, #'\\n'
        svc     #1

        add     x19, x19, #1
        cmp     x19, #3
        b.ne    loop
        mov     x0, #0
        mov     x8, #93
        svc     #0

plus:   add     x0, x0, x1
        ret
minus:  sub     x0, x0, x1
        ret
times:  mul     x0, x0, x1
        ret

// Prints the character in x0 between two spaces.
spaced:
        mov     x9, x0
        mov     x0, #' '
        svc     #1
        mov     x0, x9
        svc     #1
        mov     x0, #' '
        svc     #1
        ret

        .data
table:  .xword  plus, minus, times
signs:  .ascii  "+-*"
`,
  },
  {
    id: 'atomics', title: 'Atomic instructions', output: 'tickets 100 101 102\nlock free 1, again 0\nhighest 42\n',
    source: `// Changes memory in one step, so that other cores cannot get in between.
// These instructions came with ARMv8.1. GNU as needs the next line for them.
        .arch   armv8.1-a

        .text
        .global _start
_start:
        // ldadd gives each caller another number
        ldr     x0, =tickets
        svc     #3
        mov     x20, #3
1:
        ldr     x1, =counter
        mov     x2, #1
        ldadd   x2, x0, [x1]            // x0 is the old value
        svc     #2
        subs    x20, x20, #1
        mov     x0, #' '
        mov     x3, #'\\n'
        csel    x0, x0, x3, ne
        svc     #1
        b.ne    1b

        // swp takes a lock: whoever gets 0 back has it
        ldr     x0, =free
        svc     #3
        bl      try_lock
        svc     #2
        ldr     x0, =again
        svc     #3
        bl      try_lock
        svc     #2

        // cas can do anything: here, keep the largest number below 50
        ldr     x4, =highest
        mov     x5, #0
2:
        mul     x6, x5, x5
        add     x6, x6, x5              // 0, 2, 6, 12, 20, 30, 42, 56
        cmp     x6, #50
        b.hs    4f
        ldr     x7, [x4]                // what we expect
3:
        cmp     x6, x7
        b.ls    5f                      // not larger
        mov     x8, x7
        cas     x7, x6, [x4]            // x7 becomes what was there
        cmp     x7, x8
        b.ne    3b                      // changed meanwhile: try again
5:
        add     x5, x5, #1
        b       2b
4:
        ldr     x0, =largest
        svc     #3
        ldr     x0, [x4]
        svc     #2
        mov     x0, #'\\n'
        svc     #1

        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = 1 if the lock was free and is now ours, else 0
try_lock:
        ldr     x1, =lock
        mov     w2, #1
        swpa    w2, w0, [x1]
        eor     w0, w0, #1
        ret

        .section .rodata
tickets: .asciz "tickets "
free:   .asciz  "lock free "
again:  .asciz  ", again "
largest: .asciz "\\nhighest "

        .data
        .balign 8
counter: .xword 100
highest: .xword 0
lock:   .word   0
`,
  },
  {
    id: 'float', title: 'Floating point: mean and deviation', output: 'mean 5\ndeviation 2\n',
    source: `// The mean and standard deviation of eight numbers, in double precision.
// Choose "Floating point and vectors" above the registers to watch d0-d31.

        .global _start
_start:
        ldr     x1, =numbers
        mov     x2, #count
        movi    d8, #0                  // sum
        movi    d9, #0                  // sum of the squares
1:
        ldr     d0, [x1], #8
        fadd    d8, d8, d0
        fmadd   d9, d0, d0, d9          // d9 = d0 * d0 + d9
        subs    x2, x2, #1
        b.ne    1b

        mov     x2, #count
        ucvtf   d1, x2                  // the count as a floating-point number
        fdiv    d8, d8, d1              // mean
        fdiv    d9, d9, d1
        fmsub   d9, d8, d8, d9          // mean of the squares - mean * mean
        fsqrt   d9, d9

        ldr     x0, =s_mean
        svc     #3
        fmov    d0, d8
        svc     #6                      // print the double in d0
        ldr     x0, =s_dev
        svc     #3
        fmov    d0, d9
        svc     #6
        mov     x0, #10
        svc     #1

        mov     x0, #0
        mov     x8, #93
        svc     #0

        .data
        .align  3
numbers: .double 2, 4, 4, 4, 5, 5, 7, 9
        .equ    count, (. - numbers) / 8
s_mean: .asciz  "mean "
s_dev:  .asciz  "\\ndeviation "
`,
  },
  {
    id: 'neon-dot', title: 'NEON: dot product', output: 'dot = 204\n',
    source: `// Multiplies and sums eight pairs of numbers, four at a time.
// Choose "Floating point and vectors", then "Vector, 4 singles", to watch the lanes.

        .global _start
_start:
        ldr     x0, =left
        ldr     x1, =right
        mov     x2, #8                  // number of elements, a multiple of 4
        movi    v0.4s, #0               // four running sums
loop:
        ldr     q1, [x0], #16           // four numbers from each array
        ldr     q2, [x1], #16
        fmla    v0.4s, v1.4s, v2.4s     // sums += left * right, lane by lane
        subs    x2, x2, #4
        b.ne    loop

        faddp   v0.4s, v0.4s, v0.4s     // add neighbours: two sums are left
        faddp   s0, v0.2s               // and one

        ldr     x0, =text
        svc     #3
        svc     #5                      // print the single in s0
        mov     x0, #10
        svc     #1

        mov     x0, #0
        mov     x8, #93
        svc     #0

        .data
        .align  4
left:   .float  1, 2, 3, 4, 5, 6, 7, 8
right:  .float  1, 2, 3, 4, 5, 6, 7, 8
text:   .asciz  "dot = "
`,
  },
  {
    id: 'neon-upper', title: 'NEON: text to upper case', output: 'NEON CHANGES 16 LETTERS AT ONCE!\n',
    source: `// Turns lower-case letters into capitals, 16 characters at a time and without branches.
// Choose "Vector, 8-bit" in the vector registers to watch the bytes.

        .global _start
_start:
        ldr     x1, =text
        mov     x2, #size
        movi    v1.16b, #'a'
        movi    v2.16b, #26             // number of letters
        movi    v3.16b, #0x20           // the bit between 'a' and 'A'
1:
        ldr     q0, [x1]
        sub     v4.16b, v0.16b, v1.16b  // 0 to 25 for lower-case letters
        cmhi    v4.16b, v2.16b, v4.16b  // all ones where 26 > v4, unsigned
        and     v4.16b, v4.16b, v3.16b  // 0x20 there, 0 elsewhere
        eor     v0.16b, v0.16b, v4.16b
        str     q0, [x1], #16
        subs    x2, x2, #16
        b.hi    1b

        ldr     x0, =text
        svc     #3
        mov     x0, #0
        mov     x8, #93
        svc     #0

        .data
        .align  4
text:   .ascii  "Neon changes 16 letters at once!"
        .equ    size, . - text
        .asciz  "\\n"
`,
  },
  {
    id: 'neon-grey', title: 'NEON: colour to grey', output: '0x039f8000ff1d954d\n',
    source: `// Turns eight RGB pixels into grey levels at once: (77 R + 150 G + 29 B) / 256.

        .global _start
_start:
        ldr     x0, =pixels
        ld3     {v0.8b-v2.8b}, [x0]     // v0 = eight reds, v1 = greens, v2 = blues
        movi    v4.8b, #77
        movi    v5.8b, #150
        movi    v6.8b, #29
        umull   v7.8h, v0.8b, v4.8b     // 8-bit lanes times 8-bit lanes gives 16 bits
        umlal   v7.8h, v1.8b, v5.8b
        umlal   v7.8h, v2.8b, v6.8b
        rshrn   v0.8b, v7.8h, #8        // divide by 256, rounding, back to bytes

        umov    x0, v0.d[0]             // the first pixel is the lowest byte
        svc     #4
        mov     x0, #10
        svc     #1

        mov     x0, #0
        mov     x8, #93
        svc     #0

        .data
pixels: .byte   255, 0, 0,   0, 255, 0,   0, 0, 255,   255, 255, 255
        .byte   0, 0, 0,   128, 128, 128,   200, 150, 100,   10, 0, 0
`,
  },
]
