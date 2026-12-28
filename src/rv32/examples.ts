import { pagingExamples } from './paging-examples'
import type { Example } from '../examples'
import { cookbook } from './cookbook'

const MANDELBROT = [
  '                                              ',
  '                        ................      ',
  '                    ............###........   ',
  '                ..........#############..#... ',
  '         ................################.....',
  '   .............######.####################...',
  '  ######################################......',
  '   .............######.####################...',
  '         ................################.....',
  '                ..........#############..#... ',
  '                    ............###........   ',
  '                        ................      ',
  '                                              ',
  '',
].join('\n')

const BALL = [
  '                    .                   ',
  '             ..:::::::::::..            ',
  '          ..::--=========--::..         ',
  '        .::--==+++++++++++==--::.       ',
  '       .:--=+++*****#*****+++=--:.      ',
  '      .:-==++**###########**++==-:.     ',
  '     .:-==++**##%%%%%%%%%##**++==-:.    ',
  '     .:-=++**##%%%%%%%%%%%##**++=-:.    ',
  '    ..:-=++*###%%%%%@%%%%%###*++=-:..   ',
  '     .:-=++**##%%%%%%%%%%%##**++=-:.    ',
  '     .:-==++**##%%%%%%%%%##**++==-:.    ',
  '      .:-==++**###########**++==-:.     ',
  '       .:--=+++*****#*****+++=--:.      ',
  '        .::--==+++++++++++==--::.       ',
  '          ..::--=========--::..         ',
  '             ..:::::::::::..            ',
  '',
].join('\n')

const list: Example[] = [
  {
    id: 'hello', title: 'Hello, world', output: 'Hello, RISC-V!\n',
    source: `# Prints a string one character at a time.
# A service is chosen by a7: 1 integer, 4 string, 10 exit, 11 character, 34 hex

        .text
        .globl  _start
_start:
        la      s0, message     # address of the first character
next:
        lbu     a0, 0(s0)       # load a byte
        beqz    a0, done        # stop at the zero terminator
        li      a7, 11
        ecall                   # print the character in a0
        addi    s0, s0, 1
        j       next
done:
        li      a7, 10
        ecall                   # exit

        .data
message:
        .asciz  "Hello, RISC-V!\\n"
`,
  },
  {
    id: 'printf', title: 'C library: printf',
    output: 'The C library prints through a serial port.\n 1 squared is  1\n 2 squared is  4\n 3 squared is  9\nresult of copy: "RISC-V", 6 characters\nhalf of 5 is 2.50\n',
    source: `# Calls functions of picolibc, a C library for small systems. It prints through the serial port.
# The QEMU button downloads this program, ready to run in QEMU with the same library.

        .text
        .globl  main
main:
        addi    sp, sp, -16             # sp stays a multiple of 16
        sw      ra, 12(sp)
        sw      s0, 8(sp)
        la      a0, title
        call    puts                    # prints a string and a new line

        li      s0, 1
1:
        la      a0, line                # first argument: the format
        mv      a1, s0                  # for the first %2d
        mul     a2, s0, s0              # for the second
        call    printf                  # may change a0-a7 and t0-t6, but not s0
        addi    s0, s0, 1
        li      t0, 3
        ble     s0, t0, 1b

        la      a0, copy                # to
        la      a1, name                # from
        li      a2, 7                   # bytes, with the 0 at the end
        call    memcpy
        la      a0, copy
        call    strlen
        mv      a2, a0
        la      a1, copy
        la      a0, result
        call    printf

        la      a0, half
        la      t0, number
        lw      a2, 0(t0)               # %f takes a double, here in a2 and a3
        lw      a3, 4(t0)
        call    printf

        li      a0, 0                   # the exit code
        lw      s0, 8(sp)
        lw      ra, 12(sp)
        addi    sp, sp, 16
        ret                             # returning from main ends the program

        .section .rodata
        .balign 8
number: .double 2.5
title:  .asciz  "The C library prints through a serial port."
line:   .asciz  "%2d squared is %2d\\n"
result: .asciz  "result of copy: \\"%s\\", %d characters\\n"
half:   .asciz  "half of 5 is %.2f\\n"
name:   .asciz  "RISC-V"

        .bss
copy:   .space  8
`,
  },
  {
    id: 'input', title: 'Keyboard input: guess the number', input: '50\n30\n42\n',
    output: 'Guess a number from 1 to 100: 50\nToo high. Try again: 30\nToo low. Try again: 42\nRight! Guesses: 3\n',
    source: `# Reads numbers from the line below the output. The program waits there until you press Enter.
# Service 5 reads a number, 8 a line, and 12 a character.

        .equ    SECRET, 42

        .text
        .globl  main
main:
        li      s0, 0                   # number of guesses
        la      a0, question
ask:
        li      a7, 4
        ecall                           # print the string at a0
        li      a7, 5
        ecall                           # wait for a number, in a0
        addi    s0, s0, 1
        li      t0, SECRET
        beq     a0, t0, right
        mv      t1, a0
        la      a0, high
        bgt     t1, t0, ask
        la      a0, low
        j       ask
right:
        la      a0, done
        li      a7, 4
        ecall
        mv      a0, s0
        li      a7, 1
        ecall
        li      a0, '\\n'
        li      a7, 11
        ecall
        li      a7, 10
        ecall

        .section .rodata
question: .asciz "Guess a number from 1 to 100: "
high:     .asciz "Too high. Try again: "
low:      .asciz "Too low. Try again: "
done:     .asciz "Right! Guesses: "
`,
  },
  {
    id: 'fibonacci', title: 'Fibonacci', output: '0 1 1 2 3 5 8 13 21 34 55 89 ',
    source: `# First twelve Fibonacci numbers.
        .equ    COUNT, 12

_start:
        li      s0, 0           # current
        li      s1, 1           # next
        li      s2, COUNT
loop:
        mv      a0, s0
        li      a7, 1
        ecall                   # print integer
        li      a0, ' '
        li      a7, 11
        ecall                   # print character

        add     t0, s0, s1      # step the pair forward
        mv      s0, s1
        mv      s1, t0
        addi    s2, s2, -1
        bnez    s2, loop

        li      a7, 10
        ecall
`,
  },
  {
    id: 'array-sum', title: 'Sum of an array', output: 'sum = 100\n',
    source: `# Walks through an array with a pointer.
_start:
        la      a0, values
        li      a1, 5
        call    sum
        mv      s0, a0          # printing uses a0

        la      a0, label
        li      a7, 4
        ecall                   # print string
        mv      a0, s0
        li      a7, 1
        ecall
        li      a0, '\\n'
        li      a7, 11
        ecall
        li      a7, 10
        ecall

# a0 = sum of the a1 words at a0
sum:
        li      t0, 0
        slli    a1, a1, 2       # a word has 4 bytes
        add     a1, a0, a1      # end of the array
        bgeu    a0, a1, 2f      # nothing to add
1:
        lw      t1, 0(a0)
        add     t0, t0, t1
        addi    a0, a0, 4
        bltu    a0, a1, 1b
2:
        mv      a0, t0
        ret

        .data
values: .word   10, 20, 30, 45, -5
label:  .asciz  "sum = "
`,
  },
  {
    id: 'factorial', title: 'Recursion and the stack', output: '10! = 3628800\n',
    source: `# Each call keeps its own n and return address on the stack.
_start:
        li      a0, 10
        call    factorial
        mv      s0, a0

        la      a0, label
        li      a7, 4
        ecall
        mv      a0, s0
        li      a7, 1
        ecall
        li      a0, '\\n'
        li      a7, 11
        ecall
        li      a7, 10
        ecall

# a0 = a0!
factorial:
        li      t0, 2
        blt     a0, t0, 1f      # 0! and 1! are 1
        addi    sp, sp, -16     # sp stays a multiple of 16
        sw      ra, 12(sp)
        sw      s0, 8(sp)
        mv      s0, a0          # keep n
        addi    a0, a0, -1
        call    factorial
        mul     a0, a0, s0
        lw      s0, 8(sp)
        lw      ra, 12(sp)
        addi    sp, sp, 16
        ret
1:
        li      a0, 1
        ret

        .data
label:  .asciz  "10! = "
`,
  },
  {
    id: 'sort', title: 'Bubble sort', output: '-7 0 3 8 15 42 ',
    source: `# Sorts words in place, then prints them.
        .equ    COUNT, 6

_start:
        la      a0, values
        li      a1, COUNT
        call    sort

        la      s0, values
        li      s1, COUNT
1:
        lw      a0, 0(s0)
        li      a7, 1
        ecall
        li      a0, ' '
        li      a7, 11
        ecall
        addi    s0, s0, 4
        addi    s1, s1, -1
        bnez    s1, 1b
        li      a7, 10
        ecall

# Sorts the a1 signed words at a0, a1 at least 1
sort:
        addi    a1, a1, -1      # pairs to compare
        beqz    a1, 3f
        mv      t0, a0
        mv      t1, a1
1:
        lw      t2, 0(t0)
        lw      t3, 4(t0)
        ble     t2, t3, 2f      # already in order
        sw      t3, 0(t0)
        sw      t2, 4(t0)
2:
        addi    t0, t0, 4
        addi    t1, t1, -1
        bnez    t1, 1b
        j       sort            # the largest is now last
3:
        ret

        .data
values: .word   42, 8, -7, 15, 0, 3
`,
  },
  {
    id: 'add64', title: '64-bit addition without a carry flag', output: '0x00000003 0x00000001',
    source: `# RISC-V has no flags. A sum wrapped if it is less than one of its inputs.
_start:
        li      a0, 0xffffffff  # low half of the first number
        li      a1, 1           # high half
        li      a2, 2           # low half of the second number
        li      a3, 1           # high half

        add     a0, a0, a2      # low halves
        sltu    t0, a0, a2      # t0 = 1 if that wrapped: the carry
        add     a1, a1, a3      # high halves
        add     a1, a1, t0

        mv      s0, a0
        mv      a0, a1
        li      a7, 34
        ecall                   # high half in hexadecimal
        li      a0, ' '
        li      a7, 11
        ecall
        mv      a0, s0
        li      a7, 34
        ecall                   # low half
        li      a7, 10
        ecall
`,
  },
  {
    id: 'primes', title: 'Sieve of primes', output: '2 3 5 7 11 13 17 19 23 29 31 37 41 43 47 ',
    source: `# Crosses out the multiples of every prime.
        .equ    LIMIT, 50

_start:
        la      s0, crossed     # one byte for each number
        li      s1, 2           # candidate
        li      s2, LIMIT
next:
        add     t0, s0, s1
        lbu     t1, 0(t0)
        bnez    t1, skip        # crossed out: not prime

        mv      a0, s1
        li      a7, 1
        ecall
        li      a0, ' '
        li      a7, 11
        ecall

        mul     t0, s1, s1      # smaller multiples are crossed out already
        li      t2, 1
1:
        bge     t0, s2, skip
        add     t1, s0, t0
        sb      t2, 0(t1)
        add     t0, t0, s1
        j       1b
skip:
        addi    s1, s1, 1
        blt     s1, s2, next
        li      a7, 10
        ecall

        .bss
crossed:
        .space  LIMIT
`,
  },
  {
    id: 'jump-table', title: 'Jump table', output: '13 -1 42 ',
    source: `# Calls a function chosen by a number.
_start:
        li      s0, 0           # which one
1:
        la      t0, table
        slli    t1, s0, 2       # an address has 4 bytes
        add     t0, t0, t1
        lw      t0, 0(t0)
        li      a0, 6
        li      a1, 7
        jalr    t0              # call the address in t0
        li      a7, 1
        ecall
        li      a0, ' '
        li      a7, 11
        ecall
        addi    s0, s0, 1
        li      t0, 3
        blt     s0, t0, 1b
        li      a7, 10
        ecall

plus:
        add     a0, a0, a1
        ret
minus:
        sub     a0, a0, a1
        ret
times:
        mul     a0, a0, a1
        ret

        .data
table:  .word   plus, minus, times
`,
  },
  {
    id: 'orc', title: 'Zbb: length of a string', output: 'length = 38\n',
    source: `# Finds the end of a string four bytes at a time. orc.b turns each byte
# into 0xff, except one that is 0.
_start:
        la      a0, before
        li      a7, 4
        ecall

        la      a0, text
        call    length
        li      a7, 1
        ecall
        li      a0, '\\n'
        li      a7, 11
        ecall
        li      a7, 10
        ecall

# length(a0 = string that starts at a multiple of 4)
length:
        mv      t0, a0
        li      t2, -1
1:
        lw      t1, 0(t0)
        addi    t0, t0, 4
        orc.b   t1, t1
        beq     t1, t2, 1b      # all four bytes are characters

        not     t1, t1          # now only the zero bytes are 0xff
        ctz     t1, t1          # bits below the first of them
        srli    t1, t1, 3       # bytes
        sub     a0, t0, a0
        add     a0, a0, t1
        addi    a0, a0, -4      # t0 has already moved on
        ret

        .section .rodata
before: .asciz  "length = "
        .align  2
text:   .asciz  "Four bytes are faster than one by one."
`,
  },
  {
    id: 'bitset', title: 'Zba, Zbs: a set in one register', output: '3 17 28 \n3 numbers\n',
    source: `# Bit n of s0 tells whether n is in the set. The result is sorted, and
# has no number twice.
        .equ    COUNT, 5

_start:
        li      s0, 0           # the empty set
        li      s1, 0           # index
        la      s2, list
add_next:
        sh2add  t0, s1, s2      # s2 + 4 * s1
        lw      t0, 0(t0)
        bset    s0, s0, t0      # add the number
        addi    s1, s1, 1
        li      t1, COUNT
        blt     s1, t1, add_next

        bclri   s0, s0, 9       # remove 9

        mv      s3, s0
show_next:
        ctz     s4, s3          # the smallest number that is left
        mv      a0, s4
        li      a7, 1
        ecall
        li      a0, ' '
        li      a7, 11
        ecall
        bclr    s3, s3, s4
        bnez    s3, show_next

        li      a0, '\\n'
        ecall
        cpop    a0, s0          # how many
        li      a7, 1
        ecall
        la      a0, after
        li      a7, 4
        ecall
        li      a7, 10
        ecall

        .section .rodata
        .align  2
list:   .word   17, 3, 9, 28, 3
after:  .asciz  " numbers\\n"
`,
  },
  {
    id: 'compressed', title: 'C: the same code in fewer bytes', output: '15 with 32 bytes\n15 with 16 bytes\n',
    source: `# The same function twice, first with instructions of 32 bits and then
# with compressed ones. The Compare tab shows a whole program both ways.
        .macro  sum_function name
\\name:                          # a0 = array, a1 = number of words
        mv      a5, a0
        li      a0, 0
1:      lw      a4, 0(a5)
        add     a0, a0, a4
        addi    a5, a5, 4
        addi    a1, a1, -1
        bnez    a1, 1b
        ret
\\name\\()_end:
        .endm

_start:
        la      s0, sum_long
        la      s1, sum_long_end
        call    show
        la      s0, sum_short
        la      s1, sum_short_end
        call    show
        li      a7, 10
        ecall

# s0 = function, s1 = its end
show:
        addi    sp, sp, -16
        sw      ra, 12(sp)
        la      a0, list
        li      a1, 5
        jalr    s0
        li      a7, 1
        ecall
        la      a0, with
        li      a7, 4
        ecall
        sub     a0, s1, s0
        li      a7, 1
        ecall
        la      a0, bytes
        li      a7, 4
        ecall
        lw      ra, 12(sp)
        addi    sp, sp, 16
        ret

        sum_function sum_long

        .option rvc             # compress from here on
        sum_function sum_short

        .section .rodata
        .align  2
list:   .word   1, 2, 3, 4, 5
with:   .asciz  " with "
bytes:  .asciz  " bytes\\n"
`,
  },
  {
    id: 'float', title: 'F: mean and deviation', output: 'mean 5\ndeviation 2\n',
    source: `# Statistics with floating-point numbers. The button above the registers
# shows fa0 and the others.
        .equ    COUNT, 8

_start:
        la      s0, values
        li      t1, COUNT
        fcvt.s.w fs0, t1        # COUNT as a floating-point number

        # The sum
        fmv.w.x fa0, zero
        mv      t0, s0
        li      t1, COUNT
1:      flw     ft0, 0(t0)
        fadd.s  fa0, fa0, ft0
        addi    t0, t0, 4
        addi    t1, t1, -1
        bnez    t1, 1b
        fdiv.s  fs1, fa0, fs0   # the mean

        # The sum of the squares of the distances from it
        fmv.w.x fs2, zero
        mv      t0, s0
        li      t1, COUNT
2:      flw     ft0, 0(t0)
        fsub.s  ft0, ft0, fs1
        fmadd.s fs2, ft0, ft0, fs2
        addi    t0, t0, 4
        addi    t1, t1, -1
        bnez    t1, 2b
        fdiv.s  fs2, fs2, fs0
        fsqrt.s fs2, fs2

        la      a0, mean
        fmv.s   fa0, fs1
        call    print
        la      a0, deviation
        fmv.s   fa0, fs2
        call    print
        li      a7, 10
        ecall

# print(a0 = text, fa0 = number)
print:
        li      a7, 4
        ecall
        li      a7, 2
        ecall
        li      a0, '\\n'
        li      a7, 11
        ecall
        ret

        .section .rodata
mean:   .asciz  "mean "
deviation: .asciz "deviation "
        .align  2
values: .float  2, 4, 4, 4, 5, 5, 7, 9
`,
  },
  {
    id: 'double', title: 'D: a square root in steps', output: '1.5\n1.4166666666666665\n1.4142156862745097\n1.4142135623746899\n1.414213562373095\nfsqrt.d: 1.4142135623730951\nfsqrt.s: 1.4142135\n',
    source: `# Newton's method for the square root of 2, with double precision.
# Each step doubles the number of correct digits.
        .equ    STEPS, 5

_start:
        li      t0, 2
        fcvt.d.w fs0, t0        # the number
        fld     fs1, half, t0
        li      t0, 1
        fcvt.d.w fs2, t0        # the first guess
        li      s0, STEPS
next:
        fdiv.d  ft0, fs0, fs2   # guess = (guess + number / guess) / 2
        fadd.d  ft0, ft0, fs2
        fmul.d  fs2, ft0, fs1
        fmv.d   fa0, fs2
        li      a7, 3           # print a double
        call    show
        addi    s0, s0, -1
        bnez    s0, next

        # The same with one instruction, in both precisions
        la      a0, double
        li      a7, 4
        ecall
        fsqrt.d fa0, fs0
        li      a7, 3
        call    show
        la      a0, single
        li      a7, 4
        ecall
        fcvt.s.d ft0, fs0
        fsqrt.s fa0, ft0
        li      a7, 2           # print a single
        call    show
        li      a7, 10
        ecall

# show(a7 = service, fa0 = number)
show:
        ecall
        li      a0, '\\n'
        li      a7, 11
        ecall
        ret

        .section .rodata
double: .asciz  "fsqrt.d: "
single: .asciz  "fsqrt.s: "
        .align  3               # doubles need a multiple of 8
half:   .double 0.5
`,
  },
  {
    id: 'mandelbrot', title: 'F: the Mandelbrot set in text', output: MANDELBROT,
    source: `# For each point c, repeats z = z * z + c. Points where z stays small
# belong to the set.
        .equ    ROWS, 13
        .equ    COLUMNS, 46
        .equ    LIMIT, 20

_start:
        flw     fs0, top, t0    # y, the imaginary part of c
        flw     fs2, step_x, t0
        flw     fs3, step_y, t0
        flw     fs4, four, t0
        li      s0, ROWS
row:
        flw     fs1, left, t0   # x, the real part of c
        li      s1, COLUMNS
column:
        fmv.w.x ft0, zero       # z = ft0 + ft1 * i
        fmv.w.x ft1, zero
        li      t1, LIMIT
again:
        fmul.s  ft2, ft0, ft0
        fmul.s  ft3, ft1, ft1
        fadd.s  ft4, ft2, ft3
        flt.s   t0, fs4, ft4    # is z more than 2 away from 0?
        bnez    t0, outside
        fadd.s  ft5, ft0, ft0
        fmadd.s ft1, ft5, ft1, fs0
        fsub.s  ft0, ft2, ft3
        fadd.s  ft0, ft0, fs1
        addi    t1, t1, -1
        bnez    t1, again
        li      a0, '#'
        j       show
outside:
        li      a0, '.'
        li      t0, LIMIT - 3
        blt     t1, t0, show    # it took a few rounds to get there
        li      a0, ' '
show:
        li      a7, 11
        ecall
        fadd.s  fs1, fs1, fs2
        addi    s1, s1, -1
        bnez    s1, column
        li      a0, '\\n'
        ecall
        fadd.s  fs0, fs0, fs3
        addi    s0, s0, -1
        bnez    s0, row
        li      a7, 10
        ecall

        .section .rodata
        .align  2
left:   .float  -2.1
top:    .float  -1.2
step_x: .float  0.06
step_y: .float  0.2
four:   .float  4
`,
  },
  {
    id: 'vectors', title: 'V: a ball in light', output: BALL,
    source: String.raw`# Draws a ball, one row at a time. Each instruction for vectors works on up to 16 pixels.
# The same loop would do 32 pixels per round on a CPU with registers of 256 bits.
# Click Vectors above the registers to watch.

        .equ    WIDTH, 40
        .equ    HEIGHT, 16

        .globl  _start
_start:
        li      s0, 0                   # row
row:
        la      a0, line
        mv      a1, s0
        call    draw_row
        li      a7, 4
        la      a0, line
        ecall
        addi    s0, s0, 1
        li      t0, HEIGHT
        blt     s0, t0, row

        li      a7, 10
        ecall

# Writes the characters of row a1 to a0.
#   brightness = 288 - (x - 20)^2 - (2 * row - 16)^2, but at least 0
#   character  = shades[brightness / 32]
draw_row:
        slli    a1, a1, 1               # a row is twice as high as a column is wide
        addi    a1, a1, -16
        mul     a1, a1, a1
        li      t0, 288
        sub     a1, t0, a1              # what is left for the columns
        la      a2, shades
        li      a3, WIDTH               # pixels left
        li      a4, -20                 # the first column of this round
1:
        vsetvli t0, a3, e16, m2, ta, ma # t0 = pixels in this round
        vid.v   v2
        vadd.vx v2, v2, a4              # x - 20
        vmul.vv v2, v2, v2
        vrsub.vx v2, v2, a1
        vmax.vx v2, v2, zero
        vsrl.vi v2, v2, 5
        # Look up all characters at once. They are bytes, and their places are halfwords.
        vsetvli zero, t0, e8, m1, ta, ma
        vluxei16.v v1, (a2), v2
        vse8.v  v1, (a0)
        add     a0, a0, t0
        add     a4, a4, t0
        sub     a3, a3, t0
        bnez    a3, 1b
        ret

        .section .rodata
shades: .ascii  " .:-=+*#%@"

        .data
line:   .space  WIDTH
        .asciz  "\n"
`,
  },
  {
    id: 'generate', title: 'Zifencei: a program that writes code', output: '12 * 10 = 120, with 7 instructions\n12 * 255 = 3060, with 18 instructions\n12 * 1024 = 12288, with 5 instructions\n',
    source: String.raw`# Writes a function that multiplies by a fixed number with shifts and additions, and calls it.
# Try other factors. The new code is in RAM, at the label buffer.

        .globl  _start
_start:
        la      s0, factors
next:
        lw      s1, 0(s0)
        addi    s0, s0, 4
        beqz    s1, done

        la      a0, buffer
        mv      a1, s1
        call    make_multiplier
        mv      s2, a0                  # number of instructions

        li      a0, 12
        la      t0, buffer
        jalr    t0                      # call the new function
        mv      s3, a0

        li      a0, 12
        call    number
        la      a0, times
        call    string
        mv      a0, s1
        call    number
        la      a0, equals
        call    string
        mv      a0, s3
        call    number
        la      a0, with
        call    string
        mv      a0, s2
        call    number
        la      a0, end
        call    string
        j       next
done:
        li      a7, 10                  # exit
        ecall

# Writes a function to a0 that returns a0 * a1. a0 = number of its instructions.
# The function adds up copies of its argument, shifted to the place of each 1 in the factor.
make_multiplier:
        mv      t0, a0
        li      t1, 0x00050593          # mv a1, a0
        sw      t1, 0(t0)
        li      t1, 0x00000513          # li a0, 0
        sw      t1, 4(t0)
        addi    t0, t0, 8
        li      t2, 0                   # places since the last 1
1:      beqz    a1, 3f
        andi    t1, a1, 1
        beqz    t1, 2f
        beqz    t2, 4f                  # no shift needed
        slli    t2, t2, 20              # the distance is in bits 24 to 20
        li      t1, 0x00059593          # slli a1, a1, 0
        or      t1, t1, t2
        sw      t1, 0(t0)
        addi    t0, t0, 4
        li      t2, 0
4:      li      t1, 0x00b50533          # add a0, a0, a1
        sw      t1, 0(t0)
        addi    t0, t0, 4
2:      srli    a1, a1, 1
        addi    t2, t2, 1
        j       1b
3:      li      t1, 0x00008067          # ret
        sw      t1, 0(t0)
        addi    t0, t0, 4
        fence.i                         # the CPU may still know what was here before
        sub     a0, t0, a0
        srli    a0, a0, 2
        ret

number: li      a7, 1
        ecall
        ret
string: li      a7, 4
        ecall
        ret

        .data
        .balign 4
factors: .word  10, 255, 1024, 0        # 0 is the end
buffer: .space  4 * 67                  # the longest function: 32 ones
times:  .asciz  " * "
equals: .asciz  " = "
with:   .asciz  ", with "
end:    .asciz  " instructions\n"
`,
  },
  {
    id: 'kernel', title: 'A small kernel', output: 'The kernel runs in machine mode.\nHello from user mode! 6 * 7 = 42.\nProgram 1 ended with code 0.\nLet me look into the kernel.\nProgram 2 was stopped. mcause = 5.\nNothing left to run.\n',
    source: `# A kernel in machine mode runs two programs in user mode, one after the other. It gives them
# three system calls, with the number in a7, and survives the second program, which breaks a rule.

        .equ    CALL_END, 0             # a0 = code
        .equ    CALL_PRINT, 1           # a0 = string
        .equ    CALL_NUMBER, 2          # a0 = number
        .equ    FRAME, 64

        .text
        .globl  _start
_start:
        la      sp, kernel_stack_end    # a real board does not set sp for us
        la      t0, trap                # from here on, all traps come to us
        csrw    mtvec, t0

        la      t0, code_end            # programs may read and run the code,
        srli    t0, t0, 2
        csrw    pmpaddr0, t0
        la      t0, user_data           # and read and write their own data,
        srli    t0, t0, 2
        csrw    pmpaddr1, t0
        la      t0, user_end
        srli    t0, t0, 2
        csrw    pmpaddr2, t0
        li      t0, 0x0b000d            # but nothing else
        csrw    pmpcfg0, t0

        la      a0, hello
        call    print

next_program:
        la      t1, running
        lw      t2, 0(t1)
        addi    t3, t2, 1
        sw      t3, 0(t1)
        la      t1, programs
        slli    t2, t2, 2
        add     t1, t1, t2
        lw      t0, 0(t1)
        beqz    t0, finished
        csrw    mepc, t0                # where it starts
        li      t0, 0x1800
        csrc    mstatus, t0             # in user mode
        csrw    mscratch, sp            # our stack, for the next trap
        la      sp, user_end            # and that of the program
        mret

finished:
        la      a0, nothing
        call    print
        li      t0, 0x100000            # end the emulation
        li      t1, 0x5555
        sw      t1, 0(t0)
        j       .

# ---- traps ----

        .balign 4
trap:
        csrrw   sp, mscratch, sp        # now sp is ours, and mscratch that of the program
        addi    sp, sp, -FRAME          # functions keep s0 to s11, so the others are enough
        sw      ra, 0(sp)
        sw      t0, 4(sp)
        sw      t1, 8(sp)
        sw      t2, 12(sp)
        sw      t3, 16(sp)
        sw      t4, 20(sp)
        sw      t5, 24(sp)
        sw      t6, 28(sp)
        sw      a0, 32(sp)
        sw      a1, 36(sp)
        sw      a2, 40(sp)
        sw      a3, 44(sp)
        sw      a4, 48(sp)
        sw      a5, 52(sp)
        sw      a6, 56(sp)
        sw      a7, 60(sp)

        csrr    t0, mcause
        li      t1, 8
        bne     t0, t1, failed          # not an ecall from user mode
        csrr    t0, mepc
        addi    t0, t0, 4               # go on after the ecall
        csrw    mepc, t0
        beqz    a7, call_end
        li      t0, CALL_PRINT
        beq     a7, t0, call_print
        li      t0, CALL_NUMBER
        beq     a7, t0, call_number
        j       failed

call_print:
        call    print                   # a0 still is what the program put there
        j       back
call_number:
        call    print_number
back:
        lw      ra, 0(sp)
        lw      t0, 4(sp)
        lw      t1, 8(sp)
        lw      t2, 12(sp)
        lw      t3, 16(sp)
        lw      t4, 20(sp)
        lw      t5, 24(sp)
        lw      t6, 28(sp)
        lw      a0, 32(sp)
        lw      a1, 36(sp)
        lw      a2, 40(sp)
        lw      a3, 44(sp)
        lw      a4, 48(sp)
        lw      a5, 52(sp)
        lw      a6, 56(sp)
        lw      a7, 60(sp)
        addi    sp, sp, FRAME
        csrrw   sp, mscratch, sp
        mret

call_end:
        mv      s0, a0                  # the program is over, so its registers are free
        la      a0, program
        call    print
        lw      a0, running
        call    print_number
        la      a0, ended
        call    print
        mv      a0, s0
        call    print_number
        la      a0, line_end
        call    print
        addi    sp, sp, FRAME
        j       next_program

failed:
        la      a0, program
        call    print
        lw      a0, running
        call    print_number
        la      a0, crashed
        call    print
        csrr    a0, mcause
        call    print_number
        la      a0, line_end
        call    print
        addi    sp, sp, FRAME
        j       next_program

# ---- output: the serial port ----

print:                                  # a0 = string
        li      t0, 0x10000000
1:      lbu     t1, 0(a0)
        beqz    t1, 2f
        sb      t1, 0(t0)
        addi    a0, a0, 1
        j       1b
2:      ret

print_number:                           # a0 = number without a sign
        addi    sp, sp, -16
        sw      ra, 12(sp)
        addi    t0, sp, 11              # the digits, from the last one
        sb      zero, 0(t0)
        li      t1, 10
1:      remu    t2, a0, t1
        addi    t2, t2, '0'
        addi    t0, t0, -1
        sb      t2, 0(t0)
        divu    a0, a0, t1
        bnez    a0, 1b
        mv      a0, t0
        call    print
        lw      ra, 12(sp)
        addi    sp, sp, 16
        ret

# ---- two programs for user mode ----

program_1:
        la      a0, greeting
        li      a7, CALL_PRINT
        ecall
        li      a0, 6
        li      t0, 7
        mul     a0, a0, t0
        li      a7, CALL_NUMBER
        ecall
        la      a0, line_end
        li      a7, CALL_PRINT
        ecall
        li      a0, 0
        li      a7, CALL_END
        ecall

program_2:
        la      a0, curious
        li      a7, CALL_PRINT
        ecall
        lw      a0, running             # belongs to the kernel, so this fails
        li      a7, CALL_NUMBER
        ecall

        .section .rodata
hello:    .asciz "The kernel runs in machine mode.\\n"
greeting: .asciz "Hello from user mode! 6 * 7 = "
curious:  .asciz "Let me look into the kernel.\\n"
program:  .asciz "Program "
ended:    .asciz " ended with code "
crashed:  .asciz " was stopped. mcause = "
line_end: .asciz ".\\n"
nothing:  .asciz "Nothing left to run.\\n"
        .balign 4
programs: .word program_1, program_2, 0
code_end:

        .data
        .balign 4
running:  .word 0                       # number of the program
          .balign 16
          .space 256
kernel_stack_end:
user_data:
        .space  256                     # the stack of the programs
user_end:
`,
  },
  {
    id: 'atomics', title: 'A: a counter that two change', output: 'lw and sw: 1\nlr.w and sc.w: 2, attempts: 2\namoadd.w: 2\nlock: free\nlock: taken\n',
    source: `# The program and a trap handler both add 1 to a counter. An ecall stands for an interrupt that
# comes at the worst moment: after the load and before the store. The result should be 2.

        .text
        .globl  _start
_start:
        la      sp, stack_end
        la      t0, trap
        csrw    mtvec, t0
        la      s0, counter

        # three instructions: the addition of the handler is lost
        lw      t0, 0(s0)
        ecall                           # the handler adds 1
        addi    t0, t0, 1
        sw      t0, 0(s0)
        la      a0, plain
        call    report

        # a reserved word: sc.w notices the handler, and we try again
        li      s1, 0                   # attempts
1:      lr.w    t0, (s0)
        bnez    s1, 2f                  # only the first attempt is interrupted
        ecall
2:      addi    s1, s1, 1
        addi    t0, t0, 1
        sc.w    t1, t0, (s0)            # 0 if it has stored
        bnez    t1, 1b
        la      a0, pair
        call    print
        lw      a0, 0(s0)
        call    print_digit
        la      a0, attempts
        call    print
        mv      a0, s1
        call    print_digit
        la      a0, line_end
        call    print
        sw      zero, 0(s0)

        # a single instruction: the handler can only come before or after it
        ecall
        li      t0, 1
        amoadd.w zero, t0, (s0)
        la      a0, single
        call    report

        # amoswap.w takes a lock: whoever gets 0 back has it
        call    try_lock
        call    try_lock
        la      t0, lock
        amoswap.w.rl zero, zero, (t0)   # give it back

        li      t0, 0x100000            # end the emulation
        li      t1, 0x5555
        sw      t1, 0(t0)
        j       .

try_lock:
        la      t0, lock
        li      t1, 1
        amoswap.w.aq t2, t1, (t0)
        la      a0, free
        beqz    t2, print
        la      a0, taken
        j       print

report:                                 # prints a0 and the counter, and clears it
        addi    sp, sp, -16
        sw      ra, 12(sp)
        call    print
        amoswap.w a0, zero, (s0)        # load it and leave 0
        call    print_digit
        la      a0, line_end
        call    print
        lw      ra, 12(sp)
        addi    sp, sp, 16
        ret

print:                                  # a0 = string
        li      t0, 0x10000000          # the serial port
1:      lbu     t1, 0(a0)
        beqz    t1, 2f
        sb      t1, 0(t0)
        addi    a0, a0, 1
        j       1b
2:      ret

print_digit:                            # a0 = 0 to 9
        li      t0, 0x10000000
        addi    a0, a0, '0'
        sb      a0, 0(t0)
        ret

        .balign 4
trap:                                   # only this uses t5 and t6
        li      t5, 1
        amoadd.w zero, t5, (s0)
        csrr    t6, mepc
        addi    t6, t6, 4               # go on after the ecall
        csrw    mepc, t6
        mret

        .section .rodata
plain:    .asciz "lw and sw: "
pair:     .asciz "lr.w and sc.w: "
attempts: .asciz ", attempts: "
single:   .asciz "amoadd.w: "
free:     .asciz "lock: free\\n"
taken:    .asciz "lock: taken\\n"
line_end: .asciz "\\n"

        .data
        .balign 4
counter:  .word 0
lock:     .word 0
          .balign 16
          .space 64
stack_end:
`,
  },
  {
    id: 'time-sharing', title: 'Time sharing with a timer', output: '1a2b3c4d5e\n',
    source: `# Two programs run in turn, although neither ever gives up the CPU. A timer interrupts them.
# They wait for each other in loops, so without the interrupts the first would wait forever.

        .equ    SLICE, 5000             # counts of the timer until the other one gets its turn
        .equ    MTIMECMP, 0x02004000
        .equ    MTIME, 0x0200bff8
        .equ    CALL_END, 0
        .equ    CALL_PRINT, 1           # a0 = character

        .text
        .globl  _start
_start:
        la      t0, trap
        csrw    mtvec, t0
        li      t0, -1                  # user mode may use all memory
        csrw    pmpaddr0, t0
        li      t0, 0x1f
        csrw    pmpcfg0, t0
        call    set_timer
        li      t0, 0x80                # the timer may interrupt user mode
        csrw    mie, t0
        la      t6, frame_1
        j       continue

set_timer:                              # interrupt in SLICE counts from now
        li      t0, MTIME
        lw      t1, 0(t0)
        lw      t2, 4(t0)
        li      t3, SLICE
        add     t3, t1, t3
        sltu    t1, t3, t1              # carry
        add     t2, t2, t1
        li      t0, MTIMECMP
        li      t1, -1
        sw      t1, 0(t0)               # not too early while the halves change
        sw      t2, 4(t0)
        sw      t3, 0(t0)
        ret

# ---- traps: mscratch has the frame of the program that runs, with x1 to x31 and mepc ----

        .balign 4
trap:
        csrrw   t6, mscratch, t6
        sw      ra, 4(t6)
        sw      sp, 8(t6)
        sw      gp, 12(t6)
        sw      tp, 16(t6)
        sw      t0, 20(t6)
        sw      t1, 24(t6)
        sw      t2, 28(t6)
        sw      s0, 32(t6)
        sw      s1, 36(t6)
        sw      a0, 40(t6)
        sw      a1, 44(t6)
        sw      a2, 48(t6)
        sw      a3, 52(t6)
        sw      a4, 56(t6)
        sw      a5, 60(t6)
        sw      a6, 64(t6)
        sw      a7, 68(t6)
        sw      s2, 72(t6)
        sw      s3, 76(t6)
        sw      s4, 80(t6)
        sw      s5, 84(t6)
        sw      s6, 88(t6)
        sw      s7, 92(t6)
        sw      s8, 96(t6)
        sw      s9, 100(t6)
        sw      s10, 104(t6)
        sw      s11, 108(t6)
        sw      t3, 112(t6)
        sw      t4, 116(t6)
        sw      t5, 120(t6)
        csrr    t0, mscratch            # the t6 of the program
        sw      t0, 124(t6)
        csrr    t0, mepc
        sw      t0, 0(t6)

        csrr    t0, mcause
        bltz    t0, timer               # bit 31: an interrupt
        li      t1, 8
        bne     t0, t1, end             # a fault ends the program, too
        li      t1, CALL_PRINT
        bne     a7, t1, end
        li      t1, 0x10000000
        sb      a0, 0(t1)
        lw      t0, 0(t6)
        addi    t0, t0, 4               # go on after the ecall
        sw      t0, 0(t6)
        j       continue

timer:
        call    set_timer               # this also ends the signal
        la      t0, frame_1             # the other program is next
        la      t1, frame_2
        xor     t0, t0, t1
        xor     t6, t6, t0

continue:                               # go on with the program whose frame is at t6
        csrw    mscratch, t6
        lw      t0, 0(t6)
        csrw    mepc, t0
        lw      ra, 4(t6)
        lw      sp, 8(t6)
        lw      gp, 12(t6)
        lw      tp, 16(t6)
        lw      t0, 20(t6)
        lw      t1, 24(t6)
        lw      t2, 28(t6)
        lw      s0, 32(t6)
        lw      s1, 36(t6)
        lw      a0, 40(t6)
        lw      a1, 44(t6)
        lw      a2, 48(t6)
        lw      a3, 52(t6)
        lw      a4, 56(t6)
        lw      a5, 60(t6)
        lw      a6, 64(t6)
        lw      a7, 68(t6)
        lw      s2, 72(t6)
        lw      s3, 76(t6)
        lw      s4, 80(t6)
        lw      s5, 84(t6)
        lw      s6, 88(t6)
        lw      s7, 92(t6)
        lw      s8, 96(t6)
        lw      s9, 100(t6)
        lw      s10, 104(t6)
        lw      s11, 108(t6)
        lw      t3, 112(t6)
        lw      t4, 116(t6)
        lw      t5, 120(t6)
        lw      t6, 124(t6)
        mret

end:
        li      t0, 0x100000            # end the emulation
        li      t1, 0x5555
        sw      t1, 0(t0)
        j       .

# ---- two programs for user mode ----

program_1:                              # prints the digits
        li      s0, '1'
        li      s1, '5'
1:      lw      t0, turn                # wait until it is our turn
        bnez    t0, 1b
        mv      a0, s0
        li      a7, CALL_PRINT
        ecall
        li      t0, 1
        sw      t0, turn, t1
        addi    s0, s0, 1
        ble     s0, s1, 1b
2:      j       2b                      # the other one ends it

program_2:                              # prints the letters
        li      s0, 'a'
        li      s1, 'e'
        li      s2, 1
1:      lw      t0, turn
        bne     t0, s2, 1b
        mv      a0, s0
        li      a7, CALL_PRINT
        ecall
        sw      zero, turn, t1
        addi    s0, s0, 1
        ble     s0, s1, 1b
        li      a0, '\\n'
        ecall
        li      a7, CALL_END
        ecall

        .data
        .balign 4
turn:     .word 0
frame_1:  .word program_1, 0, stack_1_end       # mepc, ra, sp; all others start as 0
          .space 116
frame_2:  .word program_2, 0, stack_2_end
          .space 116
          .balign 16
          .space 128
stack_1_end:
          .space 128
stack_2_end:
`,
  },
  {
    id: 'keyboard', title: 'Interrupts from the keyboard', input: 'Good morning, 7!\n', output: 'Type a line: GOOD MORNING, 7!\n',
    source: `# The keyboard interrupts the program, which sleeps until then. Type a line, and it comes back in capitals.

        .equ    SERIAL, 0x10000000      # serial port: data, and the registers after it
        .equ    MAY_INTERRUPT, 1
        .equ    STATE, 5
        .equ    SOURCE, 10              # its number at the interrupt controller
        .equ    PRIORITIES, 0x0c000000
        .equ    ENABLED, 0x0c002000
        .equ    THRESHOLD, 0x0c200000
        .equ    CLAIM, 4                # after the threshold

        .text
        .globl  _start
_start:
        la      sp, stack_end
        la      t0, trap
        csrw    mtvec, t0
        la      a0, question
        call    print

        li      t0, PRIORITIES
        li      t1, 1
        sw      t1, 4 * SOURCE(t0)      # priority 1; 0 would be off
        li      t0, ENABLED
        li      t1, 1 << SOURCE
        sw      t1, 0(t0)
        li      t0, THRESHOLD
        sw      zero, 0(t0)             # every priority may pass
        li      t0, SERIAL
        li      t1, 1
        sb      t1, MAY_INTERRUPT(t0)   # interrupt when a character arrives
        li      t0, 1 << 11
        csrw    mie, t0                 # the CPU listens to the controller

sleep:
        wfi                             # ends when an interrupt waits, although it is held back
        csrsi   mstatus, 8              # now it comes
        csrci   mstatus, 8              # so none can come between here and wfi
        lw      t0, finished
        beqz    t0, sleep

        li      t0, 0x100000            # end the emulation
        li      t1, 0x5555
        sw      t1, 0(t0)
        j       .

        .balign 4
trap:
        addi    sp, sp, -32
        sw      t0, 0(sp)
        sw      t1, 4(sp)
        sw      t2, 8(sp)
        sw      t3, 12(sp)
        sw      t4, 16(sp)
        li      t0, SERIAL
        li      t1, THRESHOLD
        lw      t2, CLAIM(t1)           # accept: t2 is the number of the source
1:      lbu     t3, STATE(t0)
        andi    t3, t3, 1
        beqz    t3, 4f                  # nothing left
        lbu     t3, 0(t0)
        li      t4, '\\n'
        bne     t3, t4, 2f
        la      t4, finished
        sw      t3, 0(t4)
2:      addi    t4, t3, -'a'
        sltiu   t4, t4, 26
        beqz    t4, 3f
        addi    t3, t3, -32             # a small letter
3:      sb      t3, 0(t0)
        j       1b
4:      sw      t2, CLAIM(t1)           # finished with this interrupt
        lw      t0, 0(sp)
        lw      t1, 4(sp)
        lw      t2, 8(sp)
        lw      t3, 12(sp)
        lw      t4, 16(sp)
        addi    sp, sp, 32
        mret

# print the string at a0
print:
        li      t0, SERIAL
1:      lbu     t1, 0(a0)
        beqz    t1, 2f
        sb      t1, 0(t0)
        addi    a0, a0, 1
        j       1b
2:      ret

        .section .rodata
question: .asciz "Type a line: "

        .data
        .balign 4
finished: .word 0
          .balign 16
          .space 64
stack_end:
`,
  },
]

export const examples: Example[] = [...list, ...pagingExamples, ...cookbook]
