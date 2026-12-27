// Starts the program on QEMU's "virt" board and answers its svc calls.
//
// The board has its RAM at 0x40000000, but the simulator has code at 0x00400000 and data at 0x20000000.
// The MMU makes them appear there, so that all addresses are the same as in the simulator.

        .section .boot, "ax"
        .global __boot
__boot:
        ldr     x0, =vectors
        msr     vbar_el1, x0            // what to do on exceptions
        mov     x0, #(3 << 20)
        msr     cpacr_el1, x0           // floating point and vectors on
        ldr     x0, =0x00ff             // kinds of memory: 0 is normal and cached, 1 is for devices
        msr     mair_el1, x0
        ldr     x0, =0x00803519         // 39-bit addresses, pages of 4 KB, cached tables
        msr     tcr_el1, x0
        ldr     x0, =table1
        msr     ttbr0_el1, x0
        isb
        tlbi    vmalle1
        dsb     sy
        isb
        mrs     x0, sctlr_el1
        ldr     x1, =0x1005             // MMU and caches on
        orr     x0, x0, x1
        bic     x0, x0, #2              // loads and stores need no alignment
        msr     sctlr_el1, x0
        isb

        ldr     x0, =exception_stack    // sp for exceptions
        mov     sp, x0
        msr     spsel, #0               // the program has an sp of its own
        ldr     x0, =0x20010000
        mov     sp, x0
        mov     x29, #0
        ldr     x16, =PROGRAM
        mov     x0, #0
        mov     x1, #0
        blr     x16
        ldr     x16, =lib.exit          // x0 is the exit code
        blr     x16

// Entries of 128 bytes. The first four are for the program, the rest for mistakes in here.
        .balign 2048
vectors:
        b       exception
        .rept   15
        .balign 128
        mov     x0, #0x18               // give up: semihosting, exit
        mov     x1, #0
        hlt     #0xf000
        .endr
        .balign 128

exception:
        sub     sp, sp, #768
        stp     x0, x1, [sp]
        stp     x2, x3, [sp, #16]
        stp     x4, x5, [sp, #32]
        stp     x6, x7, [sp, #48]
        stp     x8, x9, [sp, #64]
        stp     x10, x11, [sp, #80]
        stp     x12, x13, [sp, #96]
        stp     x14, x15, [sp, #112]
        stp     x16, x17, [sp, #128]
        stp     x18, x19, [sp, #144]
        stp     x29, x30, [sp, #232]
        add     x9, sp, #256
        st1     {v0.2d-v3.2d}, [x9], #64
        st1     {v4.2d-v7.2d}, [x9], #64
        st1     {v8.2d-v11.2d}, [x9], #64
        st1     {v12.2d-v15.2d}, [x9], #64
        st1     {v16.2d-v19.2d}, [x9], #64
        st1     {v20.2d-v23.2d}, [x9], #64
        st1     {v24.2d-v27.2d}, [x9], #64
        st1     {v28.2d-v31.2d}, [x9]
        mrs     x9, fpcr
        mrs     x10, fpsr
        stp     x9, x10, [sp, #160]
        msr     fpcr, xzr

        mrs     x9, esr_el1             // the reason is in bits 26 to 31
        lsr     x10, x9, #26
        cmp     x10, #0x15              // svc
        b.eq    service
        cmp     x10, #0x3c              // brk: only pauses in the simulator
        b.eq    skip
        mov     x0, x10
        mrs     x1, elr_el1
        mrs     x2, far_el1
        ldr     x16, =lib.fault
        blr     x16                     // prints a message and ends the program
skip:
        mrs     x9, elr_el1
        add     x9, x9, #4
        msr     elr_el1, x9
        b       resume
service:
        and     x0, x9, #0xffff         // the number after svc
        mov     x1, sp                  // x0 to x30 of the program
        fmov    x2, d0
        ldr     x16, =lib.service
        blr     x16
resume:
        ldp     x9, x10, [sp, #160]
        msr     fpcr, x9
        msr     fpsr, x10
        add     x9, sp, #256
        ld1     {v0.2d-v3.2d}, [x9], #64
        ld1     {v4.2d-v7.2d}, [x9], #64
        ld1     {v8.2d-v11.2d}, [x9], #64
        ld1     {v12.2d-v15.2d}, [x9], #64
        ld1     {v16.2d-v19.2d}, [x9], #64
        ld1     {v20.2d-v23.2d}, [x9], #64
        ld1     {v24.2d-v27.2d}, [x9], #64
        ld1     {v28.2d-v31.2d}, [x9]
        ldp     x0, x1, [sp]
        ldp     x2, x3, [sp, #16]
        ldp     x4, x5, [sp, #32]
        ldp     x6, x7, [sp, #48]
        ldp     x8, x9, [sp, #64]
        ldp     x10, x11, [sp, #80]
        ldp     x12, x13, [sp, #96]
        ldp     x14, x15, [sp, #112]
        ldp     x16, x17, [sp, #128]
        ldp     x18, x19, [sp, #144]
        ldp     x29, x30, [sp, #232]
        add     sp, sp, #768
        eret
        .ltorg

// The tables of the MMU. The first has an entry for each GB, the second for each 2 MB of the first GB.
        .balign 4096
table1:
        .quad   table2 + 3
        .quad   0x40000000 + 0x701      // the RAM as it is, with this file
        .fill   510, 8, 0
table2:
        .fill   2, 8, 0                 // nothing at 0, to catch null pointers
        .quad   0x40200000 + 0x781      // 0x00400000: the program and the library, read-only
        .fill   69, 8, 0
        .quad   0x09000000 + 0x405      // 0x09000000: the serial port
        .fill   183, 8, 0
        .quad   0x40400000 + 0x701      // 0x20000000: data and stack
        .fill   255, 8, 0

        .space  16384
exception_stack:
