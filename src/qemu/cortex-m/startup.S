/* Starts the program on a Cortex-M. The CPU reads the first two words after a reset. */
        .syntax unified
        .thumb

        .section .vectors, "a"
        .word   stack_top               @ initial stack pointer
        .word   __reset
        .rept   9                       @ faults
        .word   fault
        .endr
        .word   service_call            @ svc
        .rept   4 + 32                  @ other exceptions and interrupts
        .word   fault
        .endr

        .text
        .global __reset
        .thumb_func
__reset:
#ifdef __ARM_FP
        ldr     r0, =0xe000ed88         @ CPACR: switch the FPU on
        ldr     r1, [r0]
        orr     r1, r1, #0xf00000
        str     r1, [r0]
        dsb
        isb
#endif
        movs    r0, #0
        movs    r1, #0
        bl      PROGRAM
        bl      exit                    @ r0 is the exit code

@ The services of the simulator: svc #0 to svc #9.
        .thumb_func
service_call:
        tst     lr, #4                  @ which stack has the registers of the caller?
        ite     eq
        mrseq   r1, msp
        mrsne   r1, psp
        ldr     r0, [r1, #24]           @ the pc after svc
        ldrb    r0, [r0, #-2]           @ the number in svc
#ifdef __ARM_FP
        vmov    r2, r3, d0
#endif
        b       __service

@ Prints which exception came and where, then ends with exit code 1.
        .thumb_func
fault:
        mrs     r1, ipsr
        tst     lr, #4
        ite     eq
        mrseq   r2, msp
        mrsne   r2, psp
        ldr     r2, [r2, #24]           @ the pc that the CPU saved
        ldr     r0, =message
        bl      printf
        movs    r0, #1
        bl      exit

        .section .rodata
message: .asciz "Exception %d at address 0x%x\n"
