/* Where the C library is, in the simulator and in QEMU: after 128 KB for the program, and its data above the stack. */
SECTIONS
{
    . = 0x00420000;
    .text : {
        *(.text*) *(.rodata*)
        . = ALIGN(8);
        __preinit_array_start = .; __preinit_array_end = .;
        __init_array_start = .; __init_array_end = .;
        __fini_array_start = .; __fini_array_end = .;
    }
    . = 0x20010000;
    .data : { *(.data*) *(.got*) . = ALIGN(16); }
    .bss : { *(.bss*) *(COMMON) . = ALIGN(16); }
    __heap_start = .;
    __heap_end = 0x20020000;
    /DISCARD/ : { *(.eh_frame*) *(.init*) *(.fini*) *(.tm_clone*) }
}
