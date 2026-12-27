/* Starts the program on a Cortex-A15. */
        .syntax unified
        .arm

        .section .vectors, "ax"
        .align  5
vectors:
        b       __reset
        b       undefined
        b       service_call
        b       prefetch_abort
        b       data_abort
        b       .
        b       .
        b       .

        .text
        .global __reset
__reset:
        ldr     r0, =vectors
        mcr     p15, 0, r0, c12, c0, 0  @ VBAR: where the vectors are

@ Unaligned loads need the MMU. The table maps each megabyte to itself: devices, then RAM from 0x80000000.
        ldr     r0, =page_table
        mov     r1, #0
1:      lsl     r2, r1, #20
        orr     r2, r2, #0xc00          @ may read and write
        orr     r2, r2, #0x02           @ a section of 1 MB
        cmp     r1, #0x800
        orrhs   r2, r2, #0x0c           @ RAM: cached
        str     r2, [r0, r1, lsl #2]
        add     r1, r1, #1
        cmp     r1, #0x1000
        blo     1b
        mcr     p15, 0, r0, c2, c0, 0   @ TTBR0
        mov     r1, #0
        mcr     p15, 0, r1, c2, c0, 2   @ TTBCR
        mov     r1, #1
        mcr     p15, 0, r1, c3, c0, 0   @ DACR
        mcr     p15, 0, r1, c8, c7, 0   @ empty the TLB
        dsb
        mrc     p15, 0, r1, c1, c0, 0   @ SCTLR
        bic     r1, r1, #2              @ no alignment checks
        orr     r1, r1, #1              @ MMU on
        mcr     p15, 0, r1, c1, c0, 0
        isb

        mov     r0, #0xf00000           @ CPACR and FPEXC: switch the FPU on
        mcr     p15, 0, r0, c1, c0, 2
        isb
        mov     r0, #0x40000000
        vmsr    fpexc, r0

        cps     #0x17                   @ the stack for aborts
        ldr     sp, =stack_top - 0x1000
        cps     #0x1b                   @ for undefined instructions
        ldr     sp, =stack_top - 0x1000
        cps     #0x13                   @ for svc
        ldr     sp, =stack_top - 0x2000
        cps     #0x1f                   @ for the program, in System mode
        ldr     sp, =stack_top - 0x4000
        mov     r0, #0
        mov     r1, #0
        bl      PROGRAM                 @ the linker makes this blx for Thumb code
        bl      exit                    @ r0 is the exit code

@ The services of the simulator: svc #0 to svc #6.
service_call:
        push    {r0-r3, r12, lr}
        vpush   {d16-d31}
        vpush   {d0-d7}
        mrs     r12, spsr
        tst     r12, #0x20              @ was the caller Thumb code?
        ldrbne  r0, [lr, #-2]
        ldrbeq  r0, [lr, #-4]
        add     r1, sp, #192            @ where r0 to r3 were saved
        vmov    r2, r3, d0
        bl      __service
        vpop    {d0-d7}
        vpop    {d16-d31}
        ldm     sp!, {r0-r3, r12, pc}^  @ also restores the flags

@ Prints which exception came and where, then ends with exit code 1.
undefined:
        mov     r1, #1
        sub     r2, lr, #4
        b       fault
prefetch_abort:
        mov     r1, #3
        sub     r2, lr, #4
        b       fault
data_abort:
        mov     r1, #4
        sub     r2, lr, #8
fault:
        ldr     r0, =message
        bl      printf
        mov     r0, #1
        bl      exit

        .section .rodata
message: .asciz "Exception %d at address 0x%x\n"

        .bss
        .align  14
page_table:
        .space  0x4000
