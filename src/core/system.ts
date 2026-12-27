/** The ARMv7-M System Control Space: exception state and priorities, NVIC, SysTick and fault status. No execution here; see machine.ts. */

import { UART_STATE } from './uart'

/** Exceptions 1-15, then this many external interrupts. */
export const IRQS = 32
const COUNT = 16 + IRQS
export const EXCEPTION_NAMES: Record<number, string> = { 1: 'Reset', 2: 'NMI', 3: 'HardFault', 4: 'MemManage', 5: 'BusFault', 6: 'UsageFault', 11: 'SVCall', 12: 'DebugMonitor', 14: 'PendSV', 15: 'SysTick' }
export const exceptionName = (n: number): string => EXCEPTION_NAMES[n] ?? (n >= 16 ? `interrupt ${n - 16}` : `exception ${n}`)

/** Bits of the Configurable Fault Status Register. */
export const CFSR = {
  IACCVIOL: 1, IBUSERR: 1 << 8, PRECISERR: 1 << 9, UNSTKERR: 1 << 11, STKERR: 1 << 12, BFARVALID: 1 << 15,
  UNDEFINSTR: 1 << 16, INVSTATE: 1 << 17, INVPC: 1 << 18, NOCP: 1 << 19, UNALIGNED: 1 << 24, DIVBYZERO: 1 << 25,
}
export const CCR = { NONBASETHRDENA: 1, USERSETMPEND: 2, UNALIGN_TRP: 8, DIV_0_TRP: 16, STKALIGN: 0x200 }
export const HFSR_FORCED = 1 << 30
/** Priorities have 4 bits, as on many microcontrollers; the rest read as 0. */
const PRIORITY_BITS = 0xf0
const SCS = 0xe000e000
export const isSystemAddress = (a: number): boolean => a >= SCS && a < SCS + 0x1000

/** Slots of `data`. The first 32 are the special registers by their MRS number. */
const VTOR = 32, PRIGROUP = 33, SCR = 34, CONFIG = 35, FAULTS = 36, HARD = 37, MMFAR = 38, BFAR = 39, CSR = 40, RVR = 41, CVR = 42, IPSR = 43
const PEND = 44, ACTIVE = 46, ENABLED = 48, FPCCR = 50, FPCAR = 51, FPDSCR = 52, PRIORITY = 56
/** The serial port is no part of this, but is undone in the same way. */
const UART = PRIORITY + COUNT
const SIZE = UART + UART_STATE
const PRIMASK = 16, BASEPRI = 17, FAULTMASK = 19
/** Reset, NMI, HardFault, SVCall, PendSV and SysTick cannot be disabled. */
const ALWAYS = 0b1100_1000_0000_1110
const ASPEN = 0x80000000, LSPEN = 0x40000000
/** SHCSR: bit, exception and which set it shows. */
const HANDLERS: [number, number, number][] = [[0, 4, ACTIVE], [1, 5, ACTIVE], [3, 6, ACTIVE], [7, 11, ACTIVE], [10, 14, ACTIVE], [11, 15, ACTIVE], [12, 6, PEND], [13, 4, PEND], [14, 5, PEND], [15, 11, PEND], [16, 4, ENABLED], [17, 5, ENABLED], [18, 6, ENABLED]]

export class SystemControl {
  /** All state, in one array so that undo can copy it. */
  readonly data = new Uint32Array(SIZE)
  readonly uart = this.data.subarray(UART, UART + UART_STATE)
  /** Set by a write to AIRCR.SYSRESETREQ. */
  resetRequested = false
  private cpuid = 0
  private hasFpu = false

  reset(cpuid: number, hasFpu: boolean): void {
    const d = this.data
    d.fill(0)
    d[ENABLED] = ALWAYS
    d[CONFIG] = CCR.STKALIGN
    this.hasFpu = hasFpu
    if (hasFpu) d[FPCCR] = ASPEN | LSPEN
    this.cpuid = cpuid
    this.resetRequested = false
  }

  get vtor(): number { return this.data[VTOR] }
  get ipsr(): number { return this.data[IPSR] }
  set ipsr(n: number) { this.data[IPSR] = n }
  get ccr(): number { return this.data[CONFIG] }
  get cfsr(): number { return this.data[FAULTS] }
  /** The SysTick count, the only state that changes in ordinary steps. */
  get count(): number { return this.data[CVR] }
  set count(n: number) { this.data[CVR] = n }
  /** Whether the next tick changes more than the count. */
  get expiresNext(): boolean { return this.data[CVR] === 1 && (this.data[CSR] & 1) !== 0 }

  // ---- exception state ----------------------------------------------------

  private bit(set: number, n: number): boolean { return (this.data[set + (n >> 5)] & (1 << (n & 31))) !== 0 }
  private put(set: number, n: number, on: boolean): void {
    if (on) this.data[set + (n >> 5)] |= 1 << (n & 31)
    else this.data[set + (n >> 5)] &= ~(1 << (n & 31))
  }
  isEnabled(n: number): boolean { return this.bit(ENABLED, n) }
  pend(n: number): void { this.put(PEND, n, true) }
  activate(n: number): void { this.put(PEND, n, false); this.put(ACTIVE, n, true); this.data[IPSR] = n }
  deactivate(n: number): void { this.put(ACTIVE, n, false) }
  get activeCount(): number {
    let k = 0
    for (let n = 1; n < COUNT; n++) if (this.bit(ACTIVE, n)) k++
    return k
  }

  private priority(n: number): number { return n <= 3 ? n - 4 : this.data[PRIORITY + n] }
  /** The part of a priority that decides preemption. */
  group(n: number): number { return n <= 3 ? n - 4 : this.grouped(this.data[PRIORITY + n]) }
  private grouped(p: number): number { return p & (0xff << (this.data[PRIGROUP] + 1)) }

  /** The priority execution runs at; 256 is below everything. */
  executionPriority(ignorePrimask = false): number {
    const d = this.data
    let p = 256
    if (d[ACTIVE] | d[ACTIVE + 1]) for (let n = 1; n < COUNT; n++) if (this.bit(ACTIVE, n)) p = Math.min(p, this.group(n))
    if (d[BASEPRI]) p = Math.min(p, this.grouped(d[BASEPRI]))
    if (d[PRIMASK] && !ignorePrimask) p = Math.min(p, 0)
    if (d[FAULTMASK]) p = Math.min(p, -1)
    return p
  }

  /** The pending exception that comes first, or 0. */
  private first(): number {
    const d = this.data
    if (!((d[PEND] & d[ENABLED]) | (d[PEND + 1] & d[ENABLED + 1]))) return 0
    let best = 0
    for (let n = 2; n < COUNT; n++) if (this.bit(PEND, n) && this.bit(ENABLED, n) && (!best || this.priority(n) < this.priority(best))) best = n
    return best
  }
  /** The pending exception to take now, or 0. */
  due(ignorePrimask = false): number {
    const n = this.first()
    return n && this.group(n) < this.executionPriority(ignorePrimask) ? n : 0
  }

  // ---- SysTick ------------------------------------------------------------

  /** One tick per instruction. */
  tick(): void {
    const d = this.data
    if (!(d[CSR] & 1)) return
    if (d[CVR] === 0) d[CVR] = d[RVR]
    else if (--d[CVR] === 0) this.expire()
  }
  private expire(): void {
    this.data[CVR] = 0
    this.data[CSR] |= 0x10000
    if (this.data[CSR] & 2) this.pend(15)
  }
  /** Whether SysTick will interrupt the code that runs now. */
  tickWillCome(ignorePrimask = false): boolean {
    const d = this.data
    return (d[CSR] & 3) === 3 && d[RVR] !== 0 && this.group(15) < this.executionPriority(ignorePrimask)
  }
  /** Lets the time until the next SysTick exception pass at once, for WFI. */
  skipToTick(): void { this.expire() }

  // ---- floating-point context ---------------------------------------------

  get autoSave(): boolean { return this.data[FPCCR] >>> 31 === 1 }
  get lazySave(): boolean { return (this.data[FPCCR] & LSPEN) !== 0 }
  /** Where a postponed save of s0-s15 and FPSCR goes, or null when there is none. */
  get postponed(): number | null { return this.data[FPCCR] & 1 ? this.data[FPCAR] : null }
  postpone(address: number | null): void {
    if (address === null) this.data[FPCCR] &= ~1
    else { this.data[FPCCR] |= 1; this.data[FPCAR] = address }
  }
  get defaultFpscr(): number { return this.data[FPDSCR] }

  // ---- faults -------------------------------------------------------------

  recordFault(bits: number, address?: number): void {
    this.data[FAULTS] |= bits
    if (address !== undefined) this.data[BFAR] = address
  }
  recordEscalation(): void { this.data[HARD] |= HFSR_FORCED }

  // ---- memory-mapped registers --------------------------------------------

  /** Reads 1, 2 or 4 bytes. `look` leaves out the side effects, for the memory view. */
  read(address: number, size: number, look = false): number {
    const word = this.readWord(address & 0xffc, look)
    return size === 4 ? word : (word >>> (8 * (address & 3))) & (size === 2 ? 0xffff : 0xff)
  }

  private readWord(o: number, look: boolean): number {
    const d = this.data
    if (o >= 0x400 && o < 0x400 + IRQS) return this.priorities(16 + o - 0x400)
    if (o >= 0xd18 && o < 0xd24) return this.priorities(o - 0xd14)
    switch (o) {
      case 0x010: { const v = d[CSR]; if (!look) d[CSR] &= ~0x10000; return (v | 4) >>> 0 }
      case 0x014: return d[RVR]
      case 0x018: return d[CVR]
      case 0x100: case 0x180: return this.external(ENABLED)
      case 0x200: case 0x280: return this.external(PEND)
      case 0x300: return this.external(ACTIVE)
      case 0xd00: return this.cpuid
      case 0xd04: return this.interruptState()
      case 0xd08: return d[VTOR]
      case 0xd0c: return (0xfa050000 | (d[PRIGROUP] << 8)) >>> 0
      case 0xd10: return d[SCR]
      case 0xd14: return d[CONFIG]
      case 0xd24: return HANDLERS.reduce((v, [bit, n, set]) => v | (this.bit(set, n) ? 1 << bit : 0), 0) >>> 0
      case 0xd28: return d[FAULTS]
      case 0xd2c: return d[HARD]
      case 0xd34: return d[MMFAR]
      case 0xd38: return d[BFAR]
      case 0xd88: return this.hasFpu ? 0xf00000 : 0
      case 0xf34: return d[FPCCR]
      case 0xf38: return d[FPCAR]
      case 0xf3c: return d[FPDSCR]
      default: return 0
    }
  }

  private external(set: number): number { return ((this.data[set] >>> 16) | (this.data[set + 1] << 16)) >>> 0 }
  private priorities(n: number): number {
    const p = (k: number) => this.data[PRIORITY + n + k] ?? 0
    return (p(0) | (p(1) << 8) | (p(2) << 16) | (p(3) << 24)) >>> 0
  }
  private interruptState(): number {
    const others = this.activeCount - (this.bit(ACTIVE, this.ipsr) ? 1 : 0)
    return (this.ipsr | (others === 0 ? 0x800 : 0) | (this.first() << 12) | (this.external(PEND) ? 1 << 22 : 0) | (this.bit(PEND, 15) ? 1 << 26 : 0) | (this.bit(PEND, 14) ? 1 << 28 : 0) | (this.bit(PEND, 2) ? 1 << 31 : 0)) >>> 0
  }

  write(address: number, size: number, value: number): void {
    const o = address & 0xffc
    const shift = 8 * (address & 3)
    const lanes = size === 4 ? 0xffffffff : ((size === 2 ? 0xffff : 0xff) << shift) >>> 0
    this.writeWord(o, (value << shift) & lanes, lanes)
  }

  private writeWord(o: number, value: number, lanes: number): void {
    const d = this.data
    const set = (slot: number, mask: number) => { const m = mask & lanes; d[slot] = (d[slot] & ~m) | (value & m) }
    const each = (action: (n: number) => void) => { for (let k = 0; k < IRQS; k++) if (value & (1 << k)) action(16 + k) }
    const first = o >= 0x400 && o < 0x400 + IRQS ? 16 + o - 0x400 : o >= 0xd18 && o < 0xd24 ? o - 0xd14 : 0
    if (first) {
      for (let k = 0; k < 4; k++) if ((lanes >>> (8 * k)) & 0xff && (first + k > 15 || first + k in EXCEPTION_NAMES)) d[PRIORITY + first + k] = (value >>> (8 * k)) & PRIORITY_BITS
      return
    }
    switch (o) {
      case 0x010: set(CSR, 3); return
      case 0x014: set(RVR, 0xffffff); return
      case 0x018: d[CVR] = 0; d[CSR] &= ~0x10000; return
      case 0x100: each((n) => this.put(ENABLED, n, true)); return
      case 0x180: each((n) => this.put(ENABLED, n, false)); return
      case 0x200: each((n) => this.pend(n)); return
      case 0x280: each((n) => this.put(PEND, n, false)); return
      case 0xd04:
        if (value & (1 << 31)) this.pend(2)
        if (value & (1 << 28)) this.pend(14)
        else if (value & (1 << 27)) this.put(PEND, 14, false)
        if (value & (1 << 26)) this.pend(15)
        else if (value & (1 << 25)) this.put(PEND, 15, false)
        return
      case 0xd08: set(VTOR, 0xffffff80); return
      case 0xd0c:
        // Writes need the key 0x05FA in the top half.
        if (lanes !== 0xffffffff || value >>> 16 !== 0x5fa) return
        d[PRIGROUP] = (value >>> 8) & 7
        if (value & 4) this.resetRequested = true
        return
      case 0xd10: set(SCR, 0x14); return
      case 0xd14: set(CONFIG, CCR.NONBASETHRDENA | CCR.USERSETMPEND | CCR.UNALIGN_TRP | CCR.DIV_0_TRP | CCR.STKALIGN); return
      case 0xd24: for (const [bit, n, which] of HANDLERS) if (lanes & (1 << bit)) this.put(which, n, (value & (1 << bit)) !== 0); return
      // Writing 1 clears a status bit.
      case 0xd28: d[FAULTS] &= ~value; return
      case 0xd2c: d[HARD] &= ~value; return
      case 0xd34: set(MMFAR, 0xffffffff); return
      case 0xd38: set(BFAR, 0xffffffff); return
      case 0xf00: if ((value & 0x1ff) < IRQS) this.pend(16 + (value & 0x1ff)); return
      case 0xf34: if (this.hasFpu) set(FPCCR, ASPEN | LSPEN | 1); return
      case 0xf38: if (this.hasFpu) set(FPCAR, 0xfffffff8); return
      case 0xf3c: if (this.hasFpu) set(FPDSCR, 0x07c00000)
    }
  }
}
