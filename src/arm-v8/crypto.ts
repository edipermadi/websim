/** The AES and SHA instructions, which are optional in ARMv8.0-A. */
import type { VectorUnit } from './vector-unit'

const xtime = (a: number) => ((a << 1) ^ (a & 0x80 ? 0x11b : 0)) & 255
/** Product of two bytes in the field of AES. */
function times(a: number, b: number): number {
  let r = 0
  for (; b; b >>= 1, a = xtime(a)) if (b & 1) r ^= a
  return r
}
const SBOX = new Uint8Array(256)
const INVERSE_SBOX = new Uint8Array(256)
for (let a = 0; a < 256; a++) {
  // The inverse is a to the power of 254, and that of 0 is 0.
  let inverse = 1
  for (let k = 0; k < 254; k++) inverse = times(inverse, a)
  let s = 0x63
  for (let k = 0; k < 5; k++) s ^= ((inverse << k) | (inverse >> (8 - k))) & 255
  SBOX[a] = s
  INVERSE_SBOX[s] = a
}

const rol = (v: number, n: number) => ((v << n) | (v >>> (32 - n))) >>> 0
const ror = (v: number, n: number) => rol(v, 32 - n)
const choose = (x: number, y: number, z: number) => ((y ^ z) & x) ^ z
const majority = (x: number, y: number, z: number) => (x & y) | ((x | y) & z)
const parity = (x: number, y: number, z: number) => x ^ y ^ z

/** Four rounds of SHA-256 on both halves of the state, as abcd and efgh. */
function rounds256(x: number[], y: number[], w: number[]): void {
  for (let e = 0; e < 4; e++) {
    const t = (y[3] + (ror(y[0], 6) ^ ror(y[0], 11) ^ ror(y[0], 25)) + choose(y[0], y[1], y[2]) + w[e]) | 0
    const last = (t + x[3]) >>> 0
    const first = (t + (ror(x[0], 2) ^ ror(x[0], 13) ^ ror(x[0], 22)) + majority(x[0], x[1], x[2])) >>> 0
    x.pop(); y.pop(); x.unshift(first); y.unshift(last)
  }
}

/** Calculates d from d, n and m. */
export function executeCrypto(v: VectorUnit, op: string, rd: number, rn: number, rm: number): void {
  const words = (r: number) => [...v.words.subarray(4 * r, 4 * r + 4)]
  if (op.startsWith('aes')) {
    const bytes = new Uint8Array(v.words.buffer)
    const d = bytes.slice(16 * rd, 16 * rd + 16), n = bytes.slice(16 * rn, 16 * rn + 16)
    const out = bytes.subarray(16 * rd, 16 * rd + 16)
    // Byte k is in row k % 4 and column k / 4. Each row moves by its number.
    if (op === 'aese') for (let k = 0; k < 16; k++) { const from = (k + 4 * (k & 3)) & 15; out[k] = SBOX[d[from] ^ n[from]] }
    else if (op === 'aesd') for (let k = 0; k < 16; k++) { const from = (k - 4 * (k & 3)) & 15; out[k] = INVERSE_SBOX[d[from] ^ n[from]] }
    else {
      const factors = op === 'aesmc' ? [2, 3, 1, 1] : [14, 11, 13, 9]
      for (let k = 0; k < 16; k++) out[k] = factors.reduce((r, f, j) => r ^ times(n[(k & 12) | ((k + j) & 3)], f), 0)
    }
    return
  }
  const d = words(rd), n = words(rn), m = words(rm)
  let r: number[]
  switch (op) {
    case 'sha1c': case 'sha1p': case 'sha1m': {
      const f = op === 'sha1c' ? choose : op === 'sha1p' ? parity : majority
      let e = n[0]
      r = d
      for (const w of m) {
        const a = (e + rol(r[0], 5) + f(r[1], r[2], r[3]) + w) >>> 0
        e = r[3]
        r = [a, r[0], rol(r[1], 30), r[2]]
      }
      break
    }
    case 'sha1h': r = [rol(n[0], 30), 0, 0, 0]; break
    case 'sha1su0': r = [d[2], d[3], n[0], n[1]].map((x, k) => x ^ d[k] ^ m[k]); break
    case 'sha1su1': {
      const t = d.map((x, k) => x ^ (n[k + 1] ?? 0))
      r = t.map((x) => rol(x, 1))
      r[3] ^= rol(t[0], 2)
      break
    }
    case 'sha256h': rounds256(d, n, m); r = d; break
    // Here the destination has efgh and the second register abcd.
    case 'sha256h2': rounds256(n, d, m); r = d; break
    case 'sha256su0': r = [d[1], d[2], d[3], n[0]].map((x, k) => (ror(x, 7) ^ ror(x, 18) ^ (x >>> 3)) + d[k]); break
    case 'sha256su1': {
      const t = [n[1], n[2], n[3], m[0]]
      r = [m[2], m[3]]
      for (let k = 0; k < 4; k++) { const x = r[k]; r.push(((ror(x, 17) ^ ror(x, 19) ^ (x >>> 10)) + d[k] + t[k]) >>> 0) }
      r = r.slice(2)
      break
    }
    default: throw new Error(`${op} is not a cryptographic instruction`)
  }
  v.words.set(r, 4 * rd)
}
