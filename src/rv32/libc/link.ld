/* Where the C library is: after 128 KB for the program, and its data above the stack. In QEMU, all is SHIFT higher, because its RAM begins at 0x80000000. */
SECTIONS
{
    . = 0x00030000 + SHIFT;
    .text : {
        *(.text*) *(.rodata*) *(.srodata*)
        . = ALIGN(8);
        __bothinit_array_start = .; __bothinit_array_end = .;
        __init_array_start = .; __init_array_end = .;
        __fini_array_start = .; __fini_array_end = .;
    }
    . = 0x20010000 + SHIFT;
    /* errno and the like. They come first, because tp points to them. */
    .tdata : { *(.tdata*) *(.tbss*) . = ALIGN(16); }
    .data : { *(.data*) *(.sdata*) . = ALIGN(16); }
    .bss : { *(.sbss*) *(.bss*) *(COMMON) . = ALIGN(16); }
    __heap_start = .;
    __heap_end = 0x20020000 + SHIFT;
    /DISCARD/ : { *(.eh_frame*) *(.init*) *(.fini*) }
}
