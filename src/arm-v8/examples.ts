import type { Example } from '../examples'
import { cookbook } from './cookbook'

const list: Example[] = [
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
    id: 'kernel', title: 'A small kernel', output: 'The kernel runs at EL1.\nHello from EL0! 6 * 7 = 42\nProgram 1 ended with code 0.\nNow I use a bad pointer.\nProgram 2 failed: class 36 at address 16.\nNothing left to run.\n',
    source: `// A kernel at EL1 runs two programs at EL0, one after the other. It gives them three system calls,
// with the number in x8, and survives the second program, which crashes.
// The program starts at EL1, because it has instructions for that level.

        .equ    CALL_END, 0             // x0 = code
        .equ    CALL_PRINT, 1           // x0 = string
        .equ    CALL_NUMBER, 2          // x0 = number

        .text
        .global _start
_start:
        ldr     x0, =vectors            // from here on, all exceptions come to us
        msr     vbar_el1, x0
        ldr     x0, =hello
        bl      print

next_program:
        ldr     x1, =running            // programs can change every register, so this is in memory
        ldr     x2, [x1]
        add     x3, x2, #1
        str     x3, [x1]
        ldr     x1, =programs
        ldr     x0, [x1, x2, lsl #3]
        cbz     x0, finished
        msr     elr_el1, x0             // where it starts
        msr     spsr_el1, xzr           // at EL0
        ldr     x0, =user_stack_end
        msr     sp_el0, x0
        eret

finished:
        ldr     x0, =nothing
        bl      print
        mov     w0, #0x20               // semihosting: end with the code in this block
        ldr     x1, =exit_block
        hlt     #0xf000

// ---- exceptions ----

from_user:
        sub     sp, sp, #256            // keep the registers of the program on the stack of the kernel
        stp     x0, x1, [sp]
        stp     x2, x3, [sp, #16]
        stp     x4, x5, [sp, #32]
        stp     x6, x7, [sp, #48]
        stp     x8, x9, [sp, #64]
        stp     x10, x11, [sp, #80]
        stp     x12, x13, [sp, #96]
        stp     x14, x15, [sp, #112]
        stp     x16, x17, [sp, #128]
        stp     x18, x19, [sp, #144]
        stp     x29, x30, [sp, #160]    // functions keep x19 to x28

        mrs     x9, esr_el1
        lsr     x9, x9, #26             // the class of the exception
        cmp     x9, #0x15
        b.ne    failed                  // not an svc
        cmp     x8, #CALL_NUMBER
        b.hi    failed
        adr     x9, calls
        ldr     w10, [x9, x8, lsl #2]
        add     x9, x9, x10
        br      x9
calls:  .word   call_end - calls, call_print - calls, call_number - calls

call_print:
        bl      print                   // x0 still is what the program put there
        b       back
call_number:
        bl      print_number
back:
        ldp     x0, x1, [sp]
        ldp     x2, x3, [sp, #16]
        ldp     x4, x5, [sp, #32]
        ldp     x6, x7, [sp, #48]
        ldp     x8, x9, [sp, #64]
        ldp     x10, x11, [sp, #80]
        ldp     x12, x13, [sp, #96]
        ldp     x14, x15, [sp, #112]
        ldp     x16, x17, [sp, #128]
        ldp     x18, x19, [sp, #144]
        ldp     x29, x30, [sp, #160]
        add     sp, sp, #256
        eret                            // continue after the svc

call_end:
        mov     x19, x0
        ldr     x0, =ended
        bl      print_program
        mov     x0, x19
        b       last_number
failed:
        ldr     x0, =crashed
        bl      print_program
        mrs     x0, esr_el1
        lsr     x0, x0, #26
        bl      print_number
        ldr     x0, =at_address
        bl      print
        mrs     x0, far_el1             // the address that it could not use
last_number:
        bl      print_number
        ldr     x0, =dot
        bl      print
        add     sp, sp, #256            // forget the registers: this program is over
        b       next_program

// ---- output through the serial port, which only EL1 can use ----

// print the string at x0
print:
        ldr     x1, =0x09000000
1:      ldrb    w2, [x0], #1
        cbz     w2, 2f
        str     w2, [x1]
        b       1b
2:      ret

// print the unsigned number x0
print_number:
        ldr     x1, =digits_end
        mov     x2, #10
1:      udiv    x3, x0, x2
        msub    x4, x3, x2, x0
        add     w4, w4, #'0'
        strb    w4, [x1, #-1]!
        mov     x0, x3
        cbnz    x0, 1b
        mov     x0, x1
        b       print

// print "Program", its number, and the text at x0
print_program:
        stp     x30, x0, [sp, #-16]!
        ldr     x0, =program
        bl      print
        ldr     x0, =running
        ldr     x0, [x0]
        bl      print_number
        ldp     x30, x0, [sp], #16
        b       print

// ---- the vector table: 16 entries of 128 bytes ----

        .balign 2048
vectors:
        .rept   8                       // from the kernel itself: a mistake in here
        b       .
        .balign 128
        .endr
        b       from_user               // svc and faults from EL0
        .balign 128
        .rept   7                       // interrupts are masked, and there is no 32-bit code
        b       .
        .balign 128
        .endr

// ---- the programs ----

program_1:
        ldr     x0, =greeting
        mov     x8, #CALL_PRINT
        svc     #0
        mov     x0, #6
        mov     x1, #7
        mul     x0, x0, x1
        mov     x8, #CALL_NUMBER
        svc     #0
        ldr     x0, =newline
        mov     x8, #CALL_PRINT
        svc     #0
        mov     x0, #0
        mov     x8, #CALL_END
        svc     #0

program_2:
        ldr     x0, =warning
        mov     x8, #CALL_PRINT
        svc     #0
        mov     x1, #16
        ldr     x0, [x1]                // nothing is there

        .section .rodata
hello:  .asciz  "The kernel runs at EL1.\\n"
nothing: .asciz "Nothing left to run.\\n"
program: .asciz "Program "
ended:  .asciz  " ended with code "
crashed: .asciz " failed: class "
at_address: .asciz " at address "
dot:    .asciz  ".\\n"
newline: .asciz "\\n"
greeting: .asciz "Hello from EL0! 6 * 7 = "
warning: .asciz "Now I use a bad pointer.\\n"

        .data
        .balign 8
programs: .xword program_1, program_2, 0
running: .xword 0                       // how many have been started
exit_block: .xword 0x20026, 0           // a normal end, with code 0

        .bss
        .balign 16
        .space  32
digits_end: .space 16
user_stack: .space 1024
user_stack_end:
`,
  },
  {
    id: 'time-sharing', title: 'Time sharing with a timer', output: '1a2b3c4d5e\n',
    source: `// Two programs run in turn, although neither ever gives up the CPU. A timer interrupts them.
// They wait for each other in loops, so without the interrupts the first would wait forever.

        .equ    SLICE, 5000             // counts of the timer until the other one gets its turn
        .equ    CALL_END, 0
        .equ    CALL_PRINT, 1           // x0 = character

        // A frame has all that a program needs to continue: x0 to x30, elr, spsr and sp.
        .equ    FRAME, 272

        .text
        .global _start
_start:
        ldr     x0, =vectors
        msr     vbar_el1, x0

        ldr     x1, =0x08000000         // interrupt controller: the distributor
        mov     w0, #1
        str     w0, [x1]                // on
        mov     w0, #1 << 27
        str     w0, [x1, #0x100]        // allow number 27, the timer
        ldr     x1, =0x08010000         // and its interface to the CPU
        mov     w0, #0xff
        str     w0, [x1, #4]            // every priority may pass
        mov     w0, #1
        str     w0, [x1]                // on

        ldr     x0, =frame_1            // two programs that have not started yet
        ldr     x1, =program_1
        ldr     x2, =user_stack_1
        bl      make_frame
        ldr     x0, =frame_2
        ldr     x1, =program_2
        ldr     x2, =user_stack_2
        bl      make_frame

        mov     x0, #SLICE
        msr     cntv_tval_el0, x0       // the timer fires after so many counts
        mov     x0, #1
        msr     cntv_ctl_el0, x0        // on
        ldr     x0, =frame_1
        mov     sp, x0
        b       continue                // interrupts are on as soon as it runs

// x0 = frame, x1 = where the program starts, x2 = its stack. The rest of the frame is 0.
make_frame:
        str     x1, [x0, #248]
        str     x2, [x0, #264]
        ret

// ---- exceptions: each program has a stack in the kernel, where its frame is ----

        .macro  save
        sub     sp, sp, #FRAME
        stp     x0, x1, [sp]
        stp     x2, x3, [sp, #16]
        stp     x4, x5, [sp, #32]
        stp     x6, x7, [sp, #48]
        stp     x8, x9, [sp, #64]
        stp     x10, x11, [sp, #80]
        stp     x12, x13, [sp, #96]
        stp     x14, x15, [sp, #112]
        stp     x16, x17, [sp, #128]
        stp     x18, x19, [sp, #144]
        stp     x20, x21, [sp, #160]
        stp     x22, x23, [sp, #176]
        stp     x24, x25, [sp, #192]
        stp     x26, x27, [sp, #208]
        stp     x28, x29, [sp, #224]
        mrs     x0, elr_el1
        mrs     x1, spsr_el1
        mrs     x2, sp_el0
        stp     x30, x0, [sp, #240]
        stp     x1, x2, [sp, #256]
        .endm

timer:
        save
        ldr     x1, =0x08010000
        ldr     w19, [x1, #0x0c]        // accept the interrupt: its number is 27
        mov     x0, #SLICE
        msr     cntv_tval_el0, x0       // the next one. This also ends the signal
        str     w19, [x1, #0x10]        // finished
        bl      switch
        b       continue

service:
        save
        mrs     x9, esr_el1
        lsr     x9, x9, #26
        cmp     x9, #0x15
        b.ne    end                     // a fault ends the program, too
        cmp     x8, #CALL_PRINT
        b.ne    end
        ldr     x0, [sp]                // the x0 of the program
        ldr     x1, =0x09000000
        str     w0, [x1]

continue:                               // go on with the program whose frame is at sp
        ldp     x30, x0, [sp, #240]
        ldp     x1, x2, [sp, #256]
        msr     elr_el1, x0
        msr     spsr_el1, x1
        msr     sp_el0, x2
        ldp     x0, x1, [sp]
        ldp     x2, x3, [sp, #16]
        ldp     x4, x5, [sp, #32]
        ldp     x6, x7, [sp, #48]
        ldp     x8, x9, [sp, #64]
        ldp     x10, x11, [sp, #80]
        ldp     x12, x13, [sp, #96]
        ldp     x14, x15, [sp, #112]
        ldp     x16, x17, [sp, #128]
        ldp     x18, x19, [sp, #144]
        ldp     x20, x21, [sp, #160]
        ldp     x22, x23, [sp, #176]
        ldp     x24, x25, [sp, #192]
        ldp     x26, x27, [sp, #208]
        ldp     x28, x29, [sp, #224]
        add     sp, sp, #FRAME
        eret

// change sp to the frame of the other program, if that still runs
switch:
        ldr     x9, =current
        ldr     x10, [x9]
        ldr     x11, =frames
        mov     x12, sp
        str     x12, [x11, x10, lsl #3]
        eor     x10, x10, #1
        ldr     x12, [x11, x10, lsl #3]
        cbz     x12, 1f
        str     x10, [x9]
        mov     sp, x12
1:      ret

end:
        ldr     x0, =running
        ldr     x1, [x0]
        subs    x1, x1, #1
        str     x1, [x0]
        b.eq    finished
        bl      switch
        ldr     x10, [x9]               // forget the one that ended
        eor     x10, x10, #1
        str     xzr, [x11, x10, lsl #3]
        b       continue
finished:
        mov     w0, #'\\n'
        ldr     x1, =0x09000000
        str     w0, [x1]
        mov     w0, #0x20               // semihosting: end with the code in this block
        ldr     x1, =exit_block
        hlt     #0xf000

        .balign 2048
vectors:
        .rept   8                       // from the kernel itself: a mistake in here
        b       .
        .balign 128
        .endr
        b       service                 // svc and faults from EL0
        .balign 128
        b       timer                   // interrupts from EL0
        .balign 128
        .rept   6
        b       .
        .balign 128
        .endr

// ---- the programs. "turn" says whose turn it is to print. ----

program_1:                              // 1 to 5
        ldr     x19, =turn
        mov     x20, #'1'
1:      ldr     x0, [x19]
        cbnz    x0, 1b                  // wait, without telling anybody
        mov     x0, x20
        mov     x8, #CALL_PRINT
        svc     #0
        mov     x0, #1
        str     x0, [x19]
        add     x20, x20, #1
        cmp     x20, #'5'
        b.ls    1b
        mov     x8, #CALL_END
        svc     #0

program_2:                              // a to e
        ldr     x19, =turn
        mov     x20, #'a'
1:      ldr     x0, [x19]
        cbz     x0, 1b
        mov     x0, x20
        mov     x8, #CALL_PRINT
        svc     #0
        str     xzr, [x19]
        add     x20, x20, #1
        cmp     x20, #'e'
        b.ls    1b
        mov     x8, #CALL_END
        svc     #0

        .data
        .balign 8
frames: .xword  frame_1, frame_2        // 0 when a program has ended
current: .xword 0
running: .xword 2
turn:   .xword  0
exit_block: .xword 0x20026, 0           // a normal end, with code 0

        .bss
        .balign 16
        .space  256
frame_1: .space FRAME                   // the end of its kernel stack
        .space  256
frame_2: .space FRAME
        .space  256
user_stack_1:
        .space  256
user_stack_2:
`,
  },
  {
    id: 'keyboard', title: 'Interrupts from the keyboard', input: 'Good morning, 7!\n', output: 'Type a line: GOOD MORNING, 7!\n',
    source: `// The keyboard interrupts the program, which sleeps until then. Type a line, and it comes back in capitals.

        .equ    SERIAL, 0x09000000

        .text
        .global _start
_start:
        ldr     x0, =vectors
        msr     vbar_el1, x0
        ldr     x0, =question
        bl      print

        ldr     x1, =0x08000000         // interrupt controller: the distributor
        mov     w0, #1
        str     w0, [x1]                // on
        mov     w0, #1 << (33 - 32)
        str     w0, [x1, #0x104]        // allow number 33, the serial port
        ldr     x1, =0x08010000         // and its interface to the CPU
        mov     w0, #0xff
        str     w0, [x1, #4]            // every priority may pass
        mov     w0, #1
        str     w0, [x1]                // on
        ldr     x1, =SERIAL
        mov     w0, #0x10
        str     w0, [x1, #0x38]         // interrupt when a character arrives

sleep:
        wfi                             // ends when an interrupt waits, although it is masked
        msr     daifclr, #2             // now it comes
        isb
        msr     daifset, #2             // so none can come between here and wfi
        ldr     x0, =finished
        ldr     w0, [x0]
        cbz     w0, sleep

        mov     w0, #0x20               // semihosting: end with the code in this block
        ldr     x1, =exit_block
        hlt     #0xf000

keyboard:
        stp     x0, x1, [sp, #-32]!
        stp     x2, x3, [sp, #16]
        ldr     x1, =0x08010000
        ldr     w3, [x1, #0x0c]         // accept: w3 is the number of the interrupt
        ldr     x1, =SERIAL
1:      ldr     w0, [x1, #0x18]
        tbnz    w0, #4, 3f              // nothing left
        ldr     w0, [x1]
        cmp     w0, #'\\n'
        b.ne    2f
        ldr     x2, =finished
        str     w0, [x2]
2:      sub     w2, w0, #'a'
        cmp     w2, #26
        b.hs    4f
        sub     w0, w0, #32             // a small letter
4:      str     w0, [x1]
        b       1b
3:      ldr     x1, =0x08010000
        str     w3, [x1, #0x10]         // finished with this interrupt
        ldp     x2, x3, [sp, #16]
        ldp     x0, x1, [sp], #32
        eret

// print the string at x0
print:
        ldr     x1, =SERIAL
1:      ldrb    w2, [x0], #1
        cbz     w2, 2f
        str     w2, [x1]
        b       1b
2:      ret

        .balign 2048
vectors:
        .space  0x280
        b       keyboard                // an interrupt during EL1

        .section .rodata
question: .asciz "Type a line: "

        .data
        .balign 8
exit_block: .xword 0x20026, 0           // a normal end, with code 0
finished: .word 0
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
  {
    id: 'neural', title: 'Neural network: which shape is it?', output: 'stripes -0.125\nsquare -0.375\ncross 0.875\nIt is a cross\n',
    source: `// A network with one layer. Three neurons look at a picture of 4 by 4 pixels.
// Each multiplies the pixels by its weights and adds up the products. The largest sum wins.
// GNU as needs the next line for sdot and for half precision, which came with ARMv8.2.
        .arch   armv8.2-a+fp16+dotprod

        .text
        .global _start
_start:
        ldr     q1, picture             // 16 pixels: 1 is ink, -1 is paper
        ldr     x19, =weights
        ldr     x20, =names
        fmov    h8, #-2.0               // the best result so far, below all others
        mov     x21, #0                 // and its name
        mov     x22, #3                 // number of neurons
1:
        ldr     q2, [x19], #16
        movi    v0.4s, #0
        sdot    v0.4s, v1.16b, v2.16b   // four sums of four products
        addv    s0, v0.4s
        fmov    w0, s0
        scvtf   h9, w0, #4              // divide by 16: from -1 to 1

        ldr     x23, [x20], #8          // print the name and the result
        mov     x0, x23
        svc     #3
        mov     x0, #' '
        svc     #1
        fcvt    s0, h9
        svc     #5
        mov     x0, #'\\n'
        svc     #1

        fcmp    h9, h8
        fmax    h8, h9, h8
        csel    x21, x23, x21, gt
        subs    x22, x22, #1
        b.ne    1b

        ldr     x0, =answer
        svc     #3
        mov     x0, x21
        svc     #3
        mov     x0, #'\\n'
        svc     #1

        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// A cross with one wrong pixel. Change some, and run it again.
        .balign 16
picture:
        .byte    1, -1, -1,  1
        .byte   -1,  1,  1, -1
        .byte   -1,  1,  1,  1
        .byte    1, -1, -1,  1

        .section .rodata
stripes: .asciz "stripes"
square: .asciz  "square"
cross:  .asciz  "cross"
answer: .asciz  "It is a "

        .data
        .balign 16
// Real networks learn their weights. These are just the shapes themselves.
weights:
        .byte    1, -1,  1, -1
        .byte    1, -1,  1, -1
        .byte    1, -1,  1, -1
        .byte    1, -1,  1, -1

        .byte    1,  1,  1,  1
        .byte    1, -1, -1,  1
        .byte    1, -1, -1,  1
        .byte    1,  1,  1,  1

        .byte    1, -1, -1,  1
        .byte   -1,  1,  1, -1
        .byte   -1,  1,  1, -1
        .byte    1, -1, -1,  1
names:  .xword  stripes, square, cross
`,
  },
  {
    id: 'aes', title: 'AES: encrypt and decrypt', output: 'plain  00112233445566778899aabbccddeeff\ncipher 69c4e0d86a7b0430d8cdb78070b4c55a\nplain  00112233445566778899aabbccddeeff\n',
    source: `// Encrypts 16 bytes with AES and a key of 128 bits, and decrypts them again.
// Block and key are the example of the standard, FIPS 197, appendix C.1.
// GNU as needs the next line for the AES instructions, which not every CPU has.
        .arch   armv8-a+crypto

        .text
        .global _start
_start:
        bl      expand_key
        ldr     x0, =plain
        bl      show
        bl      encrypt
        ldr     x0, =cipher
        bl      show
        bl      decrypt
        ldr     x0, =plain
        bl      show

        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// Makes 11 round keys from the key.
expand_key:
        ldr     q0, key
        ldr     x1, =round_keys
        str     q0, [x1], #16
        movi    v3.2d, #0
        mov     w2, #1                  // the constant of the round
        mov     w3, #0x1b
        mov     x4, #10
1:
        // Take the last word, look up its bytes in the table of AES, and rotate it.
        // With four equal columns and a key of 0, that is all that aese does.
        dup     v1.4s, v0.s[3]
        aese    v1.16b, v3.16b
        fmov    w5, s1
        eor     w5, w2, w5, ror #8
        dup     v1.4s, w5
        // Each new word is the old one combined with all words before it.
        ext     v2.16b, v3.16b, v0.16b, #12
        eor     v0.16b, v0.16b, v2.16b
        ext     v2.16b, v3.16b, v0.16b, #8
        eor     v0.16b, v0.16b, v2.16b
        eor     v0.16b, v0.16b, v1.16b
        str     q0, [x1], #16
        lsl     w2, w2, #1              // 1, 2, 4 to 0x80, then 0x1b and 0x36
        tst     w2, #0x100
        csel    w2, w3, w2, ne
        subs    x4, x4, #1
        b.ne    1b
        ret

encrypt:
        ldr     x0, =block
        ldr     q0, [x0]
        ldr     x1, =round_keys
        mov     x2, #9
1:
        ldr     q1, [x1], #16
        aese    v0.16b, v1.16b          // key, table and shift of rows
        aesmc   v0.16b, v0.16b          // mix the columns
        subs    x2, x2, #1
        b.ne    1b
        ldp     q1, q2, [x1]
        aese    v0.16b, v1.16b          // the last round does not mix
        eor     v0.16b, v0.16b, v2.16b
        str     q0, [x0]
        ret

decrypt:
        ldr     x0, =block
        ldr     q0, [x0]
        ldr     x1, =round_keys + 160   // backwards, from the last key
        ldr     q1, [x1], #-16
        aesd    v0.16b, v1.16b
        mov     x2, #9
1:
        aesimc  v0.16b, v0.16b
        ldr     q1, [x1], #-16
        aesimc  v1.16b, v1.16b          // the keys in between need this too
        aesd    v0.16b, v1.16b
        subs    x2, x2, #1
        b.ne    1b
        ldr     q1, [x1]
        eor     v0.16b, v0.16b, v1.16b
        str     q0, [x0]
        ret

// Prints the text at x0 and the 16 bytes of the block.
show:
        svc     #3
        ldr     x1, =block
        mov     x2, #16
1:
        ldrb    w3, [x1], #1
        ubfx    x4, x3, #4, #4
        and     x3, x3, #15
        ldr     x5, =digits
        ldrb    w0, [x5, x4]
        svc     #1
        ldrb    w0, [x5, x3]
        svc     #1
        subs    x2, x2, #1
        b.ne    1b
        mov     x0, #'\\n'
        svc     #1
        ret

        .balign 16
key:    .byte   0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07
        .byte   0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f

        .section .rodata
plain:  .asciz  "plain  "
cipher: .asciz  "cipher "
digits: .ascii  "0123456789abcdef"

        .data
        .balign 16
block:  .byte   0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77
        .byte   0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff

        .bss
        .balign 16
round_keys: .space 176
`,
  },
  {
    id: 'sha256', title: 'SHA-256 of a text', output: 'The quick brown fox jumps over the lazy dog\nd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592\n',
    source: `// Calculates the SHA-256 hash of a text. Compare it with the command
//   printf 'The quick brown fox jumps over the lazy dog' | sha256sum
// GNU as needs the next line for the SHA instructions, which not every CPU has.
        .arch   armv8-a+crypto

        .text
        .global _start
_start:
        ldr     x0, =text
        svc     #3
        mov     x0, #'\\n'
        svc     #1

        ldr     x0, =state
        ldr     x1, =text
        mov     x2, #length
        bl      sha256

        // Print the 8 words of the state in hexadecimal
        ldr     x1, =state
        mov     x2, #8
1:
        ldr     w3, [x1], #4
        mov     x4, #8
2:
        ror     w3, w3, #28             // the next 4 bits, from the top
        and     w0, w3, #15
        add     w5, w0, #'a' - 10
        cmp     w0, #10
        add     w0, w0, #'0'
        csel    w0, w0, w5, lo
        svc     #1
        subs    x4, x4, #1
        b.ne    2b
        subs    x2, x2, #1
        b.ne    1b
        mov     x0, #'\\n'
        svc     #1

        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// Hash the x2 bytes at x1 into the state at x0.
sha256:
        stp     x29, x30, [sp, #-16]!
        mov     x7, x2                  // the length goes to the end of the message
1:
        cmp     x2, #64
        b.lo    2f
        bl      one_block               // moves x1 on by 64
        sub     x2, x2, #64
        b       1b
2:
        // Copy the rest to a buffer of zeros, and add the byte 0x80
        ldr     x3, =buffer
        mov     x4, x3
3:
        cbz     x2, 4f
        ldrb    w5, [x1], #1
        strb    w5, [x4], #1
        sub     x2, x2, #1
        b       3b
4:
        mov     w5, #0x80
        strb    w5, [x4], #1
        // The length in bits fills the last 8 bytes of a block. If there is no room, take another block.
        sub     x4, x4, x3
        mov     x1, x3
        lsl     x7, x7, #3
        rev     x7, x7
        cmp     x4, #56
        b.hi    5f
        str     x7, [x3, #56]
        b       6f
5:
        str     x7, [x3, #120]
        bl      one_block
6:
        bl      one_block
        ldp     x29, x30, [sp], #16
        ret

// Stir the 64 bytes at x1 into the state at x0. x1 moves on.
one_block:
        ldp     q0, q1, [x0]            // a b c d and e f g h
        ld1     {v16.16b-v19.16b}, [x1], #64
        rev32   v16.16b, v16.16b        // words have their first byte at the top
        rev32   v17.16b, v17.16b
        rev32   v18.16b, v18.16b
        rev32   v19.16b, v19.16b
        ldr     x5, =constants
        mov     x6, #16
1:
        ldr     q4, [x5], #16
        add     v4.4s, v4.4s, v16.4s
        mov     v5.16b, v0.16b          // sha256h2 needs the old value
        sha256h q0, q1, v4.4s           // four rounds
        sha256h2 q1, q5, v4.4s
        sha256su0 v16.4s, v17.4s        // the next four words of the message
        sha256su1 v16.4s, v18.4s, v19.4s
        mov     v6.16b, v16.16b
        mov     v16.16b, v17.16b
        mov     v17.16b, v18.16b
        mov     v18.16b, v19.16b
        mov     v19.16b, v6.16b
        subs    x6, x6, #1
        b.ne    1b
        ldp     q2, q3, [x0]
        add     v0.4s, v0.4s, v2.4s
        add     v1.4s, v1.4s, v3.4s
        stp     q0, q1, [x0]
        ret

        .section .rodata
text:   .ascii  "The quick brown fox jumps over the lazy dog"
        .equ    length, . - text
        .byte   0
        .balign 16
constants:
        .word   0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5
        .word   0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5
        .word   0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3
        .word   0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174
        .word   0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc
        .word   0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da
        .word   0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7
        .word   0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967
        .word   0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13
        .word   0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85
        .word   0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3
        .word   0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070
        .word   0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5
        .word   0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3
        .word   0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208
        .word   0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2

        .data
        .balign 16
state:
        .word   0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a
        .word   0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19

        .bss
        .balign 16
buffer: .space  128
`,
  },
]

export const examples: Example[] = [...list, ...cookbook]
