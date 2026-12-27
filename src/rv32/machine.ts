import type { CoreMachine, MemWrite, StopReason } from '../arch'
import { hex } from '../core/bits'
import { DYNAMIC, ROUNDING, box, calculate, formatDouble, formatSingle } from './float'
import { decode, isShort, type Instr } from './isa'

export const CODE_BASE = 0x00010000
export const CODE_SIZE = 0x00020000
export const RAM_BASE = 0x20000000
export const RAM_SIZE = 0x00010000
export const STACK_TOP = RAM_BASE + RAM_SIZE
/** ra at reset. Returning to it ends the program. */
export const RETURN_ADDRESS = 0xfffffffc

const HISTORY = 20000
const RA = 1, SP = 2, A0 = 10, A1 = 11, A2 = 12, A7 = 17
/** These around an ebreak make it a semihosting call, by convention. */
const SEMIHOST_BEFORE = 0x01f01013, SEMIHOST_AFTER = 0x40705013

class Fault extends Error {}

export interface Image { /** Whether the CPU needs the C extension for it. */ compressed: boolean; code: Uint8Array; data: Uint8Array; entry: number }

interface Undo { pc: number; rd: number; old: number; oldFloat: bigint; fcsr: number; writes: MemWrite[]; outLen: number }
const NONE: MemWrite[] = []

/** The high 32 bits of the product of two unsigned numbers. */
function mulhu(a: number, b: number): number {
  const al = a & 0xffff, ah = a >>> 16, bl = b & 0xffff, bh = b >>> 16
  const mid = ah * bl + ((al * bl) >>> 16)
  const low = al * bh + (mid % 65536)
  return (ah * bh + Math.floor(mid / 65536) + Math.floor(low / 65536)) >>> 0
}

/** An RV32IM hart with F, D, C, Zba, Zbb, Zbs and Zicond that runs one program, without privileged state. */
export class Machine implements CoreMachine {
  /** x0-x31. x0 stays 0. */
  readonly r = new Uint32Array(32)
  /** f0-f31, as bits. Single-precision numbers have ones in the upper half. */
  readonly f = new BigUint64Array(32)
  /** The rounding mode in bits 5 to 7, and the exception flags below. */
  fcsr = 0
  pc = 0
  readonly code = new Uint8Array(CODE_SIZE)
  readonly ram = new Uint8Array(RAM_SIZE)
  codeLength = 0
  /** Whether it has the C extension. */
  compressed = false
  output = ''
  executed = 0
  stopped: StopReason | null = null
  lastWrites: MemWrite[] = NONE

  private next = 0
  private cache: (Instr | undefined)[] = []
  private readonly history: Undo[] = new Array(HISTORY)
  private depth = 0
  private writes: MemWrite[] = NONE

  get sp(): number { return this.r[SP] }
  get canUndo(): boolean { return this.depth > 0 }

  load(image: Image): void {
    this.code.fill(0)
    this.code.set(image.code)
    this.codeLength = image.code.length
    this.compressed = image.compressed
    this.ram.fill(0)
    this.ram.set(image.data)
    this.cache = []
    this.r.fill(0)
    this.f.fill(0n)
    this.fcsr = 0
    this.r[RA] = RETURN_ADDRESS
    this.r[SP] = STACK_TOP
    this.pc = image.entry
    this.output = ''
    this.executed = 0
    this.stopped = null
    this.lastWrites = NONE
    this.depth = 0
  }

  /** The instruction at an address; null when it cannot be fetched. */
  instructionAt(address: number): Instr | null {
    try { return this.fetch(address) } catch { return null }
  }

  step(): boolean {
    if (this.stopped && this.stopped.kind !== 'breakpoint') return false
    this.stopped = null
    const { pc } = this
    this.writes = NONE
    try {
      const i = this.fetch(pc)
      this.next = (pc + i.size) >>> 0
      const undo = { pc, rd: i.rd, old: this.r[i.rd], oldFloat: this.f[i.rd], fcsr: this.fcsr, writes: NONE, outLen: this.output.length }
      this.execute(i, pc)
      this.r[0] = 0
      undo.writes = this.lastWrites = this.writes
      this.history[this.executed % HISTORY] = undo
      this.executed++
      this.depth = Math.min(this.depth + 1, HISTORY)
      this.pc = this.next
      const halt = this.stopped as StopReason | null
      if (!halt && this.next === pc) this.stopped = { kind: 'loop', message: 'Reached a jump to itself (idle loop).' }
      if (!halt && this.next === RETURN_ADDRESS) this.stopped = { kind: 'exit', message: `Program returned. a0 = ${this.r[A0] | 0}` }
    } catch (e) {
      if (!(e instanceof Fault)) throw e
      // Every check comes before the first change, so a faulting instruction has done nothing.
      this.lastWrites = NONE
      this.stopped = { kind: 'fault', message: `${e.message} (at 0x${hex(pc)})` }
    }
    return this.stopped === null
  }

  undo(): boolean {
    if (!this.canUndo) return false
    this.executed--
    this.depth--
    const u = this.history[this.executed % HISTORY]
    this.pc = u.pc
    if (u.rd) this.r[u.rd] = u.old
    this.f[u.rd] = u.oldFloat
    this.fcsr = u.fcsr
    for (let k = u.writes.length - 1; k >= 0; k--) this.ram.set(u.writes[k].old, u.writes[k].address - RAM_BASE)
    this.output = this.output.slice(0, u.outLen)
    this.lastWrites = NONE
    this.stopped = null
    return true
  }

  // ---- memory -------------------------------------------------------------

  peek(address: number): number | null {
    const a = address >>> 0
    if (a >= RAM_BASE && a < STACK_TOP) return this.ram[a - RAM_BASE]
    if (a >= CODE_BASE && a < CODE_BASE + CODE_SIZE) return this.code[a - CODE_BASE]
    return null
  }

  private aligned(address: number, size: number, what: string): void {
    if (address % size) throw new Fault(`${what} address misaligned: 0x${hex(address)} is not a multiple of ${size}`)
  }

  private read(address: number, size: number): number {
    this.aligned(address, size, 'Load')
    let v = 0
    for (let k = size - 1; k >= 0; k--) {
      const b = this.peek(address + k)
      if (b === null) throw new Fault(`Load access fault: nothing is mapped at 0x${hex(address)}`)
      v = (v << 8) | b
    }
    return v >>> 0
  }

  /** Of 8 bytes, the upper four come from `high`. */
  private write(address: number, size: number, value: number, high = 0): void {
    this.aligned(address, size, 'Store')
    if (address < RAM_BASE || address + size > STACK_TOP) {
      const code = address >= CODE_BASE && address < CODE_BASE + CODE_SIZE
      throw new Fault(`Store access fault: ${code ? `0x${hex(address)} is in the program, which is read-only` : `nothing is mapped at 0x${hex(address)}`}`)
    }
    const o = address - RAM_BASE
    this.writes = [{ address, old: this.ram.slice(o, o + size) }]
    for (let k = 0; k < size; k++) this.ram[o + k] = (k < 4 ? value : high) >>> (8 * (k & 3))
  }

  private fetch(pc: number): Instr {
    const o = pc - CODE_BASE
    const cached = this.cache[o >>> 1]
    if (cached && o >= 0 && o < CODE_SIZE) return cached
    if (o >= this.codeLength && o < CODE_SIZE) throw new Fault('Execution ran past the end of the program. End with an exit ecall (a7 = 10), or return with ret')
    // Data can be executed, but it can also change, so only code is cached.
    let raw = 0
    // The lowest two bits tell whether two more bytes belong to it.
    const size = this.compressed && isShort(this.peek(pc) ?? 3) ? 2 : 4
    for (let k = size - 1; k >= 0; k--) {
      const b = this.peek(pc + k)
      if (b === null) throw new Fault(`Instruction access fault: nothing is mapped at 0x${hex(pc)}`)
      raw = (raw << 8) | b
    }
    const i: Instr = size === 4 && isShort(raw) ? { op: 'illegal', format: 'illegal', rd: 0, rs1: 0, rs2: 0, imm: 0, raw: raw >>> 0, size } : decode(raw)
    if (o >= 0 && o < CODE_SIZE) this.cache[o >>> 1] = i
    return i
  }

  // ---- execution ----------------------------------------------------------

  /** Whether a conditional branch would jump now. */
  taken(i: Instr): boolean {
    const a = this.r[i.rs1], b = this.r[i.rs2]
    switch (i.op) {
      case 'beq': return a === b
      case 'bne': return a !== b
      case 'blt': return (a | 0) < (b | 0)
      case 'bge': return (a | 0) >= (b | 0)
      case 'bltu': return a < b
      default: return a >= b
    }
  }

  private jump(target: number): void {
    if (target & 3 && !this.compressed) throw new Fault(`Instruction address misaligned: 0x${hex(target)} is not a multiple of 4, and the program does not use the C extension`)
    this.next = target >>> 0
  }

  private execute(i: Instr, pc: number): void {
    const { r } = this
    const a = r[i.rs1], b = r[i.rs2], { imm, rd } = i
    // Assigning to a Uint32Array keeps the low 32 bits.
    switch (i.op) {
      case 'lui': r[rd] = imm; return
      case 'auipc': r[rd] = pc + imm; return
      case 'jal': this.jump(pc + imm); r[rd] = pc + i.size; return
      case 'jalr': this.jump((a + imm) & ~1); r[rd] = pc + i.size; return
      case 'beq': case 'bne': case 'blt': case 'bge': case 'bltu': case 'bgeu': if (this.taken(i)) this.jump(pc + imm); return
      case 'lb': r[rd] = (this.read((a + imm) >>> 0, 1) << 24) >> 24; return
      case 'lh': r[rd] = (this.read((a + imm) >>> 0, 2) << 16) >> 16; return
      case 'lw': r[rd] = this.read((a + imm) >>> 0, 4); return
      case 'lbu': r[rd] = this.read((a + imm) >>> 0, 1); return
      case 'lhu': r[rd] = this.read((a + imm) >>> 0, 2); return
      case 'sb': this.write((a + imm) >>> 0, 1, b); return
      case 'sh': this.write((a + imm) >>> 0, 2, b); return
      case 'sw': this.write((a + imm) >>> 0, 4, b); return
      case 'addi': r[rd] = a + imm; return
      case 'slti': r[rd] = (a | 0) < imm ? 1 : 0; return
      case 'sltiu': r[rd] = a < imm >>> 0 ? 1 : 0; return
      case 'xori': r[rd] = a ^ imm; return
      case 'ori': r[rd] = a | imm; return
      case 'andi': r[rd] = a & imm; return
      case 'slli': r[rd] = a << imm; return
      case 'srli': r[rd] = a >>> imm; return
      case 'srai': r[rd] = (a | 0) >> imm; return
      case 'add': r[rd] = a + b; return
      case 'sub': r[rd] = a - b; return
      case 'sll': r[rd] = a << (b & 31); return
      case 'slt': r[rd] = (a | 0) < (b | 0) ? 1 : 0; return
      case 'sltu': r[rd] = a < b ? 1 : 0; return
      case 'xor': r[rd] = a ^ b; return
      case 'srl': r[rd] = a >>> (b & 31); return
      case 'sra': r[rd] = (a | 0) >> (b & 31); return
      case 'or': r[rd] = a | b; return
      case 'and': r[rd] = a & b; return
      case 'mul': r[rd] = Math.imul(a, b); return
      case 'mulh': r[rd] = mulhu(a, b) - (a >>> 31 ? b : 0) - (b >>> 31 ? a : 0); return
      case 'mulhsu': r[rd] = mulhu(a, b) - (a >>> 31 ? b : 0); return
      case 'mulhu': r[rd] = mulhu(a, b); return
      // Dividing by zero does not fault: the quotient is all ones, and the remainder is the dividend.
      case 'div': r[rd] = b ? Math.trunc((a | 0) / (b | 0)) : -1; return
      case 'divu': r[rd] = b ? Math.floor(a / b) : -1; return
      case 'rem': r[rd] = b ? (a | 0) % (b | 0) : a; return
      case 'remu': r[rd] = b ? a % b : a; return
      case 'sh1add': r[rd] = (a << 1) + b; return
      case 'sh2add': r[rd] = (a << 2) + b; return
      case 'sh3add': r[rd] = (a << 3) + b; return
      case 'andn': r[rd] = a & ~b; return
      case 'orn': r[rd] = a | ~b; return
      case 'xnor': r[rd] = ~(a ^ b); return
      case 'min': r[rd] = Math.min(a | 0, b | 0); return
      case 'minu': r[rd] = Math.min(a, b); return
      case 'max': r[rd] = Math.max(a | 0, b | 0); return
      case 'maxu': r[rd] = Math.max(a, b); return
      // A shift by 32 is one by 0, which is right for rotating by 0.
      case 'rol': r[rd] = (a << (b & 31)) | (a >>> (-b & 31)); return
      case 'ror': r[rd] = (a >>> (b & 31)) | (a << (-b & 31)); return
      case 'rori': r[rd] = (a >>> imm) | (a << (-imm & 31)); return
      case 'clz': r[rd] = Math.clz32(a); return
      case 'ctz': r[rd] = a ? 31 - Math.clz32(a & -a) : 32; return
      case 'cpop': { let n = 0; for (let v = a; v; v = (v & (v - 1)) >>> 0) n++; r[rd] = n; return }
      case 'sext.b': r[rd] = (a << 24) >> 24; return
      case 'sext.h': r[rd] = (a << 16) >> 16; return
      case 'zext.h': r[rd] = a & 0xffff; return
      case 'rev8': r[rd] = (a << 24) | ((a & 0xff00) << 8) | ((a >>> 8) & 0xff00) | (a >>> 24); return
      case 'orc.b': { let v = 0; for (let k = 0; k < 32; k += 8) if ((a >>> k) & 0xff) v |= 0xff << k; r[rd] = v; return }
      case 'bset': r[rd] = a | (1 << (b & 31)); return
      case 'bseti': r[rd] = a | (1 << imm); return
      case 'bclr': r[rd] = a & ~(1 << (b & 31)); return
      case 'bclri': r[rd] = a & ~(1 << imm); return
      case 'binv': r[rd] = a ^ (1 << (b & 31)); return
      case 'binvi': r[rd] = a ^ (1 << imm); return
      case 'bext': r[rd] = (a >>> (b & 31)) & 1; return
      case 'bexti': r[rd] = (a >>> imm) & 1; return
      case 'czero.eqz': r[rd] = b ? a : 0; return
      case 'czero.nez': r[rd] = b ? 0 : a; return
      case 'fence': return
      case 'flw': this.f[rd] = box(this.read((a + imm) >>> 0, 4)); return
      case 'fsw': this.write((a + imm) >>> 0, 4, Number(this.f[i.rs2] & 0xffffffffn)); return
      case 'fld': {
        const at = (a + imm) >>> 0
        this.aligned(at, 8, 'Load')
        const low = this.read(at, 4)
        this.f[rd] = (BigInt(this.read(at + 4, 4)) << 32n) | BigInt(low)
        return
      }
      case 'fsd': { const v = this.f[i.rs2]; this.write((a + imm) >>> 0, 8, Number(v & 0xffffffffn), Number(v >> 32n)); return }
      case 'csrrw': case 'csrrs': case 'csrrc': case 'csrrwi': case 'csrrsi': case 'csrrci': this.control(i); return
      case 'ecall': this.service(); return
      case 'ebreak':
        if (i.size === 4 && this.word(pc - 4) === SEMIHOST_BEFORE && this.word(pc + 4) === SEMIHOST_AFTER) this.semihost()
        else this.stopped = { kind: 'breakpoint', message: 'Hit ebreak.' }
        return
      default: if (i.floats) { this.float(i); return } throw new Fault(`Illegal instruction 0x${hex(i.raw, 2 * i.size)}`)
    }
  }

  private float(i: Instr): void {
    const { f, r } = this
    const rounding = i.rm === DYNAMIC ? this.fcsr >> 5 : i.rm ?? 0
    if (rounding >= ROUNDING.length) throw new Fault(`Illegal instruction 0x${hex(i.raw)}: it rounds with the mode in frm, and ${rounding} is not a mode`)
    const { value, flags } = calculate(i.op, i.floats!.includes('1') ? f[i.rs1] : BigInt(r[i.rs1]), f[i.rs2], f[i.rs3 ?? 0], rounding)
    if (i.floats!.includes('d')) f[i.rd] = value; else r[i.rd] = Number(value)
    this.fcsr |= flags
  }

  /** Control and status registers. There are only those for floating point: fcsr, and frm and fflags, which are parts of it. */
  private control(i: Instr): void {
    const { op, imm: csr } = i
    if (csr < 1 || csr > 3) throw new Fault(`Illegal instruction 0x${hex(i.raw)}: the simulator has no control and status register 0x${hex(csr, 3)}, only fflags, frm and fcsr`)
    const [shift, mask] = csr === 2 ? [5, 7] : [0, csr === 1 ? 31 : 255]
    const old = (this.fcsr >> shift) & mask
    const v = i.format === 'csrImm' ? i.rs1 : this.r[i.rs1]
    const next = /^csrrw/.test(op) ? v : /^csrrs/.test(op) ? old | v : old & ~v
    this.fcsr = (this.fcsr & ~(mask << shift)) | ((next & mask) << shift)
    this.r[i.rd] = old
  }

  private word(address: number): number {
    let v = 0
    for (let k = 3; k >= 0; k--) v = (v << 8) | (this.peek(address + k) ?? 0)
    return v >>> 0
  }

  private text(address: number): string {
    const bytes: number[] = []
    for (let a = address; bytes.length < 65536; a++) {
      const b = this.read(a >>> 0, 1)
      if (!b) break
      bytes.push(b)
    }
    return new TextDecoder().decode(new Uint8Array(bytes))
  }

  /** The services have the numbers that the RARS simulator uses. 64 and 93 are also those of Linux. */
  private service(): void {
    const a0 = this.r[A0]
    const n = this.r[A7]
    switch (n) {
      case 1: this.output += String(a0 | 0); return
      case 2: this.output += formatSingle(this.f[A0]); return
      case 3: this.output += formatDouble(this.f[A0]); return
      case 4: this.output += this.text(a0); return
      case 10: this.stopped = { kind: 'exit', message: 'Program exited.' }; return
      case 11: this.output += String.fromCharCode(a0 & 0xff); return
      case 34: this.output += `0x${hex(a0)}`; return
      case 35: this.output += `0b${a0.toString(2).padStart(32, '0')}`; return
      case 36: this.output += String(a0); return
      case 64: {
        const length = this.r[A2]
        if (a0 !== 1 && a0 !== 2) throw new Fault(`write (a7 = 64) needs a0 = 1, the output, but a0 is ${a0 | 0}`)
        if (length > RAM_SIZE) throw new Fault(`write (a7 = 64) got a length of ${length} in a2, more than there is memory`)
        this.output += new TextDecoder().decode(Uint8Array.from({ length }, (_, k) => this.read((this.r[A1] + k) >>> 0, 1)))
        return
      }
      case 93: this.stopped = { kind: 'exit', message: `Program exited with code ${a0 | 0}.` }; return
      default: throw new Fault(`a7 = ${n | 0} is not a simulator service (1 integer, 2 float, 3 double, 4 string, 10 exit, 11 character, 34 hex, 35 binary, 36 unsigned, 64 write, 93 exit with code)`)
    }
  }

  private semihost(): void {
    const [op, arg] = [this.r[A0], this.r[A1]]
    switch (op) {
      case 0x03: this.output += String.fromCharCode(this.read(arg, 1)); return
      case 0x04: this.output += this.text(arg); return
      case 0x18: case 0x20: this.stopped = { kind: 'exit', message: 'Program exited (semihosting).' }; return
      default: throw new Fault(`Semihosting operation 0x${hex(op, 2)} is not supported`)
    }
  }
}
