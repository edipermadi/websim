import type { InjectionKey } from 'vue'
import { COND_NAMES } from '../core/bits'
import type { Article, Chapter, Section } from './types'

/** One instruction reference: its content and the ways to find something in it. */
export interface Book {
  /** The instruction set, such as "Thumb-2". */
  name: string
  /** Its folder below the simulator's. */
  path: string
  /** What starts a comment; `@` if not given. */
  comment?: '#' | '//'
  /** For ARM state rather than Thumb. */
  arm?: boolean
  about: string
  chapters: Chapter[]
  sections: Section[]
  articles: Article[]
  /** Finds an article by its id or any of its mnemonics, or a chapter by its id. */
  lookup(name: string): Article | Chapter | undefined
  /** The page address of a mnemonic in an article: its own name, unless that leads to another article. */
  anchor(x: Article, name: string): string
  /** The article for a mnemonic as disassembled, which may carry a type, width, S or condition: "addseq.w". `vector` prefers NEON. */
  articleFor(mnemonic: string, vector?: boolean): string | null
  search(query: string): { chapters: Chapter[]; sections: Section[] }
}
export const BOOK: InjectionKey<Book> = Symbol('book')

export interface BitField { text: string; /** Bits wide. */ width: number; fixed: boolean; name: string; /** What fixed bits are called, such as funct3. */ role?: string }
/** The number of the highest bit in each row. Thumb numbers both halfwords of an instruction from 15, and ARM the two halves of a word from 31. */
export const topBits = (rows: BitField[][], arm = false): number[] => rows.map((row, k) => row.reduce((n, f) => n + f.width, arm ? 16 * (rows.length - 1 - k) : 0) - 1)
/** How to write an instruction, and the machine code this gives: more than one instruction for some pseudo-instructions. */
export interface Drawing { syntax: string; limits?: string; label: string; parts: { /** The real instruction, if the syntax is not one. */ code?: string; rows: BitField[][] }[] }
export interface Outcome { registers: [string, string][]; /** '' if the CPU has none. */ flags: string; output: string; message: string; ok: boolean }
/** What the reference page needs from an instruction set: its assembler and its CPU. */
export interface Kit {
  simulator: string
  /** Sentences with a link, for the front page. */
  more: { text: string; href: string; label: string }[]
  availability(x: Article): string
  drawings(x: Article): Drawing[]
  /** The example as a complete program. */
  source(x: Article): string
  run(source: string, show: string): Outcome
  decoder: Decoder
}
/** One instruction of pasted machine code. */
export interface Decoded {
  /** The code in hex, as in a listing. */
  code: string
  text: string
  /** Whether it is an instruction at all. */
  known: boolean
  /** Its size, format or real name. */
  form: string
  about: string
  article: string | null
  rows: { name: string; bits: string; value: number; kind: string }[][]
  tops: number[]
  fields: { name: string; bits: string; value: number; meaning: string }[]
}
export type Unit = 2 | 4 | 'mixed'
export interface Decoder {
  /** Bytes in the smallest piece of code. `mixed` is for numbers of 2 or 4 bytes that are one instruction each, as in RISC-V. */
  unit: Unit
  samples: { code: string; label: string }[]
  /** What else to know. */
  note?: string
  /** The reference for the other instruction set of the same CPU. */
  other?: { name: string; href: string }
  decode(units: number[]): Decoded[]
  /** Whether code looks like that of real programs, if nearly all bits have a meaning anyway. */
  usual?(unit: number): boolean
}
export const KIT: InjectionKey<Kit> = Symbol('kit')
/** Where the book is, for pages that link to it from elsewhere. */
export const BOOK_URL: InjectionKey<string> = Symbol('book url')

export const nameOf = (x: Article): string => (x.id === x.names[0] ? x.id : `${x.names[0]} (${x.id.endsWith('-vector') ? 'vector' : 'NEON'})`)

export function createBook(info: Pick<Book, 'name' | 'path' | 'comment' | 'arm' | 'about' | 'chapters' | 'sections'>): Book {
  const { chapters, sections } = info
  const articles = sections.flatMap((s) => s.articles)
  const byName = new Map<string, Article | Chapter>([...chapters, ...articles].map((x) => [x.id, x]))
  /** NEON articles by mnemonic. Some mnemonics, such as vadd, have a scalar article too. */
  const vectors = new Map<string, Article>()
  for (const x of articles) {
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
  const anchor = (x: Article, name: string) => (byName.get(name) === x ? name : x.id)

  function articleFor(mnemonic: string, vector = false): string | null {
    const base = mnemonic.toLowerCase().split('.')[0]
    const tries = [base]
    const cond = new RegExp(`(${COND_NAMES.join('|')})$`)
    tries.push(base.replace(cond, ''), base.replace(/s$/, ''), base.replace(cond, '').replace(/s$/, ''))
    if (/^it[te]*$/.test(base)) tries.push('it')
    for (const t of vector ? tries : []) { const hit = vectors.get(t); if (hit) return anchor(hit, t) }
    for (const t of tries) { const hit = byName.get(t); if (hit && 'names' in hit) return t }
    return null
  }

  function search(query: string): { chapters: Chapter[]; sections: Section[] } {
    const q = query.trim().toLowerCase()
    if (!q) return { chapters, sections }
    const pick = (test: (x: Article) => boolean) => sections.map((s) => ({ title: s.title, articles: s.articles.filter(test) })).filter((s) => s.articles.length)
    const named = pick((x) => x.names.some((n) => n.includes(q)) || x.title.toLowerCase().includes(q))
    // A directive such as .word is found through the tables that list it.
    const lists = (c: Chapter) => q.length > 1 && c.blocks.some((b) => typeof b === 'object' && 'table' in b && b.table.some((r) => (r[0].match(/\.\w+/g) ?? []).some((d) => d.startsWith(q[0] === '.' ? q : `.${q}`))))
    const pages = chapters.filter((c) => c.title.toLowerCase().includes(q) || c.id.includes(q) || lists(c))
    if (named.length || pages.length) return { chapters: pages, sections: named }
    return { chapters: pages, sections: pick((x) => x.about.toLowerCase().includes(q)) }
  }

  return { ...info, articles, lookup: (name) => byName.get(name.toLowerCase()), anchor, articleFor, search }
}
