/** The serial port of QEMU's virt board: a 16550, whose registers are bytes. It sends in no time. */
export const UART = 0x10000000
export interface Port {
  divisor: number
  /** Which events may interrupt. */
  allowed: number
  /** What was written to turn on the buffers. */
  buffers: number
  line: number
  modem: number
  scratch: number
  /** The sender has finished since the program last asked. */
  sent: boolean
  /** How many bytes of the input the program has read. */
  taken: number
}
export const PORT: Port = { divisor: 12, allowed: 0, buffers: 0, line: 0, modem: 8, scratch: 0, sent: false, taken: 0 }
export const ARRIVED = 1, SENT = 2
/** Bit 7 of the line register: the first two registers are the divisor for the speed. */
const DIVISOR = 0x80
const LEVELS = [1, 4, 8, 14]

/** The reason for an interrupt, as the register at 2 gives it: 1 if there is none. `waiting` is how many bytes have arrived. */
function reason(p: Port, waiting: number): number {
  // Fewer bytes than the program wants at once interrupt, too, when no more come.
  if (p.allowed & ARRIVED && waiting) return p.buffers & 1 && waiting < LEVELS[p.buffers >> 6] ? 0x0c : 0x04
  return p.allowed & SENT && p.sent ? 0x02 : 0x01
}
export const asks = (p: Port, waiting: number): boolean => reason(p, waiting) !== 1

/** Reads a register. Returns its value and the state afterwards. `next` is the byte that arrived first. */
export function readPort(p: Port, at: number, waiting: number, next: number): [number, Port] {
  const divisor = p.line & DIVISOR
  switch (at) {
    case 0: return divisor ? [p.divisor & 0xff, p] : waiting ? [next, { ...p, taken: p.taken + 1 }] : [0, p]
    case 1: return [divisor ? p.divisor >> 8 : p.allowed, p]
    case 2: { const why = reason(p, waiting); return [why | (p.buffers & 1 ? 0xc0 : 0), why === 2 ? { ...p, sent: false } : p] }
    case 3: return [p.line, p]
    case 4: return [p.modem, p]
    // The sender is always ready. Bit 0: a byte has arrived.
    case 5: return [0x60 | (waiting ? 1 : 0), p]
    case 6: return [0xb0, p]
    default: return [p.scratch, p]
  }
}
/** Writes a register. Sending is up to the caller; see `sends`. */
export function writePort(p: Port, at: number, v: number): Port {
  const divisor = p.line & DIVISOR
  switch (at) {
    case 0: return divisor ? { ...p, divisor: (p.divisor & 0xff00) | v } : { ...p, sent: true }
    case 1:
      if (divisor) return { ...p, divisor: (p.divisor & 0xff) | (v << 8) }
      // Allowing the interrupt of the sender causes one, since it is ready.
      return { ...p, allowed: v & 15, sent: (v ^ p.allowed) & SENT ? (v & SENT) !== 0 : p.sent }
    // Clearing the buffers loses nothing: input that nobody has read counts as still on its way.
    case 2: return { ...p, buffers: v & 1 ? v & 0xc9 : 0 }
    case 3: return { ...p, line: v }
    case 4: return { ...p, modem: v & 0x1f }
    case 7: return { ...p, scratch: v }
    default: return p
  }
}
/** Whether a byte written to the first register is sent. */
export const sends = (p: Port): boolean => !(p.line & DIVISOR)

/** The bytes of a character in UTF-8 so far, and the text once it is complete, as a terminal shows it. */
export function decodeByte(partial: readonly number[], byte: number): { partial: readonly number[]; text: string } {
  const bytes = [...partial, byte]
  const length = bytes[0] >= 0xf0 ? 4 : bytes[0] >= 0xe0 ? 3 : bytes[0] >= 0xc0 ? 2 : 1
  if (bytes.length < length && (bytes.length === 1 || byte >> 6 === 2)) return { partial: bytes, text: '' }
  return { partial: [], text: new TextDecoder().decode(Uint8Array.from(bytes)) }
}
