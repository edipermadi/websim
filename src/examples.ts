import { cookbook } from './cookbook'

export interface Example { id: string; title: string; /** The heading for it in the menu, if it has one. */ group?: string; source: string; output: string; /** What to type for this output. */ input?: string }

const list: Example[] = [
  {
    id: 'hello', title: 'Hello, world',
    output: 'Hello, Thumb-2!\n',
    source: `@ Prints a string one character at a time.
@ Simulator services: svc #0 exit, #1 char, #2 integer, #3 string, #4 hex

        .text
        .global _start
_start:
        ldr     r4, =message    @ address comes from the literal pool
next:
        ldrb    r0, [r4], #1    @ load a byte, then advance the pointer
        cbz     r0, done        @ stop at the zero terminator
        svc     #1              @ print the character in r0
        b       next
done:
        movs    r0, #0
        svc     #0              @ exit

        .data
message:
        .asciz  "Hello, Thumb-2!\\n"
`,
  },
  {
    id: 'printf', title: 'C library: printf',
    output: 'The C library prints through a serial port.\n 1 squared is  1\n 2 squared is  4\n 3 squared is  9\nresult of copy: "Thumb-2", 7 characters\nhalf of 5 is 2.50\n',
    source: `@ Calls functions of newlib, a C library for small systems. It prints through the serial port.
@ The QEMU button downloads this program, ready to run in QEMU with the same library.
        .syntax unified
        .cpu    cortex-m3
        .thumb

        .text
        .global main
        .type   main, %function
main:
        push    {r4, lr}                @ an even number keeps sp a multiple of 8
        ldr     r0, =title
        bl      puts                    @ prints a string and a new line

        movs    r4, #1
1:
        ldr     r0, =line               @ first argument: the format
        mov     r1, r4                  @ for the first %2d
        mul     r2, r4, r4              @ for the second
        bl      printf                  @ may change r0-r3 and r12, but not r4
        adds    r4, r4, #1
        cmp     r4, #3
        ble     1b

        ldr     r0, =copy               @ to
        ldr     r1, =name               @ from
        movs    r2, #8                  @ bytes, with the 0 at the end
        bl      memcpy
        ldr     r0, =copy
        bl      strlen
        mov     r2, r0
        ldr     r1, =copy
        ldr     r0, =result
        bl      printf

        ldr     r0, =half
        ldr     r2, =0x00000000         @ %f takes a double, in r2 and r3:
        ldr     r3, =0x40040000         @ 2.5
        bl      printf

        movs    r0, #0                  @ the exit code
        pop     {r4, pc}                @ returning from main ends the program

        .section .rodata
title:  .asciz  "The C library prints through a serial port."
line:   .asciz  "%2d squared is %2d\\n"
result: .asciz  "result of copy: \\"%s\\", %d characters\\n"
half:   .asciz  "half of 5 is %.2f\\n"
name:   .asciz  "Thumb-2"

        .bss
copy:   .space  8
`,
  },
  {
    id: 'input', title: 'Keyboard input: guess the number',
    input: '50\n30\n42\n',
    output: 'Guess a number from 1 to 100: 50\nToo high. Try again: 30\nToo low. Try again: 42\nRight! Guesses: 3\n',
    source: `@ Reads numbers from the line below the output. The program waits there until you press Enter.
@ svc #7 reads a character, svc #8 a line, and svc #9 a number.
        .syntax unified
        .cpu    cortex-m3
        .thumb
        .equ    SECRET, 42

        .text
        .global main
        .type   main, %function
main:
        movs    r4, #0                  @ number of guesses
        ldr     r0, =question
ask:
        svc     #3                      @ print the string at r0
        svc     #9                      @ wait for a number, in r0
        adds    r4, r4, #1
        cmp     r0, #SECRET
        beq     right
        ite     gt
        ldrgt   r0, =high
        ldrle   r0, =low
        b       ask
right:
        ldr     r0, =done
        svc     #3
        mov     r0, r4
        svc     #2
        movs    r0, #'\\n'
        svc     #1
        movs    r0, #0
        svc     #0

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
    source: `@ Drives the serial port of QEMU's mps2-an385 board, a CMSDK UART, by its registers.
        .syntax unified
        .cpu    cortex-m3
        .thumb
        .equ    UART, 0x40004000
        .equ    DATA, 0x00
        .equ    STATE, 0x04
        .equ    CONTROL, 0x08
        .equ    BAUD, 0x10

        .text
        .global main
        .type   main, %function
main:
        ldr     r4, =UART
        movs    r0, #217                @ 25 MHz / 115200 bits per second
        str     r0, [r4, #BAUD]
        movs    r0, #1                  @ switch the sender on
        str     r0, [r4, #CONTROL]

        ldr     r5, =message
next:
        ldrb    r0, [r5], #1
        cbz     r0, done
wait:
        ldr     r1, [r4, #STATE]        @ bit 0: the last byte is still waiting
        tst     r1, #1
        bne     wait
        str     r0, [r4, #DATA]
        b       next
done:
        movs    r0, #0
        svc     #0

        .section .rodata
message: .asciz "Hello, UART!\\n"
`,
  },
  {
    id: 'fibonacci', title: 'Fibonacci',
    output: '0 1 1 2 3 5 8 13 21 34 55 89 ',
    source: `@ First twelve Fibonacci numbers.
        .equ    COUNT, 12

_start:
        movs    r4, #0          @ current
        movs    r5, #1          @ next
        movs    r6, #COUNT
loop:
        mov     r0, r4
        svc     #2              @ print integer
        movs    r0, #' '
        svc     #1

        adds    r0, r4, r5      @ step the pair forward
        mov     r4, r5
        mov     r5, r0
        subs    r6, #1
        bne     loop

        movs    r0, #0
        svc     #0
`,
  },
  {
    id: 'gcd', title: 'GCD with an IT block',
    output: 'gcd = 21\n',
    source: `@ Euclid by subtraction. Two conditional instructions, no inner branches.
_start:
        ldr     r0, =label
        svc     #3

        movw    r0, #1071
        movw    r1, #462
        bl      gcd
        svc     #2
        movs    r0, #'\\n'
        svc     #1
        movs    r0, #0
        svc     #0

        .thumb_func
gcd:
        cmp     r0, r1
        ite     gt
        subgt   r0, r0, r1      @ then: r0 > r1
        suble   r1, r1, r0      @ else: r0 <= r1
        cmp     r1, #0
        bne     gcd
        bx      lr

        .section .rodata
label:  .asciz  "gcd = "
`,
  },
  {
    id: 'factorial', title: 'Recursion and the stack',
    output: '10! = 3628800\n',
    source: `@ Recursive factorial. Open the Stack tab and watch the frames build up.
_start:
        ldr     r0, =label
        svc     #3
        movs    r0, #10
        bl      factorial
        svc     #2
        movs    r0, #'\\n'
        svc     #1
        movs    r0, #0
        svc     #0

factorial:
        cmp     r0, #1
        bls     base
        push    {r4, lr}
        mov     r4, r0
        subs    r0, #1
        bl      factorial
        mul     r0, r4, r0
        pop     {r4, pc}
base:
        movs    r0, #1
        bx      lr

        .section .rodata
label:  .asciz  "10! = "
`,
  },
  {
    id: 'sort', title: 'Bubble sort',
    output: '-40 -7 0 3 12 19 64 255 ',
    source: `@ Sorts signed words in place. Watch .data change in the Memory tab.
        .equ    LEN, 8

_start:
        ldr     r0, =array
        movs    r1, #LEN
        bl      sort

        ldr     r4, =array
        movs    r5, #LEN
print:
        ldr     r0, [r4], #4
        svc     #2
        movs    r0, #' '
        svc     #1
        subs    r5, #1
        bne     print
        movs    r0, #0
        svc     #0

@ sort(r0 = base, r1 = length)
sort:
        push    {r4-r6, lr}
outer:
        subs    r1, #1
        ble     sorted
        mov     r2, r0          @ cursor
        mov     r3, r1          @ comparisons left in this pass
        movs    r6, #0          @ swapped?
inner:
        ldrd    r4, r5, [r2]
        cmp     r4, r5
        itt     gt
        strdgt  r5, r4, [r2]    @ swap the pair
        movgt   r6, #1
        adds    r2, #4
        subs    r3, #1
        bne     inner
        cmp     r6, #0
        bne     outer
sorted:
        pop     {r4-r6, pc}

        .data
array:  .word   19, -7, 255, 0, 64, 3, -40, 12
`,
  },
  {
    id: 'macros', title: 'Macros and register names',
    output: '7 squared is 49\n8 squared is 64\n9 squared is 81\n',
    source: `@ Names for registers, macros, and a table made by the assembler.
number  .req    r4
table   .req    r5

        .macro  print_char code
        movs    r0, #\\code
        svc     #1
        .endm

        .macro  print_text text
        ldr     r0, =text_\\@   @ \\@ is different in every use
        svc     #3
        .data
text_\\@: .asciz "\\text"
        .text
        .endm

_start:
        ldr     table, =squares
        movs    number, #7
next:
        mov     r0, number
        svc     #2
        print_text " squared is "
        ldr     r0, [table, number, lsl #2]
        svc     #2
        print_char 10
        adds    number, #1
        cmp     number, #10
        blo     next
        movs    r0, #0
        svc     #0

        .data
        .align  2
squares:
        .set    i, 0
        .rept   10
        .word   i * i
        .set    i, i + 1
        .endr
`,
  },
  {
    id: 'jumptable', title: 'Jump table with TBB',
    output: '7 + 3 = 10\n7 - 3 = 4\n7 * 3 = 21\n7 / 3 = 2\n',
    source: `@ A switch statement built from a table branch.
_start:
        movs    r7, #0          @ operation 0..3
each:
        ldr     r0, =ops
        ldrb    r1, [r0, r7]
        movs    r0, #7
        svc     #2
        bl      space
        mov     r0, r1
        svc     #1
        bl      space
        movs    r0, #3
        svc     #2
        ldr     r0, =equals
        svc     #3

        movs    r2, #7
        movs    r3, #3
        tbb     [pc, r7]        @ pc + 4 + 2 * table[r7]
table:
        .byte   (op_add - table) / 2
        .byte   (op_sub - table) / 2
        .byte   (op_mul - table) / 2
        .byte   (op_div - table) / 2
op_add: adds    r0, r2, r3
        b       show
op_sub: subs    r0, r2, r3
        b       show
op_mul: mul     r0, r2, r3
        b       show
op_div: udiv    r0, r2, r3
show:
        svc     #2
        movs    r0, #'\\n'
        svc     #1
        adds    r7, #1
        cmp     r7, #4
        blo     each
        movs    r0, #0
        svc     #0

space:  movs    r0, #' '
        svc     #1
        bx      lr

        .section .rodata
ops:    .ascii  "+-*/"
equals: .asciz  " = "
`,
  },
  {
    id: 'bitfields', title: 'Bit-field instructions',
    output: 'red   0x000000ff\ngreen 0x00000080\nblue  0x00000040\n565   0x0000fc08\nrev   0x4080ff00\nclz   8\n',
    source: `@ Unpacks a 24-bit colour with UBFX and repacks it as RGB565 with BFI.
_start:
        ldr     r4, =0x00ff8040

        ubfx    r5, r4, #16, #8 @ red
        ubfx    r6, r4, #8, #8  @ green
        uxtb    r7, r4          @ blue

        ldr     r0, =s_red
        mov     r1, r5
        bl      show
        ldr     r0, =s_green
        mov     r1, r6
        bl      show
        ldr     r0, =s_blue
        mov     r1, r7
        bl      show

        lsrs    r1, r7, #3      @ blue  -> bits 4:0
        lsrs    r2, r6, #2
        bfi     r1, r2, #5, #6  @ green -> bits 10:5
        lsrs    r2, r5, #3
        bfi     r1, r2, #11, #5 @ red   -> bits 15:11
        ldr     r0, =s_565
        bl      show

        rev     r1, r4          @ byte-reverse
        ldr     r0, =s_rev
        bl      show

        ldr     r0, =s_clz
        svc     #3
        clz     r0, r4          @ count leading zeros
        svc     #2
        movs    r0, #'\\n'
        svc     #1
        movs    r0, #0
        svc     #0

show:   svc     #3              @ r0 = label, r1 = value
        mov     r0, r1
        svc     #4
        movs    r0, #'\\n'
        svc     #1
        bx      lr

        .section .rodata
s_red:   .asciz "red   "
s_green: .asciz "green "
s_blue:  .asciz "blue  "
s_565:   .asciz "565   "
s_rev:   .asciz "rev   "
s_clz:   .asciz "clz   "
`,
  },
  {
    id: 'crc32', title: 'CRC-32',
    output: '0xcbf43926',
    source: `@ CRC-32 of "123456789". The well-known check value is 0xcbf43926.
_start:
        ldr     r1, =text
        ldr     r3, =0xedb88320 @ reflected polynomial
        mov     r0, #-1
byte:
        ldrb    r2, [r1], #1
        cbz     r2, finish
        eors    r0, r2
        movs    r4, #8
bit:
        lsrs    r0, r0, #1      @ the bit shifted out lands in carry
        it      cs
        eorcs   r0, r0, r3
        subs    r4, #1
        bne     bit
        b       byte
finish:
        mvns    r0, r0
        svc     #4
        movs    r0, #0
        svc     #0

        .section .rodata
text:   .asciz  "123456789"
`,
  },
  {
    id: 'arm', title: 'ARM: conditional execution',
    output: 'gcd = 21\n10 * 45 = 450\n',
    source: `@ 32-bit ARM code. Every instruction can be conditional, with no IT block,
@ and operand 2 can be shifted for free, even by a register.
        .cpu    cortex-a15
        .arm

_start:
        ldr     r0, =s_gcd
        svc     #3
        ldr     r0, =1071
        ldr     r1, =462
gcd:
        cmp     r0, r1
        subgt   r0, r0, r1
        sublt   r1, r1, r0
        bne     gcd
        svc     #2

        ldr     r0, =s_mul
        svc     #3
        mov     r4, #10
        add     r4, r4, r4, lsl #2      @ r4 *= 5
        mov     r5, #3
        rsb     r0, r4, r4, lsl r5      @ r0 = (r4 << 3) - r4
        add     r0, r0, r4, lsl #1      @ r0 += 2 * r4
        svc     #2
        mov     r0, #'\\n'
        svc     #1
        mov     r0, #0
        svc     #0

        .section .rodata
s_gcd:  .asciz  "gcd = "
s_mul:  .asciz  "\\n10 * 45 = "
`,
  },
  {
    id: 'interwork', title: 'ARM: calling Thumb code',
    output: 'ARM > Thumb > ARM\n',
    source: `@ Switches instruction set on calls and returns. Watch the state
@ next to the flags, and bit 0 of lr, while stepping.
        .cpu    cortex-a15

        .arm
_start:
        ldr     r0, =s_arm
        svc     #3
        blx     thumb_part      @ blx to a label switches state
        ldr     r0, =s_arm
        svc     #3
        mov     r0, #'\\n'
        svc     #1
        mov     r0, #0
        svc     #0

        .thumb
        .thumb_func
thumb_part:
        push    {r4, lr}
        ldr     r0, =s_mid
        svc     #3
        blx     arm_leaf
        ldr     r0, =s_mid
        svc     #3
        pop     {r4, pc}        @ bit 0 of the saved lr is 0: back to ARM

        .arm
arm_leaf:
        ldr     r0, =s_thumb
        svc     #3
        bx      lr              @ bit 0 of lr is 1: back to Thumb

        .section .rodata
s_arm:   .asciz "ARM"
s_thumb: .asciz "Thumb"
s_mid:   .asciz " > "
`,
  },
  {
    id: 'float', title: 'Floating point: quadratic roots',
    output: 'x1 = 2\nx2 = -0.5\n',
    source: `@ Solves 2x^2 - 3x - 2 = 0 in single precision.
@ Choose "Floating point" above the registers to watch s0-s31.
        .cpu    cortex-m4
        .fpu    fpv4-sp-d16
        .thumb

_start:
        ldr     r4, =coeffs
        vldmia  r4, {s4-s6}             @ a, b, c

        vmul.f32 s7, s5, s5             @ b * b
        vmov.f32 s8, #4.0
        vmul.f32 s8, s8, s4             @ 4 * a
        vmls.f32 s7, s8, s6             @ b * b - 4 * a * c

        vcmp.f32 s7, #0.0
        vmrs    apsr_nzcv, fpscr        @ copy the result to the core flags
        bmi     none

        vsqrt.f32 s7, s7
        vadd.f32 s9, s4, s4             @ 2 * a
        vneg.f32 s10, s5

        ldr     r0, =s_x1
        svc     #3
        vadd.f32 s0, s10, s7
        vdiv.f32 s0, s0, s9
        svc     #5                      @ print s0
        ldr     r0, =s_x2
        svc     #3
        vsub.f32 s0, s10, s7
        vdiv.f32 s0, s0, s9
        svc     #5
        movs    r0, #'\\n'
        svc     #1
        b       exit
none:
        ldr     r0, =s_none
        svc     #3
exit:
        movs    r0, #0
        svc     #0

        .section .rodata
        .align  2
coeffs: .float  2.0, -3.0, -2.0
s_x1:   .asciz  "x1 = "
s_x2:   .asciz  "\\nx2 = "
s_none: .asciz  "no real roots\\n"
`,
  },
  {
    id: 'double', title: 'ARM: pi in double precision',
    output: '3.141592653589794\n0.30000000000000004\n',
    source: `@ Computes pi with the Gauss-Legendre method: digits double each round.
@ Rounding leaves the last digit one too high (the closest double ends in 793).
        .cpu    cortex-a15
        .fpu    neon-vfpv4
        .arm

_start:
        vmov.f64 d1, #1.0               @ a = 1
        vmov.f64 d5, #0.5
        vsqrt.f64 d2, d5                @ b = sqrt(1/2)
        vmov.f64 d3, #0.25              @ t = 1/4
        vmov.f64 d4, #1.0               @ p = 1
        mov     r4, #3
round:
        vadd.f64 d6, d1, d2
        vmul.f64 d6, d6, d5             @ next a = (a + b) / 2
        vmul.f64 d2, d1, d2
        vsqrt.f64 d2, d2                @ b = sqrt(a * b)
        vsub.f64 d7, d1, d6
        vmul.f64 d7, d7, d7
        vmls.f64 d3, d4, d7             @ t -= p * (a - next a)^2
        vadd.f64 d4, d4, d4             @ p *= 2
        vmov.f64 d1, d6
        subs    r4, r4, #1
        bne     round

        vadd.f64 d0, d1, d2
        vmul.f64 d0, d0, d0
        vadd.f64 d3, d3, d3
        vadd.f64 d3, d3, d3
        vdiv.f64 d0, d0, d3             @ pi = (a + b)^2 / (4 * t)
        svc     #6                      @ print d0
        mov     r0, #'\\n'
        svc     #1

        vldr    d0, tenth               @ the classic surprise
        vldr    d1, fifth
        vadd.f64 d0, d0, d1
        svc     #6
        mov     r0, #'\\n'
        svc     #1
        mov     r0, #0
        svc     #0

        .align  3
tenth:  .double 0.1
fifth:  .double 0.2
`,
  },
  {
    id: 'dsp', title: 'DSP: packed bytes and halfwords',
    output: 'max  = 0x64503cff\nsum  = 0xffc8ffff\ndot  = 70\n',
    source: `@ Works on four bytes or two halfwords at once in ordinary registers (Cortex-M4 and up).
@ Watch the GE flags below the registers: usub8 sets one per byte.
        .cpu    cortex-m4
        .text
        .global _start
_start:
        ldr     r4, =0x643c28ff         @ bytes 100, 60, 40, 255
        ldr     r5, =0x32503c10         @ bytes  50, 80, 60, 16
        usub8   r0, r4, r5              @ GE is set for each byte where r4 >= r5
        sel     r6, r4, r5              @ so this keeps the larger byte of each pair
        ldr     r7, =0x9b8cd7f0
        uqadd8  r8, r4, r7              @ adds bytes, stopping at 255

        ldr     r0, =max
        svc     #3
        mov     r0, r6
        bl      line
        ldr     r0, =sum
        svc     #3
        mov     r0, r8
        bl      line

        ldr     r0, =dot                @ dot product of {1,2,3,4} and {5,6,7,8}
        svc     #3
        ldr     r1, =left
        ldr     r2, =right
        movs    r0, #0
        ldrd    r4, r5, [r1]
        ldrd    r6, r7, [r2]
        smlad   r0, r4, r6, r0          @ two products per instruction
        smlad   r0, r5, r7, r0
        svc     #2
        movs    r0, #'\\n'
        svc     #1
        movs    r0, #0
        svc     #0

line:   svc     #4                      @ print r0 in hexadecimal, then a new line
        movs    r0, #'\\n'
        svc     #1
        bx      lr

        .section .rodata
max:    .asciz "max  = "
sum:    .asciz "sum  = "
dot:    .asciz "dot  = "
        .align  2
left:   .hword  1, 2, 3, 4
right:  .hword  5, 6, 7, 8
`,
  },
  {
    id: 'neon', title: 'NEON: colour to grey',
    output: '4D 95 1D FF 80 00 6C C3 \n',
    source: `@ Turns eight RGB pixels into grey levels at once: (77 R + 150 G + 29 B) / 256.
@ Choose "Quad (q), 8-bit" or "16-bit" in the floating-point registers to watch the lanes.
        .cpu    cortex-a15
        .fpu    neon-vfpv4
        .text
        .global _start
_start:
        ldr     r0, =pixels
        ldr     r4, =grey
        vld3.8  {d0-d2}, [r0]           @ d0 = eight reds, d1 = greens, d2 = blues
        vmov.i8 d4, #77
        vmov.i8 d5, #150
        vmov.i8 d6, #29
        vmull.u8 q8, d0, d4             @ 8-bit lanes times 8-bit lanes gives 16 bits
        vmlal.u8 q8, d1, d5
        vmlal.u8 q8, d2, d6
        vrshrn.i16 d0, q8, #8           @ divide by 256, rounding, back to bytes
        vst1.8  {d0}, [r4]

        mov     r5, #8
print:
        ldrb    r6, [r4], #1
        ldr     r7, =digits
        ldrb    r0, [r7, r6, lsr #4]
        svc     #1
        and     r6, r6, #15
        ldrb    r0, [r7, r6]
        svc     #1
        mov     r0, #' '
        svc     #1
        subs    r5, r5, #1
        bne     print
        mov     r0, #'\\n'
        svc     #1
        mov     r0, #0
        svc     #0

        .section .rodata
digits: .ascii "0123456789ABCDEF"
pixels: .byte 255, 0, 0,   0, 255, 0,   0, 0, 255,   255, 255, 255
        .byte 128, 128, 128,   0, 0, 0,   200, 80, 10,   255, 200, 10

        .bss
grey:   .space 8
`,
  },
  {
    id: 'neon-float', title: 'NEON: dot product',
    output: 'dot = 204\n',
    source: `@ Multiplies and sums eight pairs of floats, four at a time. This runs in Thumb state.
        .cpu    cortex-a15
        .fpu    neon-vfpv4
        .thumb
        .text
        .global _start
        .thumb_func
_start:
        ldr     r0, =left
        ldr     r1, =right
        movs    r2, #8                  @ number of elements, a multiple of 4
        vmov.i32 q0, #0                 @ four running sums
loop:
        vld1.32 {q1}, [r0]!
        vld1.32 {q2}, [r1]!
        vmla.f32 q0, q1, q2             @ sums += left * right, lane by lane
        subs    r2, r2, #4
        bne     loop

        vadd.f32 d0, d0, d1             @ add the high half to the low half
        vpadd.f32 d0, d0, d0            @ then the two lanes that are left
        ldr     r0, =label
        svc     #3
        svc     #5                      @ print s0, the first lane of d0
        movs    r0, #'\\n'
        svc     #1
        movs    r0, #0
        svc     #0

        .section .rodata
label:  .asciz "dot = "
        .align  2
left:   .float  1, 2, 3, 4, 5, 6, 7, 8
right:  .float  1, 2, 3, 4, 5, 6, 7, 8
`,
  },
  {
    id: 'systick', title: 'Interrupts: SysTick timer',
    output: 'tick 1\ntick 2\ntick 3\n',
    source: `@ A timer interrupt counts while the main program sleeps.
@ Exceptions work once VTOR holds the address of a vector table.
        .cpu    cortex-m3
        .equ    VTOR, 0xe000ed08
        .equ    SYSTICK, 0xe000e010

        .text
        .global _start
_start:
        ldr     r0, =VTOR
        ldr     r1, =vectors
        str     r1, [r0]
        ldr     r0, =SYSTICK
        ldr     r1, =999
        str     r1, [r0, #4]            @ reload value: every 1000 instructions
        movs    r1, #0
        str     r1, [r0, #8]            @ clear the counter
        movs    r1, #7
        str     r1, [r0]                @ start it, with its interrupt

        ldr     r4, =ticks
        movs    r5, #0                  @ last count printed
wait:
        wfi                             @ sleep until an interrupt
        ldr     r6, [r4]
        cmp     r6, r5
        beq     wait
        mov     r5, r6
        ldr     r0, =label
        svc     #3
        mov     r0, r5
        svc     #2
        movs    r0, #'\\n'
        svc     #1
        cmp     r5, #3
        blo     wait
        movs    r0, #0
        svc     #0

        .thumb_func
on_tick:                                @ r0-r3 are saved by the CPU
        ldr     r0, =ticks
        ldr     r1, [r0]
        adds    r1, r1, #1
        str     r1, [r0]
        bx      lr                      @ lr tells the CPU to return

        .section .rodata
label:  .asciz  "tick "
        .align  8
vectors:
        .word   0x20010000              @ initial sp
        .fill   14, 4, 0                @ 1-14 have no handler
        .word   on_tick                 @ 15, SysTick

        .bss
ticks:  .space  4
`,
  },
  {
    id: 'pendsv', title: 'Interrupts: two tasks with PendSV',
    output: 'ABABAB',
    source: `@ Two tasks take turns, each with its own stack. The PendSV handler switches between them,
@ which is how operating systems for Cortex-M do it.
        .cpu    cortex-m3
        .equ    VTOR, 0xe000ed08
        .equ    ICSR, 0xe000ed04

        .text
        .global _start
_start:
        ldr     r0, =VTOR
        ldr     r1, =vectors
        str     r1, [r0]

        @ Make task B look as if it had been switched out: r4-r11, then an exception frame.
        ldr     r0, =stack_b + 256 - 64
        ldr     r1, =task_b
        str     r1, [r0, #56]           @ return address
        mov     r1, #0x01000000         @ xPSR with the Thumb bit
        str     r1, [r0, #60]
        ldr     r2, =waiting
        str     r0, [r2]

        @ Continue as task A, on its own stack.
        ldr     r0, =stack_a + 256
        msr     psp, r0
        movs    r0, #2
        msr     control, r0
        isb
        movs    r4, #3
task_a:
        movs    r0, #'A'
        svc     #1
        bl      yield
        subs    r4, r4, #1
        bne     task_a
        movs    r0, #0
        svc     #0

        .thumb_func
task_b:
        movs    r0, #'B'
        svc     #1
        bl      yield
        b       task_b

yield:
        ldr     r0, =ICSR
        mov     r1, #0x10000000         @ make PendSV pending
        str     r1, [r0]
        dsb
        isb
        bx      lr

        .thumb_func
on_pendsv:
        mrs     r0, psp
        stmdb   r0!, {r4-r11}           @ the CPU has saved the others
        ldr     r1, =waiting
        ldr     r2, [r1]                @ stack of the other task
        str     r0, [r1]
        ldmia   r2!, {r4-r11}
        msr     psp, r2
        bx      lr                      @ returns to the other task

        .section .rodata
        .align  8
vectors:
        .word   0x20010000              @ initial sp
        .fill   13, 4, 0                @ 1-13 have no handler
        .word   on_pendsv               @ 14

        .bss
        .align  3
stack_a: .space 256
stack_b: .space 256
waiting: .space 4                       @ saved stack pointer of the task that is not running
`,
  },
]
export const examples: Example[] = [...list, ...cookbook]
