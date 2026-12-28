import { ARRIVED, SENT, type Port } from './serial'

/** The interrupt controller for devices, as on QEMU's virt board. Of its sources, only the serial port exists here. */
export const PLIC = 0x0c000000, PLIC_SIZE = 0x400000
export const SERIAL_SOURCE = 10
const SOURCES = 96
const PENDING = 0x1000, ENABLED = 0x2000, THRESHOLD = 0x200000, CLAIM = 0x200004

export interface Plic {
  /** 0 to 7 for each source; 0 is off. */
  priorities: readonly number[]
  /** One bit for each source. */
  enabled: readonly number[]
  threshold: number
  /** The serial port has asked, and this stays so until the program claims it, even if the reason goes away. */
  latched: boolean
  /** The program has claimed the interrupt and not completed it. Until then, no other comes from this source. */
  claimed: boolean
}
export const PLIC_START: Plic = { priorities: Array(SOURCES).fill(0), enabled: [0, 0, 0], threshold: 0, latched: false, claimed: false }

export const isPending = (p: Plic, asks: boolean): boolean => p.latched || (asks && !p.claimed)
const isEnabled = (p: Plic): boolean => ((p.enabled[0] >> SERIAL_SOURCE) & 1) === 1
/** Whether an interrupt of the serial port gets to the CPU. */
export const passes = (p: Plic): boolean => isEnabled(p) && p.priorities[SERIAL_SOURCE] > p.threshold

/** The value of a register, and the state afterwards; null if there is no such register. */
export function readPlic(p: Plic, at: number, asks: boolean): [number, Plic] | null {
  const pending = isPending(p, asks)
  if (at < 4 * SOURCES) return [p.priorities[at >> 2], p]
  if (at >= PENDING && at < PENDING + 12) return [at === PENDING && pending ? 1 << SERIAL_SOURCE : 0, p]
  if (at >= ENABLED && at < ENABLED + 12) return [p.enabled[(at - ENABLED) >> 2], p]
  if (at === THRESHOLD) return [p.threshold, p]
  // The threshold does not matter for a claim.
  if (at === CLAIM) return pending && isEnabled(p) && p.priorities[SERIAL_SOURCE] ? [SERIAL_SOURCE, { ...p, latched: false, claimed: true }] : [0, p]
  return null
}
export function writePlic(p: Plic, at: number, v: number): Plic | null {
  const change = (list: readonly number[], k: number, value: number) => list.map((x, j) => (j === k ? value : x))
  if (at < 4 * SOURCES) return at ? { ...p, priorities: change(p.priorities, at >> 2, v & 7) } : p
  if (at >= PENDING && at < PENDING + 12) return p
  if (at >= ENABLED && at < ENABLED + 12) return { ...p, enabled: change(p.enabled, (at - ENABLED) >> 2, v) }
  if (at === THRESHOLD) return { ...p, threshold: v & 7 }
  // Completing a source that is not enabled has no effect.
  if (at === CLAIM) return v === SERIAL_SOURCE && isEnabled(p) ? { ...p, claimed: false } : p
  return null
}

/** Where an interrupt of the serial port is, or the first switch that holds it back. `waiting` is how many bytes have arrived. */
export function explainSerial(p: Plic, port: Port, waiting: number, asks: boolean): string {
  const input = waiting ? `${waiting} byte${waiting > 1 ? 's' : ''} to read` : 'no input'
  const about = (): string => {
    if (p.claimed) return 'interrupt claimed, not completed'
    if (!(port.allowed & (ARRIVED | SENT)) && !p.latched) return 'does not interrupt'
    if (!isEnabled(p)) return 'interrupt not enabled in the PLIC'
    if (!p.priorities[SERIAL_SOURCE]) return 'interrupt has priority 0, which is off'
    if (!passes(p)) return 'interrupt not above the threshold'
    return isPending(p, asks) ? 'interrupt waits' : 'will interrupt'
  }
  return `${input}; ${about()}`
}
