import { h, inject, type FunctionalComponent, type VNodeChild } from 'vue'
import { BOOK, BOOK_URL, nameOf } from './book'

/** Renders the article markup: `code`, **strong**, [[name]] and [[name|text]]. */
export const RichText: FunctionalComponent<{ text: string }> = ({ text }) => {
  const { lookup } = inject(BOOK)!
  const url = inject(BOOK_URL, '')
  return text.split(/(`[^`]*`|\*\*[^*]+\*\*|\[\[[^\]]+\]\])/).map((part): VNodeChild => {
    if (part[0] === '`') return h('code', part.slice(1, -1))
    if (part.startsWith('**')) return h('strong', part.slice(2, -2))
    const link = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/.exec(part)
    if (!link) return part
    const target = lookup(link[1])
    const chapter = target && 'blocks' in target
    const label = link[2] ?? (!target ? link[1] : 'blocks' in target ? target.title : target.id === link[1] ? nameOf(target) : link[1])
    return h('a', { href: `${url}#${link[1]}` }, chapter || link[2] ? label : h('code', label))
  })
}
RichText.props = ['text']

/** Assembly source with comments and mnemonics marked. */
export const Code: FunctionalComponent<{ source: string }> = ({ source }) => {
  const mark = inject(BOOK, undefined)?.comment
  const parts = mark === '#' ? /^([^#]*)(#.*)?$/ : mark ? /^(.*?)(\/\/.*)?$/ : /^([^@]*)(@.*)?$/
  return h('pre', { class: 'code', tabindex: 0 }, source.replace(/\n$/, '').split('\n').flatMap((line, k): VNodeChild[] => {
    const [, body, comment] = parts.exec(line)!
    const m = /^(\s*(?:[\w.$]+:)?\s*)([.\w]+)?(.*)$/.exec(body)!
    return [k ? '\n' : '', m[1], m[2] ? h(m[2][0] === '.' ? 'i' : 'b', m[2]) : '', m[3], comment ? h('span', { class: 'comment' }, comment) : '']
  }))
}
Code.props = ['source']
