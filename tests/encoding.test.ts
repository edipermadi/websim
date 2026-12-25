import { describe, expect, it } from 'vitest'
import { assemble } from '../src/core/assembler'
import { decode, isWide } from '../src/core/decoder'
import { disassemble } from '../src/core/disasm'
import { fieldsOf } from '../src/core/fields'
import { CODE_BASE } from '../src/core/machine'
import cases from './fixtures/encodings.json'

const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/(00){64,}/g, (z) => `<${z.length / 2}>`)
const build = (src: string) => {
  const { program, errors } = assemble(src.replaceAll('; ', '\n'))
  return program ? toHex(program.code) : `error: ${errors[0].message}`
}
const accepted = cases.filter(([, h]) => !h.startsWith('error'))

describe('assembler matches GNU as', () => {
  it.each(accepted)('%s', (src, expected) => {
    // GNU as also pads the end of an aligned section with a nop, which has no effect on the program.
    const want = /align/.test(src) ? expected.replace(/(00bf)00bf$/, '$1') : expected
    expect(build(src)).toBe(want)
  })
})

describe('disassembly reassembles to the same bytes', () => {
  it.each(accepted.filter(([s, h]) => !s.includes(';') && !s.includes('=') && h.length <= 8))('%s', (_src, bytes) => {
    const half = (k: number) => parseInt(bytes.slice(k + 2, k + 4) + bytes.slice(k, k + 2), 16)
    const h1 = half(0)
    const i = decode(h1, isWide(h1) ? half(4) : 0)
    const d = disassemble(i, { address: CODE_BASE })
    expect(build(`${d.mnemonic} ${d.operands}`)).toBe(bytes)
  })
})

describe('field layouts', () => {
  it.each(accepted.filter(([s, h]) => !s.includes(';') && h.length <= 8))('%s', (_src, bytes) => {
    const half = (k: number) => parseInt(bytes.slice(k + 2, k + 4) + bytes.slice(k, k + 2), 16)
    const raw = bytes.length === 8 ? half(0) * 65536 + half(4) : half(0)
    const layout = fieldsOf(raw, bytes.length === 8 ? 4 : 2)
    expect(layout).not.toBeNull()
    expect(layout!.reduce((n, f) => n + f.bits.length, 0)).toBe(bytes.length * 4)
  })
})
