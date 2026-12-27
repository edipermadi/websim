import { describe, expect, it } from 'vitest'
import { assemble } from '../src/rv32/assembler'
import { decode, disassemble, encode, fieldsOf } from '../src/rv32/isa'
import bits from './fixtures/encodings-rv32-bits.json'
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
    const got = build(`.option arch, +zba, +zbb, +zbs, +zicond; ${source}`)
    if (expected.startsWith('error')) expect(got).toMatch(/^error/)
    else expect(got).toBe(expected)
    if (expected.length !== 8) return
    const { mnemonic, operands } = disassemble(decode(word(expected)), 0x10000, () => undefined)
    expect(build(`.option arch, +zbb; ${mnemonic} ${operands}`)).toBe(expected)
    expect(fieldsOf(decode(word(expected))).map((f) => f.bits).join('')).toBe(word(expected).toString(2).padStart(32, '0'))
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
    for (const raw of [0, 0xffffffff, 0xc0001073, 0x02051513, 0x40051513, 0x00003003, 0x00003023, 0x00002063, 0x00001067, 0x04000033, 0x40001033, 0x60351513, 0x28855513, 0x69955513, 0x0815c533, 0x0a001033]) expect(decode(raw).op, raw.toString(16)).toBe('illegal')
    expect(decode(encode('addi', { rd: 1, rs1: 2, imm: -5 }))).toMatchObject({ op: 'addi', rd: 1, rs1: 2, imm: -5 })
  })
})
