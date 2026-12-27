import { hex } from '../../core/bits'
import type { BitField, Decoded, Kit, Outcome } from '../../thumb2/book'
import type { Article } from '../../thumb2/types'
import { assemble } from '../assembler'
import { decode, disassemble, fieldsOf, REGISTERS, regNumber, type Format, type Instr } from '../isa'
import { Machine } from '../machine'
import { describeOp } from '../reference'
import { EXPANSIONS } from './articles'

/** The fields that the operands of an instruction go to, in the order of the syntax. */
const OPERANDS: Record<Format, string[]> = {
  R: ['rd', 'rs1', 'rs2'], I: ['rd', 'rs1', 'imm'], shift: ['rd', 'rs1', 'imm'], load: ['rd', 'imm', 'rs1'], S: ['rs2', 'imm', 'rs1'],
  B: ['rs1', 'rs2', 'imm'], U: ['rd', 'imm'], J: ['rd', 'imm'], fence: ['pred', 'succ'], system: [], unary: ['rd', 'rs1'],
}
const TYPES: Partial<Record<Format, string>> = { load: 'I', shift: 'I', fence: 'I', system: 'I', unary: 'I' }
/** The type that the manual gives an instruction. */
const typeOf = ({ op, format }: Instr) => `${op === 'zext.h' ? 'R' : TYPES[format as Format] ?? format}-type`

/** The bit fields of an instruction. Operands that the pattern gives as a register or number are fixed, and so are opcodes. */
export function draw(pattern: string, raw: number): { type: string; fields: BitField[] } {
  const i = decode(raw)
  const [op, ...given] = pattern.split(/[\s,()]+/).filter(Boolean)
  // unimp is meant to be illegal, so the core does not know its fields.
  if (op === 'csrrw') return { type: 'I-type', fields: [{ text: raw.toString(2).padStart(32, '0'), width: 32, fixed: true, name: '' }] }
  if (i.format === 'illegal' || i.op !== op) throw new Error(`${pattern} does not describe 0x${hex(raw)}`)
  const slots = i.op === 'jalr' ? OPERANDS.load : OPERANDS[i.format]
  if (given.length !== slots.length) throw new Error(`${pattern} should have ${slots.length} operands`)
  const fields = fieldsOf(i).map(({ name, bits }): BitField => {
    const operand = given[slots.indexOf(/^(imm|shamt)/.test(name) ? 'imm' : name)]
    const fixed = operand === undefined || regNumber(operand) >= 0 || /^-?\d/.test(operand)
    // A register goes by its name in the syntax, and a constant by the bits that this field holds.
    return fixed ? { text: bits, width: bits.length, fixed, name: '', role: name } : { text: /^r/.test(name) ? operand : name, width: bits.length, fixed, name: /^r/.test(name) ? operand : name }
  })
  return { type: typeOf(i), fields }
}

export function wordsOf(source: string): number[] {
  const { program, errors } = assemble(`${source}\n`)
  if (!program) throw new Error(`${source}: ${errors[0].message}`)
  const view = new DataView(program.code.buffer, program.code.byteOffset, program.code.length)
  return Array.from({ length: program.code.length / 4 }, (_, k) => view.getUint32(4 * k, true))
}

export function exampleSource(x: Article): string {
  const lines = x.example.split('\n').map((l) => (/^(\w+:|\.|#)/.test(l) ? l : `        ${l}`))
  // Returning from the program ends it. Examples with functions or data say themselves where that is.
  const ends = /^ *(ret\b|li +a7, 10\b)/m.test(x.example)
  return `${lines.join('\n')}\n${ends ? '' : '        ret\n'}`
}

const machine = new Machine()
export function runExample(source: string): Outcome {
  const { program, errors } = assemble(source)
  if (!program) return { registers: [], flags: '', output: '', message: errors[0].message, ok: false }
  const m = machine
  m.load(program)
  const before = m.r.slice()
  for (let k = 0; k < 10000 && m.step(); k++) { /* run to the end */ }
  const code = source.replace(/#.*/g, '')
  const word = (v: number) => (v < 10 ? String(v) : `0x${hex(v)} (${v | 0})`)
  const registers = REGISTERS.map((name, k): [string, string] => [name, word(m.r[k])])
    // Registers the example names are listed even if they are zero, but not the number of a service.
    .filter(([name], k) => k && !(name === 'a7' && /\becall\b/.test(code)) && (m.r[k] !== before[k] || (!/^(ra|sp)$/.test(name) && new RegExp(`\\b${name}\\b`).test(code))))
  return { registers, flags: '', output: m.output, message: m.stopped?.message ?? 'It is still running.', ok: m.stopped?.kind === 'exit' }
}

function decodeCode(units: number[]): Decoded[] {
  return units.map((raw, k) => {
    const i = decode(raw)
    // Illegal on purpose, so the core does not know it.
    const unimp = raw === 0xc0001073
    const known = unimp || i.format !== 'illegal'
    const { mnemonic, operands } = unimp ? { mnemonic: 'unimp', operands: '' } : disassemble(i, 4 * k, () => undefined)
    const row = fieldsOf(i).map((f) => ({ ...f, value: parseInt(f.bits, 2) }))
    return {
      code: hex(raw), text: known ? `${mnemonic} ${operands}`.trim() : 'unknown', known, form: i.format === 'illegal' ? '' : typeOf(i),
      about: unimp ? 'Always illegal, to stop a program where it should never get' : known ? describeOp(i.op) : (raw & 3) === 3 ? describeOp('') : 'Not an instruction that the simulator knows. Its lowest two bits are not 11, so it starts with a 16-bit compressed instruction, or its bytes are in another order',
      article: known ? mnemonic : null, rows: [row], tops: [31],
      fields: row.filter((f) => f.name).map((f) => ({ name: f.name, bits: f.bits, value: f.value, meaning: /^r/.test(f.name) ? REGISTERS[f.value] : '' })),
    }
  })
}

export const KIT: Kit = {
  decoder: {
    unit: 4, decode: decodeCode, note: 'Pseudo-instructions are shown as the real instruction.',
    samples: [{ code: '00c58533', label: 'an addition' }, { code: '13 01 01 ff 23 26 11 00', label: 'two instructions as bytes' }, { code: '00008067', label: 'a return' }],
  },
  simulator: 'RV32 simulator',
  more: [{ text: 'New to assembly? Start with the', href: '../learn/', label: 'course' }, { text: 'To write and run programs, open the', href: '../', label: 'simulator' }],
  availability: () => '',
  drawings: (x) => x.forms.map(([syntax, sample, limits]) => {
    const real = EXPANSIONS.get(syntax)
    const words = wordsOf(sample)
    const parts = (real ?? [syntax]).map((pattern, k) => ({ pattern, ...draw(pattern, words[k]) }))
    return { syntax, limits, label: real ? (real.length > 1 ? `${real.length} instructions` : '1 instruction') : parts[0].type, parts: parts.map((p) => ({ code: real && p.pattern, rows: [p.fields] })) }
  }),
  source: exampleSource,
  run: runExample,
}
