/* Addresses as in the simulator. AT says where QEMU loads each part into the RAM of the "virt" board; start.s sets up the MMU to match. */
ENTRY(__boot)
SECTIONS
{
    .boot 0x40080000 : { start.o(.boot) }

    .text 0x00400000 : AT(0x40200000) { *(.text*) }
    .rodata ALIGN(16) : AT(ADDR(.rodata) + 0x3fe00000) { *(.rodata*) }
    ASSERT(. <= 0x00420000, "Code does not fit in 128 KB")
    .library.code 0x00420000 : AT(0x40220000) { *(.library.code) }

    .data 0x20000000 : AT(0x40400000) { *(.data*) }
    .bss ALIGN(16) : AT(ADDR(.bss) + 0x20400000) { *(.bss*) *(COMMON) }
    ASSERT(. <= 0x20010000, "Data does not fit in 64 KB")
    .library.data 0x20010000 : AT(0x40410000) { *(.library.data) }
}
