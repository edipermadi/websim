import { hex, ror32 } from './bits'
import { decode, isWide, type Instr } from './decoder'
import { decodeArm } from './decoder-arm'
import { structureRegs } from './decoder-neon'
import { CCR, CFSR, SystemControl, exceptionName, isSystemAddress } from './system'
import { LIBC_CODE, LIBC_RAM_SIZE, libcAddress, libcImage, libcName, ON_CORTEX_A } from './libc'
import { Uart } from './uart'
import type { MemWrite, StopReason } from '../arch'
import { FPV5_OPS, Fpu, formatFloat } from './vfp'

export const CODE_BASE = 0x00008000
export const CODE_SIZE = 0x00020000
export const RAM_BASE = 0x20000000
export const RAM_SIZE = 0x00010000
export const STACK_TOP = RAM_BASE + RAM_SIZE
/** LR at reset. Returning to it ends the program. */
export const RETURN_ADDRESS = 0xffffffff

/** ARMv7-M (Cortex-M3, Thumb only) or ARMv7-A user mode (ARM and Thumb). */
export type Profile = 'm' | 'a'
/** No FPU, single precision only, single and double precision, or both plus NEON. */
export type FpuKind = 'none' | 'sp' | 'dp' | 'neon'

const HISTORY = 20000
/** MRS numbers. */
const MSP = 8, PSP = 9, FAULTMASK = 19, CONTROL = 20
const VTOR_ADDRESS = 0xe000ed08
const HARDFAULT = 3, SVCALL = 11
/** Slot of `special` that holds the A-profile thread ID register, TPIDRURW. */
const THREAD_ID = 31
/** r0-r15, packed flags + E + T + ITSTATE, exclusive monitor address, SysTick count. */
const SNAP = 19

/** `status` holds the CFSR bits of a fault that a Cortex-M program can handle. Without any, the program just stops. */
export class SimFault extends Error {
  constructor(message: string, readonly status = message.startsWith('Usage fault') ? CFSR.UNDEFINSTR : 0, readonly address?: number) { super(message) }
}

/** Stops an instruction that needs input which has not arrived. It runs again later. */
class NeedsInput extends Error {}

/** A loaded image: raw bytes for the code and RAM regions plus the entry point. */
export interface Image {
  code: Uint8Array
  data: Uint8Array
  entry: number
  profile: Profile
  fpu: FpuKind
  /** Has the DSP extension: Cortex-M4 and up, and ARMv7-A. */
  dsp: boolean
  /** Has the FPv5 additions of the Cortex-M7, such as VSEL. */
  fpv5: boolean
  /** Instruction set at the entry point. */
  entryThumb: boolean
  /** Calls the C library, which then gets loaded too. */
  libc: boolean
}

export class Machine {
  readonly r = new Uint32Array(16)
  n = 0; z = 0; c = 0; v = 0; q = 0
  /** GE flags, one per byte lane, set by the packed instructions and read by SEL. */
  ge = 0
  /** Data accesses are big-endian (CPSR.E), as set by SETEND. */
  bigEndian = false
  dsp = false
  fpv5 = false
  /** ITSTATE: condition in bits 7:4, remaining mask in bits 3:0. */
  it = 0
  profile: Profile = 'm'
  fpuKind: FpuKind = 'none'
  readonly fpu = new Fpu()
  /** 1 in Thumb state, 0 in ARM state. */
  thumb: 0 | 1 = 1
  /** Exceptions, interrupts and SysTick of ARMv7-M. */
  readonly system = new SystemControl()
  /** By MRS number: MSP and PSP (whichever is not in r13), PRIMASK, BASEPRI, FAULTMASK, CONTROL. */
  readonly special = this.system.data.subarray(0, 32)
  private readonly uart = new Uart(this.system.uart)
  readonly code = new Uint8Array(CODE_SIZE)
  private readonly allRam = new Uint8Array(RAM_SIZE + LIBC_RAM_SIZE)
  /** Longer if the C library is loaded, which keeps its data above the stack. */
  ram = this.allRam.subarray(0, RAM_SIZE)
  libc = false
  /** The instruction that called the C library, and the function it called. */
  libraryCall = { from: 0, to: 0 }
  codeLength = 0
  output = ''
  executed = 0
  stopped: StopReason | null = null
  /** Memory written by the most recent instruction. */
  lastWrites: MemWrite[] = []

  private exclusive = 0
  private next = 0
  /** Decoded code memory, separately for ARM and Thumb state. */
  private cache: [(Instr | undefined)[], (Instr | undefined)[]] = [[], []]
  private readonly snaps = new Uint32Array(HISTORY * SNAP)
  private readonly undoInfo: { writes: MemWrite[]; outLen: number; system: Uint32Array | null; fp: Uint32Array | null }[] = new Array(HISTORY)
  private depth = 0
  private writes: MemWrite[] = []
  private savedSystem: Uint32Array | null = null
  /** Work that waits until the instruction is complete: a supervisor call, or an exception return with this EXC_RETURN value. */
  private calling = false
  private returning = 0
  private savedFp: Uint32Array | null = null

  load(image: Image): void {
    this.code.fill(0)
    this.code.set(image.code)
    this.codeLength = image.code.length
    this.allRam.fill(0)
    this.libc = image.libc
    this.ram = this.allRam.subarray(0, RAM_SIZE + (image.libc ? LIBC_RAM_SIZE : 0))
    this.ram.set(image.data)
    if (image.libc) {
      const { code, data } = libcImage()
      this.code.set(code, LIBC_CODE - CODE_BASE)
      this.ram.set(data, RAM_SIZE)
      this.ram[ON_CORTEX_A - RAM_BASE] = image.profile === 'a' ? 1 : 0
    }
    this.cache = [[], []]
    this.profile = image.profile
    this.fpuKind = image.fpu
    this.dsp = image.dsp
    this.fpv5 = image.fpv5
    this.fpu.reset()
    this.thumb = image.entryThumb ? 1 : 0
    this.r.fill(0)
    this.r[13] = STACK_TOP
    // With the C library, returning from the program calls exit, as the start code of a C program does.
    this.r[14] = this.returnAddress
    this.r[15] = image.entry & ~1
    this.system.reset(image.fpv5 ? 0x411fc272 : image.dsp ? 0x410fc241 : 0x412fc231, image.fpu !== 'none')
    this.uart.reset(image.profile)
    this.n = this.z = this.c = this.v = this.q = this.ge = this.it = 0
    this.bigEndian = false
    this.exclusive = 0
    this.output = ''
    this.executed = 0
    this.stopped = null
    this.lastWrites = []
    this.depth = 0
  }

  get returnAddress(): number { return this.libc ? libcAddress('exit')! | 1 : RETURN_ADDRESS }
  /** Whether an address is in the code of the C library. */
  inLibrary(address: number): boolean { return this.libc && address >= LIBC_CODE && address < CODE_BASE + CODE_SIZE }
  get pc(): number { return this.r[15] }
  get sp(): number { return this.r[13] }
  get canUndo(): boolean { return this.depth > 0 && this.executed > 0 }
  get apsr(): number { return ((this.n << 31) | (this.z << 30) | (this.c << 29) | (this.v << 28) | (this.q << 27) | (this.ge << 16)) >>> 0 }
  set apsr(x: number) {
    this.n = (x >>> 31) & 1; this.z = (x >>> 30) & 1; this.c = (x >>> 29) & 1; this.v = (x >>> 28) & 1; this.q = (x >>> 27) & 1
    this.ge = (x >>> 16) & 15
  }

  /** Decodes the instruction at an address; null when it cannot be fetched. */
  instructionAt(address: number): Instr | null {
    try { return this.fetch(address) } catch { return null }
  }

  /** Executes one instruction, then enters an exception if one is due. Returns false once the machine has stopped. */
  step(): boolean {
    if (this.stopped && this.stopped.kind !== 'breakpoint' && this.stopped.kind !== 'input') return false
    this.stopped = null
    const pc = this.r[15]
    const outLen = this.output.length
    const slot = this.executed % HISTORY
    const { system } = this
    this.save()
    this.writes = []
    this.savedFp = null
    this.savedSystem = null
    this.calling = false
    this.returning = 0
    const rollBack = () => { this.restore(slot, { writes: this.writes, outLen, system: this.savedSystem, fp: this.savedFp }); this.writes = [] }
    try {
      let op = ''
      try { op = this.execute(pc) } catch (e) {
        if (e instanceof NeedsInput) {
          rollBack()
          this.lastWrites = []
          this.stopped = { kind: 'input', message: 'Waiting for input.' }
          return false
        }
        if (!(e instanceof SimFault)) throw e
        // A faulting instruction has no effect: roll back whatever it did.
        rollBack()
        this.stopped = null
        if (!e.status || !system.vtor) throw e
        this.savedFp = null
        this.keepSystem()
        this.takeFault(e, pc)
      }
      let entered = op === ''
      if (this.profile === 'm' && !this.stopped) {
        if (system.expiresNext) this.keepSystem()
        system.tick()
        entered = this.takeException() || entered
      }
      if (this.libc && this.next >= LIBC_CODE && this.inLibrary(this.next) && !this.inLibrary(pc)) this.libraryCall = { from: pc, to: this.next }
      this.r[15] = this.next
      this.lastWrites = this.writes
      this.undoInfo[slot] = { writes: this.writes, outLen, system: this.savedSystem, fp: this.savedFp }
      this.executed++
      this.depth = Math.min(this.depth + 1, HISTORY)
      const halt = this.stopped as StopReason | null
      if (!halt && !entered && this.next === pc && op === 'b' && !(system.vtor && system.tickWillCome())) this.stopped = { kind: 'loop', message: 'Reached a branch to itself (idle loop).' }
      if (!halt && this.next === (RETURN_ADDRESS & ~1) >>> 0) {
        this.stopped = { kind: 'exit', message: `Program returned. r0 = ${this.r[0] | 0}` }
      }
    } catch (e) {
      if (!(e instanceof SimFault)) throw e
      rollBack()
      this.lastWrites = []
      this.stopped = { kind: 'fault', message: `${e.message} (at 0x${hex(pc)}${this.inLibrary(pc) ? `, in ${libcName(this.libraryCall.to) ?? 'the C library'}` : ''})` }
    }
    return this.stopped === null
  }

  /** Runs the instruction at `pc` and returns its name. */
  private execute(pc: number): string {
    if (!this.thumb && this.profile === 'm') throw new SimFault('Usage fault: Cortex-M has no ARM state. An address jumped to had bit 0 clear', CFSR.INVSTATE)
    const i = this.fetch(pc)
    this.next = (pc + i.size) >>> 0
    const itBefore = this.it
    const cond = itBefore ? itBefore >>> 4 : i.cond
    if (this.passed(cond)) {
      this.r[15] = pc + (i.arm ? 8 : 4)
      this.exec(i, pc, itBefore !== 0)
    }
    if (itBefore && i.op !== 'it') this.it = itBefore & 7 ? (itBefore & 0xe0) | ((itBefore << 1) & 0x1f) : 0
    return i.op
  }

  undo(): boolean {
    if (!this.canUndo) return false
    this.executed--
    this.depth--
    const slot = this.executed % HISTORY
    this.restore(slot, this.undoInfo[slot])
    this.lastWrites = []
    this.stopped = null
    return true
  }

  /** Must come before any change to the system state, other than the SysTick count, so that undo can restore it. */
  private keepSystem(): void { this.savedSystem ??= this.system.data.slice() }

  private save(): void {
    const o = (this.executed % HISTORY) * SNAP
    this.snaps.set(this.r, o)
    this.snaps[o + 16] = this.apsr | (this.bigEndian ? 0x200 : 0) | (this.thumb << 8) | this.it
    this.snaps[o + 17] = this.exclusive
    this.snaps[o + 18] = this.system.count
  }

  private restore(slot: number, info: { writes: MemWrite[]; outLen: number; system: Uint32Array | null; fp: Uint32Array | null }): void {
    const o = slot * SNAP
    this.r.set(this.snaps.subarray(o, o + 16))
    this.apsr = this.snaps[o + 16]
    this.it = this.snaps[o + 16] & 0xff
    this.thumb = ((this.snaps[o + 16] >>> 8) & 1) as 0 | 1
    this.bigEndian = (this.snaps[o + 16] & 0x200) !== 0
    this.exclusive = this.snaps[o + 17]
    for (let k = info.writes.length - 1; k >= 0; k--) this.ram.set(info.writes[k].old, info.writes[k].address - RAM_BASE)
    if (info.system) this.system.data.set(info.system)
    this.system.count = this.snaps[o + 18]
    if (info.fp) this.fpu.restore(info.fp)
    this.output = this.output.slice(0, info.outLen)
  }

  // ---- memory -------------------------------------------------------------

  /** Reads one byte without faulting; null when unmapped. */
  peek(address: number): number | null {
    const a = address >>> 0
    if (a >= RAM_BASE && a < RAM_BASE + this.ram.length) return this.ram[a - RAM_BASE]
    if (a >= CODE_BASE && a < CODE_BASE + CODE_SIZE) return this.code[a - CODE_BASE]
    if (this.profile === 'm' && isSystemAddress(a)) return this.system.read(a, 1, true)
    return null
  }

  /** A data read, in the current byte order. */
  private read(address: number, size: number): number {
    this.trapUnaligned(address, size)
    const v = this.readLittle(address, size)
    return this.bigEndian ? swapBytes(v, size) : v
  }

  /** With CCR.UNALIGN_TRP set, even plain loads and stores must be aligned. */
  private trapUnaligned(address: number, size: number): void {
    if (address % size && this.profile === 'm' && this.system.ccr & CCR.UNALIGN_TRP) throw new SimFault(`Usage fault: unaligned access to 0x${hex(address >>> 0)}, which CCR.UNALIGN_TRP forbids`, CFSR.UNALIGNED)
  }

  private get privileged(): boolean { return this.system.ipsr !== 0 || !(this.special[CONTROL] & 1) }

  /** Checks an access to the System Control Space. */
  private systemAccess(a: number, size: number): void {
    if (!this.privileged) throw new SimFault(`Bus fault: unprivileged access to system register 0x${hex(a)}`, CFSR.PRECISERR | CFSR.BFARVALID, a)
    if (a % size) throw new SimFault(`Usage fault: unaligned access to system register 0x${hex(a)}`, CFSR.UNALIGNED)
    this.keepSystem()
  }

  private readLittle(address: number, size: number): number {
    const a = address >>> 0
    let mem = this.ram
    let o = a - RAM_BASE
    if (o < 0 || o + size > mem.length) {
      mem = this.code
      o = a - CODE_BASE
      if (o < 0 || o + size > CODE_SIZE) {
        if (this.profile === 'm' && isSystemAddress(a)) { this.systemAccess(a, size); return this.system.read(a, size) }
        if (this.uart.has(a)) {
          if (this.uart.takes(a)) this.keepSystem()
          return this.uart.read(a, size)
        }
        throw new SimFault(`Bus fault: read of ${size} byte${size > 1 ? 's' : ''} from unmapped address 0x${hex(a)}`, CFSR.PRECISERR | CFSR.BFARVALID, a)
      }
    }
    if (size === 4) return (mem[o] | (mem[o + 1] << 8) | (mem[o + 2] << 16) | (mem[o + 3] << 24)) >>> 0
    return size === 2 ? mem[o] | (mem[o + 1] << 8) : mem[o]
  }

  private write(address: number, size: number, value: number): void {
    const a = address >>> 0
    this.trapUnaligned(a, size)
    const o = a - RAM_BASE
    if (o < 0 || o + size > this.ram.length) {
      if (this.uart.has(a)) {
        this.keepSystem()
        this.output += this.uart.write(a, this.bigEndian ? swapBytes(value, size) : value)
        return
      }
      if (a >= CODE_BASE && a < CODE_BASE + CODE_SIZE) throw new SimFault(`Bus fault: write to read-only code memory at 0x${hex(a)}`, CFSR.PRECISERR | CFSR.BFARVALID, a)
      if (this.profile === 'm' && isSystemAddress(a)) {
        this.systemAccess(a, size)
        if (a === VTOR_ADDRESS && value & 0x7f) throw new SimFault(`The vector table must be aligned to at least 128 bytes, but its address is 0x${hex(value >>> 0)}. Put .align 8 before it`)
        this.system.write(a, size, value)
        if (this.system.resetRequested) { this.system.resetRequested = false; this.stopped = { kind: 'exit', message: 'Program requested a system reset.' } }
        return
      }
      throw new SimFault(`Bus fault: write to unmapped address 0x${hex(a)}`, CFSR.PRECISERR | CFSR.BFARVALID, a)
    }
    if (this.bigEndian) value = swapBytes(value, size)
    this.writes.push({ address: a, old: this.ram.slice(o, o + size) })
    for (let k = 0; k < size; k++) this.ram[o + k] = value >>> (8 * k)
  }

  private aligned(address: number, size: number, what: string): void {
    if (address % size) throw new SimFault(`Usage fault: ${what} requires ${size}-byte alignment, address is 0x${hex(address)}`, CFSR.UNALIGNED)
  }

  private fetch(pc: number): Instr {
    const o = pc - CODE_BASE
    if (o >= 0 && o < CODE_SIZE) {
      const cached = this.cache[this.thumb][o >>> 1]
      if (cached) return cached
      if (o >= this.codeLength && !this.inLibrary(pc)) throw new SimFault('Execution ran past the end of the program. End with `bx lr`, `svc #0` or `b .`')
    } else if (pc < RAM_BASE || pc >= RAM_BASE + this.ram.length) {
      // The peripheral, device and system regions never allow execution, which is a different fault.
      const forbidden = (pc >= 0x40000000 && pc < 0x60000000) || pc >= 0xa0000000
      throw new SimFault(`Bus fault: instruction fetch from unmapped address 0x${hex(pc)}`, forbidden ? CFSR.IACCVIOL : CFSR.IBUSERR)
    }
    let i: Instr
    if (this.thumb) {
      const h1 = this.readLittle(pc, 2)
      i = decode(h1, isWide(h1) ? this.readLittle(pc + 2, 2) : 0)
    } else i = decodeArm(this.readLittle(pc, 4))
    if (o >= 0 && o < CODE_SIZE) this.cache[this.thumb][o >>> 1] = i
    return i
  }

  // ---- execution ----------------------------------------------------------

  passed(cond: number): boolean {
    switch (cond) {
      case 0: return this.z === 1
      case 1: return this.z === 0
      case 2: return this.c === 1
      case 3: return this.c === 0
      case 4: return this.n === 1
      case 5: return this.n === 0
      case 6: return this.v === 1
      case 7: return this.v === 0
      case 8: return this.c === 1 && this.z === 0
      case 9: return this.c === 0 || this.z === 1
      case 10: return this.n === this.v
      case 11: return this.n !== this.v
      case 12: return this.z === 0 && this.n === this.v
      case 13: return this.z === 1 || this.n !== this.v
      default: return true
    }
  }

  private carryOut = 0

  /** Shift_C: returns the shifted value and leaves the carry in `carryOut`. */
  private shift(value: number, type: number, amount: number): number {
    this.carryOut = this.c
    if (type === 4) {
      this.carryOut = value & 1
      return ((value >>> 1) | (this.c << 31)) >>> 0
    }
    if (amount === 0) return value
    switch (type) {
      case 0:
        this.carryOut = amount <= 32 ? (amount === 32 ? value & 1 : (value >>> (32 - amount)) & 1) : 0
        return amount >= 32 ? 0 : (value << amount) >>> 0
      case 1:
        this.carryOut = amount <= 32 ? (value >>> (amount - 1)) & 1 : 0
        return amount >= 32 ? 0 : value >>> amount
      case 2:
        this.carryOut = amount >= 32 ? value >>> 31 : (value >>> (amount - 1)) & 1
        return (value >> Math.min(amount, 31)) >>> 0
      default: {
        const res = ror32(value, amount)
        this.carryOut = res >>> 31
        return res
      }
    }
  }

  private addCarry(a: number, b: number, carry: number, s: boolean): number {
    const sum = a + b + carry
    const res = sum >>> 0
    if (s) {
      this.nz(res)
      this.c = sum > 0xffffffff ? 1 : 0
      this.v = ((a ^ res) & (b ^ res)) >>> 31
    }
    return res
  }

  private nz(res: number): void {
    this.n = (res >>> 31) & 1
    this.z = res === 0 ? 1 : 0
  }

  private setReg(n: number, value: number): void {
    if (n !== 15) this.r[n] = n === 13 && this.profile === 'm' ? value & ~3 : value
    // ARM-state data processing can switch to Thumb; Thumb-state cannot switch to ARM.
    else if (this.thumb) this.next = (value & ~1) >>> 0
    else this.branchExchange(value >>> 0)
  }

  /** Interworking branch: bit 0 selects the instruction set and must be 1. */
  private branchExchange(target: number, call = false): void {
    if (this.profile === 'a') {
      if ((target & 3) === 2) throw new SimFault(`Prefetch abort: 0x${hex(target)} is not a valid ARM address. Thumb targets need bit 0 set`)
      this.thumb = (target & 1) as 0 | 1
      this.next = (target & ~1) >>> 0
      return
    }
    // In a handler, loading pc with such a value returns from the exception.
    if (!call && target >>> 28 === 15 && this.system.ipsr) { this.returning = target >>> 0; return }
    // The fault comes at the target. Without a handler, stopping at the branch is more helpful.
    if (!(target & 1) && this.system.vtor) this.thumb = 0
    else if (!(target & 1)) {
      throw new SimFault(`Usage fault: branch to 0x${hex(target)} with bit 0 clear would leave Thumb state. Mark the target with .thumb_func, or set bit 0`, CFSR.INVSTATE)
    }
    this.next = (target & ~1) >>> 0
  }

  /** The shifted-register second operand; leaves the shifter carry in `carryOut`. */
  private operand(i: Instr): number {
    return i.rs >= 0 ? this.shift(this.r[i.rm], i.shift, this.r[i.rs] & 0xff) : this.shift(this.r[i.rm], i.shift, i.shiftAmount)
  }

  private exec(i: Instr, pc: number, inIT: boolean): void {
    if (i.op[0] === 'v' || /^f(ld|st)m/.test(i.op)) { this.floatingPoint(i); return }
    if (i.dsp) { this.packed(i); return }
    if (i.coproc) { this.coprocessor(i); return }
    const r = this.r
    /** The value instructions see in pc: two instructions ahead. */
    const pcv = r[15]
    const s = i.sOutsideIT ? !inIT : i.s

    switch (i.op) {
      case 'and': case 'bic': case 'orr': case 'orn': case 'eor': case 'mov': case 'mvn': case 'tst': case 'teq': {
        let b: number
        if (i.useImm) { b = i.imm; this.carryOut = i.immCarry < 0 ? this.c : i.immCarry }
        else b = this.operand(i)
        const a = i.rn >= 0 ? r[i.rn] : 0
        let res: number
        switch (i.op) {
          case 'and': case 'tst': res = a & b; break
          case 'bic': res = a & ~b; break
          case 'orr': res = a | b; break
          case 'orn': res = a | ~b; break
          case 'eor': case 'teq': res = a ^ b; break
          case 'mvn': res = ~b; break
          default: res = b
        }
        res >>>= 0
        if (i.rd >= 0) this.setReg(i.rd, res)
        if (s) { this.nz(res); this.c = this.carryOut }
        return
      }
      case 'add': case 'adc': case 'sub': case 'sbc': case 'rsb': case 'rsc': case 'cmp': case 'cmn': {
        const b = i.useImm ? i.imm : this.operand(i)
        const a = r[i.rn]
        let res: number
        switch (i.op) {
          case 'add': case 'cmn': res = this.addCarry(a, b, 0, s); break
          case 'adc': res = this.addCarry(a, b, this.c, s); break
          case 'sbc': res = this.addCarry(a, ~b >>> 0, this.c, s); break
          case 'rsb': res = this.addCarry(~a >>> 0, b, 1, s); break
          case 'rsc': res = this.addCarry(~a >>> 0, b, this.c, s); break
          default: res = this.addCarry(a, ~b >>> 0, 1, s)
        }
        if (i.rd >= 0) this.setReg(i.rd, res)
        return
      }
      case 'addw': this.setReg(i.rd, r[i.rn] + i.imm); return
      case 'subw': this.setReg(i.rd, r[i.rn] - i.imm); return
      case 'adr': r[i.rd] = (pcv & ~3) + i.imm; return
      case 'movw': r[i.rd] = i.imm; return
      case 'movt': r[i.rd] = (r[i.rd] & 0xffff) | (i.imm << 16); return
      case 'lsl': case 'lsr': case 'asr': case 'ror': {
        const type = i.op === 'lsl' ? 0 : i.op === 'lsr' ? 1 : i.op === 'asr' ? 2 : 3
        const res = this.shift(r[i.rn], type, r[i.rm] & 0xff)
        r[i.rd] = res
        if (s) { this.nz(res); this.c = this.carryOut }
        return
      }

      case 'mul': { const res = Math.imul(r[i.rn], r[i.rm]) >>> 0; r[i.rd] = res; if (s) this.nz(res); return }
      case 'mla': { const res = (r[i.ra] + Math.imul(r[i.rn], r[i.rm])) >>> 0; r[i.rd] = res; if (s) this.nz(res); return }
      case 'mls': r[i.rd] = r[i.ra] - Math.imul(r[i.rn], r[i.rm]); return
      case 'umull': case 'umlal': case 'smull': case 'smlal': {
        const signed = i.op[0] === 's'
        let p = signed ? BigInt(r[i.rn] | 0) * BigInt(r[i.rm] | 0) : BigInt(r[i.rn]) * BigInt(r[i.rm])
        if (i.op.endsWith('lal')) p += (BigInt(r[i.ra]) << 32n) | BigInt(r[i.rd])
        r[i.rd] = Number(p & 0xffffffffn)
        r[i.ra] = Number((p >> 32n) & 0xffffffffn)
        if (s) { this.n = r[i.ra] >>> 31; this.z = (r[i.ra] | r[i.rd]) === 0 ? 1 : 0 }
        return
      }
      case 'udiv': case 'sdiv':
        if (r[i.rm] === 0 && this.profile === 'm' && this.system.ccr & CCR.DIV_0_TRP) throw new SimFault('Usage fault: division by zero, which CCR.DIV_0_TRP forbids', CFSR.DIVBYZERO)
        if (i.op === 'sdiv') r[i.rd] = r[i.rm] === 0 ? 0 : Math.trunc((r[i.rn] | 0) / (r[i.rm] | 0))
        else r[i.rd] = r[i.rm] === 0 ? 0 : Math.floor(r[i.rn] / r[i.rm])
        return

      case 'sbfx': r[i.rd] = (r[i.rn] << (32 - i.lsb - i.width)) >> (32 - i.width); return
      case 'ubfx': r[i.rd] = (r[i.rn] << (32 - i.lsb - i.width)) >>> (32 - i.width); return
      case 'bfi': case 'bfc': {
        const mask = ((0xffffffff >>> (32 - i.width)) << i.lsb) >>> 0
        const src = i.op === 'bfi' ? r[i.rn] << i.lsb : 0
        r[i.rd] = (r[i.rd] & ~mask) | (src & mask)
        return
      }
      case 'ssat': case 'usat': {
        const x = this.shift(r[i.rn], i.shift, i.shiftAmount) | 0
        const signed = i.op === 'ssat'
        const max = 2 ** (signed ? i.width - 1 : i.width) - 1
        const min = signed ? -(2 ** (i.width - 1)) : 0
        const res = Math.min(max, Math.max(min, x))
        if (res !== x) this.q = 1
        r[i.rd] = res
        return
      }
      case 'sxtb': r[i.rd] = (ror32(r[i.rm], i.shiftAmount) << 24) >> 24; return
      case 'sxth': r[i.rd] = (ror32(r[i.rm], i.shiftAmount) << 16) >> 16; return
      case 'uxtb': r[i.rd] = ror32(r[i.rm], i.shiftAmount) & 0xff; return
      case 'uxth': r[i.rd] = ror32(r[i.rm], i.shiftAmount) & 0xffff; return
      case 'clz': r[i.rd] = Math.clz32(r[i.rm]); return
      case 'rbit': {
        let x = r[i.rm]
        let y = 0
        for (let k = 0; k < 32; k++) { y = (y << 1) | (x & 1); x >>>= 1 }
        r[i.rd] = y
        return
      }
      case 'rev': { const x = r[i.rm]; r[i.rd] = (x << 24) | ((x & 0xff00) << 8) | ((x >>> 8) & 0xff00) | (x >>> 24); return }
      case 'rev16': { const x = r[i.rm]; r[i.rd] = ((x & 0x00ff00ff) << 8) | ((x >>> 8) & 0x00ff00ff); return }
      case 'revsh': { const x = r[i.rm]; r[i.rd] = ((x << 24) >> 16) | ((x >>> 8) & 0xff); return }

      case 'ldm': case 'pop': case 'stm': this.multiple(i, r[i.rn], 1); return
      case 'ldmib': case 'stmib': this.multiple(i, r[i.rn] + 4, 1); return
      case 'ldmdb': case 'stmdb': case 'push': this.multiple(i, r[i.rn] - 4 * popcount(i.list), -1); return
      case 'ldmda': case 'stmda': this.multiple(i, r[i.rn] - 4 * popcount(i.list) + 4, -1); return

      case 'b': this.next = (pcv + i.imm) >>> 0; return
      case 'bl': r[14] = (pc + 4) | this.thumb; this.next = (pcv + i.imm) >>> 0; return
      case 'bxj': // without Jazelle hardware this is a plain bx
        if (this.profile === 'm') throw new SimFault('Usage fault: Cortex-M has no bxj')
        this.branchExchange(r[i.rm])
        return
      case 'setend':
        if (this.profile === 'm') throw new SimFault('Usage fault: Cortex-M has no setend')
        this.bigEndian = i.imm === 1
        return
      case 'bx': this.branchExchange(r[i.rm]); return
      case 'blx': {
        if (i.useImm) {
          if (this.profile === 'm') throw new SimFault('Usage fault: blx to a label needs ARM state, which Cortex-M does not have')
          r[14] = (pc + 4) | this.thumb
          this.next = ((pcv & ~3) + i.imm) >>> 0
          this.thumb = this.thumb ? 0 : 1
          return
        }
        const t = r[i.rm]
        r[14] = (pc + i.size) | this.thumb
        this.branchExchange(t, true)
        return
      }
      case 'cbz': if (r[i.rn] === 0) this.next = pc + 4 + i.imm; return
      case 'cbnz': if (r[i.rn] !== 0) this.next = pc + 4 + i.imm; return
      case 'tbb': this.next = (pc + 4 + 2 * this.read(r[i.rn] + r[i.rm], 1)) >>> 0; return
      case 'tbh': this.next = (pc + 4 + 2 * this.read(r[i.rn] + 2 * r[i.rm], 2)) >>> 0; return
      case 'it': this.it = i.imm; return

      case 'ldrex': case 'ldrexb': case 'ldrexh': case 'strex': case 'strexb': case 'strexh': case 'ldrexd': case 'strexd': this.exclusiveAccess(i); return
      case 'swp': case 'swpb': {
        const size = i.op === 'swp' ? 4 : 1
        this.aligned(r[i.rn], size, i.op)
        const old = this.read(r[i.rn], size)
        this.write(r[i.rn], size, r[i.rm])
        r[i.rd] = old
        return
      }
      case 'clrex': this.exclusive = 0; return

      case 'mrs': r[i.rd] = this.readSpecial(i.imm); return
      case 'msr': if (i.arm || i.imm < 4) this.writeFlags(i.useImm ? i.imm : r[i.rn], i.list); else this.writeSpecial(i.imm, r[i.rn]); return
      case 'cpsid': case 'cpsie': {
        const v = i.op === 'cpsid' ? 1 : 0
        if (i.imm & 2) this.writeSpecial(16, v)
        if (i.imm & 1) this.writeSpecial(19, v)
        return
      }
      case 'yield':
        // The library yields while it waits for the serial port.
        if (this.uart.empty && this.inLibrary(this.r[15] - 4)) throw new NeedsInput()
        return
      case 'nop': case 'wfe': case 'sev': case 'dmb': case 'dsb': case 'isb': case 'pld': case 'pldw': case 'pli': case 'dbg': return

      case 'wfi': this.waitForInterrupt(); return

      case 'svc':
        if (this.profile === 'a' && i.imm === (i.arm ? 0x123456 : 0xab)) this.semihost()
        else if (this.system.vtor && this.vector(SVCALL)) this.calling = true
        else this.supervisorCall(i.imm)
        return
      case 'bkpt':
        if (i.imm === 0xab && this.profile === 'm') this.semihost()
        else this.stopped = { kind: 'breakpoint', message: `Hit bkpt #${i.imm}.` }
        return
      case 'udf': throw new SimFault(`Usage fault: permanently undefined instruction (udf #${i.imm})`)
      case 'undefined': throw new SimFault('Usage fault: undefined or unsupported instruction')
      default: this.loadStore(i, pcv)
    }
  }

  private loadStore(i: Instr, pcv: number): void {
    const r = this.r
    const base = i.rn === 15 ? (pcv & ~3) >>> 0 : r[i.rn]
    const delta = i.useImm ? i.imm : this.shift(r[i.rm], i.shift, i.shiftAmount)
    const moved = (i.add ? base + delta : base - delta) >>> 0
    const address = i.index ? moved : base

    if (i.op === 'ldrd' || i.op === 'strd') {
      this.aligned(address, 4, i.op)
      if (i.op === 'ldrd') {
        const lo = this.read(address, 4)
        const hi = this.read(address + 4, 4)
        if (i.wback) this.setReg(i.rn, moved)
        this.setReg(i.rd, lo)
        this.setReg(i.ra, hi)
      } else {
        this.write(address, 4, r[i.rd])
        this.write(address + 4, 4, r[i.ra])
        if (i.wback) this.setReg(i.rn, moved)
      }
      return
    }

    const op = i.op.length > 3 && i.op.endsWith('t') ? i.op.slice(0, -1) : i.op
    if (op[0] === 's') {
      this.write(address, op === 'str' ? 4 : op === 'strh' ? 2 : 1, r[i.rd])
      if (i.wback) this.setReg(i.rn, moved)
      return
    }
    let value: number
    switch (op) {
      case 'ldr': value = this.read(address, 4); break
      case 'ldrh': value = this.read(address, 2); break
      case 'ldrb': value = this.read(address, 1); break
      case 'ldrsh': value = (this.read(address, 2) << 16) >> 16; break
      case 'ldrsb': value = (this.read(address, 1) << 24) >> 24; break
      default: throw new SimFault(`Usage fault: ${i.op} is not supported`)
    }
    if (i.wback) this.setReg(i.rn, moved)
    if (i.rd === 15) this.branchExchange(value)
    else this.setReg(i.rd, value)
  }

  private floatingPoint(i: Instr): void {
    if (this.fpuKind === 'none') throw new SimFault('Usage fault: this CPU has no floating-point unit', CFSR.NOCP)
    const r = this.r
    const { fpu } = this
    const words = i.fp === 64 ? 2 : 1
    this.savedFp = fpu.save()
    if (this.profile === 'm') this.claimFpu()
    if (!this.fpv5 && FPV5_OPS.has(i.op)) throw new SimFault('Usage fault: only the Cortex-M7 FPU has this instruction')
    if (i.op.startsWith('vsel')) {
      const from = this.passed(i.lsb) ? i.rn : i.rm
      for (let k = 0; k < words; k++) fpu.words[i.rd * words + k] = fpu.words[from * words + k]
      return
    }
    if (this.fpuKind !== 'neon' && (i.neon || i.op === 'vmovlane' || i.op === 'vdupcore')) throw new SimFault('Usage fault: this CPU has no NEON')
    if (i.neon) { if (i.neon.structure) this.structure(i); else fpu.fpscr = fpu.neon.execute(i.neon, fpu.fpscr); return }
    switch (i.op) {
      case 'vmovcore': {
        const n = i.fp === 64 ? i.rd * 2 + i.lsb : i.rd
        if (i.index) r[i.ra] = fpu.words[n]
        else fpu.words[n] = r[i.ra]
        return
      }
      case 'vmovlane':
        if (i.index) r[i.ra] = Number(BigInt.asUintN(32, fpu.neon.get(i.rd, i.lsb, i.width, i.s)))
        else fpu.neon.set(i.rd, i.lsb, i.width, BigInt(r[i.ra]))
        return
      case 'vdupcore':
        for (let k = 0; k < (i.wback ? 128 : 64) / i.width; k++) fpu.neon.set(i.rd, k, i.width, BigInt(r[i.ra]))
        return
      case 'vmovpair': {
        const n = i.rm * words
        if (i.index) { r[i.rd] = fpu.words[n]; r[i.ra] = fpu.words[n + 1] }
        else { fpu.words[n] = r[i.rd]; fpu.words[n + 1] = r[i.ra] }
        return
      }
      case 'vmrs':
        if (i.rd === 15) this.apsr = (fpu.fpscr & 0xf0000000) | (this.q << 27) | (this.ge << 16)
        else r[i.rd] = fpu.fpscr
        return
      case 'vmsr': fpu.writeStatus(r[i.rn]); return
      case 'fldmiax': case 'fldmdbx': case 'fstmiax': case 'fstmdbx':
      case 'vldr': case 'vstr': case 'vldmia': case 'vldmdb': case 'vstmia': case 'vstmdb': case 'vpush': case 'vpop': {
        const single = i.op === 'vldr' || i.op === 'vstr'
        const base = i.rn === 15 ? r[15] & ~3 : r[i.rn]
        const count = single ? words : i.width * words
        // FLDMX and FSTMX step over one more word than they transfer.
        const step = single ? i.imm : 4 * count + (i.op[0] === 'f' ? 4 : 0)
        const moved = (i.add ? base + step : base - step) >>> 0
        const start = single || !i.add ? moved : base >>> 0
        this.aligned(start, 4, i.op)
        const load = i.op === 'vpop' || /^[vf]ld/.test(i.op)
        // A big-endian double has its high word first.
        const flip = this.bigEndian && words === 2 ? 1 : 0
        for (let k = 0; k < count; k++) {
          const n = i.rd * words + (k ^ flip)
          if (load) fpu.words[n] = this.read(start + 4 * k, 4)
          else this.write(start + 4 * k, 4, fpu.words[n])
        }
        if (i.wback) this.setReg(i.rn, moved)
        return
      }
      default:
        if (this.fpuKind === 'sp' && (i.fp === 64 || i.types.includes('f64'))) throw new SimFault('Usage fault: this FPU has no double-precision arithmetic')
        fpu.execute(i)
    }
  }

  /** VLD1-4 and VST1-4: elements go in memory order across the registers of each structure. */
  private structure(i: Instr): void {
    const s = i.neon!.structure!
    const { neon } = this.fpu
    const r = this.r
    const base = r[i.rn]
    if (base % s.align) throw new SimFault(`Alignment fault: ${i.op} asks for ${s.align}-byte alignment, address is 0x${hex(base)}`)
    const size = s.bits / 8
    let a = base
    const move = (d: number, lane: number) => {
      // Doublewords go as two words, low word first unless big-endian.
      const words = size === 8 ? 2 : 1
      for (let j = 0; j < words; j++) {
        const k = this.bigEndian ? words - 1 - j : j
        const bits = size === 8 ? 32 : s.bits
        if (s.load) neon.set(d, lane * words + k, bits, BigInt(this.read(a, bits / 8)))
        else this.write(a, bits / 8, Number(neon.get(d, lane * words + k, bits)))
        a += bits / 8
      }
    }
    const lanes = 64 / s.bits
    const regs = structureRegs(s)
    if (s.kind === 'lane') for (const d of regs) move(d, s.lane)
    else if (s.kind === 'all') {
      for (const [k, d] of regs.entries()) {
        const at = s.count === 1 ? base : base + k * size
        const v = BigInt(this.read(at, size))
        for (let e = 0; e < lanes; e++) neon.set(d, e, s.bits, v)
      }
      a = base + s.count * size
    } else {
      for (let g = 0; g < s.groups; g++) for (let e = 0; e < lanes; e++) for (let k = 0; k < s.count; k++) move(s.first + k * s.spacing + g, e)
    }
    if (i.rm !== 15) this.setReg(i.rn, i.rm === 13 ? a : base + r[i.rm])
  }

  /** Transfers registers upwards from `start`; the base moves in `direction` when written back. */
  private multiple(i: Instr, start: number, direction: 1 | -1): void {
    const r = this.r
    const load = i.op[0] === 'l' || i.op === 'pop'
    let a = start >>> 0
    this.aligned(a, 4, i.op)
    const end = (r[i.rn] + direction * 4 * popcount(i.list)) >>> 0
    if (load) {
      const values: [number, number][] = []
      for (let k = 0; k < 16; k++) if (i.list & (1 << k)) { values.push([k, this.read(a, 4)]); a += 4 }
      if (i.wback) this.setReg(i.rn, end)
      for (const [k, v] of values) k === 15 ? this.branchExchange(v) : this.setReg(k, v)
    } else {
      for (let k = 0; k < 16; k++) if (i.list & (1 << k)) { this.write(a, 4, r[k]); a += 4 }
      if (i.wback) this.setReg(i.rn, end)
    }
  }

  private exclusiveAccess(i: Instr): void {
    const r = this.r
    const address = (r[i.rn] + i.imm) >>> 0
    const double = i.op.endsWith('d')
    if (double && this.profile === 'm') throw new SimFault(`Usage fault: Cortex-M has no ${i.op}`)
    const size = i.op.endsWith('b') ? 1 : i.op.endsWith('h') ? 2 : double ? 8 : 4
    this.aligned(address, size, i.op)
    if (i.op[0] === 'l') {
      const second = double ? this.read(address + 4, 4) : 0
      r[i.rd] = this.read(address, Math.min(size, 4))
      if (double) r[i.rm] = second
      this.exclusive = address
    } else {
      const ok = this.exclusive === address
      if (ok) this.write(address, Math.min(size, 4), r[i.rd])
      if (ok && double) this.write(address + 4, 4, r[i.rm])
      r[i.ra] = ok ? 0 : 1
      this.exclusive = 0
    }
  }

  private readSpecial(n: number): number {
    if (this.profile === 'a') return (this.apsr | (this.bigEndian ? 0x200 : 0) | 0x10) >>> 0
    // EPSR always reads as 0.
    if (n < 8) return ((n & 4 ? 0 : this.apsr) | (n & 1 ? this.system.ipsr : 0)) >>> 0
    if (n === CONTROL) return this.special[n]
    if (!this.privileged) return 0
    if (n === (this.onProcessStack ? PSP : MSP)) return this.r[13]
    return this.special[n === 18 ? 17 : n] ?? 0
  }

  /** `mask` bit 1 writes NZCVQ and bit 0 the GE flags. */
  private writeFlags(value: number, mask: number): void {
    const bits = (mask & 2 ? 0xf8000000 : 0) | (mask & 1 && this.dsp ? 0xf0000 : 0)
    this.apsr = (this.apsr & ~bits) | (value & bits)
  }

  /** DSP and packed instructions, whose arithmetic is in dsp.ts. */
  private packed(i: Instr): void {
    if (!this.dsp) throw new SimFault('Usage fault: this CPU has no DSP instructions')
    const r = this.r
    const e = i.dsp!
    const x = i.rn >= 0 ? r[i.rn] : 0
    const y = i.shiftAmount ? this.shift(r[i.rm], i.shift, i.shiftAmount) : i.rm >= 0 ? r[i.rm] : 0
    if (e.runLong) {
      const v = e.runLong(x, y, (BigInt(r[i.ra]) << 32n) | BigInt(r[i.rd]))
      r[i.rd] = Number(v & 0xffffffffn)
      r[i.ra] = Number((v >> 32n) & 0xffffffffn)
      return
    }
    this.setReg(i.rd, e.run!(x, y, i.ra >= 0 ? r[i.ra] : i.width, this) >>> 0)
  }

  /** CP15 registers that user-mode code may use on ARMv7-A. Everything else faults, as on hardware. */
  private coprocessor(i: Instr): void {
    const o = i.coproc!
    if (this.profile === 'm') throw new SimFault(`Usage fault: this CPU has no coprocessor p${o.cp}`, CFSR.NOCP)
    if (o.kind === 'register' && o.cp === 15 && o.opc1 === 0 && !i.op.includes('2')) {
      const load = i.op === 'mrc'
      const at = `${o.crn} ${o.crm} ${o.opc2}`
      // The ARMv6 barriers ISB, DSB and DMB.
      if (!load && ['7 5 4', '7 10 4', '7 10 5'].includes(at)) return
      if (at === '13 0 2' || (load && at === '13 0 3')) {
        if (!load) { this.keepSystem(); this.special[THREAD_ID] = this.r[i.rd]; return }
        const v = o.opc2 === 2 ? this.special[THREAD_ID] : 0
        if (i.rd === 15) this.apsr = (v & 0xf0000000) | (this.apsr & 0x0fffffff)
        else this.r[i.rd] = v
        return
      }
    }
    throw new SimFault(`Undefined instruction: user code cannot access this register or operation of coprocessor p${o.cp}`)
  }

  private writeSpecial(n: number, value: number): void {
    if (n < 8 || !this.privileged) return
    this.keepSystem()
    const { special } = this
    if (n === MSP || n === PSP) {
      if (n === (this.onProcessStack ? PSP : MSP)) this.r[13] = value & ~3
      else special[n] = value & ~3
    } else if (n === 16) special[n] = value & 1
    else if (n === FAULTMASK) { if (!(value & 1) || this.system.executionPriority() > -1) special[n] = value & 1 }
    else if (n === 17) special[17] = value & 0xf0
    else if (n === 18) { const x = value & 0xf0; if (x && (x < special[17] || !special[17])) special[17] = x }
    else if (n === CONTROL) {
      if (!this.system.ipsr) this.useProcessStack((value & 2) !== 0)
      special[CONTROL] = (special[CONTROL] & 2) | (value & (this.fpuKind === 'none' ? 1 : 5))
    }
  }

  // ---- exceptions (ARMv7-M) -----------------------------------------------

  /** Whether r13 is PSP rather than MSP. Handlers always use MSP. */
  get onProcessStack(): boolean { return this.profile === 'm' && (this.special[CONTROL] & 2) !== 0 }

  /** What the CPU is doing, for display. */
  get mode(): string {
    const n = this.system.ipsr
    return n ? `Handler mode, ${exceptionName(n)}` : `Thread mode${this.privileged ? '' : ', unprivileged'}${this.onProcessStack ? ', process stack' : ''}`
  }

  private useProcessStack(on: boolean): void {
    if (on === this.onProcessStack) return
    const { special } = this
    special[on ? MSP : PSP] = this.r[13]
    this.r[13] = special[on ? PSP : MSP]
    special[CONTROL] = on ? special[CONTROL] | 2 : special[CONTROL] & ~2
  }

  private vector(n: number): number { return this.readLittle(this.system.vtor + 4 * n, 4) }

  /** Finishes a supervisor call or exception return, then enters whichever exception is due. */
  private takeException(): boolean {
    const { system } = this
    if (!system.vtor) return false
    if (this.returning || this.calling) this.keepSystem()
    if (this.returning) { if (this.exceptionReturn(this.returning)) return true }
    if (this.calling) {
      if (system.group(SVCALL) < system.executionPriority()) system.pend(SVCALL)
      else { this.enter(this.escalate('svc cannot interrupt code of the same or higher priority'), this.next); return true }
    }
    const n = system.due()
    if (!n) return false
    if (!this.vector(n)) throw new SimFault(`${exceptionName(n)} has no handler: its vector is 0`)
    this.keepSystem()
    this.enter(n, this.next)
    return true
  }

  /** Turns a fault that has no handler of its own into a HardFault. */
  private escalate(why: string): number {
    if (this.system.executionPriority() <= -1) throw new SimFault(`Lockup: a fault ${this.system.ipsr ? `while handling ${exceptionName(this.system.ipsr)}` : 'with FAULTMASK set'}. ${why}`)
    if (!this.vector(HARDFAULT)) throw new SimFault(why)
    this.system.recordEscalation()
    return HARDFAULT
  }

  /** Records a fault and picks the exception for it. */
  private faultException(status: number, why: string, address?: number): number {
    const { system } = this
    const n = status & 0xff ? 4 : status & 0xff00 ? 5 : 6
    const own = system.isEnabled(n) && system.group(n) < system.executionPriority()
    const target = own ? n : this.escalate(why)
    system.recordFault(status, address)
    if (!this.vector(target)) throw new SimFault(why)
    return target
  }

  private takeFault(e: SimFault, pc: number): void { this.enter(this.faultException(e.status, e.message, e.address), pc) }

  /** Exception entry: saves the context on the current stack and starts the handler. `reuse` is the EXC_RETURN value when nothing is to be saved. */
  private enter(n: number, returnAddress: number, reuse = 0): void {
    const { system, special, r } = this
    let link = reuse
    if (!reuse) {
      const fp = this.fpuKind !== 'none' && (special[CONTROL] & 4) !== 0
      const align = fp || (system.ccr & CCR.STKALIGN) !== 0
      const pad = align && (r[13] & 4) !== 0
      const frame = ((r[13] - (fp ? 0x68 : 0x20)) & (align ? ~7 : ~3)) >>> 0
      link = (0xffffffe1 | (fp ? 0 : 0x10) | (system.ipsr ? 0 : this.onProcessStack ? 0xc : 8)) >>> 0
      const status = (this.apsr | ((this.it & 3) << 25) | ((this.it & 0xfc) << 8) | (this.thumb << 24) | (pad ? 0x200 : 0) | system.ipsr) >>> 0
      r[13] = frame
      try {
        for (const [k, v] of [r[0], r[1], r[2], r[3], r[12], r[14], returnAddress, status].entries()) this.write(frame + 4 * k, 4, v)
        if (fp && system.lazySave) system.postpone(frame + 0x20)
        else if (fp) this.saveFpu(frame + 0x20)
      } catch (e) {
        if (!(e instanceof SimFault)) throw e
        // No room for the context. The bus fault and the first exception are both pending now, and the more urgent one starts.
        const why = `Bus fault: no memory for the exception frame at sp = 0x${hex(frame)}`
        if (n <= HARDFAULT) throw new SimFault(`Lockup: ${why}`)
        system.pend(this.faultException(CFSR.STKERR, why))
        system.pend(n)
        this.enter(system.due(), returnAddress, link)
        return
      }
    }
    this.useProcessStack(false)
    special[CONTROL] &= ~4
    system.activate(n)
    this.it = 0
    this.exclusive = 0
    r[14] = link
    const start = this.vector(n)
    this.thumb = (start & 1) as 0 | 1
    this.next = (start & ~1) >>> 0
  }

  /** Exception return. Returns true if that caused a fault instead, whose handler is now entered. */
  private exceptionReturn(value: number): boolean {
    const { system, special, r } = this
    const n = system.ipsr
    const kind = value & 15
    const fp = !(value & 0x10)
    const nested = system.activeCount
    system.deactivate(n)
    if (n !== 2) special[FAULTMASK] = 0
    const fail = (status: number, why: string): true => { this.enter(this.faultException(status, why), 0, value); return true }
    const known = (value | 0x1f) >>> 0 === 0xffffffff && (!fp || this.fpuKind !== 'none')
    if (!known || !(kind === 1 ? nested > 1 : (kind === 9 || kind === 13) && (nested === 1 || system.ccr & CCR.NONBASETHRDENA))) return fail(CFSR.INVPC, `Usage fault: 0x${hex(value)} is not a valid exception return here`)
    const frame = kind === 13 ? special[PSP] : r[13]
    const at = (k: number) => this.readLittle(frame + 4 * k, 4)
    let words: number[]
    try {
      words = Array.from({ length: 8 }, (_, k) => at(k))
      if ((kind === 1) !== ((words[7] & 0x1ff) !== 0)) return fail(CFSR.INVPC, 'Usage fault: the saved status does not fit the mode the exception returns to')
      if (fp && system.postponed !== null) system.postpone(null)
      else if (fp) {
        this.savedFp ??= this.fpu.save()
        for (let k = 0; k < 16; k++) this.fpu.words[k] = at(8 + k)
        this.fpu.writeStatus(at(24))
      }
    } catch (e) {
      if (!(e instanceof SimFault) || !e.status) throw e
      return fail(CFSR.UNSTKERR, `Bus fault: no exception frame to return to at sp = 0x${hex(frame)}`)
    }
    const status = words[7]
    const align = fp || (system.ccr & CCR.STKALIGN) !== 0
    this.useProcessStack(kind === 13)
    r[13] = (frame + (fp ? 0x68 : 0x20)) | (align && status & 0x200 ? 4 : 0)
    special[CONTROL] = fp ? special[CONTROL] | 4 : special[CONTROL] & ~4
    for (let k = 0; k < 4; k++) r[k] = words[k]
    r[12] = words[4]
    r[14] = words[5]
    this.next = (words[6] & ~1) >>> 0
    this.apsr = status & (this.dsp ? 0xf80f0000 : 0xf8000000)
    this.it = ((status >>> 25) & 3) | ((status >>> 8) & 0xfc)
    this.thumb = ((status >>> 24) & 1) as 0 | 1
    system.ipsr = status & 0x1ff
    this.exclusive = 0
    return false
  }

  private saveFpu(address: number): void {
    for (let k = 0; k < 16; k++) this.write(address + 4 * k, 4, this.fpu.words[k])
    this.write(address + 64, 4, this.fpu.fpscr)
  }

  /** Before a floating-point instruction: saves the interrupted code's registers if that was postponed, and marks the FPU as in use. */
  private claimFpu(): void {
    const { system, special } = this
    const inUse = (special[CONTROL] & 4) !== 0
    const { postponed } = system
    if (postponed === null && (inUse || !system.autoSave)) return
    this.keepSystem()
    if (postponed !== null) { this.saveFpu(postponed); system.postpone(null) }
    if (!inUse && system.autoSave) { special[CONTROL] |= 4; this.fpu.writeStatus(system.defaultFpscr) }
  }

  /** WFI: time passes at once until something wakes the CPU. PRIMASK does not prevent waking. */
  private waitForInterrupt(): void {
    const { system } = this
    if (!system.vtor || system.due(true)) return
    if (system.tickWillCome(true)) { this.keepSystem(); system.skipToTick() }
    else this.stopped = { kind: 'loop', message: 'Waiting for an interrupt, but none can arrive.' }
  }

  // ---- host services ------------------------------------------------------

  private readString(address: number): string {
    const bytes: number[] = []
    for (let a = address; bytes.length < 65536; a++) {
      const b = this.read(a, 1)
      if (b === 0) return new TextDecoder().decode(new Uint8Array(bytes))
      bytes.push(b)
    }
    throw new SimFault(`String at 0x${hex(address)} has no terminating zero byte`)
  }

  private supervisorCall(n: number): void {
    const r0 = this.r[0]
    switch (n) {
      case 0:
        // exit first prints what printf still holds back.
        if (this.libc) { this.thumb = 1; this.next = libcAddress('exit')! } else this.exit(r0)
        return
      case 1: this.output += String.fromCharCode(r0 & 0xff); return
      case 2: this.output += String(r0 | 0); return
      case 3: this.output += this.readString(r0); return
      case 4: this.output += `0x${hex(r0)}`; return
      case 5: case 6:
        if (this.fpuKind === 'none') throw new SimFault(`svc #${n} prints a floating-point register, but this CPU has no FPU`)
        this.output += n === 5 ? formatFloat(this.fpu.single(0), true) : formatFloat(this.fpu.double(0), false)
        return
      case 7: this.r[0] = this.typed(); return
      case 8: {
        const line = this.typedLine()
        const room = this.r[1]
        if (!room) throw new SimFault('svc #8 needs the size of the buffer in r1')
        const length = Math.min(line.length, room - 1)
        for (let k = 0; k <= length; k++) this.write(r0 + k, 1, k < length ? line[k] : 0)
        this.r[0] = length
        return
      }
      case 9: this.r[0] = Math.max(-0x80000000, Math.min(0x7fffffff, parseInt(String.fromCharCode(...this.typedLine()), 10) || 0)) >>> 0; return
      default: throw new SimFault(`svc #${n} is not a simulator service (0 to 6 exit and print, 7 to 9 read input)`)
    }
  }

  /** Gives the program what somebody typed. */
  type(text: string): void { this.uart.receive(new TextEncoder().encode(text)) }

  /** The next byte of the input, which also appears in the output, as in a terminal. */
  private typed(): number {
    if (this.uart.empty) throw new NeedsInput()
    this.keepSystem()
    const byte = this.uart.take()
    this.output += this.uart.send(byte)
    return byte
  }

  private typedLine(): number[] {
    if (!this.uart.hasLine) throw new NeedsInput()
    const line: number[] = []
    for (let b = this.typed(); b !== 10; b = this.typed()) line.push(b)
    return line
  }

  private exit(code: number): void { this.stopped = { kind: 'exit', message: `Program exited with code ${code | 0}.` } }

  private semihost(): void {
    const [op, arg] = this.r
    switch (op) {
      case 0x03: this.output += String.fromCharCode(this.read(arg, 1)); return
      case 0x04: this.output += this.readString(arg); return
      case 0x20: this.exit(this.read(arg + 4, 4)); return
      case 0x07:
        if (this.uart.empty) throw new NeedsInput()
        this.keepSystem()
        this.r[0] = this.uart.take()
        return
      case 0x18: this.stopped = { kind: 'exit', message: 'Program exited (semihosting).' }; return
      default: throw new SimFault(`Semihosting operation 0x${hex(op, 2)} is not supported`)
    }
  }
}

const swapBytes = (v: number, size: number): number =>
  size === 4 ? ((v << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24)) >>> 0 : size === 2 ? ((v & 0xff) << 8) | ((v >>> 8) & 0xff) : v

export const popcount = (v: number): number => {
  let n = 0
  for (; v; v &= v - 1) n++
  return n
}

