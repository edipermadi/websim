import type { Example } from '../examples'

/** Small tasks, each a whole program to learn from. Some are there twice, without and with vectors; the comment has both numbers of instructions. */
const RECIPES: { id: string; group: string; title: string; output: string; source: string }[] = [
  {
    id: 'length', group: 'text', title: 'length of a string',
    output: '68\n',
    source: String.raw`// Counts the characters before the 0 at the end, one by one.

        .global _start
_start:
        ldr     x0, =text
        bl      length
        svc     #2
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = length of the string at x0
length:
        mov     x1, x0
1:      ldrb    w2, [x1], #1            // load a byte, then move on
        cbnz    w2, 1b
        sub     x0, x1, x0              // this includes the 0
        sub     x0, x0, #1
        ret

        .section .rodata
text:   .asciz  "How long is a piece of string? As long as it takes to find the zero."
`,
  },
  {
    id: 'compare', group: 'text', title: 'compare two strings',
    output: 'apple < apricot\npear = pear\nplum > plug\nice < iceberg\n',
    source: String.raw`// Finds out which of two strings comes first in a dictionary.
// ccmp joins two conditions, so the loop needs only one branch.

        .global _start
_start:
        ldr     x19, =pairs
next:
        ldp     x20, x21, [x19], #16    // two strings
        cbz     x20, done
        mov     x0, x20
        svc     #3
        mov     x0, #' '
        svc     #1
        mov     x0, x20
        mov     x1, x21
        bl      compare
        ldr     x1, =signs + 1          // -1, 0 or 1 picks a sign
        ldrb    w0, [x1, x0]
        svc     #1
        mov     x0, #' '
        svc     #1
        mov     x0, x21
        svc     #3
        mov     x0, #'\n'
        svc     #1
        b       next
done:
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = -1, 0 or 1 if the string at x0 comes before, is equal to, or comes after that at x1
compare:
1:      ldrb    w2, [x0], #1
        ldrb    w3, [x1], #1
        cmp     w2, w3
        ccmp    w2, #0, #4, eq          // equal so far: is this the end? Otherwise stop
        b.ne    1b
        cmp     w2, w3
        cset    x0, hi                  // 1 if higher, else 0
        csinv   x0, x0, xzr, hs         // -1 if lower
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
        .balign 8
pairs:  .xword  apple, apricot, pear, pear, plum, plug, ice, berg, 0, 0
`,
  },
  {
    id: 'find', group: 'text', title: 'find a word in a text',
    output: '14\n-1\n',
    source: String.raw`// Looks for one string inside another, and prints where it begins. -1 means: not there.

        .global _start
_start:
        ldr     x0, =text
        ldr     x1, =hay
        bl      find
        svc     #2
        mov     x0, #'\n'
        svc     #1
        ldr     x0, =text
        ldr     x1, =straw
        bl      find
        svc     #2
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = position of the string at x1 in the string at x0, or -1
find:
        mov     x2, x0                  // try here first
1:      mov     x3, x2
        mov     x4, x1
2:      ldrb    w5, [x4], #1            // next character of the word
        cbz     w5, 3f                  // none left: all were equal
        ldrb    w6, [x3], #1
        cmp     w5, w6
        b.eq    2b
        cbz     w6, 4f                  // the text is over, so the word cannot fit
        add     x2, x2, #1              // try one place further on
        b       1b
3:      sub     x0, x2, x0
        ret
4:      mov     x0, #-1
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
    source: String.raw`// Counts words. A word begins where a character follows a space, or the start of the text.
// No branch depends on the text, except the one at its end.

        .global _start
_start:
        ldr     x0, =text
        bl      words
        svc     #2
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = number of words in the string at x0
words:
        mov     x1, #0                  // words so far
        mov     w3, #0                  // 1 while inside a word
1:      ldrb    w2, [x0], #1
        cbz     w2, 2f
        cmp     w2, #' '
        cset    w4, ne                  // is this character part of a word?
        bic     w5, w4, w3              // yes, but the one before was not
        add     x1, x1, x5
        mov     w3, w4
        b       1b
2:      mov     x0, x1
        ret

        .section .rodata
text:   .asciz  "  one two   three four "
`,
  },
  {
    id: 'to-text', group: 'text', title: 'number to text',
    output: '18446744073709551615\n0\n',
    source: String.raw`// Turns a number into decimal digits. Dividing by 10 gives the last digit first,
// so the text grows from its end to its start.

        .global _start
_start:
        mov     x0, #-1                 // the largest unsigned number
        bl      show
        mov     x0, #0
        bl      show
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

show:
        stp     x29, x30, [sp, #-16]!
        ldr     x1, =buffer
        bl      to_text
        svc     #3
        mov     x0, #'\n'
        svc     #1
        ldp     x29, x30, [sp], #16
        ret

// x0 = address of the digits of the unsigned number x0. x1 is a buffer of 21 bytes
to_text:
        add     x1, x1, #20
        strb    wzr, [x1]               // the 0 at the end
        mov     x2, #10
1:      udiv    x3, x0, x2
        msub    x4, x3, x2, x0          // the remainder is the digit
        add     w4, w4, #'0'
        strb    w4, [x1, #-1]!
        mov     x0, x3
        cbnz    x0, 1b
        mov     x0, x1
        ret

        .bss
buffer: .space  21
`,
  },
  {
    id: 'to-number', group: 'text', title: 'text to number',
    output: '-2468\n',
    source: String.raw`// Reads a number from a text, and prints it doubled. It may have spaces and a sign in front,
// and ends at the first character that is not a digit.

        .global _start
_start:
        ldr     x0, =text
        bl      to_number
        lsl     x0, x0, #1
        svc     #2
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = the number at the start of the string at x0
to_number:
        mov     x1, x0
        mov     x0, #0
1:      ldrb    w2, [x1], #1
        cmp     w2, #' '
        b.eq    1b
        cmp     w2, #'-'
        cset    w3, eq                  // remember the sign
        b.ne    3f
2:      ldrb    w2, [x1], #1
3:      sub     w2, w2, #'0'
        cmp     w2, #9
        b.hi    4f                      // unsigned, so this is also true below '0'
        add     x0, x0, x0, lsl #2      // times 5
        add     x0, x2, x0, lsl #1      // times 2, plus the digit
        b       2b
4:      cmp     w3, #0
        cneg    x0, x0, ne
        ret

        .section .rodata
text:   .asciz  "  -1234 apples"
`,
  },
  {
    id: 'reverse', group: 'text', title: 'reverse a string',
    output: 'the quick brown fox jumps over the lazy dog, and then it runs back again\n',
    source: String.raw`// Turns a text around in place, with a pointer at each end.

        .global _start
_start:
        ldr     x0, =text
        mov     x1, #length
        bl      reverse
        ldr     x0, =text
        svc     #3
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// turn around the x1 bytes at x0
reverse:
        add     x1, x0, x1              // one past the last
1:      sub     x1, x1, #1
        cmp     x0, x1
        b.hs    2f                      // the pointers have met
        ldrb    w2, [x0]
        ldrb    w3, [x1]
        strb    w3, [x0], #1
        strb    w2, [x1]
        b       1b
2:      ret

        .data
text:   .ascii  "niaga kcab snur ti neht dna ,god yzal eht revo spmuj xof nworb kciuq eht"
        .equ    length, . - text
        .byte   0
`,
  },
  {
    id: 'letter', group: 'text', title: 'count a letter',
    output: '15\n',
    source: String.raw`// Counts how often a letter is in a text.

        .global _start
_start:
        ldr     x0, =text
        mov     x1, #length
        mov     w2, #'e'
        bl      count
        svc     #2
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = how often the byte w2 is among the x1 bytes at x0
count:
        mov     x3, #0
        cbz     x1, 2f
1:      ldrb    w4, [x0], #1
        cmp     w4, w2
        cinc    x3, x3, eq              // no branch
        subs    x1, x1, #1
        b.ne    1b
2:      mov     x0, x3
        ret

        .section .rodata
text:   .ascii  "How many times does the letter e appear her"
        .ascii  "e? There are more than you see at first."
        .equ    length, . - text
`,
  },
  {
    id: 'min-max', group: 'arrays', title: 'smallest and largest number',
    output: '-90 1200\n',
    source: String.raw`// Finds the smallest and the largest number of an array. csel takes the place of branches.

        .global _start
_start:
        ldr     x0, =values
        mov     x1, #16
        bl      min_max
        mov     x19, x1
        svc     #2
        mov     x0, #' '
        svc     #1
        mov     x0, x19
        svc     #2
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = smallest, x1 = largest of the x1 signed words at x0. There is at least one
min_max:
        ldr     w2, [x0]                // the smallest so far
        mov     w3, w2                  // the largest
1:      ldr     w4, [x0], #4
        cmp     w4, w2
        csel    w2, w4, w2, lt
        cmp     w4, w3
        csel    w3, w4, w3, gt
        subs    x1, x1, #1
        b.ne    1b
        sxtw    x0, w2
        sxtw    x1, w3
        ret

        .data
        .balign 16
values: .word   17, -3, 250, 42, -90, 8, 1200, 5
        .word   77, -12, 0, 640, 33, -41, 19, 300
`,
  },
  {
    id: 'binary-search', group: 'arrays', title: 'binary search',
    output: '5\n-1\n',
    source: String.raw`// Finds a number in a sorted array. Each step leaves out half of what remains,
// so a million numbers take 20 steps.

        .global _start
_start:
        ldr     x0, =sorted
        mov     x1, #9
        mov     x2, #21
        bl      search
        svc     #2
        mov     x0, #'\n'
        svc     #1
        ldr     x0, =sorted
        mov     x1, #9
        mov     x2, #22
        bl      search
        svc     #2
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = index of x2 among the x1 sorted doublewords at x0, or -1
search:
        mov     x3, #0                  // it is at x3 or later, and before x1
1:      cmp     x3, x1
        b.hs    2f                      // nothing is left
        add     x4, x3, x1
        lsr     x4, x4, #1              // the middle
        ldr     x5, [x0, x4, lsl #3]
        cmp     x5, x2
        b.eq    3f
        csinc   x3, x3, x4, gt          // too small: go on after the middle
        csel    x1, x4, x1, gt          // too large: end before it
        b       1b
2:      mov     x4, #-1
3:      mov     x0, x4
        ret

        .data
        .balign 8
sorted: .xword  2, 3, 5, 8, 13, 21, 34, 55, 89
`,
  },
  {
    id: 'insertion-sort', group: 'arrays', title: 'insertion sort',
    output: '-7 0 3 3 12 25 99 \n',
    source: String.raw`// Sorts like a player sorts cards: take the next one, and move larger ones aside for it.
// It is short, and fast for a few numbers or nearly sorted ones.

        .global _start
_start:
        ldr     x0, =values
        mov     x1, #7
        bl      sort

        ldr     x19, =values
        mov     x20, #7
1:      ldrsw   x0, [x19], #4
        svc     #2
        mov     x0, #' '
        svc     #1
        subs    x20, x20, #1
        b.ne    1b
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// sort the x1 signed words at x0
sort:
        mov     x2, #1                  // all before this one are in order
1:      cmp     x2, x1
        b.hs    4f
        ldr     w3, [x0, x2, lsl #2]    // the next card
        mov     x4, x2                  // the gap
2:      cbz     x4, 3f
        sub     x5, x4, #1
        ldr     w6, [x0, x5, lsl #2]
        cmp     w6, w3
        b.le    3f                      // not larger: here is its place
        str     w6, [x0, x4, lsl #2]    // move it into the gap
        mov     x4, x5
        b       2b
3:      str     w3, [x0, x4, lsl #2]
        add     x2, x2, #1
        b       1b
4:      ret

        .data
        .balign 4
values: .word   25, 3, -7, 99, 0, 12, 3
`,
  },
  {
    id: 'quicksort', group: 'arrays', title: 'quicksort',
    output: '-20 -4 3 9 17 17 50 61 88 100 \n',
    source: String.raw`// Sorts by dividing: smaller numbers go to the left of one of them, and others to the right.
// Then the function calls itself for both parts.

        .global _start
_start:
        ldr     x0, =values
        add     x1, x0, #9 * 8          // the last one, not the place after it
        bl      quicksort

        ldr     x19, =values
        mov     x20, #10
1:      ldr     x0, [x19], #8
        svc     #2
        mov     x0, #' '
        svc     #1
        subs    x20, x20, #1
        b.ne    1b
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// sort the signed doublewords from address x0 to address x1
quicksort:
        cmp     x0, x1
        b.hs    4f                      // one number or none is in order
        stp     x29, x30, [sp, #-32]!
        stp     x19, x20, [sp, #16]
        ldr     x2, [x1]                // divide by the last number
        mov     x3, x0                  // where the next smaller one goes
        mov     x4, x0
2:      ldr     x5, [x4]
        cmp     x5, x2
        b.ge    3f
        ldr     x6, [x3]                // smaller: exchange the two
        str     x6, [x4]
        str     x5, [x3], #8
3:      add     x4, x4, #8
        cmp     x4, x1
        b.lo    2b
        ldr     x6, [x3]                // put the dividing number between the parts
        str     x6, [x1]
        str     x2, [x3]
        add     x19, x3, #8             // the right part, for later
        mov     x20, x1
        sub     x1, x3, #8
        bl      quicksort               // the left part
        mov     x0, x19
        mov     x1, x20
        bl      quicksort
        ldp     x19, x20, [sp, #16]
        ldp     x29, x30, [sp], #32
4:      ret

        .data
        .balign 8
values: .xword  50, -4, 17, 88, 3, 61, -20, 17, 9, 100
`,
  },
  {
    id: 'copy', group: 'arrays', title: 'copy memory',
    output: 'Whole blocks go first, and the few bytes that are left over come at the end. This text has 103 of them.\n',
    source: String.raw`// Copies memory in blocks of 16 bytes, with pairs of registers. The bits of the
// remaining length tell which smaller pieces are left: 8, 4, 2 and 1 bytes.

        .global _start
_start:
        ldr     x0, =to
        ldr     x1, =from
        mov     x2, #length
        bl      copy
        ldr     x0, =to
        svc     #3
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// copy x2 bytes from x1 to x0. The two places must not overlap
copy:
        subs    x2, x2, #16
        b.lo    2f
1:      ldp     x3, x4, [x1], #16
        stp     x3, x4, [x0], #16
        subs    x2, x2, #16
        b.hs    1b
2:      tbz     x2, #3, 3f              // the lowest 4 bits still count what is left
        ldr     x3, [x1], #8
        str     x3, [x0], #8
3:      tbz     x2, #2, 4f
        ldr     w3, [x1], #4
        str     w3, [x0], #4
4:      tbz     x2, #1, 5f
        ldrh    w3, [x1], #2
        strh    w3, [x0], #2
5:      tbz     x2, #0, 6f
        ldrb    w3, [x1]
        strb    w3, [x0]
6:      ret

        .section .rodata
        .balign 16
from:   .ascii  "Whole blocks go first, and the few bytes that are left o"
        .ascii  "ver come at the end. This text has 103 of them."
        .equ    length, . - from

        .bss
        .balign 16
to:     .space  128
`,
  },
  {
    id: 'ones', group: 'bits and numbers', title: 'count the ones',
    output: '141\n',
    source: String.raw`// Counts the bits that are 1. All 64 are added up at once: first neighbours, then pairs,
// then groups of four. A multiplication adds the eight bytes.

        .global _start
_start:
        ldr     x0, =values
        mov     x1, #8
        bl      count_ones
        svc     #2
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = number of ones in the x1 doublewords at x0
count_ones:
        mov     x2, #0
        mov     x5, #0x0101010101010101
1:      ldr     x3, [x0], #8
        lsr     x4, x3, #1
        and     x4, x4, #0x5555555555555555
        sub     x3, x3, x4              // each 2 bits hold their number of ones
        and     x4, x3, #0x3333333333333333
        lsr     x3, x3, #2
        and     x3, x3, #0x3333333333333333
        add     x3, x3, x4              // each 4 bits
        add     x3, x3, x3, lsr #4
        and     x3, x3, #0x0f0f0f0f0f0f0f0f     // each byte
        mul     x3, x3, x5              // the highest byte becomes the sum of all
        add     x2, x2, x3, lsr #56
        subs    x1, x1, #1
        b.ne    1b
        mov     x0, x2
        ret

        .data
        .balign 16
values: .xword  0xff, -1, 0x0f0f0f0f0f0f0f0f, 1
        .xword  0, 3, 0x8000000000000001, 0x5555555555555555
`,
  },
  {
    id: 'power', group: 'bits and numbers', title: 'power with a remainder',
    output: '959082\n',
    source: String.raw`// Calculates 3^200 modulo 1000007. Squaring doubles the exponent, so 8 rounds are enough.
// Encryption with public keys works like this, with much larger numbers.

        .global _start
_start:
        mov     x0, #3
        mov     x1, #200
        ldr     x2, =1000007
        bl      power
        svc     #2
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = x0 to the power of x1, modulo x2. x0 and x2 are below 2^32
power:
        mov     x3, #1                  // the result so far
1:      tbz     x1, #0, 2f              // is this power of 2 part of the exponent?
        mul     x3, x3, x0
        udiv    x4, x3, x2
        msub    x3, x4, x2, x3          // the remainder
2:      mul     x0, x0, x0              // square
        udiv    x4, x0, x2
        msub    x0, x4, x2, x0
        lsr     x1, x1, #1
        cbnz    x1, 1b
        mov     x0, x3
        ret
`,
  },
  {
    id: 'root', group: 'bits and numbers', title: 'integer square root',
    output: '9\n1000\n4294967295\n',
    source: String.raw`// Finds the square root of whole numbers, rounded down, without floating point.
// It works like a long division: each round decides one bit of the result.

        .global _start
_start:
        mov     x0, #99
        bl      show
        ldr     x0, =1000000
        bl      show
        mov     x0, #-1                 // the largest unsigned number
        bl      show
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

show:
        stp     x29, x30, [sp, #-16]!
        bl      root
        svc     #2
        mov     x0, #'\n'
        svc     #1
        ldp     x29, x30, [sp], #16
        ret

// x0 = square root of the unsigned number x0, rounded down
root:
        mov     x1, #0                  // the result
        mov     x2, #0x4000000000000000 // the bit to decide, squared
1:      add     x3, x1, x2
        lsr     x1, x1, #1
        cmp     x0, x3
        b.lo    2f                      // too much: the bit is 0
        sub     x0, x0, x3
        add     x1, x1, x2
2:      lsr     x2, x2, #2
        cbnz    x2, 1b
        mov     x0, x1
        ret
`,
  },
  {
    id: 'factors', group: 'bits and numbers', title: 'prime factors',
    output: '2 3 3 5 3607 3803 \n',
    source: String.raw`// Splits a number into prime factors. It tries 2 and then odd numbers, up to the square root
// of what is left. What remains at the end is a prime number itself.

        .global _start
_start:
        ldr     x19, =1234567890
        mov     x20, #2                 // the factor to try
1:      mul     x1, x20, x20
        cmp     x1, x19
        b.hi    3f                      // no factor can follow
        udiv    x2, x19, x20
        msub    x3, x2, x20, x19
        cbnz    x3, 2f                  // a remainder: not a factor
        mov     x19, x2                 // divide, and try the same one again
        mov     x0, x20
        bl      show
        b       1b
2:      add     x20, x20, #1
        orr     x20, x20, #1            // 2, 3, 5, 7, 9 and so on
        b       1b
3:      cmp     x19, #1
        b.eq    4f
        mov     x0, x19
        bl      show
4:      mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

show:
        svc     #2
        mov     x0, #' '
        svc     #1
        ret
`,
  },
  {
    id: 'big', group: 'bits and numbers', title: 'a number of 128 bits',
    output: '147808829414345923316083210206383297601\n',
    source: String.raw`// Calculates 3^80 in two registers and prints it. It has 39 digits.
// A division of 128 bits by 10 takes three steps, each passing on its remainder.

        .global _start
_start:
        mov     x0, #1                  // lower half
        mov     x1, #0                  // upper half
        mov     x2, #3
        mov     x3, #80
1:      umulh   x4, x0, x2              // what goes over from the lower half
        mul     x0, x0, x2
        madd    x1, x1, x2, x4
        subs    x3, x3, #1
        b.ne    1b

        ldr     x19, =buffer + 40       // the digits come from last to first
        strb    wzr, [x19]
2:      bl      divide
        add     w2, w2, #'0'
        strb    w2, [x19, #-1]!
        orr     x3, x0, x1
        cbnz    x3, 2b
        mov     x0, x19
        svc     #3
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// divide x1:x0 by 10. x2 = remainder
divide:
        mov     x9, #10
        udiv    x3, x1, x9              // the upper half
        msub    x4, x3, x9, x1
        lsr     x5, x0, #32
        orr     x5, x5, x4, lsl #32     // its remainder, and the next 32 bits
        udiv    x6, x5, x9
        msub    x4, x6, x9, x5
        mov     w5, w0
        orr     x5, x5, x4, lsl #32     // and the last 32
        udiv    x7, x5, x9
        msub    x2, x7, x9, x5
        orr     x0, x7, x6, lsl #32
        mov     x1, x3
        ret

        .bss
buffer: .space  41
`,
  },
  {
    id: 'list', group: 'structures', title: 'linked list',
    output: '30 20 10 \n10 20 30 \n',
    source: String.raw`// Builds a list from its front, prints it, and turns it around.
// Each element has two doublewords: the address of the next one, and a value.

        .global _start
_start:
        mov     x0, #0                  // 0 means: no element
        ldr     x1, =elements
        mov     x2, #10
1:      str     x0, [x1]                // the old first one comes after the new one
        str     x2, [x1, #8]
        mov     x0, x1
        add     x1, x1, #16
        add     x2, x2, #10
        cmp     x2, #30
        b.ls    1b

        mov     x19, x0
        bl      show
        mov     x0, x19
        bl      turn
        bl      show
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// print the list whose first element is at x0
show:
        mov     x1, x0
1:      cbz     x1, 2f
        ldr     x0, [x1, #8]
        svc     #2
        mov     x0, #' '
        svc     #1
        ldr     x1, [x1]                // go to the next
        b       1b
2:      mov     x0, #'\n'
        svc     #1
        ret

// x0 = first element of the list at x0 after turning it around
turn:
        mov     x1, x0
        mov     x0, #0                  // the part that is done
1:      cbz     x1, 2f
        ldr     x2, [x1]                // remember the next
        str     x0, [x1]                // point backwards
        mov     x0, x1
        mov     x1, x2
        b       1b
2:      ret

        .bss
        .balign 8
elements: .space 3 * 16
`,
  },
  {
    id: 'brackets', group: 'structures', title: 'stack: matching brackets',
    output: '{[()]}() yes\n(] no\n((x) no\na[i] yes\n',
    source: String.raw`// Checks whether brackets match. Each opening one puts the closing one that must follow
// on a stack. The stack is an array of bytes, since sp only moves in steps of 16.

        .global _start
_start:
        ldr     x19, =texts
next:
        ldr     x20, [x19], #8
        cbz     x20, done
        mov     x0, x20
        svc     #3
        mov     x0, x20
        bl      match
        cmp     x0, #0
        ldr     x1, =yes
        ldr     x2, =no
        csel    x0, x1, x2, ne
        svc     #3
        b       next
done:
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = 1 if all brackets in the string at x0 match, else 0
match:
        ldr     x1, =stack
        mov     x2, x1                  // the next free place
1:      ldrb    w3, [x0], #1
        cbz     w3, 4f
        mov     w4, #')'
        cmp     w3, #'('
        b.eq    2f
        mov     w4, #']'
        cmp     w3, #'['
        b.eq    2f
        mov     w4, #'}'
        cmp     w3, #'{'
        b.eq    2f
        cmp     w3, #')'
        b.eq    5f
        cmp     w3, #']'
        b.eq    5f
        cmp     w3, #'}'
        b.ne    1b                      // no bracket at all
5:      cmp     x2, x1
        b.eq    3f                      // nothing is open
        ldrb    w4, [x2, #-1]!          // pop
        cmp     w4, w3
        b.eq    1b
3:      mov     x0, #0
        ret
2:      strb    w4, [x2], #1            // push
        b       1b
4:      cmp     x2, x1                  // is anything still open?
        cset    x0, eq
        ret

        .section .rodata
t1:     .asciz  "{[()]}()"
t2:     .asciz  "(]"
t3:     .asciz  "((x)"
t4:     .asciz  "a[i]"
yes:    .asciz  " yes\n"
no:     .asciz  " no\n"

        .data
        .balign 8
texts:  .xword  t1, t2, t3, t4, 0

        .bss
stack:  .space  64
`,
  },
  {
    id: 'ring', group: 'structures', title: 'ring buffer',
    output: '1 2 3 \n4 5 6 7 8 9 10 \n',
    source: String.raw`// A queue in an array of 8 places. What goes in first comes out first.
// Two counters only go up. Their lowest 3 bits are the place, so the end is next to the start.

        .global _start
_start:
        mov     x19, #1
1:      mov     x0, x19                 // put in 1, 2, 3 and so on until it is full
        bl      put
        cbz     x0, 2f
        add     x19, x19, #1
        b       1b
2:      mov     x20, #3
        bl      take                    // take three, which makes room for two more
        mov     x0, #9
        bl      put
        mov     x0, #10
        bl      put
        mov     x20, #100
        bl      take                    // take all
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// take out and print up to x20 numbers
take:
        stp     x29, x30, [sp, #-16]!
1:      bl      get
        cbz     x1, 2f
        svc     #2
        mov     x0, #' '
        svc     #1
        subs    x20, x20, #1
        b.ne    1b
2:      mov     x0, #'\n'
        svc     #1
        ldp     x29, x30, [sp], #16
        ret

// put x0 in the queue. x0 = 1, or 0 if it is full
put:
        ldr     x2, =queue
        ldp     x3, x4, [x2]            // how many went in, and how many came out
        sub     x5, x3, x4
        cmp     x5, #8
        b.eq    1f
        add     x6, x2, #16
        and     x7, x3, #7
        str     x0, [x6, x7, lsl #3]
        add     x3, x3, #1
        str     x3, [x2]
1:      cset    x0, ne
        ret

// x0 = the oldest number in the queue, x1 = 1. If it is empty, x1 = 0
get:
        ldr     x2, =queue
        ldp     x3, x4, [x2]
        cmp     x3, x4
        b.eq    1f
        add     x6, x2, #16
        and     x7, x4, #7
        ldr     x0, [x6, x7, lsl #3]
        add     x4, x4, #1
        str     x4, [x2, #8]
1:      cset    x1, ne
        ret

        .bss
        .balign 8
queue:  .space  16 + 8 * 8
`,
  },
  {
    id: 'hash', group: 'structures', title: 'hash table',
    output: 'alan 103\nken -1\nada 101\n',
    source: String.raw`// Finds numbers by name. A calculation with the letters tells where to look first,
// so it takes no longer with thousands of names. If the place is taken, the next one is tried.

        .global _start
_start:
        ldr     x19, =people
1:      ldp     x0, x20, [x19], #16     // put all in the table
        cbz     x0, 2f
        mov     x21, x0
        bl      slot
        stp     x21, x20, [x0]
        b       1b
2:      ldr     x0, =alan
        bl      show
        ldr     x0, =ken
        bl      show
        ldr     x0, =ada
        bl      show
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

show:
        stp     x29, x30, [sp, #-16]!
        svc     #3
        bl      slot
        ldp     x1, x2, [x0]
        mov     x0, #' '
        svc     #1
        cmp     x1, #0
        csinv   x0, x2, xzr, ne         // -1 if there is no such name
        svc     #2
        mov     x0, #'\n'
        svc     #1
        ldp     x29, x30, [sp], #16
        ret

// x0 = address of the slot with the name at x0, or of the free one where it belongs
slot:
        mov     x1, #0
        mov     x2, x0
1:      ldrb    w3, [x2], #1
        cbz     w3, 2f
        sub     x3, x3, x1
        add     x1, x3, x1, lsl #5      // hash = hash * 31 + letter
        b       1b
2:      ldr     x4, =table
3:      and     x1, x1, #15             // the table has 16 slots
        add     x5, x4, x1, lsl #4
        ldr     x6, [x5]
        cbz     x6, 5f                  // free
        mov     x7, x0
4:      ldrb    w8, [x7], #1            // is it the same name?
        ldrb    w9, [x6], #1
        cmp     w8, w9
        b.ne    6f
        cbnz    w8, 4b
5:      mov     x0, x5
        ret
6:      add     x1, x1, #1              // another one: try the next slot
        b       3b

        .section .rodata
ada:    .asciz  "ada"
grace:  .asciz  "grace"
alan:   .asciz  "alan"
linus:  .asciz  "linus"
ken:    .asciz  "ken"

        .data
        .balign 8
people: .xword  ada, 101, grace, 102, alan, 103, linus, 104, 0, 0

        .bss
        .balign 8
table:  .space  16 * 16                 // for each slot: address of the name, and number
`,
  },
  {
    id: 'length-neon', group: 'NEON', title: 'length of a string',
    output: '68\n',
    source: String.raw`// Looks for the 0 at the end in 16 characters at once.
// It takes 42 instructions, and the plain recipe 150.
// Each block starts at a multiple of 16, so it never reaches into the next page of memory,
// which the program may not be allowed to read.

        .global _start
_start:
        ldr     x0, =text
        bl      length
        svc     #2
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = length of the string at x0
length:
        and     x1, x0, #-16            // the block that the string starts in
        ldr     q0, [x1]
        cmeq    v0.16b, v0.16b, #0      // all ones where a 0 is
        shrn    v0.8b, v0.8h, #4        // 4 bits for each character, in 64 bits
        fmov    x2, d0
        lsl     x3, x0, #2
        lsr     x2, x2, x3              // drop what is before the string
        cbnz    x2, 2f
1:      ldr     q0, [x1, #16]!
        cmeq    v0.16b, v0.16b, #0
        shrn    v0.8b, v0.8h, #4
        fmov    x2, d0
        cbz     x2, 1b
        sub     x0, x1, x0              // characters before this block
        b       3f
2:      mov     x0, #0
3:      rbit    x2, x2
        clz     x2, x2                  // zeros below the first 1
        add     x0, x0, x2, lsr #2      // 4 for each character
        ret

        .section .rodata
text:   .asciz  "How long is a piece of string? As long as it takes to find the zero."
`,
  },
  {
    id: 'letter-neon', group: 'NEON', title: 'count a letter',
    output: '15\n',
    source: String.raw`// Compares 16 characters with the letter at once.
// It takes 73 instructions, and the plain recipe 429.

        .global _start
_start:
        ldr     x0, =text
        mov     x1, #length
        mov     w2, #'e'
        bl      count
        svc     #2
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = how often the byte w2 is among the x1 bytes at x0
count:
        mov     x3, #0
        dup     v1.16b, w2              // the letter in every lane
        subs    x1, x1, #16
        b.lo    2f
1:      ldr     q0, [x0], #16
        cmeq    v0.16b, v0.16b, v1.16b  // -1 where it is the same
        neg     v0.16b, v0.16b          // 1
        addv    b0, v0.16b
        fmov    w4, s0
        add     x3, x3, x4
        subs    x1, x1, #16
        b.hs    1b
2:      adds    x1, x1, #16             // the last few, one by one
        b.eq    4f
3:      ldrb    w4, [x0], #1
        cmp     w4, w2
        cinc    x3, x3, eq
        subs    x1, x1, #1
        b.ne    3b
4:      mov     x0, x3
        ret

        .section .rodata
text:   .ascii  "How many times does the letter e appear her"
        .ascii  "e? There are more than you see at first."
        .equ    length, . - text
`,
  },
  {
    id: 'reverse-neon', group: 'NEON', title: 'reverse a string',
    output: 'the quick brown fox jumps over the lazy dog, and then it runs back again\n',
    source: String.raw`// Exchanges 16 characters from each end at once.
// It takes 74 instructions, and the plain recipe 303.

        .global _start
_start:
        ldr     x0, =text
        mov     x1, #length
        bl      reverse
        ldr     x0, =text
        svc     #3
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// turn around the x1 bytes at x0
reverse:
        add     x1, x0, x1              // one past the last
1:      sub     x2, x1, x0
        cmp     x2, #32
        b.lo    2f                      // fewer than two blocks are left
        ldr     q0, [x0]
        ldr     q1, [x1, #-16]
        rev64   v0.16b, v0.16b          // turn around each half
        rev64   v1.16b, v1.16b
        ext     v0.16b, v0.16b, v0.16b, #8      // and exchange the halves
        ext     v1.16b, v1.16b, v1.16b, #8
        str     q1, [x0], #16
        str     q0, [x1, #-16]!
        b       1b
2:      sub     x1, x1, #1              // the middle, one by one
        cmp     x0, x1
        b.hs    3f
        ldrb    w2, [x0]
        ldrb    w3, [x1]
        strb    w3, [x0], #1
        strb    w2, [x1]
        b       2b
3:      ret

        .data
text:   .ascii  "niaga kcab snur ti neht dna ,god yzal eht revo spmuj xof nworb kciuq eht"
        .equ    length, . - text
        .byte   0
`,
  },
  {
    id: 'min-max-neon', group: 'NEON', title: 'smallest and largest number',
    output: '-90 1200\n',
    source: String.raw`// Keeps the smallest and largest number of each lane, and compares the lanes at the end.
// It takes 41 instructions, and the plain recipe 131.

        .global _start
_start:
        ldr     x0, =values
        mov     x1, #16
        bl      min_max
        mov     x19, x1
        svc     #2
        mov     x0, #' '
        svc     #1
        mov     x0, x19
        svc     #2
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = smallest, x1 = largest of the x1 signed words at x0. x1 is a multiple of 4, not 0
min_max:
        ldr     q1, [x0]                // the four smallest so far
        mov     v2.16b, v1.16b          // the four largest
1:      ldr     q0, [x0], #16
        smin    v1.4s, v1.4s, v0.4s
        smax    v2.4s, v2.4s, v0.4s
        subs    x1, x1, #4
        b.ne    1b
        sminv   s1, v1.4s               // the smallest of the four
        smaxv   s2, v2.4s
        smov    x0, v1.s[0]             // with its sign
        smov    x1, v2.s[0]
        ret

        .data
        .balign 16
values: .word   17, -3, 250, 42, -90, 8, 1200, 5
        .word   77, -12, 0, 640, 33, -41, 19, 300
`,
  },
  {
    id: 'copy-neon', group: 'NEON', title: 'copy memory',
    output: 'Whole blocks go first, and the few bytes that are left over come at the end. This text has 103 of them.\n',
    source: String.raw`// Copies 32 bytes at once. For the rest, it copies the last 32 bytes of all, even if
// some of them are already there. So no smaller pieces are needed.
// It takes 31 instructions, and the plain recipe 48.

        .global _start
_start:
        ldr     x0, =to
        ldr     x1, =from
        mov     x2, #length
        bl      copy
        ldr     x0, =to
        svc     #3
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// copy x2 bytes from x1 to x0, at least 32. The two places must not overlap
copy:
        add     x3, x0, x2              // the ends
        add     x4, x1, x2
1:      ldp     q0, q1, [x1], #32
        stp     q0, q1, [x0], #32
        subs    x2, x2, #32
        cmp     x2, #32
        b.hs    1b
        ldp     q0, q1, [x4, #-32]
        stp     q0, q1, [x3, #-32]
        ret

        .section .rodata
        .balign 16
from:   .ascii  "Whole blocks go first, and the few bytes that are left o"
        .ascii  "ver come at the end. This text has 103 of them."
        .equ    length, . - from

        .bss
        .balign 16
to:     .space  128
`,
  },
  {
    id: 'ones-neon', group: 'NEON', title: 'count the ones',
    output: '141\n',
    source: String.raw`// cnt counts the ones of 16 bytes at once.
// It takes 40 instructions, and the plain recipe 125.

        .global _start
_start:
        ldr     x0, =values
        mov     x1, #8
        bl      count_ones
        svc     #2
        mov     x0, #'\n'
        svc     #1
        mov     x0, #0
        mov     x8, #93                 // exit
        svc     #0

// x0 = number of ones in the x1 doublewords at x0. x1 is a multiple of 2, not 0
count_ones:
        mov     x2, #0
1:      ldr     q0, [x0], #16
        cnt     v0.16b, v0.16b
        addv    b0, v0.16b              // at most 128, so it fits in a byte
        fmov    w3, s0
        add     x2, x2, x3
        subs    x1, x1, #2
        b.ne    1b
        mov     x0, x2
        ret

        .data
        .balign 16
values: .xword  0xff, -1, 0x0f0f0f0f0f0f0f0f, 1
        .xword  0, 3, 0x8000000000000001, 0x5555555555555555
`,
  },
]

export const cookbook: Example[] = RECIPES.map(({ id, group, title, output, source }) => ({
  id: `cookbook-${id}`, title: group === 'NEON' ? `NEON: ${title}` : title[0].toUpperCase() + title.slice(1), group: `Cookbook: ${group}`, output, source,
}))
