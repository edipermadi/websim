/** Text fields use a small markup: `code`, and [[name]] or [[name|text]] for a link to an article or chapter. */

/** Where an instruction exists. `base` is every ARMv7 CPU. */
export type Availability = 'base' | 'dsp' | 'fp' | 'fpv5' | 'm' | 'a'

/** A syntax form: the pattern, an instruction that uses it, and its limits. Width and bit layout come from the assembled sample.
 * `rename` corrects field names where the encoding calls a register something else than the syntax does. */
export type Form = [syntax: string, sample: string, limits?: string, rename?: Record<string, string>]

export interface Article {
  id: string
  names: string[]
  title: string
  on: Availability
  about: string
  forms: Form[]
  operation: string
  flags: string
  notes: string[]
  example: string
  see: string[]
}
export interface Section { title: string; articles: Article[] }

export type Block = string | { table: string[][] } | { code: string } | { list: string[] }
export interface Chapter { id: string; title: string; blocks: Block[] }

export const HEADERS: Record<Availability, string> = {
  base: '', dsp: '.cpu cortex-m4\n', m: '',
  fp: '.cpu cortex-m4\n.fpu fpv4-sp-d16\n', fpv5: '.cpu cortex-m7\n.fpu fpv5-d16\n', a: '.cpu cortex-a15\n.thumb\n',
}

type Extra = Partial<Pick<Article, 'flags' | 'notes' | 'see' | 'on'>>
/** `names` is space-separated; the first one is the article's id. */
export function article(names: string, title: string, about: string, forms: Form[], operation: string, example: string, extra: Extra = {}): Article {
  const list = names.split(' ')
  return { id: list[0], names: list, title, about, forms, operation, example, on: 'base', flags: 'Unchanged.', notes: [], see: [], ...extra }
}
