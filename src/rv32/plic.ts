import { ARRIVED, SENT, type Port } from './serial'

/** The interrupt controller for devices, as on QEMU's virt board. Of its sources, only the serial port exists here. */
export const PLIC = 0x0c000000, PLIC_SIZE = 0x400000
export const SERIAL_SOURCE = 10
const SOURCES = 96
const PENDING = 0x1000, ENABLED = 0x2000, THRESHOLD = 0x200000, CLAIM = 0x200004
/** Machine mode and supervisor mode have their own registers, at these distances. */
const NEXT_ENABLED = 0x80, NEXT_THRESHOLD = 0x1000
export interface Context { /** One bit for each source. */ enabled: readonly number[]; threshold: number }

export interface Plic {
  /** 0 to 7 for each source; 0 is off. */
  priorities: readonly number[]
  /** For machine mode, and for supervisor mode. */
  contexts: readonly Context[]
  /** The serial port has asked, and this stays so until the program claims it, even if the reason goes away. */
  latched: boolean
  /** The program has claimed the interrupt and not completed it. Until then, no other comes from this source. */
  claimed: boolean
}
export const PLIC_START: Plic = { priorities: Array(SOURCES).fill(0), contexts: Array(2).fill({ enabled: [0, 0, 0], threshold: 0 }), latched: false, claimed: false }

export const isPending = (p: Plic, asks: boolean): boolean => p.latched || (asks && !p.claimed)
const isEnabled = (c: Context): boolean => ((c.enabled[0] >> SERIAL_SOURCE) & 1) === 1
/** Whether an interrupt of the serial port gets to machine mode (0) or supervisor mode (1). */
export const passes = (p: Plic, context: number): boolean => isEnabled(p.contexts[context]) && p.priorities[SERIAL_SOURCE] > p.contexts[context].threshold
/** The context of a register, and its place in the first one. */
function find(at: number): [context: number, at: number] {
  for (const [first, size, next] of [[ENABLED, 12, NEXT_ENABLED], [THRESHOLD, 8, NEXT_THRESHOLD]]) if (at >= first + next && at < first + next + size) return [1, at - next]
  return [0, at]
}

/** The value of a register, and the state afterwards; null if there is no such register. */
export function readPlic(p: Plic, at: number, asks: boolean): [number, Plic] | null {
  const pending = isPending(p, asks)
  if (at < 4 * SOURCES) return [p.priorities[at >> 2], p]
  if (at >= PENDING && at < PENDING + 12) return [at === PENDING && pending ? 1 << SERIAL_SOURCE : 0, p]
  const [n, place] = find(at), c = p.contexts[n]
  if (place >= ENABLED && place < ENABLED + 12) return [c.enabled[(place - ENABLED) >> 2], p]
  if (place === THRESHOLD) return [c.threshold, p]
  // The threshold does not matter for a claim.
  if (place === CLAIM) return pending && isEnabled(c) && p.priorities[SERIAL_SOURCE] ? [SERIAL_SOURCE, { ...p, latched: false, claimed: true }] : [0, p]
  return null
}
export function writePlic(p: Plic, at: number, v: number): Plic | null {
  const change = <T>(list: readonly T[], k: number, value: T) => list.map((x, j) => (j === k ? value : x))
  if (at < 4 * SOURCES) return at ? { ...p, priorities: change(p.priorities, at >> 2, v & 7) } : p
  if (at >= PENDING && at < PENDING + 12) return p
  const [n, place] = find(at), c = p.contexts[n]
  if (place >= ENABLED && place < ENABLED + 12) return { ...p, contexts: change(p.contexts, n, { ...c, enabled: change(c.enabled, (place - ENABLED) >> 2, v) }) }
  if (place === THRESHOLD) return { ...p, contexts: change(p.contexts, n, { ...c, threshold: v & 7 }) }
  // Completing a source that is not enabled has no effect.
  if (place === CLAIM) return v === SERIAL_SOURCE && isEnabled(c) ? { ...p, claimed: false } : p
  return null
}

/** Where an interrupt of the serial port is, or the first switch that holds it back. `waiting` is how many bytes have arrived. */
export function explainSerial(p: Plic, port: Port, waiting: number, asks: boolean): string {
  const input = waiting ? `${waiting} byte${waiting > 1 ? 's' : ''} to read` : 'no input'
  const about = (): string => {
    if (p.claimed) return 'interrupt claimed, not completed'
    if (!(port.allowed & (ARRIVED | SENT)) && !p.latched) return 'does not interrupt'
    const n = isEnabled(p.contexts[1]) ? 1 : 0
    if (!isEnabled(p.contexts[n])) return 'interrupt not enabled in the PLIC'
    if (!p.priorities[SERIAL_SOURCE]) return 'interrupt has priority 0, which is off'
    if (!passes(p, n)) return 'interrupt not above the threshold'
    return isPending(p, asks) ? 'interrupt waits' : 'will interrupt'
  }
  return `${input}; ${about()}`
}
