import type { BitField, Decoded, Drawing, Kit, Outcome } from '../../thumb2/book'
import type { Article, Form } from '../../thumb2/types'
import { assemble } from '../assembler'
import { decode, disassemble, fieldsOf } from '../isa'
import { hex64, Machine } from '../machine'
import { hex } from '../../core/bits'
import { describeOp, isInteger } from '../reference'
import { ALIASES, narrow } from './forms'
import { claimsOf, claimText } from './claims'
import { REAL, isVector } from './vector-forms'

/** The machine code of the first instruction, or null if there is an error. */
export function wordOf(source: string): number | null {
  const { program } = assemble(`${source}\n`)
  return program && new DataView(program.code.buffer, program.code.byteOffset).getUint32(0, true)
}

/** Draws a form by comparing samples of it: a field whose bits differ belongs to an operand, and the others are fixed. */
export function draw([syntax, samples, limits]: Form): Drawing {
  const words = samples.split('\n').map((s) => { const w = wordOf(s); if (w === null) throw new Error(`${syntax}: ${s} is not valid`); return w })
  const first = samples.split('\n')[0]
  // Addresses keep their X registers, so an instruction with no others has only one size.
  const small = !REAL.has(syntax) && !isVector(syntax) && narrow(first) !== first ? wordOf(narrow(first)) : null
  const both = small !== null && decode(small).kind === decode(words[0]).kind
  if (both) words.push(small)
  const all = words.map(decode)
  const odd = all.find((i) => i.kind !== all[0].kind || i.form?.layout !== all[0].form?.layout || i.kind === 'illegal')
  if (odd) throw new Error(`${syntax}: samples have different layouts, ${all[0].kind} and ${odd.kind}`)
  const drawn = all.map(fieldsOf)
  const row = drawn[0].map(({ name, bits }, k): BitField => {
    const free = name && drawn.some((d) => d[k].bits !== bits)
    return { text: free ? name : bits, width: bits.length, fixed: !free, name: free ? name : '', role: name }
  })
  return { syntax, limits, label: both ? 'X or W registers' : '', parts: [{ code: ALIASES.get(syntax)?.real ?? REAL.get(syntax), rows: [row] }] }
}

export function exampleSource(x: Article): string {
  const lines = x.example.split('\n').map((l) => (!l || /^([\w.]+:|\.|\/\/)/.test(l) ? l : `        ${l}`))
  // Returning from the program ends it. Examples with functions or data say themselves where that is.
  return `${lines.join('\n')}\n${/^ *(ret\b|svc +#0\b)/m.test(x.example) ? '' : '        ret\n'}`
}

const machine = new Machine()
export function runExample(source: string): Outcome {
  const { program, errors } = assemble(source)
  if (!program) return { registers: [], flags: '', output: '', message: errors[0].message, ok: false }
  const m = machine
  m.load(program)
  const before = m.x.slice()
  for (let k = 0; k < 10000 && m.step(); k++) { /* run to the end */ }
  const code = source.replace(/\/\/.*/g, '')
  const names = (n: string) => new RegExp(`\\b${n}\\b`).test(code)
  const registers: [string, string][] = []
  m.x.forEach((v, k) => {
    // Registers the example names are listed even if they are zero, but not the number of a system call.
    if (k === 31 ? v === before[k] : v === before[k] && !names(`x${k}`) && !names(`w${k}`)) return
    if (k === 30 && v === before[k] || k === 8 && /svc +#0\b/.test(code)) return
    const half = k < 31 && !names(`x${k}`) && names(`w${k}`)
    const signed = BigInt.asIntN(half ? 32 : 64, v)
    registers.push([k === 31 ? 'sp' : `${half ? 'w' : 'x'}${k}`, v < 10n ? String(v) : `0x${hex64(v).replace(/^0+/, '')} (${signed})`])
  })
  // Vector registers are listed with the types that the comments of the example use.
  for (const claim of new Map(claimsOf(source).map((c) => [c.name.split('.')[0], c])).values()) registers.push([claim.name, claimText(m, claim)])
  const flags = /\b(fcmpe?|fccmpe?|adds|subs|ands|bics|adcs|sbcs|negs|ngcs|cmp|cmn|tst|ccmp|ccmn|msr)\b/.test(code) ? [...'NZCV'].map((f, k) => `${f}=${(m.nzcv >> (3 - k)) & 1}`).join(' ') : ''
  return { registers, flags, output: m.output, message: m.stopped?.message ?? 'It is still running.', ok: m.stopped?.kind === 'exit' }
}

function decodeCode(units: number[]): Decoded[] {
  return units.map((raw, k) => {
    const i = decode(raw)
    const known = i.kind !== 'illegal'
    const { mnemonic, operands } = disassemble(i, 4 * k, () => undefined)
    const vector = i.kind === 'vector' || /^f/.test(i.kind)
    const row = fieldsOf(i).map((f) => ({ ...f, value: parseInt(f.bits, 2) }))
    return {
      code: hex(raw), text: known ? `${mnemonic} ${operands}`.trim() : 'undefined', known,
      form: !known || i.kind === 'bcond' || mnemonic === i.op ? '' : `encoded as ${i.op}`,
      about: known ? describeOp(mnemonic, vector) : 'Not an instruction that this simulator knows',
      article: known ? `${mnemonic}${vector && isInteger(mnemonic) ? '-vector' : ''}` : null, rows: [row], tops: [31],
      fields: row.filter((f) => f.name).map((f) => ({ name: f.name, bits: f.bits, value: f.value, meaning: !/^R/.test(f.name) ? '' : f.value === 31 && !vector ? 'the zero register, or sp' : `register ${f.value}` })),
    }
  })
}

export const KIT: Kit = {
  decoder: {
    unit: 4, decode: decodeCode, other: { name: '32-bit ARM', href: '../../arm-v7/arm/' },
    samples: [{ code: '8b020020', label: 'an addition' }, { code: 'fd 7b bf a9 fd 03 00 91', label: 'two instructions as bytes' }, { code: '4ea28420', label: 'a vector addition' }],
  },
  simulator: 'ARM v8 simulator',
  more: [{ text: 'New to assembly? Start with the', href: '../learn/', label: 'course' }, { text: 'To write and run programs, open the', href: '../', label: 'simulator' }, { text: 'For 32-bit ARM, see the', href: '../../arm-v7/arm/', label: 'ARM v7 reference' }],
  availability: (x) => (x.on === 'neon' ? [x.names.some((n) => /^f|cvtf$/.test(n)) || /^(ld|st)[urnp]/.test(x.names[0]) ? 'Floating point' : '', x.forms.some(([s, , limits]) => /V\w+\.|\bQt/.test(s + limits)) ? 'NEON' : ''].filter(Boolean).join(' and ') : x.forms.every(([s]) => ALIASES.has(s)) ? 'Alias' : 'A64 base'),
  drawings: (x) => x.forms.map(draw),
  source: exampleSource,
  run: runExample,
}
