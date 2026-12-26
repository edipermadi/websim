import { article, type Article, type Extra } from '../../thumb2/types'
import { vectorForms } from './vector-forms'

/** An article on floating-point or vector instructions, with every form that the assembler has. */
export const vector = (names: string, title: string, about: string, operation: string, code: string, extra: Extra = {}): Article =>
  article(names, title, about, names.split(' ').flatMap(vectorForms), operation, code, { on: 'neon', ...extra })

/** Lines up the comments of an example, and puts data after its end. */
export function example(code: string, data = ''): string {
  const lines = code.split('\n').map((l) => { const at = l.indexOf(' // '); return at < 0 ? l : `${l.slice(0, at).padEnd(31)} ${l.slice(at + 1)}` })
  return [...lines, ...(data ? ['ret', '.balign 8', data] : [])].join('\n')
}
export const FP = 'Unchanged. Rounding, overflow, a NaN and the like set bits in `fpsr`; see [[fp-status]].'
export const INT_FP = 'Unchanged. A result that is rounded or out of range sets a bit in `fpsr`; see [[fp-status]].'
export const SAT = 'Unchanged. If a result is limited, the bit QC in `fpsr` is set, and stays set until you clear it. See [[fp-status]].'
