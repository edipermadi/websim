# Starts the program on QEMU's "virt" board and answers its ecall services.
#
# The RAM of the board begins at 0x80000000. Everything is at its address in the simulator plus 0x80000000,
# so code begins at 0x80010000 and data at 0xa0000000. Devices have the same addresses in both.

        .equ    STACK, 0xa0010000       # sp at the start; the data of the library begins there
        .equ    LIBRARY_DATA, STACK

        .section .boot, "ax"
        .globl  __boot
__boot:
        la      t0, trap
        csrw    mtvec, t0               # where traps go, until the program has a handler of its own
        li      t0, 0x2200
        csrs    mstatus, t0             # floating point and vectors on
        li      t0, 0x80010000 >> 2     # protect: the code of the program and of the library is read-only
        csrw    pmpaddr0, t0
        li      t0, 0x80040000 >> 2
        csrw    pmpaddr1, t0
        li      t0, 0x8d00              # entry 1: locked, up to its address, load and run
        csrw    pmpcfg0, t0             # end of protect

        li      sp, STACK
        li      tp, LIBRARY_DATA        # errno is here
        la      ra, lib.exit            # returning ends the program, with a0 as the code
        li      t0, 0
        li      a0, 0
        li      a1, 0
        li      a2, 0
        j       PROGRAM

        .balign 4
trap:
        csrw    mscratch, sp            # the program may have an sp that is no good
        la      sp, trap_stack
        addi    sp, sp, -384
        .irp    n, 1,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31
        sw      x\n, 4 * \n(sp)
        .endr
        csrr    t0, mscratch
        sw      t0, 8(sp)
        csrr    s0, mstatus             # the library keeps s0 and s1
        li      t0, 0x2000
        csrs    mstatus, t0
        .irp    n, 0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31
        fsd     f\n, 128 + 8 * \n(sp)
        .endr
        csrrw   s1, fcsr, zero
        li      tp, LIBRARY_DATA

        csrr    a0, mcause
        li      t0, 11                  # ecall from machine mode
        beq     a0, t0, service
        li      t0, 9                   # or from supervisor mode
        beq     a0, t0, service
        li      t0, 8                   # or from user mode
        beq     a0, t0, service
        li      t0, 3                   # ebreak: only pauses in the simulator
        beq     a0, t0, skip
        csrr    a1, mepc
        csrr    a2, mtval
        call    lib.fault               # prints a message and ends the program
service:
        mv      a0, sp                  # x0 to x31 of the program
        addi    a1, sp, 128 + 8 * 10    # its fa0
        call    lib.service
        csrr    t0, mepc
        addi    t0, t0, 4
        j       2f
skip:
        csrr    t0, mepc
        li      t2, 0xa0000             # MPRV and MXR: look at it as the program does, with its page tables
        csrs    mstatus, t2
        lhu     t1, 0(t0)
        csrc    mstatus, t2
        andi    t1, t1, 3
        addi    t0, t0, 2
        li      t2, 3
        bne     t1, t2, 1f              # compressed: 2 bytes
        addi    t0, t0, 2
1:
2:      csrw    mepc, t0

        csrw    fcsr, s1
        .irp    n, 0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31
        fld     f\n, 128 + 8 * \n(sp)
        .endr
        csrw    mstatus, s0
        .irp    n, 1,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31
        lw      x\n, 4 * \n(sp)
        .endr
        lw      sp, 8(sp)
        mret

        .balign 16
        .space  8192
trap_stack:
