import { IRQ, NOTHING } from './gic'

/** What esr_el1 and spsr_el1 say, in words. */
const CLASSES: Record<number, string> = {
  0x00: 'undefined instruction', 0x15: 'svc', 0x18: 'system register that EL0 may not use', 0x20: 'no instruction can be fetched, from EL0', 0x21: 'no instruction can be fetched, from EL1',
  0x22: 'pc is not a multiple of 4', 0x24: 'failed load or store, from EL0', 0x25: 'failed load or store, from EL1', 0x26: 'sp is not a multiple of 16', 0x3c: 'brk',
}
/** The classes for the reference. */
export const CLASS_TABLE = Object.entries(CLASSES).map(([k, text]): [string, string] => [`0x${Number(k).toString(16).padStart(2, '0')}`, text])

export function explainSyndrome(esr: bigint): string {
  if (!esr) return ''
  const ec = Number(esr >> 26n) & 63, iss = Number(esr & 0x1ffffffn)
  const text = CLASSES[ec] ?? `class 0x${ec.toString(16)}`
  if (ec === 0x15 || ec === 0x3c) return `${text} #${iss & 0xffff}`
  if (ec < 0x20 || ec > 0x25 || ec === 0x22) return text
  const why = iss & 0x3f
  const reason = why === 0x21 ? 'the address is not aligned' : (why & 0x3c) === 0x0c ? 'not allowed' : 'nothing is mapped there'
  return `${ec > 0x23 ? `failed ${iss & 0x40 ? 'store' : 'load'}, from EL${ec & 1}` : text}: ${reason}`
}

const mask = (daif: number) => [...'DAIF'].filter((_, k) => daif & (0x200 >> k)).join('')
export const explainMasks = (daif: number): string => (mask(daif) ? `masks ${mask(daif)}` : 'no masks')
export function explainStatus(spsr: bigint): string {
  const v = Number(spsr & 0xffffffffn)
  const level = { 0: 'EL0', 4: 'EL1 with sp_el0', 5: 'EL1' }[v & 31]
  return level ? `eret goes to ${level}, ${explainMasks(v & 0x3c0)}` : `eret cannot use mode ${v & 31}`
}

const SOURCES: Record<number, string> = { [IRQ.timer]: 'virtual timer', [IRQ.physical]: 'physical timer', [IRQ.uart]: 'serial port' }
const irq = (n: number) => (SOURCES[n] ? `${n} (${SOURCES[n]})` : String(n))
/** Counts until the next timer fires. */
export const explainTimer = (left: number | null): string => (left === null ? 'off' : left ? `fires in ${left.toLocaleString('en')} count${left > 1 ? 's' : ''}` : 'has fired')
export function explainInterrupts(on: boolean, waiting: number, active: number[]): string {
  if (!on) return 'the controller is off'
  return [active.length ? `handling ${active.map(irq).join(', ')}` : '', waiting === NOTHING ? '' : `${irq(waiting)} waits`].filter(Boolean).join('; ') || 'none waits'
}
