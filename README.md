# websim

A 32-bit ARM and Thumb-2 instruction set simulator that runs entirely in the browser. Write assembly, step through it, and inspect every register, flag, memory byte and encoded bit.

Built with TypeScript and Vue 3, and deployed as a static site on GitHub Pages.

## Features

- Two-pass assembler using GNU `as` unified syntax: ARM and Thumb state, literal pools, IT blocks, local labels, expressions and automatic 16/32-bit encoding selection
- Executes the encoded machine code, not the source text
- Run at several speeds, step, step over, **step back** (up to 20,000 instructions) and breakpoints
- Bit-by-bit view of the next instruction, plus machine code, memory and stack views
- Share a program as a link; the code stays in the URL fragment

## Target

The source selects one of two targets:

| Target | Selected by | Runs |
| --- | --- | --- |
| ARMv7-M (Cortex-M3) | Default, or `.cpu cortex-m3` | Thumb-2 |
| ARMv7-A user mode (Cortex-A15) | `.arm`, or `.cpu cortex-a15` | 32-bit ARM and Thumb-2, switching with `bx` and `blx` |

As in GNU `as`, naming a Cortex-A CPU starts in ARM state; add `.thumb` to change that. Both targets cover the integer instruction set and share one memory map.

| Address | Contents |
| --- | --- |
| `0x00008000` | `.text` and `.rodata`, 128 KB, read-only |
| `0x20000000` | `.data`, then `.bss`, 64 KB of RAM |
| `0x20010000` | Initial `sp` |

Execution starts at `_start`, or `main`, or the first instruction. A program ends with `svc #0`, or by returning to the initial `lr`.

| Call | Effect |
| --- | --- |
| `svc #0` | Exit with code `r0` |
| `svc #1` | Print the character in `r0` |
| `svc #2` | Print `r0` as a signed integer |
| `svc #3` | Print the zero-terminated string at `r0` |
| `svc #4` | Print `r0` in hexadecimal |
| `bkpt #0xAB` (ARMv7-M), `svc #0x123456` (ARM), `svc #0xAB` (Thumb on ARMv7-A) | Semihosting: `SYS_WRITEC`, `SYS_WRITE0`, `SYS_EXIT` |

Not modelled: exceptions and interrupts, privileged modes, peripherals, the MPU and MMU, cycle timing, floating point, NEON, and the DSP and SIMD instructions (such as `smlabb`, `qadd`, `uadd8` and `sxtab`). `umaal`, `ldrexd`, `strexd` and `swp` are also missing. `PSP`, `CONTROL` and the interrupt mask registers can be read and written but have no effect.

## Development

```sh
npm install
npm run dev      # local server
npm test
npm run build    # type-check and build to dist/
```

The simulator core in `src/core` has no DOM or Vue dependency:

| File | Role |
| --- | --- |
| `assembler.ts`, `encoder.ts`, `encoder-arm.ts`, `operands.ts`, `expr.ts` | Source to machine code |
| `decoder.ts`, `decoder-arm.ts` | Machine code to decoded instructions |
| `machine.ts` | CPU state, memory, execution and undo |
| `disasm.ts`, `fields.ts` | Disassembly and bit layouts |

### How it is verified

- Encodings are compared byte for byte with GNU `as` output stored in `tests/fixtures`. Regenerate it with `node tests/generate-encodings.mjs` (needs `arm-none-eabi` binutils).
- Execution is compared with QEMU's Cortex-M3 and Cortex-A15 on thousands of random instructions. This test is skipped when `qemu-system-arm` is not installed.

## Deployment

`.github/workflows/pages.yml` tests, builds and deploys every push to `main`. Enable it once under **Settings → Pages → Source: GitHub Actions**.

## License

MIT
