import type { Instr } from './decoder'
import { ENTRIES, modImm, type Entry, type ModImm, type Structure } from './neon-table'

/** A decoded NEON instruction. d, n and m are D-register numbers, even when Q registers are named. */
export interface NeonOp {
  entry: Entry | null
  modImm: ModImm | null
  structure: Structure | null
  q: boolean
  d: number
  n: number
  m: number
  /** Shift amount, extract position, lane number or table length, depending on the form. */
  imm: number
}

const vd = (w: number) => ((w >>> 18) & 16) | ((w >>> 12) & 15)
const vn = (w: number) => ((w >>> 3) & 16) | ((w >>> 16) & 15)
const vm = (w: number) => ((w >>> 1) & 16) | (w & 15)

/** Decodes from the ARM-state layout; Thumb callers rearrange the top byte first. */
export function decodeNeon(w: number, make: (op: string, f: Partial<Instr>) => Instr): Instr {
  const undef = make('undefined', {})
  if (w >>> 24 === 0xf4) return decodeStructure(w, make) ?? undef
  const base: NeonOp = { entry: null, modImm: null, structure: null, q: (w & 0x40) !== 0, d: vd(w), n: vn(w), m: vm(w), imm: 0 }

  if ((w & 0xfeb80090) >>> 0 === 0xf2800010) {
    const mi = modImm((w >>> 5) & 1, (w >>> 8) & 15, ((w >>> 17) & 0x80) | ((w >>> 12) & 0x70) | (w & 15))
    return mi && !(base.q && base.d & 1) ? make(mi.name, { neon: { ...base, modImm: mi } }) : undef
  }

  const e = ENTRIES.find((x) => (w & x.mask) >>> 0 === x.value)
  if (!e) return undef
  const op: NeonOp = { ...base, entry: e }
  const imm6 = (w >>> 16) & 63
  let dq = op.q
  let nq = op.q
  let mq = op.q
  switch (e.form) {
    case 'L': dq = true; nq = mq = false; break
    case 'W': dq = nq = true; mq = false; break
    case 'N': dq = false; nq = mq = true; break
    case 'S': case 'LS':
      op.q = e.form === 'S' && (w & 0x1000000) !== 0
      dq = e.form === 'LS' || op.q
      nq = op.q
      mq = false
      op.imm = e.bits === 16 ? op.m >> 3 : op.m >> 4
      // Sixteen-bit scalars live in d0-d7, 32-bit ones in d0-d15.
      if (e.bits === 16) { op.imm = ((w >>> 4) & 2) | ((w >>> 3) & 1); op.m = w & 7 } else op.m = w & 15
      break
    case '2n': case 'srn': dq = false; mq = true; break
    case '2l': case '2li': case 'sll': dq = true; mq = false; break
    case 'tbl': dq = mq = false; op.imm = ((w >>> 8) & 3) + 1; if (op.n + op.imm > 32) return undef; break
    case 'dup': mq = false; op.imm = ((w >>> 16) & 15) >> (Math.log2(e.bits) - 2); break
    case 'ext': op.imm = (w >>> 8) & 15; if (!op.q && op.imm > 7) return undef; break
  }
  if (e.form === 'sr' || e.form === 'srn') op.imm = e.bits === 64 ? 64 - imm6 : 2 * e.bits - imm6
  if (e.form === 'sl' || e.form === 'sll') op.imm = e.bits === 64 ? imm6 : imm6 - e.bits
  if (e.form === 'fx') op.imm = 64 - imm6
  if (e.form === '2li') op.imm = e.bits
  if (['L', 'W', 'N', '2n', '2l', '2li', 'srn', 'sll', 'tbl', 'LS'].includes(e.form)) op.q = false
  const hasN = ['3', '3r', 'L', 'W', 'N', 'S', 'LS', 'ext'].includes(e.form)
  if ((dq && op.d & 1) || (mq && op.m & 1) || (hasN && nq && op.n & 1)) return undef
  // These need more elements than a D register holds.
  if (!op.q && e.bits === 32 && (e.name === 'vuzp' || e.name === 'vzip')) return undef
  return make(e.name, { neon: op })
}

const MULTIPLE: Record<number, [count: number, spacing: number, groups: number]> = {
  7: [1, 1, 1], 10: [1, 1, 2], 6: [1, 1, 3], 2: [1, 1, 4], 8: [2, 1, 1], 9: [2, 2, 1], 3: [2, 2, 2], 4: [3, 1, 1], 5: [3, 2, 1], 0: [4, 1, 1], 1: [4, 2, 1],
}

function decodeStructure(w: number, make: (op: string, f: Partial<Instr>) => Instr): Instr | null {
  if (w & 0x100000) return null
  const load = (w & 0x200000) !== 0
  const first = vd(w)
  const s: Structure = { load, count: 0, bits: 0, first, spacing: 1, groups: 1, kind: 'multiple', lane: 0, copies: 1, align: 1 }
  if (!(w & 0x800000)) {
    const m = MULTIPLE[(w >>> 8) & 15]
    if (!m) return null
    ;[s.count, s.spacing, s.groups] = m
    s.bits = 8 << ((w >>> 6) & 3)
    if (s.bits === 64 && s.count > 1) return null
    const a = (w >>> 4) & 3
    const regs = s.count * s.groups
    if ((regs === 1 || regs === 3) && a > 1) return null
    if (regs === 2 && a > 2) return null
    s.align = a ? 4 << a : 1
  } else {
    s.count = ((w >>> 8) & 3) + 1
    const size = (w >>> 10) & 3
    if (size === 3) {
      if (!load) return null
      s.kind = 'all'
      const sz = (w >>> 6) & 3
      const t = (w >>> 5) & 1
      const a = (w >>> 4) & 1
      if (sz === 3 && !(s.count === 4 && a)) return null
      s.bits = sz === 3 ? 32 : 8 << sz
      if (s.count === 1) s.copies = t + 1
      else s.spacing = t + 1
      if (a) {
        if (s.count === 3 || (s.count === 1 && sz === 0)) return null
        s.align = s.count === 4 ? (sz === 3 ? 16 : sz === 2 ? 8 : 4 << sz) : (s.count * s.bits) / 8
      }
    } else {
      s.kind = 'lane'
      s.bits = 8 << size
      const ia = (w >>> 4) & 15
      s.lane = ia >> (size + 1)
      if (size > 0 && s.count > 1 && ia & (1 << size)) s.spacing = 2
      const low = ia & ((1 << size) - 1 || 1)
      if (size === 0) {
        if (ia & 1) { if (s.count === 1 || s.count === 3) return null; s.align = s.count }
      } else if (s.count === 1) {
        if (size === 1 ? ia & 2 : ia & 4 || ![0, 3].includes(ia & 3)) return null
        if (ia & (size === 1 ? 1 : 3)) s.align = s.bits / 8
      } else if (low) {
        if (s.count === 3 || (size === 2 && low === 3) || (size === 2 && s.count === 2 && low !== 1)) return null
        s.align = size === 2 && s.count === 4 ? (low === 1 ? 8 : 16) : (s.count * s.bits) / 8
      }
    }
  }
  const regs = s.kind === 'multiple' ? s.count * s.groups : s.count
  const last = s.kind === 'all' && s.count === 1 ? first + s.copies - 1 : s.count === 2 && s.groups === 2 ? first + 3 : first + (regs - 1) * s.spacing
  if (last > 31 || ((w >>> 16) & 15) === 15) return null
  const op: NeonOp = { entry: null, modImm: null, structure: s, q: false, d: first, n: 0, m: 0, imm: 0 }
  return make(`v${load ? 'ld' : 'st'}${s.count}`, { neon: op, rn: (w >>> 16) & 15, rm: w & 15 })
}

/** D registers touched by a structure instruction, in list order. */
export function structureRegs(s: Structure): number[] {
  if (s.kind === 'all' && s.count === 1) return Array.from({ length: s.copies }, (_, k) => s.first + k)
  if (s.kind === 'multiple' && s.count === 2 && s.groups === 2) return [0, 1, 2, 3].map((k) => s.first + k)
  return Array.from({ length: s.count * (s.kind === 'multiple' ? s.groups : 1) }, (_, k) => s.first + k * s.spacing)
}
