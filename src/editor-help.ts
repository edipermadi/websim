import { acceptCompletion, autocompletion, completionStatus, moveCompletionSelection, selectedCompletionIndex, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { Prec, type EditorState, type Extension } from '@codemirror/state'
import { hoverTooltip, keymap } from '@codemirror/view'
import type { Book } from './thumb2/book'
import type { Article } from './thumb2/types'

/** What the editor has to know about an instruction set. The texts come from its reference. */
export interface Help {
  /** The reference for code that follows this text, which can switch the instruction set. */
  book(before: string): Book
  isRegister(name: string): boolean
  /** More instructions than the reference has articles for, such as beq. */
  extra?: [name: string, title: string][]
  /** Instructions that take a function. */
  calls: RegExp
  /** Instructions that take the address of a function after their first comma. */
  addresses?: RegExp
  functions?: Record<string, [declaration: string, text: string]>
  /** The chapter about the functions. */
  library?: string
  /** Something to add about an instruction as written. */
  note?(mnemonic: string, operands: string): string
  /** The name that the reference has for an instruction, if it is another one. */
  alias?(mnemonic: string): string
  /** Whether operands use floating-point or vector registers. */
  vector(operands: string): boolean
}

/** A piece of help. The text uses the markup of the articles. */
export interface Entry {
  name: string
  title: string
  text: string
  /** Shown as code. */
  lines: string[]
  /** The place in the reference. */
  link: string
}

export interface Names { labels: Map<string, number>; constants: Map<string, string>; macros: Map<string, number>; registers: Map<string, string> }
/** The names that a program defines, with the line or the value. */
export function namesIn(source: string): Names {
  const names: Names = { labels: new Map(), constants: new Map(), macros: new Map(), registers: new Map() }
  source.split('\n').forEach((line, k) => {
    for (let m, rest = line; (m = /^\s*([A-Za-z_.$][\w.$]*):/.exec(rest)); rest = rest.slice(m[0].length)) names.labels.set(m[1], k + 1)
    const c = /^\s*\.(?:equ|set|equiv)\s+([\w.$]+)\s*,\s*([^@;]*?)\s*(?:$|[@;]|\/\/|\s#\s)/.exec(line)
    if (c) names.constants.set(c[1], c[2])
    const m = /^\s*\.macro\s+([\w.$]+)/.exec(line)
    if (m) names.macros.set(m[1], k + 1)
    const r = /^\s*([\w.$]+)\s+\.req\s+(\w+)/.exec(line)
    if (r) names.registers.set(r[1], r[2])
  })
  return names
}

/** The statement around a column of a line, without labels: its instruction or directive, and where that starts and ends. */
export function statementAt(line: string, column: number): { op: string; from: number; to: number; operands: string } {
  let from = line.lastIndexOf(';', column - 1) + 1
  const end = line.indexOf(';', column)
  const text = line.slice(0, end < 0 ? undefined : end)
  for (let m; (m = /^\s*[\w.$]+:/.exec(text.slice(from))) && from + m[0].length <= column;) from += m[0].length
  from += /^\s*/.exec(text.slice(from))![0].length
  const op = /^[\w.$]*/.exec(text.slice(from))![0]
  return { op, from, to: from + op.length, operands: text.slice(from + op.length) }
}

const directives = new WeakMap<Book, Map<string, Entry>>()
/** Directives, from the tables of the reference. */
function directivesOf(book: Book): Map<string, Entry> {
  let all = directives.get(book)
  if (all) return all
  all = new Map()
  for (const c of book.chapters) {
    for (const b of c.blocks) {
      if (typeof b === 'string' || !('table' in b) || b.table[0][0] !== 'Directive') continue
      const [[, heading], ...rows] = b.table
      for (const [names, text] of rows) {
        // "Stores" and "Moves to a multiple of" go on in the row; "Effect" is only a title.
        const full = /^(Effect|Meaning)$/.test(heading) ? text : `${heading} ${text}`
        for (const [, syntax] of names.matchAll(/`([^`]+)`/g)) {
          const name = /^\.\w+/.exec(syntax)?.[0]
          if (name && !all.has(name)) all.set(name, { name, title: '', text: `${full[0].toUpperCase()}${full.slice(1)}.`, lines: /\s/.test(syntax) ? [syntax] : [], link: c.id })
        }
      }
    }
  }
  directives.set(book, all)
  return all
}

const articleEntry = (book: Book, x: Article, name: string, note = ''): Entry => ({
  name, title: x.title, text: note ? `${x.about} ${note}` : x.about, lines: x.forms.slice(0, 3).map((f) => f[0]), link: book.anchor(x, x.names.includes(name) ? name : x.names[0]),
})

function instruction(help: Help, book: Book, name: string, operands: string): Entry | null {
  // In some names, such as sext.b, the part after the dot is not a type.
  const known = help.alias?.(name) ?? name
  const whole = known.includes('.') ? book.lookup(known) : undefined
  const id = book.articleFor(known, help.vector(operands))
  const x = whole ?? (id && book.lookup(id))
  return x && 'names' in x ? articleEntry(book, x, name.toLowerCase(), help.note?.(name, operands)) : null
}
const functionEntry = (help: Help, name: string): Entry | null => {
  const f = help.functions && Object.hasOwn(help.functions, name) ? help.functions[name] : null
  return f && { name, title: 'function of the C library', text: f[1], lines: [f[0]], link: help.library ?? '' }
}

/** Explains a word of the program, or null. */
export function explain(help: Help, source: string, line: number, column: number): { entry: Entry; from: number; to: number } | null {
  const lines = source.split('\n')
  const text = lines[line - 1]
  let from = column
  let to = column
  while (from > 0 && /[\w.$]/.test(text[from - 1])) from--
  while (to < text.length && /[\w.$]/.test(text[to])) to++
  const name = text.slice(from, to)
  if (!name) return null
  const found = (entry: Entry | null) => entry && { entry, from, to }
  const plain = (title: string, extra: Partial<Entry> = {}) => found({ name, title, text: '', lines: [], link: '', ...extra })
  const st = statementAt(text, from)
  const names = namesIn(source)
  const book = help.book(lines.slice(0, line - 1).join('\n'))
  if (st.from === from) {
    if (text[to] === ':') return plain('label')
    if (name[0] === '.') return found(directivesOf(book).get(name.toLowerCase()) ?? null)
    if (names.macros.has(name)) return plain(`macro, defined in line ${names.macros.get(name)}`)
    return found(instruction(help, book, name, st.operands))
  }
  if (names.labels.has(name)) return plain(`label in line ${names.labels.get(name)}`)
  if (names.constants.has(name)) return plain(`constant, ${names.constants.get(name)}`)
  if (names.registers.has(name)) return plain(`another name for ${names.registers.get(name)}`)
  if (help.isRegister(name)) return plain('register')
  return found(functionEntry(help, name))
}

export type Kind = 'keyword' | 'function' | 'label' | 'constant' | 'register' | 'macro'
export interface Suggestion { name: string; kind: Kind; title: string; entry?: () => Entry | null }

/** What can go on with the text before a column. `explicit`: somebody asked for it. */
export function suggest(help: Help, source: string, line: number, column: number, explicit = false): { from: number; list: Suggestion[] } | null {
  const lines = source.split('\n')
  const text = lines[line - 1].slice(0, column)
  const from = column - /[\w.$]*$/.exec(text)![0].length
  const typed = text.slice(from).toLowerCase()
  if (/^\d/.test(typed) || (!explicit && typed.length < 2)) return null
  const st = statementAt(text, column)
  const names = namesIn(lines.map((l, k) => (k === line - 1 ? '' : l)).join('\n'))
  const book = help.book(lines.slice(0, line - 1).join('\n'))
  const all: Suggestion[] = []
  const add = (kind: Kind, list: Iterable<string>, title: (name: string) => string, entry?: (name: string) => Entry | null) => {
    for (const name of list) all.push({ name, kind, title: title(name), entry: entry && (() => entry(name)) })
  }
  if (from === st.from) {
    if (typed[0] === '.') {
      const known = directivesOf(book)
      add('keyword', known.keys(), () => '', (n) => known.get(n)!)
    } else {
      const { macros } = names
      add('macro', macros.keys(), () => 'macro')
      // Instructions of all CPUs come before those that only some have.
      const articles = [...book.articles].sort((a, b) => Number(a.on !== 'base') - Number(b.on !== 'base'))
      for (const x of articles) for (const n of x.names) all.push({ name: n, kind: 'keyword', title: x.title, entry: () => articleEntry(book, x, n) })
      for (const [n, title] of help.extra ?? []) all.push({ name: n, kind: 'keyword', title, entry: () => instruction(help, book, n, '') })
    }
  } else {
    if (st.op[0] === '.' && !/^\.(word|long|int|4byte|hword|short|byte|xword|8byte|dword|quad|global|globl|type|if|rept|space|skip|fill|equ|set|equiv)$/i.test(st.op)) return null
    if (!explicit && help.isRegister(typed)) return null
    add('label', names.labels.keys(), (n) => `line ${names.labels.get(n)}`)
    add('constant', names.constants.keys(), (n) => names.constants.get(n)!)
    add('register', names.registers.keys(), (n) => names.registers.get(n)!)
    if (help.functions && (help.calls.test(st.op) || text[from - 1] === '=' || (help.addresses?.test(st.op) && text.slice(st.to, from).includes(',')))) add('function', Object.keys(help.functions), () => 'C library', (n) => functionEntry(help, n))
  }
  const seen = new Set<string>()
  const list = all.filter((s) => s.name.toLowerCase().startsWith(typed) && !seen.has(s.name) && seen.add(s.name))
  // The shortest first, so that add comes before addw. The order is kept otherwise.
  const own = (s: Suggestion) => (s.kind === 'function' || s.kind === 'keyword' ? 1 : 0)
  list.sort((a, b) => own(a) - own(b) || a.name.length - b.name.length)
  // Nothing to add to a word that is complete.
  return list.length && !(list.length === 1 && list[0].name.toLowerCase() === typed) ? { from, list: list.slice(0, 50) } : null
}

/** The article markup without vue. Links lead to a new tab, or are plain text if there is no address. */
function markup(text: string, book: Book, url: string): Node[] {
  return text.split(/(`[^`]*`|\*\*[^*]+\*\*|\[\[[^\]]+\]\])/).filter(Boolean).map((part) => {
    const make = (tag: string, t: string) => { const e = document.createElement(tag); e.textContent = t; return e }
    if (part[0] === '`') return make('code', part.slice(1, -1))
    if (part.startsWith('**')) return make('strong', part.slice(2, -2))
    const link = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/.exec(part)
    if (!link) return document.createTextNode(part)
    const target = book.lookup(link[1])
    const label = link[2] ?? (target && 'blocks' in target ? target.title : link[1])
    if (!url) return document.createTextNode(label)
    const a = make('a', label) as HTMLAnchorElement
    a.href = `${url}#${link[1]}`
    a.target = '_blank'
    return a
  })
}

function render(entry: Entry, book: Book, url: string, value = ''): HTMLElement {
  const box = document.createElement('div')
  box.className = 'cm-help'
  const add = (tag: string, name: string, ...content: (Node | string)[]) => {
    const e = document.createElement(tag)
    e.className = name
    e.append(...content)
    box.append(e)
    return e
  }
  const name = document.createElement('code')
  name.textContent = entry.name
  add('div', 'cm-help-name', name, entry.title ? ` ${entry.title}` : '')
  if (value) add('div', 'cm-help-value', value)
  if (entry.text) add('p', '', ...markup(entry.text, book, url))
  if (entry.lines.length) add('pre', '', entry.lines.join('\n'))
  if (url && entry.link) {
    const a = add('a', '', 'Read more') as HTMLAnchorElement
    a.href = `${url}#${entry.link}`
    a.target = '_blank'
  }
  return box
}

const TYPES: Record<Kind, string> = { keyword: 'keyword', function: 'function', label: 'variable', constant: 'constant', register: 'variable', macro: 'function' }
/** Comments and strings are not code. */
const isCode = (state: EditorState, pos: number, side: -1 | 1) => !/comment|string/.test(syntaxTree(state).resolveInner(pos, side).name)

/** Suggestions while typing, and explanations under the mouse. `base` is the folder of the references. `value` tells what a name holds now. */
export function editorHelp(help: Help, base: string, value: (name: string) => string = () => ''): Extension {
  const urlOf = (book: Book) => `${base}${book.path}/`
  const complete = (c: CompletionContext): CompletionResult | null => {
    if (!isCode(c.state, c.pos, -1)) return null
    const line = c.state.doc.lineAt(c.pos)
    const found = suggest(help, c.state.doc.toString(), line.number, c.pos - line.from, c.explicit)
    if (!found) return null
    const book = help.book(c.state.sliceDoc(0, line.from))
    return {
      from: line.from + found.from, filter: false,
      options: found.list.map(({ name, kind, title, entry }): Completion => ({
        label: name, type: TYPES[kind], detail: title,
        info: entry && (() => { const e = entry(); return e && render(e, book, '') }),
      })),
    }
  }
  return [
    // Nothing is selected at first, so that Enter still ends the line.
    autocompletion({ override: [complete], selectOnOpen: false, icons: false, interactionDelay: 0 }),
    Prec.high(keymap.of([{
      key: 'Tab',
      run: (v) => {
        if (completionStatus(v.state) !== 'active') return false
        if ((selectedCompletionIndex(v.state) ?? -1) < 0) moveCompletionSelection(true)(v)
        return acceptCompletion(v)
      },
    }])),
    hoverTooltip((v, pos, side) => {
      if (!isCode(v.state, pos, side)) return null
      const line = v.state.doc.lineAt(pos)
      const hit = explain(help, v.state.doc.toString(), line.number, pos - line.from)
      if (!hit || (hit.from === pos - line.from && side < 0) || (hit.to === pos - line.from && side > 0)) return null
      const book = help.book(v.state.sliceDoc(0, line.from))
      const own = /^(label|register|another name)/.test(hit.entry.title)
      return { pos: line.from + hit.from, end: line.from + hit.to, above: true, create: () => ({ dom: render(hit.entry, book, urlOf(book), own ? value(hit.entry.title.startsWith('another') ? hit.entry.title.split(' ').at(-1)! : hit.entry.name) : '') }) }
    }, { hoverTime: 400 }),
  ]
}
