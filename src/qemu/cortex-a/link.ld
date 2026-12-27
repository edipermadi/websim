/* The memory of QEMU's vexpress-a15 board. */
ENTRY(__reset)
MEMORY
{
    RAM (rwx) : ORIGIN = 0x80000000, LENGTH = 64M
}

SECTIONS
{
    .text :
    {
        KEEP(*(.vectors))
        *(.text*)
        *(.rodata*)
        . = ALIGN(4);
        __preinit_array_start = .; __preinit_array_end = .;
        __init_array_start = .; __init_array_end = .;
        __fini_array_start = .; __fini_array_end = .;
    } > RAM
    .ARM.exidx : { *(.ARM.exidx*) } > RAM
    .data : { *(.data*) } > RAM
    .bss : { *(.bss*) *(COMMON) . = ALIGN(8); } > RAM

    __heap_start = .;
    stack_top = ORIGIN(RAM) + LENGTH(RAM);
    __heap_end = stack_top - 128K;
}
