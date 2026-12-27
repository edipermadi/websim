import type { CoreMachine, Place } from './arch'

/** Reads a value as entered: decimal, which may be negative, or hex with 0x. Returns null if it is not a number of this size. */
export function parseValue(text: string, size: number): bigint | null {
  const m = /^(-?)(0x[\da-f]+|\d+)$/i.exec(text.trim().replaceAll('_', ''))
  if (!m) return null
  const v = m[1] ? -BigInt(m[2]) : BigInt(m[2])
  const bits = BigInt(8 * size)
  return v < 1n << bits && v >= -(1n << (bits - 1n)) ? BigInt.asUintN(8 * size, v) : null
}

/** Changes made by hand between instructions. The machine does not know them, so they are undone here, in order with its own steps. */
export function createEdits(machine: () => CoreMachine) {
  let list: { executed: number; place: Place; old: number | bigint }[] = []
  /** Whether the last thing that happened is an edit, not an instruction. */
  const isLast = () => list.length > 0 && list[list.length - 1].executed === machine().executed
  return {
    clear(): void { list = [] },
    write(place: Place, value: bigint): void {
      list.push({ executed: machine().executed, place, old: place.read() })
      place.write!(value)
    },
    canUndo: () => isLast() || machine().canUndo,
    /** Takes back the last edit or instruction. */
    undo(): void {
      const m = machine()
      if (!isLast()) { m.undo(); return }
      const { place, old } = list.pop()!
      place.write!(BigInt(old))
      // An instruction that failed after the edit did not count as executed.
      m.stopped = null
    },
  }
}
