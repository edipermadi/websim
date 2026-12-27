import type { Case, Exercise, Lesson } from '../../learn/types'
import type { Block } from '../../thumb2/types'

/** Lines up a program: labels, directives and comments at the margin, instructions indented, comments in a column. */
export const layout = (code: string): string => code.split('\n').map((l) => {
  if (!l.trim() || /^([\w.]+:|\.|#)/.test(l)) return l
  const [, name, operands, comment] = /^(\S+)(?: +([^#]*?))?(?: +(#.*))?$/.exec(l.trim())!
  const code = `        ${operands ? `${name.padEnd(7)} ${operands}` : name}`
  return comment ? `${code.padEnd(31)} ${comment}` : code
}).join('\n')

/** Prints a0 as a number, and ends the program. */
export const PRINT = 'li a7, 1\necall                   # print a0'
export const HEX = 'li a7, 34\necall                   # print a0 in hexadecimal'
export const PRINT_FLOAT = 'li a7, 2\necall                   # print fa0'
export const PRINT_DOUBLE = 'li a7, 3\necall                   # print fa0'
export const END = 'li a7, 10\necall'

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
  /** What follows the call; prints a0 by default. */
  then?: string
  /** What the learner starts with, if not an empty function. */
  begin?: string
  body: string
  /** Other functions and data. */
  extra?: string
  cases: Case[]
}
/** An exercise to write one function, with a small program that calls it. */
export function task(p: Parts & Pick<Exercise, 'hex' | 'avoid' | 'needs' | 'steps' | 'steady' | 'bytes'>): Exercise {
  const { doc, sample, then = p.hex ? HEX : PRINT, begin = '# your code here\nret', body, extra, ...rest } = p
  const program = (code: string) => `${layout(`${sample ? `${sample}\n` : ''}call ${p.call}\n${then}\n${END}\n\n# ${doc}\n${p.call}:\n${code}${extra ? `\n\n${extra}` : ''}`)}\n`
  return { ...rest, starter: program(begin), solution: program(body) }
}
/** An exercise to complete a whole program. */
export const whole = (p: Omit<Exercise, 'starter' | 'solution'> & { begin: string; body: string }): Exercise => {
  const { begin, body, ...rest } = p
  return { ...rest, starter: `${layout(begin)}\n`, solution: `${layout(body)}\n` }
}
/** A program shown in a lesson. It ends with the exit service unless told otherwise. */
export const demo = (code: string, rest = ''): Block => ({ code: layout(`${code}\n${END}${rest ? `\n\n${rest}` : ''}`), run: true })
export const lesson = (id: string, title: string, goal: string, blocks: Block[], uses: Block[], quiz: Lesson['quiz'], exercises: Exercise[]): Lesson => ({ id, title, goal, blocks, uses, quiz, exercises })
