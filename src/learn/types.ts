import type { Diagnostic } from '../core/source'
import type { Block } from '../thumb2/types'

/** An argument for the learner's function. Text and arrays are put in memory and passed as an address. */
export type Arg = number | string | Word[] | Elements | { label: string }
/** An array of smaller or floating-point elements. */
export type Elements = { bytes: number[] } | { halves: number[] } | { floats: number[] }
/** A word in memory. `to` is the address of another word of the same array, by index. */
export type Word = number | { to: number }

/** What a function must do with some arguments. */
export interface Case {
  /** The first four go in r0-r3, and numbers after that on the stack. RV32 has eight registers for them, a0-a7. */
  args: Arg[]
  /** Single-precision numbers for s0, s1 and so on. */
  floats?: number[]
  /** The result in s0, which may differ by a rounding error. */
  float?: number
  /** The result in r0, or a0. */
  result?: number
  /** The result in r1, or a1, for 64-bit values. */
  high?: number
  /** What an argument in memory must hold afterwards, by argument number. */
  after?: Record<number, string | number[] | Elements>
  output?: string
}
/** What a whole program must do, optionally after changing the words at some labels. */
export interface Trial { set?: Record<string, number>; output?: string; words?: Record<string, number> }

export interface Exercise {
  id: string
  title: string
  task: string
  hint: string
  starter: string
  solution: string
  /** For ARM state rather than Thumb. */
  arm?: boolean
  /** The function to call; without one, the whole program runs. */
  call?: string
  cases?: Case[]
  trials?: Trial[]
  /** Show results in hexadecimal. */
  hex?: boolean
  /** Instructions the solution must do without, by article id. */
  avoid?: string[]
  /** Instructions the solution must contain, by article id. */
  needs?: string[]
  /** The most bytes the function may take. */
  bytes?: number
  /** The most instructions it may execute in any case. */
  steps?: number
  /** It must execute the same number of instructions in every case, as code that handles secrets does. */
  steady?: boolean
}
/** The outcome of one check. */
export interface Result { ok: boolean; text: string; /** For a failure: a program that shows it in the simulator. */ program?: string }
export interface Report { ok: boolean; errors: Diagnostic[]; results: Result[] }
export interface Lesson { id: string; title: string; goal: string; blocks: Block[]; /** Where real programs need this. */ uses?: Block[]; quiz: [question: string, answer: string][]; exercises: Exercise[]; /** About ARM state: links lead to the ARM reference. */ arm?: boolean }
/** Beginners can leave out everything above their level. A unit without a level is for everyone. */
export type Level = 'Beginner' | 'Intermediate' | 'Advanced'
export interface Unit { title: string; level?: Level; lessons: Lesson[] }
