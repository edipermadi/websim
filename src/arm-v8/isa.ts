/** The A64 instruction set of ARMv8.0-A in user mode and for a small kernel at EL1, with the atomics of ARMv8.1: bit layouts, decoding and disassembly. Floating-point and vector arithmetic is in simd.ts. */
import { CONDS, regName } from './names'
import { LAYOUTS as VECTOR_LAYOUTS, formOf, formText, type Form } from './simd'

export { CONDS, regName }
export const SHIFTS = ['lsl', 'lsr', 'asr', 'ror'] as const
export const EXTENDS = ['uxtb', 'uxth', 'uxtw', 'uxtx', 'sxtb', 'sxth', 'sxtw', 'sxtx'] as const
export const HINTS = ['nop', 'yield', 'wfe', 'wfi', 'sev', 'sevl']
export const BARRIERS: Record<string, number> = { oshld: 1, oshst: 2, osh: 3, nshld: 5, nshst: 6, nsh: 7, ishld: 9, ishst: 10, ish: 11, ld: 13, st: 14, sy: 15 }
export const PREFETCHES: string[] = ['pld', 'pli', 'pst'].flatMap((t) => ['l1', 'l2', 'l3', ''].flatMap((l) => ['keep', 'strm'].map((p) => (l ? t + l + p : ''))))
/** System registers by op0, op1, CRn, CRm and op2, packed as in the instruction. */
export const SYSTEM_REGISTERS: Record<string, number> = { nzcv: 0xda10, tpidr_el0: 0xde82, tpidrro_el0: 0xde83, fpcr: 0xda20, fpsr: 0xda21,
  currentel: 0xc212, daif: 0xda11, spsel: 0xc210, sp_el0: 0xc208, vbar_el1: 0xc600, elr_el1: 0xc201, spsr_el1: 0xc200, esr_el1: 0xc290, far_el1: 0xc300, tpidr_el1: 0xc684, mpidr_el1: 0xc005,
  isr_el1: 0xc608, cntfrq_el0: 0xdf00, cntvct_el0: 0xdf02, cntv_tval_el0: 0xdf18, cntv_ctl_el0: 0xdf19, cntv_cval_el0: 0xdf1a, cntpct_el0: 0xdf01, cntp_tval_el0: 0xdf10, cntp_ctl_el0: 0xdf11, cntp_cval_el0: 0xdf12, cntkctl_el1: 0xc708 }
export const READ_ONLY = ['tpidrro_el0', 'currentel', 'mpidr_el1', 'isr_el1', 'cntfrq_el0', 'cntvct_el0', 'cntpct_el0']
/** Parts of the processor state that msr can set to a constant: op1 and op2 of the instruction. */
export const STATE_FIELDS: Record<string, [op1: number, op2: number]> = { spsel: [0, 5], daifset: [3, 6], daifclr: [3, 7] }
/** Whether a program with this instruction is meant to start at EL1. */
export const isPrivileged = (i: Instr): boolean => i.kind === 'eret' || i.kind === 'pstate' || (i.kind === 'sysreg' && (((i.imm >> 11) & 7) === 0 || i.imm === SYSTEM_REGISTERS.daif || (i.imm >= SYSTEM_REGISTERS.cntp_tval_el0 && i.imm <= SYSTEM_REGISTERS.cntv_cval_el0)))

/** What the atomic instructions do to memory, by opc. */
export const ATOMICS = ['ldadd', 'ldclr', 'ldeor', 'ldset', 'ldsmax', 'ldsmin', 'ldumax', 'ldumin']
export interface AtomicName { /** The name without order and size. */ base: string; acquire: boolean; release: boolean; /** Log2 of the size, or -1 if the registers tell it. */ size: number }
/** Every name of an atomic instruction. An order and a size can follow the base: ldaddalb. */
export const ATOMIC_NAMES = new Map<string, AtomicName>([...ATOMICS, ...ATOMICS.map((n) => n.replace('ld', 'st')), 'swp', 'cas', 'casp'].flatMap((base) =>
  // Without a loaded value there is nothing to acquire.
  (base.startsWith('st') ? ['', 'l'] : ['', 'a', 'l', 'al']).flatMap((order) => (base === 'casp' ? [''] : ['', 'b', 'h']).map((size): [string, AtomicName] =>
    [base + order + size, { base, acquire: order[0] === 'a', release: order.endsWith('l'), size: ['b', 'h'].indexOf(size) }]))))
const ordered = (base: string, acquire: number, release: number, size = 3) => `${base}${acquire ? 'a' : ''}${release ? 'l' : ''}${['b', 'h'][size] ?? ''}`

/** `name:width` is a field; digits are fixed. */
const PATTERNS = {
  udf: '0000000000000000 imm16:16',
  adr: 'op:1 immlo:2 10000 immhi:19 Rd:5',
  addimm: 'sf:1 op:1 S:1 100010 sh:1 imm12:12 Rn:5 Rd:5',
  logimm: 'sf:1 opc:2 100100 N:1 immr:6 imms:6 Rn:5 Rd:5',
  movw: 'sf:1 opc:2 100101 hw:2 imm16:16 Rd:5',
  bitfield: 'sf:1 opc:2 100110 N:1 immr:6 imms:6 Rn:5 Rd:5',
  extr: 'sf:1 00100111 N:1 0 Rm:5 imms:6 Rn:5 Rd:5',
  b: 'op:1 00101 imm26:26',
  bcond: '01010100 imm19:19 0 cond:4',
  cbz: 'sf:1 011010 op:1 imm19:19 Rt:5',
  tbz: 'b5:1 011011 op:1 b40:5 imm14:14 Rt:5',
  svc: '11010100000 imm16:16 00001',
  brk: '11010100001 imm16:16 00000',
  hlt: '11010100010 imm16:16 00000',
  hint: '11010101000000110010 CRm:4 op2:3 11111',
  barrier: '11010101000000110011 CRm:4 op2:3 11111',
  pstate: '1101010100000 op1:3 0100 CRm:4 op2:3 11111',
  sysreg: '1101010100 L:1 1 o0:1 op1:3 CRn:4 CRm:4 op2:3 Rt:5',
  br: '110101100 opc:2 11111000000 Rn:5 00000',
  eret: '11010110100111110000001111100000',
  logreg: 'sf:1 opc:2 01010 shift:2 N:1 Rm:5 imm6:6 Rn:5 Rd:5',
  addreg: 'sf:1 op:1 S:1 01011 shift:2 0 Rm:5 imm6:6 Rn:5 Rd:5',
  addext: 'sf:1 op:1 S:1 01011001 Rm:5 option:3 imm3:3 Rn:5 Rd:5',
  adc: 'sf:1 op:1 S:1 11010000 Rm:5 000000 Rn:5 Rd:5',
  ccmpreg: 'sf:1 op:1 111010010 Rm:5 cond:4 00 Rn:5 0 nzcv:4',
  ccmpimm: 'sf:1 op:1 111010010 imm5:5 cond:4 10 Rn:5 0 nzcv:4',
  csel: 'sf:1 op:1 011010100 Rm:5 cond:4 0 o2:1 Rn:5 Rd:5',
  dp2: 'sf:1 0011010110 Rm:5 opcode:6 Rn:5 Rd:5',
  dp1: 'sf:1 101101011000000 opcode:6 Rn:5 Rd:5',
  dp3: 'sf:1 0011011 op31:3 Rm:5 o0:1 Ra:5 Rn:5 Rd:5',
  literal: 'opc:2 011000 imm19:19 Rt:5',
  pair: 'opc:2 10100 mode:2 L:1 imm7:7 Rt2:5 Rn:5 Rt:5',
  // Before the exclusive ones, whose layout covers these.
  casp: '0 sz:1 0010000 L:1 1 Rs:5 o0:1 11111 Rn:5 Rt:5',
  cas: 'size:2 0010001 L:1 1 Rs:5 o0:1 11111 Rn:5 Rt:5',
  atomic: 'size:2 111000 A:1 R:1 1 Rs:5 o3:1 opc:3 00 Rn:5 Rt:5',
  exclusive: 'size:2 001000 o2:1 L:1 o1:1 Rs:5 o0:1 Rt2:5 Rn:5 Rt:5',
  uimm: 'size:2 111001 opc:2 imm12:12 Rn:5 Rt:5',
  simm: 'size:2 111000 opc:2 0 imm9:9 mode:2 Rn:5 Rt:5',
  regoff: 'size:2 111000 opc:2 1 Rm:5 option:3 S:1 10 Rn:5 Rt:5',
  // The same for floating-point and vector registers.
  fliteral: 'opc:2 011100 imm19:19 Rt:5',
  fpair: 'opc:2 10110 mode:2 L:1 imm7:7 Rt2:5 Rn:5 Rt:5',
  fuimm: 'size:2 111101 opc:2 imm12:12 Rn:5 Rt:5',
  fsimm: 'size:2 111100 opc:2 0 imm9:9 mode:2 Rn:5 Rt:5',
  fregoff: 'size:2 111100 opc:2 1 Rm:5 option:3 S:1 10 Rn:5 Rt:5',
}
export type Kind = keyof typeof PATTERNS
interface Layout { kind: string; mask: number; match: number; fields: { name: string; width: number; low: number }[] }

const layout = ([kind, text]: [string, string]): Layout => {
  let low = 32, mask = 0, match = 0
  const fields = text.split(' ').map((t) => {
    const [name, width] = t.includes(':') ? [t.split(':')[0], +t.split(':')[1]] : ['', t.length]
    low -= width
    if (!name) { mask += (2 ** width - 1) * 2 ** low; match += parseInt(t, 2) * 2 ** low }
    return { name, width, low }
  })
  if (low) throw new Error(`The layout of ${kind} does not have 32 bits`)
  return { kind, mask: mask | 0, match: match | 0, fields }
}
const LAYOUTS = Object.entries(PATTERNS).map(layout)
const FORM_LAYOUTS = new Map(Object.entries(VECTOR_LAYOUTS).map((e) => [e[0], layout(e)]))

export interface Instr {
  /** 'vector' is any instruction of simd.ts. */
  kind: Kind | 'vector' | 'illegal'
  form?: Form
  /** The real instruction, not an alias. */
  op: string
  raw: number
  /** Whether it works on 64 bits. */
  sf: boolean
  /** Destination, or the register that is loaded or stored. */
  rd: number
  rn: number
  rm: number
  /** The third source, or the second register of a pair. */
  ra: number
  /** A constant or an offset in bytes. */
  imm: number
  /** A logical constant, or what movz, movn and movk put in the register. */
  value: bigint
  cond: number
  shift: number
  amount: number
  /** For memory: log2 of the size, and how the address is made. */
  size: number
  load: boolean
  signed: boolean
  mode: 'offset' | 'post' | 'pre'
  f: Record<string, number>
}

const ones = (n: number) => (1n << BigInt(n)) - 1n
/** The constant of a logical instruction: a run of ones, rotated and repeated. Null for reserved patterns. */
export function decodeBitmask(n: number, immr: number, imms: number, sf: boolean): bigint | null {
  const length = 31 - Math.clz32((n << 6) | (~imms & 63))
  if (length < 1 || (n && !sf)) return null
  const size = 1 << length
  const s = imms & (size - 1), r = immr & (size - 1)
  if (s === size - 1) return null
  const run = ones(s + 1)
  let v = ((run >> BigInt(r)) | (run << BigInt(size - r))) & ones(size)
  for (let k = size; k < 64; k *= 2) v |= v << BigInt(k)
  return sf ? v : v & 0xffffffffn
}
const masks: Map<bigint, number>[] = []
/** N, immr and imms for a logical constant, as they lie in the instruction, or null if it has no encoding. */
export function encodeBitmask(value: bigint, sf: boolean): number | null {
  const k = sf ? 1 : 0
  if (!masks[k]) {
    masks[k] = new Map()
    for (let size = 2; size <= (sf ? 64 : 32); size *= 2) for (let s = 0; s < size - 1; s++) for (let r = 0; r < size; r++) {
      const n = size === 64 ? 1 : 0, imms = (-(size << 1) & 63) | s
      masks[k].set(decodeBitmask(n, r, imms, sf)!, (n << 12) | (r << 6) | imms)
    }
  }
  return masks[k].get(value) ?? null
}

const signed = (v: number, bits: number) => (v << (32 - bits)) >> (32 - bits)
/** Names of the loads and stores of one register, by size and opc. */
const MEMORY = [['strb', 'ldrb', 'ldrsb', 'ldrsb'], ['strh', 'ldrh', 'ldrsh', 'ldrsh'], ['str', 'ldr', 'ldrsw', ''], ['str', 'ldr', 'prfm', '']]
const DP2: Record<number, string> = { 2: 'udiv', 3: 'sdiv', 8: 'lslv', 9: 'lsrv', 10: 'asrv', 11: 'rorv', 16: 'crc32b', 17: 'crc32h', 18: 'crc32w', 19: 'crc32x', 20: 'crc32cb', 21: 'crc32ch', 22: 'crc32cw', 23: 'crc32cx' }

export function decode(raw: number): Instr {
  raw >>>= 0
  const known = LAYOUTS.find((x) => (raw & x.mask) === x.match)
  const form = known ? undefined : formOf(raw)
  const l = known ?? (form && FORM_LAYOUTS.get(form.layout))
  const f: Record<string, number> = {}
  for (const { name, width, low } of l?.fields ?? []) if (name) f[name] = Math.floor(raw / 2 ** low) % 2 ** width
  const i: Instr = {
    kind: form ? 'vector' : (known?.kind as Kind) ?? 'illegal', op: form?.op ?? '', form, raw, sf: f.sf === 1, rd: f.Rd ?? f.Rt ?? 31, rn: f.Rn ?? 31, rm: f.Rm ?? 31, ra: f.Ra ?? f.Rt2 ?? 31, imm: 0, value: 0n,
    cond: f.cond ?? 14, shift: f.shift ?? 0, amount: f.imm6 ?? 0, size: f.size ?? 0, load: false, signed: false, mode: 'offset', f,
  }
  const add = () => (f.op ? 'sub' : 'add') + (f.S ? 's' : '')
  const { sf } = i
  switch (known?.kind) {
    case 'udf': i.op = 'udf'; i.imm = f.imm16; break
    case 'adr': {
      const imm = signed(f.immhi, 19) * 4 + f.immlo
      i.op = f.op ? 'adrp' : 'adr'; i.imm = f.op ? imm * 4096 : imm; i.sf = true
      break
    }
    case 'addimm': i.op = add(); i.imm = f.imm12 * (f.sh ? 4096 : 1); break
    case 'logimm': { const v = decodeBitmask(f.N, f.immr, f.imms, sf); if (v !== null) { i.op = ['and', 'orr', 'eor', 'ands'][f.opc]; i.value = v } break }
    case 'movw': if (f.opc !== 1 && (sf || f.hw < 2)) { i.op = ['movn', '', 'movz', 'movk'][f.opc]; i.imm = f.imm16; i.amount = 16 * f.hw; i.value = BigInt(f.imm16) << BigInt(i.amount) } break
    case 'bitfield': if (f.opc !== 3 && f.N === f.sf && (sf || (f.immr < 32 && f.imms < 32))) i.op = ['sbfm', 'bfm', 'ubfm'][f.opc]; break
    case 'extr': if (f.N === f.sf && (sf || f.imms < 32)) i.op = 'extr'; i.imm = f.imms; break
    case 'b': i.op = f.op ? 'bl' : 'b'; i.imm = signed(f.imm26, 26) * 4; break
    case 'bcond': i.op = 'b.cond'; i.imm = signed(f.imm19, 19) * 4; break
    case 'cbz': i.op = f.op ? 'cbnz' : 'cbz'; i.imm = signed(f.imm19, 19) * 4; break
    case 'tbz': i.op = f.op ? 'tbnz' : 'tbz'; i.imm = signed(f.imm14, 14) * 4; i.amount = f.b5 * 32 + f.b40; i.sf = f.b5 === 1; break
    case 'svc': case 'brk': case 'hlt': i.op = known.kind; i.imm = f.imm16; break
    case 'hint': i.imm = f.CRm * 8 + f.op2; i.op = HINTS[i.imm] ?? 'hint'; break
    case 'barrier': i.op = ['', '', 'clrex', '', 'dsb', 'dmb', 'isb', ''][f.op2]; i.imm = f.CRm; break
    case 'sysreg': i.op = f.L ? 'mrs' : 'msr'; i.sf = true; i.imm = (raw >>> 5) & 0xffff; break
    case 'pstate': if (Object.values(STATE_FIELDS).some(([a, b]) => a === f.op1 && b === f.op2) && (f.op1 || f.CRm < 2)) i.op = 'msr'; i.imm = f.CRm; break
    case 'eret': i.op = 'eret'; break
    case 'br': i.op = ['br', 'blr', 'ret', ''][f.opc]; i.sf = true; break
    case 'logreg': if (sf || f.imm6 < 32) i.op = [['and', 'bic'], ['orr', 'orn'], ['eor', 'eon'], ['ands', 'bics']][f.opc][f.N]; break
    case 'addreg': if (f.shift !== 3 && (sf || f.imm6 < 32)) i.op = add(); break
    case 'addext': if (f.imm3 <= 4) i.op = add(); i.amount = f.imm3; break
    case 'adc': i.op = (f.op ? 'sbc' : 'adc') + (f.S ? 's' : ''); break
    case 'ccmpreg': case 'ccmpimm': i.op = f.op ? 'ccmp' : 'ccmn'; i.imm = f.imm5 ?? 0; break
    case 'csel': i.op = ['csel', 'csinc', 'csinv', 'csneg'][f.op * 2 + f.o2]; break
    case 'dp2': if (f.opcode < 16 || sf === ((f.opcode & 3) === 3)) i.op = DP2[f.opcode] ?? ''; break
    case 'dp1': i.op = (sf ? ['rbit', 'rev16', 'rev32', 'rev', 'clz', 'cls'] : ['rbit', 'rev16', 'rev', '', 'clz', 'cls'])[f.opcode] ?? ''; break
    case 'dp3':
      if (!f.op31) i.op = f.o0 ? 'msub' : 'madd'
      else if (sf) i.op = [['', ''], ['smaddl', 'smsubl'], ['smulh', ''], ['', ''], ['', ''], ['umaddl', 'umsubl'], ['umulh', ''], ['', '']][f.op31][f.o0]
      break
    case 'literal':
      i.op = ['ldr', 'ldr', 'ldrsw', 'prfm'][f.opc]
      i.size = f.opc === 1 ? 3 : 2; i.sf = f.opc === 1 || f.opc === 2; i.signed = f.opc === 2; i.load = true
      i.imm = signed(f.imm19, 19) * 4
      break
    case 'pair': {
      const ldpsw = f.opc === 1
      if (f.opc === 3 || (ldpsw && (!f.L || !f.mode))) break
      i.load = f.L === 1; i.signed = ldpsw; i.sf = f.opc > 0; i.size = f.opc === 2 ? 3 : 2
      i.op = ldpsw ? 'ldpsw' : (f.L ? 'ld' : 'st') + (f.mode ? 'p' : 'np')
      i.imm = signed(f.imm7, 7) * 2 ** i.size
      i.mode = f.mode === 1 ? 'post' : f.mode === 3 ? 'pre' : 'offset'
      break
    }
    case 'atomic': i.sf = f.size === 3; if (!f.o3 || !f.opc) i.op = ordered(f.o3 ? 'swp' : ATOMICS[f.opc], f.A, f.R, f.size); break
    case 'cas': i.sf = f.size === 3; i.op = ordered('cas', f.L, f.o0, f.size); break
    // Both pairs start at an even register.
    case 'casp': i.sf = f.sz === 1; i.size = 2 + f.sz; if (!((f.Rs | f.Rt) & 1)) i.op = ordered('casp', f.L, f.o0); break
    case 'exclusive': {
      const name = (f.L ? 'ld' : 'st')
      const order = f.o0 ? (f.L ? 'a' : 'l') : ''
      const suffix = ['b', 'h', '', ''][f.size]
      i.sf = f.size === 3; i.load = f.L === 1
      if (f.o2) { if (f.o0 && !f.o1) i.op = `${name}${order}r${suffix}` } else if (!f.o1) i.op = `${name}${order}xr${suffix}`
      else if (f.size > 1) i.op = `${name}${order}xp`
      break
    }
    case 'uimm': case 'simm': case 'regoff': {
      const name = MEMORY[f.size][f.opc]
      i.load = f.opc > 0; i.signed = f.opc > 1; i.sf = f.size === 3 || f.opc === 2
      if (known.kind === 'uimm') { i.op = name; i.imm = f.imm12 * 2 ** f.size } else if (known.kind === 'regoff') { if (f.option & 2) i.op = name; i.amount = f.S ? f.size : 0 } else {
        i.imm = signed(f.imm9, 9)
        i.mode = f.mode === 1 ? 'post' : f.mode === 3 ? 'pre' : 'offset'
        // Prefetches have no form with writeback, and none for user mode.
        if (name !== 'prfm' || !f.mode) i.op = name && (f.mode & 1 ? name : name === 'prfm' ? 'prfum' : name.replace('r', f.mode ? 'tr' : 'ur'))
      }
      break
    }
  }
  if (i.kind === 'fliteral') { if (f.opc < 3) i.op = 'ldr'; i.size = 2 + f.opc; i.load = true; i.imm = signed(f.imm19, 19) * 4 }
  if (i.kind === 'fpair' && f.opc < 3) {
    i.load = f.L === 1; i.size = 2 + f.opc
    i.op = (f.L ? 'ld' : 'st') + (f.mode ? 'p' : 'np')
    i.imm = signed(f.imm7, 7) * 2 ** i.size
    i.mode = f.mode === 1 ? 'post' : f.mode === 3 ? 'pre' : 'offset'
  }
  if (i.kind === 'fuimm' || i.kind === 'fsimm' || i.kind === 'fregoff') {
    const name = f.opc & 1 ? 'ldr' : 'str'
    i.load = (f.opc & 1) === 1
    // Bit 1 of opc makes a byte a quadword.
    i.size = f.opc & 2 ? 4 : f.size
    if (!(f.opc & 2 && f.size)) {
      if (i.kind === 'fuimm') { i.op = name; i.imm = f.imm12 * 2 ** i.size } else if (i.kind === 'fregoff') { if (f.option & 2) i.op = name; i.amount = f.S ? i.size : 0 } else if (f.mode !== 2) {
        i.imm = signed(f.imm9, 9)
        i.mode = f.mode === 1 ? 'post' : f.mode === 3 ? 'pre' : 'offset'
        i.op = f.mode ? name : name.replace('r', 'ur')
      }
    }
  }
  if (!i.op) i.kind = 'illegal'
  return i
}


const nameOf = (table: Record<string, number>, v: number) => Object.keys(table).find((k) => table[k] === v)
export function systemRegister(v: number): string {
  return nameOf(SYSTEM_REGISTERS, v) ?? `s${v >> 14}_${(v >> 11) & 7}_c${(v >> 7) & 15}_c${(v >> 3) & 15}_${v & 7}`
}
const constant = (v: bigint) => (v < 0x10000n ? `#${v}` : `#0x${v.toString(16)}`)
/** Whether movz or movn makes this constant, so that mov does not mean orr. */
export function movable(value: bigint, sf: boolean): { op: 'movz' | 'movn'; imm: number; hw: number } | null {
  const all = sf ? ones(64) : ones(32)
  for (const op of ['movz', 'movn'] as const) for (let hw = 0; hw < (sf ? 4 : 2); hw++) {
    const v = op === 'movz' ? value : value ^ all
    if ((v & ~(0xffffn << BigInt(16 * hw))) === 0n) return { op, imm: Number(v >> BigInt(16 * hw)), hw }
  }
  return null
}

export interface Text { mnemonic: string; operands: string }
/** Uses the aliases that ARM prefers, as other tools do: `cmp` rather than `subs xzr`. */
export function disassemble(i: Instr, address: number, symbol: (address: number) => string | undefined): Text {
  const { sf, rd, rn, rm, ra, imm, f } = i
  const X = (n: number, wide = sf) => regName(n, wide)
  /** A scalar register of the size that is loaded or stored. */
  const D = (n: number) => 'bhsdq'[i.size] + n
  const S = (n: number, wide = sf) => regName(n, wide, true)
  const out = (mnemonic: string, ...operands: string[]): Text => ({ mnemonic, operands: operands.filter(Boolean).join(', ') })
  const hexOf = (at: number) => `0x${(at < 0 ? BigInt.asUintN(64, BigInt(at)) : at).toString(16)}`
  const target = () => {
    const at = address + imm
    const name = symbol(at)
    return `${hexOf(at)}${name ? ` <${name}>` : ''}`
  }
  const size = sf ? 64 : 32
  const cond = CONDS[i.cond]
  const opposite = CONDS[i.cond ^ 1]
  switch (i.kind) {
    case 'vector': return out(i.form!.name, formText(i.form!, i.raw))
    case 'fliteral': return out(i.op, D(rd), target())
    case 'fpair': return out(i.op, D(rd), D(ra), ...memory(S(rn, true), imm, i.mode))
    case 'fuimm': case 'fsimm': return out(i.op, D(rd), ...memory(S(rn, true), imm, i.mode))
    case 'illegal': return out('.word', `0x${i.raw.toString(16).padStart(8, '0')}`)
    case 'udf': case 'svc': case 'brk': case 'hlt': return out(i.op, constant(BigInt(imm)))
    case 'adr': return out(i.op, X(rd), f.op ? hexOf(Math.floor(address / 4096) * 4096 + imm) : target())
    case 'addimm': {
      if (i.op === 'add' && !imm && !f.sh && (rd === 31 || rn === 31)) return out('mov', S(rd), S(rn))
      const last = [`#${f.imm12}`, f.sh ? 'lsl #12' : '']
      if (f.S && rd === 31) return out(f.op ? 'cmp' : 'cmn', S(rn), ...last)
      return out(i.op, f.S ? X(rd) : S(rd), S(rn), ...last)
    }
    case 'logimm':
      if (i.op === 'ands' && rd === 31) return out('tst', X(rn), constant(i.value))
      if (i.op === 'orr' && rn === 31 && (rd === 31 || !movable(i.value, sf))) return out('mov', S(rd), constant(i.value))
      return out(i.op, i.op === 'ands' ? X(rd) : S(rd), X(rn), constant(i.value))
    case 'movw': {
      const zero = !f.imm16 && f.hw
      if (i.op === 'movz' && !zero) return out('mov', X(rd), constant(i.value))
      if (i.op === 'movn' && !zero && (sf || f.imm16 !== 0xffff)) return out('mov', X(rd), `#${BigInt.asIntN(size, ~i.value)}`)
      return out(i.op, X(rd), `#${f.imm16}`, f.hw ? `lsl #${i.amount}` : '')
    }
    case 'bitfield': {
      const { immr, imms } = f
      const inserts = imms < immr
      const [lsb, width] = inserts ? [size - immr, imms + 1] : [immr, imms - immr + 1]
      if (i.op === 'bfm') return inserts ? (rn === 31 ? out('bfc', X(rd), `#${lsb}`, `#${width}`) : out('bfi', X(rd), X(rn), `#${lsb}`, `#${width}`)) : out('bfxil', X(rd), X(rn), `#${lsb}`, `#${width}`)
      const s = i.op === 'sbfm'
      if (!s && imms !== size - 1 && imms + 1 === immr) return out('lsl', X(rd), X(rn), `#${lsb}`)
      const extend = !immr && (s || !sf) ? ({ 7: 'xtb', 15: 'xth', 31: s && sf ? 'xtw' : '' } as Record<number, string>)[imms] : ''
      if (extend) return out((s ? 's' : 'u') + extend, X(rd), X(rn, false))
      if (imms === size - 1) return out(s ? 'asr' : 'lsr', X(rd), X(rn), `#${immr}`)
      return out((s ? 'sbf' : 'ubf') + (inserts ? 'iz' : 'x'), X(rd), X(rn), `#${lsb}`, `#${width}`)
    }
    case 'extr': return rn === rm ? out('ror', X(rd), X(rn), `#${imm}`) : out('extr', X(rd), X(rn), X(rm), `#${imm}`)
    case 'b': return out(i.op, target())
    case 'bcond': return out(`b.${cond}`, target())
    case 'cbz': return out(i.op, X(rd), target())
    case 'tbz': return out(i.op, X(rd), `#${i.amount}`, target())
    case 'hint': return out(i.op, i.op === 'hint' ? `#${imm}` : '')
    case 'barrier': return out(i.op, imm === 15 && i.op !== 'dmb' && i.op !== 'dsb' ? '' : i.op === 'isb' || i.op === 'clrex' ? `#${imm}` : nameOf(BARRIERS, imm) ?? `#${imm}`)
    case 'sysreg': return i.op === 'mrs' ? out('mrs', X(rd), systemRegister(imm)) : out('msr', systemRegister(imm), X(rd))
    case 'pstate': return out('msr', Object.keys(STATE_FIELDS).find((k) => STATE_FIELDS[k][0] === f.op1 && STATE_FIELDS[k][1] === f.op2)!, `#${imm}`)
    case 'eret': return out('eret')
    case 'br': return out(i.op, i.op === 'ret' && rn === 30 ? '' : X(rn))
    case 'logreg': {
      const last = [X(rm), i.shift || i.amount ? `${SHIFTS[i.shift]} #${i.amount}` : '']
      if (i.op === 'orr' && rn === 31 && !last[1]) return out('mov', X(rd), X(rm))
      if (i.op === 'orn' && rn === 31) return out('mvn', X(rd), ...last)
      if (i.op === 'ands' && rd === 31) return out('tst', X(rn), ...last)
      return out(i.op, X(rd), X(rn), ...last)
    }
    case 'addreg': {
      const last = [X(rm), i.shift || i.amount ? `${SHIFTS[i.shift]} #${i.amount}` : '']
      if (f.S && rd === 31) return out(f.op ? 'cmp' : 'cmn', X(rn), ...last)
      if (f.op && rn === 31) return out(f.S ? 'negs' : 'neg', X(rd), ...last)
      return out(i.op, X(rd), X(rn), ...last)
    }
    case 'addext': {
      // With the stack pointer, an extension that changes nothing is written as a shift.
      const plain = f.option === (sf ? 3 : 2) && (rn === 31 || (rd === 31 && !f.S))
      const how = plain ? (i.amount ? `lsl #${i.amount}` : '') : `${EXTENDS[f.option]}${i.amount ? ` #${i.amount}` : ''}`
      const last = [X(rm, sf && (f.option & 3) === 3), how]
      if (f.S && rd === 31) return out(f.op ? 'cmp' : 'cmn', S(rn), ...last)
      return out(i.op, f.S ? X(rd) : S(rd), S(rn), ...last)
    }
    case 'adc': return f.op && rn === 31 ? out(f.S ? 'ngcs' : 'ngc', X(rd), X(rm)) : out(i.op, X(rd), X(rn), X(rm))
    case 'ccmpreg': return out(i.op, X(rn), X(rm), `#${f.nzcv}`, cond)
    case 'ccmpimm': return out(i.op, X(rn), `#${imm}`, `#${f.nzcv}`, cond)
    case 'csel': {
      if (i.op !== 'csel' && rn === rm && i.cond < 14) {
        if (i.op === 'csneg') return out('cneg', X(rd), X(rn), opposite)
        if (rn === 31) return out(i.op === 'csinc' ? 'cset' : 'csetm', X(rd), opposite)
        return out(i.op === 'csinc' ? 'cinc' : 'cinv', X(rd), X(rn), opposite)
      }
      return out(i.op, X(rd), X(rn), X(rm), cond)
    }
    case 'dp2': return out(i.op.replace(/^(...)v$/, '$1').replace(/^(udi|sdi)$/, '$1v'), X(rd, sf && !i.op.startsWith('crc')), X(rn, sf && !i.op.startsWith('crc')), X(rm))
    case 'dp1': return out(i.op, X(rd), X(rn))
    case 'dp3': {
      if (/h$/.test(i.op)) return out(i.op, X(rd), X(rn), X(rm))
      const long = i.op.endsWith('l')
      const short = ra !== 31 ? '' : long ? `${i.op[0]}m${f.o0 ? 'neg' : 'ul'}l` : f.o0 ? 'mneg' : 'mul'
      return out(short || i.op, X(rd), X(rn, sf && !long), X(rm, sf && !long), short ? '' : X(ra))
    }
    case 'literal': return out(i.op, i.op === 'prfm' ? prefetch(rd) : X(rd), target())
    case 'pair': return out(i.op, X(rd), X(ra), ...memory(S(rn, true), imm, i.mode))
    case 'atomic':
      if (rd === 31 && !f.A && !f.o3) return out(i.op.replace('ld', 'st'), X(f.Rs), `[${S(rn, true)}]`)
      return out(i.op, X(f.Rs), X(rd), `[${S(rn, true)}]`)
    case 'cas': return out(i.op, X(f.Rs), X(rd), `[${S(rn, true)}]`)
    case 'casp': return out(i.op, X(f.Rs), X(f.Rs + 1), X(rd), X(rd + 1), `[${S(rn, true)}]`)
    case 'exclusive': {
      const status = !i.load && !f.o2 ? X(f.Rs, false) : ''
      return out(i.op, status, X(rd), f.o1 ? X(ra) : '', `[${S(rn, true)}]`)
    }
    case 'regoff': case 'fregoff': {
      const wide = (f.option & 1) === 1
      const how = f.option === 3 ? (f.S ? `lsl #${i.amount}` : '') : `${EXTENDS[f.option]}${f.S ? ` #${i.amount}` : ''}`
      return out(i.op, i.kind === 'fregoff' ? D(rd) : i.op === 'prfm' ? prefetch(rd) : X(rd), `[${[S(rn, true), X(rm, wide), how].filter(Boolean).join(', ')}]`)
    }
    default: return out(i.op, /^prf/.test(i.op) ? prefetch(rd) : X(rd), ...memory(S(rn, true), imm, i.mode))
  }
}
const prefetch = (n: number) => PREFETCHES[n] || `#${n}`
const memory = (base: string, imm: number, mode: Instr['mode']): string[] => (mode === 'post' ? [`[${base}]`, `#${imm}`] : [`[${base}${imm || mode === 'pre' ? `, #${imm}` : ''}]${mode === 'pre' ? '!' : ''}`])

export interface Field { name: string; bits: string; kind: 'reg' | 'imm' | 'ctl' | 'fixed' }
/** Splits an instruction into its named bit fields, highest first. */
export function fieldsOf(i: Instr): Field[] {
  const bits = i.raw.toString(2).padStart(32, '0')
  const layout = i.form ? FORM_LAYOUTS.get(i.form.layout) : LAYOUTS.find((l) => l.kind === i.kind)
  if (!layout) return [{ name: '', bits, kind: 'fixed' }]
  return layout.fields.map(({ name, width, low }) => ({ name, bits: bits.slice(32 - low - width, 32 - low), kind: !name ? 'fixed' : /^R/.test(name) ? 'reg' : /^(imm|b40|b5|nzcv|hw|scale|abc|defgh)/.test(name) ? 'imm' : 'ctl' }))
}
