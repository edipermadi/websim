import { formatFloat } from '../core/vfp'
import type { Arg, Elements } from './types'

export const quote = (s: string) => JSON.stringify(s)
/** An array of elements as it lies in memory. */
const packed = (a: Elements) => ('bytes' in a ? Int8Array.from(a.bytes) : 'halves' in a ? Int16Array.from(a.halves) : Float32Array.from(a.floats))
export const list = (a: Elements): string => ('bytes' in a ? `bytes [${a.bytes.join(', ')}]` : 'halves' in a ? `halfwords [${a.halves.join(', ')}]` : `floats [${a.floats.map((v) => formatFloat(Math.fround(v), true)).join(', ')}]`)
/** Bytes read back as elements of the same kind. */
export const unpack = (a: Elements, b: Uint8Array): Elements => ('bytes' in a ? { bytes: [...(a.bytes.some((v) => v < 0) ? new Int8Array(b.buffer) : b)] } : 'halves' in a ? { halves: [...(a.halves.some((v) => v > 32767) ? new Uint16Array(b.buffer) : new Int16Array(b.buffer))] } : { floats: [...new Float32Array(b.buffer)] })
export const bytesOf = (a: Arg, at: number): number[] => {
  if (typeof a === 'string') return [...new TextEncoder().encode(a), 0]
  if (Array.isArray(a)) return a.flatMap((w) => { const v = typeof w === 'number' ? w : at + 4 * w.to; return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24] })
  return typeof a === 'object' && !('label' in a) ? [...new Uint8Array(packed(a).buffer)] : []
}
export function describe(a: Arg, asHex: boolean): string {
  if (typeof a === 'number') return asHex ? `0x${(a >>> 0).toString(16)}` : String(a)
  if (typeof a === 'string') return quote(a)
  if (Array.isArray(a)) return `[${a.map((w) => (typeof w === 'number' ? w : `address of word ${w.to}`)).join(', ')}]`
  return 'label' in a ? a.label : list(a)
}
