export const CONDS = ['eq', 'ne', 'cs', 'cc', 'mi', 'pl', 'vs', 'vc', 'hi', 'ls', 'ge', 'lt', 'gt', 'le', 'al', 'nv'] as const
/** A register by number. 31 is the stack pointer or the zero register, depending on the instruction. */
export const regName = (n: number, sf: boolean, sp = false): string => (n === 31 ? (sp ? (sf ? 'sp' : 'wsp') : sf ? 'xzr' : 'wzr') : (sf ? 'x' : 'w') + n)
