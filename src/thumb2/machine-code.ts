import type { Kit, Unit } from './book'

/** Whether a RISC-V instruction is a compressed one of 2 bytes. */
const isShort = (u: number) => u % 4 !== 3 && u <= 0xffff

/** Machine code as someone pastes it, cut into units. Returns what is wrong if it is not that. */
export function parseCode(text: string, unit: Unit): number[] | string {
  const words = text.replace(/\\x/gi, ' 0x').split(/[\s,;|]+/).filter(Boolean)
  const digits = words.map((w) => w.replace(/^0x|^#0x/i, '').replaceAll('_', ''))
  const wrong = digits.findIndex((d) => !/^[\da-f]+$/i.test(d))
  if (wrong >= 0) return `“${words[wrong]}” is not a hex number.`
  // Pairs of digits are bytes as they are in memory, lowest address first.
  if (digits.length > 1 && digits.every((d) => d.length === 2)) {
    if (unit === 'mixed') {
      const out: number[] = []
      for (let k = 0; k < digits.length;) {
        const size = parseInt(digits[k], 16) % 4 === 3 ? 4 : 2
        if (k + size > digits.length) return `The last instruction has ${size} bytes, but only ${digits.length - k} ${digits.length - k > 1 ? 'are' : 'is'} here.`
        out.push(parseInt(digits.slice(k, k += size).reverse().join(''), 16))
      }
      return out
    }
    if (digits.length % unit) return `${digits.length} bytes are not a whole number of ${unit === 2 ? 'halfwords' : 'instructions'}.`
    return Array.from({ length: digits.length / unit }, (_, k) => parseInt(digits.slice(k * unit, (k + 1) * unit).reverse().join(''), 16))
  }
  const size = unit === 'mixed' ? (digits.every((d) => d.length % 8 === 0) ? 8 : 4) : 2 * unit
  // A single number may lack its leading zeros.
  if (digits.length === 1 && /^#?0x/i.test(words[0]) && digits[0].length < size) digits[0] = digits[0].padStart(size, '0')
  if (unit === 'mixed') {
    const odd = digits.findIndex((d) => d.length !== 4 && d.length % 8)
    if (odd < 0) return digits.flatMap((d) => (d.length === 4 ? [d] : d.match(/.{8}/g)!).map((x) => parseInt(x, 16)))
    return `“${words[odd]}” has ${digits[odd].length} digit${digits[odd].length > 1 ? 's' : ''}. Enter 4 or 8 hex digits per instruction, or bytes as pairs of digits.`
  }
  const odd = digits.findIndex((d) => d.length % size)
  if (odd >= 0) return `“${words[odd]}” has ${digits[odd].length} digit${digits[odd].length > 1 ? 's' : ''}. ${unit === 2 ? 'Enter 4 hex digits per halfword' : 'Enter 8 hex digits per instruction'}, or bytes as pairs of digits.`
  return digits.flatMap((d) => d.match(new RegExp(`.{${size}}`, 'g'))!.map((x) => parseInt(x, 16)))
}

const sizeOf = (u: number, unit: Unit) => (unit === 'mixed' ? (isShort(u) ? 2 : 4) : unit)
export const codeText = (units: number[], unit: Unit) => units.map((u) => u.toString(16).padStart(2 * sizeOf(u, unit), '0')).join(' ')

/** Whether a search looks like machine code. Words such as fadd are hex digits too, so without 0x it takes 8 digits, or one digit from 0 to 9. */
export const looksLikeCode = (text: string, unit: Unit): boolean => {
  const t = text.trim()
  if (!/^(0x)?[\da-f]{4}/i.test(t.replace(/^([\da-f]{2}) (?=[\da-f]{2}\b)/i, '$1')) || typeof parseCode(t, unit) === 'string') return false
  return /^0x/i.test(t) || t.replace(/\s/g, '').length >= 8 || /\d/.test(t)
}

const swap = (u: number, unit: 2 | 4) => { let v = 0; for (let k = 0; k < unit; k++) v = v * 256 + (Math.floor(u / 2 ** (8 * k)) & 255); return v }
/** If the code makes no sense, or hardly any, but does with its bytes the other way round, that code. */
export function swapped(units: number[], { decoder }: Kit): number[] | null {
  const { decode, usual } = decoder
  if (decode(units).every((d) => d.known) && (!usual || !units.length || units.some(usual))) return null
  const other = units.map((u) => { const size = sizeOf(u, decoder.unit); return swap(u, size) })
  return decode(other).every((d) => d.known) && (!usual || other.every(usual)) ? other : null
}
