import { assemble } from '../core/assembler'
import { hex } from '../core/bits'
import { layout } from './frame'
import type { Arg, Case, Exercise, Trial } from './types'

/** What a register holds in a check unless it is an argument, as it would in a real program. */
export const junk = (register: number) => 0xbad00000 + register * 0x1111

/** The same for s0 to s31: about -0.0032, which shows up in any result. */
export const JUNK_FLOAT = 0xbb51eb85

/** The bytes for a number of words on the stack, which stays aligned to 8. */
export const stackSpace = (words: number) => (4 * words + 7) & ~7

/** Only offer a program that the simulator can run. A learner's own `_start`, for example, gets in the way. */
const usable = (source: string) => (assemble(source, false).program ? source : undefined)

const MARKER = '@ ---- Added to step through a failed check. It starts at _start. ----'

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
      : 'bytes' in a ? `.byte ${a.bytes.join(', ')}` : 'halves' in a ? `.hword ${a.halves.join(', ')}` : `.float ${a.floats.join(', ')}`
    // The same filler as in the check, so that reading too far finds the same bytes.
    return ['.balign 16', '.fill 16, 1, 0xa5', `${place(k)}: ${contents}`, '.fill 16, 1, 0xa5']
  }
  return usable(`${source.trimEnd()}\n\n${layout([
    MARKER,
    `@ ${failure}`,
    '.text',
    '.ltorg',
    '.align',
    arm ? '.arm' : '.thumb',
    'udf #0                  @ stop here if your code has no return',
    '_start:',
    ...(space ? [`sub sp, sp, #${space}`] : []),
    ...onStack.flatMap((v, k) => [`ldr r0, =${number(v)}`, `str r0, [sp, #${4 * k}]         @ argument ${k + 5}`]),
    ...(c.floats ?? []).flatMap((v, k) => [`ldr r0, =0x${hex(new Uint32Array(Float32Array.of(v).buffer)[0])}`, `vmov s${k}, r0              @ ${v}`]),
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

/** The first word, or doubleword, at a label in .data, as written in the source. */
const wordLine = (label: string) => new RegExp(`^(\\s*${label}:\\s*\\.x?word\\s+)([^\\s,@#]+)`, 'm')
const wordAt = (source: string, label: string) => wordLine(label).exec(source)?.[2]
const setWord = (source: string, label: string, value: string) => source.replace(wordLine(label), (_, before) => before + value)

/** The learner's program with the values of one trial in .data. */
export function setTrial(source: string, t: Trial): string | undefined {
  let text = source
  for (const [label, v] of Object.entries(t.set ?? {})) {
    if (wordAt(text, label) === undefined) return undefined
    text = setWord(text, label, String(v))
  }
  return text
}
export function reproduceTrial(source: string, t: Trial): string | undefined {
  const text = setTrial(source, t)
  return text === undefined ? undefined : usable(text)
}

/** The learner's program again, without what was added or changed to show a failure. */
export function restore(source: string, x: Exercise, marker = MARKER): string {
  const added = source.indexOf(marker)
  let text = added < 0 ? source : `${source.slice(0, added).trimEnd()}\n`
  const trial = x.trials?.find((t) => t.set && Object.entries(t.set).every(([label, v]) => wordAt(text, label) === String(v)))
  for (const label of Object.keys(trial?.set ?? {})) text = setWord(text, label, wordAt(x.starter, label)!)
  return text
}
