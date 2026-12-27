import { describe, expect, it } from 'vitest'
import { assemble } from '../src/arm-v8/assembler'
import { decode, decodeBitmask, disassemble, encodeBitmask, fieldsOf } from '../src/arm-v8/isa'
import fixtures from './fixtures/encodings-a64.json'

const cases = fixtures as [source: string, code: string, text?: string][]
const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/(00){64,}/g, (z) => `<${z.length / 2}>`)
const build = (source: string) => {
  const { program, errors } = assemble(source.replaceAll('; ', '\n'))
  return program ? toHex(program.code) : `error: ${errors[0].message}`
}
const word = (bytes: string) => parseInt(bytes.match(/../g)!.reverse().join(''), 16)
const text = (raw: number) => { const t = disassemble(decode(raw), 0x400000, () => undefined); return `${t.mnemonic} ${t.operands}`.trim() }
/** The same notation for numbers, whoever wrote them: unsigned decimal. */
const plain = (s: string) => s.replace(/ <.*?>/g, '').replace(/#?(-?)\b(0x[0-9a-f]+|\d+)\b/g, (_, sign, n) => String(BigInt.asUintN(/\bw\d|wzr/.test(s) && !/\[/.test(s) ? 32 : 64, sign ? -BigInt(n) : BigInt(n))))
  // objdump writes addresses without 0x.
const branch = (s: string) => s.replace(/(^| )([0-9a-f]{6,})( <.*>)?$/, '$10x$2')

/** GNU as cuts off constants that do not fit, or only warns. Here they are errors. The last one is a size that no CPU of this site needs. */
const STRICTER = ['mov w0, #-0x80000001', 'ldr w0, =0x123456789', '.xword 0x10000000000000000', '.fill 2, 8, 1; nop']

describe('A64', () => {
  it('assembles to the same code as GNU as', () => {
    const bad: string[] = []
    for (const [source, expected] of cases) {
      const got = build(source)
      if (STRICTER.includes(source)) { expect(got, source).toMatch(/^error/); continue }
      if (expected.startsWith('error') ? !got.startsWith('error') : got !== expected) bad.push(`${source}\n  gnu ${expected}\n  sim ${got}`)
    }
    expect(bad).toEqual([])
    expect(cases.length).toBeGreaterThan(2000)
  })
  it('disassembles to the same text as objdump', () => {
    const bad: string[] = []
    let n = 0
    for (const [source, code, want] of cases) {
      // This name came with a later version of the architecture.
      if (!want || want.includes('pldslc')) continue
      n++
      const got = text(word(code))
      if (plain(got) !== plain(branch(want))) bad.push(`${source}: objdump ${want}, sim ${got}`)
    }
    expect(bad).toEqual([])
    expect(n).toBeGreaterThan(1000)
  })
  it('disassembles to text that assembles to the same code', () => {
    for (const [source, code] of cases) if (code.length === 8) expect(build(text(word(code))), `${source} -> ${text(word(code))}`).toBe(code)
  })
  it('splits every instruction into 32 named bits', () => {
    for (const [, code] of cases) if (code.length === 8) expect(fieldsOf(decode(word(code))).map((f) => f.bits).join('')).toBe(word(code).toString(2).padStart(32, '0'))
  })
  it('encodes every logical constant', () => {
    for (const sf of [false, true]) {
      const seen = new Set<bigint>()
      for (let n = 0; n < (sf ? 2 : 1); n++) for (let r = 0; r < 64; r++) for (let s = 0; s < 64; s++) {
        const v = decodeBitmask(n, r, s, sf)
        if (v === null) continue
        seen.add(v)
        const bits = encodeBitmask(v, sf)!
        expect(decodeBitmask(bits >> 12, (bits >> 6) & 63, bits & 63, sf)).toBe(v)
      }
      expect(seen.size).toBe(sf ? 5334 : 1302)
    }
  })
  it('random bit patterns decode to something that assembles back, or to nothing', () => {
    let seed = 1, known = 0
    for (let k = 0; k < 60000; k++) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      // The low bits of this generator are poor, so two of its values make one.
      const high = seed >>> 16
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      const raw = ((high << 16) | (seed >>> 16)) >>> 0
      const i = decode(raw)
      if (i.kind === 'illegal') continue
      known++
      const t = text(raw)
      const back = build(t)
      // Unused fields and unpredictable register choices have no text of their own.
      if (back.startsWith('error')) { expect(back, `${t} (${raw.toString(16)})`).toMatch(/two ways|cannot load two|cannot use x\d+ as data|not used for|too far away|cannot use [xw]?(zr|sp)|Negative|can only be read/); continue }
      if (i.kind === 'exclusive' || i.kind === 'casp' || i.op === 'smulh' || i.op === 'umulh') continue
      expect(text(word(back)), raw.toString(16)).toBe(t)
    }
    expect(known).toBeGreaterThan(10000)
  }, 20000)
  it('leaves other instruction sets and extensions alone', () => {
    // fmlal v0.2s, v1.2h, v2.2h; sha512h q0, q1, v2.2d; ldapr x0, [x1]; casp with an odd register; eretaa; sm4e v0.4s, v1.4s; usdot.
    for (const raw of [0x0e22ec20, 0xce628020, 0xf8bfc020, 0x48217c82, 0xd69f0bff, 0xcec08420, 0x4e829c20, 0xffffffff]) expect(decode(raw).kind, raw.toString(16)).toBe('illegal')
  })
})
