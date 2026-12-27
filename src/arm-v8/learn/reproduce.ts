import { restore as restoreFrom, setTrial } from '../../learn/reproduce'
import type { Arg64, Case64, Exercise, Trial } from '../../learn/types'
import { assemble } from '../assembler'
import { hex64 } from '../machine'
import { layout } from './frame'

/** What a register holds in a check unless it is an argument, as it would in a real program. No memory is at such an address. */
export const junk = (register: number) => 0x0bad_0000_0bad_0000n + BigInt(register) * 0x1111n
/** The same for each half of the vector registers. As doubles or singles, these show up in any result. */
export const JUNK_VECTOR = 0xc0fe_dead_c0fe_deadn
/** The bytes for a number of doublewords on the stack, which stays aligned to 16. */
export const stackSpace = (count: number) => (8 * count + 15) & ~15
/** Arguments that go in registers. */
export const IN_REGISTERS = 8
/** What the register of an argument holds, if it is a number. */
export const numberOf = (a: Arg64, k: number): bigint | null =>
  typeof a === 'number' || typeof a === 'bigint' ? BigInt.asUintN(64, BigInt(a)) : typeof a === 'object' && 'w' in a ? (junk(k) & ~0xffffffffn) | BigInt(a.w >>> 0) : null

/** Only offer a program that the simulator can run. A learner's own `_start`, for example, gets in the way. */
const usable = (source: string) => (assemble(source, false).program ? source : undefined)
const MARKER = '// ---- Added to step through a failed check. It starts at _start. ----'
export const usesVectors = (source: string) => /\b[vqdshb]\d+\b/.test(source.replace(/\/\/.*/g, ''))

/** The learner's program, started with the call of one case. Their code comes first, so that it keeps its line numbers. */
export function reproduceCase(source: string, x: Exercise, c: Case64, failure: string): string | undefined {
  const onStack = c.args.slice(IN_REGISTERS) as (number | bigint)[]
  const space = stackSpace(onStack.length)
  const number = (v: number | bigint) => (x.hex ? `0x${BigInt.asUintN(64, BigInt(v)).toString(16)}` : String(v))
  const place = (k: number) => `check_x${k}`
  const set = (a: Arg64, k: number) => {
    const v = typeof a === 'object' && 'w' in a ? `0x${hex64(numberOf(a, k)!)}` : typeof a === 'number' || typeof a === 'bigint' ? number(a) : typeof a === 'object' && 'label' in a ? a.label : place(k)
    return `ldr x${k}, =${v}`
  }
  const data = (a: Arg64, k: number): string[] => {
    if (numberOf(a, k) !== null || (typeof a === 'object' && 'label' in a)) return []
    const contents = typeof a === 'string' ? `.asciz ${JSON.stringify(a)}`
      : Array.isArray(a) ? `.xword ${a.map((w) => (typeof w === 'object' ? `${place(k)} + ${8 * w.to}` : number(w))).join(', ')}`
      : Object.entries(a as Record<string, number[]>).map(([kind, v]) => `.${{ bytes: 'byte', halves: 'hword', words: 'word', floats: 'float', doubles: 'double', float16s: 'float16' }[kind]} ${v.join(', ')}`)[0]
    // The same filler as in the check, so that reading too far finds the same bytes.
    return ['.balign 16', '.fill 16, 1, 0xa5', `${place(k)}: ${contents}`, '.fill 16, 1, 0xa5']
  }
  const filled = Array.from({ length: 30 }, (_, k) => k).filter((k) => k >= Math.min(IN_REGISTERS, c.args.length))
  const numbers = [...(c.doubles ?? []).map((v, k) => ['d', k, v] as const), ...(c.singles ?? []).map((v, k) => ['s', k, v] as const)]
  return usable(`${source.trimEnd()}\n\n${layout([
    MARKER,
    `// ${failure}`,
    '.text',
    '.ltorg',
    '.balign 4',
    'udf #0                  // stop here if your code has no return',
    '_start:',
    ...(space ? [`sub sp, sp, #${space}`] : []),
    ...onStack.flatMap((v, k) => [`ldr x9, =${number(v)}`, `str x9, [sp, #${8 * k}]     // argument ${k + 1 + IN_REGISTERS}`]),
    ...(usesVectors(source) ? [`ldr x9, =0x${hex64(JUNK_VECTOR)}`, ...Array.from({ length: 32 }, (_, k) => `dup v${k}.2d, x9`)] : []),
    ...numbers.map(([r, k]) => `ldr ${r}${k}, check_${r}${k}`),
    ...filled.map((k) => `ldr x${k}, =0x${hex64(junk(k))}${k === filled[0] ? '  // junk in all other registers' : ''}`),
    ...c.args.slice(0, IN_REGISTERS).map(set),
    'brk #0                  // Run stops here: now press Step',
    `bl ${x.call}`,
    ...(space ? [`add sp, sp, #${space}`] : []),
    'mov x8, #93',
    'svc #0',
    ...(numbers.length ? ['.balign 8'] : []),
    ...numbers.map(([r, k, v]) => `check_${r}${k}: ${r === 'd' ? '.double' : '.float'} ${v}`),
    '.ltorg',
    ...(c.args.some((a, k) => data(a, k).length) ? ['', '.data'] : []),
    ...c.args.flatMap(data),
  ].join('\n'))}\n`)
}
/** The learner's program with the values of one trial in .data. */
export function reproduceTrial(source: string, t: Trial): string | undefined {
  const text = setTrial(source, t)
  return text === undefined ? undefined : usable(text)
}
export const restore = (source: string, x: Exercise): string => restoreFrom(source, x, MARKER)
