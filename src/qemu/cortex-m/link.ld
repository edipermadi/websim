/* The memory of QEMU's mps2 boards. */
ENTRY(__reset)
MEMORY
{
    CODE (rx)  : ORIGIN = 0x00000000, LENGTH = 4M
    RAM  (rwx) : ORIGIN = 0x20000000, LENGTH = 4M
}

SECTIONS
{
    .text :
    {
        KEEP(*(.vectors))               /* must be at address 0 */
        *(.text*)
        *(.rodata*)
        . = ALIGN(4);
        __preinit_array_start = .; __preinit_array_end = .;
        __init_array_start = .; __init_array_end = .;
        __fini_array_start = .; __fini_array_end = .;
    } > CODE
    .ARM.exidx : { *(.ARM.exidx*) } > CODE

    /* QEMU loads .data straight into RAM. A real board has to copy it there from flash. */
    .data : { *(.data*) } > RAM
    .bss : { *(.bss*) *(COMMON) . = ALIGN(8); } > RAM

    __heap_start = .;
    stack_top = ORIGIN(RAM) + LENGTH(RAM);
    __heap_end = stack_top - 64K;
}
