import { StreamLanguage } from '@codemirror/language'
import { highlighting } from '../editor-language'
import { MNEMONICS } from './assembler'
import { floatNumber, regNumber } from './isa'
import { vectorNumber } from './vector-isa'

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
    if (s.peek() === '#') { s.skipToEnd(); return 'comment' }
    if (s.match(/^"(\\.|[^"\\])*"?/) || s.match(/^'(\\.|[^\\])'?/)) return 'string'
    if (s.match(/^[\w.$]+:/)) return 'labelName'
    if (s.match(/^\.[A-Za-z][\w.]*/) || s.match(/^%[a-z_]+(?=\s*\()/)) return 'meta'
    if (s.match(/^-?(0[xX][\da-fA-F]+|0[bB][01]+|\d+)\b/)) return 'number'
    const w = s.match(/^[A-Za-z_$][\w.$]*/) as RegExpMatchArray | null
    if (w) {
      if (regNumber(w[0]) >= 0 || floatNumber(w[0]) >= 0 || vectorNumber(w[0].replace(/\.t$/i, '')) >= 0) return 'variableName'
      return MNEMONICS.has(w[0].toLowerCase()) ? 'keyword' : null
    }
    s.next()
    return null
  },
  languageData: { commentTokens: { line: '#' } },
})

/** Highlighting for RISC-V code. */
export const riscv = [language, highlighting]
