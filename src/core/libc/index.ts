import { ADDRESSES, CODE, DATA } from './image'

export { GROUPS, ON_CORTEX_A } from './image'

/** The library is newlib-nano as built for real boards; tests/generate-libc.mjs links it. It sits after the program and above the stack. */
export const LIBC_CODE = 0x00018000
/** Its variables, and then the heap. */
export const LIBC_RAM_SIZE = 0x8000

const names = new Map(Object.entries(ADDRESSES))
const byAddress = new Map([...names].map(([name, address]) => [address, name]))
/** Where a function of the library is, without bit 0. */
export const libcAddress = (name: string): number | undefined => names.get(name)
export const libcName = (address: number): string | undefined => byAddress.get(address)

const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
let image: { code: Uint8Array; data: Uint8Array } | null = null
export const libcImage = () => (image ??= { code: bytes(CODE), data: bytes(DATA) })
