/** Text fields use a small markup: `code`, **strong**, and [[name]] or [[name|text]] for a link to an article or chapter. */

/** Where an instruction exists. `base` is every ARMv7 CPU. */
export type Availability = 'base' | 'dsp' | 'fp' | 'fpv5' | 'm' | 'a' | 'neon'

/** A syntax form: the pattern, an instruction that uses it, and its limits. Width and bit layout come from the assembled sample.
 * `rename` corrects field names where the encoding calls a register something else than the syntax does. */
export type Form = [syntax: string, sample: string, limits?: string, rename?: Record<string, string>]

export interface Article {
  id: string
  names: string[]
  /** The names to list, if there are too many. The others can still be searched for and linked to. */
  brief?: string[]
  title: string
  on: Availability
  about: string
  forms: Form[]
  operation: string
  flags: string
  notes: string[]
  example: string
  see: string[]
  /** NEON registers to list in the result, such as `q0.s16`; an x type is hexadecimal. */
  show: string
  /** Which CPUs have it, if `on` does not say enough. */
  since?: string
}
export interface Section { title: string; articles: Article[] }

export type Block = string | { table: string[][] } | { code: string; run?: boolean; /** What to type while it runs, a line at a time. */ input?: string; /** Offered for download under this name. */ file?: string; /** Not assembly. */ plain?: boolean } | { list: string[] }
export interface Chapter { id: string; title: string; blocks: Block[] }

export const HEADERS: Record<Availability, string> = {
  base: '', dsp: '.cpu cortex-m4\n', m: '',
  fp: '.cpu cortex-m4\n.fpu fpv4-sp-d16\n', fpv5: '.cpu cortex-m7\n.fpu fpv5-d16\n', a: '.cpu cortex-a15\n.thumb\n', neon: '.cpu cortex-a15\n.fpu neon-vfpv4\n.thumb\n',
}

/** Selects ARM state, which only Cortex-A CPUs have here. */
export const ARM_HEADER = '.cpu cortex-a15\n'

export type Extra = Partial<Pick<Article, 'flags' | 'notes' | 'see' | 'on' | 'id' | 'show' | 'since'>>
/** `names` is space-separated; the first one is the article's id, unless `extra` gives one. */
export function article(names: string, title: string, about: string, forms: Form[], operation: string, example: string, extra: Extra = {}): Article {
  const list = names.split(' ')
  return { id: list[0], names: list, title, about, forms, operation, example, on: 'base', flags: 'Unchanged.', notes: [], see: [], show: '', ...extra }
}
