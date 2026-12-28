import { ADDRESSES, CODE, DATA, MOVED_CODE, MOVED_DATA } from './image'

export { GROUPS, INTERNAL } from './image'

/** The library is picolibc, which comes from newlib; tests/generate-libc-rv32.mjs links it. It sits after the program and above the stack. */
export const LIBC_CODE = 0x00030000
/** The room for its code. */
export const LIBC_CODE_SIZE = 0x10000
/** Its variables, and then the heap. */
export const LIBC_RAM_SIZE = 0x10000
/** What tp must hold: the address of errno and other variables. */
export const LIBC_THREAD = 0x20010000

const names = new Map(Object.entries(ADDRESSES))
const byAddress = new Map([...names].map(([name, address]) => [address, name]))
export const libcAddress = (name: string): number | undefined => names.get(name)
export const libcName = (address: number): string | undefined => byAddress.get(address)

const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
let image: { code: Uint8Array; data: Uint8Array } | null = null
export const libcImage = () => (image ??= { code: bytes(CODE), data: bytes(DATA) })

/** The library for addresses that are 0x80000000 higher. Only some words contain an address, or the upper part of one. */
export function shiftedImage(): { code: Uint8Array; data: Uint8Array } {
  const shift = (old: Uint8Array, places: number[]) => { const b = old.slice(); for (const k of places) b[k + 3] ^= 0x80; return b }
  const { code, data } = libcImage()
  return { code: shift(code, MOVED_CODE), data: shift(data, MOVED_DATA) }
}
