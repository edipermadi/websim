import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language'
import { setDiagnostics } from '@codemirror/lint'
import type { EditorState } from '@codemirror/state'
import { tags } from '@lezer/highlight'
import type { Diagnostic } from './core/assembler'
import { parseMnemonic } from './core/encoder'
import { regNumber } from './core/operands'

const language = StreamLanguage.define<{ block: boolean }>({
  startState: () => ({ block: false }),
  token(s, state) {
    if (state.block) {
      if (s.skipTo('*/')) { s.match('*/'); state.block = false } else s.skipToEnd()
      return 'comment'
    }
    if (s.eatSpace()) return null
    if (s.match('/*')) { state.block = true; return 'comment' }
    if (s.match('//') || s.peek() === '@' || (s.peek() === '#' && !s.string.slice(0, s.pos).trim())) { s.skipToEnd(); return 'comment' }
    if (s.match(/^"(\\.|[^"\\])*"?/) || s.match(/^'(\\.|[^\\])'?/)) return 'string'
    if (s.match(/^[\w.$]+:/)) return 'labelName'
    if (s.match(/^\.(cpu|arch|fpu)\s+[^\s@;]+/i) || s.match(/^\.[A-Za-z][\w.]*/)) return 'meta'
    if (s.match(/^#?-?(0[xX][\da-fA-F]+|0[bB][01]+|\d+)\b/)) return 'number'
    const w = s.match(/^[A-Za-z_$][\w.$]*/) as RegExpMatchArray | null
    if (w) {
      if (regNumber(w[0]) >= 0 || /^([sd]([12]?\d|3[01])|q(\d|1[0-5]))$/i.test(w[0])) return 'variableName'
      return parseMnemonic(w[0]) || /^it[te]{0,3}$/i.test(w[0]) ? 'keyword' : null
    }
    s.next()
    return null
  },
  languageData: { commentTokens: { line: '@' } },
})

const highlight = HighlightStyle.define([
  { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: tags.keyword, color: 'var(--green)', fontWeight: '600' },
  { tag: tags.variableName, color: 'var(--copper)' },
  { tag: tags.number, color: 'var(--blue)' },
  { tag: tags.string, color: 'var(--blue)' },
  { tag: tags.meta, color: 'var(--muted)', fontWeight: '600' },
  { tag: tags.labelName, color: 'var(--ink)', fontWeight: '600' },
])

/** Highlighting for the code editors. */
export const assembly = [language, syntaxHighlighting(highlight)]

/** Marks the lines with errors. */
export const diagnostics = (state: EditorState, errors: Diagnostic[]) => setDiagnostics(state, errors.map((e) => {
  const line = state.doc.line(Math.min(Math.max(e.line, 1), state.doc.lines))
  const indent = line.text.length - line.text.trimStart().length
  return { from: line.from + indent, to: line.to, severity: 'error' as const, message: e.message }
}))
