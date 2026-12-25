/** Programs in links: deflated, then base64url. The fragment is never sent to a server. */
async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const body = new Blob([bytes as BlobPart]).stream().pipeThrough(stream as ReadableWritablePair<Uint8Array, Uint8Array<ArrayBuffer>>)
  return new Uint8Array(await new Response(body).arrayBuffer())
}

export async function programHash(source: string): Promise<string> {
  const packed = await pipe(new TextEncoder().encode(source), new CompressionStream('deflate-raw'))
  let s = ''
  for (const b of packed) s += String.fromCharCode(b)
  return `#code=${btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`
}

/** Marks a link as coming from an exercise of the course, so that the code can go back there. */
export const withExercise = (hash: string, id: string) => `${hash}&exercise=${id}`
/** The exercise that a link came from, or ''. Once the code is edited, only this part of the link remains. */
export const exerciseFromHash = (hash: string) => /^#(?:code=[\w-]+&)?exercise=([\w-]+)$/.exec(hash)?.[1] ?? ''

export async function programFromHash(hash: string): Promise<string | null> {
  const m = /^#code=([\w-]+)(?:&exercise=[\w-]+)?$/.exec(hash)
  if (!m) return null
  try {
    const packed = Uint8Array.from(atob(m[1].replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
    return new TextDecoder().decode(await pipe(packed, new DecompressionStream('deflate-raw')))
  } catch {
    return null
  }
}
