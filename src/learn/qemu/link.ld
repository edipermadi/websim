/* The memory of QEMU's mps2-an385 board. */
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
        KEEP(*(.init)) KEEP(*(.fini))
        *(.rodata*)
    } > CODE
    .ARM.exidx : { __exidx_start = .; *(.ARM.exidx*) __exidx_end = .; } > CODE

    .data : { *(.data*) } > RAM
    .bss :
    {
        __bss_start__ = .;
        *(.bss*) *(COMMON)
        . = ALIGN(4);
        __bss_end__ = .;
    } > RAM

    . = ALIGN(8);
    __end__ = .;                        /* the heap starts here ... */
    end = .;
    stack_top = ORIGIN(RAM) + LENGTH(RAM);  /* ... and the stack at the top */
}
