/* Addresses as in the simulator, but 0x80000000 higher, because the RAM of the "virt" board begins there. */
ENTRY(__boot)
SECTIONS
{
    .boot 0x80000000 : { start.o(.boot) }

    .text 0x80010000 : { *(.text*) }
    .rodata ALIGN(16) : { *(.rodata*) }
    ASSERT(. <= 0x80030000, "Code does not fit in 128 KB")
    .library.code 0x80030000 : { *(.library.code) }

    .data 0xa0000000 : { *(.data*) *(.sdata*) }
    .bss ALIGN(8) : { *(.bss*) *(.sbss*) *(COMMON) }
    ASSERT(. <= 0xa0010000, "Data does not fit in 64 KB")
    .library.data 0xa0010000 : { *(.library.data) }
}
