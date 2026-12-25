import { assemble } from '../core/assembler'
import { hex } from '../core/bits'
import { layout } from './frame'
import type { Arg, Case, Exercise, Trial } from './types'

/** What a register holds in a check unless it is an argument, as it would in a real program. */
export const junk = (register: number) => 0xbad00000 + register * 0x1111

/** The bytes for a number of words on the stack, which stays aligned to 8. */
export const stackSpace = (words: number) => (4 * words + 7) & ~7

/** Only offer a program that the simulator can run. A learner's own `_start`, for example, gets in the way. */
const usable = (source: string) => (assemble(source).program ? source : undefined)

/** The learner's program, started with the call of one case. Their code comes first, so that it keeps its line numbers. */
export function reproduceCase(source: string, x: Exercise, c: Case, arm: boolean, failure: string): string | undefined {
  const onStack = c.args.slice(4) as number[]
  const space = stackSpace(onStack.length)
  const number = (v: number) => (x.hex ? `0x${hex(v)}` : String(v))
  const place = (k: number) => `check_r${k}`
  const value = (a: Arg, k: number) => (typeof a === 'number' ? number(a) : typeof a === 'object' && 'label' in a ? a.label : place(k))
  const data = (a: Arg, k: number): string[] => {
    if (typeof a === 'number' || (typeof a === 'object' && 'label' in a)) return []
    const contents = typeof a === 'string' ? `.asciz ${JSON.stringify(a)}`
      : Array.isArray(a) ? `.word ${a.map((w) => (typeof w === 'number' ? number(w) : `${place(k)} + ${4 * w.to}`)).join(', ')}`
      : `.byte ${a.bytes.join(', ')}`
    // The same filler as in the check, so that reading too far finds the same bytes.
    return ['.balign 16', '.fill 16, 1, 0xa5', `${place(k)}: ${contents}`, '.fill 16, 1, 0xa5']
  }
  return usable(`${source.trimEnd()}\n\n${layout([
    '@ ---- Added to step through a failed check. It starts at _start. ----',
    `@ ${failure}`,
    '.text',
    '.ltorg',
    '.align',
    arm ? '.arm' : '.thumb',
    'udf #0                  @ stop here if your code has no return',
    '_start:',
    ...(space ? [`sub sp, sp, #${space}`] : []),
    ...onStack.flatMap((v, k) => [`ldr r0, =${number(v)}`, `str r0, [sp, #${4 * k}]         @ argument ${k + 5}`]),
    'ldr r12, =check_junk',
    'ldm r12, {r0-r12}       @ junk in all registers',
    ...c.args.slice(0, 4).map((a, k) => `ldr r${k}, =${value(a, k)}`),
    `bl ${x.call}`,
    ...(space ? [`add sp, sp, #${space}`] : []),
    'svc #0',
    '',
    '.data',
    '.balign 4',
    'check_junk:',
    ...Array.from({ length: 13 }, (_, k) => `.word 0x${hex(junk(k))}`),
    ...c.args.flatMap(data),
  ].join('\n'))}\n`)
}

/** The learner's program with the values of one trial in .data. */
export function reproduceTrial(source: string, t: Trial): string | undefined {
  let text = source
  for (const [label, v] of Object.entries(t.set ?? {})) {
    const line = new RegExp(`^(\\s*${label}:\\s*\\.word\\s+)[^\\s,@]+`, 'm')
    if (!line.test(text)) return undefined
    text = text.replace(line, `$1${v}`)
  }
  return usable(text)
}
