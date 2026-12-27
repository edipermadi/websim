import type { Kit } from './book'

/** Machine code as someone pastes it, cut into units of 2 or 4 bytes. Returns what is wrong if it is not that. */
export function parseCode(text: string, unit: 2 | 4): number[] | string {
  const words = text.replace(/\\x/gi, ' 0x').split(/[\s,;|]+/).filter(Boolean)
  const digits = words.map((w) => w.replace(/^0x|^#0x/i, '').replaceAll('_', ''))
  const wrong = digits.findIndex((d) => !/^[\da-f]+$/i.test(d))
  if (wrong >= 0) return `“${words[wrong]}” is not a hex number.`
  const size = 2 * unit
  // Pairs of digits are bytes as they are in memory, lowest address first.
  if (digits.length > 1 && digits.every((d) => d.length === 2)) {
    if (digits.length % unit) return `${digits.length} bytes are not a whole number of ${unit === 2 ? 'halfwords' : 'instructions'}.`
    return Array.from({ length: digits.length / unit }, (_, k) => parseInt(digits.slice(k * unit, (k + 1) * unit).reverse().join(''), 16))
  }
  // A single number may lack its leading zeros.
  if (digits.length === 1 && /^#?0x/i.test(words[0]) && digits[0].length < size) digits[0] = digits[0].padStart(size, '0')
  const odd = digits.findIndex((d) => d.length % size)
  if (odd >= 0) return `“${words[odd]}” has ${digits[odd].length} digit${digits[odd].length > 1 ? 's' : ''}. ${unit === 2 ? 'Enter 4 hex digits per halfword' : 'Enter 8 hex digits per instruction'}, or bytes as pairs of digits.`
  return digits.flatMap((d) => d.match(new RegExp(`.{${size}}`, 'g'))!.map((x) => parseInt(x, 16)))
}

export const codeText = (units: number[], unit: 2 | 4) => units.map((u) => u.toString(16).padStart(2 * unit, '0')).join(' ')

/** Whether a search looks like machine code. Words such as fadd are hex digits too, so without 0x it takes 8 digits, or one digit from 0 to 9. */
export const looksLikeCode = (text: string, unit: 2 | 4): boolean => {
  const t = text.trim()
  if (!/^(0x)?[\da-f]{4}/i.test(t.replace(/^([\da-f]{2}) (?=[\da-f]{2}\b)/i, '$1')) || typeof parseCode(t, unit) === 'string') return false
  return /^0x/i.test(t) || t.replace(/\s/g, '').length >= 8 || /\d/.test(t)
}

const swap = (u: number, unit: 2 | 4) => { let v = 0; for (let k = 0; k < unit; k++) v = v * 256 + (Math.floor(u / 2 ** (8 * k)) & 255); return v }
/** If the code makes no sense, or hardly any, but does with its bytes the other way round, that code. */
export function swapped(units: number[], { decoder }: Kit): number[] | null {
  const { decode, usual } = decoder
  if (decode(units).every((d) => d.known) && (!usual || !units.length || units.some(usual))) return null
  const other = units.map((u) => swap(u, decoder.unit))
  return decode(other).every((d) => d.known) && (!usual || other.every(usual)) ? other : null
}
