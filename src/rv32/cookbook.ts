import type { Example } from '../examples'

const NEWLINE = `        li      a0, '\\n'
        li      a7, 11
        ecall`
const SPACE = NEWLINE.replace('\\n', ' ')
const EXIT = `        li      a7, 10                  # exit
        ecall`
const START = `        .globl  _start
_start:`

/** Small tasks, each a whole program to learn from. Some are there twice, without and with the instructions of the bit manipulation extensions; the comment has both numbers of instructions. */
const RECIPES: { id: string; group: string; title: string; output: string; source: string }[] = [
  {
    id: 'length', group: 'text', title: 'length of a string',
    output: '68\n',
    source: String.raw`# Counts the characters before the 0 at the end, one by one.

${START}
        la      a0, text
        call    length
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = length of the string at a0
length:
        mv      a1, a0
1:      lbu     a2, 0(a1)
        addi    a1, a1, 1
        bnez    a2, 1b
        sub     a0, a1, a0              # this includes the 0
        addi    a0, a0, -1
        ret

        .section .rodata
text:   .asciz  "How long is a piece of string? As long as it takes to find the zero."
`,
  },
  {
    id: 'compare', group: 'text', title: 'compare two strings',
    output: 'apple < apricot\npear = pear\nplum > plug\nice < iceberg\n',
    source: String.raw`# Finds out which of two strings comes first in a dictionary.

${START}
        la      s0, pairs
next:
        lw      s1, 0(s0)               # two strings
        lw      s2, 4(s0)
        addi    s0, s0, 8
        beqz    s1, done
        mv      a0, s1
        li      a7, 4
        ecall
${SPACE}
        mv      a0, s1
        mv      a1, s2
        call    compare
        la      t0, signs + 1           # -1, 0 or 1 picks a sign
        add     t0, t0, a0
        lbu     a0, 0(t0)
        li      a7, 11
        ecall
${SPACE}
        mv      a0, s2
        li      a7, 4
        ecall
${NEWLINE}
        j       next
done:
${EXIT}

# a0 = -1, 0 or 1 if the string at a0 comes before, is equal to, or comes after that at a1
compare:
1:      lbu     a2, 0(a0)
        lbu     a3, 0(a1)
        addi    a0, a0, 1
        addi    a1, a1, 1
        bne     a2, a3, 2f              # the first difference decides
        bnez    a2, 1b                  # equal so far: go on, unless this is the end
2:      sltu    a0, a3, a2              # 1 if higher, else 0
        sltu    a4, a2, a3              # 1 if lower, else 0
        sub     a0, a0, a4
        ret

        .section .rodata
signs:  .ascii  "<=>"
apple:  .asciz  "apple"
apricot: .asciz  "apricot"
pear:   .asciz  "pear"
plum:   .asciz  "plum"
plug:   .asciz  "plug"
berg:   .asciz  "iceberg"
ice:    .asciz  "ice"

        .data
        .balign 4
pairs:  .word   apple, apricot, pear, pear, plum, plug, ice, berg, 0, 0
`,
  },
  {
    id: 'find', group: 'text', title: 'find a word in a text',
    output: '14\n-1\n',
    source: String.raw`# Looks for one string inside another, and prints where it begins. -1 means: not there.

${START}
        la      a0, text
        la      a1, hay
        call    find
        li      a7, 1
        ecall
${NEWLINE}
        la      a0, text
        la      a1, straw
        call    find
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = position of the string at a1 in the string at a0, or -1
find:
        mv      a2, a0                  # try here first
1:      mv      a3, a2
        mv      a4, a1
2:      lbu     a5, 0(a4)               # next character of the word
        beqz    a5, 3f                  # none left: all were equal
        lbu     a6, 0(a3)
        addi    a4, a4, 1
        addi    a3, a3, 1
        beq     a5, a6, 2b
        beqz    a6, 4f                  # the text is over, so the word cannot fit
        addi    a2, a2, 1               # try one place further on
        j       1b
3:      sub     a0, a2, a0
        ret
4:      li      a0, -1
        ret

        .section .rodata
text:   .asciz  "a needle in a haystack"
hay:    .asciz  "hay"
straw:  .asciz  "straw"
`,
  },
  {
    id: 'words', group: 'text', title: 'count the words',
    output: '4\n',
    source: String.raw`# Counts words. A word begins where a character follows a space, or the start of the text.
# No branch depends on the text, except the one at its end.

${START}
        la      a0, text
        call    words
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = number of words in the string at a0
words:
        li      a1, 0                   # words so far
        li      a3, 1                   # 1 if the character before was a space
1:      lbu     a2, 0(a0)
        addi    a0, a0, 1
        beqz    a2, 2f
        addi    a2, a2, -' '
        snez    a4, a2                  # is this character part of a word?
        and     a5, a4, a3              # yes, and the one before was not
        add     a1, a1, a5
        seqz    a3, a2
        j       1b
2:      mv      a0, a1
        ret

        .section .rodata
text:   .asciz  "  one two   three four "
`,
  },
  {
    id: 'to-text', group: 'text', title: 'number to text',
    output: '4294967295\n0\n',
    source: String.raw`# Turns a number into decimal digits. Dividing by 10 gives the last digit first,
# so the text grows from its end to its start.

${START}
        li      a0, -1                  # the largest unsigned number
        call    show
        li      a0, 0
        call    show
${EXIT}

show:
        addi    sp, sp, -16
        sw      ra, 12(sp)
        la      a1, buffer
        call    to_text
        li      a7, 4
        ecall
${NEWLINE}
        lw      ra, 12(sp)
        addi    sp, sp, 16
        ret

# a0 = address of the digits of the unsigned number a0. a1 is a buffer of 11 bytes
to_text:
        addi    a1, a1, 10
        sb      zero, 0(a1)             # the 0 at the end
        li      a2, 10
1:      remu    a3, a0, a2              # the remainder is the digit
        divu    a0, a0, a2
        addi    a3, a3, '0'
        addi    a1, a1, -1
        sb      a3, 0(a1)
        bnez    a0, 1b
        mv      a0, a1
        ret

        .bss
buffer: .space  11
`,
  },
  {
    id: 'to-number', group: 'text', title: 'text to number',
    output: '-2468\n',
    source: String.raw`# Reads a number from a text, and prints it doubled. It may have spaces and a sign in front,
# and ends at the first character that is not a digit.

${START}
        la      a0, text
        call    to_number
        slli    a0, a0, 1
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = the number at the start of the string at a0
to_number:
        mv      a1, a0
        li      a0, 0
        li      a3, ' '
        li      a4, '-'
        li      a5, 10
1:      lbu     a2, 0(a1)
        addi    a1, a1, 1
        beq     a2, a3, 1b
        sub     a4, a2, a4              # remember the sign: 0 means negative
        bnez    a4, 3f
2:      lbu     a2, 0(a1)
        addi    a1, a1, 1
3:      addi    a2, a2, -'0'
        bgeu    a2, a5, 4f              # unsigned, so this is also true below '0'
        slli    a6, a0, 2
        add     a0, a0, a6              # times 5
        slli    a0, a0, 1               # times 2
        add     a0, a0, a2              # plus the digit
        j       2b
4:      bnez    a4, 5f
        neg     a0, a0
5:      ret

        .section .rodata
text:   .asciz  "  -1234 apples"
`,
  },
  {
    id: 'reverse', group: 'text', title: 'reverse a string',
    output: 'the quick brown fox jumps over the lazy dog, and then it runs back again\n',
    source: String.raw`# Turns a text around in place, with a pointer at each end.

${START}
        la      a0, text
        la      a1, end
        sub     a1, a1, a0              # the length
        call    reverse
        la      a0, text
        li      a7, 4
        ecall
${NEWLINE}
${EXIT}

# turn around the a1 bytes at a0
reverse:
        add     a1, a0, a1              # one past the last
1:      addi    a1, a1, -1
        bgeu    a0, a1, 2f              # the pointers have met
        lbu     a2, 0(a0)
        lbu     a3, 0(a1)
        sb      a3, 0(a0)
        sb      a2, 0(a1)
        addi    a0, a0, 1
        j       1b
2:      ret

        .data
text:   .ascii  "niaga kcab snur ti neht dna ,god yzal eht revo spmuj xof nworb kciuq eht"
end:    .byte   0
`,
  },
  {
    id: 'letter', group: 'text', title: 'count a letter',
    output: '15\n',
    source: String.raw`# Counts how often a letter is in a text.

${START}
        la      a0, text
        la      a1, end
        sub     a1, a1, a0              # the length
        li      a2, 'e'
        call    count
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = how often the byte a2 is among the a1 bytes at a0
count:
        add     a1, a0, a1              # the end
        li      a3, 0
1:      beq     a0, a1, 2f
        lbu     a4, 0(a0)
        addi    a0, a0, 1
        sub     a4, a4, a2
        seqz    a4, a4                  # 1 if they are equal, else 0
        add     a3, a3, a4
        j       1b
2:      mv      a0, a3
        ret

        .section .rodata
text:   .ascii  "How many times does the letter e appear her"
        .ascii  "e? There are more than you see at first."
end:
`,
  },
  {
    id: 'min-max', group: 'arrays', title: 'smallest and largest number',
    output: '-90 1200\n',
    source: String.raw`# Finds the smallest and the largest number of an array.

${START}
        la      a0, values
        li      a1, 16
        call    min_max
        mv      s0, a1
        li      a7, 1
        ecall
${SPACE}
        mv      a0, s0
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = smallest, a1 = largest of the a1 signed words at a0. There is at least one
min_max:
        slli    a1, a1, 2
        add     a1, a0, a1              # the end
        lw      a2, 0(a0)               # the smallest so far
        mv      a3, a2                  # the largest
1:      lw      a4, 0(a0)
        addi    a0, a0, 4
        bge     a4, a2, 2f
        mv      a2, a4
2:      ble     a4, a3, 3f
        mv      a3, a4
3:      bne     a0, a1, 1b
        mv      a0, a2
        mv      a1, a3
        ret

        .data
        .balign 4
values: .word   17, -3, 250, 42, -90, 8, 1200, 5
        .word   77, -12, 0, 640, 33, -41, 19, 300
`,
  },
  {
    id: 'binary-search', group: 'arrays', title: 'binary search',
    output: '5\n-1\n',
    source: String.raw`# Finds a number in a sorted array. Each step leaves out half of what remains,
# so a million numbers take 20 steps.

${START}
        la      a0, sorted
        li      a1, 9
        li      a2, 21
        call    search
        li      a7, 1
        ecall
${NEWLINE}
        la      a0, sorted
        li      a1, 9
        li      a2, 22
        call    search
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = index of a2 among the a1 sorted signed words at a0, or -1
search:
        li      a3, 0                   # it is at a3 or later, and before a1
1:      bgeu    a3, a1, 3f              # nothing is left
        add     a4, a3, a1
        srli    a4, a4, 1               # the middle
        slli    a5, a4, 2
        add     a5, a0, a5
        lw      a5, 0(a5)
        beq     a5, a2, 4f
        bgt     a5, a2, 2f
        addi    a3, a4, 1               # too small: go on after the middle
        j       1b
2:      mv      a1, a4                  # too large: end before it
        j       1b
3:      li      a4, -1
4:      mv      a0, a4
        ret

        .data
        .balign 4
sorted: .word   2, 3, 5, 8, 13, 21, 34, 55, 89
`,
  },
  {
    id: 'insertion-sort', group: 'arrays', title: 'insertion sort',
    output: '-7 0 3 3 12 25 99 \n',
    source: String.raw`# Sorts like a player sorts cards: take the next one, and move larger ones aside for it.
# It is short, and fast for a few numbers or nearly sorted ones.

${START}
        la      a0, values
        li      a1, 7
        call    sort

        la      s0, values
        li      s1, 7
1:      lw      a0, 0(s0)
        li      a7, 1
        ecall
${SPACE}
        addi    s0, s0, 4
        addi    s1, s1, -1
        bnez    s1, 1b
${NEWLINE}
${EXIT}

# sort the a1 signed words at a0
sort:
        slli    a1, a1, 2
        add     a1, a0, a1              # the end
        addi    a2, a0, 4               # all before this one are in order
1:      bgeu    a2, a1, 4f
        lw      a3, 0(a2)               # the next card
        mv      a4, a2                  # the gap
2:      beq     a4, a0, 3f
        lw      a5, -4(a4)
        ble     a5, a3, 3f              # not larger: here is its place
        sw      a5, 0(a4)               # move it into the gap
        addi    a4, a4, -4
        j       2b
3:      sw      a3, 0(a4)
        addi    a2, a2, 4
        j       1b
4:      ret

        .data
        .balign 4
values: .word   25, 3, -7, 99, 0, 12, 3
`,
  },
  {
    id: 'quicksort', group: 'arrays', title: 'quicksort',
    output: '-20 -4 3 9 17 17 50 61 88 100 \n',
    source: String.raw`# Sorts by dividing: smaller numbers go to the left of one of them, and others to the right.
# Then the function calls itself for both parts.

${START}
        la      a0, values
        addi    a1, a0, 9 * 4           # the last one, not the place after it
        call    quicksort

        la      s0, values
        li      s1, 10
1:      lw      a0, 0(s0)
        li      a7, 1
        ecall
${SPACE}
        addi    s0, s0, 4
        addi    s1, s1, -1
        bnez    s1, 1b
${NEWLINE}
${EXIT}

# sort the signed words from address a0 to address a1
quicksort:
        bgeu    a0, a1, 4f              # one number or none is in order
        addi    sp, sp, -16
        sw      ra, 12(sp)
        sw      s0, 8(sp)
        sw      s1, 4(sp)
        lw      a2, 0(a1)               # divide by the last number
        mv      a3, a0                  # where the next smaller one goes
        mv      a4, a0
2:      lw      a5, 0(a4)
        bge     a5, a2, 3f
        lw      a6, 0(a3)               # smaller: exchange the two
        sw      a6, 0(a4)
        sw      a5, 0(a3)
        addi    a3, a3, 4
3:      addi    a4, a4, 4
        bltu    a4, a1, 2b
        lw      a6, 0(a3)               # put the dividing number between the parts
        sw      a6, 0(a1)
        sw      a2, 0(a3)
        addi    s0, a3, 4               # the right part, for later
        mv      s1, a1
        addi    a1, a3, -4
        call    quicksort               # the left part
        mv      a0, s0
        mv      a1, s1
        call    quicksort
        lw      s1, 4(sp)
        lw      s0, 8(sp)
        lw      ra, 12(sp)
        addi    sp, sp, 16
4:      ret

        .data
        .balign 4
values: .word   50, -4, 17, 88, 3, 61, -20, 17, 9, 100
`,
  },
  {
    id: 'copy', group: 'arrays', title: 'copy memory',
    output: 'Whole blocks go first, and the few bytes that are left over come at the end. This text has 103 of them.\n',
    source: String.raw`# Copies memory in blocks of 16 bytes, with four registers. Words follow, and then single bytes.

${START}
        la      a0, to
        la      a1, from
        la      a2, end
        sub     a2, a2, a1              # the length
        call    copy
        la      a0, to
        li      a7, 4
        ecall
${NEWLINE}
${EXIT}

# copy a2 bytes from a1 to a0. Both addresses are multiples of 4, and the places do not overlap
copy:
        li      a3, 16
1:      bltu    a2, a3, 2f
        lw      a4, 0(a1)
        lw      a5, 4(a1)
        lw      a6, 8(a1)
        lw      a7, 12(a1)
        sw      a4, 0(a0)
        sw      a5, 4(a0)
        sw      a6, 8(a0)
        sw      a7, 12(a0)
        addi    a1, a1, 16
        addi    a0, a0, 16
        addi    a2, a2, -16
        j       1b
2:      li      a3, 4
3:      bltu    a2, a3, 4f              # fewer than 4 bytes are left
        lw      a4, 0(a1)
        sw      a4, 0(a0)
        addi    a1, a1, 4
        addi    a0, a0, 4
        addi    a2, a2, -4
        j       3b
4:      beqz    a2, 5f
        lbu     a4, 0(a1)
        sb      a4, 0(a0)
        addi    a1, a1, 1
        addi    a0, a0, 1
        addi    a2, a2, -1
        j       4b
5:      ret

        .section .rodata
        .balign 4
from:   .ascii  "Whole blocks go first, and the few bytes that are left o"
        .ascii  "ver come at the end. This text has 103 of them."
end:

        .bss
        .balign 4
to:     .space  128
`,
  },
  {
    id: 'ones', group: 'bits and numbers', title: 'count the ones',
    output: '77\n',
    source: String.raw`# Counts the bits that are 1. All 32 are added up at once: first neighbours, then pairs,
# then groups of four. A multiplication adds the four bytes.

${START}
        la      a0, values
        li      a1, 8
        call    count_ones
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = number of ones in the a1 words at a0
count_ones:
        li      a2, 0
        li      t0, 0x55555555
        li      t1, 0x33333333
        li      t2, 0x0f0f0f0f
        li      t3, 0x01010101
1:      lw      a3, 0(a0)
        srli    a4, a3, 1
        and     a4, a4, t0
        sub     a3, a3, a4              # 16 counts from 0 to 2
        srli    a4, a3, 2
        and     a4, a4, t1
        and     a3, a3, t1
        add     a3, a3, a4              # 8 counts from 0 to 4
        srli    a4, a3, 4
        add     a3, a3, a4
        and     a3, a3, t2              # 4 counts from 0 to 8
        mul     a3, a3, t3              # their sum is in the highest byte
        srli    a3, a3, 24
        add     a2, a2, a3
        addi    a0, a0, 4
        addi    a1, a1, -1
        bnez    a1, 1b
        mv      a0, a2
        ret

        .data
        .balign 4
values: .word   0xff, -1, 0x0f0f0f0f, 1
        .word   0, 3, 0x80000001, 0x55555555
`,
  },
  {
    id: 'power', group: 'bits and numbers', title: 'power with a remainder',
    output: '445\n',
    source: String.raw`# Calculates 4 to the power of 13, divided by 497, and gives the remainder. Cryptography does
# this with huge numbers. Squaring again and again needs few steps: the bits of the exponent
# tell which squares to multiply.

${START}
        li      a0, 4
        li      a1, 13
        li      a2, 497
        call    power
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = remainder of a0 to the power of a1, divided by a2. a2 is 2 to 65536, so products fit
power:
        remu    a3, a0, a2              # a0, then its square, and so on
        li      a0, 1
1:      beqz    a1, 3f
        andi    a4, a1, 1
        beqz    a4, 2f
        mul     a0, a0, a3
        remu    a0, a0, a2
2:      mul     a3, a3, a3
        remu    a3, a3, a2
        srli    a1, a1, 1
        j       1b
3:      ret
`,
  },
  {
    id: 'root', group: 'bits and numbers', title: 'integer square root',
    output: '9\n65535\n',
    source: String.raw`# Finds the largest whole number whose square is not above the given one.
# It gets one bit of the result in each round, the highest first, and only adds and shifts.

${START}
        li      a0, 99
        call    root
        li      a7, 1
        ecall
${NEWLINE}
        li      a0, -1                  # the largest unsigned number
        call    root
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = square root of the unsigned number a0, rounded down
root:
        mv      a1, a0                  # what is left of the number
        li      a0, 0
        li      a2, 1 << 30             # the square of the bit to try
1:      add     a3, a0, a2
        srli    a0, a0, 1
        bltu    a1, a3, 2f              # too much: this bit is 0
        sub     a1, a1, a3
        add     a0, a0, a2
2:      srli    a2, a2, 2
        bnez    a2, 1b
        ret
`,
  },
  {
    id: 'factors', group: 'bits and numbers', title: 'prime factors',
    output: '2 3 3 5 3607 3803 \n',
    source: String.raw`# Splits a number into prime factors, by trying one divisor after the other.
# Once the quotient is smaller than the divisor, what is left is a prime number itself.

${START}
        li      s0, 1234567890
        li      s1, 2                   # the divisor
1:      remu    t0, s0, s1
        divu    t1, s0, s1
        bnez    t0, 2f
        mv      s0, t1                  # divided without a remainder
        mv      a0, s1
        call    show
        j       1b                      # the same factor may be there again
2:      addi    s1, s1, 1
        bgeu    t1, s1, 1b
        li      t0, 1
        beq     s0, t0, 3f
        mv      a0, s0                  # the last factor
        call    show
3:
${NEWLINE}
${EXIT}

show:
        li      a7, 36                  # print without a sign
        ecall
${SPACE}
        ret
`,
  },
  {
    id: 'multiply', group: 'bits and numbers', title: 'multiply without mul',
    output: '56088\n-42\n',
    source: String.raw`# The smallest RISC-V chips have no M extension. This multiplies as on paper, but with binary
# digits: for each 1 in one number, add the other one, shifted to that place.

${START}
        li      a0, 123
        li      a1, 456
        call    multiply
        li      a7, 1
        ecall
${NEWLINE}
        li      a0, 6
        li      a1, -7
        call    multiply
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = the lower 32 bits of a0 * a1, which are the same with and without a sign
multiply:
        mv      a2, a0
        li      a0, 0
1:      andi    a3, a1, 1
        beqz    a3, 2f
        add     a0, a0, a2
2:      slli    a2, a2, 1
        srli    a1, a1, 1
        bnez    a1, 1b                  # small numbers in a1 are fast
        ret
`,
  },
  {
    id: 'divide', group: 'bits and numbers', title: 'divide without divu',
    output: '142 6\n',
    source: String.raw`# Long division as on paper, for chips without the M extension. The bits of the number move to
# the remainder one by one. Wherever the divisor fits, the quotient gets a 1.

${START}
        li      a0, 1000
        li      a1, 7
        call    divide
        mv      s0, a1
        li      a7, 36
        ecall
${SPACE}
        mv      a0, s0
        li      a7, 36
        ecall
${NEWLINE}
${EXIT}

# a0 = quotient, a1 = remainder of a0 / a1, without a sign. a1 is 1 to 0x80000000
divide:
        li      a2, 0                   # the remainder
        li      a3, 32
1:      srli    a4, a0, 31              # the highest bit of the number
        slli    a2, a2, 1
        or      a2, a2, a4
        slli    a0, a0, 1               # makes room for a bit of the quotient
        bltu    a2, a1, 2f
        sub     a2, a2, a1
        addi    a0, a0, 1
2:      addi    a3, a3, -1
        bnez    a3, 1b
        mv      a1, a2
        ret
`,
  },
  {
    id: 'big', group: 'bits and numbers', title: 'a number of 128 bits',
    output: '295232799039604140847618609643520000000\n',
    source: String.raw`# Calculates 1 * 2 * 3 * ... * 34 in four words, the lowest first, and prints all 39 digits.
# There is no carry flag: a sum that is smaller than what was added has overflowed.

${START}
        li      s0, 34
1:      la      a0, number
        mv      a1, s0
        call    multiply
        addi    s0, s0, -1
        bnez    s0, 1b

        la      s1, end                 # digits go from the last to the first
2:      la      a0, number
        call    divide
        addi    a0, a0, '0'
        addi    s1, s1, -1
        sb      a0, 0(s1)
        bnez    a1, 2b                  # until nothing is left

        mv      a0, s1
        li      a7, 4
        ecall
${NEWLINE}
${EXIT}

# multiply the number at a0 by a1
multiply:
        li      a2, 4                   # words
        li      a3, 0                   # what goes over to the next word
1:      lw      a4, 0(a0)
        mul     a5, a4, a1
        mulhu   a6, a4, a1              # the upper half of the product
        add     a5, a5, a3
        sltu    a3, a5, a3              # the carry
        add     a3, a3, a6
        sw      a5, 0(a0)
        addi    a0, a0, 4
        addi    a2, a2, -1
        bnez    a2, 1b
        ret

# divide the number at a0 by 10. a0 = remainder, a1 = 0 if the number is now 0
divide:
        addi    a2, a0, 16
        li      a1, 0
        li      a3, 0                   # the remainder
        li      a6, 10
1:      addi    a2, a2, -2              # 16 bits at a time, so that divu is enough
        lhu     a4, 0(a2)
        slli    a3, a3, 16
        or      a4, a4, a3
        divu    a5, a4, a6
        remu    a3, a4, a6
        sh      a5, 0(a2)
        or      a1, a1, a5
        bne     a2, a0, 1b
        mv      a0, a3
        ret

        .data
        .balign 4
number: .word   1, 0, 0, 0
digits: .space  40
end:    .byte   0
`,
  },
  {
    id: 'crc', group: 'bits and numbers', title: 'CRC-32',
    output: '0x317f05ed\n',
    source: String.raw`# Computes the checksum of ZIP files, PNG pictures and network packets, one bit at a time.

${START}
        la      a0, text
        li      a1, 32
        call    crc
        li      a7, 34
        ecall
${NEWLINE}
${EXIT}

# a0 = CRC-32 of the a1 bytes at a0, a multiple of 4 and at least 4
crc:
        add     a1, a0, a1              # end
        li      a2, -1
        li      a5, 0xedb88320
1:      lbu     a3, 0(a0)
        addi    a0, a0, 1
        xor     a2, a2, a3
        li      a4, 8
2:      andi    a3, a2, 1               # the bit that falls out
        neg     a3, a3                  # as a mask
        and     a3, a3, a5
        srli    a2, a2, 1
        xor     a2, a2, a3
        addi    a4, a4, -1
        bnez    a4, 2b
        bne     a0, a1, 1b
        not     a0, a2
        ret

        .data
        .balign 4
text:   .ascii  "Was this text damaged? Find out."
`,
  },
  {
    id: 'list', group: 'structures', title: 'linked list',
    output: '9 5 1 4 1 3 \n3 1 4 1 5 9 \n',
    source: String.raw`# A list in which each entry has a value and the address of the next entry. New entries go to
# the front. Then the list is turned around, by changing only the addresses.

        .equ    NEXT, 0
        .equ    VALUE, 4
        .equ    SIZE, 8

${START}
        li      s0, 0                   # the first entry: none yet
        la      s1, values
        la      s2, entries
        li      s3, 6
1:      lw      t0, 0(s1)
        sw      t0, VALUE(s2)
        sw      s0, NEXT(s2)            # the old first entry comes after the new one
        mv      s0, s2
        addi    s1, s1, 4
        addi    s2, s2, SIZE
        addi    s3, s3, -1
        bnez    s3, 1b

        mv      a0, s0
        call    show
        mv      a0, s0
        call    reverse
        call    show
${EXIT}

# a0 = the first entry of the list that begins at a0, after turning it around
reverse:
        li      a1, 0                   # the part that is done
1:      beqz    a0, 2f
        lw      a2, NEXT(a0)
        sw      a1, NEXT(a0)            # point back
        mv      a1, a0
        mv      a0, a2
        j       1b
2:      mv      a0, a1
        ret

# print the list that begins at a0
show:
        mv      t0, a0
1:      beqz    t0, 2f
        lw      a0, VALUE(t0)
        li      a7, 1
        ecall
${SPACE}
        lw      t0, NEXT(t0)
        j       1b
2:
${NEWLINE}
        ret

        .data
        .balign 4
values: .word   3, 1, 4, 1, 5, 9

        .bss
        .balign 4
entries: .space 6 * SIZE
`,
  },
  {
    id: 'brackets', group: 'structures', title: 'stack: matching brackets',
    output: '{[()]}() yes\n([)] no\n(( no\n) no\na[i] = (b + c) * 2 yes\n',
    source: String.raw`# Checks whether each bracket is closed by the right one. An opening bracket puts the character
# that must close it on a stack. A closing one has to be what is on top.

${START}
        la      s0, texts
1:      lw      s1, 0(s0)
        beqz    s1, 2f
        addi    s0, s0, 4
        mv      a0, s1
        li      a7, 4
        ecall
        mv      a0, s1
        call    check
        slli    a0, a0, 2               # 0 or 4: picks an answer
        la      t0, answers
        add     t0, t0, a0
        lw      a0, 0(t0)
        li      a7, 4
        ecall
        j       1b
2:
${EXIT}

# a0 = 1 if the brackets in the string at a0 match, else 0. At most 64 may be open
check:
        la      a1, stack
        mv      a2, a1                  # one after the top
        addi    a3, a1, 64              # the end
1:      lbu     a4, 0(a0)
        addi    a0, a0, 1
        beqz    a4, 5f
        li      a5, '('
        beq     a4, a5, 2f
        li      a5, '['
        beq     a4, a5, 3f
        li      a5, '{'
        beq     a4, a5, 3f
        li      a5, ')'
        beq     a4, a5, 4f
        li      a5, ']'
        beq     a4, a5, 4f
        li      a5, '}'
        beq     a4, a5, 4f
        j       1b                      # any other character
2:      addi    a4, a4, -1              # '(' and ')' are neighbours; the others have one between
3:      addi    a4, a4, 2
        beq     a2, a3, 6f              # the stack is full
        sb      a4, 0(a2)               # push
        addi    a2, a2, 1
        j       1b
4:      beq     a2, a1, 6f              # nothing is open
        addi    a2, a2, -1
        lbu     a5, 0(a2)               # pop
        beq     a5, a4, 1b
        j       6f
5:      sub     a0, a2, a1
        seqz    a0, a0                  # at the end, nothing may be open
        ret
6:      li      a0, 0
        ret

        .section .rodata
good:   .asciz  "{[()]}()"
cross:  .asciz  "([)]"
open:   .asciz  "(("
close:  .asciz  ")"
code:   .asciz  "a[i] = (b + c) * 2"
no:     .asciz  " no\n"
yes:    .asciz  " yes\n"

        .data
        .balign 4
texts:  .word   good, cross, open, close, code, 0
answers: .word  no, yes

        .bss
stack:  .space  64
`,
  },
  {
    id: 'ring', group: 'structures', title: 'ring buffer',
    output: 'full at 5\n1 2 \n3 4 6 7 \nempty\n',
    source: String.raw`# A queue in a fixed piece of memory: what goes in first comes out first. Drivers use it for
# input that arrives faster than the program takes it. Two counters only go up, and their
# lowest bits give the place in the buffer. So its size must be a power of two.

        .equ    SIZE, 4

${START}
        li      s0, 1
1:      mv      a0, s0                  # put 1, 2, 3 ... until it is full
        call    put
        beqz    a0, 2f
        addi    s0, s0, 1
        j       1b
2:      la      a0, full
        li      a7, 4
        ecall
        mv      a0, s0
        li      a7, 1
        ecall
${NEWLINE}

        li      s1, 2                   # take two
        call    show
        li      a0, 6                   # so there is room for two more
        call    put
        li      a0, 7
        call    put
        li      s1, 4
        call    show
        call    get
        bnez    a1, 3f
        la      a0, empty
        li      a7, 4
        ecall
3:
${EXIT}

# take s1 numbers and print them
show:
        addi    sp, sp, -16
        sw      ra, 12(sp)
1:      call    get
        li      a7, 1
        ecall
${SPACE}
        addi    s1, s1, -1
        bnez    s1, 1b
${NEWLINE}
        lw      ra, 12(sp)
        addi    sp, sp, 16
        ret

# put a0 into the queue. a0 = 1, or 0 if it is full
put:
        la      a1, queue
        lw      a2, 0(a1)               # how many went in
        lw      a3, 4(a1)               # how many came out
        sub     a4, a2, a3              # how many are there
        li      a5, SIZE
        beq     a4, a5, 1f
        andi    a4, a2, SIZE - 1        # the place
        slli    a4, a4, 2
        add     a4, a4, a1
        sw      a0, 8(a4)
        addi    a2, a2, 1
        sw      a2, 0(a1)
        li      a0, 1
        ret
1:      li      a0, 0
        ret

# a0 = the oldest number, a1 = 1. If the queue is empty, a1 = 0
get:
        la      a2, queue
        lw      a3, 0(a2)
        lw      a4, 4(a2)
        li      a1, 0
        beq     a3, a4, 1f
        andi    a5, a4, SIZE - 1
        slli    a5, a5, 2
        add     a5, a5, a2
        lw      a0, 8(a5)
        addi    a4, a4, 1
        sw      a4, 4(a2)
        li      a1, 1
1:      ret

        .section .rodata
full:   .asciz  "full at "
empty:  .asciz  "empty\n"

        .bss
        .balign 4
queue:  .space  8 + 4 * SIZE            # both counters, then the numbers
`,
  },
  {
    id: 'hash', group: 'structures', title: 'hash table',
    output: 'tea 3\nmilk 2\nbeer 0\n',
    source: String.raw`# Counts words in a table that finds them without a search. The letters of a word give a number,
# the hash, and that gives its place. If another word is there, the next place is tried.

        .equ    PLACES, 8               # a power of two, and more than there are words

${START}
        la      s0, words
1:      lw      a0, 0(s0)               # count each word
        beqz    a0, 2f
        addi    s0, s0, 4
        call    place
        lw      t0, 4(a0)
        addi    t0, t0, 1
        sw      t0, 4(a0)
        j       1b

2:      la      s0, questions
3:      lw      s1, 0(s0)               # print how often these were there
        beqz    s1, 4f
        addi    s0, s0, 4
        mv      a0, s1
        li      a7, 4
        ecall
${SPACE}
        mv      a0, s1
        call    place
        lw      a0, 4(a0)
        li      a7, 1
        ecall
${NEWLINE}
        j       3b
4:
${EXIT}

# a0 = address of the place of the word at a0: its address, then its count. New words get a place
place:
        mv      a1, a0
        li      a2, 0                   # the hash
1:      lbu     a3, 0(a1)
        beqz    a3, 2f
        slli    a4, a2, 5
        sub     a2, a4, a2              # times 31
        add     a2, a2, a3              # plus the letter
        addi    a1, a1, 1
        j       1b
2:      la      a6, table
3:      andi    a2, a2, PLACES - 1
        slli    a3, a2, 3
        add     a3, a3, a6
        lw      a1, 0(a3)
        beqz    a1, 6f                  # free
        mv      a7, a0
4:      lbu     a4, 0(a7)               # is it the same word?
        lbu     a5, 0(a1)
        bne     a4, a5, 5f
        addi    a7, a7, 1
        addi    a1, a1, 1
        bnez    a4, 4b
        j       7f
5:      addi    a2, a2, 1               # another one: try the next place
        j       3b
6:      sw      a0, 0(a3)
7:      mv      a0, a3
        ret

        .section .rodata
tea:    .asciz  "tea"
milk:   .asciz  "milk"
coffee: .asciz  "coffee"
water:  .asciz  "water"
beer:   .asciz  "beer"

        .data
        .balign 4
words:  .word   tea, milk, coffee, tea, water, milk, tea, 0
questions: .word tea, milk, beer, 0

        .bss
        .balign 4
table:  .space  8 * PLACES
`,
  },
  {
    id: 'length-zb', group: 'Zb', title: 'length of a string',
    output: '68\n',
    source: String.raw`# Looks at four characters at a time. orc.b (Zbb) turns each byte into 0 or 0xff, so a word
# without a 0 becomes -1. It takes 109 instructions, and the plain recipe 221.

${START}
        la      a0, text
        call    length
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = length of the string at a0
length:
        andi    a1, a0, -4              # the word with the first character
        lw      a2, 0(a1)
        li      a3, -1
        slli    a4, a0, 3               # sll takes only the lowest 5 bits of this
        sll     a4, a3, a4
        orn     a2, a2, a4              # bytes before the string do not count as 0
1:      orc.b   a2, a2
        bne     a2, a3, 2f
        addi    a1, a1, 4
        lw      a2, 0(a1)               # this never reads beyond the word with the 0
        j       1b
2:      not     a2, a2
        ctz     a2, a2                  # the first 0: 0, 8, 16 or 24
        srli    a2, a2, 3
        add     a1, a1, a2
        sub     a0, a1, a0
        ret

        .section .rodata
text:   .asciz  "How long is a piece of string? As long as it takes to find the zero."
`,
  },
  {
    id: 'to-number-zb', group: 'Zb', title: 'text to number',
    output: '-2468\n',
    source: String.raw`# sh2add and sh1add (Zba) are made for addresses, but they also multiply by 10.
# It takes 62 instructions, and the plain recipe 70.

${START}
        la      a0, text
        call    to_number
        slli    a0, a0, 1
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = the number at the start of the string at a0
to_number:
        mv      a1, a0
        li      a0, 0
        li      a3, ' '
        li      a4, '-'
        li      a5, 10
1:      lbu     a2, 0(a1)
        addi    a1, a1, 1
        beq     a2, a3, 1b
        sub     a4, a2, a4              # remember the sign: 0 means negative
        bnez    a4, 3f
2:      lbu     a2, 0(a1)
        addi    a1, a1, 1
3:      addi    a2, a2, -'0'
        bgeu    a2, a5, 4f              # unsigned, so this is also true below '0'
        sh2add  a0, a0, a0              # times 5
        sh1add  a0, a0, a2              # times 2, plus the digit
        j       2b
4:      bnez    a4, 5f
        neg     a0, a0
5:      ret

        .section .rodata
text:   .asciz  "  -1234 apples"
`,
  },
  {
    id: 'min-max-zb', group: 'Zb', title: 'smallest and largest number',
    output: '-90 1200\n',
    source: String.raw`# min and max (Zbb) take the place of branches, which are slow when the CPU cannot guess them.
# It takes 104 instructions, and the plain recipe 109.

${START}
        la      a0, values
        li      a1, 16
        call    min_max
        mv      s0, a1
        li      a7, 1
        ecall
${SPACE}
        mv      a0, s0
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = smallest, a1 = largest of the a1 signed words at a0. There is at least one
min_max:
        sh2add  a1, a1, a0              # the end
        lw      a2, 0(a0)               # the smallest so far
        mv      a3, a2                  # the largest
1:      lw      a4, 0(a0)
        addi    a0, a0, 4
        min     a2, a2, a4
        max     a3, a3, a4
        bne     a0, a1, 1b
        mv      a0, a2
        mv      a1, a3
        ret

        .data
        .balign 4
values: .word   17, -3, 250, 42, -90, 8, 1200, 5
        .word   77, -12, 0, 640, 33, -41, 19, 300
`,
  },
  {
    id: 'binary-search-zb', group: 'Zb', title: 'binary search',
    output: '5\n-1\n',
    source: String.raw`# sh2add (Zba) gives the address of an array element in one step.
# It takes 99 instructions, and the plain recipe 107.

${START}
        la      a0, sorted
        li      a1, 9
        li      a2, 21
        call    search
        li      a7, 1
        ecall
${NEWLINE}
        la      a0, sorted
        li      a1, 9
        li      a2, 22
        call    search
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = index of a2 among the a1 sorted signed words at a0, or -1
search:
        li      a3, 0                   # it is at a3 or later, and before a1
1:      bgeu    a3, a1, 3f              # nothing is left
        add     a4, a3, a1
        srli    a4, a4, 1               # the middle
        sh2add  a5, a4, a0
        lw      a5, 0(a5)
        beq     a5, a2, 4f
        bgt     a5, a2, 2f
        addi    a3, a4, 1               # too small: go on after the middle
        j       1b
2:      mv      a1, a4                  # too large: end before it
        j       1b
3:      li      a4, -1
4:      mv      a0, a4
        ret

        .data
        .balign 4
sorted: .word   2, 3, 5, 8, 13, 21, 34, 55, 89
`,
  },
  {
    id: 'ones-zb', group: 'Zb', title: 'count the ones',
    output: '77\n',
    source: String.raw`# cpop (Zbb) counts the ones of a word.
# It takes 62 instructions, and the plain recipe 158.

${START}
        la      a0, values
        li      a1, 8
        call    count_ones
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = number of ones in the a1 words at a0
count_ones:
        li      a2, 0
1:      lw      a3, 0(a0)
        cpop    a3, a3
        add     a2, a2, a3
        addi    a0, a0, 4
        addi    a1, a1, -1
        bnez    a1, 1b
        mv      a0, a2
        ret

        .data
        .balign 4
values: .word   0xff, -1, 0x0f0f0f0f, 1
        .word   0, 3, 0x80000001, 0x55555555
`,
  },
  {
    id: 'root-zb', group: 'Zb', title: 'integer square root',
    output: '9\n65535\n',
    source: String.raw`# clz (Zbb) finds the highest 1, so small numbers need fewer rounds. bset (Zbs) sets the first bit.
# It takes 168 instructions, and the plain recipe 220.

${START}
        li      a0, 99
        call    root
        li      a7, 1
        ecall
${NEWLINE}
        li      a0, -1                  # the largest unsigned number
        call    root
        li      a7, 1
        ecall
${NEWLINE}
${EXIT}

# a0 = square root of the unsigned number a0, rounded down
root:
        mv      a1, a0                  # what is left of the number
        clz     a2, a0
        li      a3, 31
        sub     a2, a3, a2              # the place of the highest 1
        andi    a2, a2, -2              # squares have their 1 at an even place
        bset    a2, zero, a2            # the square of the bit to try
        li      a0, 0
1:      add     a3, a0, a2
        srli    a0, a0, 1
        bltu    a1, a3, 2f              # too much: this bit is 0
        sub     a1, a1, a3
        add     a0, a0, a2
2:      srli    a2, a2, 2
        bnez    a2, 1b
        ret
`,
  },
  {
    id: 'crc-zb', group: 'Zb', title: 'CRC-32',
    output: '0x317f05ed\n',
    source: String.raw`# Two multiplications without carries (Zbc) divide 32 bits at once: by the inverse, and back.
# It takes 67 instructions, and the plain recipe 1969.

${START}
        la      a0, text
        li      a1, 32
        call    crc
        li      a7, 34
        ecall
${NEWLINE}
${EXIT}

# a0 = CRC-32 of the a1 bytes at a0, a multiple of 4 and at least 4
crc:
        add     a1, a0, a1              # end
        li      a2, -1
        li      a4, 0xf7011641          # the inverse of the next number
        li      a5, 0xedb88320
1:      lw      a3, 0(a0)
        addi    a0, a0, 4
        xor     a2, a2, a3
        clmul   a2, a2, a4
        clmulr  a2, a2, a5
        bne     a0, a1, 1b
        not     a0, a2
        ret

        .data
        .balign 4
text:   .ascii  "Was this text damaged? Find out."
`,
  },
]

export const cookbook: Example[] = RECIPES.map(({ id, group, title, output, source }) => ({
  id: `cookbook-${id}`, title: group === 'Zb' ? `Zb: ${title}` : title[0].toUpperCase() + title.slice(1), group: `Cookbook: ${group}`, output, source,
}))
