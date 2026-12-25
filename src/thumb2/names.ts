import { COND_NAMES } from '../core/bits'
import { CHAPTERS } from './chapters'
import { DSP_SECTIONS, FLOAT_SECTIONS } from './extensions'
import { CONTROL, DATA, MEMORY } from './integer'
import { NEON_SECTIONS } from './neon'
import type { Article, Chapter, Section } from './types'

export const SECTIONS: Section[] = [...DATA, ...MEMORY, ...CONTROL, ...DSP_SECTIONS, ...FLOAT_SECTIONS, ...NEON_SECTIONS]
export const ARTICLES: Article[] = SECTIONS.flatMap((s) => s.articles)

const byName = new Map<string, Article | Chapter>([...CHAPTERS, ...ARTICLES].map((x) => [x.id, x]))
/** NEON articles by mnemonic. Some mnemonics, such as vadd, have a scalar article too. */
const vectors = new Map<string, Article>()
for (const x of ARTICLES) {
  for (const n of x.names) {
    if (x.on === 'neon') vectors.set(n, x)
    const other = byName.get(n)
    if (!other) byName.set(n, x)
    else if (other !== x && 'see' in other) {
      if (!other.see.includes(x.id)) other.see.push(x.id)
      if (!x.see.includes(other.id)) x.see.push(other.id)
    }
  }
}
/** The page address of a mnemonic in an article: its own name, unless that leads to another article. */
export const anchor = (x: Article, name: string): string => (byName.get(name) === x ? name : x.id)
export const nameOf = (x: Article): string => (x.id === x.names[0] ? x.id : `${x.names[0]} (NEON)`)
/** Finds an article by its id or any of its mnemonics, or a chapter by its id. */
export const lookup = (name: string): Article | Chapter | undefined => byName.get(name.toLowerCase())

/** The article for a mnemonic as disassembled, which may carry a type, width, S or condition: "addseq.w". `vector` prefers NEON. */
export function articleFor(mnemonic: string, vector = false): string | null {
  const base = mnemonic.toLowerCase().split('.')[0]
  const tries = [base]
  const cond = new RegExp(`(${COND_NAMES.join('|')})$`)
  tries.push(base.replace(cond, ''), base.replace(/s$/, ''), base.replace(cond, '').replace(/s$/, ''))
  if (/^it[te]*$/.test(base)) tries.push('it')
  for (const t of vector ? tries : []) { const hit = vectors.get(t); if (hit) return anchor(hit, t) }
  for (const t of tries) { const hit = byName.get(t); if (hit && 'names' in hit) return t }
  return null
}
