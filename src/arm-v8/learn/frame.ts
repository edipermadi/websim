import type { Case64, Exercise, Lesson } from '../../learn/types'
import type { Block } from '../../thumb2/types'

/** Lines up a program: labels, directives and comments at the margin, instructions indented, comments in a column. */
export const layout = (code: string): string => code.split('\n').map((l) => {
  if (!l.trim() || /^([\w.]+:|\.|\/\/)/.test(l)) return l
  const [, name, operands, comment] = /^(\S+)(?: +(.*?))??(?: +(\/\/.*))?$/.exec(l.trim())!
  const line = `        ${operands ? `${name.padEnd(7)} ${operands}` : name}`
  return comment ? `${line.padEnd(31)} ${comment}` : line
}).join('\n')

/** Prints x0 as a number, or in hexadecimal. */
export const PRINT = 'svc #2                  // print x0'
export const HEX = 'svc #4                  // print x0 in hexadecimal'
/** Ends the program. */
export const END = 'mov x8, #93\nsvc #0'

interface Parts {
  id: string
  title: string
  task: string
  hint: string
  /** The function: its name and a comment that says what it does. */
  call: string
  doc: string
  /** Sets up the arguments of the sample call. */
  sample: string
  /** What follows the call; prints x0 by default. */
  then?: string
  /** What the learner starts with, if not an empty function. */
  begin?: string
  body: string
  /** Other functions and data. */
  extra?: string
  cases: Case64[]
}
/** An exercise to write one function, with a small program that calls it. */
export function task(p: Parts & Pick<Exercise, 'hex' | 'avoid' | 'needs' | 'steps' | 'steady'>): Exercise {
  const { doc, sample, then = p.hex ? HEX : PRINT, begin = '// your code here\nret', body, extra, cases, ...rest } = p
  const program = (code: string) => `${layout(`${sample ? `${sample}\n` : ''}bl ${p.call}\n${then}\n${END}\n\n// ${doc}\n${p.call}:\n${code}${extra ? `\n\n${extra}` : ''}`)}\n`
  return { ...rest, cases64: cases, starter: program(begin), solution: program(body) }
}
/** An exercise to complete a whole program. */
export const whole = (p: Omit<Exercise, 'starter' | 'solution'> & { begin: string; body: string }): Exercise => {
  const { begin, body, ...rest } = p
  return { ...rest, starter: `${layout(begin)}\n`, solution: `${layout(body)}\n` }
}
/** A program shown in a lesson. */
export const demo = (code: string, rest = ''): Block => ({ code: layout(`${code}\n${END}${rest ? `\n\n${rest}` : ''}`), run: true })
export const lesson = (id: string, title: string, goal: string, blocks: Block[], uses: Block[], quiz: Lesson['quiz'], exercises: Exercise[]): Lesson => ({ id, title, goal, blocks, uses, quiz, exercises })
