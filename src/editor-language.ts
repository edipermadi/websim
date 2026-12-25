import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { setDiagnostics } from '@codemirror/lint'
import type { EditorState } from '@codemirror/state'
import { tags } from '@lezer/highlight'
import type { Diagnostic } from './core/source'

const highlight = HighlightStyle.define([
  { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: tags.keyword, color: 'var(--green)', fontWeight: '600' },
  { tag: tags.variableName, color: 'var(--copper)' },
  { tag: tags.number, color: 'var(--blue)' },
  { tag: tags.string, color: 'var(--blue)' },
  { tag: tags.meta, color: 'var(--muted)', fontWeight: '600' },
  { tag: tags.labelName, color: 'var(--ink)', fontWeight: '600' },
])

export const highlighting = syntaxHighlighting(highlight)

/** Marks the lines with errors. */
export const diagnostics = (state: EditorState, errors: Diagnostic[]) => setDiagnostics(state, errors.map((e) => {
  const line = state.doc.line(Math.min(Math.max(e.line, 1), state.doc.lines))
  const indent = line.text.length - line.text.trimStart().length
  return { from: line.from + indent, to: line.to, severity: 'error' as const, message: e.message }
}))
