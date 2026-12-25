import { COND_NAMES } from '../core/bits'
import { CHAPTERS } from './chapters'
import { DSP_SECTIONS, FLOAT_SECTIONS } from './extensions'
import { CONTROL, DATA, MEMORY } from './integer'
import type { Article, Chapter, Section } from './types'

export const SECTIONS: Section[] = [...DATA, ...MEMORY, ...CONTROL, ...DSP_SECTIONS, ...FLOAT_SECTIONS]
export const ARTICLES: Article[] = SECTIONS.flatMap((s) => s.articles)

const byName = new Map<string, Article | Chapter>([...CHAPTERS.map((c) => [c.id, c] as const), ...ARTICLES.flatMap((x) => x.names.map((n) => [n, x] as const))])
/** Finds an article by any of its mnemonics, or a chapter by its id. */
export const lookup = (name: string): Article | Chapter | undefined => byName.get(name.toLowerCase())

/** The article for a mnemonic as disassembled, which may carry a type, width, S or condition: "addseq.w". */
export function articleFor(mnemonic: string): string | null {
  const base = mnemonic.toLowerCase().split('.')[0]
  const tries = [base]
  const cond = new RegExp(`(${COND_NAMES.join('|')})$`)
  tries.push(base.replace(cond, ''), base.replace(/s$/, ''), base.replace(cond, '').replace(/s$/, ''))
  if (/^it[te]*$/.test(base)) tries.push('it')
  for (const t of tries) { const hit = byName.get(t); if (hit && 'names' in hit) return t }
  return null
}
