import type { Example } from '../examples'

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

export const examples: Example[] = [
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
]
