import type { Form } from '../../thumb2/types'

/** Two values for each operand name. They differ, so that the bits which differ too are the ones that the operand controls. */
const VALUES: Record<string, [string, string]> = {
  shift: ['lsl', 'asr'], extend: ['uxtb', 'sxth'], amount: ['1', '31'], cond: ['eq', 'lt'], label: ['.', '. + 12'], lsb: ['4', '17'], width: ['8', '30'],
  nzcv: ['0', '15'], option: ['sy', 'ishld'], sysreg: ['nzcv', 'tpidr_el0'], prfop: ['pldl1keep', 'pstl3strm'],
}
'd n m a t t2 s'.split(' ').forEach((r, k) => { for (const w of ['X', 'W']) VALUES[w + r] = [`${w.toLowerCase()}${k}`, `${w.toLowerCase()}${k + 10}`] })

// Floating-point registers are numbered from 0 to 15 as well.
for (const w of 'BHSDQ') 'd n m a t t2'.split(' ').forEach((r, k) => { VALUES[w + r] = [`${w.toLowerCase()}${k}`, `${w.toLowerCase()}${k + 10}`] })

export type Values = Record<string, [string, string]>
/** Fills in a syntax. The first way leaves out what is optional; the second has everything, and sp where that is allowed. */
export function fill(syntax: string, way: 0 | 1, values: Values = {}): string {
  let s = syntax
  while (/\{/.test(s)) s = s.replace(/\{([^{}]*)\}/g, way ? '$1' : '')
  const opposite: Record<string, string> = { eq: 'ne', lt: 'ge' }
  const cond = (values.cond ?? VALUES.cond)[way]
  return s.replace(/invert\(cond\)/g, opposite[cond]).replace(/(\w+)\|(W?SP)|[A-Za-z_]\w*/g, (word, reg?: string, sp?: string) => {
    if (reg) return values[word]?.[way] ?? (way ? sp!.toLowerCase() : VALUES[reg][0])
    return (values[word] ?? VALUES[word])?.[way] ?? word
  }).replace(/ +([,\]])/g, '$1').trim()
}
/** The same instruction on w registers. Addresses stay as they are. */
export const narrow = (code: string): string => code.replace(/\[.*?\]|\bx(\d+|zr)\b|\bsp\b/g, (t, n) => (t[0] === '[' ? t : t === 'sp' ? 'wsp' : `w${n}`))

/** For an alias: the instruction that it stands for, and the values to check that with. */
export const ALIASES = new Map<string, { real: string; values: Values }>()
interface Options { /** What an alias stands for. */ real?: string; values?: Values; /** More instructions of this form, if those made from the values do not show every field. */ more?: string[] }

/** One syntax form. Its samples, one per line, are made from the syntax itself. */
export function form(syntax: string, limits?: string, { real, values = {}, more = [] }: Options = {}): Form {
  if (real) ALIASES.set(syntax, { real, values })
  return [syntax, [fill(syntax, 0, values), fill(syntax, 1, values), ...more].join('\n'), limits]
}
