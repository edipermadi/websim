        .syntax unified
        .cpu    cortex-m3
        .thumb

@ The CPU reads the first two words after a reset.
        .text
vectors:
        .word   0x20010000              @ initial stack pointer
        .word   _start                  @ where to begin
        .rept   14                      @ faults and other exceptions
        .word   fault
        .endr

        .global _start
        .thumb_func
_start:
        ldr     r0, =values
        movs    r1, #4
        bl      sum
        ldr     r1, =result
        str     r0, [r1]
        cmp     r0, #100
        ite     eq
        ldreq   r1, =good
        ldrne   r1, =bad
        movs    r0, #0x04               @ semihosting: print the string at r1
        bkpt    0xab
        movs    r0, #0x18               @ semihosting: exit
        ldr     r1, =0x20026            @ "the program ended normally"
        bkpt    0xab

@ r0 = sum of the r1 words at r0
        .global sum
        .thumb_func
sum:
        movs    r2, #0
1:
        ldr     r3, [r0], #4
        adds    r2, r2, r3
        subs    r1, r1, #1
        bne     1b
        mov     r0, r2
        bx      lr

        .thumb_func
fault:
        b       fault                   @ stay here, for the debugger

        .data
values: .word   10, 20, 30, 40
result: .word   0
good:   .asciz  "The sum is 100\n"
bad:    .asciz  "The sum is wrong\n"
