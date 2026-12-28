import type { Files } from '../../arch'
import type { Program } from '../assembler'
import { SHORT } from '../compressed'
import { ISA, decode } from '../isa'
import { INTERNAL, shiftedImage } from '../libc'
import { ADDRESSES } from '../libc/image'
import { CODE_BASE } from '../machine'
import { VLEN, isFloating } from '../vector'
import LINK from './link.ld?raw'
import MAKEFILE from './Makefile?raw'
import START from './start.s?raw'
import SYSTEM from './system.c?raw'

/** How much higher everything is in QEMU. */
export const SHIFT = 0x80000000

/** The program, with a name that start.s can find. */
function mainSource(source: string, p: Program): { text: string; entry: string } {
  const lines = source.trimEnd().split('\n')
  const found = ['_start', 'main'].find((n) => p.symbols.has(n))
  // Without a name to start at, the first instruction gets one.
  const first = p.listing.find((e) => e.kind === 'code' && e.line)?.line
  if (!found && first) lines.splice(first - 1, 0, 'program:')
  const entry = found ?? 'program'
  return { entry, text: [...lines, '', '# Lets start.s find the program.', `        .globl  ${entry}`, ''].join('\n') }
}

/** A program for machine mode finds the memory protection as it is after a reset. For all others, the code is read-only. */
const startCode = (privileged: boolean): string => (privileged ? START.replace(/^.*# protect:[^]*# end of protect\n/m, '') : START)

/** QEMU has these only if asked, and not before version 8. */
function cpuFor(p: Program): string {
  const code = new DataView(p.code.buffer, p.code.byteOffset, p.code.length)
  const used = new Set<string>()
  for (const { kind, size, address } of p.listing) {
    // A line may be several instructions.
    for (let at = address - CODE_BASE, end = at + size, next = at; kind === 'code' && next < end; at = next) {
      const { op, short, size: bytes } = decode(code.getUint16(at, true) + (at + 2 < end ? code.getUint16(at + 2, true) * 65536 : 0))
      const extension = ISA.get(op)?.extension
      if (short && SHORT[short].zcb) used.add('zcb')
      if (extension === 'Zicond' || extension === 'Zfh') used.add(extension.toLowerCase())
      // The length of the registers is the one that the simulator has.
      if (extension === 'V') used.add('v').add('vlen')
      // The type may be half precision, which only shows when the program runs. It needs Zfh, too.
      if (isFloating(op)) used.add('zvfh').add('zfh')
      next = at + bytes
    }
  }
  return ['rv32', ...[...used].sort().map((name) => (name === 'vlen' ? `vlen=${VLEN}` : `${name}=true`))].join(',')
}

const address = (n: number) => `0x${(n + SHIFT).toString(16)}`
/** Weak names give way to those of the program. start.s uses names that no program has. */
const library = () => `# The C library of the simulator: picolibc, linked to run at these addresses. Its notices are in picolibc.txt.
# system.c is the part of it that knows the board. It is here to read, and is not compiled again.
        .section .library.code, "ax"
        .incbin "library-code.bin"
        .section .library.data, "aw"
        .incbin "library-data.bin"

${Object.entries(ADDRESSES).map(([name, a]) => `        .weak   ${name}\n        .set    ${name}, ${address(a)}`).join('\n')}

${Object.entries({ exit: ADDRESSES.exit, service: INTERNAL.__service, fault: INTERNAL.__fault }).map(([name, a]) => `        .globl  lib.${name}\n        .set    lib.${name}, ${address(a)}`).join('\n')}
`

/** The program with all that it takes to run it in QEMU: `make run`. */
export async function qemuProject(source: string, p: Program): Promise<Files> {
  const { text, entry } = mainSource(source, p)
  const { code, data } = shiftedImage()
  return {
    'main.s': text,
    'start.s': startCode(p.privileged).replace(/PROGRAM$/m, entry),
    'link.ld': LINK,
    'library.s': library(),
    'library-code.bin': code,
    'library-data.bin': data,
    'system.c': SYSTEM,
    'picolibc.txt': (await import('./picolibc.txt?raw')).default,
    Makefile: MAKEFILE.replace('-cpu CPU', `-cpu ${cpuFor(p)}`).replaceAll('ENTRY', entry),
  }
}
