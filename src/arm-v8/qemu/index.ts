import type { Files } from '../../arch'
import type { Program } from '../assembler'
import { CODE_BASE } from '../machine'
import { decode } from '../isa'
import { isArmv82 } from '../simd'
import { INTERNAL, libcImage } from '../libc'
import { ADDRESSES } from '../libc/image'
import LINK from './link.ld?raw'
import MAKEFILE from './Makefile?raw'
import START from './start.s?raw'
import SYSTEM from './system.c?raw'

/** The program, with a name that start.s can find. */
function mainSource(source: string, p: Program): { text: string; entry: string } {
  const lines = source.trimEnd().split('\n')
  const found = ['_start', 'main'].find((n) => p.symbols.has(n))
  // Without a name to start at, the first instruction gets one.
  const first = p.listing.find((e) => e.kind === 'code' && e.line)?.line
  if (!found && first) lines.splice(first - 1, 0, 'program:')
  const entry = found ?? 'program'
  return { entry, text: [...lines, '', '// Lets start.s find the program.', `        .global ${entry}`, ''].join('\n') }
}

/** A program for EL1 gets the stack pointer of that level, and EL0 can use its memory. All others run with sp_el0, so that exceptions do not touch their stack. */
function startCode(privileged: boolean): string {
  if (!privileged) return START
  const changed = START.replace('USER, 0  ', 'USER, 0x40').replace(/^.*spsel, #0.*\n/m, '')
  return changed.replace('// rights of memory: 0x40 lets EL0 use it, too', '// rights of memory: EL0 can use it, too')
}

const address = (n: number) => `0x${n.toString(16).padStart(8, '0')}`
/** The Cortex-A53 has only ARMv8.0. Atomics, half precision and dot products need a later CPU, which QEMU has since version 7.1. */
function cpuFor(p: Program): string {
  const code = new DataView(p.code.buffer, p.code.byteOffset, p.code.length)
  const later = p.listing.some((e) => {
    if (e.kind !== 'code') return false
    const i = decode(code.getUint32(e.address - CODE_BASE, true))
    return ['atomic', 'cas', 'casp'].includes(i.kind) || (i.form !== undefined && isArmv82(i.form))
  })
  return later ? 'cortex-a76' : 'cortex-a53'
}

/** Weak names give way to those of the program. start.s uses names that no program has. */
const library = () => `// The C library of the simulator: newlib, linked to run at these addresses. Its notices are in newlib.txt.
// system.c is the part of it that knows the board. It is here to read, and is not compiled again.
        .section .library.code, "ax"
        .incbin "library-code.bin"
        .section .library.data, "aw"
        .incbin "library-data.bin"

${Object.entries(ADDRESSES).map(([name, a]) => `        .weak   ${name}\n        .set    ${name}, ${address(a)}`).join('\n')}

${Object.entries({ exit: ADDRESSES.exit, service: INTERNAL.__service, fault: INTERNAL.__fault }).map(([name, a]) => `        .global lib.${name}\n        .set    lib.${name}, ${address(a)}`).join('\n')}
`

/** The program with all that it takes to run it in QEMU: `make run`. */
export async function qemuProject(source: string, p: Program): Promise<Files> {
  const { text, entry } = mainSource(source, p)
  const { code, data } = libcImage()
  return {
    'main.s': text,
    'start.s': startCode(p.privileged).replace('=PROGRAM', `=${entry}`),
    'link.ld': LINK,
    'library.s': library(),
    'library-code.bin': code,
    'library-data.bin': data,
    'system.c': SYSTEM,
    'newlib.txt': (await import('./newlib.txt?raw')).default,
    Makefile: MAKEFILE.replace('-cpu CPU', `-cpu ${cpuFor(p)}`).replaceAll('ENTRY', entry),
  }
}
