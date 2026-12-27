import type { CoreProgram } from '../arch'
import { AsmError, evaluate, evaluate64, splitOperands, type ExprEnv } from '../core/expr'
import { alignUp, emitData, errorAt, joinCode, parseSource, unknownInstruction, type Diagnostic, type SourceListing, type SourceStatement } from '../core/source'
import { ATOMICS, ATOMIC_NAMES, BARRIERS, CONDS, EXTENDS, HINTS, PREFETCHES, READ_ONLY, SHIFTS, STATE_FIELDS, SYSTEM_REGISTERS, decode, encodeBitmask, isPrivileged, movable } from './isa'
import { BY_NAME, encodeSimd, isVectorOperand, scalarRegister } from './simd'
import { libcAddress } from './libc'
import { CODE_BASE, CODE_SIZE, RAM_BASE, RAM_SIZE, type Image } from './machine'

export interface Program extends Image, CoreProgram {}
type Section = 'text' | 'rodata' | 'data' | 'bss'
/** Where .rodata starts after the code: at a multiple of this. */
const ROM_ALIGN = 16

const IGNORED = new Set('.global .globl .type .size .arch .cpu .file .ident .local .weak .extern .arch_extension .p2alignl .cfi_startproc .cfi_endproc'.split(' '))
const M64 = 0xffffffffffffffffn
const M32 = 0xffffffffn

interface Reg { n: number; sf: boolean; sp: boolean; zero: boolean; text: string }
const SPECIAL: Record<string, Omit<Reg, 'text'>> = {
  sp: { n: 31, sf: true, sp: true, zero: false }, wsp: { n: 31, sf: false, sp: true, zero: false }, xzr: { n: 31, sf: true, sp: false, zero: true }, wzr: { n: 31, sf: false, sp: false, zero: true },
  lr: { n: 30, sf: true, sp: false, zero: false }, fp: { n: 29, sf: true, sp: false, zero: false }, ip0: { n: 16, sf: true, sp: false, zero: false }, ip1: { n: 17, sf: true, sp: false, zero: false },
}
/** A register by any of its names, or null. */
export function register(text: string): Reg | null {
  const t = text.toLowerCase()
  if (Object.hasOwn(SPECIAL, t)) return { ...SPECIAL[t], text: t }
  const m = /^([xw])(\d|[12]\d|30)$/.exec(t)
  return m && { n: +m[2], sf: m[1] === 'x', sp: false, zero: false, text: t }
}
const condition = (text: string | undefined): number => {
  const t = (text ?? '').toLowerCase()
  return t === 'hs' ? 2 : t === 'lo' ? 3 : CONDS.indexOf(t as (typeof CONDS)[number])
}

// ---- instruction groups ----------------------------------------------------

const ADD: Record<string, [sub: number, s: number]> = { add: [0, 0], adds: [0, 1], sub: [1, 0], subs: [1, 1] }
const LOGIC: Record<string, [opc: number, n: number]> = { and: [0, 0], bic: [0, 1], orr: [1, 0], orn: [1, 1], eor: [2, 0], eon: [2, 1], ands: [3, 0], bics: [3, 1] }
const CARRY: Record<string, number> = { adc: 0, adcs: 1, sbc: 2, sbcs: 3 }
const SELECT: Record<string, [op: number, o2: number]> = { csel: [0, 0], csinc: [0, 1], csinv: [1, 0], csneg: [1, 1] }
/** Aliases of csinc and so on, which take the opposite condition. */
const SELECT_ONE: Record<string, string> = { cinc: 'csinc', cinv: 'csinv', cneg: 'csneg' }
const SELECT_NONE: Record<string, string> = { cset: 'csinc', csetm: 'csinv' }
const TWO: Record<string, number> = { udiv: 2, sdiv: 3, lslv: 8, lsrv: 9, asrv: 10, rorv: 11 }
const CRC = ['crc32b', 'crc32h', 'crc32w', 'crc32x', 'crc32cb', 'crc32ch', 'crc32cw', 'crc32cx']
const ONE: Record<string, [w: number, x: number]> = { rbit: [0, 0], rev16: [1, 1], rev32: [-1, 2], rev: [2, 3], rev64: [-1, 3], clz: [4, 4], cls: [5, 5] }
const ACCUMULATE: Record<string, number> = { madd: 0, msub: 1 }
const LONG: Record<string, [op31: number, o0: number]> = { smaddl: [1, 0], smsubl: [1, 1], umaddl: [5, 0], umsubl: [5, 1] }
const LONG_SHORT: Record<string, string> = { smull: 'smaddl', smnegl: 'smsubl', umull: 'umaddl', umnegl: 'umsubl' }
const FIELD: Record<string, [opc: number, insert: boolean]> = { sbfx: [0, false], sbfiz: [0, true], bfxil: [1, false], bfi: [1, true], ubfx: [2, false], ubfiz: [2, true] }
const RAW_FIELD: Record<string, number> = { sbfm: 0, bfm: 1, ubfm: 2 }
const EXTEND: Record<string, [opc: number, imms: number]> = { sxtb: [0, 7], sxth: [0, 15], sxtw: [0, 31], uxtb: [2, 7], uxth: [2, 15] }
const WIDE: Record<string, number> = { movn: 0, movz: 2, movk: 3 }
/** Loads and stores of one register: size, then opc for a w and an x register; -1 if there is none. */
const MEMORY: Record<string, [size: number, w: number, x: number]> = { strb: [0, 0, -1], ldrb: [0, 1, -1], ldrsb: [0, 3, 2], strh: [1, 0, -1], ldrh: [1, 1, -1], ldrsh: [1, 3, 2], ldrsw: [2, -1, 2], str: [2, 0, 0], ldr: [2, 1, 1] }
/** Forms with a small offset (0) and for user mode (2), by name. */
const SMALL = new Map(Object.keys(MEMORY).flatMap((n) => [[n.replace('r', 'ur'), [n, 0]], [n.replace('r', 'tr'), [n, 2]]] as [string, [string, number]][]))
const PAIR: Record<string, [load: number, plain: boolean]> = { stp: [0, false], ldp: [1, false], stnp: [0, true], ldnp: [1, true], ldpsw: [1, false] }
/** Bits o2, L, o1 and o0, by name without a size. */
const EXCLUSIVE: Record<string, [o2: number, l: number, o1: number, o0: number]> = {
  stxr: [0, 0, 0, 0], stlxr: [0, 0, 0, 1], ldxr: [0, 1, 0, 0], ldaxr: [0, 1, 0, 1], stlr: [1, 0, 0, 1], ldar: [1, 1, 0, 1],
  stxp: [0, 0, 1, 0], stlxp: [0, 0, 1, 1], ldxp: [0, 1, 1, 0], ldaxp: [0, 1, 1, 1],
}
const EXCLUSIVES = new Map(Object.keys(EXCLUSIVE).flatMap((n) => (n.endsWith('p') ? [[n, [n, -1]]] : [[n, [n, -1]], [`${n}b`, [n, 0]], [`${n}h`, [n, 1]]]) as [string, [string, number]][]))
const EXCEPTION: Record<string, number> = { svc: 0xd4000001, brk: 0xd4200000, hlt: 0xd4400000, udf: 0 }
const BRANCH_REG: Record<string, number> = { br: 0xd61f0000, blr: 0xd63f0000, ret: 0xd65f0000 }
const B_COND = new Set([...CONDS, 'hs', 'lo'].flatMap((c) => (c === 'al' || c === 'nv' ? [`b.${c}`] : [`b.${c}`, `b${c}`])))

/** Every name that can start an instruction on general registers. */
export const INTEGER_MNEMONICS = new Set([
  ...[ADD, LOGIC, CARRY, SELECT, SELECT_ONE, SELECT_NONE, TWO, ONE, ACCUMULATE, LONG, LONG_SHORT, FIELD, RAW_FIELD, EXTEND, WIDE, MEMORY, PAIR, EXCEPTION, BRANCH_REG].flatMap((t) => Object.keys(t)),
  ...CRC, ...SMALL.keys(), ...EXCLUSIVES.keys(), ...ATOMIC_NAMES.keys(), ...B_COND, ...HINTS, ...SHIFTS,
  ...'cmp cmn neg negs tst mvn mov ngc ngcs mul mneg smulh umulh uxtw bfc extr ccmp ccmn adr adrp b bl cbz cbnz tbz tbnz prfm prfum hint dmb dsb isb clrex mrs msr eret'.split(' '),
])
/** Every name that can start an instruction. */
export const MNEMONICS = new Set([...INTEGER_MNEMONICS, ...BY_NAME.keys()])

export interface Resolver {
  pc: number
  value(text: string): bigint
  /** The address of a literal with this value. */
  literal(text: string, size: number): number
  /** On early passes labels may still move, so distances are not checked. */
  final: boolean
}

/** The machine code of one instruction. */
export function encodeInstruction(op: string, args: string[], env: Resolver): number {
  const { pc } = env
  const fail = (message: string): never => { throw new AsmError(message) }
  const count = (min: number, max: number, form: string) => {
    if (args.length < min || args.length > max || args.some((a) => !a)) fail(`${op} needs ${max ? `${min === max ? '' : `${min} to `}${max} operand${max > 1 ? 's' : ''}` : 'no operands'}${form ? `: ${op} ${form}` : ''}`)
  }
  const reg = (k: number): Reg => {
    const r = register(args[k])
    if (r) return r
    const old = /^r(\d+)$/i.exec(args[k])
    if (old) fail(`A64 has no register ${args[k]}. Use x${old[1]} for 64 bits, or w${old[1]} for 32`)
    return fail(`${op} needs a register here, not "${args[k]}"`)
  }
  /** A register where 31 means zero. */
  const gp = (k: number): Reg => { const r = reg(k); return r.sp ? fail(`${op} cannot use ${r.text} here`) : r }
  const same = (...rs: Reg[]) => { const odd = rs.find((r) => r.sf !== rs[0].sf); if (odd) fail(`${rs[0].text} and ${odd.text} have different sizes. ${op} needs all x or all w registers here`); return rs[0].sf }
  const wide = (r: Reg, sf = true) => { if (r.sf !== sf) fail(`${op} needs ${sf ? 'an x' : 'a w'} register here, not ${r.text}`); return r }
  const strip = (text: string) => text.replace(/^#/, '')
  const number = (text: string): bigint => {
    if (register(text)) fail(`${op} needs a constant here, not the register ${text}`)
    const low = /^#?:lo12:(.*)$/i.exec(text)
    return low ? env.value(low[1]) & 0xfffn : env.value(strip(text))
  }
  const range = (text: string, min: number, max: number, what = 'The constant'): number => {
    const v = number(text)
    if (v < BigInt(min) || v > BigInt(max)) fail(`${what} is ${v}, but ${op} takes ${min} to ${max}`)
    return Number(v)
  }
  /** `lsl #3`, `uxtw #2` or `sxtw`. */
  const modifier = (text: string, names: readonly string[]): { type: number; amount: number | null } => {
    const m = /^([a-z]+)\s*(.*)$/i.exec(text)
    const type = m ? names.indexOf(m[1].toLowerCase()) : -1
    if (type < 0) return fail(`${op} cannot use "${text}" here`)
    return { type, amount: m![2] ? Number(number(m![2])) : null }
  }
  const cond = (k: number): number => {
    const c = condition(args[k])
    return c < 0 ? fail(`"${args[k]}" is not a condition`) : c
  }
  const oneCond = (k: number): number => { const c = cond(k); return c > 13 ? fail(`${op} cannot use the condition ${args[k]}`) : c ^ 1 }
  /** The distance to a label, as a field of the given width. */
  const target = (text: string, bits: number): number => {
    if (register(text)) fail(`${op} needs a label, not a register${op === 'b' || op === 'bl' ? `. To go to an address in a register, use ${op}r` : ''}`)
    const d = Number(env.value(strip(text)) - BigInt(pc))
    if (d % 4 && env.final) fail(`The target 0x${(pc + d).toString(16)} is not a multiple of 4`)
    if (env.final && (d < -(2 ** (bits + 1)) || d >= 2 ** (bits + 1))) fail(`The target is too far away: ${op} reaches ${bits < 19 ? '32 KB' : bits < 26 ? '1 MB' : '128 MB'} in each direction`)
    return Math.floor(d / 4) & (2 ** bits - 1)
  }
  const word = (...parts: number[]) => parts.reduce((n, p) => (n | p) >>> 0, 0)
  const SF = (sf: boolean) => (sf ? 0x80000000 : 0)

  const addSub = (sub: number, s: number, rd: Reg, rn: Reg, rest: string[]): number => {
    const sf = same(rd, rn)
    const rm = register(rest[0])
    const head = (S = s, neg = sub) => word(SF(sf), neg << 30, S << 29, rn.n << 5, rd.n)
    if (s && rd.sp) fail(`${op} cannot write to ${rd.text}. Only the forms without s can`)
    if (!rm) {
      if (rn.zero || (rd.zero && !s)) fail(`${op} with a constant cannot use ${(rn.zero ? rn : rd).text}, because that number means sp in this form`)
      let v = number(rest[0])
      if (!sf && v > 0x7fffffffn && v <= M32) v = BigInt.asIntN(32, v)
      const neg = v < 0n
      if (neg) v = -v
      let sh = 0
      if (rest[1]) {
        const m = modifier(rest[1], ['lsl'])
        if (m.amount !== 0 && m.amount !== 12) fail('A constant can only be shifted by lsl #0 or lsl #12')
        sh = m.amount ? 1 : 0
      } else if (v > 4095n && !(v & 0xfffn)) { sh = 1; v >>= 12n }
      if (v > 4095n) fail(`${neg ? '-' : ''}${v} does not fit: ${op} takes 0 to 4095, or a multiple of 4096 up to 16773120. Put other constants in a register with ldr ${sf ? 'x' : 'w'}9, =value`)
      return word(head(s, neg ? 1 - sub : sub), 0x11000000, sh << 22, Number(v) << 10)
    }
    if (rm.sp) fail(`${op} cannot use ${rm.text} as its last operand`)
    const extend = rest[1] ? EXTENDS.findIndex((e) => rest[1].toLowerCase().startsWith(e)) : -1
    if (extend >= 0 || rd.sp || rn.sp) {
      if (rn.zero || (rd.zero && !s)) fail(`${op} with an extended register cannot use ${(rn.zero ? rn : rd).text}, because that number means sp in this form`)
      const m = extend >= 0 ? modifier(rest[1], EXTENDS) : { type: sf ? 3 : 2, amount: rest[1] ? modifier(rest[1], ['lsl']).amount : 0 }
      const amount = m.amount ?? 0
      if (amount < 0 || amount > 4) fail('After extending, or with sp, the shift can only be 0 to 4')
      if (extend < 0) same(rd, rm)
      else wide(rm, sf && (m.type & 3) === 3)
      return word(head(), 0x0b200000, rm.n << 16, m.type << 13, amount << 10)
    }
    if (rm.sf !== sf && sf) fail(`${rm.text} has 32 bits. Say how to extend it: add uxtw for unsigned, or sxtw for signed`)
    same(rd, rm)
    const m = rest[1] ? modifier(rest[1], SHIFTS) : { type: 0, amount: 0 }
    if (m.type === 3) fail(`${op} cannot rotate its operand. Only logical instructions can`)
    return word(head(), 0x0b000000, m.type << 22, rm.n << 16, distance(m.amount, sf) << 10)
  }
  const distance = (n: number | null, sf: boolean): number => (n === null ? fail('The shift needs a distance, such as lsl #2') : n < 0 || n > (sf ? 63 : 31) ? fail(`Shift distances go from 0 to ${sf ? 63 : 31}`) : n)

  const bitmask = (text: string, sf: boolean, invert: boolean): number => {
    let v = number(text)
    if (!sf && v >= -0x80000000n && v <= M32) v &= M32
    else if (!sf && v >> 32n === M32) v &= M32
    v = BigInt.asUintN(64, v)
    if (invert) v ^= sf ? M64 : M32
    const bits = encodeBitmask(v, sf)
    return bits ?? fail(`${op} cannot encode this constant: it must be a run of ones, possibly rotated and repeated. Put others in a register first`)
  }
  const logic = (opc: number, n: number, rd: Reg, rn: Reg, rest: string[]): number => {
    const sf = same(rd, rn)
    if (rn.sp) fail(`${op} cannot use ${rn.text} here`)
    const head = word(SF(sf), opc << 29, rn.n << 5, rd.n)
    const rm = register(rest[0])
    if (!rm) {
      if (n && op !== 'bic') fail(`${op} has no form with a constant`)
      if (opc === 3 && rd.sp) fail(`${op} cannot write to ${rd.text}`)
      if (opc < 3 && rd.zero) fail(`${op} with a constant cannot use ${rd.text}, because that number means sp in this form`)
      if (rest[1]) fail(`${op} cannot shift a constant`)
      return word(head, 0x12000000, bitmask(rest[0], sf, n === 1) << 10)
    }
    if (rd.sp || rm.sp) fail(`${op} cannot use ${(rd.sp ? rd : rm).text} here`)
    same(rd, rm)
    const m = rest[1] ? modifier(rest[1], SHIFTS) : { type: 0, amount: 0 }
    return word(head, 0x0a000000, m.type << 22, n << 21, rm.n << 16, distance(m.amount, sf) << 10)
  }
  const bitfield = (opc: number, rd: Reg, rn: Reg, immr: number, imms: number, sf = rd.sf) => word(SF(sf), opc << 29, 0x13000000, sf ? 1 << 22 : 0, immr << 16, imms << 10, rn.n << 5, rd.n)
  const select = (name: string, rd: Reg, rn: Reg, rm: Reg, c: number) => word(SF(same(rd, rn, rm)), SELECT[name][0] << 30, 0x1a800000, rm.n << 16, c << 12, SELECT[name][1] << 10, rn.n << 5, rd.n)
  const two = (opcode: number, rd: Reg, rn: Reg, rm: Reg, sf = rd.sf) => word(SF(sf), 0x1ac00000, rm.n << 16, opcode << 10, rn.n << 5, rd.n)
  const three = (op31: number, o0: number, rd: Reg, rn: Reg, rm: Reg, ra: number) => word(SF(rd.sf), 0x1b000000, op31 << 21, rm.n << 16, o0 << 15, ra << 10, rn.n << 5, rd.n)
  const wideMove = (opc: number, rd: Reg, imm: number, hw: number) => word(SF(rd.sf), opc << 29, 0x12800000, hw << 21, imm << 5, rd.n)
  const prefetch = (): number => { const n = PREFETCHES.indexOf(args[0].toLowerCase()); return n >= 0 && args[0] ? n : range(args[0], 0, 31, 'The kind of prefetch') }

  /** An address in brackets. The offset is a constant, or a register with an extension. */
  const address = (k: number): { rn: Reg; offset?: string; rm?: Reg; extend?: string; mode: 'offset' | 'pre' | 'post' } => {
    const m = /^\[(.*)\]\s*(!?)$/s.exec(args[k])
    if (!m) return fail(`${op} needs an address in brackets, such as [x1]`)
    const inner = splitOperands(m[1])
    const rn = register(inner[0] ?? '')
    if (!rn || rn.zero || !rn.sf) return fail(`An address starts with an x register or sp, not "${inner[0] ?? ''}"`)
    const after = args[k + 1]
    if (after !== undefined && (inner.length > 1 || m[2])) fail('An address has an offset inside the brackets or after them, not both')
    if (after !== undefined) return { rn, offset: after, mode: 'post' }
    const rm = inner[1] ? register(inner[1]) : null
    if (inner.length > (rm ? 3 : 2)) fail(`Cannot understand the address ${args[k]}`)
    if (m[2] && (rm || !inner[1])) fail('Only a constant offset can be written back with !')
    return rm ? { rn, rm, extend: inner[2], mode: 'offset' } : { rn, offset: inner[1], mode: m[2] ? 'pre' : 'offset' }
  }
  /** With `vector`, the register is a floating-point one, and the size can be 4 for all 128 bits. */
  const memoryAccess = (size: number, opc: number, rt: number, small: number | null, writes: boolean, vector = false): number => {
    const a = address(1)
    const head = word((size & 3) << 30, vector ? 0x3c000000 : 0x38000000, (opc | (size === 4 ? 2 : 0)) << 22, a.rn.n << 5, rt)
    if (a.rm) {
      if (small !== null) fail(`${op} takes only a constant offset`)
      if (a.rm.sp) fail(`The offset cannot be ${a.rm.text}`)
      let option = 3
      let shift: number | null = 0
      if (a.extend) {
        const m = modifier(a.extend, ['', '', 'uxtw', 'lsl', '', '', 'sxtw', 'sxtx'])
        option = m.type
        shift = m.amount
        if (option === 3 && shift === null) fail('The shift needs a distance, such as lsl #3')
        if (shift !== null && shift !== 0 && shift !== size) fail(size ? `The index can be shifted by 0 or ${size} here, to match the size of the data` : 'The index cannot be shifted when the data is a byte')
      } else if (!a.rm.sf) fail(`${a.rm.text} has 32 bits. Say how to extend it: add uxtw for unsigned, or sxtw for signed`)
      wide(a.rm, (option & 1) === 1)
      // For bytes, a written shift of 0 is encoded, though it changes nothing.
      const s = shift !== null && a.extend && (size ? shift === size : true) ? 1 : 0
      return word(head, 0x00200800, a.rm.n << 16, option << 13, s << 12)
    }
    const v = a.offset === undefined ? 0n : number(a.offset)
    const imm9 = () => (v < -256n || v > 255n ? fail(`The offset is ${v}, but ${a.mode === 'offset' ? op : 'an address that is written back'} takes -256 to 255`) : (Number(v) & 0x1ff) << 12)
    if (a.mode !== 'offset') {
      if (small !== null || op === 'prfm') fail(`${op} cannot write back the address`)
      if (writes && rt === a.rn.n && rt !== 31) fail(`${op} cannot change x${rt} in two ways: as the data and as the address`)
      return word(head, imm9(), a.mode === 'pre' ? 0xc00 : 0x400)
    }
    if (small !== null) return word(head, imm9(), small << 10)
    const scale = 1n << BigInt(size)
    if (v >= 0n && v % scale === 0n && v / scale < 4096n) return word(head, 0x01000000, Number(v / scale) << 10)
    if (v >= -256n && v <= 255n) return word(head, imm9())
    return fail(`The offset is ${v}, but ${op} takes 0 to ${4095 << size} in steps of ${1 << size} here, or -256 to 255`)
  }

  /** Loads and stores of two registers. */
  const pairAccess = (size: number, t: number, t2: number, opc: number, vector = false): number => {
    const [load, plain] = PAIR[op]
    const a = address(2)
    if (a.rm) fail(`${op} takes only a constant offset`)
    if (plain && a.mode !== 'offset') fail(`${op} cannot write back the address`)
    if (load && t === t2) fail(`${op} cannot load two values into ${args[0]}`)
    if (!vector && a.mode !== 'offset' && a.rn.n !== 31 && (t === a.rn.n || t2 === a.rn.n)) fail(`${op} cannot use ${a.rn.text} as data and write back the address to it`)
    const v = a.offset === undefined ? 0n : number(a.offset)
    const scale = 1n << BigInt(size)
    if (v % scale || v / scale < -64n || v / scale > 63n) fail(`The offset is ${v}, but ${op} takes ${-64 << size} to ${63 << size} in steps of ${1 << size} here`)
    return word(opc << 30, vector ? 0x2c000000 : 0x28000000, (plain ? 0 : a.mode === 'post' ? 1 : a.mode === 'pre' ? 3 : 2) << 23, load << 22, (Number(v / scale) & 127) << 15, t2 << 10, a.rn.n << 5, t)
  }

  if (BY_NAME.has(op) && (!INTEGER_MNEMONICS.has(op) || args.some(isVectorOperand))) return encodeSimd(op, args, { number })
  const data = scalarRegister(args[0] ?? '')
  if (data && ['ldr', 'str', 'ldur', 'stur'].includes(op)) {
    count(2, 3, 'dt, [xn, #offset]')
    const size = Math.log2(data.bits) - 3
    const load = op[0] === 'l'
    if (args[1][0] === '[') return memoryAccess(size, load ? 1 : 0, data.n, op.endsWith('ur') ? 0 : null, false, true)
    if (op !== 'ldr') fail(`${op} needs an address in brackets, such as [x1]. Get the address of a label with ldr x1, =label`)
    if (size < 2) fail(`ldr cannot load ${args[0]} from a label. Only s, d and q registers can`)
    const constant = /^=(.*)$/s.exec(args[1])
    if (constant && /^\s*#?[-+]?(\d+\.\d*|\.\d+|\d+e)/i.test(constant[1])) fail(`ldr takes whole numbers after =. For ${constant[1]}, use fmov if it can encode it, or put it in memory with .${size === 2 ? 'float' : 'double'} and load it from there`)
    const imm = constant ? ((env.literal(constant[1], 1 << size) - pc) / 4) & 0x7ffff : target(args[1], 19)
    return word((size - 2) << 30, 0x1c000000, imm << 5, data.n)
  }
  if (data && op in PAIR && op !== 'ldpsw') {
    count(3, 4, 'dt1, dt2, [xn, #offset]')
    const other = scalarRegister(args[1])
    if (!other || other.bits !== data.bits) return fail(`${op} needs two registers of the same size, not ${args[0]} and ${args[1]}`)
    if (data.bits < 32) fail(`${op} works with s, d and q registers, not ${args[0]}`)
    return pairAccess(Math.log2(data.bits) - 3, data.n, other.n, Math.log2(data.bits) - 5, true)
  }
  if (op in ADD) { count(3, 4, 'xd, xn, xm or #constant'); return addSub(...ADD[op], reg(0), reg(1), args.slice(2)) }
  if (op in LOGIC) { count(3, 4, 'xd, xn, xm or #constant'); return logic(...LOGIC[op], reg(0), reg(1), args.slice(2)) }
  if (op in CARRY) { count(3, 3, 'xd, xn, xm'); const [d, n, m] = [gp(0), gp(1), gp(2)]; return word(SF(same(d, n, m)), CARRY[op] << 29, 0x1a000000, m.n << 16, n.n << 5, d.n) }
  if (op in SELECT) { count(4, 4, 'xd, xn, xm, condition'); return select(op, gp(0), gp(1), gp(2), cond(3)) }
  if (op in SELECT_ONE) { count(3, 3, 'xd, xn, condition'); return select(SELECT_ONE[op], gp(0), gp(1), gp(1), oneCond(2)) }
  if (op in SELECT_NONE) { count(2, 2, 'xd, condition'); const d = gp(0), z = { ...d, n: 31 }; return select(SELECT_NONE[op], d, z, z, oneCond(1)) }
  if (op in TWO) { count(3, 3, 'xd, xn, xm'); const [d, n, m] = [gp(0), gp(1), gp(2)]; same(d, n, m); return two(TWO[op], d, n, m) }
  if (CRC.includes(op)) { count(3, 3, 'wd, wn, wm'); const x = op.endsWith('x'); return two(16 + CRC.indexOf(op), wide(gp(0), false), wide(gp(1), false), wide(gp(2), x), x) }
  if (op in ONE) {
    count(2, 2, 'xd, xn')
    const [d, n] = [gp(0), gp(1)]
    const opcode = ONE[op][same(d, n) ? 1 : 0]
    return opcode < 0 ? fail(`${op} works on x registers only`) : word(SF(d.sf), 0x5ac00000, opcode << 10, n.n << 5, d.n)
  }
  if (op in ACCUMULATE) { count(4, 4, 'xd, xn, xm, xa'); const [d, n, m, a] = [gp(0), gp(1), gp(2), gp(3)]; same(d, n, m, a); return three(0, ACCUMULATE[op], d, n, m, a.n) }
  if (op === 'mul' || op === 'mneg') {
    count(3, 3, 'xd, xn, xm')
    if (/^#/.test(args[2])) fail(`${op} takes registers only. Put the constant in one with mov`)
    const [d, n, m] = [gp(0), gp(1), gp(2)]
    same(d, n, m)
    return three(0, op === 'mul' ? 0 : 1, d, n, m, 31)
  }
  if (op in LONG || op in LONG_SHORT) {
    const short = op in LONG_SHORT
    count(short ? 3 : 4, short ? 3 : 4, short ? 'xd, wn, wm' : 'xd, wn, wm, xa')
    return three(...LONG[LONG_SHORT[op] ?? op], wide(gp(0)), wide(gp(1), false), wide(gp(2), false), short ? 31 : wide(gp(3)).n)
  }
  if (op === 'smulh' || op === 'umulh') { count(3, 3, 'xd, xn, xm'); return three(op === 'smulh' ? 2 : 6, 0, wide(gp(0)), wide(gp(1)), wide(gp(2)), 31) }
  if (op in FIELD) {
    count(4, 4, 'xd, xn, #lowest bit, #width')
    const [opc, insert] = FIELD[op]
    const [d, n] = [gp(0), gp(1)]
    const bits = same(d, n) ? 64 : 32
    const lsb = range(args[2], 0, bits - 1, 'The lowest bit'), width = range(args[3], 1, bits - lsb, 'The width')
    return insert ? bitfield(opc, d, n, (bits - lsb) % bits, width - 1) : bitfield(opc, d, n, lsb, lsb + width - 1)
  }
  if (op in RAW_FIELD) { count(4, 4, 'xd, xn, #immr, #imms'); const [d, n] = [gp(0), gp(1)]; const top = same(d, n) ? 63 : 31; return bitfield(RAW_FIELD[op], d, n, range(args[2], 0, top), range(args[3], 0, top)) }
  if (op in EXTEND) {
    count(2, 2, 'xd, wn')
    const d = gp(0), n = wide(gp(1), false)
    if (op === 'sxtw') wide(d)
    // Clearing the upper bits needs no 64-bit form: every w result does that.
    return bitfield(EXTEND[op][0], d, n, 0, EXTEND[op][1], op[0] === 's' && d.sf)
  }
  if (op in WIDE) {
    count(2, 3, 'xd, #constant, lsl #16')
    const d = gp(0)
    const imm = range(args[1], 0, 0xffff)
    const shift = args[2] ? modifier(args[2], ['lsl']).amount : 0
    if (shift === null || shift % 16 || shift < 0 || shift > (d.sf ? 48 : 16)) fail(`${op} can shift by ${d.sf ? '0, 16, 32 or 48' : '0 or 16'}`)
    return wideMove(WIDE[op], d, imm, shift! / 16)
  }
  if (op in PAIR) {
    count(3, 4, 'xt1, xt2, [xn, #offset]')
    const [t, t2] = [gp(0), gp(1)]
    const sf = same(t, t2)
    if (op === 'ldpsw') wide(t)
    const size = sf && op !== 'ldpsw' ? 3 : 2
    return pairAccess(size, t.n, t2.n, op === 'ldpsw' ? 1 : sf ? 2 : 0)
  }
  if (EXCLUSIVES.has(op)) {
    const [name, small] = EXCLUSIVES.get(op)!
    const [o2, l, o1, o0] = EXCLUSIVE[name]
    const status = !l && !o2
    const n = (status ? 1 : 0) + 1 + o1
    count(n + 1, n + 1, `${status ? 'ws, ' : ''}xt, ${o1 ? 'xt2, ' : ''}[xn]`)
    const s = status ? wide(gp(0), false).n : 31
    const t = gp(status ? 1 : 0)
    const t2 = o1 ? gp(status ? 2 : 1) : null
    if (t2) same(t, t2)
    if (small >= 0) wide(t, false)
    const a = address(n)
    if (a.rm || a.mode !== 'offset' || (a.offset !== undefined && number(a.offset) !== 0n)) fail(`${op} takes an address without an offset, such as [x1]`)
    if (status && s !== 31 && (s === t.n || s === t2?.n || s === a.rn.n)) fail(`${op} needs a status register that is not used for the data or the address`)
    if (l && t2 && t.n === t2.n) fail(`${op} cannot load two values into ${t.text}`)
    return word((small >= 0 ? small : t.sf ? 3 : 2) << 30, 0x08000000, o2 << 23, l << 22, o1 << 21, s << 16, o0 << 15, (t2?.n ?? 31) << 10, a.rn.n << 5, t.n)
  }
  const atomic = ATOMIC_NAMES.get(op)
  if (atomic) {
    const { base, acquire, release, size } = atomic
    const pair = base === 'casp', store = base.startsWith('st')
    const n = pair ? 4 : store ? 1 : 2
    count(n + 1, n + 1, pair ? 'xs, xs+1, xt, xt+1, [xn]' : store ? 'xs, [xn]' : 'xs, xt, [xn]')
    const regs = Array.from({ length: n }, (_, k) => gp(k))
    const sf = same(...regs)
    if (size >= 0) wide(regs[0], false)
    const a = address(n)
    if (a.rm || a.mode !== 'offset' || (a.offset !== undefined && number(a.offset) !== 0n)) fail(`${op} takes an address without an offset, such as [x1]`)
    const s = regs[0].n, rn = a.rn.n << 5
    if (pair) {
      const [s1, s2, t1, t2] = regs
      for (const [r, next] of [[s1, s2], [t1, t2]]) if (r.n & 1 || next.n !== r.n + 1) fail(`${op} needs pairs that start at an even register, such as x0, x1. Not ${r.text}, ${next.text}`)
      return word(+sf << 30, 0x08207c00, +acquire << 22, s << 16, +release << 15, rn, t1.n)
    }
    const bits = (size >= 0 ? size : sf ? 3 : 2) << 30
    if (base === 'cas') return word(bits, 0x08a07c00, +acquire << 22, s << 16, +release << 15, rn, regs[1].n)
    return word(bits, 0x38200000, +acquire << 23, +release << 22, s << 16, base === 'swp' ? 0x8000 : ATOMICS.indexOf(base.replace('st', 'ld')) << 12, rn, store ? 31 : regs[1].n)
  }
  if (op in MEMORY || SMALL.has(op)) {
    count(2, 3, 'xt, [xn, #offset]')
    const [name, small] = SMALL.get(op) ?? [op, null]
    const t = gp(0)
    const [size, w, x] = MEMORY[name]
    const opc = t.sf ? x : w
    if (opc < 0) fail(`${op} needs ${t.sf ? 'a w' : 'an x'} register for the data, not ${t.text}`)
    if (args[1][0] !== '[') {
      if (small !== null || !['ldr', 'ldrsw'].includes(op)) fail(`${op} needs an address in brackets, such as [x1]. Get the address of a label with ldr x1, =label`)
      const literal = /^=(.*)$/s.exec(args[1])
      const imm = literal ? ((env.literal(literal[1], op === 'ldr' && t.sf ? 8 : 4) - pc) / 4) & 0x7ffff : target(args[1], 19)
      return word((op === 'ldrsw' ? 2 : t.sf ? 1 : 0) << 30, 0x18000000, imm << 5, t.n)
    }
    return memoryAccess(size === 2 && t.sf && opc < 2 ? 3 : size, opc, t.n, small, opc > 0)
  }
  if (op === 'prfm' || op === 'prfum') {
    count(2, 2, 'pldl1keep, [xn]')
    if (args[1][0] !== '[' && op === 'prfm') return word(0xd8000000, target(args[1], 19) << 5, prefetch())
    return memoryAccess(3, 2, prefetch(), op === 'prfum' ? 0 : null, false)
  }
  if (B_COND.has(op)) { count(1, 1, 'label'); return word(0x54000000, target(args[0], 19) << 5, condition(op.replace(/^b\.?/, ''))) }
  if (op in BRANCH_REG) { count(op === 'ret' ? 0 : 1, 1, 'xn'); return word(BRANCH_REG[op], (args.length ? wide(gp(0)).n : 30) << 5) }
  if (op in EXCEPTION) { count(1, 1, '#number'); const n = range(args[0], 0, 65535); return op === 'udf' ? n : word(EXCEPTION[op], n << 5) }
  if (HINTS.includes(op)) { count(0, 0, ''); return word(0xd503201f, HINTS.indexOf(op) << 5) }

  switch (op) {
    case 'cmp': case 'cmn': { count(2, 3, 'xn, xm or #constant'); const n = reg(0); return addSub(op === 'cmp' ? 1 : 0, 1, { n: 31, sf: n.sf, sp: false, zero: true, text: n.sf ? 'xzr' : 'wzr' }, n, args.slice(1)) }
    case 'neg': case 'negs': { count(2, 3, 'xd, xm'); const d = gp(0); gp(1); if (args[2]) modifier(args[2], SHIFTS); return addSub(1, op === 'negs' ? 1 : 0, d, { ...d, n: 31, zero: true }, args.slice(1)) }
    case 'tst': { count(2, 3, 'xn, xm or #constant'); const n = reg(0); return logic(3, 0, { ...n, n: 31, sp: false, zero: true }, n, args.slice(1)) }
    case 'mvn': { count(2, 3, 'xd, xm'); const d = gp(0); gp(1); return logic(1, 1, d, { ...d, n: 31, zero: true }, args.slice(1)) }
    case 'ngc': case 'ngcs': { count(2, 2, 'xd, xm'); const [d, m] = [gp(0), gp(1)]; return word(SF(same(d, m)), (op === 'ngc' ? 2 : 3) << 29, 0x1a000000, m.n << 16, 31 << 5, d.n) }
    case 'mov': {
      count(2, 2, 'xd, xm or #constant')
      const d = reg(0)
      const m = register(args[1])
      if (m) {
        const sf = same(d, m)
        if (d.sp || m.sp) return d.zero || m.zero ? fail(`mov cannot copy between ${d.text} and ${m.text}`) : word(SF(sf), 0x11000000, m.n << 5, d.n)
        return word(SF(sf), 0x2a0003e0, m.n << 16, d.n)
      }
      let v = number(args[1])
      // A negative number may be written with all its 64 bits.
      if (!d.sf && v >> 31n === 0x1ffffffffn) v &= M32
      if (v < -(1n << (d.sf ? 63n : 31n)) || v > (d.sf ? M64 : M32)) fail(`${v} does not fit in ${d.text}`)
      v &= d.sf ? M64 : M32
      const w = d.sp ? null : movable(v, d.sf)
      if (w) return wideMove(WIDE[w.op], d, w.imm, w.hw)
      const bits = d.zero ? null : encodeBitmask(v, d.sf)
      return bits === null ? fail(`mov cannot make this constant in one instruction. Use ldr ${d.text}, =value, or movz and movk`) : word(SF(d.sf), 0x320003e0, bits << 10, d.n)
    }
    case 'lsl': case 'lsr': case 'asr': case 'ror': {
      count(3, 3, 'xd, xn, xm or #distance')
      const [d, n] = [gp(0), gp(1)]
      const sf = same(d, n)
      const top = sf ? 63 : 31
      if (register(args[2])) { const m = gp(2); same(d, m); return two(8 + SHIFTS.indexOf(op), d, n, m) }
      const s = range(args[2], 0, top, 'The distance')
      if (op === 'ror') return word(SF(sf), 0x13800000, sf ? 1 << 22 : 0, n.n << 16, s << 10, n.n << 5, d.n)
      return op === 'lsl' ? bitfield(2, d, n, (top + 1 - s) & top, top - s) : bitfield(op === 'lsr' ? 2 : 0, d, n, s, top)
    }
    case 'uxtw': { count(2, 2, 'xd, wn'); const n = wide(gp(1), false); return word(0x2a0003e0, n.n << 16, gp(0).n) }
    case 'bfc': { count(3, 3, 'xd, #lowest bit, #width'); const d = gp(0); const bits = d.sf ? 64 : 32; const lsb = range(args[1], 0, bits - 1, 'The lowest bit'); return bitfield(1, d, { ...d, n: 31 }, (bits - lsb) % bits, range(args[2], 1, bits - lsb, 'The width') - 1) }
    case 'extr': { count(4, 4, 'xd, xn, xm, #lowest bit'); const [d, n, m] = [gp(0), gp(1), gp(2)]; const sf = same(d, n, m); return word(SF(sf), 0x13800000, sf ? 1 << 22 : 0, m.n << 16, range(args[3], 0, sf ? 63 : 31) << 10, n.n << 5, d.n) }
    case 'ccmp': case 'ccmn': {
      count(4, 4, 'xn, xm or #constant, #flags, condition')
      const n = gp(0)
      const m = register(args[1])
      if (m) { gp(1); same(n, m) }
      return word(SF(n.sf), op === 'ccmp' ? 1 << 30 : 0, 0x3a400000, m ? m.n << 16 : (range(args[1], 0, 31) << 16) | 0x800, cond(3) << 12, n.n << 5, range(args[2], 0, 15, 'The value for the flags'))
    }
    case 'adr': case 'adrp': {
      count(2, 2, 'xd, label')
      const d = wide(gp(0))
      const to = Number(env.value(strip(args[1])))
      const v = op === 'adr' ? to - pc : Math.floor(to / 4096) - Math.floor(pc / 4096)
      if (env.final && (v < -(2 ** 20) || v >= 2 ** 20)) fail(op === 'adr' ? 'The label is too far away for adr, which reaches 1 MB. Use ldr with =label, or adrp and add with :lo12:' : 'The label is too far away')
      return word(op === 'adrp' ? 0x80000000 : 0, (v & 3) << 29, 0x10000000, ((v >> 2) & 0x7ffff) << 5, d.n)
    }
    case 'b': case 'bl': count(1, 1, 'label'); return word(op === 'b' ? 0x14000000 : 0x94000000, target(args[0], 26))
    case 'cbz': case 'cbnz': { count(2, 2, 'xt, label'); const t = gp(0); return word(SF(t.sf), op === 'cbz' ? 0x34000000 : 0x35000000, target(args[1], 19) << 5, t.n) }
    case 'tbz': case 'tbnz': { count(3, 3, 'xt, #bit, label'); const t = gp(0); const bit = range(args[1], 0, t.sf ? 63 : 31, 'The number of the bit'); return word((bit >> 5) << 31, op === 'tbz' ? 0x36000000 : 0x37000000, (bit & 31) << 19, target(args[2], 14) << 5, t.n) }
    case 'hint': count(1, 1, '#number'); return word(0xd503201f, range(args[0], 0, 127) << 5)
    case 'dmb': case 'dsb': { count(1, 1, 'ish'); const n = BARRIERS[args[0].toLowerCase()] ?? range(args[0], 0, 15); return word(op === 'dmb' ? 0xd50330bf : 0xd503309f, n << 8) }
    case 'isb': case 'clrex': count(0, 1, ''); return word(op === 'isb' ? 0xd50330df : 0xd503305f, (args.length ? (args[0].toLowerCase() === 'sy' && op === 'isb' ? 15 : range(args[0], 0, 15)) : 15) << 8)
    case 'eret': count(0, 0, ''); return 0xd69f03e0
    case 'mrs': case 'msr': {
      count(2, 2, op === 'mrs' ? 'xt, nzcv' : 'nzcv, xt')
      const field = op === 'msr' && !register(args[1]) ? args[0].toLowerCase() : ''
      if (Object.hasOwn(STATE_FIELDS, field)) return word(0xd500401f, STATE_FIELDS[field][0] << 16, range(args[1], 0, field === 'spsel' ? 1 : 15) << 8, STATE_FIELDS[field][1] << 5)
      const [t, name] = op === 'mrs' ? [wide(gp(0)), args[1].toLowerCase()] : [wide(gp(1)), args[0].toLowerCase()]
      const m = /^s([23])_([0-7])_c(\d|1[0-5])_c(\d|1[0-5])_([0-7])$/.exec(name)
      const n = SYSTEM_REGISTERS[name] ?? (m ? (+m[1] << 14) | (+m[2] << 11) | (+m[3] << 7) | (+m[4] << 3) | +m[5] : fail(`The simulator has no system register "${name}". It has ${Object.keys(SYSTEM_REGISTERS).join(', ')}`))
      if (op === 'msr' && READ_ONLY.includes(name)) fail(`${name} can only be read`)
      return word(op === 'mrs' ? 0xd5200000 : 0xd5000000, n << 5, t.n)
    }
  }
  return fail(`Unknown instruction "${op}"`)
}

// ---- program ---------------------------------------------------------------

export const startsComment = (line: string, at: number) => line.startsWith('//', at) || (line[at] === '#' && !line.slice(0, at).trim())

/** `library`: whether names that are not defined can be functions of the C library. */
export function assemble(source: string, library = true): { program: Program | null; errors: Diagnostic[] } {
  const errors: Diagnostic[] = []
  const statements: SourceStatement[] = parseSource(source, errors, startsComment, { isRegister: (t) => !!register(t) || !!scalarRegister(t) || /^v([12]?\d|3[01])$/i.test(t) })
  /** Names defined by .equ and .set, with their expressions. */
  const equs = new Map<string, string[]>()
  const defined = new Map<string, number>()
  for (const st of statements) {
    for (const l of st.labels) {
      if (/^\d+$/.test(l)) continue
      if (defined.has(l)) errors.push(errorAt(st, `Label "${l}" is already defined on line ${defined.get(l)}`))
      else defined.set(l, st.line)
      if (register(l)) errors.push(errorAt(st, `"${l}" is a register name and cannot be a label`))
    }
    if (st.op === '.equ' || st.op === '.set' || st.op === '.equiv') {
      const [name, ...expr] = splitOperands(st.args)
      if (!name || !expr.length) errors.push(errorAt(st, `${st.op} needs a name and a value`))
      else equs.set(name, [...(equs.get(name) ?? []), expr.join(',').replace(/^#/, '')])
    }
    if (st.op && st.op[0] !== '.' && !MNEMONICS.has(st.op)) errors.push(errorAt(st, st.op[0] === '@' ? 'Comments start with //' : unknownInstruction(st.op, MNEMONICS)))
  }
  /** Whether a constant depends on itself. One that is defined again may use its earlier value. */
  const circular = (name: string, seen: string[]): boolean => {
    const texts = equs.get(name)
    return texts?.length === 1 && (seen.includes(name) || (texts[0].match(/[A-Za-z_.$][\w.$]*/g) ?? []).some((n) => circular(n, [...seen, name])))
  }
  for (const st of statements) {
    const name = ['.equ', '.set', '.equiv'].includes(st.op) ? splitOperands(st.args)[0] : ''
    if (name && circular(name, [])) errors.push(errorAt(st, `"${name}" is defined in terms of itself`))
  }
  if (errors.length) return { program: null, errors }

  /** The functions of the C library that the program uses. */
  const imported = new Map<string, number>()
  const libraryFunction = (name: string): number | undefined => {
    const address = library && !defined.has(name) && !equs.has(name) ? libcAddress(name) : undefined
    if (address !== undefined) imported.set(name, address)
    return address
  }

  let constants = new Map<string, bigint>()
  let symbols = new Map<string, number>()
  let locals = new Map<string, number[]>()
  /** Where the literal of each instruction went, by statement. */
  let literals = new Map<number, number>()

  const run = (final: boolean) => {
    const newSymbols = new Map<string, number>()
    const newLocals = new Map<string, number[]>()
    const newConstants = new Map<string, bigint>()
    const newLiterals = new Map<number, number>()
    const bytes: Record<Section, number[]> = { text: [], rodata: [], data: [], bss: [] }
    // .rodata follows the code and .bss follows .data, so their bases come from the previous pass.
    const bases: Record<Section, number> = { text: CODE_BASE, rodata: symbols.get('\0rodata') ?? CODE_BASE, data: RAM_BASE, bss: symbols.get('\0bss') ?? RAM_BASE }
    const listing: SourceListing[] = []
    const lineOf = new Map<number, number>()
    /** Constants that wait for the next pool, by size and then by text or value. */
    let pool = new Map<string, { value: bigint; size: number; line: number; users: number[] }>()
    let section = 'text' as Section

    const here = () => bases[section] + bytes[section].length
    const resolve = (name: string): number | bigint | undefined => {
      const lm = /^(\d+)([bf])$/.exec(name)
      if (lm) {
        const n = (newLocals.get(lm[1]) ?? []).length
        // Unknown on early passes only: anything nearby will do until the layout settles.
        return (lm[2] === 'b' ? newLocals.get(lm[1])?.[n - 1] : locals.get(lm[1])?.[n]) ?? (final ? undefined : here() + 4)
      }
      // A constant that is defined further down has the value of the previous pass.
      return newConstants.get(name) ?? constants.get(name) ?? symbols.get(name) ?? libraryFunction(name) ?? (!final && (defined.has(name) || equs.has(name)) ? here() + 4 : undefined)
    }
    const env = (): ExprEnv => ({ here: here(), lookup: resolve })
    const emit = (value: number, size: number) => { for (let k = 0; k < size; k++) bytes[section].push(Math.floor(value / 2 ** (8 * k)) & 0xff) }
    const emit64 = (v: bigint, size: number) => { for (let k = 0; k < size; k++) bytes[section].push(Number((v >> BigInt(8 * k)) & 0xffn)) }
    const align = (n: number, fill?: number) => {
      if (!Number.isInteger(n) || n < 1 || n > 65536 || n & (n - 1)) throw new AsmError('Alignment must be a power of two up to 65536')
      while (here() % n) {
        // Pad code with nops, as GNU as does, so that falling through is harmless.
        if (section === 'text' && fill === undefined && here() % 4 === 0) {
          listing.push({ address: here(), size: 4, line: 0, kind: 'code' })
          emit(0xd503201f, 4)
        } else emit(fill ?? 0, 1)
      }
    }
    const flush = () => {
      for (const size of [4, 8, 16]) {
        const entries = [...pool.values()].filter((e) => e.size === size)
        while (entries.length && here() % size) emit(0, 1)
        for (const e of entries) {
          for (const u of e.users) newLiterals.set(u, here())
          listing.push({ address: here(), size, line: e.line, kind: 'data' })
          emit64(e.value, size)
        }
      }
      pool = new Map()
    }

    const directive = (st: SourceStatement): void => {
      const args = splitOperands(st.args)
      const num = (k: number, dflt: number) => (args[k] ? evaluate(args[k], env()) : dflt)
      if (['.xword', '.quad', '.dword', '.8byte'].includes(st.op)) {
        if (!args.length) throw new AsmError(`${st.op} needs at least one value`)
        const e = env()
        for (const a of args) {
          const v = evaluate64(a, e)
          if (v > M64 || v < -(1n << 63n)) throw new AsmError(`Value ${v} does not fit in 8 bytes`)
          emit64(v, 8)
        }
        return
      }
      if (emitData(st.op, st.args, emit, env, CODE_SIZE)) return
      switch (st.op) {
        case '.text': section = 'text'; return
        case '.rodata': section = 'rodata'; return
        case '.data': section = 'data'; return
        case '.bss': section = 'bss'; return
        case '.section': {
          const name = args[0]?.replace(/"/g, '') ?? ''
          if (/^\.(text|init)/.test(name)) section = 'text'
          else if (/^\.rodata/.test(name)) section = 'rodata'
          else if (/^\.data/.test(name)) section = 'data'
          else if (/^\.bss/.test(name)) section = 'bss'
          else throw new AsmError(`Unknown section "${name}" (use .text, .rodata, .data or .bss)`)
          return
        }
        // The value is taken here, so that . means this place.
        case '.equ': case '.set': case '.equiv': newConstants.set(args[0], evaluate64(args.slice(1).join(',').replace(/^#/, ''), env())); return
        case '.ltorg': case '.pool': if (section === 'text') flush(); return
        case '.align': case '.p2align': align(2 ** num(0, 2), args[1] ? num(1, 0) : undefined); return
        case '.balign': align(num(0, 1), args[1] ? num(1, 0) : undefined); return
        case '.arm': case '.thumb': case '.code': case '.syntax': case '.fpu': throw new AsmError(`${st.op} is for 32-bit ARM code. This simulator runs A64; the ARM v7 simulator runs ARM and Thumb`)
        default: if (!IGNORED.has(st.op)) throw new AsmError(`Unknown directive "${st.op}"`)
      }
    }

    statements.every((st, index) => {
      if (st.op === '.end') return false
      for (const l of st.labels) {
        if (/^\d+$/.test(l)) newLocals.set(l, [...(newLocals.get(l) ?? []), here()])
        else newSymbols.set(l, here())
      }
      if (!st.op) return true
      const isCode = st.op[0] !== '.'
      const start = here()
      const before = section
      const listed = listing.length
      try {
        if (isCode) {
          if (section !== 'text') throw new AsmError('Instructions must be in the .text section')
          if (start % 4) throw new AsmError('Instruction is not word aligned; add .align 2 after the data above')
          const w = encodeInstruction(st.op, splitOperands(st.args), {
            pc: start, final,
            value: (t) => evaluate64(t, env()),
            literal(text, size) {
              const v = evaluate64(text.replace(/^\s*#/, ''), env())
              if (v >= 1n << BigInt(8 * size) || v < -(1n << BigInt(8 * size - 1))) throw new AsmError(`${v} does not fit in ${size * 8} bits`)
              // Addresses and plain numbers are kept apart, as GNU as does, since a linker may move the former.
              const names = (text.match(/[A-Za-z_.$][\w.$]*/g) ?? []).some((n) => defined.has(n) || imported.has(n) || n === '.')
              const key = `${size} ${names ? '=' : ''}${v}`
              const e = pool.get(key) ?? { value: BigInt.asUintN(8 * size, v), size, line: st.line, users: [] }
              e.users.push(index)
              pool.set(key, e)
              return literals.get(index) ?? start
            },
          })
          listing.push({ address: start, size: 4, line: st.line, kind: 'code' })
          lineOf.set(start, st.line)
          privileged ||= (w >>> 22) === 0x354 ? isPrivileged(decode(w)) : w >>> 0 === 0xd69f03e0
          emit(w, 4)
        } else directive(st)
      } catch (e) {
        if (!(e instanceof AsmError)) throw e
        if (final) errors.push(errorAt(st, e.message))
        if (isCode && section === 'text') emit(0, 4)
      }
      if (!isCode && before === section && (section === 'text' || section === 'rodata') && listing.length === listed && here() > start) listing.push({ address: start, size: here() - start, line: st.line, kind: 'data' })
      return true
    })
    section = 'text'
    flush()
    newSymbols.set('\0rodata', CODE_BASE + alignUp(bytes.text.length, ROM_ALIGN))
    newSymbols.set('\0bss', RAM_BASE + ((bytes.data.length + 15) & ~15))
    const same = (a: Map<unknown, unknown>, b: Map<unknown, unknown>) => a.size === b.size && [...a].every(([k, v]) => String(b.get(k)) === String(v))
    const changed = !same(symbols, newSymbols) || !same(locals, newLocals) || !same(literals, newLiterals) || !same(constants, newConstants)
    symbols = newSymbols
    locals = newLocals
    literals = newLiterals
    constants = newConstants
    return { changed, sections: bytes, listing, lineOf }
  }

  /** Uses instructions for EL1, so it starts there. */
  let privileged = false
  for (let pass = 0; pass < 50 && run(false).changed; pass++);
  const { sections: { text, rodata, data, bss }, listing, lineOf } = run(true)
  if (!lineOf.size && !errors.length) errors.push({ line: 1, message: 'The program has no instructions' })
  const code = joinCode(text, rodata, ROM_ALIGN)
  if (code.length > CODE_SIZE) errors.push({ line: 1, message: 'Code does not fit in 128 KB' })
  if (((data.length + 15) & ~15) + bss.length > RAM_SIZE) errors.push({ line: 1, message: 'Data does not fit in 64 KB of RAM' })
  if (errors.length) return { program: null, errors: errors.sort((a, b) => a.line - b.line) }

  symbols.delete('\0rodata')
  symbols.delete('\0bss')
  const entry = symbols.get('_start') ?? symbols.get('main') ?? CODE_BASE
  return { program: { code: Uint8Array.from(code), data: Uint8Array.from(data), entry, libc: imported.size > 0, privileged, symbols: new Map([...symbols, ...imported]), listing: listing.sort((a, b) => a.address - b.address), lineOf }, errors: [] }
}
