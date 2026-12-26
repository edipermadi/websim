import { assemble, type Diagnostic, type Program } from '../core/assembler'
import { hex } from '../core/bits'
import { Machine, RAM_BASE } from '../core/machine'
import { ARM } from '../arm/book'
import type { Book } from '../thumb2/book'
import { THUMB } from '../thumb2/names'
import { JUNK_FLOAT, junk, reproduceCase, reproduceTrial, stackSpace } from './reproduce'
import { formatFloat } from '../core/vfp'
import type { Arg, Case, Elements, Exercise, Trial } from './types'

export interface Result { ok: boolean; text: string; /** For a failure: a program that shows it in the simulator. */ program?: string }
export interface Report { ok: boolean; errors: Diagnostic[]; results: Result[] }

const MAX_STEPS = 200_000
/** Arguments go in the upper half of RAM, away from .data and the stack. */
const ARGUMENTS = RAM_BASE + 0x8000
const RETURNED = 0xfffffffe
const machine = new Machine()

const addressOf = (p: Program, label: string) => (p.symbols.get(label) ?? 0) & ~1
/** Whether the code at a label is for ARM state. */
const isArm = (p: Program, label: string) => { const at = addressOf(p, label); return !!p.listing.find((e) => e.address === at && e.kind === 'code')?.arm }

const quote = (s: string) => JSON.stringify(s)
/** An array of elements as it lies in memory. */
const packed = (a: Elements) => ('bytes' in a ? Int8Array.from(a.bytes) : 'halves' in a ? Int16Array.from(a.halves) : Float32Array.from(a.floats))
const list = (a: Elements): string => ('bytes' in a ? `bytes [${a.bytes.join(', ')}]` : 'halves' in a ? `halfwords [${a.halves.join(', ')}]` : `floats [${a.floats.map((v) => formatFloat(Math.fround(v), true)).join(', ')}]`)
/** Bytes read back as elements of the same kind. */
const unpack = (a: Elements, b: Uint8Array): Elements => ('bytes' in a ? { bytes: [...(a.bytes.some((v) => v < 0) ? new Int8Array(b.buffer) : b)] } : 'halves' in a ? { halves: [...(a.halves.some((v) => v > 32767) ? new Uint16Array(b.buffer) : new Int16Array(b.buffer))] } : { floats: [...new Float32Array(b.buffer)] })
const bytesOf = (a: Arg, at: number): number[] => {
  if (typeof a === 'string') return [...new TextEncoder().encode(a), 0]
  if (Array.isArray(a)) return a.flatMap((w) => { const v = typeof w === 'number' ? w : at + 4 * w.to; return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24] })
  return typeof a === 'object' && !('label' in a) ? [...new Uint8Array(packed(a).buffer)] : []
}
function describe(a: Arg, asHex: boolean): string {
  if (typeof a === 'number') return asHex ? `0x${(a >>> 0).toString(16)}` : String(a)
  if (typeof a === 'string') return quote(a)
  if (Array.isArray(a)) return `[${a.map((w) => (typeof w === 'number' ? w : `address of word ${w.to}`)).join(', ')}]`
  return 'label' in a ? a.label : list(a)
}

/** Runs until the machine stops. Returns what went wrong, or '' if it ended normally. */
let executed = 0
function run(m: Machine): string {
  executed = 0
  while (executed < MAX_STEPS && m.step()) executed++
  if (!m.stopped) return `it was still running after ${MAX_STEPS.toLocaleString('en')} instructions. Is there a loop that never ends?`
  return m.stopped.kind === 'exit' ? '' : `it stopped: ${m.stopped.message}`
}

function checkCase(program: Program, x: Exercise, c: Case): Result {
  const m = machine
  const name = x.call!
  m.load(program)
  // Registers that are not arguments hold junk, as they would in a real program.
  for (let k = 0; k < 13; k++) m.r[k] = junk(k)
  const onStack = c.args.slice(4) as number[]
  m.r[13] -= stackSpace(onStack.length)
  const stack = new DataView(m.ram.buffer, m.r[13] - RAM_BASE)
  onStack.forEach((v, k) => stack.setInt32(4 * k, v, true))
  let at = ARGUMENTS
  const places: number[] = []
  c.args.slice(0, 4).forEach((a, k) => {
    if (typeof a === 'number') { m.r[k] = a; places.push(0); return }
    if (typeof a === 'object' && 'label' in a) { m.r[k] = addressOf(program, a.label) | (isArm(program, a.label) ? 0 : 1); places.push(0); return }
    const bytes = bytesOf(a, at)
    m.ram.fill(0xa5, at - 16 - RAM_BASE, at + bytes.length + 16 - RAM_BASE)
    m.ram.set(bytes, at - RAM_BASE)
    m.r[k] = at
    places.push(at)
    at += (bytes.length + 47) & ~15
  })
  m.r[15] = addressOf(program, name)
  m.thumb = isArm(program, name) ? 0 : 1
  const real = (v: number) => formatFloat(Math.fround(v), true)
  for (let k = 0; k < 32; k++) m.fpu.words[k] = JUNK_FLOAT
  const floats = Float32Array.from(c.floats ?? [])
  m.fpu.words.set(new Uint32Array(floats.buffer))
  const kept = m.r.slice(4, 14)
  const call = `${name}(${[...c.args.map((a) => describe(a, !!x.hex)), ...[...floats].map((v, k) => `s${k} = ${real(v)}`)].join(', ')})`
  const fail = (text: string): Result => ({ ok: false, text: `${call}: ${text}` })
  const show = (v: number) => (x.hex ? `0x${hex(v)}` : String(v | 0))

  const wrong = run(m)
  if (wrong) return fail(wrong)
  if (m.r[15] !== RETURNED) return fail('the program ended inside the function. Return with bx lr instead.')
  const want: string[] = []
  if (c.result !== undefined) {
    const long = c.high !== undefined
    const text = (lo: number, hi: number) => (long ? `r1 = ${show(hi)}, r0 = ${show(lo)}` : `${show(lo)}`)
    if (m.r[0] !== c.result >>> 0 || (long && m.r[1] !== c.high! >>> 0)) return fail(`should return ${text(c.result, c.high ?? 0)}, but returned ${text(m.r[0], m.r[1])}.`)
    want.push(`returns ${text(c.result, c.high ?? 0)}`)
  }
  if (c.float !== undefined) {
    const got = m.fpu.single(0)
    const close = Object.is(got, Math.fround(c.float)) || Math.abs(got - c.float) <= Math.abs(c.float) * 1e-6
    if (!close) return fail(`should return s0 = ${real(c.float)}, but returned ${real(got)}.`)
    want.push(`returns s0 = ${real(c.float)}`)
  }
  for (const [k, v] of Object.entries(c.after ?? {})) {
    const expected = bytesOf(v, 0)
    const got = m.ram.slice(places[+k] - RAM_BASE, places[+k] - RAM_BASE + expected.length)
    const shown = typeof v === 'string' ? quote(new TextDecoder().decode(got).split('\0')[0]) : !Array.isArray(v) ? list(unpack(v, got)) : `[${[...new Int32Array(got.buffer)].join(', ')}]`
    if (expected.some((b, n) => b !== got[n])) return fail(`the memory should hold ${describe(v, false)} afterwards, but holds ${shown}.`)
    want.push(`leaves ${describe(v, false)}`)
  }
  if (c.output !== undefined) {
    if (m.output !== c.output) return fail(`should print ${quote(c.output)}, but printed ${quote(m.output)}.`)
    want.push(`prints ${quote(c.output)}`)
  }
  if (m.r[13] !== kept[9]) return fail(`sp moved by ${(m.r[13] - kept[9]) | 0} bytes. Every push needs a matching pop.`)
  const lost = [...kept.slice(0, 8)].findIndex((v, k) => v !== m.r[4 + k])
  if (lost >= 0) return fail(`the result is right, but r${4 + lost} was changed. A function must leave r4-r11 as it found them; r0-r3 and r12 are free to use.`)
  const single = m.fpu.words.subarray(16, 32).findIndex((v) => v !== JUNK_FLOAT)
  if (single >= 0) return fail(`the result is right, but s${16 + single} was changed. A function must leave s16-s31 (d8-d15, q4-q7) as it found them; s0-s15 are free to use.`)
  if (x.steps && executed > x.steps) return fail(`the result is right, but it took ${executed} instructions; the goal is ${x.steps} or fewer.`)
  return { ok: true, text: `${call} ${want.join(' and ')}${x.steps || x.steady ? `, in ${executed} instructions` : ''}` }
}

function checkTrial(program: Program, t: Trial): Result {
  const m = machine
  m.load(program)
  const given = Object.entries(t.set ?? {})
  const prefix = given.length ? `With ${given.map(([n, v]) => `${n} = ${v}`).join(', ')}: ` : 'The program: '
  const fail = (text: string): Result => ({ ok: false, text: prefix + text })
  const place = (label: string) => { const a = program.symbols.get(label); return a !== undefined && a >= RAM_BASE ? a - RAM_BASE : -1 }
  for (const label of [...given.map(([n]) => n), ...Object.keys(t.words ?? {})]) if (place(label) < 0) return fail(`the label ${label} is missing from .data.`)
  const memory = new DataView(m.ram.buffer)
  for (const [label, v] of given) memory.setInt32(place(label), v, true)
  const wrong = run(m)
  if (wrong) return fail(wrong)
  for (const [label, v] of Object.entries(t.words ?? {})) {
    const got = memory.getInt32(place(label), true)
    if (got !== v) return fail(`${label} should be ${v}, but is ${got}.`)
  }
  if (t.output !== undefined && m.output !== t.output) return fail(`should print ${quote(t.output)}, but printed ${quote(m.output)}.`)
  return { ok: true, text: prefix + [...Object.entries(t.words ?? {}).map(([n, v]) => `${n} is ${v}`), ...(t.output !== undefined ? [`prints ${quote(t.output)}`] : [])].join(', ') }
}

/** The instructions in a source, as article ids. */
function instructions(source: string, book: Book): Set<string> {
  const used = new Set<string>()
  for (const line of source.split('\n')) {
    const word = /^\s*(?:[\w.$]+:\s*)*([a-z][\w.]*)/i.exec(line.replace(/(@|\/\/).*/, ''))
    const name = word && book.articleFor(word[1])
    const article = name && book.lookup(name)
    if (article) used.add(article.id)
  }
  return used
}

/** Assembles a solution and tries it out. */
export function check(x: Exercise, source: string): Report {
  const { program, errors } = assemble(source)
  if (!program) return { ok: false, errors, results: [] }
  const results: Result[] = []
  if (x.call && !program.symbols.has(x.call)) results.push({ ok: false, text: `The label ${x.call} is missing.` })
  else if (x.arm && x.call && !isArm(program, x.call)) results.push({ ok: false, text: `${x.call} is not ARM code. Keep the lines .cpu cortex-a15 and .arm at the top.` })
  else {
    const counts = new Set<number>()
    for (const c of x.cases ?? []) {
      const r = checkCase(program, x, c)
      counts.add(executed)
      results.push(r.ok ? r : { ...r, program: reproduceCase(source, x, c, isArm(program, x.call!), r.text) })
    }
    if (x.steady && counts.size > 1 && results.every((r) => r.ok)) results.push({ ok: false, text: `The results are right, but the time depends on the data: from ${Math.min(...counts)} to ${Math.max(...counts)} instructions. It must be the same for all inputs.` })
    for (const t of x.trials ?? []) {
      const r = checkTrial(program, t)
      results.push(r.ok ? r : { ...r, program: reproduceTrial(source, t) })
    }
    const used = instructions(source, x.arm ? ARM : THUMB)
    for (const n of x.avoid ?? []) if (used.has(n)) results.push({ ok: false, text: `This exercise is about doing it without ${n}.` })
    for (const n of x.needs ?? []) if (!used.has(n)) results.push({ ok: false, text: `This exercise is about using ${n}.` })
    if (x.bytes && x.call) {
      // Constants that the assembler places after the code do not count.
      const start = addressOf(program, x.call)
      const size = program.listing.reduce((n, e) => (e.kind === 'code' && e.address >= start ? n + e.size : n), 0)
      results.push(size <= x.bytes ? { ok: true, text: `${size} bytes of code` } : { ok: false, text: `The function takes ${size} bytes; the goal is ${x.bytes} or fewer.` })
    }
  }
  return { ok: results.every((r) => r.ok), errors: [], results }
}
