        .syntax unified
        .cpu    cortex-m3
        .thumb

@ The CPU reads the first two words after a reset.
        .section .vectors, "a"
        .word   stack_top               @ initial stack pointer
        .word   _start                  @ newlib's start code, which calls main
        .rept   14                      @ faults and other exceptions
        .word   fault
        .endr

@ Prints which exception came and where, then ends with exit code 1.
        .text
        .global fault
        .thumb_func
fault:
        mrs     r1, ipsr                @ the exception number
        ldr     r2, [sp, #24]           @ the pc that the CPU saved
        ldr     r0, =message
        bl      printf
        movs    r0, #1
        bl      exit

        .section .rodata
message: .asciz "Exception %d at address 0x%x\n"
