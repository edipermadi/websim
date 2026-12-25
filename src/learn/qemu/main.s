        .syntax unified
        .cpu    cortex-m3
        .thumb

        .text
        .global main
        .thumb_func
main:
        push    {r4, lr}
        ldr     r0, =values
        movs    r1, #4
        bl      sum
        ldr     r4, =result
        str     r0, [r4]
        ldr     r0, =format             @ first argument: the text
        movs    r1, #4                  @ for the first %d
        ldr     r2, [r4]                @ for the second %d
        bl      printf
        movs    r0, #0                  @ the exit code
        pop     {r4, pc}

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

        .data
values: .word   10, 20, 30, 40
result: .word   0

        .section .rodata
format: .asciz  "The sum of %d numbers is %d\n"
