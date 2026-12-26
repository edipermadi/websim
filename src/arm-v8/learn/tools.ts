/** The files of the lesson on GNU tools. The tests build all of them, and run those for QEMU. */
export const LINUX = `        .global _start
_start:
        mov     x0, #1          // the screen
        adr     x1, message
        mov     x2, #length
        mov     x8, #64         // write
        svc     #0

        mov     x0, #0          // exit code
        mov     x8, #93         // exit
        svc     #0

message:
        .ascii  "Hello from A64\\n"
        .equ    length, . - message
`
export const MAIN = `        .equ    UART, 0x09000000        // a byte stored here is printed

        .text
        .global _start, sum
_start:
        ldr     x0, =stack_top
        mov     sp, x0
        ldr     x0, =text
        bl      print_text
        ldr     x0, =values
        mov     x1, #4
        bl      sum
        bl      print_number
        mov     w0, #'\\n'
        bl      print_char
        ldr     x0, =0x84000008         // "system off" for the firmware
        hvc     #0
1:      b       1b

// x0 = sum of the x1 doublewords at x0
sum:
        mov     x2, #0
1:      ldr     x3, [x0], #8
        add     x2, x2, x3
        subs    x1, x1, #1
        b.ne    1b
        mov     x0, x2
        ret

// print the character w0
print_char:
        ldr     x1, =UART
        strb    w0, [x1]
        ret

// print the string at x0
print_text:
        stp     x19, x30, [sp, #-16]!
        mov     x19, x0
1:      ldrb    w0, [x19], #1
        cbz     w0, 2f
        bl      print_char
        b       1b
2:      ldp     x19, x30, [sp], #16
        ret

// print the unsigned number x0
print_number:
        stp     x19, x30, [sp, #-16]!
        mov     x1, #10
        udiv    x2, x0, x1
        msub    x19, x2, x1, x0
        mov     x0, x2
        cbz     x0, 1f
        bl      print_number
1:      add     w0, w19, #'0'
        bl      print_char
        ldp     x19, x30, [sp], #16
        ret

        .section .rodata
text:   .asciz  "The sum is "

        .data
        .balign 8
values: .xword  10, 20, 30, 40
`
export const LINK = `ENTRY(_start)
SECTIONS
{
  . = 0x40080000;               /* in RAM, which begins at 0x40000000 */
  .text   : { *(.text*) }
  .rodata : { *(.rodata*) }
  . = ALIGN(0x10000);           /* data apart from code */
  .data   : { *(.data*) }
  .bss    : { *(.bss*) }
  . = ALIGN(16);
  . = . + 0x4000;               /* 16 KB of stack */
  stack_top = .;
}
`
export const MAKEFILE = `CROSS = aarch64-linux-gnu-
QEMU  = qemu-system-aarch64 -machine virt -cpu cortex-a53 -nographic

main.elf: main.s link.ld
	$(CROSS)as -g main.s -o main.o
	$(CROSS)ld -T link.ld main.o -o main.elf

run: main.elf
	$(QEMU) -kernel main.elf

debug: main.elf
	$(QEMU) -kernel main.elf -S -s

gdb: main.elf
	gdb-multiarch main.elf -ex 'target remote :1234'

.PHONY: run debug gdb
`
