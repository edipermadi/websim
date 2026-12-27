import { formatFloat, formatHalf } from '../../core/vfp'
import type { Machine } from '../machine'

/** A comment such as `// v0.4s = 1, 2, 3, 4` or `// d0 = 2.5`: what a register holds after the line. Lane 0 comes first. */
export interface Claim { line: number; name: string; text: string; /** How numbers are written. */ kind: 'float' | 'hex' | 'int' | 'unsigned' }

const BITS: Record<string, number> = { b: 8, h: 16, s: 32, d: 64, q: 128 }
export function claimsOf(source: string): Claim[] {
  return source.split('\n').flatMap((t, k): Claim[] => {
    const m = /^[^/]*\S *\/\/ ((?:[bhsdq]\d+|v\d+\.\d+[bhsd]|fpsr)) = (.+)$/.exec(t)
    if (!m) return []
    const top = 1n << BigInt((BITS[/[bhsdq]$/.exec(m[1])?.[0] ?? m[1][0]] ?? 32) - 1)
    const kind = /\.|inf|nan/.test(m[2]) ? 'float' : m[2].startsWith('0x') ? 'hex' : m[2].split(', ').some((v) => BigInt(v) >= top) ? 'unsigned' : 'int'
    return [{ line: k + 1, name: m[1], text: m[2], kind }]
  })
}
/** What the register of a claim holds now, written like the claim. */
export function claimText(m: Machine, { name, kind }: Pick<Claim, 'name' | 'kind'>): string {
  if (name === 'fpsr') return `0x${m.vectors.fpsr.toString(16)}`
  const [, letter, n, lanes, element] = /^([a-z])(\d+)(?:\.(\d+)([bhsd]))?$/.exec(name)!
  const bits = BITS[element ?? letter]
  return Array.from({ length: Number(lanes ?? 1) }, (_, k) => {
    const v = bits === 128 ? m.vectors.read(+n, 128) : m.vectors.lane(+n, k, bits)
    if (kind === 'hex') return `0x${v.toString(16).padStart(bits / 4, '0')}`
    if (kind === 'unsigned') return String(v)
    if (kind === 'int') return String(BigInt.asIntN(bits, v))
    const t = bits === 16 ? formatHalf(Number(v)) : formatFloat(bits === 64 ? m.vectors.doubles[2 * +n + k] : m.vectors.singles[4 * +n + k], bits === 32)
    return /^-?\d+$/.test(t) ? `${t}.0` : t
  }).join(', ')
}
