import type { CoreMachine, MemWrite, StopReason } from '../arch'
import { hex } from '../core/bits'
import { doubleBits, singleBits } from '../core/vfp'
import { CAUSE, DELEGABLE, EXTERNAL, FS, MIE, MPIE, MPP, MPRV, MXR, SIE, SOFTWARE, SPIE, SPP, SSTATUS, SUM, VS, S_EXTERNAL, S_INTERRUPTS, S_SOFTWARE, S_TIMER, TIMER, TSR, TVM, TW, CSRS, EXECUTE, READ, WRITE, isAddressLocked, isLocked, isVectorCsr, isReadOnly, modeName, modeOf, permits, rulesOf, type Mode, type Rule } from './csr'
import { DYNAMIC, ROUNDING, box, boxHalf, calculate, formatDouble, formatSingle } from './float'
import { decode, isShort, type Instr } from './isa'
import { LIBC_CODE, LIBC_CODE_SIZE, LIBC_RAM_SIZE, LIBC_THREAD, libcAddress, libcImage, libcName } from './libc'
import { isPaged, rangesOf, walk, type Range } from './paging'
import { PLIC, PLIC_SIZE, PLIC_START, explainSerial, isPending, passes, readPlic, writePlic, type Plic } from './plic'
import { ARRIVED, PORT, UART, asks, decodeByte, readPort, sends, writePort, type Port } from './serial'
import { UNSET, VLEN, VLENB, changedBy, executeVector, isFloating, type Hart, type Settings } from './vector'

export const CODE_BASE = 0x00010000
export const CODE_SIZE = 0x00020000
export const RAM_BASE = 0x20000000
export const RAM_SIZE = 0x00010000
export const STACK_TOP = RAM_BASE + RAM_SIZE
/** ra at reset. Returning to it ends the program. */
export const RETURN_ADDRESS = 0xfffffffc

const HISTORY = 20000
const RA = 1, SP = 2, TP = 4, A0 = 10, A1 = 11, A2 = 12, A7 = 17
/** The hint pause, a fence without effect. The C library uses it while it waits for input. */
const PAUSE = 0x0100000f
/** These around an ebreak make it a semihosting call, by convention. */
const SEMIHOST_BEFORE = 0x01f01013, SEMIHOST_AFTER = 0x40705013

/** What the CPU tells the handler: the number of the cause, and a value that says more. */
interface Cause { cause: number; value: number }
class Fault extends Error {
  /** Without a cause it only exists in the simulator, and always stops the program. */
  constructor(message: string, readonly trap?: Cause) { super(message) }
}
/** Stops an instruction that needs input which has not arrived. It runs again later. */
class NeedsInput extends Error {}

/** Devices of QEMU's virt board: the timer with software interrupts, and the one that ends the emulation. The others are in serial.ts and plic.ts. */
export const CLINT = 0x02000000, FINISHER = 0x00100000
const MSIP = CLINT, MTIMECMP = CLINT + 0x4000, MTIME = CLINT + 0xbff8
/** Counts per second of the timer, as in QEMU. Here each instruction is one count. */
export const TIMER_HZ = 10000000
/** A number as people write it. */
const DECIMAL = /^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i
/** Waiting for longer than this is waiting forever. */
const FOREVER = 2n ** 52n
const M64 = (1n << 64n) - 1n
/** The bits of mstatus that exist here. */
const STATUS = SIE | MIE | SPIE | MPIE | SPP | MPP | VS | FS | MPRV | SUM | MXR | TVM | TW | TSR
/** Bit 31 of mstatus. */
const dirty = (mstatus: number): number => ((mstatus & FS) === FS || (mstatus & VS) === VS ? 1 << 31 : 0)
/** The interrupts, from the most important. */
const ORDER = [EXTERNAL, SOFTWARE, TIMER, S_EXTERNAL, S_SOFTWARE, S_TIMER]

/** The state of machine and supervisor mode, the devices and the reservation of lr.w. It is replaced as a whole when it changes. */
export interface System {
  /** 3 machine, 1 supervisor, 0 user. All programs start in machine mode. */
  mode: Mode
  mstatus: number
  mie: number
  mtvec: number
  mscratch: number
  mepc: number
  mcause: number
  mtval: number
  mcounteren: number
  /** The exceptions and interrupts that go to supervisor mode. */
  medeleg: number
  mideleg: number
  stvec: number
  sscratch: number
  sepc: number
  scause: number
  stval: number
  scounteren: number
  satp: number
  /** Bit 0: supervisor mode has had a trap. Bit 1: machine mode has. */
  seen: number
  /** The interrupts for supervisor mode that programs have asked for by writing to mip or sip. */
  asked: number
  /** One byte for each of the 16 entries of the memory protection. */
  config: readonly number[]
  addresses: readonly number[]
  software: boolean
  compare: bigint
  /** Counts that wfi has skipped, since nothing happens in them. */
  skipped: number
  /** Instructions that caused an exception, and interrupts. They do not count as executed. */
  trapped: number
  /** What writing to mtime, mcycle and minstret has added. */
  time: bigint
  cycles: bigint
  retired: bigint
  /** The first bytes of a character in UTF-8 that is not complete. */
  partial: readonly number[]
  port: Port
  plic: Plic
  /** The address of the word that lr.w has reserved, or -1. */
  reserved: number
}
/** Floating point and vectors are on from the start, unlike on a real CPU. The timer interrupt waits from the start, as in QEMU: mtimecmp is 0. */
const START: System = { mode: 3, mstatus: (1 << 13) | (1 << 9), mie: 0, mtvec: 0, mscratch: 0, mepc: 0, mcause: 0, mtval: 0, mcounteren: 0, medeleg: 0, mideleg: 0, stvec: 0, sscratch: 0, sepc: 0, scause: 0, stval: 0, scounteren: 0, satp: 0, seen: 0, asked: 0, config: Array(16).fill(0), addresses: Array(16).fill(0), software: false, compare: 0n, skipped: 0, trapped: 0, time: 0n, cycles: 0n, retired: 0n, partial: [], port: PORT, plic: PLIC_START, reserved: -1 }

export interface Image { /** Whether the CPU needs the C extension for it. */ compressed: boolean; /** Whether it uses machine or supervisor mode. */ privileged: boolean; /** Whether it uses supervisor mode. */ supervisor: boolean; /** Calls the C library, which then gets loaded too. */ libc: boolean; code: Uint8Array; data: Uint8Array; entry: number }

interface Undo { pc: number; rd: number; old: number; oldFloat: bigint; fcsr: number; vcsr: number; system: System; settings: Settings; vectors: Uint8Array | null; writes: MemWrite[]; outLen: number }
const NONE: MemWrite[] = []

/** The high 32 bits of the product of two unsigned numbers. */
function mulhu(a: number, b: number): number {
  const al = a & 0xffff, ah = a >>> 16, bl = b & 0xffff, bh = b >>> 16
  const mid = ah * bl + ((al * bl) >>> 16)
  const low = al * bh + (mid % 65536)
  return (ah * bh + Math.floor(mid / 65536) + Math.floor(low / 65536)) >>> 0
}

/** Multiplies as if by hand in binary, but without carries. The lower and the upper half. */
function clmul(a: number, b: number): [low: number, high: number] {
  let low = 0, high = 0
  for (let k = 0; k < 32; k++) if ((b >>> k) & 1) { low ^= a << k; if (k) high ^= a >>> (32 - k) }
  return [low, high]
}

/** What an atomic instruction stores, from the old value and the register. */
function combine(op: string, old: number, b: number): number {
  switch (op) {
    case 'amoadd.w': return old + b
    case 'amoxor.w': return old ^ b
    case 'amoand.w': return old & b
    case 'amoor.w': return old | b
    case 'amomin.w': return Math.min(old | 0, b | 0)
    case 'amomax.w': return Math.max(old | 0, b | 0)
    case 'amominu.w': return Math.min(old, b)
    case 'amomaxu.w': return Math.max(old, b)
    default: return b
  }
}

/** Where a page is, and all that this depends on. The two entries are the same for a superpage. */
interface Translation { page: number; satp: number; mode: number; flags: number; rules: Rule[]; first: number; firstValue: number; second: number; secondValue: number; base: number }

/** An RV32IM hart with A, F, D, C, Zfh, Zifencei, Zba, Zbb, Zbc, Zbs, Zcb, Zicond and V with machine, supervisor and user mode, and Sv32. */
export class Machine implements CoreMachine, Hart {
  /** x0-x31. x0 stays 0. */
  readonly r = new Uint32Array(32)
  /** f0-f31, as bits. Single-precision numbers have ones in the upper half. */
  readonly f = new BigUint64Array(32)
  /** The rounding mode in bits 5 to 7, and the exception flags below. */
  fcsr = 0
  /** For fixed point: bit 0 is vxsat, and bits 1 and 2 are vxrm. */
  vcsr = 0
  /** v0-v31, one after the other, with the lowest byte first. */
  readonly v = new Uint8Array(32 * VLENB)
  /** vl, vtype and vstart. */
  settings: Settings = UNSET
  pc = 0
  private readonly allCode = new Uint8Array(CODE_SIZE + LIBC_CODE_SIZE)
  private readonly allRam = new Uint8Array(RAM_SIZE + LIBC_RAM_SIZE)
  /** Both are longer if the C library is loaded. Its code follows the program, and its data is above the stack. */
  code = this.allCode.subarray(0, CODE_SIZE)
  ram = this.allRam.subarray(0, RAM_SIZE)
  /** The addresses after them. */
  private codeEnd = CODE_BASE + CODE_SIZE
  private ramEnd = STACK_TOP
  libc = false
  /** The instruction that called the C library, and the function it called. */
  libraryCall = { from: 0, to: 0 }
  codeLength = 0
  /** Whether it has the C extension. */
  compressed = false
  /** Whether the program has instructions for machine or supervisor mode. */
  privileged = false
  /** Whether it has instructions for supervisor mode. */
  supervisor = false
  system: System = START
  output = ''
  executed = 0
  stopped: StopReason | null = null
  lastWrites: MemWrite[] = NONE

  private next = 0
  /** All bytes that arrived since the start. How many of them were read is part of the state, so undo makes them unread. */
  private input: number[] = []
  /** The regions of the memory protection, computed when they change. */
  private rules: Rule[] = []
  private rulesFor: System['config'] | null = null
  private rulesAt: System['addresses'] | null = null
  private locked = false
  /** Translations found before, for speed only: each is used only while the entries in memory are still the same. */
  private translations: (Translation | undefined)[] = []
  /** The entries that the last walk has read: address and value. */
  private trail: number[] = []
  private cache: (Instr | undefined)[] = []
  private readonly history: Undo[] = new Array(HISTORY)
  private depth = 0
  private writes: MemWrite[] = NONE

  get sp(): number { return this.r[SP] }
  get canUndo(): boolean { return this.depth > 0 }
  /** What ra holds at the start. With the C library that is exit, as after the start code of a C program. */
  get startReturn(): number { return this.libc ? libcAddress('exit')! : RETURN_ADDRESS }
  /** Whether an address is in the code of the C library. */
  inLibrary(address: number): boolean { return this.libc && address >= LIBC_CODE && address < this.codeEnd }

  load(image: Image): void {
    this.libc = image.libc
    this.code = this.allCode.subarray(0, CODE_SIZE + (image.libc ? LIBC_CODE_SIZE : 0))
    this.ram = this.allRam.subarray(0, RAM_SIZE + (image.libc ? LIBC_RAM_SIZE : 0))
    this.codeEnd = CODE_BASE + this.code.length
    this.ramEnd = RAM_BASE + this.ram.length
    this.code.fill(0)
    this.code.set(image.code)
    this.codeLength = image.code.length
    this.compressed = image.compressed
    this.privileged = image.privileged
    this.supervisor = image.supervisor
    this.system = START
    this.input = []
    this.ram.fill(0)
    this.ram.set(image.data)
    if (image.libc) {
      const { code, data } = libcImage()
      this.code.set(code, LIBC_CODE - CODE_BASE)
      this.ram.set(data, RAM_SIZE)
    }
    this.cache = []
    this.r.fill(0)
    this.f.fill(0n)
    this.v.fill(0)
    this.settings = UNSET
    this.fcsr = 0
    this.vcsr = 0
    this.r[RA] = this.startReturn
    if (image.libc) this.r[TP] = LIBC_THREAD
    this.r[SP] = STACK_TOP
    this.pc = image.entry
    this.output = ''
    this.executed = 0
    this.stopped = null
    this.lastWrites = NONE
    this.depth = 0
  }

  /** Where the next instruction is in memory. This differs from pc if a page table says so. */
  get place(): number { try { return this.locate(this.pc, EXECUTE) } catch { return this.pc } }
  /** The instruction at an address in memory; null when it cannot be fetched. */
  instructionAt(address: number): Instr | null {
    try { return this.instruction(address) } catch { return null }
  }

  step(): boolean {
    if (this.stopped && this.stopped.kind !== 'breakpoint' && this.stopped.kind !== 'input') return false
    this.stopped = null
    const { pc } = this
    this.writes = NONE
    const undo: Undo = { pc, rd: 0, old: 0, oldFloat: this.f[0], fcsr: this.fcsr, vcsr: this.vcsr, system: this.system, settings: this.settings, vectors: null, writes: NONE, outLen: this.output.length }
    try {
      if (this.system.mie && this.interrupt(pc)) { this.lastWrites = NONE; this.commit(undo); return true }
      const i = this.fetch(pc)
      this.next = (pc + i.size) >>> 0
      // Services put what they read in a0 or fa0.
      const rd = i.op === 'ecall' || i.op === 'ebreak' ? A0 : i.rd
      undo.rd = rd
      undo.old = this.r[rd]
      undo.oldFloat = this.f[rd]
      if (i.format === 'vector') { const [first, count] = changedBy(i, this.settings.vtype); if (count) undo.vectors = this.v.slice(first * VLENB, (first + count) * VLENB) }
      this.execute(i, pc)
      this.r[0] = 0
      undo.writes = this.lastWrites = this.writes
      if (this.libc && this.inLibrary(this.next) && !this.inLibrary(pc)) this.libraryCall = { from: pc, to: this.next }
      this.commit(undo)
      const halt = this.stopped as StopReason | null
      // Only an interrupt can end this. The time until then has no effect, so it is skipped.
      if (!halt && this.next === pc && this.system.mode === undo.system.mode) {
        const wait = this.idle(false)
        if (wait === 'input') this.stopped = { kind: 'input', message: 'Waiting for input.' }
        else if (wait === 'never') this.stopped = { kind: 'loop', message: 'Reached a jump to itself (idle loop).' }
      }
      if (!halt && this.next === RETURN_ADDRESS && this.system.mode) this.stopped = { kind: 'exit', message: `Program returned. a0 = ${this.r[A0] | 0}` }
    } catch (e) {
      if (e instanceof NeedsInput) {
        this.lastWrites = NONE
        this.stopped = { kind: 'input', message: 'Waiting for input.' }
        return false
      }
      if (!(e instanceof Fault)) throw e
      // Every check comes before the first change, so a faulting instruction has done nothing. Only one for vectors can have done a part.
      undo.writes = this.lastWrites = this.writes
      const target = e.trap ? this.target(e.trap.cause) : 3, handled = e.trap !== undefined && this.handles(target)
      if (e.trap && handled) {
        this.enter(e.trap, pc)
        this.commit(undo)
        if (this.next !== pc) return true
      }
      // A program that stops here stays as it was before the instruction.
      else { this.restore(undo); this.lastWrites = NONE }
      this.stopped = { kind: 'fault', message: `${handled ? `The trap handler causes the same exception again. Check ${target === 1 ? 'stvec' : 'mtvec'}. ` : ''}${e.message}${e.trap && !handled && target === 1 ? '. medeleg leaves this to supervisor mode, but stvec has no address of a handler' : ''} (at 0x${hex(pc)}${this.inLibrary(pc) ? `, in ${libcName(this.libraryCall.to) ?? 'the C library'}` : ''})` }
    }
    return this.stopped === null
  }

  private commit(undo: Undo): void {
    this.history[this.executed % HISTORY] = undo
    this.executed++
    this.depth = Math.min(this.depth + 1, HISTORY)
    this.pc = this.next
  }

  undo(): boolean {
    if (!this.canUndo) return false
    this.executed--
    this.depth--
    this.restore(this.history[this.executed % HISTORY])
    this.lastWrites = NONE
    this.stopped = null
    return true
  }

  private restore(u: Undo): void {
    this.pc = u.pc
    if (u.rd) this.r[u.rd] = u.old
    this.f[u.rd] = u.oldFloat
    this.fcsr = u.fcsr
    this.vcsr = u.vcsr
    this.system = u.system
    this.settings = u.settings
    // It is at the register that the instruction names as its destination.
    if (u.vectors) this.v.set(u.vectors, u.rd * VLENB)
    for (let k = u.writes.length - 1; k >= 0; k--) this.ram.set(u.writes[k].old, u.writes[k].address - RAM_BASE)
    this.output = this.output.slice(0, u.outLen)
  }

  // ---- machine and supervisor mode ----------------------------------------

  /** The mode that a trap goes to. Machine mode can leave it to supervisor mode, but never gets one of its own back there. */
  private target(cause: number, interrupt = false): 1 | 3 { const s = this.system; return s.mode < 3 && ((interrupt ? s.mideleg : s.medeleg) >> cause) & 1 ? 1 : 3 }
  /** Whether the program handles traps in this mode. Until then, the simulator answers ecall and stops at faults. */
  private handles(target: 1 | 3): boolean { return (target === 1 ? this.system.stvec : this.system.mtvec) > 3 }
  /** The clock of the timer. */
  get time(): bigint { return (BigInt(this.executed + this.system.skipped) + this.system.time) & M64 }
  /** mip: the interrupts that wait. */
  get waiting(): number {
    const s = this.system
    const device = isPending(s.plic, this.serialAsks)
    return s.asked | (s.software ? 1 << SOFTWARE : 0) | (this.time >= s.compare ? 1 << TIMER : 0) | (device && passes(s.plic, 0) ? 1 << EXTERNAL : 0) | (device && passes(s.plic, 1) ? 1 << S_EXTERNAL : 0)
  }
  /** Bytes that have arrived and that the program has not read. */
  private get unread(): number { return this.input.length - this.system.port.taken }
  private get serialAsks(): boolean { return asks(this.system.port, this.unread) }
  /** The serial port and its interrupt, in words. */
  get serialState(): string { return explainSerial(this.system.plic, this.system.port, this.unread, this.serialAsks) }
  /** Counts until the timer interrupts, or null if it will not. */
  get untilTimer(): number | null {
    const left = this.system.compare - this.time
    return left > FOREVER ? null : left > 0n ? Number(left) : 0
  }
  /** The registers of machine mode for the page, and then those of supervisor mode. */
  systemValues(): [string, number][] {
    return ['mstatus', 'mtvec', 'mepc', 'mcause', 'mtval', 'mscratch', 'mie', 'mip', 'medeleg', 'mideleg', 'stvec', 'sepc', 'scause', 'stval', 'sscratch', 'satp'].map((name) => [name, this.csr(CSRS[name])!])
  }

  /** Goes to the handler, and writes down what has happened. */
  private enter({ cause, value }: Cause, pc: number, interrupt = false): void {
    const s = this.system, { mstatus, mtvec, stvec } = s
    const go = (vector: number) => { this.next = ((vector & ~3) + (interrupt && vector & 1 ? 4 * cause : 0)) >>> 0 }
    if (this.target(cause, interrupt) === 1) {
      this.system = {
        ...s, mode: 1, seen: s.seen | 1, sepc: pc, scause: (interrupt ? cause + 2 ** 31 : cause), stval: value >>> 0, reserved: -1, trapped: s.trapped + 1,
        mstatus: (mstatus & ~(SIE | SPIE | SPP)) | (mstatus & SIE ? SPIE : 0) | (s.mode ? SPP : 0),
      }
      return go(stvec)
    }
    this.system = {
      ...s, mode: 3, seen: s.seen | 2, mepc: pc, mcause: (interrupt ? cause + 2 ** 31 : cause), mtval: value >>> 0, reserved: -1, trapped: s.trapped + 1,
      mstatus: (mstatus & ~(MIE | MPIE | MPP)) | (mstatus & MIE ? MPIE : 0) | (s.mode << 11),
    }
    go(mtvec)
  }
  /** Those of some interrupts that can come now. A lower mode cannot turn off those for a higher one, and a higher mode does not get those for a lower one. */
  private open(bits: number): number {
    const { mode, mstatus, mideleg } = this.system
    return (mode < 3 || mstatus & MIE ? bits & ~mideleg : 0) | (mode < 1 || (mode === 1 && mstatus & SIE) ? bits & mideleg : 0)
  }
  private interrupt(pc: number): boolean {
    if (!this.open(this.system.mie)) return false
    const ready = this.open(this.waiting & this.system.mie)
    if (!ready) return false
    // Those for machine mode come first.
    const first = ready & ~this.system.mideleg || ready
    const cause = ORDER.find((n) => first & (1 << n))!, target = this.target(cause, true)
    if (!this.handles(target)) throw new Fault(`An interrupt has arrived, but nothing handles it. Put the address of a handler into ${target === 1 ? 'stvec' : 'mtvec'} first`)
    this.enter({ cause, value: 0 }, pc, true)
    return true
  }
  /** Waits for an interrupt: goes to the time of the timer if that comes next. wfi also ends for one that is held back. */
  private idle(alsoHeldBack: boolean): 'ready' | 'input' | 'never' {
    const s = this.system
    const allowed = alsoHeldBack ? s.mie : this.open(s.mie)
    if (this.waiting & allowed) return 'ready'
    const left = s.compare - this.time
    if (allowed & (1 << TIMER) && left <= FOREVER) {
      this.system = { ...s, skipped: s.skipped + Number(left) }
      return 'ready'
    }
    const gets = (allowed & (1 << EXTERNAL) && passes(s.plic, 0)) || (allowed & (1 << S_EXTERNAL) && passes(s.plic, 1))
    return gets && s.port.allowed & ARRIVED && !s.plic.claimed ? 'input' : 'never'
  }
  private machineReturn(i: Instr): void {
    const s = this.system, { mstatus } = s
    if (s.mode < 3) throw this.illegal(i, 'mret works only in machine mode')
    const mode = ((mstatus & MPP) >> 11) as Mode, machine = mode === 3
    this.system = { ...s, mode, reserved: -1, mstatus: (mstatus & ~(MIE | MPP | (machine ? 0 : MPRV))) | (mstatus & MPIE ? MIE : 0) | MPIE }
    this.next = this.even(s.mepc)
  }
  private supervisorReturn(i: Instr): void {
    const s = this.system, { mstatus } = s
    if (!s.mode) throw this.illegal(i, 'sret does not work in user mode')
    if (s.mode === 1 && mstatus & TSR) throw this.illegal(i, 'TSR in mstatus forbids sret in supervisor mode')
    this.system = { ...s, mode: mstatus & SPP ? 1 : 0, reserved: -1, mstatus: (mstatus & ~(SIE | SPP | MPRV)) | (mstatus & SPIE ? SIE : 0) | SPIE }
    this.next = this.even(s.sepc)
  }
  /** An address that instructions can have. */
  private even(address: number): number { return (address & (this.compressed ? ~1 : ~3)) >>> 0 }

  illegal(i: Instr, why = ''): Fault { return new Fault(`Illegal instruction 0x${hex(i.raw, 2 * i.size)}${why && `: ${why}`}`, { cause: CAUSE.illegal, value: i.raw }) }

  /** The regions of the memory protection. */
  get regions(): Rule[] { return rulesOf(this.system.config, this.system.addresses) }

  private prepareRules(): void {
    const { config, addresses } = this.system
    if (this.rulesFor === config && this.rulesAt === addresses) return
    this.rules = rulesOf(config, addresses)
    this.locked = this.rules.some((r) => r.locked)
    this.rulesFor = config
    this.rulesAt = addresses
  }
  /** The mode whose rights count. With MPRV, loads and stores have those of the mode that mret goes to. */
  private modeFor(right: number): number { const { mode, mstatus } = this.system; return right !== EXECUTE && mstatus & MPRV && mode === 3 ? (mstatus & MPP) >> 11 : mode }
  /** `address` is where something is in memory. */
  private checkRules(address: number, size: number, right: number): boolean {
    this.prepareRules()
    return permits(this.rules, this.modeFor(right) < 3, address, size, right)
  }
  /** `at` is where the address that the program uses is in memory. */
  private protect(address: number, size: number, right: number, at: number): void {
    if (this.checkRules(at, size, right)) return
    const what = right === READ ? 'Load' : right === WRITE ? 'Store' : 'Instruction', { mode } = this.system
    throw new Fault(`${what} access fault: the memory protection does not allow ${mode < 3 ? `${modeName(mode)} mode` : 'this'} at 0x${hex(address)}${this.rules.length ? '' : `. Without any entry in pmpcfg0, ${modeName(mode)} mode can use no memory at all`}`, { cause: right === READ ? CAUSE.load : right === WRITE ? CAUSE.store : CAUSE.fetch, value: address })
  }

  /** Where an address of the program is in memory. In machine mode, and without page tables, that is the address itself. */
  private locate(address: number, right: number): number {
    const { satp, mstatus } = this.system
    if (!isPaged(satp)) return address
    const mode = this.modeFor(right)
    if (mode === 3) return address
    this.prepareRules()
    const number = address >>> 12, flags = mstatus & (SUM | MXR), slot = (number & 63) * 8 + right, t = this.translations[slot]
    if (t && t.page === number && t.satp === satp && t.mode === mode && t.flags === flags && t.rules === this.rules && this.word(t.second) === t.secondValue && (t.first === t.second || this.word(t.first) === t.firstValue)) return t.base + (address & 0xfff)
    this.trail = []
    const found = walk(satp, address, { right, user: !mode, sum: (mstatus & SUM) !== 0, mxr: (mstatus & MXR) !== 0 }, this.entry)
    const [what, page, access] = right === READ ? ['Load', CAUSE.loadPage, CAUSE.load] as const : right === WRITE ? ['Store', CAUSE.storePage, CAUSE.store] as const : ['Instruction', CAUSE.fetchPage, CAUSE.fetch] as const
    if (typeof found !== 'number') throw new Fault(`${what} ${found.table < 0 ? 'page' : 'access'} fault at 0x${hex(address)}: ${found.why}`, { cause: found.table < 0 ? page : access, value: address })
    if (found >= 2 ** 32) throw new Fault(`${what} access fault: 0x${hex(address)} is at 0x${found.toString(16)}, where there is no memory`, { cause: access, value: address })
    const [first, firstValue, second = first, secondValue = firstValue] = this.trail
    this.translations[slot] = { page: number, satp, mode, flags, rules: this.rules, first, firstValue, second, secondValue, base: found - (address & 0xfff) }
    return found
  }
  /** An entry of a page table. The memory protection has to allow supervisor mode to load it. */
  private readonly entry = (at: number): number | null => {
    if (at >= 2 ** 32 || this.peek(at) === null || this.peek(at + 3) === null) return null
    this.prepareRules()
    if (!permits(this.rules, true, at, 4, READ)) return null
    const value = this.word(at)
    this.trail.push(at, value)
    return value
  }
  /** Whether sc.w would store at this address. */
  holds(address: number): boolean { try { return this.system.reserved >= 0 && this.system.reserved === this.locate(address, WRITE) } catch { return false } }
  /** What the page tables map now. */
  get mapped(): Range[] { const list = isPaged(this.system.satp) ? rangesOf(this.system.satp, this.entry) : []; this.trail = []; return list }

  /** The value of a control and status register, or null if there is none with this number. */
  private csr(n: number): number | null {
    const s = this.system
    const low = (v: bigint) => Number(v & 0xffffffffn), high = (v: bigint) => Number((v >> 32n) & 0xffffffffn)
    const cycles = () => BigInt(this.executed + s.skipped) + s.cycles, retired = () => BigInt(this.executed - s.trapped) + s.retired
    if (n >= CSRS.pmpaddr0 && n <= CSRS.pmpaddr15) return s.addresses[n - CSRS.pmpaddr0]
    if (n >= CSRS.pmpcfg0 && n <= CSRS.pmpcfg3) return s.config.slice(4 * (n - CSRS.pmpcfg0), 4 * (n - CSRS.pmpcfg0) + 4).reduceRight((v, b) => v * 256 + b, 0)
    switch (n) {
      case 1: return this.fcsr & 31
      case 2: return this.fcsr >> 5
      case 3: return this.fcsr
      case CSRS.vstart: return this.settings.vstart
      case CSRS.vxsat: return this.vcsr & 1
      case CSRS.vxrm: return this.vcsr >> 1
      case CSRS.vcsr: return this.vcsr
      case CSRS.vl: return this.settings.vl
      case CSRS.vtype: return this.settings.vtype
      case CSRS.vlenb: return VLENB
      case CSRS.cycle: case CSRS.mcycle: return low(cycles())
      case CSRS.cycleh: case CSRS.mcycleh: return high(cycles())
      case CSRS.instret: case CSRS.minstret: return low(retired())
      case CSRS.instreth: case CSRS.minstreth: return high(retired())
      case CSRS.time: return low(this.time)
      case CSRS.timeh: return high(this.time)
      // Bit 31 tells that floating-point or vector registers have changed.
      case CSRS.mstatus: return (s.mstatus | dirty(s.mstatus)) >>> 0
      // 32 bits, and the letters A, F, D, I, M, S, U, V and perhaps C.
      case CSRS.misa: return 0x40341129 + (this.compressed ? 4 : 0)
      case CSRS.mie: return s.mie
      case CSRS.mtvec: return s.mtvec
      case CSRS.mcounteren: return s.mcounteren
      case CSRS.mscratch: return s.mscratch
      case CSRS.mepc: return this.even(s.mepc)
      case CSRS.medeleg: return s.medeleg
      case CSRS.mideleg: return s.mideleg
      case CSRS.sstatus: return ((s.mstatus & SSTATUS) | dirty(s.mstatus)) >>> 0
      case CSRS.sie: return s.mie & s.mideleg
      case CSRS.sip: return this.waiting & s.mideleg
      case CSRS.stvec: return s.stvec
      case CSRS.scounteren: return s.scounteren
      case CSRS.sscratch: return s.sscratch
      case CSRS.sepc: return this.even(s.sepc)
      case CSRS.scause: return s.scause
      case CSRS.stval: return s.stval
      case CSRS.satp: return s.satp
      case CSRS.mcause: return s.mcause
      case CSRS.mtval: return s.mtval
      case CSRS.mip: return this.waiting
      case CSRS.mstatush: case CSRS.mvendorid: case CSRS.marchid: case CSRS.mimpid: case CSRS.mhartid: return 0
      default: return null
    }
  }
  private setCsr(n: number, v: number): void {
    const s = this.system
    /** Changes one half of a counter. The instruction that writes it is not counted. */
    const half = (now: bigint, added: bigint, upper: boolean) => { const w = BigInt(v); return added + (upper ? (w << 32n) | (now & 0xffffffffn) : ((now >> 32n) << 32n) | w) - now - 1n }
    if (n >= CSRS.pmpaddr0 && n <= CSRS.pmpaddr15) {
      const k = n - CSRS.pmpaddr0
      if (!isAddressLocked(s.config, k)) this.system = { ...s, addresses: s.addresses.map((a, j) => (j === k ? v : a)) }
      return
    }
    if (n >= CSRS.pmpcfg0 && n <= CSRS.pmpcfg3) {
      const first = 4 * (n - CSRS.pmpcfg0)
      this.system = { ...s, config: s.config.map((c, k) => (k >= first && k < first + 4 && !isLocked(s.config, k) ? (v >>> (8 * (k - first))) & 0x9f : c)) }
      return
    }
    switch (n) {
      case 1: this.fcsr = (this.fcsr & ~31) | (v & 31); break
      case 2: this.fcsr = (this.fcsr & 31) | ((v & 7) << 5); break
      case 3: this.fcsr = v & 255; break
      case CSRS.vstart: this.settings = { ...this.settings, vstart: v & (VLEN - 1) }; this.markVector(); return
      case CSRS.vxsat: this.vcsr = (this.vcsr & 6) | (v & 1); this.markVector(); return
      case CSRS.vxrm: this.vcsr = (this.vcsr & 1) | ((v & 3) << 1); this.markVector(); return
      case CSRS.vcsr: this.vcsr = v & 7; this.markVector(); return
      case CSRS.mstatus: {
        // There is no mode 2.
        const mode = v & MPP
        this.system = { ...s, mstatus: (v & STATUS & ~MPP) | (mode === 2 << 11 ? s.mstatus & MPP : mode) }
        return
      }
      case CSRS.mie: this.system = { ...s, mie: v & (S_INTERRUPTS | (1 << SOFTWARE) | (1 << TIMER) | (1 << EXTERNAL)) }; return
      case CSRS.mip: this.system = { ...s, asked: v & S_INTERRUPTS }; return
      case CSRS.medeleg: this.system = { ...s, medeleg: v & DELEGABLE }; return
      case CSRS.mideleg: this.system = { ...s, mideleg: v & S_INTERRUPTS }; return
      case CSRS.sstatus: this.system = { ...s, mstatus: (s.mstatus & ~SSTATUS) | (v & SSTATUS) }; return
      case CSRS.sie: this.system = { ...s, mie: (s.mie & ~s.mideleg) | (v & s.mideleg) }; return
      // Supervisor mode can only ask for the software interrupt, and only if it is its own.
      case CSRS.sip: { const mine = s.mideleg & (1 << S_SOFTWARE); this.system = { ...s, asked: (s.asked & ~mine) | (v & mine) }; return }
      case CSRS.scounteren: this.system = { ...s, scounteren: v & 7 }; return
      case CSRS.sscratch: this.system = { ...s, sscratch: v }; return
      case CSRS.sepc: this.system = { ...s, sepc: v & ~1 }; return
      case CSRS.scause: this.system = { ...s, scause: v }; return
      case CSRS.stval: this.system = { ...s, stval: v }; return
      case CSRS.satp: this.system = { ...s, satp: v }; return
      case CSRS.mtvec: case CSRS.stvec:
        if (v & 2) throw new Fault(`${n === CSRS.mtvec ? 'mtvec' : 'stvec'} needs an address that is a multiple of 4, but got 0x${hex(v)}. Put .balign 4 before the handler. Bit 0 may be 1 for a table of handlers`)
        this.system = n === CSRS.mtvec ? { ...s, mtvec: v } : { ...s, stvec: v }
        return
      case CSRS.mcounteren: this.system = { ...s, mcounteren: v & 7 }; return
      case CSRS.mscratch: this.system = { ...s, mscratch: v }; return
      case CSRS.mepc: this.system = { ...s, mepc: v & ~1 }; return
      case CSRS.mcause: this.system = { ...s, mcause: v }; return
      case CSRS.mtval: this.system = { ...s, mtval: v }; return
      case CSRS.mcycle: case CSRS.mcycleh: this.system = { ...s, cycles: half(BigInt(this.executed + s.skipped) + s.cycles, s.cycles, n === CSRS.mcycleh) }; return
      case CSRS.minstret: case CSRS.minstreth: this.system = { ...s, retired: half(BigInt(this.executed - s.trapped) + s.retired, s.retired, n === CSRS.minstreth) }; return
      // The others can be written, but do not change.
      default: return
    }
    this.system = { ...s, mstatus: s.mstatus | FS }
  }

  // ---- devices ------------------------------------------------------------

  private isDevice(a: number): boolean { return (a >= CLINT && a < CLINT + 0x10000) || (a >= UART && a < UART + 0x100) || (a >= PLIC && a < PLIC + PLIC_SIZE) || (a >= FINISHER && a < FINISHER + 0x1000) }
  private noRegister(address: number, size: number): Fault { return new Fault(`The simulator has no register of ${size} byte${size > 1 ? 's' : ''} at 0x${hex(address)}. It has msip, mtimecmp and mtime of the timer, the 8 registers of the serial port, which are bytes, the interrupt controller for one core, and the word that ends the program`) }
  private readDevice(a: number, size: number): number {
    const s = this.system, half = (v: bigint) => Number((a & 4 ? v >> 32n : v) & 0xffffffffn)
    if (size === 4) {
      if (a === MSIP) return s.software ? 1 : 0
      if (a >> 3 === MTIMECMP >> 3) return half(s.compare)
      if (a >> 3 === MTIME >> 3) return half(this.time)
      const found = a >= PLIC && a < PLIC + PLIC_SIZE ? readPlic(s.plic, a - PLIC, this.serialAsks) : null
      if (found) {
        if (found[1] !== s.plic) this.system = { ...s, plic: found[1] }
        return found[0]
      }
    }
    if (size === 1 && a >= UART && a < UART + 8) {
      const [v, port] = readPort(s.port, a - UART, this.unread, this.input[s.port.taken])
      this.setPort(port)
      return v
    }
    throw this.noRegister(a, size)
  }
  private writeDevice(a: number, size: number, v: number): void {
    const s = this.system
    const half = (old: bigint) => (a & 4 ? (BigInt(v) << 32n) | (old & 0xffffffffn) : ((old >> 32n) << 32n) | BigInt(v))
    if (size === 4) {
      if (a === MSIP) { this.system = { ...s, software: (v & 1) !== 0 }; return }
      if (a >> 3 === MTIMECMP >> 3) { this.system = { ...s, compare: half(s.compare) }; return }
      if (a >> 3 === MTIME >> 3) { const now = this.time; this.system = { ...s, time: (s.time + half(now) - now - 1n) & M64 }; return }
      if (a === FINISHER) {
        const code = (v & 0xffff) === 0x5555 ? 0 : (v & 0xffff) === 0x3333 ? v >> 16 : null
        if (code !== null) { this.stopped = { kind: 'exit', message: code ? `Program exited with code ${code}.` : 'Program exited.' }; return }
        throw new Fault(`0x${hex(v)} does not end the program. Store 0x5555, or 0x3333 with a code in the upper half`)
      }
      const plic = a >= PLIC && a < PLIC + PLIC_SIZE ? writePlic(s.plic, a - PLIC, v) : null
      if (plic) { this.system = { ...s, plic }; return }
    }
    // A word or halfword sends its lowest byte.
    if (a === UART || (size === 1 && a > UART && a < UART + 8)) {
      if (a === UART + 4 && v & 0x10) throw new Fault('The simulator does not have the test mode of the serial port, bit 4 at 0x10000004, in which it receives what it sends')
      this.setPort(writePort(s.port, a - UART, v & 0xff))
      if (a === UART && sends(s.port)) this.send(v & 0xff)
      return
    }
    throw this.noRegister(a, size)
  }
  /** Changes the serial port. If it asked for an interrupt before, the controller has noted that. */
  private setPort(port: Port): void {
    const s = this.system
    if (port === s.port) return
    const pending = isPending(s.plic, this.serialAsks)
    this.system = { ...s, port }
    if (pending && !isPending(s.plic, this.serialAsks)) this.system = { ...this.system, plic: { ...s.plic, latched: true } }
  }
  /** Prints a byte. A character outside ASCII appears when its last byte arrives. */
  private send(byte: number): void {
    const before = this.system.partial
    const { partial, text } = decodeByte(before, byte)
    this.output += text
    if (partial.length || before.length) this.system = { ...this.system, partial }
  }

  /** Gives the program what somebody typed. */
  type(text: string): void { this.input.push(...new TextEncoder().encode(text)) }
  /** The next byte of the input, which must be there. */
  private take(): number {
    const { port } = this.system
    this.setPort({ ...port, taken: port.taken + 1 })
    return this.input[port.taken]
  }
  /** Takes a line without its end. It also appears in the output, as in a terminal. */
  private typedLine(): number[] {
    if (this.input.indexOf(10, this.system.port.taken) < 0) throw new NeedsInput()
    const line: number[] = []
    for (;;) {
      const b = this.take()
      this.send(b)
      if (b === 10) return line
      line.push(b)
    }
  }
  /** The number that a line begins with, or 0. */
  private typedNumber(pattern: RegExp): number { return Number(pattern.exec(String.fromCharCode(...this.typedLine()))?.[0] ?? 0) }

  // ---- memory -------------------------------------------------------------

  peek(address: number): number | null {
    const a = address >>> 0
    if (a >= RAM_BASE && a < this.ramEnd) return this.ram[a - RAM_BASE]
    if (a >= CODE_BASE && a < this.codeEnd) return this.code[a - CODE_BASE]
    return null
  }

  private aligned(address: number, size: number, what: string): void {
    if (address % size) throw new Fault(`${what} address misaligned: 0x${hex(address)} is not a multiple of ${size}`, { cause: what === 'Load' ? CAUSE.loadAlign : CAUSE.storeAlign, value: address })
  }

  /** For messages: where an address is, if it is somewhere else in memory. */
  private moved(address: number, at: number): string { return address === at ? '' : `, which is 0x${hex(at)} in memory` }

  private read(address: number, size: number): number {
    this.aligned(address, size, 'Load')
    const at = this.locate(address, READ)
    this.protect(address, size, READ, at)
    if (this.isDevice(at)) return this.readDevice(at, size)
    let v = 0
    for (let k = size - 1; k >= 0; k--) {
      const b = this.peek(at + k)
      if (b === null) throw new Fault(`Load access fault: nothing is mapped at 0x${hex(address)}${this.moved(address, at)}`, { cause: CAUSE.load, value: address })
      v = (v << 8) | b
    }
    return v >>> 0
  }

  /** Of 8 bytes, the upper four come from `high`. */
  private write(address: number, size: number, value: number, high = 0): void {
    this.aligned(address, size, 'Store')
    const at = this.locate(address, WRITE)
    this.protect(address, size, WRITE, at)
    if (this.isDevice(at)) { this.writeDevice(at, size, value); return }
    if (at < RAM_BASE || at + size > this.ramEnd) {
      const code = at >= CODE_BASE && at < this.codeEnd
      throw new Fault(`Store access fault: ${code ? `0x${hex(address)} is in the program, which is read-only` : `nothing is mapped at 0x${hex(address)}`}${this.moved(address, at)}`, { cause: CAUSE.store, value: address })
    }
    const { reserved } = this.system
    if (reserved >= 0 && at < reserved + 4 && at + size > reserved) this.system = { ...this.system, reserved: -1 }
    const o = at - RAM_BASE
    const change = { address: at, old: this.ram.slice(o, o + size) }
    // Only an instruction for vectors stores more than once.
    if (this.writes === NONE) this.writes = [change]; else this.writes.push(change)
    for (let k = 0; k < size; k++) this.ram[o + k] = (k < 4 ? value : high) >>> (8 * (k & 3))
  }

  /** Stores any number of bytes for a service. */
  private writeBytes(address: number, bytes: number[]): void {
    // Neighbours need not be next to each other in memory.
    const places = bytes.map((_, k) => {
      const each = (address + k) >>> 0, at = this.locate(each, WRITE)
      this.protect(each, 1, WRITE, at)
      if (at < RAM_BASE || at >= this.ramEnd) throw new Fault(`Store access fault: the ${bytes.length} bytes at 0x${hex(address)} are not all in RAM`, { cause: CAUSE.store, value: each })
      return at
    })
    const { reserved } = this.system
    if (reserved >= 0 && places.some((at) => at >= reserved && at < reserved + 4)) this.system = { ...this.system, reserved: -1 }
    this.writes = places.map((at, k) => {
      const o = at - RAM_BASE, old = this.ram.slice(o, o + 1)
      this.ram[o] = bytes[k]
      return { address: at, old }
    })
  }

  /** Loads a word that an atomic instruction is going to replace. All that can go wrong counts as a failed store. */
  private readForStore(address: number): number {
    this.aligned(address, 4, 'Store')
    const at = this.locate(address, WRITE)
    this.protect(address, 4, WRITE, at)
    if (!this.checkRules(at, 4, READ)) throw new Fault(`Store access fault: an atomic instruction also loads, which the memory protection does not allow at 0x${hex(address)}`, { cause: CAUSE.store, value: address })
    if (this.isDevice(at)) throw new Fault(`Store access fault: 0x${hex(address)} belongs to a device, and atomic instructions work only in memory`, { cause: CAUSE.store, value: address })
    if (at < RAM_BASE || at >= this.ramEnd) this.write(address, 4, 0)
    return this.word(at)
  }
  /** lr.w, sc.w, and the instructions that load, calculate and store in one step. */
  private atomic(i: Instr): void {
    const { r } = this, address = r[i.rs1], b = r[i.rs2]
    if (i.op === 'lr.w') {
      this.aligned(address, 4, 'Load')
      const at = this.locate(address, READ)
      this.protect(address, 4, READ, at)
      if (this.isDevice(at)) throw new Fault(`Load access fault: 0x${hex(address)} belongs to a device, and lr.w works only in memory`, { cause: CAUSE.load, value: address })
      r[i.rd] = this.read(address, 4)
      this.system = { ...this.system, reserved: at }
      return
    }
    const old = this.readForStore(address)
    if (i.op === 'sc.w') {
      const holds = this.system.reserved === this.locate(address, WRITE)
      if (holds) this.write(address, 4, b)
      // It ends the reservation, whether it stores or not.
      if (this.system.reserved >= 0) this.system = { ...this.system, reserved: -1 }
      r[i.rd] = holds ? 0 : 1
      return
    }
    this.write(address, 4, combine(i.op, old, b) >>> 0)
    r[i.rd] = old
  }

  private fetch(pc: number): Instr {
    // In machine mode, only locked entries matter.
    this.prepareRules()
    if (this.system.mode === 3 && !this.locked) return this.instruction(pc)
    const at = this.locate(pc, EXECUTE)
    this.protect(pc, this.compressed ? 2 : 4, EXECUTE, at)
    if (!this.compressed) return this.instruction(at, pc)
    const half = this.peek(at)
    if (half === null || isShort(half)) return this.instruction(at, pc)
    // The second half may be on another page.
    const rest = (pc + 2) >>> 0, next = this.locate(rest, EXECUTE)
    this.protect(rest, 2, EXECUTE, next)
    if (next === at + 2) return this.instruction(at, pc)
    const bytes = [at, at + 1, next, next + 1].map((a) => this.peek(a))
    if (bytes.includes(null)) throw new Fault(`Instruction access fault: nothing is mapped at 0x${hex(rest)}`, { cause: CAUSE.fetch, value: rest })
    return decode(bytes.reduceRight<number>((v, b) => v * 256 + b!, 0))
  }
  /** The instruction at a place in memory. `address` is what the program calls it. */
  private instruction(pc: number, address = pc): Instr {
    const o = pc - CODE_BASE
    const cached = this.cache[o >>> 1]
    if (cached && o >= 0 && o < this.code.length) return cached
    if (o >= this.codeLength && o < CODE_SIZE) throw new Fault('Execution ran past the end of the program. End with an exit ecall (a7 = 10), or return with ret')
    // Data can be executed, but it can also change, so only code is cached.
    let raw = 0
    // The lowest two bits tell whether two more bytes belong to it.
    const size = this.compressed && isShort(this.peek(pc) ?? 3) ? 2 : 4
    for (let k = size - 1; k >= 0; k--) {
      const b = this.peek(pc + k)
      if (b === null) throw new Fault(`Instruction access fault: nothing is mapped at 0x${hex(address)}${this.moved(address, pc)}`, { cause: CAUSE.fetch, value: address })
      raw = (raw << 8) | b
    }
    const i: Instr = size === 4 && isShort(raw) ? { op: 'illegal', format: 'illegal', rd: 0, rs1: 0, rs2: 0, imm: 0, raw: raw >>> 0, size } : decode(raw)
    if (o >= 0 && o < this.code.length) this.cache[o >>> 1] = i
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
    if (target & 3 && !this.compressed) throw new Fault(`Instruction address misaligned: 0x${hex(target)} is not a multiple of 4, and the program does not use the C extension`, { cause: CAUSE.jump, value: target >>> 0 })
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
      case 'clmul': r[rd] = clmul(a, b)[0]; return
      case 'clmulh': r[rd] = clmul(a, b)[1]; return
      // Bits 31 to 62 of the 63.
      case 'clmulr': { const [low, high] = clmul(a, b); r[rd] = (high << 1) | (low >>> 31); return }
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
      case 'fence':
        if (i.raw === PAUSE && !this.unread && this.inLibrary(pc) && this.idle(false) !== 'ready') throw new NeedsInput()
        return
      case 'lr.w': case 'sc.w': case 'amoswap.w': case 'amoadd.w': case 'amoxor.w': case 'amoand.w': case 'amoor.w': case 'amomin.w': case 'amomax.w': case 'amominu.w': case 'amomaxu.w': this.atomic(i); return
      // Code from RAM is read again each time, so new instructions are always seen.
      case 'fence.i': return
      case 'flh': this.checkFloat(i); this.f[rd] = boxHalf(this.read((a + imm) >>> 0, 2)); this.markFloat(); return
      case 'fsh': this.checkFloat(i); this.write((a + imm) >>> 0, 2, Number(this.f[i.rs2] & 0xffffn)); return
      case 'flw': this.checkFloat(i); this.f[rd] = box(this.read((a + imm) >>> 0, 4)); this.markFloat(); return
      case 'fsw': this.checkFloat(i); this.write((a + imm) >>> 0, 4, Number(this.f[i.rs2] & 0xffffffffn)); return
      case 'fld': {
        this.checkFloat(i)
        const at = (a + imm) >>> 0
        this.aligned(at, 8, 'Load')
        this.protect(at, 8, READ, this.locate(at, READ))
        const low = this.read(at, 4)
        this.f[rd] = (BigInt(this.read(at + 4, 4)) << 32n) | BigInt(low)
        this.markFloat()
        return
      }
      case 'fsd': { this.checkFloat(i); const v = this.f[i.rs2]; this.write((a + imm) >>> 0, 8, Number(v & 0xffffffffn), Number(v >> 32n)); return }
      case 'csrrw': case 'csrrs': case 'csrrc': case 'csrrwi': case 'csrrsi': case 'csrrci': this.control(i); return
      case 'ecall':
        {
          const cause = CAUSE.userCall + this.system.mode
          if (this.handles(this.target(cause))) throw new Fault('ecall', { cause, value: 0 })
        }
        this.service()
        return
      case 'mret': this.machineReturn(i); return
      case 'sret': this.supervisorReturn(i); return
      // Every access looks into the tables, so nothing old has to be forgotten.
      case 'sfence.vma':
        if (!this.system.mode) throw this.illegal(i, 'sfence.vma does not work in user mode')
        if (this.system.mode === 1 && this.system.mstatus & TVM) throw this.illegal(i, 'TVM in mstatus forbids sfence.vma in supervisor mode')
        return
      case 'wfi':
        if (!this.system.mode) throw this.illegal(i, 'wfi does not work in user mode')
        if (this.system.mode === 1 && this.system.mstatus & TW) throw this.illegal(i, 'TW in mstatus forbids wfi in supervisor mode')
        switch (this.idle(true)) {
          case 'input': throw new NeedsInput()
          case 'never': this.stopped = { kind: 'loop', message: `wfi waits for an interrupt, but none can arrive.${this.system.mie & (1 << EXTERNAL) ? ` Serial port: ${this.serialState}.` : ''}` }
        }
        return
      case 'ebreak':
        if (i.size === 4 && this.system.mode && this.around(pc)) this.semihost()
        else if (this.handles(this.target(CAUSE.breakpoint))) throw new Fault('ebreak', { cause: CAUSE.breakpoint, value: pc })
        else this.stopped = { kind: 'breakpoint', message: 'Hit ebreak.' }
        return
      default: if (i.floats) { this.float(i); return } if (i.format === 'vector') { this.vector(i); return } throw this.illegal(i)
    }
  }

  /** Whether an ebreak is a semihosting call. */
  private around(pc: number): boolean { const at = this.place; return at % 4096 >= 4 && at % 4096 < 4092 && this.pc === pc && this.word(at - 4) === SEMIHOST_BEFORE && this.word(at + 4) === SEMIHOST_AFTER }

  private float(i: Instr): void {
    const { f, r } = this
    this.checkFloat(i)
    const rounding = i.rm === DYNAMIC ? this.fcsr >> 5 : i.rm ?? 0
    if (rounding >= ROUNDING.length) throw this.illegal(i, `it rounds with the mode in frm, and ${rounding} is not a mode`)
    const { value, flags } = calculate(i.op, i.floats!.includes('1') ? f[i.rs1] : BigInt(r[i.rs1]), f[i.rs2], f[i.rs3 ?? 0], rounding)
    if (i.floats!.includes('d')) f[i.rd] = value; else r[i.rd] = Number(value)
    this.fcsr |= flags
    this.markFloat()
  }
  private checkFloat(i: Instr): void { if (!(this.system.mstatus & FS)) throw this.illegal(i, 'floating point is off. Bits 13 and 14 of mstatus turn it on') }
  /** Notes in mstatus that floating-point registers have changed. */
  private markFloat(): void { if ((this.system.mstatus & FS) !== FS) this.system = { ...this.system, mstatus: this.system.mstatus | FS } }

  private vector(i: Instr): void {
    this.checkVector(i)
    if (isFloating(i.op)) this.checkFloat(i)
    const { fcsr } = this
    executeVector(i, this)
    this.markVector()
    if (this.fcsr !== fcsr || i.op === 'vfmv.f.s') this.markFloat()
  }
  private checkVector(i: Instr): void { if (!(this.system.mstatus & VS)) throw this.illegal(i, 'vectors are off. Bits 9 and 10 of mstatus turn them on') }
  private markVector(): void { if ((this.system.mstatus & VS) !== VS) this.system = { ...this.system, mstatus: this.system.mstatus | VS } }
  /** An element of a vector in memory. */
  loadElement(address: number, size: number): bigint {
    if (size < 8) return BigInt(this.read(address, size))
    this.aligned(address, 8, 'Load')
    this.protect(address, 8, READ, this.locate(address, READ))
    const low = this.read(address, 4)
    return (BigInt(this.read(address + 4, 4)) << 32n) | BigInt(low)
  }
  storeElement(address: number, size: number, value: bigint): void { this.write(address, size, Number(value & 0xffffffffn), Number(value >> 32n)) }
  isTrap(e: unknown): boolean { return e instanceof Fault && e.trap !== undefined }

  /** Reads and changes a control and status register. */
  private control(i: Instr): void {
    const { op, imm: n } = i, { mode, mcounteren, scounteren, mstatus } = this.system
    if (mode < modeOf(n)) throw this.illegal(i, `${modeName(mode)} mode cannot use the registers of ${modeName(modeOf(n))} mode`)
    const old = this.csr(n)
    if (old === null) throw this.illegal(i, `the simulator has no control and status register 0x${hex(n, 3)}`)
    if (n <= 3) this.checkFloat(i)
    if (isVectorCsr(n)) this.checkVector(i)
    // The registers of user mode for counting come one after the other, as do the bits that allow them.
    if (mode < 3 && n >= CSRS.cycle && n < CSRS.mvendorid && !isVectorCsr(n)) for (const [name, allowed] of [['mcounteren', mcounteren], ...(mode ? [] : [['scounteren', scounteren]])] as [string, number][]) if (!(allowed & (1 << (n & 3)))) throw this.illegal(i, `${name} does not allow ${modeName(mode)} mode to read this counter`)
    if (n === CSRS.satp && mode === 1 && mstatus & TVM) throw this.illegal(i, 'TVM in mstatus forbids supervisor mode to use satp')
    // Setting or clearing nothing is only reading.
    if (/^csrrw/.test(op) || i.rs1) {
      if (isReadOnly(n)) throw this.illegal(i, 'this register is read-only')
      const v = i.format === 'csrImm' ? i.rs1 : this.r[i.rs1]
      // An interrupt that a device asks for is only read, and not written back.
      const before = n === CSRS.mip ? this.system.asked : old
      this.setCsr(n, (/^csrrw/.test(op) ? v : /^csrrs/.test(op) ? before | v : before & ~v) >>> 0)
    }
    this.r[i.rd] = old
  }

  private word(address: number): number {
    const o = address - RAM_BASE, { ram } = this
    if (o >= 0 && address + 4 <= this.ramEnd) return (ram[o] | (ram[o + 1] << 8) | (ram[o + 2] << 16) | (ram[o + 3] << 24)) >>> 0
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
      case 5: this.r[A0] = Math.max(-(2 ** 31), Math.min(2 ** 31 - 1, this.typedNumber(/^\s*[+-]?\d+/))); return
      case 6: this.f[A0] = box(singleBits(this.typedNumber(DECIMAL))); this.markFloat(); return
      case 7: this.f[A0] = doubleBits(this.typedNumber(DECIMAL)); this.markFloat(); return
      case 8: {
        const size = this.r[A1] | 0
        if (size < 1) throw new Fault(`Reading a line (a7 = 8) needs the size of the buffer in a1, but a1 is ${size}`)
        // As fgets in C does: the end of the line belongs to it, if there is room. The rest of a longer line stays for the next call.
        const start = this.system.port.taken, end = this.input.indexOf(10, start)
        if (size > 1 && end < 0) throw new NeedsInput()
        const line = this.input.slice(start, Math.min(end + 1, start + size - 1))
        this.writeBytes(a0, [...line, 0])
        for (const b of line) { this.take(); this.send(b) }
        return
      }
      case 10: this.stopped = { kind: 'exit', message: 'Program exited.' }; return
      case 12: if (!this.unread) throw new NeedsInput(); this.r[A0] = this.take(); this.send(this.r[A0]); return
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
      default: throw new Fault(`a7 = ${n | 0} is not a simulator service (1 integer, 2 float, 3 double, 4 string, 5 to 8 and 12 read input, 10 exit, 11 character, 34 hex, 35 binary, 36 unsigned, 64 write, 93 exit with code)`)
    }
  }

  private semihost(): void {
    const [op, arg] = [this.r[A0], this.r[A1]]
    switch (op) {
      case 0x03: this.output += String.fromCharCode(this.read(arg, 1)); return
      case 0x04: this.output += this.text(arg); return
      case 0x07: if (!this.unread) throw new NeedsInput(); this.r[A0] = this.take(); return
      case 0x18: case 0x20: this.stopped = { kind: 'exit', message: 'Program exited (semihosting).' }; return
      default: throw new Fault(`Semihosting operation 0x${hex(op, 2)} is not supported`)
    }
  }
}

/** Types lines into a program: the first at once, and each of the others when it waits for input. Returns a function for the next step. */
export function typist(m: Machine, input = ''): () => boolean {
  const lines = input.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const next = () => { m.type(lines.shift()!); m.stopped = null }
  if (lines.length) next()
  return () => {
    const more = m.step()
    if ((m.stopped as StopReason | null)?.kind !== 'input' || !lines.length) return more
    next()
    return true
  }
}
