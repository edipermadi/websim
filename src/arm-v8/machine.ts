import type { CoreMachine, MemWrite, StopReason } from '../arch'
import { hex } from '../core/bits'
import { Uart, UART_STATE } from '../core/uart'
import { formatFloat } from '../core/vfp'
import { ATOMICS, SYSTEM_REGISTERS, decode, systemRegister, type Instr } from './isa'
import { Gic, IRQ, MASK_FIQ, NoRegister, type Lines } from './gic'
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
const { nzcv: NZCV, tpidr_el0: TPIDR, tpidrro_el0: TPIDRRO, fpcr: FPCR, fpsr: FPSR, daif: DAIF } = SYSTEM_REGISTERS, DCZID = 0xd807
const M32 = 0xffffffffn, M64 = 0xffffffffffffffffn

/** The class of an exception, as in bits 31 to 26 of esr_el1. From EL1, aborts have the next higher number. */
const CLASS = { undefined: 0, system: 0x18, svc: 0x15, fetch: 0x20, pc: 0x22, data: 0x24, sp: 0x26, brk: 0x3c }
/** What the CPU tells the handler: class, details and address. */
interface Cause { ec: number; iss: number; far?: bigint }
class Fault extends Error {
  /** Without a cause it only exists in the simulator, and always stops the program. */
  constructor(message: string, readonly cause?: Cause) { super(message) }
}
const UNDEFINED: Cause = { ec: CLASS.undefined, iss: 0 }
const WRITES = 0x40, ALIGNMENT = 0x21, PERMISSION = 0x0f
/** Counts per second of the timer, as in QEMU. Here each instruction is one count. */
export const TIMER_HZ = 62500000
/** Waiting for longer than this is waiting forever. */
const FOREVER = 2 ** 52
/** Stops an instruction that needs input which has not arrived. It runs again later. */
class NeedsInput extends Error {}

export interface Image {
  code: Uint8Array
  data: Uint8Array
  entry: number
  /** Calls the C library, which then gets loaded too. */
  libc: boolean
  /** Has instructions for EL1, and starts there. */
  privileged: boolean
}
/** One of the two timers. It compares the counter with a value. */
export interface Timer { control: number; compare: bigint }
/** The state that belongs to exceptions and timers. It is replaced as a whole when it changes. */
export interface System {
  el: 0 | 1
  /** Whether EL1 uses its own stack pointer. */
  spsel: 0 | 1
  /** The four masks, as in spsr_el1: bits 9 to 6. */
  daif: number
  /** sp_el0 and sp_el1. The one in use is in x[31] instead. */
  stacks: readonly [bigint, bigint]
  vbar: bigint
  elr: bigint
  spsr: bigint
  esr: bigint
  far: bigint
  tpidr: bigint
  /** Counts that wfi has skipped, since nothing happens in them. */
  skipped: number
  /** The virtual timer, cntv, and the physical one, cntp. */
  timers: readonly [Timer, Timer]
  /** cntkctl_el1: what EL0 may use of the timers. */
  access: number
}
/** What vbar_el1 holds at the start: the vectors of the start code in QEMU. As long as they are in use, the simulator answers svc and stops at faults. */
export const FIRST_VECTORS = 0x40080800n
const MASKED = 0x3c0
const START: System = { el: 0, spsel: 0, daif: 0, stacks: [0n, 0n], vbar: FIRST_VECTORS, elr: 0n, spsr: 0n, esr: 0n, far: 0n, tpidr: 0n, skipped: 0, timers: [{ control: 0, compare: 0n }, { control: 0, compare: 0n }], access: 0 }
/** The system registers that hold a value of this state. */
const HELD: Record<number, 'vbar' | 'elr' | 'spsr' | 'esr' | 'far' | 'tpidr'> = Object.fromEntries((['vbar', 'elr', 'spsr', 'esr', 'far', 'tpidr'] as const).map((k) => [SYSTEM_REGISTERS[`${k}_el1`], k]))
interface Undo { pc: number; nzcv: number; system: System; thread: bigint; monitor: Monitor | null; writes: MemWrite[]; outLen: number; vectors: BigUint64Array | null; uart: Uint32Array | null; gic: Uint32Array | null }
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

/** One ARMv8-A core in AArch64 state, with EL0 and EL1. */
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
  /** Whether the program started at EL1. All others only know user mode. */
  privileged = false
  system: System = START
  /** The instruction that called the C library, and the function it called. */
  libraryCall = { from: 0, to: 0 }
  codeLength = 0
  output = ''
  executed = 0
  stopped: StopReason | null = null
  lastWrites: MemWrite[] = NONE

  private next = 0
  /** Where the last branch went. A number is not exact for addresses this high. */
  private target = 0n
  /** ldtr and sttr have the rights of EL0, also at EL1. */
  private asUser = false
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
  readonly gic = new Gic()
  private savedGic: Uint32Array | null = null

  get sp(): number { return Number(this.x[SP]) }
  /** Where the program returns to. With the C library that is exit, as after the start code of a C program. */
  get returnAddress(): number { return this.libc ? libcAddress('exit')! : RETURN_ADDRESS }
  /** Whether an address is in the code of the C library. */
  inLibrary(address: number): boolean { return this.libc && address >= LIBC_CODE && address < CODE_BASE + this.code.length }
  /** Whether the program handles exceptions itself. */
  get handles(): boolean { return this.privileged && this.system.vbar !== FIRST_VECTORS }
  private get user(): boolean { return this.privileged && this.system.el === 0 }
  get canUndo(): boolean { return this.depth > 0 }

  load(image: Image): void {
    this.libc = image.libc
    this.privileged = image.privileged
    this.system = image.privileged ? { ...START, el: 1, spsel: 1, daif: MASKED } : START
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
    this.gic.reset()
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
    this.savedUart = this.savedGic = null
    this.asUser = false
    const undo: Undo = { pc, nzcv: this.nzcv, system: this.system, thread: this.thread, monitor: this.monitor, writes: NONE, outLen: this.output.length, vectors: null, uart: null, gic: null }
    const slot = this.executed % HISTORY
    try {
      this.saved.set(this.x, 32 * slot)
      if (this.privileged && this.gic.on && this.interrupt(pc)) { this.lastWrites = NONE; this.commit(undo); return true }
      const i = this.fetch(pc)
      this.next = pc + 4
      if (i.kind === 'vector' || i.kind[0] === 'f' || i.kind === 'sysreg') undo.vectors = this.vectors.save()
      this.execute(i, pc)
      undo.writes = this.lastWrites = this.writes
      undo.uart = this.savedUart
      undo.gic = this.savedGic
      if (this.libc && this.inLibrary(this.next) && !this.inLibrary(pc)) this.libraryCall = { from: pc, to: this.next }
      this.commit(undo)
      const halt = this.stopped as StopReason | null
      if (!halt && this.next === pc) {
        // Only an interrupt can end this. The time until then has no effect, so it is skipped.
        const wait = this.idle(false)
        if (wait === 'input') this.stopped = { kind: 'input', message: 'Waiting for input.' }
        else if (wait === 'never') this.stopped = { kind: 'loop', message: 'Reached a branch to itself (idle loop).' }
      }
      if (!halt && this.next === RETURN_ADDRESS && !this.user) this.stopped = { kind: 'exit', message: `Program returned. x0 = ${BigInt.asIntN(64, this.x[0])}` }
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
      if (e.cause && this.handles) {
        this.enter(e.cause, this.exact(pc))
        this.commit(undo)
        if (this.next !== pc) return true
      }
      this.stopped = { kind: 'fault', message: `${this.next === pc && this.handles && e.cause ? 'The exception handler causes the same exception again. Check vbar_el1. ' : ''}${e.message} (at ${at(BigInt(pc))}${this.inLibrary(pc) ? `, in ${libcName(this.libraryCall.to) ?? 'the C library'}` : ''})` }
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
    const slot = this.executed % HISTORY
    const u = this.history[slot]
    this.x.set(this.saved.subarray(32 * slot, 32 * slot + 32))
    this.pc = u.pc
    this.nzcv = u.nzcv
    this.system = u.system
    if (u.vectors) this.vectors.restore(u.vectors)
    if (u.uart) this.uartState.set(u.uart)
    if (u.gic) this.gic.restore(u.gic)
    this.thread = u.thread
    this.monitor = u.monitor
    for (let k = u.writes.length - 1; k >= 0; k--) this.ram.set(u.writes[k].old, u.writes[k].address - RAM_BASE)
    this.output = this.output.slice(0, u.outLen)
    this.lastWrites = NONE
    this.stopped = null
    return true
  }

  /** The system registers of EL1 with their names. Both stack pointers are there, also the one in use. */
  systemValues(): [string, bigint][] {
    const { vbar, elr, spsr, esr, far, stacks, tpidr, el, spsel } = this.system
    const now = el & spsel
    return [['vbar_el1', vbar], ['elr_el1', elr], ['spsr_el1', spsr], ['esr_el1', esr], ['far_el1', far], ['sp_el0', now ? stacks[0] : this.x[SP]], ['sp_el1', now ? this.x[SP] : stacks[1]], ['tpidr_el1', tpidr]]
  }
  systemWords(): Uint32Array { return new Uint32Array(BigUint64Array.from(this.systemValues(), ([, v]) => v).buffer) }

  // ---- exceptions ---------------------------------------------------------

  private get status(): bigint { const { el, spsel, daif } = this.system; return BigInt(((this.nzcv << 28) | daif | (el << 2) | (el & spsel)) >>> 0) }
  /** Changes the level and the choice of the stack pointer. */
  private switchTo(el: 0 | 1, spsel: 0 | 1, change: Partial<System> = {}): void {
    const s = this.system
    const stacks: [bigint, bigint] = [...s.stacks]
    stacks[s.el & s.spsel] = this.x[SP]
    this.system = { ...s, ...change, el, spsel, stacks }
    this.x[SP] = stacks[el & spsel]
  }
  /** What the CPU writes down for the handler. */
  private describe(c: Cause, back: bigint): Partial<System> {
    const same = this.system.el === 1 && (c.ec === CLASS.fetch || c.ec === CLASS.data) ? 1 : 0
    return { elr: back, spsr: this.status, esr: BigInt((c.ec + same) * 2 ** 26 + 0x2000000 + c.iss), ...(c.far !== undefined ? { far: c.far } : {}) }
  }
  /** Goes to the handler. `back` is the address for eret. */
  private enter(c: Cause, back: bigint): void {
    const { el, spsel, vbar } = this.system
    this.switchTo(1, 1, { ...this.describe(c, back), daif: MASKED })
    this.next = Number(vbar) + (el ? spsel * 0x200 : 0x400)
  }
  /** The counter of both timers. */
  get count(): number { return this.executed + this.system.skipped }
  /** What control reads as: bit 2 tells that the time has come. */
  private timerState({ control, compare }: Timer): number { return control & 1 && this.count >= compare ? control | 4 : control }
  /** The signals that reach the interrupt controller. */
  private get lines(): Lines {
    const [virtual, physical] = this.system.timers
    return [(this.timerState(virtual) === 5 ? 1 << IRQ.timer : 0) | (this.timerState(physical) === 5 ? 1 << IRQ.physical : 0), this.uart.interrupts ? 2 : 0]
  }
  /** What waits to interrupt the CPU, for the page. */
  get interrupts(): { waiting: number; active: number[] } { return { waiting: this.gic.waiting(this.lines), active: this.gic.active } }
  /** Counts until the next timer fires, or null if none will. */
  get untilTimer(): number | null {
    const left = this.system.timers.filter((t) => (t.control & 3) === 1).map((t) => (t.compare > this.count + FOREVER ? Infinity : Math.max(0, Number(t.compare) - this.count)))
    const least = Math.min(...left)
    return least < Infinity ? least : null
  }
  /** Takes an interrupt that is not masked, before the instruction at pc. */
  private interrupt(pc: number): boolean {
    const { daif, el, spsel, vbar } = this.system
    const kind = this.gic.signal(this.lines)
    if (!kind || daif & kind) return false
    if (!this.handles) throw new Fault('An interrupt has arrived, but nothing handles it. Put the address of a vector table into vbar_el1 first')
    this.switchTo(1, 1, { elr: this.exact(pc), spsr: this.status, daif: MASKED })
    this.next = Number(vbar) + (el ? spsel * 0x200 : 0x400) + (kind === MASK_FIQ ? 0x100 : 0x80)
    return true
  }
  /** Waits for an interrupt: goes to the time when the next one comes. wfi also ends for one that daif masks. */
  private idle(alsoMasked: boolean): 'ready' | 'input' | 'never' {
    if (!this.privileged || !this.gic.on) return 'never'
    const reaches = ([a, b]: Lines) => { const kind = this.gic.signal([a, b]); return kind !== 0 && (alsoMasked || !(this.system.daif & kind)) }
    const [low, high] = this.lines
    if (reaches([low, high])) return 'ready'
    const { timers, skipped } = this.system, now = this.count
    const times = timers.flatMap(({ control, compare }, k) => ((control & 3) === 1 && compare > now && compare < now + FOREVER && reaches([low | (1 << (k ? IRQ.physical : IRQ.timer)), high]) ? [Number(compare)] : []))
    if (times.length) { this.system = { ...this.system, skipped: skipped + Math.min(...times) - now }; return 'ready' }
    return this.uart.inputInterrupts && reaches([low, high | 2]) ? 'input' : 'never'
  }
  /** The timer registers. */
  private timerRegister(n: number, name: string, read: boolean, t: number): void {
    const s = this.system
    const which = (n >> 3) & 3
    if (this.user) {
      // Bits of cntkctl_el1: 0 and 1 for the counters, 8 and 9 for the timers.
      const needed = name === 'cntfrq_el0' ? 3 : name === 'cntpct_el0' ? 1 : name === 'cntvct_el0' ? 2 : which === 3 ? 0x100 : 0x200
      if (!(s.access & needed)) this.trapRegister(name, n, t, read)
    }
    if (!which && !read) throw new Fault(`Undefined instruction: msr cannot change ${name}`, UNDEFINED)
    if (!which) { this.set(t, true, BigInt(name === 'cntfrq_el0' ? TIMER_HZ : this.count)); return }
    const k = which === 3 ? 0 : 1, timer = s.timers[k], v = this.get(t, true)
    const field = n & 3
    if (read) { this.set(t, true, field === 0 ? BigInt.asUintN(32, timer.compare - BigInt(this.count)) : field === 1 ? BigInt(this.timerState(timer)) : timer.compare); return }
    const changed: Timer = field === 1 ? { ...timer, control: Number(v & 3n) } : { ...timer, compare: field === 2 ? v : BigInt.asUintN(64, BigInt(this.count) + BigInt.asIntN(32, v)) }
    this.system = { ...s, timers: k ? [s.timers[0], changed] : [changed, s.timers[1]] }
  }
  /** The registers after the start code has answered an exception. It uses them itself. */
  private answered(c: Cause, pc: number): void { if (this.privileged) this.system = { ...this.system, ...this.describe(c, BigInt(pc + 4)) } }

  private exceptionReturn(): void {
    const { el, spsr, elr } = this.system
    if (!el) throw new Fault('Undefined instruction: eret needs EL1', this.user ? UNDEFINED : undefined)
    const mode = Number(spsr & 31n)
    if (mode !== 0 && mode !== 4 && mode !== 5) throw new Fault(`eret cannot go to mode ${mode}, which is in the low 5 bits of spsr_el1. Use 0 for EL0, or 5 for EL1`)
    this.nzcv = Number((spsr >> 28n) & 15n)
    this.switchTo(mode ? 1 : 0, mode === 4 ? 0 : 1, { daif: Number(spsr & 0x3c0n) })
    this.monitor = null
    this.branch(elr)
  }

  private systemRegister(i: Instr): void {
    const read = i.f.L === 1, n = i.imm, t = i.rd
    const get = () => this.get(t, true)
    switch (n) {
      case NZCV: if (read) this.set(t, true, BigInt(this.nzcv) << 28n); else this.nzcv = Number((get() >> 28n) & 15n); return
      case TPIDR: if (read) this.set(t, true, this.thread); else this.thread = get(); return
      case FPCR: if (read) this.set(t, true, BigInt(this.vectors.fpcr)); else this.vectors.writeControl(get()); return
      case FPSR: if (read) this.set(t, true, BigInt(this.vectors.fpsr)); else this.vectors.writeStatus(get()); return
    }
    if (read && n === TPIDRRO) { this.set(t, true, 0n); return }
    // Clearing memory by cache lines (dc zva) is not allowed here; the C library asks.
    if (read && n === DCZID) { this.set(t, true, 16n); return }
    const name = systemRegister(n)
    if (n >= SYSTEM_REGISTERS.cntfrq_el0 && n <= SYSTEM_REGISTERS.cntv_cval_el0) { if (this.privileged || n <= SYSTEM_REGISTERS.cntvct_el0) { this.timerRegister(n, name, read, t); return } }
    if (this.user) {
      if (n === DAIF) this.trapRegister(name, n, t, read)
      if (((n >> 11) & 7) === 0) throw new Fault(`Undefined instruction: ${i.op} cannot use ${name} at EL0`, UNDEFINED)
    }
    if (this.system.el) {
      const held = HELD[n], s = this.system
      if (held) {
        if (read) { this.set(t, true, s[held]); return }
        if (held === 'vbar' && get() & 2047n) throw new Fault(`vbar_el1 needs an address that is a multiple of 2048, but got ${at(get())}. Put .balign 2048 before the vector table`)
        this.system = { ...s, [held]: get() }
        return
      }
      switch (name) {
        case 'currentel': if (read) { this.set(t, true, 4n); return } break
        case 'mpidr_el1': if (read) { this.set(t, true, 0x80000000n); return } break
        case 'isr_el1': if (read) { this.set(t, true, BigInt(this.gic.signal(this.lines))); return } break
        case 'cntkctl_el1': if (read) this.set(t, true, BigInt(s.access)); else this.system = { ...s, access: Number(get() & 0x3ffn) }; return
        case 'daif': if (read) this.set(t, true, BigInt(s.daif)); else this.system = { ...s, daif: Number(get() & 0x3c0n) }; return
        case 'spsel': if (read) this.set(t, true, BigInt(s.spsel)); else this.switchTo(1, get() & 1n ? 1 : 0); return
        case 'sp_el0':
          if (!s.spsel) throw new Fault('Undefined instruction: sp_el0 is the current sp while spsel is 0, so use sp', UNDEFINED)
          if (read) this.set(t, true, s.stacks[0]); else this.system = { ...s, stacks: [get(), s.stacks[1]] }
          return
      }
    }
    throw new Fault(`Undefined instruction: ${i.op} cannot use ${name} here. The simulator has ${Object.keys(SYSTEM_REGISTERS).join(', ')}`)
  }
  /** msr with a constant. */
  private stateField(i: Instr): void {
    const { op1, op2, CRm } = i.f
    if (!this.system.el) {
      if (this.user && op1 === 3) this.trap('daif', 0, op1, op2, 4, CRm, 31, false)
      throw new Fault('Undefined instruction: msr cannot change this at EL0', this.user ? UNDEFINED : undefined)
    }
    const { daif } = this.system
    if (op1 === 0) this.switchTo(1, CRm ? 1 : 0)
    else this.system = { ...this.system, daif: op2 === 6 ? daif | (CRm << 6) : daif & ~(CRm << 6) }
  }
  private trapRegister(name: string, n: number, t: number, read: boolean): never { this.trap(name, n >> 14, (n >> 11) & 7, n & 7, (n >> 7) & 15, (n >> 3) & 15, t, read) }
  /** EL0 used something that EL1 has not allowed. */
  private trap(name: string, op0: number, op1: number, op2: number, CRn: number, CRm: number, t: number, read: boolean): never {
    throw new Fault(`EL0 cannot use ${name}. Only EL1 can`, { ec: CLASS.system, iss: (op0 << 20) | (op2 << 17) | (op1 << 14) | (CRn << 10) | (t << 5) | (CRm << 1) | (read ? 1 : 0) })
  }
  /** The kind of fault for an address without memory. It tells at which level of the tables the search ended; the start code for QEMU makes these tables. */
  private missing(address: bigint): number {
    if (address >> 39n) return 4
    if (address >> 30n) return address >> 30n === 1n ? 6 : 5
    return [2n, 0x40n, 0x48n, 0x100n].includes(address >> 21n) ? 7 : 6
  }
  private dataAbort(message: string, address: bigint, iss: number): Fault { return new Fault(`Data abort: ${message}`, { ec: CLASS.data, iss, far: address }) }
  private isDevice(address: number): boolean { return this.uart.has(address) || (this.privileged && this.gic.has(address)) }
  private checkDevice(address: bigint, iss: number): void {
    if (this.user || (this.privileged && this.asUser)) throw this.dataAbort(`EL0 cannot use the ${this.uart.has(Number(address)) ? 'serial port' : 'interrupt controller'} at ${at(address)}. Only EL1 can`, address, iss | PERMISSION)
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
      this.checkDevice(address, 0)
      if (this.uart.takes(a)) this.keepUart()
      return BigInt(this.uart.read(a, Math.min(size, 4)))
    }
    if (this.privileged && this.gic.has(a)) return BigInt(this.controller(address, size, null))
    let v = 0n
    for (let k = size - 1; k >= 0; k--) {
      const b = this.peek(a + k)
      if (b === null) throw this.unmapped(address, size, 0)
      v = (v << 8n) | BigInt(b)
    }
    return v
  }

  private write(address: bigint, size: number, value: bigint): void {
    const a = Number(address)
    if (this.uart.has(a)) {
      this.checkDevice(address, WRITES)
      this.keepUart()
      this.output += this.uart.write(a, Number(value & M32))
      return
    }
    if (this.privileged && this.gic.has(a)) { this.controller(address, size, Number(value & M32)); return }
    this.checkWrite(address, size)
    const o = a - RAM_BASE
    this.writes = [{ address: a, old: this.ram.slice(o, o + size) }]
    for (let k = 0; k < size; k++) this.ram[o + k] = Number((value >> BigInt(8 * k)) & 0xffn)
  }

  private checkWrite(address: bigint, size: number): void {
    const a = Number(address)
    if (a < RAM_BASE || a + size > RAM_BASE + this.ram.length) {
      const code = a >= CODE_BASE && a < CODE_BASE + this.code.length
      throw code ? this.dataAbort(`${at(address)} is in the program, which is read-only`, address, WRITES | PERMISSION) : this.unmapped(address, size, WRITES)
    }
  }
  /** The CPU reports the first byte that is missing. */
  private unmapped(address: bigint, size: number, iss: number): Fault {
    let first = address
    for (let k = 0; k < size && this.peek(Number(first)) !== null; k++) first = BigInt.asUintN(64, first + 1n)
    return this.dataAbort(`nothing is mapped at ${at(address)}`, first, iss | this.missing(first))
  }

  /** Reads or writes a register of the interrupt controller. */
  private controller(address: bigint, size: number, value: number | null): number {
    const a = Number(address), iss = value === null ? 0 : WRITES
    this.checkDevice(address, iss)
    if (a % size) throw this.dataAbort(`the interrupt controller needs an address that is a multiple of ${size}, but got ${at(address)}`, address, iss | ALIGNMENT)
    if (size > 4) throw new Fault(`The registers of the interrupt controller have 32 bits. Use a w register for ${at(address)}`)
    if (value !== null || this.gic.takes(a)) this.savedGic ??= this.gic.save()
    try {
      if (value === null) return this.gic.read(a, size, this.lines)
      this.gic.write(a, size, value)
      return 0
    } catch (e) {
      if (!(e instanceof NoRegister)) throw e
      this.gic.restore(this.savedGic ?? this.gic.save())
      throw new Fault(`The simulator does not have this part of the interrupt controller: ${value === null ? `reading ${size} byte${size > 1 ? 's' : ''} at ${at(address)}` : `0x${hex(value)} for ${at(address)}`}`)
    }
  }

  /** Keeps the state of the serial port before it changes, for undo. */
  private keepUart(): void { this.savedUart ??= this.uartState.slice() }

  /** The base register of a memory access. */
  private base(n: number): bigint {
    const v = this.x[n]
    if (n === SP && v & 15n) throw new Fault(`Stack alignment fault: sp is ${at(v)}, but must be a multiple of 16 when it is used for memory access`, { ec: CLASS.sp, iss: 0 })
    return v
  }

  private fetch(pc: number): Instr {
    const o = pc - CODE_BASE
    if (pc % 4 || (pc > 2 ** 53 && this.exact(pc) & 3n)) throw new Fault(`PC alignment fault: ${at(this.exact(pc))} is not a multiple of 4`, { ec: CLASS.pc, iss: 0, far: this.exact(pc) })
    // Memory that EL0 can write to is never code for EL1.
    if (this.privileged && this.system.el && pc >= RAM_BASE && pc < RAM_BASE + this.ram.length) throw new Fault(`Instruction abort: EL1 cannot run code at ${at(BigInt(pc))}, since EL0 can write there`, { ec: CLASS.fetch, iss: PERMISSION, far: BigInt(pc) })
    const cached = o >= 0 && o < this.code.length ? this.cache[o / 4] : undefined
    if (cached) return cached
    if (o >= this.codeLength && o < CODE_SIZE) throw new Fault('Execution ran past the end of the program. End with an exit call (mov x8, #93 and svc #0), or return with ret')
    if (this.peek(pc) === null) throw new Fault(`Instruction abort: nothing is mapped at ${at(this.exact(pc))}`, { ec: CLASS.fetch, iss: this.isDevice(pc) ? PERMISSION : this.missing(this.exact(pc)), far: this.exact(pc) })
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

  private branch(target: bigint | number): void { this.next = Number(target); if (typeof target === 'bigint') this.target = target }
  private exact(pc: number): bigint { return Number(this.target) === pc ? this.target : BigInt(pc) }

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
        this.asUser = i.kind === 'simm' && f.mode === 2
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
      case 'sysreg': this.systemRegister(i); return
      case 'pstate': this.stateField(i); return
      case 'eret': this.exceptionReturn(); return
      case 'barrier': if (i.op === 'clrex') this.monitor = null; return
      // The library yields while it waits for the serial port.
      case 'hint':
        if (i.op === 'yield' && this.uart.empty && this.inLibrary(pc) && this.idle(false) !== 'ready') throw new NeedsInput()
        // Without EL1, wfi does nothing, as in a program under Linux.
        if (i.op === 'wfi' && this.privileged) {
          const wait = this.idle(true)
          if (wait === 'input') throw new NeedsInput()
          if (wait === 'never') this.stopped = { kind: 'loop', message: 'wfi waits for an interrupt, but none can arrive.' }
        }
        return
      case 'svc': {
        const cause = { ec: CLASS.svc, iss: i.imm }
        if (this.handles) { this.enter(cause, BigInt(pc + 4)); return }
        this.service(i.imm)
        this.answered(cause, pc)
        return
      }
      case 'brk':
        if (this.handles) throw new Fault(`brk #${i.imm}`, { ec: CLASS.brk, iss: i.imm })
        this.answered({ ec: CLASS.brk, iss: i.imm }, pc)
        this.stopped = { kind: 'breakpoint', message: `Hit brk #${i.imm}.` }; return
      case 'hlt': if (i.imm === 0xf000 && !this.user) { this.semihost(); return } throw new Fault('Undefined instruction: hlt works only as a semihosting call, hlt #0xf000. To pause the program, use brk', UNDEFINED)
      default: throw new Fault(`Undefined instruction 0x${hex(i.raw)}`, UNDEFINED)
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
    if (address % BigInt(size)) throw new Fault(`Alignment fault: ${i.op} needs an address that is a multiple of ${size}, but got ${at(address)}`, { ec: CLASS.data, iss: ALIGNMENT | (i.load || i.op[0] === 'l' ? 0 : WRITES), far: address })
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
