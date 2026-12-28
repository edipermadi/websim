import { hex } from '../../core/bits'
import type { BitField, Decoded, Kit, Outcome } from '../../thumb2/book'
import type { Article } from '../../thumb2/types'
import { assemble } from '../assembler'
import { shortFields } from '../compressed'
import { CSRS } from '../csr'
import { EXCEPTIONS, ROUNDING, formatRegister } from '../float'
import { FLOATS, REGISTERS, decode, disassemble, fieldsOf, floatNumber, isShort, nameOf, regNumber, registerOf, typeOf, type Format, type Instr } from '../isa'
import { Machine, typist } from '../machine'
import { describeOp } from '../reference'
import { elementsOf, floatWidth, floatsOf } from '../vector'
import { VECTORS, VECTOR_ISA, formatType, vectorNumber } from '../vector-isa'
import { EXPANSIONS } from './articles'

/** The fields that the operands of an instruction go to, in the order of the syntax. */
const OPERANDS: Record<Format, string[]> = {
  R: ['rd', 'rs1', 'rs2'], I: ['rd', 'rs1', 'imm'], shift: ['rd', 'rs1', 'imm'], load: ['rd', 'imm', 'rs1'], S: ['rs2', 'imm', 'rs1'],
  B: ['rs1', 'rs2', 'imm'], U: ['rd', 'imm'], J: ['rd', 'imm'], fence: ['pred', 'succ'], system: [], unary: ['rd', 'rs1'],
  round: ['rd', 'rs1', 'rs2', 'rm'], roundUnary: ['rd', 'rs1', 'rm'], R4: ['rd', 'rs1', 'rs2', 'rs3', 'rm'], csr: ['rd', 'csr', 'rs1'], csrImm: ['rd', 'csr', 'uimm'], amo: ['rd', 'rs2', 'rs1'], reserve: ['rd', 'rs1'], sfence: ['rs1', 'rs2'], vector: [],
}

const isRegister = (name: string) => regNumber(name) >= 0 || floatNumber(name) >= 0 || vectorNumber(name) >= 0

/** The bit fields of an instruction. Operands that the pattern gives as a register or number are fixed, and so are opcodes. */
export function draw(pattern: string, raw: number): { type: string; fields: BitField[] } {
  const i = decode(raw)
  const [op, ...given] = pattern.split(/[\s,()]+/).filter(Boolean)
  // unimp is meant to be illegal, so the core does not know its fields.
  if (raw === 0xc0001073) return { type: 'I-type', fields: [{ text: raw.toString(2).padStart(32, '0'), width: 32, fixed: true, name: '' }] }
  if (i.short && i.short === op) {
    const fields = shortFields(op, i.raw).map(({ name, bits, fixed }): BitField => {
      // The syntax calls a register that is read and written rd.
      const operand = given.find((g) => name.replaceAll("'", '').split('/').includes(g.replace(/^f/, '')))
      return fixed ? { text: bits, width: bits.length, fixed, name: '', role: name } : { text: operand ?? name, width: bits.length, fixed, name: operand ?? name }
    })
    return { type: typeOf(i), fields }
  }
  if (i.format === 'illegal' || nameOf(i) !== op) throw new Error(`${pattern} does not describe 0x${hex(raw)}`)
  const slots = i.op === 'jalr' ? OPERANDS.load : i.format === 'vector' ? VECTOR_ISA.get(op)!.operands.map((o) => o.replace(/[()]/g, '')) : OPERANDS[i.format]
  // Both operands of sfence.vma may be left out.
  if (given.length !== slots.length && i.format !== 'sfence' && !(slots.at(-1) === 'vm' && given.length === slots.length - 1)) throw new Error(`${pattern} should have ${slots.length} operands`)
  const fields = fieldsOf(i).map(({ name, bits }, k): BitField => {
    if (i.format === 'vector') {
      const at = VECTOR_ISA.get(op)!.parts[k].value === undefined ? slots.indexOf(name) : -1, operand = given[at]
      const fixed = at < 0 || operand === undefined || isRegister(operand) || /^-?\d/.test(operand)
      return fixed ? { text: bits, width: bits.length, fixed, name: '', role: name } : { text: /^f?[rv]s?[d123]$/.test(name) ? operand : name, width: bits.length, fixed, name: /^f?[rv]s?[d123]$/.test(name) ? operand : name }
    }
    // Set by an ending of the name, which the syntax leaves out.
    if (name === 'aq' || name === 'rl') return { text: name, width: 1, fixed: false, name }
    const operand = given[slots.indexOf(/^(imm|shamt)/.test(name) ? 'imm' : name)]
    const fixed = operand === undefined || isRegister(operand) || operand in CSRS || /^-?\d/.test(operand)
    // A register goes by its name in the syntax, and a constant by the bits that this field holds.
    return fixed ? { text: bits, width: bits.length, fixed, name: '', role: name } : { text: /^r[ds]/.test(name) ? operand : name, width: bits.length, fixed, name: /^r[ds]/.test(name) ? operand : name }
  })
  return { type: typeOf(i), fields }
}

export function wordsOf(source: string): number[] {
  const { program, errors } = assemble(`${source}\n`)
  if (!program) throw new Error(`${source}: ${errors[0].message}`)
  const view = new DataView(program.code.buffer, program.code.byteOffset, program.code.length)
  const words: number[] = []
  for (let at = 0; at < program.code.length;) {
    const short = program.compressed && isShort(view.getUint8(at))
    words.push(short ? view.getUint16(at, true) : view.getUint32(at, true))
    at += short ? 2 : 4
  }
  return words
}

export function exampleSource(x: Article): string {
  const lines = x.example.split('\n').map((l) => (/^(\w+:|\.|#)/.test(l) ? l : `        ${l}`))
  // Returning from the program ends it. Examples with functions or data say themselves where that is.
  const ends = /^ *(ret\b|li +a7, 10\b)/m.test(x.example)
  return `${lines.join('\n')}\n${ends ? '' : '        ret\n'}`
}

const machine = new Machine()
export function runExample(source: string, input = ''): Outcome {
  const { program, errors } = assemble(source)
  if (!program) return { registers: [], flags: '', output: '', message: errors[0].message, ok: false }
  const m = machine
  m.load(program)
  const before = m.r.slice()
  const mentioned = (name: string, code: string) => new RegExp(`\\b${name}\\b`).test(code)
  const step = typist(m, input)
  for (let k = 0; k < 10000 && step(); k++) { /* run to the end */ }
  const code = source.replace(/#.*/g, '')
  const word = (v: number) => (v < 10 ? String(v) : `0x${hex(v)} (${v | 0})`)
  const registers = REGISTERS.map((name, k): [string, string] => [name, word(m.r[k])])
    // Registers the example names are listed even if they are zero, but not the number of a service.
    .filter(([name], k) => k && !(name === 'a7' && /\becall\b/.test(code)) && (m.r[k] !== before[k] || (!/^(ra|sp)$/.test(name) && new RegExp(`\\b${name}\\b`).test(code))))
  FLOATS.forEach((name, k) => { if (m.f[k] || mentioned(name, code)) registers.push([name, formatRegister(m.f[k])]) })
  // Vectors look like numbers with a point if the program calculates with such.
  const width = /^\s*vf/m.test(code) ? floatWidth(m.settings.vtype) : 0
  VECTORS.forEach((name, k) => { const list = elementsOf(m.v, k, m.settings.vtype); if (list.some(Boolean) || mentioned(name, code)) registers.push([name, (width ? floatsOf(m.v, k, width) : list).join(' ')]) })
  const raised = EXCEPTIONS.filter((_, k) => m.fcsr & (16 >> k)).map(([name]) => name)
  if (raised.length) registers.push(['fflags', raised.join(', ')])
  return { registers, flags: '', output: m.output, message: m.stopped?.message ?? 'It is still running.', ok: m.stopped?.kind === 'exit' }
}

function decodeCode(units: number[]): Decoded[] {
  let next = 0
  return units.map((raw) => {
    // Eight digits that do not end like a long instruction are not cut in two here.
    const wrong = isShort(raw) && raw > 0xffff
    const i: Instr = wrong ? { op: 'illegal', format: 'illegal', rd: 0, rs1: 0, rs2: 0, imm: 0, raw, size: 4 } : decode(raw)
    const at = next
    next += i.size
    // Illegal on purpose, so the core does not know it.
    const unimp = raw === 0xc0001073
    const known = unimp || i.format !== 'illegal'
    const { mnemonic, operands } = unimp ? { mnemonic: 'unimp', operands: '' } : disassemble(i, at, () => undefined)
    const row = fieldsOf(i).map((f) => ({ ...f, value: parseInt(f.bits, 2) }))
    return {
      code: hex(raw, 2 * i.size), text: known ? `${mnemonic} ${operands}`.trim() : 'unknown', known, form: i.format === 'illegal' ? '' : typeOf(i),
      about: unimp ? 'Always illegal, to stop a program where it should never get' : known ? describeOp(nameOf(i)) : wrong ? 'Not one instruction. The lowest two bits are not 11, so the last four digits are a 16-bit compressed instruction, or the bytes are in another order' : raw === 0 ? 'Zeros are illegal on purpose, to stop a program that runs into empty memory' : describeOp(''),
      article: known ? mnemonic : null, rows: [row], tops: [8 * i.size - 1],
      fields: row.filter((f) => f.name).map((f) => ({ name: f.name, bits: f.bits, value: f.value, meaning: f.name === 'vm' ? (f.value ? 'all elements' : 'those whose bit in v0 is 1') : f.name.startsWith('vtypei') ? formatType(f.value) : /^(r[ds]|v[ds]\d?$)/.test(f.name) ? registerOf(i, f.name.split('/')[0], f.value + (f.bits.length === 3 ? 8 : 0)) : f.name === 'rm' ? ROUNDING[f.value] ?? 'the mode in frm' : f.name === 'csr' ? Object.keys(CSRS).find((k) => CSRS[k] === f.value) ?? '' : '' })),
    }
  })
}

export const KIT: Kit = {
  decoder: {
    unit: 'mixed', decode: decodeCode, note: 'Pseudo-instructions are shown as the real instruction.',
    samples: [{ code: '00c58533', label: 'an addition' }, { code: '13 01 01 ff 23 26 11 00', label: 'two instructions as bytes' }, { code: '00008067', label: 'a return' }, { code: '4505 8082', label: 'two compressed instructions' }],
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
  run: (source) => runExample(source),
}
