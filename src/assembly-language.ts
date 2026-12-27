import { StreamLanguage } from '@codemirror/language'
import { parseMnemonic } from './core/encoder'
import { regNumber } from './core/operands'
import { highlighting } from './editor-language'

const language = StreamLanguage.define<{ block: boolean }>({
  startState: () => ({ block: false }),
  token(s, state) {
    if (state.block) {
      if (s.skipTo('*/')) { s.match('*/'); state.block = false } else s.skipToEnd()
      return 'comment'
    }
    if (s.eatSpace()) return null
    if (s.match('/*')) { state.block = true; return 'comment' }
    // A parameter of a macro.
    if (s.match(/^\\([A-Za-z_.$][\w.$]*|@|\(\))/)) return 'variableName'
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

/** Highlighting for ARM code. */
export const assembly = [language, highlighting]
