import { formatFloat } from './core/vfp'
import { parseValue } from './edits'

export const SIZES = [1, 2, 4, 8] as const
export type Size = (typeof SIZES)[number]
export const SIZE_NAMES: Record<Size, string> = { 1: 'Bytes', 2: 'Halfwords', 4: 'Words', 8: 'Doublewords' }
export const FORMATS = ['hex', 'signed', 'unsigned', 'float'] as const
export type Format = (typeof FORMATS)[number]
export const FORMAT_NAMES: Record<Format, string> = { hex: 'Hex', signed: 'Signed', unsigned: 'Unsigned', float: 'Float' }
/** How the memory view shows memory. */
export interface MemoryFormat { size: Size; format: Format }

/** Floats have 4 or 8 bytes. What was chosen last stays, and the other choice follows. */
export const withSize = (size: Size, { format }: MemoryFormat): MemoryFormat => ({ size, format: format === 'float' && size < 4 ? 'hex' : format })
export const withFormat = (format: Format, { size }: MemoryFormat): MemoryFormat => ({ size: format === 'float' && size < 4 ? 4 : size, format })

const view = new DataView(new ArrayBuffer(8))
function toFloat(v: bigint, size: Size): number {
  view.setBigUint64(0, v)
  return size === 8 ? view.getFloat64(0) : view.getFloat32(4)
}
function fromFloat(n: number, size: Size): bigint {
  if (size === 8) { view.setFloat64(0, n); return view.getBigUint64(0) }
  view.setFloat32(0, n)
  return BigInt(view.getUint32(0))
}

/** A value from memory as text. It is not negative, whatever the format. */
export function showValue(value: number | bigint, { size, format }: MemoryFormat): string {
  const v = BigInt(value)
  if (format === 'hex') return v.toString(16).padStart(2 * size, '0')
  if (format === 'signed') return BigInt.asIntN(8 * size, v).toString()
  if (format === 'unsigned') return v.toString()
  const text = formatFloat(toFloat(v, size), size === 4)
  // Without an exponent, some numbers are too long for a column.
  return text.length > widthOf({ size, format }) ? Number(text).toExponential() : text
}

/** The most characters that a value can take, so that columns line up. */
export function widthOf({ size, format }: MemoryFormat): number {
  if (format === 'hex') return 2 * size
  if (format === 'float') return size === 8 ? 24 : 15
  return format === 'signed' ? { 1: 4, 2: 6, 4: 11, 8: 20 }[size] : { 1: 3, 2: 5, 4: 10, 8: 20 }[size]
}

export function howToWrite({ size, format }: MemoryFormat): string {
  if (format === 'hex') return `Up to ${2 * size} hex digits`
  if (format === 'float') return 'A number such as 1.5 or -2e3, inf or nan'
  const bits = BigInt(8 * size)
  return format === 'signed' ? `A number from ${-(1n << (bits - 1n))} to ${(1n << (bits - 1n)) - 1n}, or hex with 0x` : `A number from 0 to ${(1n << bits) - 1n}, or hex with 0x`
}

/** Reads a value in the format in which it is shown. Returns null if it is not one, or does not fit. */
export function readValue(text: string, { size, format }: MemoryFormat): bigint | null {
  const t = text.trim()
  if (format === 'hex') return /^(0x)?[\da-f]+$/i.test(t) ? parseValue(/^0x/i.test(t) ? t : `0x${t}`, size) : null
  if (format === 'float') {
    const special = /^([+-]?)(inf|infinity|nan)$/i.exec(t)
    if (special) return fromFloat((special[1] === '-' ? -1 : 1) * (/^n/i.test(special[2]) ? NaN : Infinity), size)
    if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return null
    const n = size === 4 ? Math.fround(Number(t)) : Number(t)
    return Number.isFinite(n) ? fromFloat(n, size) : null
  }
  const v = parseValue(t, size)
  if (v === null || /^-?0x/i.test(t)) return v
  // Decimal numbers must be in the range of the format, so that they are shown again as entered.
  return BigInt(t.replaceAll('_', '')) === (format === 'signed' ? BigInt.asIntN(8 * size, v) : v) ? v : null
}
