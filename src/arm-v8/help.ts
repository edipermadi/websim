import { CONDITIONS } from '../arm-help'
import type { Help } from '../editor-help'
import { register } from './assembler'
import { FUNCTIONS } from './libc/docs'
import { A64_BOOK } from './book'
import { isInteger } from './reference'

const vector = (operands: string) => /(^|[\s,{])(v\d+|[bhsdq]\d+)\b/i.test(operands)
export const A64_HELP: Help = {
  book: () => A64_BOOK,
  isRegister: (name) => register(name) !== null || /^([vbhsdq]([12]?\d|3[01])(\.\w+)?)$/i.test(name),
  extra: Object.entries(CONDITIONS).map(([c, text]) => [`b.${c}`, `Branch if ${text}`]),
  calls: /^bl?$/i,
  functions: FUNCTIONS,
  library: 'library',
  vector,
  alias: (name) => name.replace(/^b\.?hs$/i, 'b.cs').replace(/^b\.?lo$/i, 'b.cc'),
  note: (name) => { const c = CONDITIONS[/^b\.?(\w\w)$/i.exec(name)?.[1].toLowerCase() ?? '']; return c && !isInteger(name) ? `Here if ${c}.` : '' },
}
/** Exercises cannot call the C library. */
export const A64_COURSE_HELP: Help = { ...A64_HELP, functions: undefined }
