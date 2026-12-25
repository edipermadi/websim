export const COND_NAMES = ['eq', 'ne', 'cs', 'cc', 'mi', 'pl', 'vs', 'vc', 'hi', 'ls', 'ge', 'lt', 'gt', 'le', 'al'] as const
export const REG_NAMES = ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9', 'r10', 'r11', 'r12', 'sp', 'lr', 'pc'] as const
export const SHIFT_NAMES = ['lsl', 'lsr', 'asr', 'ror', 'rrx'] as const

export const ror32 = (v: number, n: number): number => {
  n &= 31
  return n === 0 ? v >>> 0 : ((v >>> n) | (v << (32 - n))) >>> 0
}

export const signExtend = (v: number, bits: number): number => (v << (32 - bits)) >> (32 - bits)

export const hex = (v: number, digits = 8): string => (v >>> 0).toString(16).padStart(digits, '0')

/** ThumbExpandImm_C. `carry` is -1 when the carry flag is left unchanged. */
export function expandImm(imm12: number): { value: number; carry: -1 | 0 | 1 } {
  const b = imm12 & 0xff
  if (imm12 >>> 10 === 0) {
    switch ((imm12 >>> 8) & 3) {
      case 0: return { value: b, carry: -1 }
      case 1: return { value: (b | (b << 16)) >>> 0, carry: -1 }
      case 2: return { value: ((b << 8) | (b << 24)) >>> 0, carry: -1 }
      default: return { value: (b | (b << 8) | (b << 16) | (b << 24)) >>> 0, carry: -1 }
    }
  }
  const value = ror32(0x80 | (imm12 & 0x7f), imm12 >>> 7)
  return { value, carry: (value >>> 31) as 0 | 1 }
}

/** Inverse of expandImm: the 12-bit encoding of a constant, or null if it has none. */
export function encodeImm(value: number): number | null {
  const v = value >>> 0
  if (v < 0x100) return v
  const lo = v & 0xff
  const hi = (v >>> 8) & 0xff
  if (v === ((lo | (lo << 16)) >>> 0)) return 0x100 | lo
  if (v === (((hi << 8) | (hi << 24)) >>> 0)) return 0x200 | hi
  if (v === ((lo * 0x01010101) >>> 0)) return 0x300 | lo
  for (let n = 8; n < 32; n++) {
    const x = ror32(v, 32 - n)
    if (x >= 0x80 && x <= 0xff) return (n << 7) | (x & 0x7f)
  }
  return null
}

/** ARM-state constant: an 8-bit value rotated right by an even amount. Null when there is no encoding. */
export function encodeArmImm(value: number): number | null {
  for (let rot = 0; rot < 16; rot++) {
    const x = ror32(value >>> 0, (32 - 2 * rot) & 31)
    if (x <= 0xff) return (rot << 8) | x
  }
  return null
}
