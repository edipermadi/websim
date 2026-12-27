import type { CoreMachine, MemWrite, StopReason } from '../arch'
import { hex } from '../core/bits'
import { Uart, UART_STATE } from '../core/uart'
import { formatFloat } from '../core/vfp'
import { ATOMICS, decode, systemRegister, type Instr } from './isa'
import { LIBC_CODE, LIBC_CODE_SIZE, LIBC_RAM_SIZE, libcAddress, libcImage, libcName } from './libc'
import { VectorUnit, type Host } from './vector-unit'

export const CODE_BASE = 0x00400000
export const CODE_SIZE = 0x00020000
export const RAM_BASE = 0x20000000
export const RAM_SIZE = 0x00010000
export const STACK_TOP = RAM_BASE + RAM_SIZE
/** x30 at reset. Returning to it ends the program. */
export const RETURN_ADDRESS = 0xfffffffc

const HISTORY = 20000
const SP = 31, LR = 30
const NZCV = 0xda10, TPIDR = 0xde82, TPIDRRO = 0xde83, FPCR = 0xda20, FPSR = 0xda21, DCZID = 0xd807
const M32 = 0xffffffffn, M64 = 0xffffffffffffffffn

class Fault extends Error {}
/** Stops an instruction that needs input which has not arrived. It runs again later. */
class NeedsInput extends Error {}

export interface Image {
  code: Uint8Array
  data: Uint8Array
  entry: number
  /** Calls the C library, which then gets loaded too. */
  libc: boolean
}
interface Undo { pc: number; nzcv: number; thread: bigint; monitor: Monitor | null; writes: MemWrite[]; outLen: number; vectors: BigUint64Array | null; uart: Uint32Array | null }
/** What the last exclusive load has reserved. */
interface Monitor { address: number; size: number }
const NONE: MemWrite[] = []

/** 64-bit values as hexadecimal. */
export const hex64 = (v: bigint | number): string => BigInt.asUintN(64, BigInt(v)).toString(16).padStart(16, '0')
/** Short addresses are shown with 8 digits, as elsewhere on the page. */
const at = (v: bigint) => `0x${v <= M32 ? hex(Number(v)) : hex64(v)}`

function crc(acc: number, value: bigint, bytes: number, polynomial: number): number {
  for (let k = 0; k < bytes; k++) {
    acc ^= Number((value >> BigInt(8 * k)) & 0xffn)
    for (let b = 0; b < 8; b++) acc = acc & 1 ? (acc >>> 1) ^ polynomial : acc >>> 1
  }
  return acc >>> 0
}

/** One ARMv8-A core that runs a program in user mode, AArch64 state. */
export class Machine implements CoreMachine, Host {
  /** x0-x30, then sp. */
  readonly x = new BigUint64Array(32)
  /** The same as words, low half first. */
  readonly r = new Uint32Array(this.x.buffer)
  /** v0-v31, with fpcr and fpsr. */
  readonly vectors = new VectorUnit()
  pc = 0
  /** N, Z, C and V, from bit 3 to bit 0. */
  nzcv = 0
  private readonly allCode = new Uint8Array(CODE_SIZE + LIBC_CODE_SIZE)
  private readonly allRam = new Uint8Array(RAM_SIZE + LIBC_RAM_SIZE)
  /** Both are longer if the C library is loaded. Its code follows the program, and its data is above the stack. */
  code = this.allCode.subarray(0, CODE_SIZE)
  ram = this.allRam.subarray(0, RAM_SIZE)
  libc = false
  /** The instruction that called the C library, and the function it called. */
  libraryCall = { from: 0, to: 0 }
  codeLength = 0
  output = ''
  executed = 0
  stopped: StopReason | null = null
  lastWrites: MemWrite[] = NONE

  private next = 0
  /** The thread pointer, tpidr_el0. */
  private thread = 0n
  private monitor: Monitor | null = null
  private cache: (Instr | undefined)[] = []
  private readonly history: Undo[] = new Array(HISTORY)
  /** The registers before each instruction in the history. */
  private readonly saved = new BigUint64Array(32 * HISTORY)
  private depth = 0
  private writes: MemWrite[] = NONE
  private readonly uartState = new Uint32Array(UART_STATE)
  private readonly uart = new Uart(this.uartState)
  /** The state of the serial port before an instruction that changes it. */
  private savedUart: Uint32Array | null = null

  get sp(): number { return Number(this.x[SP]) }
  /** Where the program returns to. With the C library that is exit, as after the start code of a C program. */
  get returnAddress(): number { return this.libc ? libcAddress('exit')! : RETURN_ADDRESS }
  /** Whether an address is in the code of the C library. */
  inLibrary(address: number): boolean { return this.libc && address >= LIBC_CODE && address < CODE_BASE + this.code.length }
  get canUndo(): boolean { return this.depth > 0 }

  load(image: Image): void {
    this.libc = image.libc
    this.code = this.allCode.subarray(0, CODE_SIZE + (image.libc ? LIBC_CODE_SIZE : 0))
    this.ram = this.allRam.subarray(0, RAM_SIZE + (image.libc ? LIBC_RAM_SIZE : 0))
    this.code.fill(0)
    this.code.set(image.code)
    this.codeLength = image.code.length
    this.ram.fill(0)
    this.ram.set(image.data)
    if (image.libc) {
      const { code, data } = libcImage()
      this.code.set(code, LIBC_CODE - CODE_BASE)
      this.ram.set(data, RAM_SIZE)
    }
    this.uart.reset('virt')
    this.cache = []
    this.x.fill(0n)
    this.x[LR] = BigInt(this.returnAddress)
    this.x[SP] = BigInt(STACK_TOP)
    this.pc = image.entry
    this.nzcv = 0
    this.vectors.reset()
    this.thread = 0n
    this.monitor = null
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
    if (this.stopped && this.stopped.kind !== 'breakpoint' && this.stopped.kind !== 'input') return false
    this.stopped = null
    const { pc } = this
    this.writes = NONE
    this.savedUart = null
    const undo: Undo = { pc, nzcv: this.nzcv, thread: this.thread, monitor: this.monitor, writes: NONE, outLen: this.output.length, vectors: null, uart: null }
    const slot = this.executed % HISTORY
    try {
      const i = this.fetch(pc)
      this.next = pc + 4
      this.saved.set(this.x, 32 * slot)
      if (i.kind === 'vector' || i.kind[0] === 'f' || i.kind === 'sysreg') undo.vectors = this.vectors.save()
      this.execute(i, pc)
      undo.writes = this.lastWrites = this.writes
      undo.uart = this.savedUart
      if (this.libc && this.inLibrary(this.next) && !this.inLibrary(pc)) this.libraryCall = { from: pc, to: this.next }
      this.history[slot] = undo
      this.executed++
      this.depth = Math.min(this.depth + 1, HISTORY)
      this.pc = this.next
      const halt = this.stopped as StopReason | null
      if (!halt && this.next === pc) this.stopped = { kind: 'loop', message: 'Reached a branch to itself (idle loop).' }
      if (!halt && this.next === RETURN_ADDRESS) this.stopped = { kind: 'exit', message: `Program returned. x0 = ${BigInt.asIntN(64, this.x[0])}` }
    } catch (e) {
      if (e instanceof NeedsInput) {
        this.lastWrites = NONE
        this.stopped = { kind: 'input', message: 'Waiting for input.' }
        return false
      }
      if (!(e instanceof Fault)) throw e
      // Every check comes before the first change, except that a service may have read input.
      if (this.savedUart) { this.uartState.set(this.savedUart); this.output = this.output.slice(0, undo.outLen) }
      this.lastWrites = NONE
      this.stopped = { kind: 'fault', message: `${e.message} (at ${at(BigInt(pc))}${this.inLibrary(pc) ? `, in ${libcName(this.libraryCall.to) ?? 'the C library'}` : ''})` }
    }
    return this.stopped === null
  }

  undo(): boolean {
    if (!this.canUndo) return false
    this.executed--
    this.depth--
    const slot = this.executed % HISTORY
    const u = this.history[slot]
    this.x.set(this.saved.subarray(32 * slot, 32 * slot + 32))
    this.pc = u.pc
    this.nzcv = u.nzcv
    if (u.vectors) this.vectors.restore(u.vectors)
    if (u.uart) this.uartState.set(u.uart)
    this.thread = u.thread
    this.monitor = u.monitor
    for (let k = u.writes.length - 1; k >= 0; k--) this.ram.set(u.writes[k].old, u.writes[k].address - RAM_BASE)
    this.output = this.output.slice(0, u.outLen)
    this.lastWrites = NONE
    this.stopped = null
    return true
  }

  // ---- memory -------------------------------------------------------------

  peek(address: number): number | null {
    if (address >= RAM_BASE && address < RAM_BASE + this.ram.length) return this.ram[address - RAM_BASE]
    if (address >= CODE_BASE && address < CODE_BASE + this.code.length) return this.code[address - CODE_BASE]
    return null
  }

  private read(address: bigint, size: number): bigint {
    const a = Number(address)
    if (this.uart.has(a)) {
      if (this.uart.takes(a)) this.keepUart()
      return BigInt(this.uart.read(a, Math.min(size, 4)))
    }
    let v = 0n
    for (let k = size - 1; k >= 0; k--) {
      const b = this.peek(a + k)
      if (b === null) throw new Fault(`Data abort: nothing is mapped at ${at(address)}`)
      v = (v << 8n) | BigInt(b)
    }
    return v
  }

  private write(address: bigint, size: number, value: bigint): void {
    const a = Number(address)
    if (this.uart.has(a)) {
      this.keepUart()
      this.output += this.uart.write(a, Number(value & M32))
      return
    }
    this.checkWrite(address, size)
    const o = a - RAM_BASE
    this.writes = [{ address: a, old: this.ram.slice(o, o + size) }]
    for (let k = 0; k < size; k++) this.ram[o + k] = Number((value >> BigInt(8 * k)) & 0xffn)
  }

  private checkWrite(address: bigint, size: number): void {
    const a = Number(address)
    if (a < RAM_BASE || a + size > RAM_BASE + this.ram.length) {
      const code = a >= CODE_BASE && a < CODE_BASE + this.code.length
      throw new Fault(`Data abort: ${code ? `${at(address)} is in the program, which is read-only` : `nothing is mapped at ${at(address)}`}`)
    }
  }

  /** Keeps the state of the serial port before it changes, for undo. */
  private keepUart(): void { this.savedUart ??= this.uartState.slice() }

  /** The base register of a memory access. */
  private base(n: number): bigint {
    const v = this.x[n]
    if (n === SP && v & 15n) throw new Fault(`Stack alignment fault: sp is ${at(v)}, but must be a multiple of 16 when it is used for memory access`)
    return v
  }

  private fetch(pc: number): Instr {
    const o = pc - CODE_BASE
    if (pc % 4) throw new Fault(`PC alignment fault: ${at(BigInt(pc))} is not a multiple of 4`)
    const cached = o >= 0 && o < this.code.length ? this.cache[o / 4] : undefined
    if (cached) return cached
    if (o >= this.codeLength && o < CODE_SIZE) throw new Fault('Execution ran past the end of the program. End with an exit call (mov x8, #93 and svc #0), or return with ret')
    if (this.peek(pc) === null) throw new Fault(`Instruction abort: nothing is mapped at ${at(BigInt(pc))}`)
    // Data can be executed, but it can also change, so only code is cached.
    const i = decode(this.word(pc))
    if (o >= 0 && o < this.code.length) this.cache[o / 4] = i
    return i
  }

  // ---- execution ----------------------------------------------------------

  /** Whether a condition holds now. */
  holds(cond: number): boolean {
    const n = (this.nzcv & 8) !== 0, z = (this.nzcv & 4) !== 0, c = (this.nzcv & 2) !== 0, v = (this.nzcv & 1) !== 0
    const yes = [z, c, n, v, c && !z, n === v, n === v && !z, true][cond >> 1]
    return cond & 1 && cond !== 15 ? !yes : yes
  }
  /** For instructions with a condition or test: whether it holds. Null for all others. */
  test(i: Instr): boolean | null {
    switch (i.kind) {
      case 'vector': return i.form!.shape === 'fcsel' || i.form!.shape === 'fccmp' ? this.holds(i.cond) : null
      case 'bcond': case 'csel': case 'ccmpreg': case 'ccmpimm': return this.holds(i.cond)
      case 'cbz': return (this.get(i.rd, i.sf) === 0n) === (i.op === 'cbz')
      case 'tbz': return ((this.get(i.rd, true) >> BigInt(i.amount)) & 1n) === (i.op === 'tbz' ? 0n : 1n)
      default: return null
    }
  }

  /** Register 31 reads as zero. */
  get(n: number, sf: boolean): bigint { return n === 31 ? 0n : sf ? this.x[n] : this.x[n] & M32 }
  /** Register 31 is the stack pointer. */
  private getSp(n: number, sf: boolean): bigint { return sf ? this.x[n] : this.x[n] & M32 }
  /** Writing a w register clears the upper half. */
  set(n: number, sf: boolean, v: bigint): void { if (n !== 31) this.x[n] = sf ? v : v & M32 }
  private setSp(n: number, sf: boolean, v: bigint): void { this.x[n] = sf ? v : v & M32 }

  private add(a: bigint, b: bigint, carry: bigint, sf: boolean, flags: boolean): bigint {
    const all = sf ? M64 : M32
    const top = sf ? 63n : 31n
    const sum = a + b + carry
    const v = sum & all
    if (flags) this.nzcv = (v >> top ? 8 : 0) | (v ? 0 : 4) | (sum > all ? 2 : 0) | (((a ^ v) & (b ^ v)) >> top ? 1 : 0)
    return v
  }
  private addOrSub(i: Instr, a: bigint, b: bigint): bigint {
    return i.f.op ? this.add(a, b ^ (i.sf ? M64 : M32), 1n, i.sf, i.f.S === 1) : this.add(a, b, 0n, i.sf, i.f.S === 1)
  }
  private shifted(v: bigint, type: number, amount: number, sf: boolean): bigint {
    const bits = sf ? 64 : 32
    const n = BigInt(amount)
    switch (type) {
      case 0: return BigInt.asUintN(bits, v << n)
      case 1: return v >> n
      case 2: return BigInt.asUintN(bits, BigInt.asIntN(bits, v) >> n)
      default: return BigInt.asUintN(bits, (v >> n) | (v << BigInt(bits - amount)))
    }
  }
  private extended(n: number, option: number, amount: number): bigint {
    const bits = 8 << (option & 3)
    const v = this.get(n, true)
    return BigInt.asUintN(64, (option & 4 ? BigInt.asIntN(bits, v) : BigInt.asUintN(bits, v)) << BigInt(amount))
  }

  private branch(target: bigint | number): void { this.next = Number(target) }

  private execute(i: Instr, pc: number): void {
    const { sf, rd, rn, rm, f } = i
    const bits = sf ? 64 : 32
    switch (i.kind) {
      case 'adr': this.set(rd, true, BigInt.asUintN(64, BigInt((f.op ? Math.floor(pc / 4096) * 4096 : pc) + i.imm))); return
      case 'addimm': { const v = this.addOrSub(i, this.getSp(rn, sf), BigInt(i.imm)); if (f.S) this.set(rd, sf, v); else this.setSp(rd, sf, v); return }
      case 'addreg': this.set(rd, sf, this.addOrSub(i, this.get(rn, sf), this.shifted(this.get(rm, sf), i.shift, i.amount, sf))); return
      case 'addext': { const v = this.addOrSub(i, this.getSp(rn, sf), this.extended(rm, f.option, i.amount) & (sf ? M64 : M32)); if (f.S) this.set(rd, sf, v); else this.setSp(rd, sf, v); return }
      case 'adc': { const b = this.get(rm, sf); this.set(rd, sf, this.add(this.get(rn, sf), f.op ? b ^ (sf ? M64 : M32) : b, BigInt((this.nzcv >> 1) & 1), sf, f.S === 1)); return }
      case 'logimm': case 'logreg': {
        const all = sf ? M64 : M32
        const a = this.get(rn, sf)
        let b = i.value
        if (i.kind === 'logreg') { b = this.shifted(this.get(rm, sf), i.shift, i.amount, sf); if (f.N) b ^= all }
        const v = f.opc === 1 ? a | b : f.opc === 2 ? a ^ b : a & b
        if (f.opc === 3) this.nzcv = (v >> BigInt(bits - 1) ? 8 : 0) | (v ? 0 : 4)
        if (i.kind === 'logimm' && f.opc !== 3) this.setSp(rd, sf, v); else this.set(rd, sf, v)
        return
      }
      case 'movw': this.set(rd, sf, i.op === 'movz' ? i.value : i.op === 'movn' ? BigInt.asUintN(bits, ~i.value) : (this.get(rd, sf) & ~(0xffffn << BigInt(i.amount))) | i.value); return
      case 'bitfield': {
        const inserts = f.imms < f.immr
        const width = BigInt(inserts ? f.imms + 1 : f.imms - f.immr + 1)
        const to = BigInt(inserts ? bits - f.immr : 0)
        const mask = (1n << width) - 1n
        const field = (this.get(rn, sf) >> BigInt(inserts ? 0 : f.immr)) & mask
        this.set(rd, sf, i.op === 'ubfm' ? field << to : i.op === 'sbfm' ? BigInt.asUintN(bits, BigInt.asIntN(Number(width), field) << to) : (this.get(rd, sf) & ~(mask << to)) | (field << to))
        return
      }
      case 'extr': this.set(rd, sf, BigInt.asUintN(bits, ((this.get(rn, sf) << BigInt(bits)) | this.get(rm, sf)) >> BigInt(i.imm))); return
      case 'csel': {
        if (this.holds(i.cond)) { this.set(rd, sf, this.get(rn, sf)); return }
        const v = this.get(rm, sf)
        this.set(rd, sf, BigInt.asUintN(bits, i.op === 'csinc' ? v + 1n : i.op === 'csinv' ? ~v : i.op === 'csneg' ? -v : v))
        return
      }
      case 'ccmpreg': case 'ccmpimm': {
        if (!this.holds(i.cond)) { this.nzcv = f.nzcv; return }
        const b = i.kind === 'ccmpimm' ? BigInt(i.imm) : this.get(rm, sf)
        this.add(this.get(rn, sf), f.op ? b ^ (sf ? M64 : M32) : b, f.op ? 1n : 0n, sf, true)
        return
      }
      case 'dp1': this.set(rd, sf, this.reversal(i.op, this.get(rn, sf), bits)); return
      case 'dp2': this.set(rd, sf, this.twoSources(i, bits)); return
      case 'dp3': this.set(rd, sf, this.multiply(i, bits)); return
      case 'b': if (f.op) this.x[LR] = BigInt(pc + 4); this.branch(pc + i.imm); return
      case 'bcond': case 'cbz': case 'tbz': if (this.test(i)) this.branch(pc + i.imm); return
      case 'br': { const to = this.get(rn, true); if (i.op === 'blr') this.x[LR] = BigInt(pc + 4); this.branch(to); return }
      case 'literal': if (i.op !== 'prfm') this.set(rd, sf, this.loaded(this.read(BigInt(pc + i.imm), 1 << i.size), i)); return
      case 'uimm': case 'simm': case 'regoff': {
        const start = this.base(rn)
        const moved = BigInt.asUintN(64, start + (i.kind === 'regoff' ? this.extended(rm, f.option, i.amount) : BigInt(i.imm)))
        if (/^prf/.test(i.op)) return
        const address = i.mode === 'post' ? start : moved
        const v = i.load ? this.loaded(this.read(address, 1 << i.size), i) : 0n
        if (!i.load) this.write(address, 1 << i.size, this.get(rd, true))
        if (i.mode !== 'offset') this.x[rn] = moved
        if (i.load) this.set(rd, sf, v)
        return
      }
      case 'pair': {
        const start = this.base(rn)
        const moved = BigInt.asUintN(64, start + BigInt(i.imm))
        const address = i.mode === 'post' ? start : moved
        const size = 1 << i.size
        if (i.load) {
          const both = this.read(address, 2 * size)
          if (i.mode !== 'offset') this.x[rn] = moved
          this.set(rd, sf, this.loaded(BigInt.asUintN(8 * size, both), i))
          this.set(i.ra, sf, this.loaded(both >> BigInt(8 * size), i))
        } else {
          this.write(address, 2 * size, this.get(rd, sf) | (this.get(i.ra, sf) << BigInt(8 * size)))
          if (i.mode !== 'offset') this.x[rn] = moved
        }
        return
      }
      case 'exclusive': this.exclusive(i); return
      case 'atomic': this.atomic(i); return
      case 'cas': case 'casp': this.compareAndSwap(i); return
      case 'vector': {
        const form = i.form!
        if (form.shape === 'multi' || form.shape === 'single' || form.shape === 'replicate') this.structure(i)
        else this.vectors.execute(form, i.raw, this)
        return
      }
      case 'fliteral': this.vectors.write(rd, this.read(BigInt(pc + i.imm), 1 << i.size)); return
      case 'fuimm': case 'fsimm': case 'fregoff': case 'fpair': {
        const start = this.base(rn)
        const moved = BigInt.asUintN(64, start + (i.kind === 'fregoff' ? this.extended(rm, f.option, i.amount) : BigInt(i.imm)))
        const address = i.mode === 'post' ? start : moved
        const two = i.kind === 'fpair', bytes = 1 << i.size, width = 8 << i.size
        if (i.load) {
          const v = this.read(address, two ? 2 * bytes : bytes)
          this.vectors.write(rd, two ? BigInt.asUintN(width, v) : v)
          if (two) this.vectors.write(i.ra, v >> BigInt(width))
        } else this.write(address, two ? 2 * bytes : bytes, this.vectors.read(rd, width) | (two ? this.vectors.read(i.ra, width) << BigInt(width) : 0n))
        if (i.mode !== 'offset') this.x[rn] = moved
        return
      }
      case 'sysreg': {
        if (i.imm === NZCV) { if (f.L) this.set(rd, true, BigInt(this.nzcv) << 28n); else this.nzcv = Number((this.get(rd, true) >> 28n) & 15n) }
        else if (i.imm === TPIDR) { if (f.L) this.set(rd, true, this.thread); else this.thread = this.get(rd, true) }
        else if (i.imm === TPIDRRO && f.L) this.set(rd, true, 0n)
        // Clearing memory by cache lines (dc zva) is not allowed here; the C library asks.
        else if (i.imm === DCZID && f.L) this.set(rd, true, 16n)
        else if (i.imm === FPCR) { if (f.L) this.set(rd, true, BigInt(this.vectors.fpcr)); else this.vectors.writeControl(this.get(rd, true)) }
        else if (i.imm === FPSR) { if (f.L) this.set(rd, true, BigInt(this.vectors.fpsr)); else this.vectors.writeStatus(this.get(rd, true)) }
        else throw new Fault(`Undefined instruction: ${i.op} cannot use ${systemRegister(i.imm)} here. The simulator has nzcv, fpcr, fpsr and tpidr_el0`)
        return
      }
      case 'barrier': if (i.op === 'clrex') this.monitor = null; return
      // The library yields while it waits for the serial port.
      case 'hint': if (i.op === 'yield' && this.uart.empty && this.inLibrary(pc)) throw new NeedsInput(); return
      case 'svc': this.service(i.imm); return
      case 'brk': this.stopped = { kind: 'breakpoint', message: `Hit brk #${i.imm}.` }; return
      case 'hlt': if (i.imm === 0xf000) { this.semihost(); return } throw new Fault('Undefined instruction: hlt works only as a semihosting call, hlt #0xf000. To pause the program, use brk')
      default: throw new Fault(`Undefined instruction 0x${hex(i.raw)}`)
    }
  }

  private loaded(v: bigint, i: Instr): bigint { return i.signed ? BigInt.asUintN(i.sf ? 64 : 32, BigInt.asIntN(8 << i.size, v)) : v }

  private reversal(op: string, v: bigint, bits: number): bigint {
    if (op === 'clz' || op === 'cls') {
      // cls counts the bits below the sign that are equal to it.
      const x = op === 'clz' ? v : BigInt.asUintN(bits, v ^ BigInt.asUintN(bits, BigInt.asIntN(bits, v) >> 1n))
      return BigInt((op === 'clz' ? bits : bits - 1) - (x ? x.toString(2).length : 0))
    }
    // Reverses the pieces of a given size within each group.
    const [piece, group] = op === 'rbit' ? [1, bits] : [8, op === 'rev16' ? 16 : op === 'rev32' ? 32 : bits]
    let out = 0n
    for (let k = 0; k < bits; k += piece) out |= ((v >> BigInt(k)) & ((1n << BigInt(piece)) - 1n)) << BigInt(Math.floor(k / group) * group + group - piece - (k % group))
    return out
  }

  private twoSources(i: Instr, bits: number): bigint {
    const { sf, op } = i
    const b = this.get(i.rm, sf)
    if (op.startsWith('crc')) {
      const size = 1 << (i.f.opcode & 3)
      return BigInt(crc(Number(this.get(i.rn, false)), b, size, op.startsWith('crc32c') && op.length > 6 ? 0x82f63b78 : 0xedb88320))
    }
    const a = this.get(i.rn, sf)
    // Dividing by zero gives 0 and does not fault.
    if (op === 'udiv') return b ? a / b : 0n
    if (op === 'sdiv') return b ? BigInt.asUintN(bits, BigInt.asIntN(bits, a) / BigInt.asIntN(bits, b)) : 0n
    return this.shifted(a, i.f.opcode & 3, Number(b % BigInt(bits)), sf)
  }

  private multiply(i: Instr, bits: number): bigint {
    const { op, sf } = i
    const long = op.endsWith('l')
    const [a, b] = [i.rn, i.rm].map((n) => {
      const v = this.get(n, sf && !long)
      return op[0] === 's' ? BigInt.asIntN(long ? 32 : 64, v) : v
    })
    if (op.endsWith('h')) return BigInt.asUintN(64, (a * b) >> 64n)
    const c = this.get(i.ra, sf)
    return BigInt.asUintN(bits, i.f.o0 ? c - a * b : c + a * b)
  }

  private checkAligned(i: Instr, address: bigint, size: number): void {
    if (address % BigInt(size)) throw new Fault(`Alignment fault: ${i.op} needs an address that is a multiple of ${size}, but got ${at(address)}`)
  }

  /** ldadd and its relatives, and swp. */
  private atomic(i: Instr): void {
    const { f } = i
    const address = this.base(i.rn)
    const size = 1 << i.size, bits = 8 * size
    this.checkAligned(i, address, size)
    const old = this.read(address, size)
    const v = BigInt.asUintN(bits, this.get(f.Rs, true))
    const less = f.opc & 2 ? old < v : BigInt.asIntN(bits, old) < BigInt.asIntN(bits, v)
    const change = (): bigint => {
      switch (f.o3 ? 'swp' : ATOMICS[f.opc]) {
        case 'swp': return v
        case 'ldadd': return BigInt.asUintN(bits, old + v)
        case 'ldclr': return old & ~v
        case 'ldeor': return old ^ v
        case 'ldset': return old | v
        case 'ldsmax': case 'ldumax': return less ? v : old
        default: return less ? old : v
      }
    }
    this.write(address, size, change())
    this.set(i.rd, i.sf, old)
  }

  /** cas and casp. */
  private compareAndSwap(i: Instr): void {
    const { f, sf } = i
    const address = this.base(i.rn)
    const pair = i.kind === 'casp', one = 1 << i.size
    const size = pair ? 2 * one : one, half = BigInt(8 * one)
    this.checkAligned(i, address, size)
    const old = this.read(address, size)
    const from = (n: number) => BigInt.asUintN(8 * one, this.get(n, true)) | (pair ? BigInt.asUintN(8 * one, this.get(n + 1, true)) << half : 0n)
    // The memory must be writable even if nothing is stored.
    if (from(f.Rs) === old) this.write(address, size, from(i.rd)); else this.checkWrite(address, size)
    this.set(f.Rs, sf, BigInt.asUintN(8 * one, old))
    if (pair) this.set(f.Rs + 1, sf, old >> half)
  }

  private exclusive(i: Instr): void {
    const { f } = i
    const address = this.base(i.rn)
    const size = (1 << i.size) << f.o1
    this.checkAligned(i, address, size)
    const half = BigInt(8 << i.size)
    if (i.load) {
      const v = this.read(address, size)
      this.set(i.rd, i.sf, f.o1 ? BigInt.asUintN(Number(half), v) : v)
      if (f.o1) this.set(i.ra, i.sf, v >> half)
      if (!f.o2) this.monitor = { address: Number(address), size }
      return
    }
    const free = f.o2 === 1 || (this.monitor?.address === Number(address) && this.monitor.size === size)
    if (free) this.write(address, size, f.o1 ? this.get(i.rd, i.sf) | (this.get(i.ra, i.sf) << half) : this.get(i.rd, i.sf))
    if (!f.o2) { this.set(f.Rs, false, free ? 0n : 1n); this.monitor = null }
  }

  /** ld1 to ld4 and st1 to st4. */
  private structure(i: Instr): void {
    const form = i.form!
    const start = this.base(i.rn)
    const bytes = (this.vectors.places(form, i.raw).length * form.bits) / 8
    if (form.op[0] === 'l') this.vectors.load(form, i.raw, this.read(start, bytes))
    else this.write(start, bytes, this.vectors.store(form, i.raw))
    // Afterwards the address moves on by the size, or by a register.
    if (i.f.Rm !== undefined) this.x[i.rn] = BigInt.asUintN(64, start + (i.f.Rm === 31 ? BigInt(bytes) : this.x[i.f.Rm]))
  }

  private word(address: number): number {
    let v = 0
    for (let k = 3; k >= 0; k--) v = (v << 8) | (this.peek(address + k) ?? 0)
    return v >>> 0
  }

  private text(address: bigint): string {
    const bytes: number[] = []
    for (let a = address; bytes.length < 65536; a++) {
      const b = this.read(a, 1)
      if (!b) break
      bytes.push(Number(b))
    }
    return new TextDecoder().decode(new Uint8Array(bytes))
  }

  private service(n: number): void {
    const [x0, x1, x2] = this.x
    switch (n) {
      case 0: break
      case 1: this.output += String.fromCharCode(Number(x0 & 0xffn)); return
      case 2: this.output += String(BigInt.asIntN(64, x0)); return
      case 3: this.output += this.text(x0); return
      case 4: this.output += `0x${hex64(x0)}`; return
      case 5: this.output += formatFloat(this.vectors.singles[0], true); return
      case 6: this.output += formatFloat(this.vectors.doubles[0], false); return
      case 7: if (this.uart.empty) throw new NeedsInput(); this.x[0] = BigInt(this.typed()); return
      case 8: {
        if (x1 < 1n) throw new Fault('svc #8 needs the size of the buffer in x1')
        if (!this.uart.hasLine) throw new NeedsInput()
        const line = this.typedLine().slice(0, Number(x1 - 1n))
        this.write(x0, line.length + 1, line.reduce((v, b, k) => v | (BigInt(b) << BigInt(8 * k)), 0n))
        this.x[0] = BigInt(line.length)
        return
      }
      case 9: {
        if (!this.uart.hasLine) throw new NeedsInput()
        const digits = /^\s*([+-]?)(\d+)/.exec(String.fromCharCode(...this.typedLine()))
        const v = digits ? BigInt(digits[2]) * (digits[1] === '-' ? -1n : 1n) : 0n
        const most = (1n << 63n) - 1n
        this.x[0] = BigInt.asUintN(64, v > most ? most : v < -most - 1n ? -most - 1n : v)
        return
      }
      default: throw new Fault(`svc #${n} is not a simulator service (0 Linux call, 1 to 6 print, 7 to 9 read input)`)
    }
    const call = this.x[8]
    // exit first prints what printf still holds back.
    if ((call === 93n || call === 94n) && this.libc) { this.next = libcAddress('exit')!; return }
    if (call === 93n || call === 94n) { this.stopped = { kind: 'exit', message: `Program exited with code ${BigInt.asIntN(32, x0)}.` }; return }
    if (call !== 64n) throw new Fault(`svc #0 is a Linux system call, whose number is in x8. It is ${BigInt.asIntN(64, call)}, but the simulator has 64 (write) and 93 (exit)`)
    if (x0 !== 1n && x0 !== 2n) throw new Fault(`write (x8 = 64) needs x0 = 1, the output, but x0 is ${BigInt.asIntN(64, x0)}`)
    if (x2 > BigInt(RAM_SIZE)) throw new Fault(`write (x8 = 64) got a length of ${x2} in x2, more than there is memory`)
    this.output += new TextDecoder().decode(Uint8Array.from({ length: Number(x2) }, (_, k) => Number(this.read(x1 + BigInt(k), 1))))
    // Linux returns how many bytes were written.
    this.x[0] = x2
  }

  /** Gives the program what somebody typed. */
  type(text: string): void { this.uart.receive(new TextEncoder().encode(text)) }

  /** The next byte of the input, which also appears in the output, as in a terminal. */
  private typed(): number {
    this.keepUart()
    const byte = this.uart.take()
    this.output += this.uart.send(byte)
    return byte
  }
  private typedLine(): number[] {
    const line: number[] = []
    for (let b = this.typed(); b !== 10; b = this.typed()) line.push(b)
    return line
  }

  private semihost(): void {
    const op = Number(this.x[0] & M32), arg = this.x[1]
    switch (op) {
      case 0x03: this.output += String.fromCharCode(Number(this.read(arg, 1))); return
      case 0x04: this.output += this.text(arg); return
      case 0x07: if (this.uart.empty) throw new NeedsInput(); this.keepUart(); this.x[0] = BigInt(this.uart.take()); return
      case 0x20: this.stopped = { kind: 'exit', message: `Program exited with code ${BigInt.asIntN(32, this.read(arg + 8n, 8))}.` }; return
      case 0x18: this.stopped = { kind: 'exit', message: 'Program exited (semihosting).' }; return
      default: throw new Fault(`Semihosting operation 0x${hex(op, 2)} is not supported`)
    }
  }
}
