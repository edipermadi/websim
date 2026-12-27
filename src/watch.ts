import type { CoreMachine, CoreProgram, Readable } from './arch'

export const WATCH_SIZES = [1, 2, 4, 8] as const
/** What to watch, as entered: a register, or a label or address with the number of bytes there. */
export interface WatchSpec { text: string; size: number }

/** A watched place in a loaded program. */
export interface Watch extends Readable {
  /** The value when it was last looked at. */
  last: number | bigint
}

/** Finds what a watch refers to. Labels move when the program is edited, so this is done for every build. Returns what is wrong if there is no such place. */
export function resolveWatch(spec: WatchSpec, machine: CoreMachine, program: CoreProgram, register: (name: string) => Readable | null): Watch | string {
  const text = spec.text.trim()
  const reg = register(text)
  if (reg) return { ...reg, last: reg.read() }
  const m = /^([\w.$]+)(?:\s*([+-])\s*(0x[\da-f]+|\d+))?$/i.exec(text)
  if (!m) return 'Enter a register, a label such as total or total + 4, or a hex address.'
  // As in the memory view, an address is hex with or without 0x.
  const base = program.symbols.get(m[1]) ?? (/^(0x)?[\da-f]{1,8}$/i.test(m[1]) ? parseInt(m[1], 16) : NaN)
  if (Number.isNaN(base) && /^pc$/i.test(m[1])) return 'pc changes with every instruction. Use a breakpoint instead.'
  if (Number.isNaN(base)) return `There is no register or label called ${m[1]}.`
  const address = base + (m[3] ? Number(m[3]) * (m[2] === '-' ? -1 : 1) : 0)
  const { size } = spec
  for (let k = 0; k < size; k++) if (address < 0 || machine.peek(address + k) === null) return `Nothing is mapped at 0x${Math.max(0, address + k).toString(16)}.`
  const part = (from: number, bytes: number) => {
    let v = 0
    for (let k = bytes - 1; k >= 0; k--) v = v * 256 + (machine.peek(address + from + k) ?? 0)
    return v
  }
  const read = size === 8 ? () => (BigInt(part(4, 4)) << 32n) | BigInt(part(0, 4)) : () => part(0, size)
  return { read, size, last: read() }
}

/** Looks at all watches again. Returns the index of the first that changed, with its old value, or null. */
export function changedWatch(watches: (Watch | string)[]): { index: number; from: number | bigint; to: number | bigint } | null {
  let hit: { index: number; from: number | bigint; to: number | bigint } | null = null
  for (let index = 0; index < watches.length; index++) {
    const w = watches[index]
    if (typeof w === 'string') continue
    const to = w.read()
    if (to === w.last) continue
    hit ??= { index, from: w.last, to }
    w.last = to
  }
  return hit
}

export const watchHex = (v: number | bigint, size: number) => `0x${v.toString(16).padStart(2 * size, '0')}`
export const watchSigned = (v: number | bigint, size: number) => BigInt.asIntN(8 * size, BigInt(v)).toString()
