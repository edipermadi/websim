import { ADDRESSES, CODE, DATA } from './image'

export { GROUPS, INTERNAL } from './image'

/** The library is newlib from Arm's toolchain; tests/generate-libc-a64.mjs links it. It sits after the program and above the stack. */
export const LIBC_CODE = 0x00420000
/** The room for its code. */
export const LIBC_CODE_SIZE = 0x40000
/** Its variables, and then the heap. */
export const LIBC_RAM_SIZE = 0x10000

const names = new Map(Object.entries(ADDRESSES))
const byAddress = new Map([...names].map(([name, address]) => [address, name]))
export const libcAddress = (name: string): number | undefined => names.get(name)
export const libcName = (address: number): string | undefined => byAddress.get(address)

const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
let image: { code: Uint8Array; data: Uint8Array } | null = null
export const libcImage = () => (image ??= { code: bytes(CODE), data: bytes(DATA) })
