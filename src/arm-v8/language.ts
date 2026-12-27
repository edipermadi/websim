import { StreamLanguage } from '@codemirror/language'
import { highlighting } from '../editor-language'
import { MNEMONICS, register } from './assembler'
import { scalarRegister } from './simd'

const language = StreamLanguage.define<{ block: boolean }>({
  startState: () => ({ block: false }),
  token(s, state) {
    if (state.block) {
      if (s.skipTo('*/')) { s.match('*/'); state.block = false } else s.skipToEnd()
      return 'comment'
    }
    const first = s.sol() || !s.string.slice(0, s.pos).trim()
    if (s.eatSpace()) return null
    if (s.match('/*')) { state.block = true; return 'comment' }
    // A # starts a comment only at the start of a line. Elsewhere it marks a constant.
    // A parameter of a macro.
    if (s.match(/^\\([A-Za-z_.$][\w.$]*|@|\(\))/)) return 'variableName'
    if (s.match('//') || (first && s.peek() === '#')) { s.skipToEnd(); return 'comment' }
    if (s.match(/^"(\\.|[^"\\])*"?/) || s.match(/^#?'(\\.|[^\\])'?/)) return 'string'
    if (s.match(/^[\w.$]+:(?!\w+:)/)) return 'labelName'
    if (s.match(/^#?:lo12:/)) return 'meta'
    if (s.match(/^#?-?(0[xX][\da-fA-F]+|0[bB][01]+|\d*\.\d+([eE][-+]?\d+)?|\d+([eE][-+]?\d+)?)\b/)) return 'number'
    if (s.match(/^v(\d|[12]\d|3[01])\s*\.\s*\d*[bhsdq]\b/i)) return 'variableName'
    const w = s.match(/^\.?[A-Za-z_$][\w.$]*/) as RegExpMatchArray | null
    if (w) {
      if (w[0][0] === '.') return 'meta'
      if (register(w[0]) || scalarRegister(w[0])) return 'variableName'
      return MNEMONICS.has(w[0].toLowerCase()) ? 'keyword' : null
    }
    s.next()
    return null
  },
  languageData: { commentTokens: { line: '//', block: { open: '/*', close: '*/' } } },
})

/** Highlighting for A64 code. */
export const a64 = [language, highlighting]
