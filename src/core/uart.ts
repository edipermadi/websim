import type { Profile } from './machine'

/** The first serial port of the QEMU boards: a CMSDK UART on the mps2 boards with a Cortex-M, a PL011 on the vexpress with a Cortex-A15. */
export const UART_BASE: Record<Profile, number> = { m: 0x40004000, a: 0x1c090000 }
/** How many words of state it needs, which SystemControl keeps so that undo can copy them. */
export const UART_STATE = 8
/** Slots of the state. The last ones collect the bytes of a character in UTF-8. */
const CONTROL = 0, BAUD = 1, FRACTION = 2, LINE = 3, HELD = 4, PARTIAL = 5, COUNT = 6
/** In HELD: a byte waits because the sender is off. */
const FULL = 0x100

const DECODER = new TextDecoder()

/** The sending half of a serial port, which sends in no time. It receives nothing and causes no interrupts. */
export class Uart {
  private base = 0
  private pl011 = false
  constructor(private readonly state: Uint32Array) {}

  reset(profile: Profile): void {
    this.base = UART_BASE[profile]
    this.pl011 = profile === 'a'
    this.state.fill(0)
    if (this.pl011) this.state[CONTROL] = 0x300
  }

  has(address: number): boolean { return address >= this.base && address < this.base + 0x1000 }

  read(address: number, size: number): number {
    const at = address - this.base
    const v = this.register(at & ~3) >>> (8 * (at & 3))
    return size === 4 ? v >>> 0 : v & (2 ** (8 * size) - 1)
  }

  private register(at: number): number {
    const s = this.state
    if (this.pl011) {
      switch (at) {
        case 0x18: return 0x90 // flags: the sender and the receiver are empty
        case 0x24: return s[BAUD]
        case 0x28: return s[FRACTION]
        case 0x2c: return s[LINE]
        case 0x30: return s[CONTROL]
        default: return 0
      }
    }
    return at === 0x04 ? s[HELD] >>> 8 : at === 0x08 ? s[CONTROL] : at === 0x10 ? s[BAUD] : 0
  }

  /** Writes a register. Returns the text that this sends. */
  write(address: number, value: number): string {
    const s = this.state
    const at = address - this.base
    if (this.pl011) {
      if (at === 0) return this.send(value & 0xff)
      if (at === 0x24) s[BAUD] = value & 0xffff
      else if (at === 0x28) s[FRACTION] = value & 0x3f
      else if (at === 0x2c) s[LINE] = value & 0xff
      else if (at === 0x30) s[CONTROL] = value & 0xffff
      return ''
    }
    if (at === 0) s[HELD] = FULL | (value & 0xff)
    else if (at === 0x08) s[CONTROL] = value & 0x7f
    else if (at === 0x10) s[BAUD] = value & 0xfffff
    if (!(s[HELD] & FULL) || !(s[CONTROL] & 1)) return ''
    const byte = s[HELD] & 0xff
    s[HELD] = 0
    return this.send(byte)
  }

  /** A character outside ASCII appears when its last byte arrives, as in a terminal. */
  private send(byte: number): string {
    const s = this.state
    const bytes = [...Array.from({ length: s[COUNT] }, (_, k) => (s[PARTIAL] >>> (8 * k)) & 0xff), byte]
    const length = bytes[0] >= 0xf0 ? 4 : bytes[0] >= 0xe0 ? 3 : bytes[0] >= 0xc0 ? 2 : 1
    if (bytes.length < length && (s[COUNT] === 0 || byte >> 6 === 2)) {
      s[PARTIAL] |= byte << (8 * s[COUNT])
      s[COUNT]++
      return ''
    }
    s[PARTIAL] = s[COUNT] = 0
    return DECODER.decode(Uint8Array.from(bytes))
  }
}
