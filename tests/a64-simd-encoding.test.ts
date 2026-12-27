import { describe, expect, it } from 'vitest'
import { MNEMONICS, assemble } from '../src/arm-v8/assembler'
import { decode, disassemble, fieldsOf } from '../src/arm-v8/isa'
import { FORMS, sampleOf } from '../src/arm-v8/simd'
import fixtures from './fixtures/encodings-a64-simd.json'

const texts = fixtures.texts as [source: string, code: string][]
const words = fixtures.words as [code: string, text: string | null][]
const build = (source: string) => {
  const { program, errors } = assemble(`${source}\n`)
  return program ? new DataView(program.code.buffer).getUint32(0, true).toString(16).padStart(8, '0') : `error: ${errors[0].message}`
}
const text = (raw: number) => { const t = disassemble(decode(raw), 0x400000, () => undefined); return `${t.mnemonic} ${t.operands}`.trim() }
/** Numbers in one notation, whoever wrote them. */
const plain = (s: string) => s.replace(/#(-?0x[\da-f]+|-?[\d.]+(e[+-]?\d+)?)/g, (_, n) => `#${/^0x.{12}/.test(n) ? n : Number(n)}`).replace(/\. \+ (-?\d+)$/, (_, n) => `0x${(0x400000 + Number(n)).toString(16)}`)

describe('A64 floating point and NEON encodings', () => {
  it('assembles to the same code as GNU as', () => {
    const bad = texts.flatMap(([source, expected]) => {
      const got = build(source)
      return (expected.startsWith('error') ? got.startsWith('error') : got === expected) ? [] : [`${source}\n  gnu ${expected}\n  sim ${got}`]
    })
    expect(bad).toEqual([])
    expect(texts.length).toBeGreaterThan(3000)
  })
  it('knows the same instructions as GNU as, with the same text as objdump', () => {
    const bad = words.flatMap(([code, want]) => {
      // These prefetches came with a later version of the architecture.
      if (want && /p[ls][dit]slc|rprfm/.test(want)) return []
      const raw = parseInt(code, 16)
      const got = decode(raw).kind === 'illegal' ? null : text(raw)
      return got === want || (got && want && plain(got) === plain(want)) ? [] : [`${code} objdump ${want}, sim ${got}`]
    })
    expect(bad).toEqual([])
    expect(words.filter(([, t]) => t).length).toBeGreaterThan(3000)
  })
  it('has every name and form in the fixtures', () => {
    const seen = new Set([...texts.filter(([, c]) => !c.startsWith('error')).map(([, c]) => c), ...words.filter(([, t]) => t).map(([c]) => c)].map((c) => decode(parseInt(c, 16)).form))
    expect(FORMS.filter((f) => !seen.has(f) && !['ins', 'dup', 'umov', 'not'].includes(f.name)).map(sampleOf)).toEqual([])
    for (const f of FORMS) expect(MNEMONICS.has(f.name)).toBe(true)
  })
  it('disassembles to text that assembles to the same code', () => {
    for (const [code, want] of words) if (want && !want.includes('. + ')) expect(build(text(parseInt(code, 16))), `${want} -> ${text(parseInt(code, 16))}`).toBe(code)
    for (const f of FORMS) expect(build(sampleOf(f)), sampleOf(f)).toMatch(/^[0-9a-f]{8}$/)
  })
  it('splits every instruction into 32 named bits', () => {
    for (const [code, want] of words) if (want) expect(fieldsOf(decode(parseInt(code, 16))).map((f) => f.bits).join('')).toBe(parseInt(code, 16).toString(2).padStart(32, '0'))
  })
  it('keeps floating-point constants after the code', () => {
    const bytes = (source: string) => [...assemble(source).program!.code].map((b) => b.toString(16).padStart(2, '0')).join('')
    // From GNU as: pools are sorted by size and aligned.
    expect(bytes('ldr s0, =0x3fc00000\nret')).toBe('4000001cc0035fd60000c03f')
    expect(bytes('ldr q0, =0x112233445566778899aabbccddeeff00\nret')).toBe('8000009cc0035fd6000000000000000000ffeeddccbbaa998877665544332211')
    expect(bytes('ldr d0, =-1\nret')).toBe('4000005cc0035fd6ffffffffffffffff')
  })
  it('explains common mistakes', () => {
    expect(build('fmov d0, #0.1')).toMatch(/cannot encode 0.1.*\.double/)
    expect(build('fmov s0, #0.0')).toMatch(/no constant 0.*wzr/)
    expect(build('ldr d0, =1.5')).toMatch(/whole numbers.*\.double/)
    expect(build('fadd d0, d1, s2')).toMatch(/no form.*fadd d0, d1, d2/)
    expect(build('add v0.4s, v1.4s, v2.8h')).toMatch(/no form.*add v0\.4s, v1\.4s, v2\.4s/)
    expect(build('ld1 {v0.4s}, [x0, #16]')).toMatch(/without an offset/)
    expect(build('ld1 {v0.4s, v2.4s}, [x0]')).toMatch(/follow one another/)
    expect(build('shl v0.4s, v1.4s, #32')).toMatch(/distance is 32, but goes from 0 to 31/)
    expect(build('mov v0.s[4], w0')).toMatch(/index is 4, but goes from 0 to 3/)
    expect(build('ldp s0, d1, [x0]')).toMatch(/same size/)
    expect(build('fmla v0.16b, v1.16b, v2.16b')).toMatch(/no form/)
    // The bytes are those of GNU as.
    const { program } = assemble('nop\n.float16 1.5, -0.1, 65504, 65519, 1e-8, 5.9604645e-8, 0.00006, 3.14159, 2049, 2051')
    expect([...new Uint16Array(program!.code.slice(4, 24).buffer)]).toEqual([0x3e00, 0xae66, 0x7bff, 0x7bff, 0, 1, 0x3ef, 0x4248, 0x6800, 0x6802])
    expect(build('.float16 65520')).toMatch(/does not fit in half precision/)
  })
})
