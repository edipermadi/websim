/** The interrupt controller of QEMU's virt board, a GICv2 with one CPU. The distributor chooses, and the CPU interface tells the CPU. */
export const GICD_BASE = 0x08000000
export const GICC_BASE = 0x08010000
/** The interrupts that have a source here: both timers and the serial port. */
export const IRQ = { timer: 27, physical: 30, uart: 33 }
/** Bits of daif, which also tell the kind of an interrupt. */
export const MASK_IRQ = 0x80, MASK_FIQ = 0x40
/** What reading GICC_IAR gives when nothing waits. */
export const NOTHING = 1023

const COUNT = 288, WORDS = COUNT / 32
/** Places in the state. Each of the first three has a bit for every interrupt, and priorities are bytes. */
const ENABLED = 0, PENDING = WORDS, ACTIVE = 2 * WORDS, RUNNING = 3 * WORDS, DISTRIBUTOR = RUNNING + 4, INTERFACE = DISTRIBUTOR + 1, LOWEST = DISTRIBUTOR + 2, POINT = DISTRIBUTOR + 3, PRIORITY = DISTRIBUTOR + 4
const IDLE = 0x100

/** A register that the simulator does not have. */
export class NoRegister extends Error {}
const lowest = (v: number) => 31 - Math.clz32(v & -v)

/** Which interrupts have a signal from their source now, as bits of the first two words. */
export type Lines = readonly [number, number]

export class Gic {
  private state = new Uint32Array(PRIORITY + COUNT / 4)
  private priorities = new Uint8Array(this.state.buffer, 4 * PRIORITY)

  reset(): void { this.state.fill(0); this.state[ENABLED] = 0xffff }
  save(): Uint32Array { return this.state.slice() }
  restore(old: Uint32Array): void { this.state.set(old) }

  /** Whether any interrupt can get through. */
  get on(): boolean { return (this.state[DISTRIBUTOR] & this.state[INTERFACE] & 1) !== 0 }
  /** The priority of what runs now. Lower numbers are more important. */
  private get running(): number {
    for (let k = 0; k < 4; k++) { const v = this.state[RUNNING + k]; if (v) return (32 * k + lowest(v)) * 2 }
    return IDLE
  }
  private waits(word: number, lines: Lines): number { return this.state[PENDING + word] | (lines[word] ?? 0) }

  /** The most important interrupt that waits and passes the lowest priority. */
  waiting(lines: Lines): number {
    if (!this.on) return NOTHING
    let best = NOTHING, priority = IDLE
    for (let w = 0; w < WORDS; w++) {
      for (let v = this.waits(w, lines) & this.state[ENABLED + w] & ~this.state[ACTIVE + w]; v; v &= v - 1) {
        const n = 32 * w + lowest(v)
        if (this.priorities[n] < priority) { best = n; priority = this.priorities[n] }
      }
    }
    return priority < this.state[LOWEST] ? best : NOTHING
  }
  /** What the CPU sees: the bit of daif that would hold it back, or 0. */
  signal(lines: Lines): number {
    const n = this.waiting(lines)
    return n !== NOTHING && this.priorities[n] < this.running ? (this.state[INTERFACE] & 8 ? MASK_FIQ : MASK_IRQ) : 0
  }
  /** The interrupts that have been accepted and not finished. */
  get active(): number[] { return Array.from({ length: COUNT }, (_, n) => n).filter((n) => this.bit(ACTIVE, n)) }

  private bit(at: number, n: number): boolean { return ((this.state[at + (n >> 5)] >>> (n & 31)) & 1) !== 0 }
  private change(at: number, n: number, on: boolean): void { const k = at + (n >> 5), b = 1 << (n & 31); if (on) this.state[k] |= b; else this.state[k] &= ~b }

  private acknowledge(lines: Lines): number {
    const n = this.waiting(lines)
    if (n === NOTHING || this.priorities[n] >= this.running) return NOTHING
    // The binary point decides which bits of the priority count.
    const level = (this.priorities[n] & (~0 << (this.state[POINT] + 1))) >> 1
    this.state[RUNNING + (level >> 5)] |= 1 << (level & 31)
    this.change(ACTIVE, n, true)
    this.change(PENDING, n, false)
    return n
  }
  private finish(n: number): void {
    if (n >= COUNT || this.running === IDLE) return
    const k = [0, 1, 2, 3].find((w) => this.state[RUNNING + w])!
    this.state[RUNNING + k] &= this.state[RUNNING + k] - 1
    this.change(ACTIVE, n, false)
  }

  has(address: number): boolean { return (address >= GICD_BASE && address < GICD_BASE + 0x1000) || (address >= GICC_BASE && address < GICC_BASE + 0x1000) }
  /** Whether reading changes something. */
  takes(address: number): boolean { return address === GICC_BASE + 0x0c }

  read(address: number, size: number, lines: Lines): number {
    if (address >= GICC_BASE) return this.readInterface(address - GICC_BASE, size, lines)
    let v = 0
    for (let k = size - 1; k >= 0; k--) v = v * 256 + this.readByte(address - GICD_BASE + k, lines)
    return v
  }
  private readInterface(at: number, size: number, lines: Lines): number {
    const s = this.state
    if (size === 4) switch (at) {
      case 0x00: return s[INTERFACE]
      case 0x04: return s[LOWEST]
      case 0x08: return s[POINT]
      case 0x0c: return this.acknowledge(lines)
      case 0x14: return Math.min(this.running, 0xff)
      case 0x18: return this.waiting(lines)
    }
    throw new NoRegister()
  }
  private readByte(at: number, lines: Lines): number {
    const word = (at & 0x7f) >> 2, shift = 8 * (at & 3)
    if (at < 4) return at ? 0 : this.state[DISTRIBUTOR]
    if (at < 8) return at === 4 ? WORDS - 1 : 0
    if (at >= 0x80 && at < 0x400 && word < WORDS) switch (at >> 7) {
      case 1: return 0
      case 2: case 3: return (this.state[ENABLED + word] >>> shift) & 0xff
      case 4: case 5: return (this.waits(word, lines) >>> shift) & 0xff
      default: return (this.state[ACTIVE + word] >>> shift) & 0xff
    }
    if (at >= 0x400 && at < 0x400 + COUNT) return this.priorities[at - 0x400]
    // With one CPU there is nothing to choose.
    if (at >= 0x800 && at < 0x800 + COUNT) return 0
    if (at >= 0xc00 && at < 0xc00 + COUNT / 4) return at < 0xc04 ? 0xaa : 0
    throw new NoRegister()
  }

  write(address: number, size: number, value: number): void {
    if (address >= GICC_BASE) { this.writeInterface(address - GICC_BASE, size, value); return }
    const at = address - GICD_BASE
    if (at === 0xf00 && size === 4) {
      // An interrupt that the program causes: to this CPU by number, or to itself.
      const filter = (value >>> 24) & 3
      if (filter === 2 || (filter === 0 && value & 0x10000)) this.change(PENDING, value & 15, true)
      return
    }
    for (let k = 0; k < size; k++) this.writeByte(at + k, (value >>> (8 * k)) & 0xff)
  }
  private writeInterface(at: number, size: number, value: number): void {
    const s = this.state
    if (size === 4) switch (at) {
      case 0x00: if (value & ~0xb) break; s[INTERFACE] = value; return
      case 0x04: s[LOWEST] = value & 0xff; return
      case 0x08: s[POINT] = value & 7; return
      case 0x10: this.finish(value & 0x3ff); return
    }
    throw new NoRegister()
  }
  private writeByte(at: number, value: number): void {
    const word = (at & 0x7f) >> 2, bits = value << (8 * (at & 3)), s = this.state
    if (at < 4) { if (!at) s[DISTRIBUTOR] = value & 3; return }
    if (at >= 0x80 && at < 0x400 && word < WORDS) {
      // The 16 interrupts for programs are always on, and only their own register makes them wait.
      const own = word ? bits : bits & ~0xffff
      switch (at >> 7) {
        case 1: if (value) break; return
        case 2: s[ENABLED + word] |= own; return
        case 3: s[ENABLED + word] &= ~own; return
        case 4: s[PENDING + word] |= own; return
        case 5: s[PENDING + word] &= ~own; return
        case 6: s[ACTIVE + word] |= bits; return
        default: s[ACTIVE + word] &= ~bits; return
      }
      throw new NoRegister()
    }
    if (at >= 0x400 && at < 0x400 + COUNT) { this.priorities[at - 0x400] = value; return }
    if (at >= 0x800 && at < 0x800 + COUNT) return
    // All sources here keep their signal until they are served.
    if (at >= 0xc00 && at < 0xc00 + COUNT / 4 && (at < 0xc04 || !(value & 0xaa))) return
    throw new NoRegister()
  }
}
