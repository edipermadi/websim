import type { Program } from '../core/assembler'
import LINK_A from './cortex-a/link.ld?raw'
import STARTUP_A from './cortex-a/startup.S?raw'
import LINK_M from './cortex-m/link.ld?raw'
import STARTUP_M from './cortex-m/startup.S?raw'
import MAKEFILE from './Makefile?raw'
import SERVICES from './services.c?raw'
import SYSCALLS from './syscalls.c?raw'

interface Target { cpu: string; fpu: string; board: string }

function targetOf(p: Program): Target {
  if (p.profile === 'a') return { cpu: 'cortex-a15', fpu: 'neon-vfpv4', board: 'vexpress-a15' }
  if (p.fpu === 'dp' || p.fpv5) return { cpu: 'cortex-m7', fpu: 'fpv5-d16', board: 'mps2-an500' }
  if (p.dsp || p.fpu !== 'none') return { cpu: 'cortex-m4', fpu: 'fpv4-sp-d16', board: 'mps2-an386' }
  return { cpu: 'cortex-m3', fpu: '', board: 'mps2-an385' }
}

/** The program for GNU as, which needs to be told what the simulator assumes. */
function mainSource(source: string, p: Program, { cpu, fpu }: Target): { text: string; entry: string } {
  const lines = source.trimEnd().split('\n')
  const found = ['_start', 'main'].find((n) => p.symbols.has(n))
  const entry = found ?? 'program'
  // Without a name to start at, the first instruction gets one.
  const first = p.listing.find((e) => e.kind === 'code' && e.line)?.line
  if (!found && first) lines.splice(first - 1, 0, 'program:')
  const named = lines.findIndex((l) => /^\s*\.(cpu|arch)\b/.test(l))
  // An option of the compiler would lose to .cpu, so .fpu has to follow it.
  if (named >= 0 && fpu && !lines.some((l) => /^\s*\.fpu\b/.test(l))) lines[named] = lines[named].replace(/^(\s*)(\.\w+\s+[\w.+-]+)/, `$1$2; .fpu ${fpu}`)
  // The CPU comes from the options of the compiler if the program does not name one, and then it starts as Thumb code.
  const head = ['        .syntax unified', ...(named < 0 && cpu === 'cortex-a15' ? ['        .thumb'] : cpu === 'cortex-a15' ? [] : ['        .thumb'])]
  return { entry, text: [...head, ...lines, '', '@ Lets startup.S find the program.', `        .global ${entry}`, `        .type   ${entry}, %function`, ''].join('\n') }
}

/** The program with all that it takes to run it in QEMU: `make run`. */
export function qemuProject(source: string, p: Program): Record<string, string> {
  const target = targetOf(p)
  const { text, entry } = mainSource(source, p, target)
  const a = p.profile === 'a'
  const flags = [`-mcpu=${target.cpu}`, ...(a ? [] : ['-mthumb']), ...(target.fpu ? ['-mfloat-abi=softfp', `-mfpu=${target.fpu}`] : [])].join(' ')
  return {
    'main.s': text,
    'startup.S': a ? STARTUP_A : STARTUP_M,
    'link.ld': a ? LINK_A : LINK_M,
    'syscalls.c': SYSCALLS,
    'services.c': SERVICES,
    Makefile: MAKEFILE.replace('CPU_FLAGS', flags).replace('BOARD', target.board).replaceAll('ENTRY', entry),
  }
}
