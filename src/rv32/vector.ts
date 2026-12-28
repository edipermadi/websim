import type { Instr } from './isa'
import { VECTOR_ISA, formatType, type VectorDefinition } from './vector-isa'

/** A vector register has 128 bits, as in QEMU by default. */
export const VLEN = 128
export const VLENB = VLEN / 8

/** What vsetvli and the like set. It is replaced as a whole when it changes. */
export interface Settings { /** How many elements an instruction works on. */ vl: number; vtype: number; /** The first element to work on. Only a trap in the middle of an instruction makes it other than 0. */ vstart: number }
/** Bit 31: the type is one that this CPU does not have. It is so after a reset, too. */
export const VILL = 0x80000000
export const UNSET: Settings = { vl: 0, vtype: VILL, vstart: 0 }

/** What an instruction needs of the hart. */
export interface Hart {
  readonly r: Uint32Array
  readonly v: Uint8Array
  settings: Settings
  /** Elements have up to 64 bits. */
  loadElement(address: number, size: number): bigint
  storeElement(address: number, size: number, value: bigint): void
  /** Makes the error for an instruction that is illegal now. */
  illegal(i: Instr, why: string): Error
  /** Whether an error is a trap that a program can handle, and not one of the simulator. */
  isTrap(e: unknown): boolean
}

const sewOf = (vtype: number) => 8 << ((vtype >> 3) & 7)
/** The number of registers in a group: 1/8 to 8. */
const lmulOf = (vtype: number) => { const k = vtype & 7; return k < 4 ? 2 ** k : 2 ** (k - 8) }
/** The most elements that a type allows, or 0 if there is no such type. */
export function maximum(vtype: number): number {
  if (vtype > 255 || (vtype & 7) === 4 || ((vtype >> 3) & 7) > 3) return 0
  const sew = sewOf(vtype), lmul = lmulOf(vtype)
  // Fractions of a register only for elements that are smaller by the same factor.
  return sew > 64 * Math.min(1, lmul) ? 0 : (VLEN * lmul) / sew
}
export const explainSettings = ({ vl, vtype }: Settings): string => (vtype >= VILL ? 'not set' : `${vl} of ${maximum(vtype)} elements, ${formatType(vtype)}`)

const signed = (v: bigint, bits: number) => BigInt.asIntN(bits, v)
/** Calculations with two elements: a is from vs2, and b from vs1, a register or a constant. Both have no sign. The result is cut to the width. */
const TWO: Record<string, (a: bigint, b: bigint, bits: number) => bigint> = {
  vadd: (a, b) => a + b, vsub: (a, b) => a - b, vrsub: (a, b) => b - a,
  vand: (a, b) => a & b, vor: (a, b) => a | b, vxor: (a, b) => a ^ b,
  vsll: (a, b, n) => a << (b & BigInt(n - 1)), vsrl: (a, b, n) => a >> (b & BigInt(n - 1)), vsra: (a, b, n) => signed(a, n) >> (b & BigInt(n - 1)),
  vminu: (a, b) => (a < b ? a : b), vmaxu: (a, b) => (a > b ? a : b),
  vmin: (a, b, n) => (signed(a, n) < signed(b, n) ? a : b), vmax: (a, b, n) => (signed(a, n) > signed(b, n) ? a : b),
  vmul: (a, b) => a * b, vmulhu: (a, b, n) => (a * b) >> BigInt(n), vmulh: (a, b, n) => (signed(a, n) * signed(b, n)) >> BigInt(n), vmulhsu: (a, b, n) => (signed(a, n) * b) >> BigInt(n),
  // As for divu and the others: nothing faults.
  vdivu: (a, b) => (b ? a / b : -1n), vremu: (a, b) => (b ? a % b : a),
  vdiv: (a, b, n) => (b ? signed(a, n) / signed(b, n) : -1n), vrem: (a, b, n) => (b ? signed(a, n) % signed(b, n) : a),
}
/** These also use the old element, d. */
const THREE: Record<string, (d: bigint, a: bigint, b: bigint) => bigint> = {
  vmacc: (d, a, b) => d + a * b, vnmsac: (d, a, b) => d - a * b, vmadd: (d, a, b) => d * b + a, vnmsub: (d, a, b) => a - d * b,
}

/** Comparisons, whose result is one bit of a mask for each element. */
const COMPARE: Record<string, (a: bigint, b: bigint, bits: number) => boolean> = {
  vmseq: (a, b) => a === b, vmsne: (a, b) => a !== b, vmsltu: (a, b) => a < b, vmsleu: (a, b) => a <= b, vmsgtu: (a, b) => a > b,
  vmslt: (a, b, n) => signed(a, n) < signed(b, n), vmsle: (a, b, n) => signed(a, n) <= signed(b, n), vmsgt: (a, b, n) => signed(a, n) > signed(b, n),
}
/** With a carry, which is 0 or 1. The last two give the carry out of an element. */
const CARRY: Record<string, (a: bigint, b: bigint, c: bigint, bits: number) => bigint> = {
  vadc: (a, b, c) => a + b + c, vsbc: (a, b, c) => a - b - c, vmerge: (a, b, c) => (c ? b : a),
  vmadc: (a, b, c, n) => (a + b + c) >> BigInt(n), vmsbc: (a, b, c) => (a < b + c ? 1n : 0n),
}
const MASKS: Record<string, (a: number, b: number) => number> = {
  vmandn: (a, b) => a & ~b, vmand: (a, b) => a & b, vmor: (a, b) => a | b, vmxor: (a, b) => a ^ b, vmorn: (a, b) => a | ~b, vmnand: (a, b) => ~(a & b), vmnor: (a, b) => ~(a | b), vmxnor: (a, b) => ~(a ^ b),
}

export function element(v: Uint8Array, register: number, k: number, size: number): bigint {
  const at = register * VLENB + k * size
  let low = 0, high = 0
  for (let j = Math.min(size, 4) - 1; j >= 0; j--) low = (low << 8) | v[at + j]
  if (size < 8) return BigInt(low >>> 0)
  for (let j = 7; j >= 4; j--) high = (high << 8) | v[at + j]
  return (BigInt(high >>> 0) << 32n) | BigInt(low >>> 0)
}
/** The elements of a register as signed numbers, the first one first. Without a type, they are words. */
export function elementsOf(v: Uint8Array, register: number, vtype: number): bigint[] {
  const bits = vtype >= VILL ? 32 : sewOf(vtype)
  return Array.from({ length: VLEN / bits }, (_, k) => signed(element(v, register, k, bits / 8), bits))
}
function setElement(v: Uint8Array, register: number, k: number, size: number, value: bigint): void {
  const at = register * VLENB + k * size, low = Number(value & 0xffffffffn), high = size === 8 ? Number((value >> 32n) & 0xffffffffn) : 0
  for (let j = 0; j < size; j++) v[at + j] = (j < 4 ? low : high) >>> (8 * (j & 3))
}
/** The bit for element k of a mask. */
const bitOf = (v: Uint8Array, k: number, register = 0) => (v[register * VLENB + (k >> 3)] >> (k & 7)) & 1
function setBit(v: Uint8Array, register: number, k: number, on: boolean): void {
  const at = register * VLENB + (k >> 3), bit = 1 << (k & 7)
  v[at] = on ? v[at] | bit : v[at] & ~bit
}
/** The first bits of a register, for the page: element 0 first. */
export const maskOf = (v: Uint8Array, register: number, count: number): string => Array.from({ length: count }, (_, k) => bitOf(v, k, register)).join('')

/** The registers that an instruction changes: the first, and how many. */
export function changedBy(i: Instr, vtype: number): [first: number, count: number] {
  const d = VECTOR_ISA.get(i.op)
  if (!d || !d.operands.includes('vd')) return [0, 0]
  const whole = d.memory?.how === 'whole' ? d.memory.registers : Number(/^vmv(\d)r/.exec(i.op)?.[1] ?? 0)
  const { memory } = d, lmul = vtype >= VILL ? 1 : lmulOf(vtype)
  const count = whole || (memory && memory.how !== 'index' ? lmul * memory.bits / sewOf(vtype & 63) : lmul)
  return [i.rd, Math.min(32 - i.rd, Math.max(1, count))]
}

/** Carries out an instruction of the V extension. If a load or store fails in the middle, vstart tells where, and what came before stays done. */
export function executeVector(i: Instr, hart: Hart): void {
  const d = VECTOR_ISA.get(i.op)!
  if (d.type.startsWith('vset')) { set(i, d, hart); return }
  const { v, r, settings } = hart, { vl, vtype, vstart } = settings
  const refuse = (why: string) => hart.illegal(i, why)
  const { memory } = d, whole = memory?.how === 'whole' ? memory.registers : Number(/^vmv(\d)r/.exec(i.op)?.[1] ?? 0)
  if (vtype >= VILL && memory?.how !== 'whole') throw refuse('there is no valid vector type. Use vsetvli first')
  const sew = vtype >= VILL ? 8 : sewOf(vtype), lmul = vtype >= VILL ? 1 : lmulOf(vtype)

  /** Groups begin at a multiple of their size. */
  const group = (register: number, count: number, name: string) => {
    if (count > 1 && register % count) throw refuse(`${name} is a group of ${count} registers, which must start at a multiple of ${count}, not at v${register}`)
  }
  /** A source of another width than the result may only share its registers in the way that never overwrites what is still to be read. */
  const apart = (from: number, fromCount: number, fromBits: number, to: number, toCount: number, toBits: number) => {
    const [a, b] = [Math.max(1, fromCount), Math.max(1, toCount)]
    if (from + a <= to || to + b <= from || fromBits === toBits) return
    const fine = fromBits > toBits ? to === from : fromCount >= 1 && from + a === to + b
    if (!fine) throw refuse(`v${to} and v${from} are parts of overlapping groups, whose elements have different widths`)
  }
  const keepMask = () => { if (i.masked && i.rd === 0) throw refuse('v0 holds the mask, so the result cannot go there') }
  /** The mask counts as a list of single bits, and one register cannot be read as two widths. */
  const free = (register: number) => { if ((i.masked || d.operands.includes('v0')) && register === 0) throw refuse('v0 holds the mask, so it cannot be a source of numbers as well') }
  const active = (k: number) => !i.masked || bitOf(v, k) === 1
  const done = () => { if (hart.settings.vstart) hart.settings = { ...hart.settings, vstart: 0 } }

  if (memory) {
    const { how, store, bits, registers } = memory
    const indexed = how === 'index', eew = indexed ? sew : bits, size = eew / 8
    const count = whole ? registers : how === 'mask' ? 1 : indexed ? lmul : (lmul * bits) / sew
    const indices = (lmul * bits) / sew
    if (count > 8 || count < 1 / 8 || (indexed && (indices > 8 || indices < 1 / 8))) throw refuse(`elements of ${bits} bits would need a group of ${indexed ? indices : count} registers. Groups have 1/8 to 8`)
    if (indexed && bits === 64) throw refuse('offsets of 64 bits exist only in RV64')
    group(i.rd, count, store ? 'the source' : 'the destination')
    if (store) free(i.rd); else keepMask()
    if (indexed) { group(i.rs2, indices, 'the list of offsets'); free(i.rs2)
      if (!store) apart(i.rs2, indices, bits, i.rd, count, sew)
      else if (bits !== sew && i.rs2 < i.rd + Math.max(1, count) && i.rd < i.rs2 + Math.max(1, indices)) throw refuse(`v${i.rd} and v${i.rs2} are parts of overlapping groups, whose elements have different widths`)
    }
    const length = whole ? (registers * VLEN) / eew : how === 'mask' ? Math.ceil(vl / 8) : vl
    const base = r[i.rs1], step = how === 'stride' ? r[i.rs2] | 0 : size
    for (let k = vstart; k < length; k++) {
      if (!active(k)) continue
      const address = (base + (indexed ? Number(element(v, i.rs2, k, bits / 8)) : k * step)) >>> 0
      try {
        if (store) hart.storeElement(address, size, element(v, i.rd, k, size))
        else setElement(v, i.rd, k, size, hart.loadElement(address, size))
      } catch (e) {
        if (!hart.isTrap(e)) throw e
        // Such a load ends early, unless even the first element fails.
        if (how === 'first' && k) { hart.settings = { vl: k, vtype, vstart: 0 }; return }
        hart.settings = { vl, vtype, vstart: k }
        throw e
      }
    }
    done()
    return
  }

  const size = sew / 8, name = i.op.slice(0, i.op.indexOf('.'))
  if (whole) {
    group(i.rs2, whole, 'the source'); group(i.rd, whole, 'the destination')
    v.copyWithin(i.rd * VLENB + Math.min(vstart * size, whole * VLENB), i.rs2 * VLENB + Math.min(vstart * size, whole * VLENB), (i.rs2 + whole) * VLENB)
    done()
    return
  }
  const scalar = () => BigInt.asUintN(sew, d.operands.includes('uimm') ? BigInt(i.imm) : d.operands.includes('imm') ? BigInt(i.imm) : BigInt(r[i.rs1] | 0))
  if (i.op === 'vmv.x.s') { r[i.rd] = Number(BigInt.asUintN(32, signed(element(v, i.rs2, 0, size), sew))); done(); return }
  if (i.op === 'vmv.s.x') { if (vstart < vl) setElement(v, i.rd, 0, size, scalar()); done(); return }

  const maskOnly = /\.(mm|m)$/.test(i.op)
  // Results that depend on all elements cannot go on from the middle.
  if (vstart && (/^vred|^vcompress|^v(cpop|first|iota|ms[bio]f)\./.test(i.op))) throw refuse(`it cannot begin at element ${vstart}, which vstart asks for`)
  const overlaps = (from: number, count: number, to: number, size = lmul) => to < from + Math.max(1, count) && from < to + Math.max(1, size)
  /** Instructions that write elements to other places would destroy their own source. */
  const separate = (from: number, count: number, to = lmul) => { if (overlaps(from, count, i.rd, to)) throw refuse(`the result cannot go to v${i.rd}, since it would overwrite the source at v${from}`) }
  if (maskOnly && name !== 'viota') {
    if (MASKS[name]) { for (let k = vstart; k < vl; k++) setBit(v, i.rd, k, (MASKS[name](bitOf(v, k, i.rs2), bitOf(v, k, i.rs1)) & 1) === 1); done(); return }
    const list = Array.from({ length: vl }, (_, k) => k).filter(active), first = list.findIndex((k) => bitOf(v, k, i.rs2))
    if (name === 'vcpop') { r[i.rd] = list.filter((k) => bitOf(v, k, i.rs2)).length; return }
    if (name === 'vfirst') { r[i.rd] = first < 0 ? -1 : list[first]; return }
    keepMask()
    separate(i.rs2, 1, 1)
    const end = first < 0 ? list.length : first
    list.forEach((k, n) => setBit(v, i.rd, k, name === 'vmsbf' ? n < end : name === 'vmsif' ? n <= end : n === end))
    return
  }
  if (name.startsWith('vred')) {
    group(i.rs2, lmul, 'the source')
    free(i.rs2); free(i.rs1)
    if (!vl) return
    const combine = TWO[{ vredsum: 'vadd', vredminu: 'vminu', vredmaxu: 'vmaxu' }[name] ?? name.replace('red', '')]
    let sum = element(v, i.rs1, 0, size)
    for (let k = 0; k < vl; k++) if (active(k)) sum = BigInt.asUintN(sew, combine(sum, element(v, i.rs2, k, size), sew))
    setElement(v, i.rd, 0, size, sum)
    return
  }
  const vector = d.operands.includes('vs1')
  if (COMPARE[name] || name === 'vmadc' || name === 'vmsbc') {
    // The result is a single register, and may only take the place of the first one of a source.
    for (const from of vector ? [i.rs2, i.rs1] : [i.rs2]) {
      group(from, lmul, 'a source')
      free(from)
      if (from !== i.rd && overlaps(from, lmul, i.rd, 1)) throw refuse(`the mask cannot go to v${i.rd}, which is inside the group of the source at v${from}`)
    }
    const b = vector ? (k: number) => element(v, i.rs1, k, size) : ((x) => () => x)(scalar()), compare = COMPARE[name], carry = d.operands.includes('v0')
    // All of it is known before the first bit changes, since the result may go to v0.
    const bits = Array.from({ length: vl }, (_, k) => { if (k < vstart || !active(k)) return null; const a = element(v, i.rs2, k, size); return compare ? compare(a, b(k), sew) : CARRY[name](a, b(k), BigInt(carry ? bitOf(v, k) : 0), sew) !== 0n })
    bits.forEach((on, k) => { if (on !== null) setBit(v, i.rd, k, on) })
    done()
    return
  }

  group(i.rd, lmul, 'the destination')
  keepMask()
  const each = (f: (k: number) => bigint) => { for (let k = vstart; k < vl; k++) if (active(k)) setElement(v, i.rd, k, size, f(k)); done() }
  if (i.op === 'vid.v') { each((k) => BigInt(k)); return }
  if (name === 'vzext' || name === 'vsext') {
    const part = Number(i.op.at(-1)), from = sew / part, count = lmul / part
    if (from < 8) throw refuse(`the elements have ${sew} bits, and a part of 1/${part} is less than a byte`)
    if (count < 1 / 8) throw refuse(`the source would be a group of ${count} registers. Groups have 1/8 to 8`)
    group(i.rs2, count, 'the source')
    free(i.rs2)
    apart(i.rs2, count, from, i.rd, lmul, sew)
    // The source may be the upper part of the destination, so all of it is read first.
    const old = v.slice()
    each((k) => { const e = element(old, i.rs2, k, from / 8); return name === 'vsext' ? signed(e, from) : e })
    return
  }
  const most = maximum(vtype)
  if (name === 'viota') {
    // The source is a mask as well, so it may be v0.
    separate(i.rs2, 1)
    let sum = 0n
    each((k) => { const before = sum; sum += BigInt(bitOf(v, k, i.rs2)); return before })
    return
  }
  if (name === 'vcompress') {
    group(i.rs2, lmul, 'the source')
    separate(i.rs2, lmul); separate(i.rs1, 1)
    let to = 0
    for (let k = 0; k < vl; k++) if (bitOf(v, k, i.rs1)) setElement(v, i.rd, to++, size, element(v, i.rs2, k, size))
    return
  }
  if (name.startsWith('vslide') || name.startsWith('vrgather')) {
    const wide = name === 'vrgatherei16', places = wide ? (lmul * 16) / sew : lmul
    if (places > 8 || places < 1 / 8) throw refuse(`the list of places would need a group of ${places} registers. Groups have 1/8 to 8`)
    group(i.rs2, lmul, 'the source')
    free(i.rs2)
    if (!name.startsWith('vslide') || name.includes('up')) separate(i.rs2, lmul)
    if (vector) {
      group(i.rs1, places, 'the list of places')
      free(i.rs1)
      separate(i.rs1, places)
      // One register cannot be read as two widths.
      if (wide && sew !== 16 && overlaps(i.rs2, lmul, i.rs1, places)) throw refuse(`v${i.rs2} and v${i.rs1} are parts of overlapping groups, whose elements have different widths`)
    }
    const from = (k: number) => (k < most ? element(v, i.rs2, k, size) : 0n), distance = vector ? 0 : d.operands.includes('uimm') ? i.imm : r[i.rs1]
    switch (name) {
      case 'vslideup': for (let k = Math.max(vstart, distance); k < vl; k++) if (active(k)) setElement(v, i.rd, k, size, from(k - distance)); done(); return
      case 'vslidedown': each((k) => from(k + distance)); return
      case 'vslide1up': each((k) => (k ? from(k - 1) : scalar())); return
      case 'vslide1down': each((k) => (k === vl - 1 ? scalar() : from(k + 1))); return
      default: each(vector ? (k) => { const at = element(v, i.rs1, k, wide ? 2 : size); return at < BigInt(most) ? from(Number(at)) : 0n } : () => from(distance)); return
    }
  }
  if (CARRY[name] && i.rd === 0) throw refuse('v0 holds the mask, so the result cannot go there')
  if (vector) { group(i.rs1, lmul, 'a source'); free(i.rs1) }
  const b = vector ? (k: number) => element(v, i.rs1, k, size) : ((x) => () => x)(scalar())
  if (name === 'vmv') { each(b); return }
  group(i.rs2, lmul, 'a source')
  free(i.rs2)
  if (CARRY[name]) { each((k) => CARRY[name](element(v, i.rs2, k, size), b(k), BigInt(bitOf(v, k)), sew)); return }
  const three = THREE[name], two = TWO[name]
  each(three ? (k) => three(element(v, i.rd, k, size), element(v, i.rs2, k, size), b(k)) : (k) => two(element(v, i.rs2, k, size), b(k), sew))
}

/** Chooses the type, and how many elements the next instructions work on: as many as asked for, or as fit. */
function set(i: Instr, d: VectorDefinition, hart: Hart): void {
  const { r, settings } = hart
  const vtype = d.type === 'vsetvl' ? r[i.rs2] : i.imm, most = maximum(vtype)
  // With zero for both registers, the number stays. With zero for the source only, it is the largest.
  const wanted = d.type === 'vsetivli' ? i.rs1 : i.rs1 ? r[i.rs1] : i.rd ? 0xffffffff : settings.vl
  const vl = Math.min(wanted, most)
  hart.settings = most ? { vl, vtype, vstart: 0 } : UNSET
  r[i.rd] = vl
}
