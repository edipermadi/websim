# websim

> [!NOTE]
> This project is 100% vibe coded using [Claude Code](https://claude.com/claude-code).

Instruction set simulators for 32-bit ARM (ARM and Thumb-2), 64-bit ARM (A64) and RISC-V (RV32IMAFDC with bit manipulation) that run entirely in the browser. Write assembly, step through it, and inspect every register, flag, memory byte and encoded bit.

**Try it online: <https://edipermadi.github.io/websim/>**

[ARM simulator](https://edipermadi.github.io/websim/arm-v7/) · [64-bit ARM simulator](https://edipermadi.github.io/websim/arm-v8/) · [RISC-V simulator](https://edipermadi.github.io/websim/rv32/) · [ARM course](https://edipermadi.github.io/websim/arm-v7/learn/) · [64-bit ARM course](https://edipermadi.github.io/websim/arm-v8/learn/) · [RISC-V course](https://edipermadi.github.io/websim/rv32/learn/) · [Thumb-2 reference](https://edipermadi.github.io/websim/arm-v7/thumb-2/) · [ARM reference](https://edipermadi.github.io/websim/arm-v7/arm/) · [A64 reference](https://edipermadi.github.io/websim/arm-v8/reference/) · [RV32 reference](https://edipermadi.github.io/websim/rv32/reference/)

Built with TypeScript and Vue 3, and deployed as a static site on GitHub Pages.

There is one simulator per architecture, and more are planned. `index.html` is the page that lists them; ARM v7 is served from `arm-v7/`, ARM v8 from `arm-v8/` and RV32 from `rv32/`. All have a course and instruction references.

The ARM course is at `arm-v7/learn/`: 86 lessons in three levels, from beginner to advanced, that cover every instruction of both references: Thumb-2, ARM state, DSP, floating point and NEON. They come with exercises that are checked in the page, including bug hunts in broken code. Lessons and exercises are data in `src/learn/lessons.ts` and the `*-lessons.ts` files beside it, and the tests check that no instruction is left out and that the values in the comments are right. `check.ts` runs a learner's code on the simulator core. For a failed check, `reproduce.ts` builds a program that repeats it in the simulator, and a button there brings the fixed code back to the exercise. Progress stays in the browser. `src/learn/qemu` holds the files that the course offers for running a program with newlib's `printf` in QEMU and debugging it with GDB.

The RV32 course at `rv32/learn/` has 75 lessons in the same three levels and 156 exercises, and covers all of RV32IM, atomic instructions, floating point (F, D and Zfh), bit manipulation, compressed instructions, code that writes code, vectors, writing a small kernel in machine mode, and virtual memory. Its lessons are in `src/rv32/learn/` (`beginner.ts`, `intermediate.ts`, `floats.ts`, `advanced.ts`, `kernel.ts`, `virtual.ts`, `extensions.ts` and `vectors.ts`), with a `check.ts` and `reproduce.ts` for its registers and calling convention. All courses use the same page: `src/learn/course.ts` describes what a course has to supply.

The A64 course at `arm-v8/learn/` has 60 lessons and 119 exercises, from the first program to vectors, atomics and switching tasks. It uses or explains every article of the A64 reference, floating point and NEON included. Its lessons are in `src/arm-v8/learn/`, and `tools.ts` there holds the files for building a program with GNU tools and running it in QEMU.

Two instruction references come with the ARM simulator: ARM (A32) at `arm-v7/arm/` and Thumb-2 at `arm-v7/thumb-2/`. Each has one article per instruction, NEON included, with syntax, operation, flags, encodings and a runnable example. The text is in `src/thumb2/`; `src/arm/` holds what differs in ARM state. Encodings and example results are computed by the simulator core.

The RV32 reference at `rv32/reference/` has an article for every RV32IM instruction and pseudo-instruction and for the extensions A, F, D, C, Zfh, Zifencei, Zba, Zbb, Zbc, Zbs, Zcb and Zicond and the integer part of V, and chapters on topics such as the calling convention, instruction formats, working without flags, traps, memory protection and interrupts. Its text is in `src/rv32/book/`, and it uses the same page as the ARM references: `kit.ts` there supplies the assembler and CPU.

The A64 reference at `arm-v8/reference/` is built the same way in `src/arm-v8/book/`. It has articles for every instruction and alias that the assembler knows, floating point and NEON included, with chapters on topics such as constants, addressing, vectors, rounding and sharing memory between cores. Its syntax lines are filled in and assembled to draw the encodings, so a line that the assembler does not accept fails the tests. The syntax of vector instructions is made from the assembler's own table by `vector-forms.ts`.

Every reference can also decode machine code: enter hex, at `#decode` or in the search box, to see the instructions and their fields. The code stays in the address, so a decoded instruction can be linked.

## Features

- Macros, `.rept`, `.irp` and `.if` as in GNU `as`, on all three architectures
- Assembler using GNU `as` syntax. For ARM, unified syntax: ARM and Thumb state, literal pools, IT blocks, local labels, expressions, `.req` and automatic 16/32-bit encoding selection
- Executes the encoded machine code, not the source text
- Run at several speeds, step, step over, **step back** (up to 20,000 instructions), breakpoints, and watches that pause when a register or a place in memory changes
- On ARM, Cortex-M exceptions: vector table, SysTick, NVIC, priorities, fault handlers and both stacks
- On RV32, machine and user mode: trap handlers, memory protection, the timer and software interrupts of QEMU's `virt` board
- Registers and memory can be edited while a program is paused, and step back undoes that too
- `printf`, `memcpy` and other functions of a C library (newlib on ARM v7 and v8, picolibc on RV32), a serial port, and a download that runs the same program in QEMU
- Editor help from the references: suggestions while typing (Tab accepts), and explanations under the mouse, with the current value of registers and labels
- On ARM v7, a cookbook of 15 small tasks, each solved in pure Thumb-2 and in pure ARM code
- On ARM v8, a cookbook of 22 small tasks with text, arrays, numbers and data structures; six of them are also solved with NEON, to compare the number of instructions
- On RV32, a cookbook of the same 22 tasks, and seven more, such as CRC-32, multiplying matrices and mixing pictures; seven are also solved with the bit manipulation extensions, and ten with vectors
- Format lines up labels, instructions, operands and comments without changing the program
- The editor and the pane with memory and machine code can be maximized
- Panes can be resized with the dividers between them; the page remembers it, and "Reset layout" undoes it
- On ARM v7, the program as ARM and as Thumb-2 code side by side, line by line, with the size of both
- Bit-by-bit view of the next instruction, plus machine code, memory and stack views; memory shows as bytes, halfwords, words or doublewords, in hex, signed, unsigned or as floats
- Share a program as a link; the code stays in the URL fragment

## ARM v7

The source selects the target:

| Target | Selected by | Runs |
| --- | --- | --- |
| ARMv7-M (Cortex-M3) | Default, or `.cpu cortex-m3` | Thumb-2 |
| Cortex-M4, Cortex-M7 | `.cpu cortex-m4`, `.cpu cortex-m7`, or any floating-point or DSP instruction | Thumb-2, DSP and floating point |
| ARMv7-A user mode (Cortex-A15) | `.arm`, or `.cpu cortex-a15` | 32-bit ARM, Thumb-2, DSP, floating point and NEON, switching with `bx` and `blx` |

As in GNU `as`, naming a Cortex-A CPU starts in ARM state; add `.thumb` to change that. All targets cover the integer instruction set and share one memory map.

### DSP and packed instructions

The Cortex-M4, Cortex-M7 and ARMv7-A targets have the packed instructions on core registers (`uadd8`, `qsub16`, `sel`, `usad8`, `pkhbt`, `sxtab16` and so on), the halfword and dual multiplies (`smlabb`, `smlad`, `smlald`, `smmul`), saturating arithmetic (`qadd`, `qdsub`) and `umaal`, with the Q and GE flags. The Cortex-M3 does not have them: using one with `.cpu cortex-m3` is an error.

### Floating point

| FPU | Selected by | Precision |
| --- | --- | --- |
| Cortex-M4 | `.fpu fpv4-sp-d16` | Single |
| Cortex-M7 | `.fpu fpv5-d16` | Single and double, `d0`-`d15` |
| Cortex-A15 | `.fpu neon-vfpv4` | Single and double, `d0`-`d31`, plus NEON |

`.fpu` is optional here because naming the CPU is enough, but GNU `as` needs it. Arithmetic follows IEEE 754 as the hardware does: all four rounding modes, exception flags, NaN propagation, flush-to-zero, default NaN and fused multiply-add. The FPU is already enabled at reset, while real hardware needs start-up code for that.

`vcvtb` and `vcvtt` convert half precision, in the IEEE or alternative format. The FPv5 additions (`vsel`, `vmaxnm`, `vminnm`, `vrint`, `vcvta` and similar) are only on the Cortex-M7, as on hardware.

### Exceptions

On the ARMv7-M targets, a program turns exceptions on by writing the address of its vector table to `VTOR` (`0xe000ed08`). Entry, exit and nesting follow the architecture: the stack frame with its alignment and postponed floating-point part, `EXC_RETURN`, `MSP` and `PSP`, priorities with 4 bits and grouping, `PRIMASK`, `BASEPRI` and `FAULTMASK`, escalation to HardFault, fault status registers, unprivileged code, SysTick and 32 interrupts that software can raise.

Until `VTOR` is written, a fault stops the program and `svc` calls the simulator services below. The same holds for a fault or `svc` whose vector is 0. SysTick counts one per instruction, so every run is the same, and `wfi` skips to the next interrupt.

### NEON

ARMv7-A programs can use NEON (Advanced SIMD) in both ARM and Thumb state: the integer, polynomial and `f32` instructions, half-precision conversions, and `vld1`-`vld4` and `vst1`-`vst4`. As on hardware, NEON float arithmetic always rounds to nearest and flushes denormals to zero, and saturation sets the QC flag. Cortex-M has no NEON, so using it there is an error.

An address with an alignment, such as `[r0:128]`, faults when it is not aligned. NEON instructions cannot be conditional in ARM state.

### C library, serial port and QEMU

An ARM v7 program can call functions of newlib, such as `printf`, `puts`, `memcpy`, `strlen`, `malloc` and `qsort`, with `bl`. This is the real newlib-nano, linked by `tests/generate-libc.mjs` into `src/core/libc/image.ts` and executed like any other code. It is loaded only if the program uses it, and labels of the program come first. Returning from the program then calls `exit`.

The library prints through the serial port of the matching QEMU board, which programs can also use directly: a CMSDK UART at `0x40004000` on ARMv7-M (`mps2-an385`) and a PL011 at `0x1c090000` on ARMv7-A (`vexpress-a15`). It has no delays or interrupts.

What is typed below the output arrives at the serial port, where `scanf`, `getchar`, the services `svc #7` to `svc #9` and the program itself can read it. The program waits until there is input, and stepping back makes it unread again.

The **QEMU** button downloads the program with start code, linker script and Makefile (from `src/qemu`), so that `make run` runs it in QEMU with the same library and the same `svc` services. Programs with their own vector table have to handle `svc` themselves there. The notices of newlib are in `public/licenses/newlib.txt`.

### Big-endian data

`setend be` makes data accesses big-endian on ARMv7-A until `setend le`, including floating-point and NEON loads and stores. Instructions and `.word` data stay little-endian, so literals loaded with `ldr r0, =value` arrive byte-swapped in that mode, as on hardware.

| Address | Contents |
| --- | --- |
| `0x00008000` | `.text` and `.rodata`, 128 KB, read-only |
| `0x00018000` | The C library, if used, which leaves 64 KB for the program |
| `0x20000000` | `.data`, then `.bss`, 64 KB of RAM |
| `0x20010000` | Initial `sp`; above it 32 KB for the data and heap of the C library, if used |

Execution starts at `_start`, or `main`, or the first instruction. A program ends with `svc #0`, or by returning to the initial `lr`.

| Call | Effect |
| --- | --- |
| `svc #0` | Exit with code `r0` |
| `svc #1` | Print the character in `r0` |
| `svc #2` | Print `r0` as a signed integer |
| `svc #3` | Print the zero-terminated string at `r0` |
| `svc #4` | Print `r0` in hexadecimal |
| `svc #5` | Print `s0` as a decimal number |
| `svc #6` | Print `d0` as a decimal number |
| `svc #7` | Wait for a character and put it in `r0` |
| `svc #8` | Wait for a line and store it at `r0`, whose size is in `r1`; `r0` becomes its length |
| `svc #9` | Wait for a line and put the integer in it in `r0` |
| `bkpt #0xAB` (ARMv7-M), `svc #0x123456` (ARM), `svc #0xAB` (Thumb on ARMv7-A) | Semihosting: `SYS_WRITEC`, `SYS_WRITE0`, `SYS_READC`, `SYS_EXIT`, `SYS_EXIT_EXTENDED` |

Not modelled: exceptions and privileged modes on ARMv7-A, peripherals other than the serial port, the MPU and MMU, and cycle timing. Coprocessor instructions assemble and decode, but only the CP15 registers open to user code work on ARMv7-A (the thread ID registers and the ARMv6 barriers); the rest fault, as they do on hardware.

## ARM v8

The integer instructions of A64 (AArch64) that user-mode code can use on ARMv8.0-A, and those for exceptions at EL1, with CRC-32, exclusive and ordered memory access, the atomics of ARMv8.1 (`ldadd`, `swp`, `cas` and so on), and the usual aliases, such as `cmp`, `cset` and `ubfx`. `ldr x0, =value` uses a literal pool, as in GNU `as`.

| Address | Contents |
| --- | --- |
| `0x00400000` | `.text` and `.rodata`, 128 KB, read-only |
| `0x20000000` | `.data`, then `.bss`, 64 KB of RAM |
| `0x20010000` | Initial `sp` |
| `0x09000000` | Serial port, a PL011 |
| `0x00420000`, `0x20010000` | Code and data of the C library, if the program calls it |

Execution starts at `_start`, or `main`, or the first instruction. A program ends with an exit call, or by returning to the initial `x30`.

| Call | Effect |
| --- | --- |
| `svc #0`, `x8` = 64 | Linux `write`: print `x2` bytes from the address in `x1`, with `x0` = 1 |
| `svc #0`, `x8` = 93 | Linux `exit` with the code in `x0` |
| `svc #1` | Print the character in `x0` |
| `svc #2` | Print `x0` as a signed integer |
| `svc #3` | Print the zero-terminated string at `x0` |
| `svc #4` | Print `x0` in hexadecimal |
| `svc #5`, `svc #6` | Print the number in `s0` or `d0` |
| `svc #7` | Wait for a character and put it in `x0` |
| `svc #8` | Wait for a line and store it at `x0`, whose size is in `x1`; `x0` becomes its length |
| `svc #9` | Wait for a line and put the integer in it in `x0` |
| `hlt #0xf000` | Semihosting: `SYS_WRITEC`, `SYS_WRITE0`, `SYS_READC`, `SYS_EXIT`, `SYS_EXIT_EXTENDED` |

`brk` pauses the program. Unaligned loads and stores work, except for exclusive and ordered ones, and `sp` must be a multiple of 16 when it is used as an address.

Constants that do not fit are errors, also where GNU `as` cuts them off, and so are register choices that the architecture calls unpredictable, such as `ldr x0, [x0], #8`. Not modelled: the levels above EL1, the MMU, caches and timing.

**EL1 and exceptions.** A program that contains an instruction for EL1 (`eret`, `msr` to `daifset`, `daifclr` or `spsel`, or access to a register such as `vbar_el1`) starts at EL1; all others run in user mode. The system registers are `vbar_el1`, `elr_el1`, `spsr_el1`, `esr_el1`, `far_el1`, `tpidr_el1`, `mpidr_el1`, `currentel`, `daif`, `spsel` and `sp_el0`. Until the program writes to `vbar_el1`, the simulator answers `svc` and stops at faults. Afterwards, all exceptions go to its vector table. EL0 cannot use the serial port or semihosting, and EL1 cannot run code from RAM. The register panel shows the level, and has a view of the system registers.

**Timers and interrupts.** Programs that start at EL1 have the virtual and the physical timer (`cntv_*`, `cntp_*`), and the GICv2 of the `virt` board at `0x08000000` and `0x08010000`, with priorities, nesting and interrupts that software causes. The serial port can interrupt too, when input arrives or output has been sent. The counter goes up by one per instruction, so every run is the same. `wfi` and a branch to itself skip to the next interrupt, or stop the program if none can arrive. `cntvct_el0` and `cntfrq_el0` work in all programs. Not modelled: interrupts of group 1, edge-triggered inputs and separate deactivation; using them stops the program with a message.

Floating point and NEON are complete for ARMv8.0: single and double precision, conversions from and to half precision, and all vector instructions, including `ld1`-`ld4` and `st1`-`st4`. `fpcr` sets the rounding mode, flushing of denormals, default NaNs and the alternative half-precision format; `fpsr` collects the exception flags and saturation. The registers are shown under **Floating point and vectors**. The optional instructions for AES, SHA-1 and SHA-256 are there too, with `pmull` for doublewords. From ARMv8.2, calculations in half precision (with `.float16` for data) and the dot products `sdot` and `udot` work as well.

### C library and QEMU for ARM v8

As on ARM v7, a program can call `printf`, `scanf`, `malloc`, `qsort` and other functions of newlib with `bl`. This is the full newlib from Arm's toolchain, linked by `tests/generate-libc-a64.mjs` into `src/arm-v8/libc/image.ts`. Only making that file again needs the toolchain for `aarch64-none-elf`.

The **QEMU** button downloads the program as a project for the `virt` board (from `src/arm-v8/qemu`). It contains the same library image, so `make run` needs only `make`, `binutils-aarch64-linux-gnu` and `qemu-system-aarch64`, and no C compiler. Its start code maps the memory of the board to the addresses of the simulator, and answers the same `svc` services. Programs for EL1 start there at EL1, too. The notices of newlib are in the project, too.

## RV32

The base integer instruction set (RV32I) with multiplication and division (M), and the usual pseudo-instructions of GNU `as`, such as `li`, `la`, `call` and `beqz`.

The extensions Zba, Zbb, Zbs (bit manipulation), Zbc (multiplication without carries) and Zicond (conditional zero) are always available, while GNU `as` needs `-march` or `.option arch, +zbb`. As there, `sext.b`, `sext.h` and `zext.h` are two shifts unless the program turns on Zbb with `.option arch` or `.attribute arch`.

Floating point (F, D and Zfh) has single, double and half precision, all five rounding modes and the exception flags. It works without being turned on in `mstatus` first, unlike on real hardware. A switch above the registers shows `f0` to `f31`. As on hardware, a number that is smaller than its register has ones above it, and is NaN to instructions for a larger precision. The services print singles and doubles, so convert halves first.

Atomic instructions (A) are `lr.w`, `sc.w` and the nine `amo` instructions, with the endings `.aq`, `.rl` and `.aqrl`. There is one hart that keeps the order of its accesses, so the endings change nothing. The reservation of `lr.w` covers one word. It ends with `sc.w`, a store to that word, a trap or `mret`. Atomic instructions on devices fault.

Compressed instructions (C) are used after `.option rvc` or `.option arch, +c`, with the same choices as GNU `as`. Names such as `c.addi` always work. The later short forms of Zcb, such as `c.lbu`, are used after `.option arch, +zcb`. The Compare tab shows a program as RV32IM and as RV32IMC side by side, with the size of each.

The vector extension (V) is complete. There are `vsetvli` and its two relatives, all loads and stores, integer arithmetic with elements of 8 to 64 bits, `vzext`, `vsext` and the copies, comparisons, carries, masks, reductions, slides, `vrgather` and `vcompress`. Widening and narrowing arithmetic, fixed point with `vxrm` and `vxsat`, and floating point in half (Zvfh), single and double precision are there as well. A register has 128 bits, as in QEMU by default, and `vlenb` tells the size. Vectors are on from the start, unlike on real hardware. Elements in the tail and those that the mask leaves out are never changed, as in QEMU. Reserved combinations, such as `v0` as a mask and an operand at once, are illegal instructions. Each element must be aligned to its size. If an element cannot be loaded or stored, a trap handler finds its number in `vstart`, and the program can go on from there. The code is in `src/rv32/vector-isa.ts`, `src/rv32/vector.ts` and `src/rv32/vector-float.ts`.

A program can write instructions to RAM and run them. `fence.i` (Zifencei) has no effect, since every instruction from RAM is read again each time.

| Address | Contents |
| --- | --- |
| `0x00010000` | `.text` and `.rodata`, 128 KB, read-only |
| `0x20000000` | `.data`, then `.bss`, 64 KB of RAM |
| `0x20010000` | Initial `sp` |

Execution starts at `_start`, or `main`, or the first instruction. A program ends with an exit service, or by returning to the initial `ra`. `ecall` runs the service whose number is in `a7`, with the numbers of the RARS simulator:

| `a7` | Effect |
| --- | --- |
| 1, 36 | Print `a0` as a signed or unsigned integer |
| 2 | Print the single-precision number in `fa0` |
| 3 | Print the double-precision number in `fa0` |
| 4 | Print the zero-terminated string at `a0` |
| 5, 6, 7 | Read a line with an integer into `a0`, or a single- or double-precision number into `fa0` |
| 8 | Read a line to the address in `a0`, at most `a1` bytes with the zero at the end |
| 12 | Read a character into `a0` |
| 11 | Print the character in `a0` |
| 34, 35 | Print `a0` in hexadecimal or binary |
| 64 | Print `a2` bytes from the address in `a1`, with `a0` = 1 |
| 10, 93 | Exit; 93 takes a code in `a0` |

`ebreak` pauses the program. Between `slli zero, zero, 0x1f` and `srai zero, zero, 7` it is a semihosting call instead, so the same program can run in QEMU.

Misaligned loads, stores and jumps stop with an error, while some hardware allows misaligned data. Not modelled: timing, and the memory that a CPU has for translations.

Programs start in machine mode. Once a program writes the address of a handler to `mtvec`, all traps go there: `ecall`, `ebreak`, faults and interrupts. Until then, the simulator answers `ecall` and stops at faults. `mret` goes to supervisor or user mode, which can use only the memory that `pmpcfg0` to `pmpcfg3` and `pmpaddr0` to `pmpaddr15` allow. The devices are at the addresses of QEMU's `virt` board:

| Address | Device |
| --- | --- |
| `0x00100000` | Ends the program: store `0x5555`, or `0x3333` with a code in the upper half |
| `0x02000000` | `msip`, `mtimecmp` (`+0x4000`) and `mtime` (`+0xbff8`); one count for each instruction |
| `0x0c000000` | PLIC, the interrupt controller, for one hart, with registers for machine mode and for supervisor mode. Its only source is the serial port, number 10 |
| `0x10000000` | Serial port, a 16550 with its eight registers |

What is typed below the output arrives at the serial port, for the program and for the services that read. The program waits when only input can wake it, and stepping back makes the input unread again. The System view says which switch still holds back the interrupt. Speed, format and the loop-back test mode are not modelled, and input that is not read never gets lost. `src/rv32/serial.ts` and `src/rv32/plic.ts` have these two devices.

`wfi` skips ahead to the next timer interrupt, or waits for input. `src/rv32/csr.ts` has the registers and the rules of the memory protection. `tests/qemu-rv32-machine.test.ts` compares random kernels with QEMU; set `SEEDS` to run more of them. The simulator follows the specification where QEMU does not: `mret` to user mode without any memory protection succeeds, and the first instruction there fails. The PLIC asks again after completion if bytes are left, a claim ignores the threshold, only enabled sources can be completed, and of several interrupts the external one comes first, then software, then the timer.

Supervisor mode has its own trap registers and `sret`. `medeleg` and `mideleg` leave traps to it. There is no `stimecmp`: machine mode passes the timer on through `mip`. With `satp`, supervisor and user mode have virtual memory with two levels of tables (Sv32), superpages included; `src/rv32/paging.ts` walks them. If `A` is 0 in an entry, or `D` at a store, that is a page fault (Svade), while QEMU sets the bits by default. The simulator looks at the tables for every access, so `sfence.vma` has no effect and a missing one does not show. The memory view and the listing use physical addresses, and the source follows the program to where its code is.

`tests/qemu-rv32-vector.test.ts` compares random vector instructions with QEMU, and the estimates `vfrec7.v` and `vfrsqrt7.v` for all 65536 values of the upper 16 bits. The random ones come with all types, masks, `vstart`, registers that do not fit, and memory that cannot be used. Where QEMU 10 differs, the simulator follows the specification: `v0` cannot be the mask and a source of numbers at once, which QEMU allows for stores, comparisons, carries and reductions, one register cannot be read as two widths, which QEMU allows for widening sums and in the later fields of indexed segment stores, and a load such as `vle8ff.v` also ends early at memory that only the memory protection forbids. QEMU itself crashes if `vstart` is beyond the end of a load of whole registers.

`tests/qemu-rv32-supervisor.test.ts` compares random page tables, delegation and instructions in all three modes with QEMU; `SEEDS` sets how many kernels, and `FIRST` where to start. Where QEMU differs, the simulator follows the specification: external interrupts come before software and timer interrupts in supervisor mode, too, and an atomic instruction on a page without `W` is a page fault even if the memory protection also forbids the load.

### C library and QEMU for RV32

A program can call `printf`, `scanf`, `malloc`, `qsort` and other functions with `call`, as on ARM. The library is picolibc, which comes from newlib and which Debian has for RISC-V. `tests/generate-libc-rv32.mjs` links it into `src/rv32/libc/image.ts`; only making that file again needs `gcc-riscv64-unknown-elf` and `picolibc-riscv64-unknown-elf`. It is built for RV32IMFD, without compressed instructions, and doubles are passed in floating-point registers.

The **QEMU** button downloads the program as a project for the `virt` board (from `src/rv32/qemu`). `make run` needs only `make`, `binutils-riscv64-unknown-elf` and `qemu-system-riscv32`, and no C compiler. Programs start without address translation and the RAM of the board begins at `0x80000000`, so there everything is `0x80000000` higher than in the simulator. The image lists the words that contain an address, and the project gets a library with those changed. Programs that write addresses of their own code or data as numbers do not work there. The start code answers the same `ecall` services, until the program sets `mtvec`. They take physical addresses, also from a program with page tables. The notices of picolibc are in the project.

## Development

```sh
npm install
npm run dev      # local server; open /arm-v7/, /arm-v8/ or /rv32/
npm test
npm run build    # type-check and build to dist/
```

The cookbook is in `src/cookbook.ts`; the tests check that each recipe uses only its instruction set and prints what it should. The one for A64 is in `src/arm-v8/cookbook.ts`; its tests also check the edges, such as empty strings, and the numbers of instructions in the comments. The one for RV32 is in `src/rv32/cookbook.ts` and has the same kind of tests.

The page, editor, memory and stack views are shared. `src/arch.ts` defines what an architecture supplies: its CPU, assembler, examples, and register, inspector and reference views. `src/arm-v7.ts`, `src/arm-v8/arch.ts` and `src/rv32/arch.ts` do so.

`src/format.ts` lays out programs; the tests check that every example still assembles to the same bytes.

`src/editor-help.ts` has the suggestions and explanations of the editor, for the simulators and the courses. Its texts are the articles and tables of the references.

The ARM core in `src/core` has no DOM or Vue dependency. `source.ts`, `expr.ts` and `bits.ts` there are shared with ARM v8 and RV32, whose cores are `isa.ts`, `assembler.ts` and `machine.ts` in `src/arm-v8` and `src/rv32`. ARM v8 also uses `softfloat.ts` and the lane arithmetic of `neon.ts`. In `src/arm-v8`, `simd.ts` is one table of floating-point and vector instructions for the assembler, decoder and disassembler, and `vector-unit.ts` executes them.

| File | Role |
| --- | --- |
| `assembler.ts`, `encoder.ts`, `encoder-arm.ts`, `encoder-vfp.ts`, `encoder-neon.ts`, `operands.ts`, `expr.ts` | Source to machine code |
| `decoder.ts`, `decoder-arm.ts`, `decoder-vfp.ts`, `decoder-neon.ts` | Machine code to decoded instructions |
| `machine.ts` | CPU state, memory, execution, exception entry and return, and undo |
| `system.ts` | ARMv7-M system registers: exception state and priorities, NVIC, SysTick, fault status |
| `vfp.ts`, `softfloat.ts` | Floating-point registers and arithmetic |
| `dsp.ts` | The DSP and packed instructions: encoding table and arithmetic |
| `neon-table.ts`, `neon.ts` | The NEON instruction table and lane arithmetic |
| `disasm.ts`, `fields.ts` | Disassembly and bit layouts |

### How it is verified

- Encodings are compared byte for byte with GNU `as` output stored in `tests/fixtures`. Regenerate it with `node tests/generate-encodings.mjs` (needs `arm-none-eabi` binutils), `node tests/generate-encodings-a64.mjs` and `node tests/generate-encodings-a64-simd.mjs` (need `aarch64-linux-gnu` binutils) and `node tests/generate-encodings-rv32.mjs` (needs `riscv64-unknown-elf` binutils). For A64, the disassembly is also compared with `objdump`.
- Execution is compared with QEMU's Cortex-M3, M4, M7 and A15 on thousands of random instructions, and exceptions on random programs that mix interrupts, priorities, faults and stacks. For A64, this includes EL1, the timers and the interrupt controller. A64 (on a Cortex-A53, and on a Cortex-A76 for later extensions) and RV32IM are compared in the same way. These tests are skipped when `qemu-system-arm`, `qemu-system-aarch64` or `qemu-system-riscv32` is not installed.
- The C library examples and most other ARM examples are built with GCC, run in QEMU and compared with the simulator, output and exit code. This needs `gcc-arm-none-eabi` and newlib. For A64 and RV32, the downloaded projects are built and run for every example.

## Deployment

`.github/workflows/pages.yml` tests, builds and deploys every push to `main`. Enable it once under **Settings → Pages → Source: GitHub Actions**.

## License

MIT
