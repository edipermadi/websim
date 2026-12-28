import { EXECUTE, READ, WRITE } from './csr'

/** Virtual memory with two levels of tables: Sv32. */
export const PAGE = 4096
const SUPERPAGE = PAGE * 1024
/** Bits of a page table entry. */
export const V = 1, R = 2, W = 4, X = 8, U = 16, G = 32, A = 64, D = 128
/** The highest bit of satp turns it on. */
export const isPaged = (satp: number): boolean => satp >= 2 ** 31
/** The address of the first table. Physical addresses have up to 34 bits. */
export const rootOf = (satp: number): number => (satp & 0x3fffff) * PAGE

export interface Access { right: number; /** User mode, or supervisor mode. */ user: boolean; /** SUM: supervisor mode may use pages of user mode. */ sum: boolean; /** MXR: code can be loaded. */ mxr: boolean }
/** Why an address cannot be used. `table` is the entry that could not be read, or -1. */
export interface Problem { why: string; table: number }

const hex = (v: number) => `0x${v.toString(16)}`
/** Finds the physical address that belongs to a virtual one. `load` gives an entry, or null if it cannot be read. */
export function walk(satp: number, address: number, { right, user, sum, mxr }: Access, load: (address: number) => number | null): number | Problem {
  let table = rootOf(satp)
  for (let level = 1; ; level--) {
    const at = table + 4 * ((level ? address >>> 22 : address >>> 12) & 0x3ff)
    const entry = load(at)
    if (entry === null) return { why: `the page table entry at ${hex(at)} cannot be read`, table: at }
    const no = (why: string): Problem => ({ why: `${why} in its page table entry ${hex(entry)} at ${hex(at)}`, table: -1 })
    if (!(entry & V)) return no('V is 0')
    if ((entry & (R | W)) === W) return no('W is 1 and R is 0, which has no meaning,')
    const place = (entry >>> 10) * PAGE
    if (!(entry & (R | X))) {
      if (!level) return no('R, W and X are 0, which means another table, but there are only two levels,')
      if (entry & (U | A | D)) return no('U, A or D is 1, which must not be for another table,')
      table = place
      continue
    }
    if (user && !(entry & U)) return no('U is 0, so user mode cannot use it,')
    if (!user && entry & U && right === EXECUTE) return no('U is 1, so supervisor mode cannot run code there,')
    if (!user && entry & U && !sum) return no('U is 1, and supervisor mode needs SUM in sstatus to use it,')
    if (right === READ && !(entry & R) && !(mxr && entry & X)) return no('R is 0')
    if (right === WRITE && !(entry & W)) return no('W is 0')
    if (right === EXECUTE && !(entry & X)) return no('X is 0')
    if (level && place % SUPERPAGE) return no('the address is not a multiple of 4 MB, which a page of the first level needs,')
    if (!(entry & A)) return no('A is 0')
    if (right === WRITE && !(entry & D)) return no('D is 0')
    return place + (address & (level ? SUPERPAGE - 1 : PAGE - 1))
  }
}

export interface Range { from: number; /** The first address after it. */ to: number; physical: number; flags: number }
/** So many tables of the second level are looked at, in case satp points at something else. */
const TABLES = 64
/** All that the tables map, with neighbours joined. */
export function rangesOf(satp: number, load: (address: number) => number | null): Range[] {
  const list: Range[] = []
  let tables = 0
  const add = (from: number, size: number, entry: number) => {
    const physical = (entry >>> 10) * PAGE, flags = entry & (R | W | X | U), last = list.at(-1)
    if (last && last.to === from && last.flags === flags && last.physical + (last.to - last.from) === physical) last.to += size
    else list.push({ from, to: from + size, physical, flags })
  }
  const valid = (entry: number | null): entry is number => entry !== null && (entry & V) !== 0
  for (let one = 0; one < 1024; one++) {
    const first = load(rootOf(satp) + 4 * one)
    if (!valid(first)) continue
    if (first & (R | X)) { add(one * SUPERPAGE, SUPERPAGE, first); continue }
    if (++tables > TABLES) break
    for (let two = 0; two < 1024; two++) {
      const second = load((first >>> 10) * PAGE + 4 * two)
      if (valid(second) && second & (R | X)) add(one * SUPERPAGE + two * PAGE, PAGE, second)
    }
  }
  return list
}
/** What satp says, in words. */
export const explainSatp = (satp: number): string => (isPaged(satp) ? `on, with the first table at ${hex(rootOf(satp))}` : 'off: addresses are physical')
export function explainRanges(ranges: readonly Range[]): string {
  const letters = (f: number) => [[R, 'r'], [W, 'w'], [X, 'x'], [U, 'u']].map(([bit, letter]) => (f & (bit as number) ? letter : '-')).join('')
  const shown = ranges.slice(0, 12).map((r) => `${letters(r.flags)} ${hex(r.from)} to ${hex(r.to - 1)}${r.from === r.physical ? '' : ` at ${hex(r.physical)}`}`)
  return ranges.length ? shown.join('; ') + (ranges.length > 12 ? `; and ${ranges.length - 12} more` : '') : 'nothing is mapped'
}
