import { assemble } from '../core/assembler'
import { hex } from '../core/bits'
import { fieldsOf } from '../core/fields'
import { decode } from '../core/decoder'
import { decodeArm } from '../core/decoder-arm'
import { disassemble } from '../core/disasm'
import { Machine } from '../core/machine'
import { formatFloat } from '../core/vfp'
import { armBits, armMeaning, isNeon } from '../arm-fields'
import { describeOp } from '../reference'
import { neonFields } from './neon-forms'
import type { BitField, Book, Decoded, Decoder, Kit, Outcome } from './book'
import { ARM_HEADER, HEADERS, type Article, type Availability, type Form } from './types'

export const AVAILABILITY: Record<Availability, string> = {
  base: 'All ARMv7 CPUs', dsp: 'ARMv7E-M (Cortex-M4, M7) and ARMv7-A', fp: 'CPUs with an FPU (Cortex-M4, M7, A15)',
  fpv5: 'CPUs with FPv5 (Cortex-M7)', m: 'ARMv7-M (Cortex-M3, M4, M7) in this simulator', a: 'ARMv7-A', neon: 'ARMv7-A CPUs with NEON (Cortex-A15)',
}

export interface Encoding { size: 2 | 4; /** In ARM state: whether the instruction can have a condition. */ conditional: boolean; halves: BitField[][]; error?: string }

/** Fields whose value is part of the opcode, so the diagram shows their bits instead of a name. */
const OPCODE_FIELDS = new Set(['', 'op', 'o', 'L', 'B', 'z', 'sz', 'P'])

/** The name of a field as the syntax calls it, or '' if this form fixes its bits. */
function labelFor(name: string, bits: string, [syntax, , , rename]: Form): string {
  if (rename?.[name] !== undefined) return rename[name]
  const operands = syntax.slice(syntax.indexOf(' ') + 1)
  if (OPCODE_FIELDS.has(name)) return ''
  if (name === 'S') return /\{s\}/.test(syntax) ? name : ''
  if (name === 'W') return operands.includes('{!}') ? name : ''
  if (name === 'U') return /±|label/.test(operands) ? name : ''
  if (name === 'shift') return /shift (#|Rs)/.test(operands) ? name : ''
  if (name === 'imm') return /[#=]|label|option/.test(operands) ? name : ''
  if (/^R[dnmatsD]/.test(name)) {
    const both = /\bR(dn|dm)\b/.exec(operands)
    if (new RegExp(`\\b${name}\\b`).test(operands)) return name
    if (both && 'R' + both[1].at(-1) === name || both && name === 'Rd') return both[0]
    return /^(1111|1101)$/.test(bits) ? '' : name
  }
  return name
}

/** The lines that select the CPU for an article's code. */
const headerOf = (x: Article, arm: boolean) => (!arm ? HEADERS[x.on] : x.on === 'fp' || x.on === 'neon' ? HEADERS.neon.replace('.thumb\n', '') : ARM_HEADER)

export function encodingOf(x: Article, form: Form, arm = false): Encoding {
  const sample = form[1]
  let r = assemble(`${headerOf(x, arm)}${sample}\n`)
  if (arm) { /* there is only one encoding */ } else if (r.errors.length && x.on === 'base') r = assemble(`${HEADERS.a}${sample}\n`)
  if (!arm && r.errors.length && x.on === 'fp') r = assemble(`${HEADERS.fpv5}${sample}\n`)
  if (!r.program) return { size: 2, halves: [], conditional: false, error: r.errors[0]?.message }
  const c = r.program.code
  const first = c[0] | (c[1] << 8)
  const size = arm || first >>> 11 >= 0x1d ? 4 : 2
  const second = c[2] | (c[3] << 8)
  const raw = arm ? second * 65536 + first : size === 4 ? first * 65536 + second : first
  const vector = x.on === 'neon' ? neonFields(raw, arm) : null
  const fields = (vector ?? fieldsOf(raw, size, arm) ?? []).map((f) => {
    // The value 1111 is not a condition but part of the opcode.
    const name = f.name === 'cond' && f.bits === '1111' ? '' : vector ? (form[3]?.[f.name] ?? f.name) : labelFor(f.name, f.bits, form)
    return { text: name || f.bits, width: f.bits.length, fixed: !name, name, high: f.high }
  }).reduce<(BitField & { high: number })[]>((all, f) => {
    // Join neighbouring fixed bits, but not across the two halfwords.
    const last = all.at(-1)
    if (last?.fixed && f.fixed && f.high !== 15) { last.text += f.text; last.width += f.width } else all.push(f)
    return all
  }, [])
  return { size, conditional: fields[0]?.name === 'cond', halves: size === 4 ? [fields.filter((f) => f.high >= 16), fields.filter((f) => f.high < 16)] : [fields] }
}

/** The example as a complete program. */
export function exampleSource(x: Article, arm = false): string {
  const lines = x.example.split('\n').map((l) => (/^(\w+:|\.|@)/.test(l) ? l : `        ${l}`))
  const exit = /svc +#0\b/.test(x.example) ? '' : '        svc #0\n'
  return `${x.example.startsWith('.cpu') ? '' : headerOf(x, arm)}${lines.join('\n')}\n${exit}`
}

/** The lanes of a NEON register, lane 0 first. `what` is like `q0.s16`. */
function lanes(m: Machine, what: string): string {
  const [, bank, number, kind, size] = /^([dq])(\d+)\.([usxf])(\d+)$/.exec(what)!
  const bits = Number(size)
  const first = Number(number) * (bank === 'q' ? 2 : 1)
  return `{${Array.from({ length: (bank === 'q' ? 128 : 64) / bits }, (_, k) => {
    if (kind === 'f') return formatFloat(m.fpu.single(first * 2 + k), true)
    const v = m.fpu.neon.get(first, k, bits, kind === 's')
    return kind === 'x' ? `0x${v.toString(16).padStart(bits / 4, '0')}` : String(v)
  }).join(', ')}}`
}

/** Runs a program and reports what it changed. `show` lists NEON registers, which replace the s registers. */
export function runExample(source: string, show = ''): Outcome {
  const { program, errors } = assemble(source)
  if (!program) return { registers: [], flags: '', output: '', message: errors[0].message, ok: false }
  const m = new Machine()
  m.load(program)
  const before = [...m.r]
  const fp = m.fpu.words.slice()
  for (let k = 0; k < 10000 && m.step(); k++) { /* run to the end */ }
  const registers: [string, string][] = []
  const word = (v: number) => (v >>> 0 < 10 ? String(v) : `0x${hex(v)} (${v | 0})`)
  // Registers the example names are listed even if they end up as zero.
  const code = source.replace(/@.*/g, '')
  const shown = (name: string, changed: boolean) => changed || new RegExp(`\\b${name}\\b`).test(code)
  for (let k = 0; k < 13; k++) if (shown(`r${k}`, m.r[k] !== before[k])) registers.push([`r${k}`, word(m.r[k])])
  for (const what of show.split(' ').filter(Boolean)) registers.push([what, lanes(m, what)])
  for (let k = 0; k < 32 && !show; k++) if (shown(`s${k}`, m.fpu.words[k] !== fp[k])) registers.push([`s${k}`, `${formatFloat(m.fpu.single(k), true)} (0x${hex(m.fpu.words[k])})`])
  if (m.fpu.fpscr) registers.push(['fpscr', `0x${hex(m.fpu.fpscr)}`])
  const bit = (n: number) => (m.apsr >>> n) & 1
  const ge = (m.apsr >>> 16) & 15
  const flags = `N=${bit(31)} Z=${bit(30)} C=${bit(29)} V=${bit(28)}${bit(27) ? ' Q=1' : ''}${ge ? ` GE=${ge.toString(2).padStart(4, '0')}` : ''}`
  return { registers, flags, output: m.output, message: m.stopped?.message ?? '', ok: m.stopped?.kind === 'exit' }
}

/** Reads machine code. Thumb comes in halfwords, and one or two of them make an instruction. */
export function decodeCode(units: number[], { arm = false, articleFor }: Pick<Book, 'arm' | 'articleFor'>): Decoded[] {
  const out: Decoded[] = []
  let it = 0
  let address = 0
  for (let k = 0; k < units.length;) {
    const first = units[k++]
    const wide = !arm && first >>> 11 >= 0x1d
    const half = wide && k === units.length
    const second = wide && !half ? units[k++] : 0
    const size = arm || (wide && !half) ? 4 : 2
    const raw = size === 4 && !arm ? first * 65536 + second : first
    const i = arm ? decodeArm(raw) : decode(first, second)
    const known = !half && i.op !== 'undefined'
    const { mnemonic, operands } = disassemble(i, { address, inIT: it !== 0, itCond: it >> 4 })
    const { rows, tops } = armBits(raw, size, arm, known)
    out.push({
      code: size === 2 ? hex(raw, 4) : arm ? hex(raw) : `${hex(first, 4)} ${hex(second, 4)}`,
      text: known ? `${mnemonic} ${operands}`.trim() : half ? 'incomplete' : 'undefined', known,
      form: arm ? '' : `${size * 8}-bit`,
      about: half ? 'The first half of a 32-bit instruction. The second half is missing' : known ? describeOp(i.op) : `Not an instruction of ${arm ? 'ARM' : 'Thumb'} state that this simulator knows`,
      article: known ? articleFor(mnemonic, isNeon(i)) : null, rows, tops,
      fields: rows.flat().filter((f) => f.name).map((f) => ({ name: f.name, bits: f.bits, value: f.value, meaning: armMeaning(f.name, f.value, f.bits.length) })),
    })
    if (!arm) it = i.op === 'it' ? i.imm : it & 7 ? (it & 0xe0) | ((it << 1) & 0x1f) : 0
    address += size
  }
  return out
}
const armDecoder = (book: Book): Decoder => ({
  unit: book.arm ? 4 : 2,
  samples: book.arm
    ? [{ code: 'e0810002', label: 'an addition' }, { code: '00 00 a0 e3 01 10 a0 e3', label: 'two instructions as bytes' }, { code: 'e92d4010 e8bd8010', label: 'push and pop' }]
    : [{ code: '1888', label: '16-bit addition' }, { code: 'f240 4030', label: '32-bit constant' }, { code: 'bfc8 4608 4770', label: 'an IT block' }],
  other: book.arm ? { name: 'Thumb', href: '../thumb-2/' } : { name: 'ARM', href: '../arm/' },
  decode: (units) => decodeCode(units, book),
  // Nearly all ARM instructions run always, which their first digit says: e.
  usual: book.arm ? (u) => u >>> 28 === 14 : undefined,
})

/** What the reference page needs, for either state of an ARM CPU. */
export function armKit(book: Book): Kit {
  const { arm = false } = book
  return {
    decoder: armDecoder(book),
    simulator: 'ARM v7 simulator',
    more: [
      { text: 'New to assembly? Start with the', href: '../learn/', label: 'course' },
      { text: 'For the other instruction set, see the', ...(arm ? { href: '../thumb-2/', label: 'Thumb-2 reference' } : { href: '../arm/', label: 'ARM reference' }) },
    ],
    availability: (x) => AVAILABILITY[x.on],
    drawings: (x) => x.forms.map((form) => {
      const e = encodingOf(x, form, arm)
      return { syntax: form[0], limits: form[2], label: !arm ? `${e.size * 8}-bit` : e.conditional ? 'Can be conditional' : 'Always runs', parts: [{ rows: e.halves }] }
    }),
    source: (x) => exampleSource(x, arm),
    run: runExample,
  }
}
