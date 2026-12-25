/**
 * Every NEON data-processing instruction, one entry per data type. The encoder, decoder,
 * disassembler and bit view all work from this table. Values use the ARM-state layout;
 * Thumb state only differs in the top byte.
 *
 * Forms, named by their operands:
 *   3   Vd, Vn, Vm            3r  Vd, Vm, Vn (register shifts)
 *   L   Qd, Dn, Dm            W   Qd, Qn, Dm            N   Dd, Qn, Qm
 *   S   Vd, Vn, Dm[x]         LS  Qd, Dn, Dm[x]
 *   2   Vd, Vm                2z  Vd, Vm, #0            2n  Dd, Qm      2l  Qd, Dm     2li Qd, Dm, #size
 *   sr  Vd, Vm, #right        sl  Vd, Vm, #left         srn Dd, Qm, #n  sll Qd, Dm, #n
 *   fx  Vd, Vm, #fraction     ext Vd, Vn, Vm, #i        tbl Dd, {list}, Dm         dup Vd, Dm[x]
 */
export type Form = '3' | '3r' | 'L' | 'W' | 'N' | 'S' | 'LS' | '2' | '2z' | '2n' | '2l' | '2li' | 'sr' | 'sl' | 'srn' | 'sll' | 'fx' | 'ext' | 'tbl' | 'dup'

export interface Entry {
  name: string
  form: Form
  /** Data type without the leading dot; '' when the instruction does not care. */
  type: string
  value: number
  mask: number
  /** Only exists for D registers. */
  dOnly: boolean
  /** Element size in bits, of the narrow side for shifts by an immediate. */
  bits: number
}

const D_VD = 0x0040f000
const M_VM = 0x2f
const N_VN = 0x000f0080
const Q = 0x40

const VARIABLE: Record<Form, number> = {
  3: D_VD | N_VN | M_VM | Q, '3r': D_VD | N_VN | M_VM | Q, L: D_VD | N_VN | M_VM, W: D_VD | N_VN | M_VM, N: D_VD | N_VN | M_VM,
  S: D_VD | N_VN | M_VM | 0x1000000, LS: D_VD | N_VN | M_VM,
  2: D_VD | M_VM | Q, '2z': D_VD | M_VM | Q, '2n': D_VD | M_VM, '2l': D_VD | M_VM, '2li': D_VD | M_VM,
  sr: D_VD | M_VM | Q, sl: D_VD | M_VM | Q, srn: D_VD | M_VM, sll: D_VD | M_VM, fx: D_VD | M_VM | Q | 0x1f0000,
  ext: D_VD | N_VN | M_VM | Q | 0xf00, tbl: D_VD | N_VN | M_VM | 0x300, dup: D_VD | M_VM | Q | 0xf0000,
}

export const ENTRIES: Entry[] = []
const log2 = (bits: number) => ({ 8: 0, 16: 1, 32: 2, 64: 3 } as Record<number, number>)[bits]
export const typeBits = (type: string): number => Number(/(\d+)$/.exec(type)?.[1] ?? 8)

interface Options { size?: number; unsigned?: number; dOnly?: boolean; narrow?: boolean }

/**
 * Adds one entry per type. `size` and `unsigned` are the bit positions of those fields.
 * `unsigned: 0x1f` is for opcodes that already fix the signedness: bit 31 is always set.
 */
function op(name: string, form: Form, value: number, types: string, o: Options = {}): void {
  const { size = 20, unsigned = 24, dOnly = false, narrow = false } = o
  for (const type of types ? types.split(' ') : ['']) {
    let v = value >>> 0
    let mask = ~VARIABLE[form] >>> 0
    let bits = typeBits(type)
    if (narrow) bits /= 2
    if (type) {
      if (type[0] === 'u') v = (v | (1 << unsigned)) >>> 0
      if (size >= 0) v = (v | (log2(bits) << size)) >>> 0
      if (size === IMMEDIATE) {
        // The element size is the position of the highest set bit of L:imm6; the rest is the shift.
        const field = bits === 64 ? 0x80 : bits << 16
        const free = bits === 64 ? 0x3f0000 : (bits - 1) << 16
        v = (v | field) >>> 0
        mask = (mask & ~free) >>> 0
      }
    }
    if (dOnly && VARIABLE[form] & Q) mask = (mask | Q) >>> 0
    ENTRIES.push({ name, form, type, value: v, mask, dOnly, bits })
  }
}
const FIXED = -1
const IMMEDIATE = -2

const SU3 = 's8 s16 s32 u8 u16 u32'
const SU4 = 's8 s16 s32 s64 u8 u16 u32 u64'
const I3 = 'i8 i16 i32'
const I4 = 'i8 i16 i32 i64'
const S3 = 's8 s16 s32'
const ANY3 = '8 16 32'
const three = (a: number, b: number, u = 0, c = 0) => 0xf2000000 + u * 0x1000000 + c * 0x100000 + a * 0x100 + b * 0x10
const float = { size: FIXED }

// Three registers of the same length
op('vhadd', '3', three(0, 0), SU3)
op('vqadd', '3', three(0, 1), SU4)
op('vrhadd', '3', three(1, 0), SU3)
;['vand', 'vbic', 'vorr', 'vorn'].forEach((n, c) => op(n, '3', three(1, 1, 0, c), ''))
;['veor', 'vbsl', 'vbit', 'vbif'].forEach((n, c) => op(n, '3', three(1, 1, 1, c), ''))
op('vhsub', '3', three(2, 0), SU3)
op('vqsub', '3', three(2, 1), SU4)
op('vcgt', '3', three(3, 0), SU3)
op('vcge', '3', three(3, 1), SU3)
op('vshl', '3r', three(4, 0), SU4)
op('vqshl', '3r', three(4, 1), SU4)
op('vrshl', '3r', three(5, 0), SU4)
op('vqrshl', '3r', three(5, 1), SU4)
op('vmax', '3', three(6, 0), SU3)
op('vmin', '3', three(6, 1), SU3)
op('vabd', '3', three(7, 0), SU3)
op('vaba', '3', three(7, 1), SU3)
op('vadd', '3', three(8, 0), I4)
op('vsub', '3', three(8, 0, 1), I4)
op('vtst', '3', three(8, 1), ANY3)
op('vceq', '3', three(8, 1, 1), I3)
op('vmla', '3', three(9, 0), I3)
op('vmls', '3', three(9, 0, 1), I3)
op('vmul', '3', three(9, 1), I3)
op('vmul', '3', three(9, 1, 1), 'p8')
op('vpmax', '3', three(10, 0), SU3, { dOnly: true })
op('vpmin', '3', three(10, 1), SU3, { dOnly: true })
op('vqdmulh', '3', three(11, 0), 's16 s32')
op('vqrdmulh', '3', three(11, 0, 1), 's16 s32')
op('vpadd', '3', three(11, 1), I3, { dOnly: true })
op('vfma', '3', three(12, 1), 'f32', float)
op('vfms', '3', three(12, 1, 0, 2), 'f32', float)
op('vadd', '3', three(13, 0), 'f32', float)
op('vsub', '3', three(13, 0, 0, 2), 'f32', float)
op('vpadd', '3', three(13, 0, 1), 'f32', { ...float, dOnly: true })
op('vabd', '3', three(13, 0, 1, 2), 'f32', float)
op('vmla', '3', three(13, 1), 'f32', float)
op('vmls', '3', three(13, 1, 0, 2), 'f32', float)
op('vmul', '3', three(13, 1, 1), 'f32', float)
op('vceq', '3', three(14, 0), 'f32', float)
op('vcge', '3', three(14, 0, 1), 'f32', float)
op('vcgt', '3', three(14, 0, 1, 2), 'f32', float)
op('vacge', '3', three(14, 1, 1), 'f32', float)
op('vacgt', '3', three(14, 1, 1, 2), 'f32', float)
op('vmax', '3', three(15, 0), 'f32', float)
op('vmin', '3', three(15, 0, 0, 2), 'f32', float)
op('vpmax', '3', three(15, 0, 1), 'f32', { ...float, dOnly: true })
op('vpmin', '3', three(15, 0, 1, 2), 'f32', { ...float, dOnly: true })
op('vrecps', '3', three(15, 1), 'f32', float)
op('vrsqrts', '3', three(15, 1, 0, 2), 'f32', float)

// Three registers of different lengths
const long = (a: number, u = 0) => 0xf2800000 + u * 0x1000000 + a * 0x100
op('vaddl', 'L', long(0), SU3)
op('vaddw', 'W', long(1), SU3)
op('vsubl', 'L', long(2), SU3)
op('vsubw', 'W', long(3), SU3)
op('vaddhn', 'N', long(4), 'i16 i32 i64', { narrow: true })
op('vraddhn', 'N', long(4, 1), 'i16 i32 i64', { narrow: true })
op('vabal', 'L', long(5), SU3)
op('vsubhn', 'N', long(6), 'i16 i32 i64', { narrow: true })
op('vrsubhn', 'N', long(6, 1), 'i16 i32 i64', { narrow: true })
op('vabdl', 'L', long(7), SU3)
op('vmlal', 'L', long(8), SU3)
op('vqdmlal', 'L', long(9), 's16 s32')
op('vmlsl', 'L', long(10), SU3)
op('vqdmlsl', 'L', long(11), 's16 s32')
op('vmull', 'L', long(12), SU3)
op('vqdmull', 'L', long(13), 's16 s32')
op('vmull', 'L', long(14), 'p8')

// By scalar
const scalar = (a: number) => 0xf2800040 + a * 0x100
;[['vmla', 0], ['vmls', 4], ['vmul', 8]].forEach(([n, a]) => {
  op(n as string, 'S', scalar(a as number), 'i16 i32')
  op(n as string, 'S', scalar((a as number) + 1) + 0x200000, 'f32', float)
})
op('vqdmulh', 'S', scalar(12), 's16 s32')
op('vqrdmulh', 'S', scalar(13), 's16 s32')
op('vmlal', 'LS', scalar(2), 's16 s32 u16 u32')
op('vqdmlal', 'LS', scalar(3), 's16 s32')
op('vmlsl', 'LS', scalar(6), 's16 s32 u16 u32')
op('vqdmlsl', 'LS', scalar(7), 's16 s32')
op('vmull', 'LS', scalar(10), 's16 s32 u16 u32')
op('vqdmull', 'LS', scalar(11), 's16 s32')

op('vext', 'ext', 0xf2b00000, '8', float)
op('vtbl', 'tbl', 0xf3b00800, '8', float)
op('vtbx', 'tbl', 0xf3b00840, '8', float)
// The element size of vdup is the lowest set bit of a 4-bit field, so each size leaves different bits free.
op('vdup', 'dup', 0xf3b00c00, ANY3, float)
for (const e of ENTRIES.filter((x) => x.form === 'dup')) {
  const low = e.bits === 8 ? 1 : e.bits === 16 ? 2 : 4
  e.value += low << 16
  e.mask = (e.mask | ((low * 2 - 1) << 16)) >>> 0
}

// Two registers, miscellaneous
const misc = (a: number, b: number) => 0xf3b00000 + a * 0x10000 + b * 0x40
const at18 = { size: 18 }
op('vrev64', '2', misc(0, 0), ANY3, at18)
op('vrev32', '2', misc(0, 2), '8 16', at18)
op('vrev16', '2', misc(0, 4), '8', at18)
op('vpaddl', '2', misc(0, 8), SU3, { size: 18, unsigned: 7 })
op('vcls', '2', misc(0, 16), S3, at18)
op('vclz', '2', misc(0, 18), I3, at18)
op('vcnt', '2', misc(0, 20), '8', at18)
op('vmvn', '2', misc(0, 22), '')
op('vpadal', '2', misc(0, 24), SU3, { size: 18, unsigned: 7 })
op('vqabs', '2', misc(0, 28), S3, at18)
op('vqneg', '2', misc(0, 30), S3, at18)
;['vcgt', 'vcge', 'vceq', 'vcle', 'vclt'].forEach((n, k) => {
  op(n, '2z', misc(1, 2 * k), n === 'vceq' ? I3 : S3, at18)
  op(n, '2z', misc(1, 16 + 2 * k), 'f32', at18)
})
op('vabs', '2', misc(1, 12), S3, at18)
op('vabs', '2', misc(1, 28), 'f32', at18)
op('vneg', '2', misc(1, 14), S3, at18)
op('vneg', '2', misc(1, 30), 'f32', at18)
op('vswp', '2', misc(2, 0), '')
op('vtrn', '2', misc(2, 2), ANY3, at18)
op('vuzp', '2', misc(2, 4), ANY3, at18)
op('vzip', '2', misc(2, 6), ANY3, at18)
op('vmovn', '2n', misc(2, 8), 'i16 i32 i64', { size: 18, narrow: true })
op('vqmovun', '2n', misc(2, 9), 's16 s32 s64', { size: 18, narrow: true })
op('vqmovn', '2n', misc(2, 10), 's16 s32 s64 u16 u32 u64', { size: 18, unsigned: 6, narrow: true })
op('vshll', '2li', misc(2, 12), I3, at18)
op('vcvt', '2n', misc(6, 24), 'f16.f32', float)
op('vcvt', '2l', misc(6, 28), 'f32.f16', float)
op('vrecpe', '2', misc(11, 16), 'u32', { size: FIXED, unsigned: 0x1f })
op('vrecpe', '2', misc(11, 20), 'f32', float)
op('vrsqrte', '2', misc(11, 18), 'u32', { size: FIXED, unsigned: 0x1f })
op('vrsqrte', '2', misc(11, 22), 'f32', float)
;['f32.s32', 'f32.u32', 's32.f32', 'u32.f32'].forEach((t, k) => op('vcvt', '2', misc(11, 24 + 2 * k), t, { size: FIXED, unsigned: 0x1f }))

// Shifts by an immediate
const shift = (a: number, u = 0, b = 0) => 0xf2800010 + u * 0x1000000 + a * 0x100 + b * 0x40
const imm = { size: IMMEDIATE }
const immNarrow = { size: IMMEDIATE, narrow: true }
op('vshr', 'sr', shift(0), SU4, imm)
op('vsra', 'sr', shift(1), SU4, imm)
op('vrshr', 'sr', shift(2), SU4, imm)
op('vrsra', 'sr', shift(3), SU4, imm)
op('vsri', 'sr', shift(4, 1), '8 16 32 64', imm)
op('vshl', 'sl', shift(5), I4, imm)
op('vsli', 'sl', shift(5, 1), '8 16 32 64', imm)
op('vqshlu', 'sl', shift(6, 1), 's8 s16 s32 s64', imm)
op('vqshl', 'sl', shift(7), SU4, imm)
op('vshrn', 'srn', shift(8), 'i16 i32 i64', immNarrow)
op('vrshrn', 'srn', shift(8, 0, 1), 'i16 i32 i64', immNarrow)
op('vqshrun', 'srn', shift(8, 1), 's16 s32 s64', immNarrow)
op('vqrshrun', 'srn', shift(8, 1, 1), 's16 s32 s64', immNarrow)
op('vqshrn', 'srn', shift(9), 's16 s32 s64 u16 u32 u64', immNarrow)
op('vqrshrn', 'srn', shift(9, 0, 1), 's16 s32 s64 u16 u32 u64', immNarrow)
for (const [k, t] of SU3.split(' ').entries()) op('vmovl', '2l', shift(10, k > 2 ? 1 : 0) + (typeBits(t) << 16), t, { size: FIXED, unsigned: 24 })
op('vshll', 'sll', shift(10), SU3, imm)
;['f32.s32', 'f32.u32', 's32.f32', 'u32.f32'].forEach((t, k) => op('vcvt', 'fx', shift(14 + (k >> 1), k & 1) + 0x200000, t, { size: FIXED, unsigned: 0x1f }))

export const byName = new Map<string, Entry[]>()
for (const e of ENTRIES) byName.set(e.name, [...(byName.get(e.name) ?? []), e])

/** One-register immediates: VMOV, VMVN, VORR and VBIC. */
export interface ModImm { name: 'vmov' | 'vmvn' | 'vorr' | 'vbic'; type: string; op: number; cmode: number; imm8: number; /** Operand as written. */ shown: bigint; /** 64-bit pattern applied to the register. */ value: bigint }

const repeat = (v: bigint, bits: number): bigint => {
  let r = 0n
  for (let k = 0; k < 64; k += bits) r |= BigInt.asUintN(bits, v) << BigInt(k)
  return r
}

export function modImm(opBit: number, cmode: number, imm8: number): ModImm | null {
  const b = BigInt(imm8)
  const of = (name: ModImm['name'], type: string, shown: bigint): ModImm => {
    const full = repeat(shown, typeBits(type))
    return { name, type, op: opBit, cmode, imm8, shown, value: name === 'vmvn' ? BigInt.asUintN(64, ~full) : full }
  }
  const plain = opBit ? 'vmvn' : 'vmov'
  if (cmode < 8) return of(cmode & 1 ? (opBit ? 'vbic' : 'vorr') : plain, 'i32', b << BigInt(8 * (cmode >> 1)))
  if (cmode < 12) return of(cmode & 1 ? (opBit ? 'vbic' : 'vorr') : plain, 'i16', b << BigInt(8 * ((cmode >> 1) & 1)))
  if (cmode < 14) return of(plain, 'i32', cmode === 12 ? (b << 8n) | 0xffn : (b << 16n) | 0xffffn)
  if (cmode === 14) {
    if (!opBit) return of('vmov', 'i8', b)
    let v = 0n
    for (let k = 0; k < 8; k++) if (imm8 & (1 << k)) v |= 0xffn << BigInt(8 * k)
    return of('vmov', 'i64', v)
  }
  if (opBit) return null
  const exp = imm8 & 0x40 ? 0x1f : 0x20
  return of('vmov', 'f32', (BigInt(imm8 >> 7) << 31n) | (BigInt(exp) << 25n) | (BigInt(imm8 & 0x3f) << 19n))
}

let table: ModImm[] | null = null
/** Finds an encoding that has the wanted effect, preferring the type and mnemonic that were asked for. */
export function findModImm(name: ModImm['name'], type: string, value: bigint): ModImm | null {
  if (!table) {
    table = []
    for (let o = 0; o < 2; o++) for (let c = 0; c < 16; c++) for (let i = 0; i < 256; i++) { const m = modImm(o, c, i); if (m) table.push(m) }
  }
  const logical = name === 'vorr' || name === 'vbic'
  const hits = table.filter((m) => m.value === value && (logical ? m.name === name : m.name === 'vmov' || m.name === 'vmvn'))
  const score = (m: ModImm) => (m.type === type ? 0 : m.type === 'i64' ? 4 : 1) + (m.name === name ? 0 : 2)
  return hits.sort((a, b) => score(a) - score(b))[0] ?? null
}

/** Element and structure loads and stores (VLD1-4, VST1-4). */
export interface Structure {
  load: boolean
  /** Registers per structure, 1 to 4. */
  count: number
  bits: number
  /** First D register, register spacing within a structure, and number of consecutive structures of registers. */
  first: number
  spacing: number
  groups: number
  kind: 'multiple' | 'lane' | 'all'
  lane: number
  /** Number of registers written per element for `all`. */
  copies: number
  /** Required alignment in bytes; 1 when none was given. */
  align: number
}
