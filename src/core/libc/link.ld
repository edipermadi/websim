/* Where the simulator keeps the C library: after 64 KB for the program, and its data above the stack. */
SECTIONS
{
    . = 0x00018000;
    .text : {
        *(.text*) *(.rodata*)
        . = ALIGN(4);
        __preinit_array_start = .; __preinit_array_end = .;
        __init_array_start = .; __init_array_end = .;
        __fini_array_start = .; __fini_array_end = .;
    }
    . = 0x20010000;
    .data : { *(.data*) . = ALIGN(8); }
    .bss : { *(.bss*) *(COMMON) . = ALIGN(8); }
    __heap_start = .;
    __heap_end = 0x20018000;
    /DISCARD/ : { *(.ARM.exidx*) *(.ARM.extab*) *(.init*) *(.fini*) }
}
