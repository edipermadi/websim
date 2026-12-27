const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1; return n })
const crc32 = (bytes: Uint8Array) => { let c = 0xffffffff; for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0 }

/** A zip archive with a folder of small files, not compressed. */
export function zip(folder: string, files: Record<string, string | Uint8Array>): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder()
  const out: number[] = []
  const directory: number[] = []
  const put = (to: number[], ...fields: [value: number, size: number][]) => { for (const [v, size] of fields) for (let k = 0; k < size; k++) to.push((v >>> (8 * k)) & 255) }
  // 1 January 2026; a real time would make every download differ.
  const DATE = ((2026 - 1980) << 9) | (1 << 5) | 1
  for (const [name, text] of Object.entries(files)) {
    const path = encoder.encode(`${folder}/${name}`)
    const data = typeof text === 'string' ? encoder.encode(text) : text
    const start = out.length
    // Version, UTF-8 names, stored, time, date, checksum, both sizes, length of the name, no extra field.
    const common: [number, number][] = [[20, 2], [0x800, 2], [0, 2], [0, 2], [DATE, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [path.length, 2], [0, 2]]
    put(out, [0x04034b50, 4], ...common)
    out.push(...path)
    for (const b of data) out.push(b)
    put(directory, [0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [start, 4])
    directory.push(...path)
  }
  const count = Object.keys(files).length
  const at = out.length
  put(directory, [0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2], [directory.length, 4], [at, 4], [0, 2])
  return Uint8Array.from([...out, ...directory])
}
