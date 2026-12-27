import type { Example } from './examples'

/** Small tasks, each solved in pure Thumb-2 and in pure ARM code, the way that suits the instruction set. */
const RECIPES: { id: string; title: string; output: string; thumb: string; arm: string }[] = [
  {
    id: 'reverse', title: 'reverse a string',
    output: 'koob epicer\n',
    thumb: String.raw`@ Reverses a string in place, with a pointer at each end.
@ Thumb-2: a compare and a branch leave the loop.
        .cpu    cortex-m3
        .thumb

_start:
        ldr     r0, =text
        bl      length
        ldr     r1, =text       @ the first character
        adds    r2, r1, r0      @ one past the last
swap:
        subs    r2, #1
        cmp     r1, r2
        bhs     done            @ the pointers have met
        ldrb    r3, [r1]
        ldrb    r4, [r2]
        strb    r4, [r1], #1    @ store, then move forward
        strb    r3, [r2]
        b       swap
done:
        ldr     r0, =text
        svc     #3
        movs    r0, #'\n'
        svc     #1
        movs    r0, #0
        svc     #0

@ length(r0 = string): characters before the 0
length:
        mov     r1, r0
1:      ldrb    r2, [r1], #1
        cmp     r2, #0
        bne     1b
        subs    r0, r1, r0      @ this includes the 0
        subs    r0, #1
        bx      lr

        .data
text:   .asciz  "recipe book"
`,
    arm: String.raw`@ Reverses a string in place, with a pointer at each end.
@ ARM: the loop body is conditional, so there is one branch per round.
        .cpu    cortex-a15
        .arm

_start:
        ldr     r0, =text
        bl      length
        ldr     r1, =text       @ the first character
        add     r2, r1, r0      @ one past the last
swap:
        sub     r2, r2, #1
        cmp     r1, r2          @ lo: the pointers have not met
        ldrblo  r3, [r1]
        ldrblo  r4, [r2]
        strblo  r4, [r1], #1    @ store, then move forward
        strblo  r3, [r2]
        blo     swap

        ldr     r0, =text
        svc     #3
        mov     r0, #'\n'
        svc     #1
        mov     r0, #0
        svc     #0

@ length(r0 = string): characters before the 0
length:
        mov     r1, r0
1:      ldrb    r2, [r1], #1
        cmp     r2, #0
        bne     1b
        sub     r0, r1, r0      @ this includes the 0
        sub     r0, r0, #1
        bx      lr

        .data
text:   .asciz  "recipe book"
`,
  },
  {
    id: 'copy', title: 'copy a block of memory',
    output: 'Sixteen bytes at a time, then the rest.\n',
    thumb: String.raw`@ Copies memory: 16 bytes at a time with ldm and stm, then single bytes.
@ Watch the copy appear in the Memory tab.
        .cpu    cortex-m3
        .thumb

_start:
        ldr     r0, =copy
        ldr     r1, =text
        movs    r2, #(text_end - text)
        bl      copy_bytes
        ldr     r0, =copy
        svc     #3
        movs    r0, #'\n'
        svc     #1
        movs    r0, #0
        svc     #0

@ copy_bytes(r0 = to, r1 = from, r2 = number of bytes)
copy_bytes:
        push    {r4-r6, lr}
blocks:
        subs    r2, #16
        blo     rest            @ fewer than 16 were left
        ldmia   r1!, {r3-r6}    @ load four words and move on
        stmia   r0!, {r3-r6}
        b       blocks
rest:
        adds    r2, #16         @ undo the last subtraction
        beq     copied
1:      ldrb    r3, [r1], #1
        strb    r3, [r0], #1
        subs    r2, #1
        bne     1b
copied:
        pop     {r4-r6, pc}

        .data
text:   .asciz  "Sixteen bytes at a time, then the rest."
text_end:
        .bss
copy:   .space  64
`,
    arm: String.raw`@ Copies memory: 16 bytes at a time with ldm and stm, then single bytes.
@ ARM: even ldm, stm and subs can be conditional.
        .cpu    cortex-a15
        .arm

_start:
        ldr     r0, =copy
        ldr     r1, =text
        mov     r2, #(text_end - text)
        bl      copy_bytes
        ldr     r0, =copy
        svc     #3
        mov     r0, #'\n'
        svc     #1
        mov     r0, #0
        svc     #0

@ copy_bytes(r0 = to, r1 = from, r2 = number of bytes)
copy_bytes:
        push    {r4-r6, lr}
1:      subs    r2, r2, #16     @ hs: at least 16 were left
        ldmiahs r1!, {r3-r6}    @ load four words and move on
        stmiahs r0!, {r3-r6}
        bhs     1b
        adds    r2, r2, #16     @ undo the last subtraction
2:      ldrbne  r3, [r1], #1    @ ne: there are bytes left
        strbne  r3, [r0], #1
        subsne  r2, r2, #1
        bne     2b
        pop     {r4-r6, pc}

        .data
text:   .asciz  "Sixteen bytes at a time, then the rest."
text_end:
        .bss
copy:   .space  64
`,
  },
  {
    id: 'decimal', title: 'number to decimal text',
    output: '4000000000\n',
    thumb: String.raw`@ Writes an unsigned number in decimal. svc #2 would show this one as
@ negative. The last digit comes first, so the text is built backwards.
@ Thumb-2: udiv divides, and mls gives the remainder.
        .cpu    cortex-m3
        .thumb

_start:
        ldr     r0, =4000000000
        bl      to_text
        svc     #3
        movs    r0, #'\n'
        svc     #1
        movs    r0, #0
        svc     #0

@ to_text(r0 = number): address of the text
to_text:
        ldr     r1, =buffer_end
        movs    r2, #0
        strb    r2, [r1, #-1]!  @ the 0 that ends the text
        movs    r2, #10
1:      udiv    r3, r0, r2      @ r3 = number / 10
        mls     r0, r3, r2, r0  @ r0 = number - r3 * 10, the last digit
        adds    r0, #'0'
        strb    r0, [r1, #-1]!  @ move back, then store
        movs    r0, r3          @ go on with the quotient
        bne     1b
        mov     r0, r1
        bx      lr

        .bss
buffer: .space  12
buffer_end:
`,
    arm: String.raw`@ Writes an unsigned number in decimal. svc #2 would show this one as
@ negative. The last digit comes first, so the text is built backwards.
@ ARM: many ARM CPUs have no udiv. Multiplying by 2^35 / 10 and dropping
@ 35 bits does the same.
        .cpu    cortex-a15
        .arm

_start:
        ldr     r0, =4000000000
        bl      to_text
        svc     #3
        mov     r0, #'\n'
        svc     #1
        mov     r0, #0
        svc     #0

@ to_text(r0 = number): address of the text
to_text:
        ldr     r1, =buffer_end
        mov     r2, #0
        strb    r2, [r1, #-1]!  @ the 0 that ends the text
        ldr     r2, =0xcccccccd @ 2^35 / 10, rounded up
1:      umull   r12, r3, r0, r2 @ r3 = the upper 32 bits
        mov     r3, r3, lsr #3  @ r3 = number / 10
        add     r12, r3, r3, lsl #2     @ r12 = r3 * 5
        sub     r0, r0, r12, lsl #1     @ the last digit
        add     r0, r0, #'0'
        strb    r0, [r1, #-1]!  @ move back, then store
        movs    r0, r3          @ go on with the quotient
        bne     1b
        mov     r0, r1
        bx      lr

        .bss
buffer: .space  12
buffer_end:
`,
  },
  {
    id: 'hex', title: 'number to hex digits',
    output: 'cafe1234\n',
    thumb: String.raw`@ Prints a number in hex. Rotating brings each group of 4 bits down in turn.
@ Thumb-2: an IT block chooses between digits and letters.
        .cpu    cortex-m3
        .thumb

_start:
        ldr     r4, =0xcafe1234
        movs    r5, #8          @ digits
digit:
        ror     r4, r4, #28     @ the top 4 bits come to the bottom
        and     r0, r4, #15
        cmp     r0, #10
        ite     lo
        addlo   r0, r0, #'0'
        addhs   r0, r0, #('a' - 10)
        svc     #1
        subs    r5, #1
        bne     digit
        movs    r0, #'\n'
        svc     #1
        movs    r0, #0
        svc     #0
`,
    arm: String.raw`@ Prints a number in hex. Rotating brings each group of 4 bits down in turn.
@ ARM: the two additions carry their own conditions.
        .cpu    cortex-a15
        .arm

_start:
        ldr     r4, =0xcafe1234
        mov     r5, #8          @ digits
digit:
        mov     r4, r4, ror #28 @ the top 4 bits come to the bottom
        and     r0, r4, #15
        cmp     r0, #10
        addlo   r0, r0, #'0'
        addhs   r0, r0, #('a' - 10)
        svc     #1
        subs    r5, r5, #1
        bne     digit
        mov     r0, #'\n'
        svc     #1
        mov     r0, #0
        svc     #0
`,
  },
  {
    id: 'parse', title: 'text to number',
    output: '-234\n',
    thumb: String.raw`@ Reads a signed decimal number from text, then adds 1000 to it.
@ Thumb-2: r1 * 10 + digit takes two additions with shifts.
        .cpu    cortex-m3
        .thumb

_start:
        ldr     r0, =text
        bl      parse
        add     r0, r0, #1000
        svc     #2
        movs    r0, #'\n'
        svc     #1
        movs    r0, #0
        svc     #0

@ parse(r0 = text): the number
parse:
        movs    r1, #0          @ the number so far
        movs    r3, #0          @ 1 if there is a minus sign
        ldrb    r2, [r0], #1
        cmp     r2, #'-'
        itt     eq
        moveq   r3, #1
        ldrbeq  r2, [r0], #1    @ skip the sign
1:      subs    r2, #'0'
        cmp     r2, #9          @ below '0' wraps around to a large number
        bhi     2f              @ not a digit: the end
        add     r1, r1, r1, lsl #2      @ r1 * 5
        add     r1, r2, r1, lsl #1      @ digit + r1 * 10
        ldrb    r2, [r0], #1
        b       1b
2:      cmp     r3, #0
        ite     eq
        moveq   r0, r1
        rsbne   r0, r1, #0      @ 0 - r1
        bx      lr

        .section .rodata
text:   .asciz  "-1234"
`,
    arm: String.raw`@ Reads a signed decimal number from text, then adds 1000 to it.
@ ARM: one compare decides about the whole rest of the loop.
        .cpu    cortex-a15
        .arm

_start:
        ldr     r0, =text
        bl      parse
        add     r0, r0, #1000
        svc     #2
        mov     r0, #'\n'
        svc     #1
        mov     r0, #0
        svc     #0

@ parse(r0 = text): the number
parse:
        mov     r1, #0          @ the number so far
        mov     r3, #0          @ 1 if there is a minus sign
        ldrb    r2, [r0], #1
        cmp     r2, #'-'
        moveq   r3, #1
        ldrbeq  r2, [r0], #1    @ skip the sign
1:      sub     r2, r2, #'0'
        cmp     r2, #9          @ below '0' wraps around to a large number
        addls   r1, r1, r1, lsl #2      @ r1 * 5
        addls   r1, r2, r1, lsl #1      @ digit + r1 * 10
        ldrbls  r2, [r0], #1
        bls     1b
        cmp     r3, #0
        moveq   r0, r1
        rsbne   r0, r1, #0      @ 0 - r1
        bx      lr

        .section .rodata
text:   .asciz  "-1234"
`,
  },
  {
    id: 'clamp', title: 'absolute value and limits',
    output: '300 -10\n5 -5\n7 7\n999 100\n',
    thumb: String.raw`@ For each number: its absolute value, and the number limited to -10..100.
@ Thumb-2: cmp, then an IT block with one instruction.
        .cpu    cortex-m3
        .thumb

_start:
        ldr     r4, =numbers
        movs    r5, #4
each:
        ldr     r0, [r4]
        cmp     r0, #0
        it      lt
        rsblt   r0, r0, #0      @ negative: 0 - r0
        svc     #2
        movs    r0, #' '
        svc     #1

        ldr     r0, [r4], #4
        cmp     r0, #100
        it      gt
        movgt   r0, #100
        cmn     r0, #10         @ compares with -10
        it      lt
        mvnlt   r0, #9          @ not 9 is -10
        svc     #2
        movs    r0, #'\n'
        svc     #1
        subs    r5, #1
        bne     each
        movs    r0, #0
        svc     #0

        .section .rodata
        .align  2
numbers:
        .word   -300, -5, 7, 999
`,
    arm: String.raw`@ For each number: its absolute value, and the number limited to -10..100.
@ ARM: a compare and a conditional instruction, with nothing in between.
        .cpu    cortex-a15
        .arm

_start:
        ldr     r4, =numbers
        mov     r5, #4
each:
        ldr     r0, [r4]
        cmp     r0, #0
        rsblt   r0, r0, #0      @ negative: 0 - r0
        svc     #2
        mov     r0, #' '
        svc     #1

        ldr     r0, [r4], #4
        cmp     r0, #100
        movgt   r0, #100
        cmn     r0, #10         @ compares with -10
        mvnlt   r0, #9          @ not 9 is -10
        svc     #2
        mov     r0, #'\n'
        svc     #1
        subs    r5, r5, #1
        bne     each
        mov     r0, #0
        svc     #0

        .section .rodata
        .align  2
numbers:
        .word   -300, -5, 7, 999
`,
  },
  {
    id: 'divide', title: 'division with remainder',
    output: '142 remainder 6\n',
    thumb: String.raw`@ 1000 / 7, with the remainder.
@ Thumb-2: udiv, then mls multiplies the result back and subtracts it.
        .cpu    cortex-m3
        .thumb

_start:
        mov     r0, #1000
        movs    r1, #7
        bl      divide
        mov     r4, r1
        svc     #2
        ldr     r0, =label
        svc     #3
        mov     r0, r4
        svc     #2
        movs    r0, #'\n'
        svc     #1
        movs    r0, #0
        svc     #0

@ divide(r0, r1): r0 = quotient, r1 = remainder
divide:
        udiv    r2, r0, r1
        mls     r1, r2, r1, r0  @ r0 - r2 * r1
        mov     r0, r2
        bx      lr

        .section .rodata
label:  .asciz  " remainder "
`,
    arm: String.raw`@ 1000 / 7, with the remainder, on a CPU that has no divide instruction.
@ This is long division in binary. ARM: cmp and sub shift the divisor by
@ a register, which Thumb-2 cannot do in one instruction.
        .cpu    cortex-a15
        .arm

_start:
        mov     r0, #1000
        mov     r1, #7
        bl      divide
        mov     r4, r1
        svc     #2
        ldr     r0, =label
        svc     #3
        mov     r0, r4
        svc     #2
        mov     r0, #'\n'
        svc     #1
        mov     r0, #0
        svc     #0

@ divide(r0, r1): r0 = quotient, r1 = remainder
divide:
        clz     r2, r1
        clz     r3, r0
        subs    r2, r2, r3      @ how far to shift so that the top bits line up
        mov     r3, #0          @ the quotient; the flags stay
        blt     2f              @ the divisor is larger
1:      cmp     r0, r1, lsl r2  @ carry set: it fits
        subhs   r0, r0, r1, lsl r2
        adc     r3, r3, r3      @ double the quotient and add the carry
        subs    r2, r2, #1
        bge     1b
2:      mov     r1, r0          @ what is left
        mov     r0, r3
        bx      lr

        .section .rodata
label:  .asciz  " remainder "
`,
  },
  {
    id: 'wide', title: '64-bit arithmetic',
    output: '0x00000002 0x00000000\n0xffffffff 0xfffffffe\n0xfffffffe 0x00000001\n0x0000001f 0xfffffff0\n',
    thumb: String.raw`@ Numbers of 64 bits in two registers: r1 has the upper half, r0 the lower.
@ Adds, negates, multiplies and shifts. Watch the carry flag.
        .cpu    cortex-m3
        .thumb

_start:
        mov     r0, #0xffffffff @ 0x1_ffffffff + 1
        movs    r1, #1
        adds    r0, r0, #1      @ sets the carry
        adc     r1, r1, #0      @ and adds it here
        bl      show

        movs    r0, #2          @ -(2)
        movs    r1, #0
        rsbs    r0, r0, #0
        sbc     r1, r1, r1, lsl #1      @ r1 - 2 * r1 - borrow. No rsc here
        bl      show

        mov     r2, #0xffffffff
        umull   r0, r1, r2, r2  @ 32 x 32 = 64 bits
        bl      show

        mov     r0, #0xffffffff @ 0x1_ffffffff << 4
        movs    r1, #1
        lsls    r1, r1, #4
        orr     r1, r1, r0, lsr #28     @ the bits that cross over
        lsls    r0, r0, #4
        bl      show

        movs    r0, #0
        svc     #0

@ show(r1:r0): both halves in hex
show:
        mov     r4, r0
        mov     r0, r1
        svc     #4
        movs    r0, #' '
        svc     #1
        mov     r0, r4
        svc     #4
        movs    r0, #'\n'
        svc     #1
        bx      lr
`,
    arm: String.raw`@ Numbers of 64 bits in two registers: r1 has the upper half, r0 the lower.
@ Adds, negates, multiplies and shifts. Watch the carry flag.
        .cpu    cortex-a15
        .arm

_start:
        mov     r0, #0xffffffff @ 0x1_ffffffff + 1
        mov     r1, #1
        adds    r0, r0, #1      @ sets the carry
        adc     r1, r1, #0      @ and adds it here
        bl      show

        mov     r0, #2          @ -(2)
        mov     r1, #0
        rsbs    r0, r0, #0
        rsc     r1, r1, #0      @ 0 - r1 - borrow. Only ARM has rsc
        bl      show

        mov     r2, #0xffffffff
        umull   r0, r1, r2, r2  @ 32 x 32 = 64 bits
        bl      show

        mov     r0, #0xffffffff @ 0x1_ffffffff << 4
        mov     r1, #1
        mov     r1, r1, lsl #4
        orr     r1, r1, r0, lsr #28     @ the bits that cross over
        mov     r0, r0, lsl #4
        bl      show

        mov     r0, #0
        svc     #0

@ show(r1:r0): both halves in hex
show:
        mov     r4, r0
        mov     r0, r1
        svc     #4
        mov     r0, #' '
        svc     #1
        mov     r0, r4
        svc     #4
        mov     r0, #'\n'
        svc     #1
        bx      lr
`,
  },
  {
    id: 'popcount', title: 'count the bits that are set',
    output: '13\n',
    thumb: String.raw`@ Counts in parallel: first pairs of bits, then groups of 4, then bytes.
@ Thumb-2: constants that repeat a byte fit into the instruction.
        .cpu    cortex-m3
        .thumb

_start:
        ldr     r0, =0x12345678
        bl      count
        svc     #2
        movs    r0, #'\n'
        svc     #1
        movs    r0, #0
        svc     #0

@ count(r0): how many bits are 1
count:
        lsrs    r1, r0, #1
        and     r1, r1, #0x55555555
        subs    r0, r0, r1      @ each pair of bits holds its own count
        and     r1, r0, #0x33333333
        lsrs    r0, r0, #2
        and     r0, r0, #0x33333333
        adds    r0, r0, r1      @ each group of 4
        add     r0, r0, r0, lsr #4
        and     r0, r0, #0x0f0f0f0f     @ each byte
        mov     r1, #0x01010101
        muls    r0, r1, r0      @ adds all bytes in the top one
        lsrs    r0, r0, #24
        bx      lr
`,
    arm: String.raw`@ Counts in parallel: first pairs of bits, then groups of 4, then bytes.
@ ARM: the shifts are part of other instructions, but these constants
@ have to be loaded from memory.
        .cpu    cortex-a15
        .arm

_start:
        ldr     r0, =0x12345678
        bl      count
        svc     #2
        mov     r0, #'\n'
        svc     #1
        mov     r0, #0
        svc     #0

@ count(r0): how many bits are 1
count:
        ldr     r2, =0x55555555
        and     r1, r2, r0, lsr #1
        sub     r0, r0, r1      @ each pair of bits holds its own count
        ldr     r2, =0x33333333
        and     r1, r0, r2
        and     r0, r2, r0, lsr #2
        add     r0, r0, r1      @ each group of 4
        ldr     r2, =0x0f0f0f0f
        add     r0, r0, r0, lsr #4
        and     r0, r0, r2      @ each byte
        ldr     r1, =0x01010101
        mul     r0, r1, r0      @ adds all bytes in the top one
        mov     r0, r0, lsr #24
        bx      lr
`,
  },
  {
    id: 'search', title: 'binary search',
    output: '5 -1\n',
    thumb: String.raw`@ Finds a number in a sorted list by halving the range that is left.
@ Prints its index, or -1.
        .cpu    cortex-m3
        .thumb

_start:
        movs    r2, #23
        bl      search
        svc     #2
        movs    r0, #' '
        svc     #1
        movs    r2, #24
        bl      search
        svc     #2
        movs    r0, #'\n'
        svc     #1
        movs    r0, #0
        svc     #0

@ search(r2 = number): index in list, or -1
search:
        push    {r4, r5, lr}
        ldr     r0, =list
        movs    r1, #0          @ first index of the range
        movs    r3, #LENGTH     @ one past the last
1:      cmp     r1, r3
        bhs     missing         @ nothing is left
        adds    r4, r1, r3
        lsrs    r4, r4, #1      @ the middle
        ldr     r5, [r0, r4, lsl #2]
        cmp     r5, r2
        beq     found
        ite     lt
        addlt   r1, r4, #1      @ too small: go on above
        movge   r3, r4          @ too large: go on below
        b       1b
found:
        mov     r0, r4
        pop     {r4, r5, pc}
missing:
        mov     r0, #-1
        pop     {r4, r5, pc}

        .section .rodata
        .align  2
list:   .word   2, 5, 8, 12, 16, 23, 38, 56, 72, 91
        .equ    LENGTH, (. - list) / 4
`,
    arm: String.raw`@ Finds a number in a sorted list by halving the range that is left.
@ Prints its index, or -1. ARM: one compare serves three cases, and
@ even the returns are conditional.
        .cpu    cortex-a15
        .arm

_start:
        mov     r2, #23
        bl      search
        svc     #2
        mov     r0, #' '
        svc     #1
        mov     r2, #24
        bl      search
        svc     #2
        mov     r0, #'\n'
        svc     #1
        mov     r0, #0
        svc     #0

@ search(r2 = number): index in list, or -1
search:
        push    {r4, r5, lr}
        ldr     r0, =list
        mov     r1, #0          @ first index of the range
        mov     r3, #LENGTH     @ one past the last
1:      cmp     r1, r3
        mvnhs   r0, #0          @ nothing is left: -1
        pophs   {r4, r5, pc}
        add     r4, r1, r3
        mov     r4, r4, lsr #1  @ the middle
        ldr     r5, [r0, r4, lsl #2]
        cmp     r5, r2
        moveq   r0, r4          @ found
        popeq   {r4, r5, pc}
        addlt   r1, r4, #1      @ too small: go on above
        movgt   r3, r4          @ too large: go on below
        b       1b

        .section .rodata
        .align  2
list:   .word   2, 5, 8, 12, 16, 23, 38, 56, 72, 91
        .equ    LENGTH, (. - list) / 4
`,
  },
  {
    id: 'insertion', title: 'insertion sort',
    output: '-40 -7 0 3 12 19 64 255 \n',
    thumb: String.raw`@ Takes one number after another and moves larger ones up to make room.
@ Thumb-2: works with indexes, which ldr and str can shift.
        .cpu    cortex-m3
        .thumb

_start:
        ldr     r0, =list
        movs    r1, #8
        bl      sort

        ldr     r4, =list
        movs    r5, #8
print:  ldr     r0, [r4], #4
        svc     #2
        movs    r0, #' '
        svc     #1
        subs    r5, #1
        bne     print
        movs    r0, #'\n'
        svc     #1
        movs    r0, #0
        svc     #0

@ sort(r0 = list, r1 = length)
sort:
        push    {r4-r6, lr}
        movs    r2, #1          @ everything before this index is sorted
next:
        cmp     r2, r1
        bhs     sorted
        ldr     r3, [r0, r2, lsl #2]    @ the number to insert
        mov     r4, r2
move:
        cbz     r4, insert      @ at the start of the list
        subs    r5, r4, #1
        ldr     r6, [r0, r5, lsl #2]
        cmp     r6, r3
        ble     insert          @ not larger: the place is found
        str     r6, [r0, r4, lsl #2]    @ move it up
        mov     r4, r5
        b       move
insert:
        str     r3, [r0, r4, lsl #2]
        adds    r2, #1
        b       next
sorted:
        pop     {r4-r6, pc}

        .data
list:   .word   19, -7, 255, 0, 64, 3, -40, 12
`,
    arm: String.raw`@ Takes one number after another and moves larger ones up to make room.
@ ARM: a conditional compare tests two things before a single branch.
        .cpu    cortex-a15
        .arm

_start:
        ldr     r0, =list
        mov     r1, #8
        bl      sort

        ldr     r4, =list
        mov     r5, #8
print:  ldr     r0, [r4], #4
        svc     #2
        mov     r0, #' '
        svc     #1
        subs    r5, r5, #1
        bne     print
        mov     r0, #'\n'
        svc     #1
        mov     r0, #0
        svc     #0

@ sort(r0 = list, r1 = length)
sort:
        push    {r4, r5, lr}
        add     r1, r0, r1, lsl #2      @ the end of the list
        add     r2, r0, #4      @ everything before this address is sorted
next:
        cmp     r2, r1
        pophs   {r4, r5, pc}
        ldr     r3, [r2]        @ the number to insert
        mov     r4, r2
move:
        cmp     r4, r0          @ hi: not at the start of the list
        ldrhi   r5, [r4, #-4]
        cmphi   r5, r3          @ gt: the one before is larger, too
        strgt   r5, [r4], #-4   @ move it up, then go down
        bgt     move
        str     r3, [r4]
        add     r2, r2, #4
        b       next

        .data
list:   .word   19, -7, 255, 0, 64, 3, -40, 12
`,
  },
  {
    id: 'sieve', title: 'prime numbers with a sieve',
    output: '2 3 5 7 11 13 17 19 23 29 31 37 41 43 47 \n',
    thumb: String.raw`@ The sieve of Eratosthenes: every prime crosses out its multiples.
@ Open the Memory tab to see the marks.
        .cpu    cortex-m3
        .thumb
        .equ    LIMIT, 50

_start:
        ldr     r4, =marks
        movs    r5, #2
        movs    r6, #1
candidate:
        ldrb    r0, [r4, r5]
        cbnz    r0, next        @ crossed out: not a prime
        mov     r0, r5
        svc     #2
        movs    r0, #' '
        svc     #1
        mul     r1, r5, r5      @ smaller multiples are crossed out already
        b       2f
1:      strb    r6, [r4, r1]
        adds    r1, r1, r5
2:      cmp     r1, #LIMIT
        bls     1b
next:
        adds    r5, #1
        cmp     r5, #LIMIT
        bls     candidate
        movs    r0, #'\n'
        svc     #1
        movs    r0, #0
        svc     #0

        .bss
marks:  .space  LIMIT + 1
`,
    arm: String.raw`@ The sieve of Eratosthenes: every prime crosses out its multiples.
@ ARM: the inner loop needs no jump to its test.
        .cpu    cortex-a15
        .arm
        .equ    LIMIT, 50

_start:
        ldr     r4, =marks
        mov     r5, #2
        mov     r6, #1
candidate:
        ldrb    r0, [r4, r5]
        cmp     r0, #0
        bne     next            @ crossed out: not a prime
        mov     r0, r5
        svc     #2
        mov     r0, #' '
        svc     #1
        mul     r1, r5, r5      @ smaller multiples are crossed out already
1:      cmp     r1, #LIMIT
        strbls  r6, [r4, r1]
        addls   r1, r1, r5
        bls     1b
next:
        add     r5, r5, #1
        cmp     r5, #LIMIT
        bls     candidate
        mov     r0, #'\n'
        svc     #1
        mov     r0, #0
        svc     #0

        .bss
marks:  .space  LIMIT + 1
`,
  },
  {
    id: 'matrix', title: 'multiply matrices',
    output: '30 24 18 \n84 69 54 \n138 114 90 \n',
    thumb: String.raw`@ Multiplies two 3 x 3 matrices. ldm loads a row, and mla adds up.
@ Set the Memory tab to words and signed numbers to see the result.
        .cpu    cortex-m3
        .thumb

_start:
        ldr     r0, =a
        ldr     r1, =b
        ldr     r2, =result
        movs    r7, #3          @ rows
row:
        ldmia   r0!, {r3-r5}    @ a row of a
        movs    r6, #3          @ columns
column:
        ldr     r8, [r1, #12]   @ the column of b, from the middle
        mul     r9, r4, r8
        ldr     r8, [r1, #24]
        mla     r9, r5, r8, r9  @ r9 = r5 * r8 + r9
        ldr     r8, [r1], #4    @ the top one last, to go to the next column
        mla     r9, r3, r8, r9
        str     r9, [r2], #4
        mov     r10, r0         @ svc needs r0
        mov     r0, r9
        svc     #2
        movs    r0, #' '
        svc     #1
        mov     r0, r10
        subs    r6, #1
        bne     column
        movs    r0, #'\n'
        svc     #1
        mov     r0, r10
        subs    r1, #12         @ back to the first column
        subs    r7, #1
        bne     row
        movs    r0, #0
        svc     #0

        .section .rodata
        .align  2
a:      .word   1, 2, 3
        .word   4, 5, 6
        .word   7, 8, 9
b:      .word   9, 8, 7
        .word   6, 5, 4
        .word   3, 2, 1
        .bss
result: .space  36
`,
    arm: String.raw`@ Multiplies two 3 x 3 matrices. ldm loads a row, and mla adds up.
@ Such code is nearly the same in both sets. The Compare tab shows that
@ the high registers r8-r12 cost Thumb-2 its short encodings.
        .cpu    cortex-a15
        .arm

_start:
        ldr     r0, =a
        ldr     r1, =b
        ldr     r2, =result
        mov     r7, #3          @ rows
row:
        ldmia   r0!, {r3-r5}    @ a row of a
        mov     r6, #3          @ columns
column:
        ldr     r8, [r1, #12]   @ the column of b, from the middle
        mul     r9, r4, r8
        ldr     r8, [r1, #24]
        mla     r9, r5, r8, r9  @ r9 = r5 * r8 + r9
        ldr     r8, [r1], #4    @ the top one last, to go to the next column
        mla     r9, r3, r8, r9
        str     r9, [r2], #4
        mov     r10, r0         @ svc needs r0
        mov     r0, r9
        svc     #2
        mov     r0, #' '
        svc     #1
        mov     r0, r10
        subs    r6, r6, #1
        bne     column
        mov     r0, #'\n'
        svc     #1
        mov     r0, r10
        sub     r1, r1, #12     @ back to the first column
        subs    r7, r7, #1
        bne     row
        mov     r0, #0
        svc     #0

        .section .rodata
        .align  2
a:      .word   1, 2, 3
        .word   4, 5, 6
        .word   7, 8, 9
b:      .word   9, 8, 7
        .word   6, 5, 4
        .word   3, 2, 1
        .bss
result: .space  36
`,
  },
  {
    id: 'list', title: 'reverse a linked list',
    output: '30 20 10 \n',
    thumb: String.raw`@ Each node has a value and the address of the next node; the last has 0.
@ Thumb-2: cbz tests for the end and leaves the flags alone.
        .cpu    cortex-m3
        .thumb

_start:
        ldr     r0, =first
        bl      reverse
        mov     r4, r0
print:
        cbz     r4, printed
        ldm     r4, {r0, r5}    @ r0 = value, r5 = next
        svc     #2
        movs    r0, #' '
        svc     #1
        mov     r4, r5
        b       print
printed:
        movs    r0, #'\n'
        svc     #1
        movs    r0, #0
        svc     #0

@ reverse(r0 = first node): the new first node
reverse:
        movs    r1, #0          @ the node before
1:      cbz     r0, 2f
        ldr     r2, [r0, #4]    @ remember the next one
        str     r1, [r0, #4]    @ point back
        mov     r1, r0
        mov     r0, r2
        b       1b
2:      mov     r0, r1
        bx      lr

        .data
first:  .word   10, second
second: .word   20, third
third:  .word   30, 0
`,
    arm: String.raw`@ Each node has a value and the address of the next node; the last has 0.
@ ARM: one compare at the top, and the body runs only if it is not the end.
        .cpu    cortex-a15
        .arm

_start:
        ldr     r0, =first
        bl      reverse
        mov     r4, r0
print:
        ldm     r4, {r0, r4}    @ r0 = value, r4 = next
        svc     #2
        mov     r0, #' '
        svc     #1
        cmp     r4, #0
        bne     print
        mov     r0, #'\n'
        svc     #1
        mov     r0, #0
        svc     #0

@ reverse(r0 = first node): the new first node
reverse:
        mov     r1, #0          @ the node before
1:      cmp     r0, #0
        ldrne   r2, [r0, #4]    @ remember the next one
        strne   r1, [r0, #4]    @ point back
        movne   r1, r0
        movne   r0, r2
        bne     1b
        mov     r0, r1
        bx      lr

        .data
first:  .word   10, second
second: .word   20, third
third:  .word   30, 0
`,
  },
  {
    id: 'pointers', title: 'call through a table of functions',
    output: '24 16 80 \n',
    thumb: String.raw`@ Calls each function in a table with the same two numbers.
@ Thumb-2: .thumb_func sets bit 0 of the addresses, which blx needs to
@ stay in Thumb state. Try it without.
        .cpu    cortex-m3
        .thumb

_start:
        ldr     r4, =table
        movs    r5, #3
each:
        movs    r0, #20
        movs    r1, #4
        ldr     r2, [r4], #4
        blx     r2
        svc     #2
        movs    r0, #' '
        svc     #1
        subs    r5, #1
        bne     each
        movs    r0, #'\n'
        svc     #1
        movs    r0, #0
        svc     #0

        .thumb_func
sum:    adds    r0, r0, r1
        bx      lr
        .thumb_func
difference:
        subs    r0, r0, r1
        bx      lr
        .thumb_func
product:
        muls    r0, r1, r0
        bx      lr

        .section .rodata
        .align  2
table:  .word   sum, difference, product
`,
    arm: String.raw`@ Calls each function in a table with the same two numbers.
@ ARM: pc is an ordinary register here. Reading it gives the address of
@ the instruction after the next one, so a load into pc can be a call.
        .cpu    cortex-a15
        .arm

_start:
        ldr     r4, =table
        mov     r5, #3
each:
        mov     r0, #20
        mov     r1, #4
        mov     lr, pc          @ return to the svc below
        ldr     pc, [r4], #4    @ jump to the address in the table
        svc     #2
        mov     r0, #' '
        svc     #1
        subs    r5, r5, #1
        bne     each
        mov     r0, #'\n'
        svc     #1
        mov     r0, #0
        svc     #0

sum:    add     r0, r0, r1
        bx      lr
difference:
        sub     r0, r0, r1
        bx      lr
product:
        mul     r0, r1, r0
        bx      lr

        .section .rodata
        .align  2
table:  .word   sum, difference, product
`,
  },
]

export const cookbook: Example[] = [
  ...RECIPES.map(({ id, title, output, thumb }) => ({ id: `thumb-${id}`, title: `Thumb-2: ${title}`, group: 'Cookbook: Thumb-2', output, source: thumb })),
  ...RECIPES.map(({ id, title, output, arm }) => ({ id: `arm-${id}`, title: `ARM: ${title}`, group: 'Cookbook: ARM', output, source: arm })),
]
