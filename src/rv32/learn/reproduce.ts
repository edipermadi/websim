import { hex } from '../../core/bits'
import { setTrial, restore as restoreFrom } from '../../learn/reproduce'
import type { Arg, Case, Exercise, Trial } from '../../learn/types'
import { doubleBits, formatFloat, singleBits } from '../../core/vfp'
import { assemble } from '../assembler'
import { box } from '../float'
import { FLOATS, REGISTERS } from '../isa'
import { layout } from './frame'

/** What a register holds in a check unless it is an argument, as it would in a real program. */
export const junk = (register: number) => 0xbad00000 + register * 0x1111
const FA0 = 10
/** Whether a function takes or returns floating-point numbers. */
const usesFloats = (c: Case) => Boolean(c.floats || c.doubles || c.float !== undefined || c.double !== undefined)
/** The contents of f0-f31 at the call. Those that are not arguments hold junk of the same precision, so that saving only half of a double is noticed. */
export function floatRegisters(c: Case): bigint[] {
  const wide = c.doubles !== undefined || c.double !== undefined
  const f = FLOATS.map((_, k) => (wide ? doubleBits(-12345.678 - k) : box(singleBits(-12345.75 - k))))
  c.floats?.forEach((v, k) => { f[FA0 + k] = box(singleBits(v)) })
  c.doubles?.forEach((v, k) => { f[FA0 + k] = doubleBits(v) })
  return f
}
/** The bytes for a number of words on the stack, which stays aligned to 16. */
export const stackSpace = (words: number) => (4 * words + 15) & ~15
/** Arguments that go in registers. */
export const IN_REGISTERS = 8

/** Only offer a program that the simulator can run. A learner's own `_start`, for example, gets in the way. */
const usable = (source: string) => (assemble(source, undefined, false).program ? source : undefined)
const MARKER = '# ---- Added to step through a failed check. It starts at _start. ----'

/** The learner's program, started with the call of one case. Their code comes first, so that it keeps its line numbers. */
export function reproduceCase(source: string, x: Exercise, c: Case, failure: string): string | undefined {
  const onStack = c.args.slice(IN_REGISTERS) as number[]
  const space = stackSpace(onStack.length)
  const number = (v: number) => (x.hex ? `0x${hex(v)}` : String(v))
  const place = (k: number) => `check_a${k}`
  const set = (a: Arg, k: number) => (typeof a === 'number' ? `li a${k}, ${number(a)}` : `la a${k}, ${typeof a === 'object' && 'label' in a ? a.label : place(k)}`)
  const data = (a: Arg, k: number): string[] => {
    if (typeof a === 'number' || (typeof a === 'object' && 'label' in a)) return []
    const contents = typeof a === 'string' ? `.asciz ${JSON.stringify(a)}`
      : Array.isArray(a) ? `.word ${a.map((w) => (typeof w === 'number' ? number(w) : `${place(k)} + ${4 * w.to}`)).join(', ')}`
      : 'bytes' in a ? `.byte ${a.bytes.join(', ')}` : 'halves' in a ? `.half ${a.halves.join(', ')}` : `.float ${a.floats.join(', ')}`
    // The same filler as in the check, so that reading too far finds the same bytes.
    return ['.balign 16', '.fill 16, 1, 0xa5', `${place(k)}: ${contents}`, '.fill 16, 1, 0xa5']
  }
  // t6 holds the address of the junk, so it comes last. ra and sp are set by the call.
  const filled = REGISTERS.map((name, k) => ({ name, k })).filter(({ name, k }) => k > 2 && !(/^a\d$/.test(name) && +name[1] < c.args.length))
  return usable(`${source.trimEnd()}\n\n${layout([
    MARKER,
    `# ${failure}`,
    '.text',
    '.balign 4',
    'unimp                   # stop here if your code has no return',
    '_start:',
    ...(space ? [`addi sp, sp, -${space}`] : []),
    ...(usesFloats(c) ? ['la t6, check_floats     # floating-point registers', ...FLOATS.map((name, k) => `fld ${name}, ${8 * k}(t6)`)] : []),
    ...onStack.flatMap((v, k) => [`li t0, ${number(v)}`, `sw t0, ${4 * k}(sp)          # argument ${k + 1 + IN_REGISTERS}`]),
    'la t6, check_junk       # junk in all other registers',
    ...filled.map(({ name, k }) => `lw ${name}, ${4 * k}(t6)`),
    ...c.args.slice(0, IN_REGISTERS).map(set),
    'ebreak                  # Run stops here: now press Step',
    `call ${x.call}`,
    ...(space ? [`addi sp, sp, ${space}`] : []),
    'li a7, 10',
    'ecall',
    '',
    '.data',
    '.balign 4',
    'check_junk:',
    ...REGISTERS.map((_, k) => `.word 0x${hex(junk(k))}`),
    ...(usesFloats(c) ? ['.balign 8', 'check_floats:', ...floatRegisters(c).map((bits, k) => {
      const given = c.floats?.[k - FA0] ?? c.doubles?.[k - FA0]
      return `.word 0x${hex(Number(bits & 0xffffffffn))}, 0x${hex(Number(bits >> 32n))}${given === undefined ? '' : `  # ${FLOATS[k]} = ${formatFloat(c.floats ? Math.fround(given) : given, !!c.floats)}`}`
    })] : []),
    ...c.args.flatMap(data),
  ].join('\n'))}\n`)
}
/** The learner's program with the values of one trial in .data. */
export function reproduceTrial(source: string, t: Trial): string | undefined {
  const text = setTrial(source, t)
  return text === undefined ? undefined : usable(text)
}
export const restore = (source: string, x: Exercise): string => restoreFrom(source, x, MARKER)
