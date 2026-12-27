import { ARM } from './arm/book'
import { COND_NAMES } from './core/bits'
import { parseMnemonic } from './core/encoder'
import { FUNCTIONS } from './core/libc/docs'
import { regNumber } from './core/operands'
import type { Help } from './editor-help'
import { SERVICES } from './reference'
import { THUMB } from './thumb2/names'

/** What each condition means after a comparison. */
export const CONDITIONS: Record<string, string> = {
  eq: 'equal', ne: 'not equal', cs: 'higher or same, unsigned', cc: 'lower, unsigned', hs: 'higher or same, unsigned', lo: 'lower, unsigned', mi: 'negative', pl: 'positive or zero', vs: 'signed overflow', vc: 'no signed overflow',
  hi: 'higher, unsigned', ls: 'lower or same, unsigned', ge: 'greater or equal, signed', lt: 'less, signed', gt: 'greater, signed', le: 'less or equal, signed',
}

/** Whether code after this text is for ARM state. Naming a Cortex-A CPU starts there. */
function inArmState(before: string): boolean {
  const last = [...before.matchAll(/^\s*\.(arm|thumb(?:_func)?|code\s+(?:16|32))\b/gim)].at(-1)
  return last ? /^(arm|code\s+32)$/i.test(last[1]) : /^\s*\.(cpu\s+cortex-[ar]|arch\s+armv7-?[ar])/im.test(before)
}

export const ARM_HELP: Help = {
  book: (before) => (inArmState(before) ? ARM : THUMB),
  isRegister: (name) => regNumber(name) >= 0 || /^([sd]([12]?\d|3[01])|q(\d|1[0-5]))$/i.test(name),
  extra: Object.entries(CONDITIONS).map(([c, text]) => [`b${c}`, `Branch if ${text}`]),
  calls: /^(b|bl|blx)$/i,
  functions: FUNCTIONS,
  library: 'library',
  note(name, operands) {
    const service = /^svc$/i.test(name) && SERVICES.find(([n]) => n === `svc #${/^\s*#?(\d+)/.exec(operands)?.[1]}`)
    if (service) return `Here: ${service[1]}.`
    const m = parseMnemonic(name)
    return m && m.cond !== 14 ? `Here only if ${CONDITIONS[COND_NAMES[m.cond]]}.` : ''
  },
  vector: (operands) => /(^|[\s,{])[dq]\d/i.test(operands),
}
/** Exercises cannot call the C library. */
export const ARM_COURSE_HELP: Help = { ...ARM_HELP, functions: undefined }
