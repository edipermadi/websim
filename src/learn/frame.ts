import type { Case, Exercise, Lesson } from './types'
import type { Block } from '../thumb2/types'

/** Lines up a program: labels, directives and comments at the margin, instructions indented, comments in a column. */
export const layout = (code: string): string => code.split('\n').map((l) => {
  if (!l.trim() || /^([\w.]+:|\.|@)/.test(l)) return l
  const [, name, operands, comment] = /^(\S+)(?: +([^@]*?))?(?: +(@.*))?$/.exec(l.trim())!
  const code = `        ${operands ? `${name.padEnd(7)} ${operands}` : name}`
  return comment ? `${code.padEnd(31)} ${comment}` : code
}).join('\n')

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
  /** What follows the call; prints r0 by default. */
  then?: string
  /** What the learner starts with, if not an empty function. */
  begin?: string
  body: string
  /** Other functions and data. */
  extra?: string
  cases: Case[]
}
const ARM_HEADER = '.cpu cortex-a15\n.arm\n'
/** An exercise to write one function, with a small program that calls it. */
export function task(p: Parts & Pick<Exercise, 'hex' | 'avoid' | 'needs' | 'bytes' | 'steps' | 'steady' | 'arm'>): Exercise {
  const { doc, sample, then = 'svc #2                  @ print r0', begin = '@ your code here\nbx lr', body, extra, ...rest } = p
  const program = (code: string) => `${p.arm ? ARM_HEADER : ''}${layout(`${sample ? `${sample}\n` : ''}bl ${p.call}\n${then}\nsvc #0\n\n@ ${doc}\n${p.call}:\n${code}${extra ? `\n\n${extra}` : ''}`)}\n`
  return { ...rest, starter: program(begin), solution: program(body) }
}
/** A program shown in a lesson. */
export const demo = (code: string): Block => ({ code: layout(code), run: true })
export const lesson = (id: string, title: string, goal: string, blocks: Block[], quiz: Lesson['quiz'], exercises: Exercise[]): Lesson => ({ id, title, goal, blocks, quiz, exercises })
/** Adds a use case, which is shown before the exercises. */
export const withUse = (l: Lesson, uses: Block[]): Lesson => ({ ...l, uses })

/** The same for ARM state. */
export const armTask = (p: Parameters<typeof task>[0]): Exercise => task({ ...p, arm: true })
export const armDemo = (code: string): Block => ({ code: ARM_HEADER + layout(code), run: true })
export const armLesson = (...args: Parameters<typeof lesson>): Lesson => ({ ...lesson(...args), arm: true })
