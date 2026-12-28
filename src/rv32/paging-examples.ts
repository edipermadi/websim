import type { Example } from '../examples'

const all = (first: number, last: number, line: (n: number) => string) => Array.from({ length: last - first + 1 }, (_, k) => line(first + k)).join('\n')
/** Keeps the registers of the program in its frame. */
const SAVE = `trap:
        csrrw   t6, sscratch, t6        # now t6 is the frame, and sscratch keeps t6
${all(1, 30, (n) => `        sw      x${n}, ${4 * n}(t6)`)}
        csrr    t0, sscratch
        sw      t0, 124(t6)
        csrr    t0, sepc
        sw      t0, PC(t6)
        mv      s0, t6                  # functions keep s0
        la      sp, stack_end`
const RESTORE = `${all(1, 30, (n) => `        lw      x${n}, ${4 * n}(t6)`)}
        lw      t6, 124(t6)
        sret`
const START = (exceptions: string) => `        .text
        .globl  _start
_start:                                 # machine mode only prepares the way
        li      t0, -1
        csrw    pmpaddr0, t0
        li      t0, 0x1f
        csrw    pmpcfg0, t0             # the lower modes may use all memory
${exceptions}
        csrw    medeleg, t0
        la      t0, kernel
        csrw    mepc, t0
        li      t0, 0x1800
        csrc    mstatus, t0
        li      t0, 0x0800              # go down to supervisor mode
        csrs    mstatus, t0
        mret
`
const SAME = `# maps the 4 MB around a0 to themselves, only for supervisor mode. s0 = first table
same:
        srli    t0, a0, 22              # number of the entry
        slli    t1, t0, 20
        ori     t1, t1, KERNEL_PAGE
        slli    t0, t0, 2
        add     t0, t0, s0
        sw      t1, 0(t0)
        ret
`
const FLAGS = `        .equ    KERNEL_PAGE, 0xcf       # D A X W R V
        .equ    CODE_PAGE, 0x5b         # A U X R V
        .equ    DATA_PAGE, 0xd7         # D A U W R V`
const PRINT = `# print the string at a0
print:
        li      t0, SERIAL
1:      lbu     t1, 0(a0)
        beqz    t1, 2f
        sb      t1, 0(t0)
        addi    a0, a0, 1
        j       1b
2:      ret
`
const NUMBER = `# print a0 as a number without a sign
print_number:
        addi    sp, sp, -16
        sw      ra, 12(sp)
        addi    t0, sp, 11              # the digits, from the last one
        sb      zero, 0(t0)
        li      t1, 10
1:      remu    t2, a0, t1
        addi    t2, t2, '0'
        addi    t0, t0, -1
        sb      t2, 0(t0)
        divu    a0, a0, t1
        bnez    a0, 1b
        mv      a0, t0
        call    print
        lw      ra, 12(sp)
        addi    sp, sp, 16
        ret
`

export const pagingExamples: Example[] = [
  {
    id: 'address-spaces', title: 'Two programs at the same address', output: 'A sees 1 at 0x40001000\nB sees 100 at 0x40001000\nA sees 2 at 0x40001000\nB sees 200 at 0x40001000\nA sees 3 at 0x40001000\nB sees 300 at 0x40001000\n',
    source: `# Two programs use the same addresses, but each has its own memory there. A kernel in supervisor
# mode gives each one its own page tables, and changes satp when it switches between them.

        .equ    SPACE, 0x40000000       # here, each program sees its code,
        .equ    NUMBER, 0x40001000      # and here a page with its data
        .equ    SERIAL, 0x10000000
        .equ    FINISH, 0x00100000
${FLAGS}
        .equ    PC, 128                 # a frame has x1 to x31 at 4 * number, then these
        .equ    SATP, 132

${START('        li      t0, 1 << 8              # supervisor mode gets every ecall from user mode')}
kernel:
        la      sp, stack_end
        la      t0, trap
        csrw    stvec, t0
        la      a0, root_a
        la      a1, table_a
        la      a2, data_a
        la      a3, frame_a
        call    prepare
        la      a0, root_b
        la      a1, table_b
        la      a2, data_b
        la      a3, frame_b
        call    prepare
        li      t0, 0x100               # SPP = 0: sret goes to user mode
        csrc    sstatus, t0
        la      t6, frame_a

# goes on with the program whose frame is at t6
resume:
        csrw    sscratch, t6            # for the next trap
        lw      t0, SATP(t6)
        csrw    satp, t0                # from here on, its page tables count
        sfence.vma                      # forget what the CPU knows about the old ones
        lw      t0, PC(t6)
        csrw    sepc, t0
${RESTORE}

        .balign 4
${SAVE}
        csrr    t0, scause
        li      t1, 8
        bne     t0, t1, finished        # not an ecall
        beqz    a7, finished            # the first program to end stops everything
        lw      t0, PC(s0)
        addi    t0, t0, 4               # go on after the ecall
        sw      t0, PC(s0)

        li      t0, SERIAL              # service 1: a0 = name, a2 = number
        sb      a0, 0(t0)
        la      a0, sees
        call    print
        mv      a0, a2
        call    print_number
        la      a0, place
        call    print

        la      t6, frame_a             # now the other one
        bne     s0, t6, resume
        la      t6, frame_b
        j       resume

finished:
        li      t0, FINISH              # end the emulation
        li      t1, 0x5555
        sw      t1, 0(t0)
        j       .

# ---- page tables ----

# a0 = first table, a1 = second table, a2 = page for the data, a3 = frame
prepare:
        addi    sp, sp, -16
        sw      ra, 12(sp)
        sw      s0, 8(sp)
        mv      s0, a0
        srli    t0, s0, 12
        li      t1, 0x80000000          # paging on
        or      t0, t0, t1
        sw      t0, SATP(a3)
        li      t0, SPACE
        sw      t0, PC(a3)              # both start at the same address

        la      a0, _start              # the kernel stays where it is: its code,
        call    same
        la      a0, root_a              # its data,
        call    same
        li      a0, SERIAL              # and the devices
        call    same
        li      a0, FINISH
        call    same

        srli    t0, a1, 2               # the address of a table or page, divided by 4,
        ori     t0, t0, 1               # is its place in an entry. V alone: another table
        li      t1, SPACE >> 20         # 4 * number of the entry
        add     t1, t1, s0
        sw      t0, 0(t1)
        la      t0, program             # page 0: the code, the same for both
        srli    t0, t0, 2
        ori     t0, t0, CODE_PAGE
        sw      t0, 0(a1)
        srli    t0, a2, 2               # page 1: the data
        ori     t0, t0, DATA_PAGE
        sw      t0, 4(a1)
        lw      ra, 12(sp)
        lw      s0, 8(sp)
        addi    sp, sp, 16
        ret

${SAME}
# ---- output ----

${PRINT}
${NUMBER}
# ---- the program: a0 = its name, a1 = what it adds each time ----

        .balign 4096
program:
        li      s0, NUMBER
        li      s1, 3
1:      lw      a2, 0(s0)
        add     a2, a2, a1
        sw      a2, 0(s0)
        li      a7, 1                   # show it, and let the other one run
        ecall
        addi    s1, s1, -1
        bnez    s1, 1b
        li      a7, 0
        ecall
        .balign 4096

        .section .rodata
sees:   .asciz " sees "
place:  .asciz " at 0x40001000\\n"

        .data
        .balign 4
frame_a: .space 40                      # x0 to x9
        .word   'A', 1                  # a0 and a1
        .space  88
frame_b: .space 40
        .word   'B', 100
        .space  88

        .bss
        .balign 4096
root_a: .space  4096
root_b: .space  4096
table_a: .space 4096
table_b: .space 4096
data_a: .space  4096
data_b: .space  4096
        .space  512
stack_end:
`,
  },
  {
    id: 'on-demand', title: 'Memory on demand', output: 'Fault at 0x50000000: here is page 1.\nFault at 0x50003000: here is page 2.\nFault at 0x5000f008: here is page 3.\nThe sum is 42.\nFault at 0x60000000: not allowed. The program ends.\n',
    source: `# A program may use 64 KB at 0x50000000, but nothing is there at first. Each page appears when the
# program touches it: the kernel handles the page fault, and the same instruction runs again.

        .equ    SPACE, 0x40000000       # the code of the program
        .equ    HEAP, 0x50000000        # its memory
        .equ    HEAP_SIZE, 0x10000
        .equ    PAGES, 3                # as many real pages can be given away
        .equ    SERIAL, 0x10000000
        .equ    FINISH, 0x00100000
${FLAGS}
        .equ    PC, 128                 # a frame has x1 to x31 at 4 * number, then this

${START('        li      t0, 0xb100              # supervisor mode gets ecall from user mode and page faults')}
kernel:
        la      sp, stack_end
        la      t0, trap
        csrw    stvec, t0
        la      s0, root
        la      a0, _start              # the kernel stays where it is: its code,
        call    same
        la      a0, root                # its data,
        call    same
        li      a0, SERIAL              # and the devices
        call    same
        li      a0, FINISH
        call    same

        la      t0, code_table          # the address of a table or page, divided by 4,
        srli    t0, t0, 2               # is its place in an entry
        ori     t0, t0, 1               # V alone: another table
        li      t1, SPACE >> 20         # 4 * number of the entry
        add     t1, t1, s0
        sw      t0, 0(t1)
        la      t0, program
        srli    t0, t0, 2
        ori     t0, t0, CODE_PAGE
        la      t1, code_table
        sw      t0, 0(t1)
        la      t0, heap_table          # this one stays empty for now
        srli    t0, t0, 2
        ori     t0, t0, 1
        li      t1, HEAP >> 20
        add     t1, t1, s0
        sw      t0, 0(t1)

        srli    t0, s0, 12
        li      t1, 0x80000000
        or      t0, t0, t1
        csrw    satp, t0                # paging on
        sfence.vma
        li      t0, 0x100               # SPP = 0: sret goes to user mode
        csrc    sstatus, t0
        la      t6, frame
        li      t0, SPACE
        sw      t0, PC(t6)

# goes on with the program, whose frame is at t6
resume:
        csrw    sscratch, t6            # for the next trap
        lw      t0, PC(t6)
        csrw    sepc, t0
${RESTORE}

        .balign 4
${SAVE}
        csrr    t0, scause
        li      t1, 8
        beq     t0, t1, service
        li      t1, 13                  # page fault of a load
        beq     t0, t1, page_fault
        li      t1, 15                  # or of a store
        beq     t0, t1, page_fault
        j       finished

page_fault:
        la      a0, fault
        call    print
        csrr    a0, stval               # the address
        call    print_hex
        csrr    s1, stval
        li      t0, HEAP
        sub     s1, s1, t0
        li      t0, HEAP_SIZE
        bgeu    s1, t0, refuse          # not in its memory
        lw      s2, given
        li      t0, PAGES
        bgeu    s2, t0, refuse          # none left

        slli    t0, s2, 12              # the next free page. It is full of zeros
        la      t1, pages
        add     t0, t0, t1
        srli    t0, t0, 2
        ori     t0, t0, DATA_PAGE
        srli    t1, s1, 12              # number of the page in the heap
        slli    t1, t1, 2
        la      t2, heap_table
        add     t1, t1, t2
        sw      t0, 0(t1)
        sfence.vma                      # the CPU may remember that nothing was there

        addi    s2, s2, 1
        sw      s2, given, t0
        la      a0, here
        call    print
        mv      a0, s2
        call    print_number
        la      a0, line_end
        call    print
        mv      t6, s0
        j       resume                  # sepc is the same: try again

refuse:
        la      a0, refused
        call    print
finished:
        li      t0, FINISH              # end the emulation
        li      t1, 0x5555
        sw      t1, 0(t0)
        j       .

service:                                # the only one: print a0
        lw      t0, PC(s0)
        addi    t0, t0, 4               # go on after the ecall
        sw      t0, PC(s0)
        mv      s1, a0
        la      a0, sum
        call    print
        mv      a0, s1
        call    print_number
        la      a0, line_end
        call    print
        mv      t6, s0
        j       resume

${SAME}
# ---- output ----

${PRINT}
${NUMBER}
# print a0 with 8 hexadecimal digits
print_hex:
        li      t0, SERIAL
        li      t1, 8
1:      srli    t2, a0, 28
        slli    a0, a0, 4
        li      t3, 10
        bltu    t2, t3, 2f
        addi    t2, t2, 39              # from the digits to the letters
2:      addi    t2, t2, '0'
        sb      t2, 0(t0)
        addi    t1, t1, -1
        bnez    t1, 1b
        ret

# ---- the program, which sees itself at 0x40000000 ----

        .balign 4096
program:
        li      s0, HEAP
        li      t0, 20
        sw      t0, 0(s0)               # fault: the first page
        li      t0, 1
        sw      t0, 4(s0)               # the same page, so no fault
        li      s1, HEAP + 0x3000
        lw      t0, 0(s1)               # fault: a new page has zeros
        addi    t0, t0, 21
        sw      t0, 0(s1)
        li      s2, HEAP + 0xf008
        sw      zero, 0(s2)             # fault

        lw      a0, 0(s0)
        lw      t0, 4(s0)
        add     a0, a0, t0
        lw      t0, 0(s1)
        add     a0, a0, t0
        ecall                           # print the sum
        li      s0, 0x60000000
        lw      a0, 0(s0)               # not in the heap
        ecall
        .balign 4096

        .section .rodata
fault:  .asciz "Fault at 0x"
here:   .asciz ": here is page "
refused: .asciz ": not allowed. The program ends.\\n"
sum:    .asciz "The sum is "
line_end: .asciz ".\\n"

        .data
        .balign 4
given:  .word   0                       # pages that are given away
frame:  .space  132

        .bss
        .balign 4096
root:   .space  4096
code_table: .space 4096
heap_table: .space 4096
pages:  .space  4096 * PAGES
        .space  512
stack_end:
`,
  },
]
