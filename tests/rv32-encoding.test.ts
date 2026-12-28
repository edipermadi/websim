import { describe, expect, it } from 'vitest'
import { assemble } from '../src/rv32/assembler'
import { decode, disassemble, encode, fieldsOf, pack } from '../src/rv32/isa'
import { SHORT } from '../src/rv32/compressed'
import atomic from './fixtures/encodings-rv32-a.json'
import bits from './fixtures/encodings-rv32-bits.json'
import compressed from './fixtures/encodings-rv32-c.json'
import doubles from './fixtures/encodings-rv32-d.json'
import floats from './fixtures/encodings-rv32-f.json'
import halves from './fixtures/encodings-rv32-h.json'
import supervisor from './fixtures/encodings-rv32-s.json'
import vectors from './fixtures/encodings-rv32-v.json'
import later from './fixtures/encodings-rv32-zcb.json'
import cases from './fixtures/encodings-rv32.json'

const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/(00){64,}/g, (z) => `<${z.length / 2}>`)
const build = (source: string) => {
  const { program, errors } = assemble(source.replaceAll('; ', '\n'))
  return program ? toHex(program.code) : `error: ${errors[0].message}`
}
const trim = (source: string, bytes: string) => (source.includes('align') ? bytes.replace(/(13000000)+$/, '13000000') : bytes)
const word = (bytes: string) => parseInt(bytes.match(/../g)!.reverse().join(''), 16)

describe('RV32IM', () => {
  it.each(cases as [string, string][])('%s', (source, expected) => {
    if (expected.startsWith('error')) expect(build(source)).toMatch(/^error/)
    // GNU as also fills .text with nops up to its largest alignment.
    else expect(trim(source, build(source))).toBe(trim(source, expected))
  })
  it.each(bits as [string, string][])('with bit manipulation: %s', (source, expected) => {
    const got = build(`.option arch, +zba, +zbb, +zbc, +zbs, +zicond; ${source}`)
    if (expected.startsWith('error')) expect(got).toMatch(/^error/)
    else expect(got).toBe(expected)
    if (expected.length !== 8) return
    const { mnemonic, operands } = disassemble(decode(word(expected)), 0x10000, () => undefined)
    expect(build(`.option arch, +zbb; ${mnemonic} ${operands}`)).toBe(expected)
    expect(fieldsOf(decode(word(expected))).map((f) => f.bits).join('')).toBe(word(expected).toString(2).padStart(32, '0'))
  })
  it('compresses what GNU as compresses', () => {
    // GNU as also fills the end with nops.
    const end = (b: string) => b.replace(/(0100|13000000)+$/, '')
    const bad: string[] = []
    for (const [source, expected, turnOn] of [...compressed.map((x) => [...x, '.option rvc']), ...later.map((x) => [...x, '.option arch, +zcb, +zbb'])]) {
      const got = build(`${turnOn}; ${source}`)
      if (expected.startsWith('error') ? !got.startsWith('error') : end(got) !== end(expected)) bad.push(`${source}: ${got}, not ${expected}`)
    }
    expect(bad).toEqual([])
  })
  it('assembles atomic instructions like GNU as', () => {
    const bad: string[] = []
    for (const [source, expected] of atomic as [string, string][]) {
      const got = build(source)
      if (expected.startsWith('error') ? !got.startsWith('error') : got !== expected) bad.push(`${source}: ${got}, not ${expected}`)
      if (expected.length !== 8 || source.startsWith('.')) continue
      const i = decode(word(expected))
      const { mnemonic, operands } = disassemble(i, 0x10000, () => undefined)
      if (build(`${mnemonic} ${operands}`) !== expected || encode(i.op, i) !== i.raw || fieldsOf(i).map((f) => f.bits).join('') !== i.raw.toString(2).padStart(32, '0')) bad.push(`${source} is shown as ${mnemonic} ${operands}`)
    }
    expect(bad).toEqual([])
    // lr.w with a second register, other sizes, and operations that do not exist.
    for (const raw of [0x10c5a52f, 0x00c5b52f, 0x00c5852f, 0x28c5a52f, 0xf8c5a52f]) expect(decode(raw).op, raw.toString(16)).toBe('illegal')
  })
  it('assembles floating point, supervisor mode and vectors like GNU as', () => {
    const end = (b: string) => b.replace(/(0100|13000000)+$/, '')
    const bad: string[] = []
    for (const [source, expected] of [...floats, ...doubles, ...halves, ...supervisor, ...vectors] as [string, string][]) {
      const got = build(source)
      if (expected.startsWith('error') ? !got.startsWith('error') : end(got) !== end(expected)) bad.push(`${source}: ${got}, not ${expected}`)
      if (expected.length !== 8 || source.startsWith('.')) continue
      const i = decode(word(expected))
      const { mnemonic, operands } = disassemble(i, 0x10000, () => undefined)
      if (build(`${mnemonic} ${operands}`) !== expected || fieldsOf(i).map((f) => f.bits).join('') !== word(expected).toString(2).padStart(32, '0')) bad.push(`${source} is shown as ${mnemonic} ${operands}`)
    }
    expect(bad).toEqual([])
  })
  it('gives each compressed instruction one long form, and finds the way back', () => {
    const seen = new Set<string>()
    for (let raw = 0; raw < 0x10000; raw++) {
      if ((raw & 3) === 3) continue
      const i = decode(raw)
      expect(i.size).toBe(2)
      if (!i.short) continue
      seen.add(i.short)
      const word = encode(i.op, i.op === 'ebreak' ? {} : i)
      if (pack(i.short, word) !== raw || fieldsOf(i).map((f) => f.bits).join('') !== raw.toString(2).padStart(16, '0')) expect.fail(raw.toString(16))
    }
    expect([...seen].sort()).toEqual(Object.keys(SHORT).sort())
  })
  it('disassembles compressed instructions to text that assembles to the same code', () => {
    let checked = 0
    for (const [source, bytes] of [...compressed, ...later.map(([s, b]) => [s.replace(/; ecall$/, ''), b.replace(/73000000(0100)?$/, '')])]) {
      if (bytes.length !== 4 || /unimp|[.%]\w+ /.test(source.replace(/^c\./, ''))) continue
      const { mnemonic, operands } = disassemble(decode(word(bytes)), 0x10000, () => undefined)
      expect(mnemonic).toMatch(/^c\./)
      expect(build(`${mnemonic} ${operands}`), source).toBe(bytes)
      // Without the extension, the long form does the same.
      expect(assemble(`${mnemonic} ${operands}`, false).program!.code.length).toBe(4)
      checked++
    }
    expect(checked).toBeGreaterThan(300)
  })
  it('disassembles to text that assembles to the same code', () => {
    for (const [source, bytes] of cases as [string, string][]) {
      if (bytes.length !== 8 || /[.%]|unimp/.test(source)) continue
      const { mnemonic, operands } = disassemble(decode(word(bytes)), 0x10000, () => undefined)
      expect(build(`${mnemonic} ${operands}`), source).toBe(bytes)
    }
  })
  it('splits every instruction into 32 named bits', () => {
    for (const [, bytes] of cases as [string, string][]) if (bytes.length === 8) expect(fieldsOf(decode(word(bytes))).map((f) => f.bits).join('')).toBe(word(bytes).toString(2).padStart(32, '0'))
  })
  it('rejects bit patterns that are not defined', () => {
    for (const raw of [0, 0xffffffff, 0xc0001073, 0x02051513, 0x40051513, 0x00003003, 0x00003023, 0x00002063, 0x00001067, 0x04000033, 0x40001033, 0x60351513, 0x28855513, 0x69955513, 0x0815c533, 0x0a000033, 0x00c5d553, 0x00c5e553, 0x06c5f553, 0x6ec5f543, 0x0000200f, 0x4405d553, 0x40359553, 0x68c5d543, 0x6ac5e543, 0xd205d553, 0xe2058553, 0xf2058553, 0xc025f553, 0x20c5b553, 0xe005a553]) expect(decode(raw).op, raw.toString(16)).toBe('illegal')
    // Exact conversions may name a rounding mode.
    expect(decode(0xd205f553)).toMatchObject({ op: 'fcvt.d.w', rm: 7 })
    expect(decode(0x4025f553)).toMatchObject({ op: 'fcvt.s.h', rm: 7 })
    // The other fields of fence.i are to be ignored.
    expect(decode(0x0ff5158f).op).toBe('fence.i')
    expect(decode(encode('addi', { rd: 1, rs1: 2, imm: -5 }))).toMatchObject({ op: 'addi', rd: 1, rs1: 2, imm: -5 })
  })
})
