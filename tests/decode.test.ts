import { describe, expect, it } from 'vitest'
import { ARM } from '../src/arm/book'
import { A64_BOOK } from '../src/arm-v8/book'
import { KIT as A64_KIT } from '../src/arm-v8/book/kit'
import { RV32_BOOK } from '../src/rv32/book'
import { KIT as RV32_KIT } from '../src/rv32/book/kit'
import { armKit } from '../src/thumb2'
import type { Book, Kit } from '../src/thumb2/book'
import { codeText, looksLikeCode, parseCode, swapped } from '../src/thumb2/machine-code'
import { THUMB } from '../src/thumb2/names'
import a64 from './fixtures/encodings-a64.json'
import simd from './fixtures/encodings-a64-simd.json'
import arm from './fixtures/encodings-arm.json'
import armDsp from './fixtures/encodings-dsp-arm.json'
import armFp from './fixtures/encodings-fp-arm.json'
import armNeon from './fixtures/encodings-neon-arm.json'
import thumb from './fixtures/encodings.json'
import thumbDsp from './fixtures/encodings-dsp-thumb.json'
import thumbFp from './fixtures/encodings-fp-thumb.json'
import thumbNeon from './fixtures/encodings-neon-thumb.json'
import rv32c from './fixtures/encodings-rv32-c.json'
import rv32 from './fixtures/encodings-rv32.json'

const ARM_KIT = armKit(ARM), THUMB_KIT = armKit(THUMB)
const pairs = (hex: string) => hex.match(/../g)!.join(' ')
/** Without directives and constants, which would put data between the instructions. */
const only = (list: unknown[]) => (list as string[][]).filter(([source, h]) => /^([\da-f]{4})+$/.test(h) && !/(^|[\s;])\.[a-z]|=/.test(source)).map(([source, h]) => [source, pairs(h)])
const SETS: [string, Book, Kit, string[][]][] = [
  ['ARM', ARM, ARM_KIT, only([...arm, ...armDsp, ...armFp, ...armNeon])],
  ['Thumb', THUMB, THUMB_KIT, only([...thumb, ...thumbDsp, ...thumbFp, ...thumbNeon])],
  ['A64', A64_BOOK, A64_KIT, [...only(a64), ...(simd as { texts: string[][] }).texts.filter(([, h]) => /^[\da-f]{8}$/.test(h))]],
  ['RV32', RV32_BOOK, RV32_KIT, only([...rv32, ...rv32c.filter(([s]) => !/unimp/.test(s))])],
]
const texts = (kit: Kit, code: string) => { const u = parseCode(code, kit.decoder.unit); if (typeof u === 'string') throw new Error(u); return kit.decoder.decode(u).map((d) => d.text) }

describe('decoder', () => {
  it.each(SETS)('%s: knows all code of the fixtures, with an article and all bits', (_n, book, kit, list) => {
    expect(list.length).toBeGreaterThan(250)
    const { unit, decode } = kit.decoder
    const bad: string[] = []
    for (const [source, code] of list) {
      const units = parseCode(code, unit) as number[]
      const decoded = decode(units)
      for (const d of decoded) {
        const page = d.article && book.lookup(d.article)
        if (!d.known || !page || !('names' in page)) bad.push(`${source}: ${d.text}, article ${d.article}`)
        d.rows.forEach((row, k) => { if (row.reduce((n, f) => n + f.bits.length, 0) !== (d.rows.length > 1 ? 16 : d.tops[k] + 1)) bad.push(`${source}: bits`) })
        if (parseInt(d.rows.flat().map((f) => f.bits).join(''), 2) !== parseInt(d.code.replace(' ', ''), 16)) bad.push(`${source}: ${d.code}`)
      }
      if (decoded.map((d) => d.code).join('').replaceAll(' ', '') !== codeText(units, unit).replaceAll(' ', '')) bad.push(`${source}: length`)
    }
    expect(bad.slice(0, 20)).toEqual([])
  })
  it.each(SETS)('%s: the samples of the page work', (_n, _b, kit) => { for (const s of kit.decoder.samples) expect(kit.decoder.decode(parseCode(s.code, kit.decoder.unit) as number[]).every((d) => d.known), s.code).toBe(true) })
  it('explains instructions and fields', () => {
    expect(texts(ARM_KIT, 'e0810002')).toEqual(['add r0, r1, r2'])
    expect(ARM_KIT.decoder.decode([0xe0810002])[0].fields.filter((f) => f.meaning).map((f) => `${f.name} ${f.meaning}`)).toEqual(['cond always', 'Rn r1', 'Rd r0', 'Rm r2'])
    expect(ARM_KIT.decoder.decode([0xe92d4010])[0].fields.find((f) => f.name === 'list')?.meaning).toBe('{r4, lr}')
    expect(texts(THUMB_KIT, 'f240 4030 1888')).toEqual(['movw r0, #0x430', 'adds r0, r1, r2'])
    expect(texts(THUMB_KIT, 'bfc8 4608 4770')).toEqual(['it gt', 'movgt r0, r1', 'bx lr'])
    expect(texts(A64_KIT, '8b020020')).toEqual(['add x0, x1, x2'])
    expect(texts(RV32_KIT, '00c58533')).toEqual(['add a0, a1, a2'])
    for (const t of ['4505 00c58533 8082', '05 45 33 85 c5 00 82 80']) expect(texts(RV32_KIT, t)).toEqual(['c.li a0, 1', 'add a0, a1, a2', 'c.jr ra'])
    expect(codeText([0x4505, 0x00c58533], 'mixed')).toBe('4505 00c58533')
    for (const t of ['33 85', '450', '45058', '05 45 33 85']) expect(typeof parseCode(t, 'mixed'), t).toBe('string')
  })
  it('says what is not an instruction', () => {
    expect(THUMB_KIT.decoder.decode([0x1888, 0xf240]).map((d) => [d.text, d.known])).toEqual([['adds r0, r1, r2', true], ['incomplete', false]])
    expect(RV32_KIT.decoder.decode([0x00010001])[0].about).toMatch(/compressed/)
    for (const kit of [A64_KIT, RV32_KIT]) expect(kit.decoder.decode([0xffffffff])[0]).toMatchObject({ known: false, article: null })
  })
  it('notices bytes in the other order', () => {
    expect(swapped([0x020081e0], ARM_KIT)).toEqual([0xe0810002])
    expect(swapped([0x3385c500], RV32_KIT)).toEqual([0x00c58533])
    expect(swapped([0xe0810002], ARM_KIT)).toBeNull()
  })
  it('shows bits without a layout too', () => {
    // Known to the decoder, but not to the table of fields.
    for (const raw of [0x3fc00000, 0xffffffff]) for (const d of ARM_KIT.decoder.decode([raw])) expect(d.rows.map((r) => r.map((f) => f.bits).join('').length)).toEqual([16, 16])
  })
  it('reads code in all the ways it is written', () => {
    for (const t of ['e0810002', '0xE0810002', ' e0810002 ', '02 00 81 e0', '\\x02\\x00\\x81\\xe0', '0x02, 0x00, 0x81, 0xe0', 'e081_0002']) expect(parseCode(t, 4), t).toEqual([0xe0810002])
    expect(parseCode('e0810002e12fff1e', 4)).toEqual([0xe0810002, 0xe12fff1e])
    expect(parseCode('0x13', 4)).toEqual([0x13])
    for (const t of ['f240 4030', 'f2404030', '40 f2 30 40']) expect(parseCode(t, 2), t).toEqual([0xf240, 0x4030])
    expect(parseCode('add r0', 4)).toBe('“r0” is not a hex number.')
    expect(parseCode('e081', 4)).toMatch(/has 4 digits\. Enter 8/)
    expect(parseCode('02 00 81', 4)).toMatch(/3 bytes are not a whole number/)
  })
  it('leaves names of instructions to the search', () => {
    for (const [t, unit] of [['e0810002', 4], ['0xe0810002', 4], ['02 00 81 e0', 4], ['1888', 2], ['f240 4030', 2], ['0xbadd', 2]] as const) expect(looksLikeCode(t, unit), t).toBe(true)
    for (const book of [ARM, THUMB, A64_BOOK, RV32_BOOK]) for (const x of book.articles) for (const n of x.names) for (const unit of [2, 4] as const) expect(looksLikeCode(n, unit), n).toBe(false)
    for (const t of ['', 'add', 'fadd', 'calls', '64']) expect(looksLikeCode(t, 2), t).toBe(false)
  })
})
