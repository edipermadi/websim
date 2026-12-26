/** The files of the lesson on GNU tools. They have been tried with GCC 14 and QEMU 10. */
export const MAIN = `        .equ UART, 0x10000000   # a byte stored here is printed
        .equ POWER, 0x100000    # storing 0x5555 here ends QEMU

        .text
        .globl _start, sum
_start:
        la      sp, stack_top
        la      a0, text
        call    print_text
        la      a0, values
        li      a1, 4
        call    sum
        call    print_number
        li      a0, '\\n'
        call    print_char
        li      t0, POWER
        li      t1, 0x5555
        sw      t1, 0(t0)
1:      j       1b

# a0 = sum of the a1 words at a0
sum:
        li      t0, 0
1:      lw      t1, 0(a0)
        add     t0, t0, t1
        addi    a0, a0, 4
        addi    a1, a1, -1
        bnez    a1, 1b
        mv      a0, t0
        ret

# print the character a0
print_char:
        li      t0, UART
        sb      a0, 0(t0)
        ret

# print the string at a0
print_text:
        addi    sp, sp, -16
        sw      ra, 12(sp)
        sw      s0, 8(sp)
        mv      s0, a0
1:      lbu     a0, 0(s0)
        beqz    a0, 2f
        call    print_char
        addi    s0, s0, 1
        j       1b
2:      lw      s0, 8(sp)
        lw      ra, 12(sp)
        addi    sp, sp, 16
        ret

# print the unsigned number a0
print_number:
        addi    sp, sp, -16
        sw      ra, 12(sp)
        sw      s0, 8(sp)
        li      t0, 10
        remu    s0, a0, t0
        divu    a0, a0, t0
        beqz    a0, 1f
        call    print_number
1:      addi    a0, s0, '0'
        call    print_char
        lw      s0, 8(sp)
        lw      ra, 12(sp)
        addi    sp, sp, 16
        ret

        .section .rodata
text:   .asciz  "The sum is "

        .data
        .balign 4
values: .word   10, 20, 30, 40
`
export const LINK = `ENTRY(_start)
SECTIONS
{
  . = 0x80000000;               /* where RAM begins */
  .text   : { *(.text*) }
  .rodata : { *(.rodata*) }
  . = ALIGN(4096);
  .data   : { *(.data*) *(.sdata*) }
  .bss    : { *(.bss*) *(.sbss*) }
  . = ALIGN(16);
  . = . + 0x4000;               /* 16 KB of stack */
  stack_top = .;
}
`
export const MAKEFILE = `CC   = riscv64-unknown-elf-gcc
QEMU = qemu-system-riscv32 -machine virt -bios none -nographic

main.elf: main.s link.ld
	$(CC) -g -march=rv32im -mabi=ilp32 -nostdlib -T link.ld main.s -o main.elf

run: main.elf
	$(QEMU) -kernel main.elf

debug: main.elf
	$(QEMU) -kernel main.elf -S -s

gdb: main.elf
	gdb-multiarch main.elf -ex 'target remote :1234'

.PHONY: run debug gdb
`
