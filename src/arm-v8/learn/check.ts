import { formatFloat, formatHalf, halfBits, halfValue } from '../../core/vfp'
import type { Arg64, Case64, Elements64, Exercise, Report, Result, Trial } from '../../learn/types'
import { quote } from '../../learn/values'
import { assemble, type Program } from '../assembler'
import { A64_BOOK } from '../book'
import { isVector } from '../book/vector-forms'
import { Machine, RAM_BASE, RETURN_ADDRESS, STACK_TOP } from '../machine'
import { IN_REGISTERS, junk, JUNK_VECTOR, numberOf, reproduceCase, reproduceTrial, stackSpace } from './reproduce'

const MAX_STEPS = 200_000
/** Arguments go in the upper half of RAM, away from .data and the stack. */
const ARGUMENTS = RAM_BASE + 0x8000
const SP = 31
const machine = new Machine()

/** Each kind of array: how to pack it, its name in messages, and how to read it back. */
const KINDS: Record<string, { name: string; pack: (v: number[]) => ArrayBufferView; read: (b: ArrayBuffer, sample: number[]) => number[] }> = {
  bytes: { name: 'bytes', pack: (v) => Uint8Array.from(v), read: (b, v) => [...(v.some((n) => n < 0) ? new Int8Array(b) : new Uint8Array(b))] },
  halves: { name: 'halfwords', pack: (v) => Uint16Array.from(v), read: (b, v) => [...(v.some((n) => n > 0x7fff) ? new Uint16Array(b) : new Int16Array(b))] },
  words: { name: 'words', pack: (v) => Uint32Array.from(v), read: (b, v) => [...(v.some((n) => n > 0x7fffffff) ? new Uint32Array(b) : new Int32Array(b))] },
  floats: { name: 'floats', pack: (v) => Float32Array.from(v), read: (b) => [...new Float32Array(b)] },
  float16s: { name: 'halves', pack: (v) => Uint16Array.from(v, (n) => Number(halfBits(n))), read: (b) => [...new Uint16Array(b)].map(halfValue) },
  doubles: { name: 'doubles', pack: (v) => Float64Array.from(v), read: (b) => [...new Float64Array(b)] },
}
const partsOf = (a: Elements64) => Object.entries(a)[0] as [string, number[]]
function bytesOf(a: Arg64, at: number): Uint8Array {
  if (typeof a === 'string') return new TextEncoder().encode(`${a}\0`)
  if (Array.isArray(a)) return new Uint8Array(BigUint64Array.from(a.map((v) => BigInt.asUintN(64, typeof v === 'object' ? BigInt(at + 8 * v.to) : BigInt(v)))).buffer)
  const [kind, v] = partsOf(a as Elements64)
  return new Uint8Array(KINDS[kind].pack(v).buffer)
}
const numbers = (kind: string, v: number[]) => v.map((n) => (kind === 'float16s' ? formatHalf(Number(halfBits(n))) : kind === 'floats' || kind === 'doubles' ? formatFloat(n, kind === 'floats') : String(n))).join(', ')
/** An argument as it is shown in messages. */
function describe(a: Arg64, show: (v: number | bigint) => string): string {
  if (typeof a === 'number' || typeof a === 'bigint') return show(a)
  if (typeof a === 'string') return quote(a)
  if (Array.isArray(a)) return `[${a.map((v) => (typeof v === 'object' ? `address of item ${v.to}` : show(v))).join(', ')}]`
  if ('label' in a) return a.label
  if ('w' in a) return String(a.w)
  const [kind, v] = partsOf(a)
  return `${KINDS[kind].name} [${numbers(kind, v)}]`
}
/** What is in memory, shown like the expected value. */
function found(a: Arg64, bytes: Uint8Array, show: (v: number | bigint) => string): string {
  if (typeof a === 'string') return quote(new TextDecoder().decode(bytes).split('\0')[0])
  if (Array.isArray(a)) return `[${[...new BigInt64Array(bytes.slice().buffer)].map(show).join(', ')}]`
  const [kind, v] = partsOf(a as Elements64)
  return `${KINDS[kind].name} [${numbers(kind, KINDS[kind].read(bytes.slice().buffer as ArrayBuffer, v))}]`
}
const near = (got: number, want: number, single: boolean) => Object.is(got, want) || (Number.isNaN(want) ? Number.isNaN(got) : Math.abs(got - want) <= Math.abs(want) * (single ? 1e-6 : 1e-14))

/** Runs until the machine stops. Returns what went wrong, or '' if it ended normally. */
let executed = 0
function run(m: Machine): string {
  executed = 0
  while (executed < MAX_STEPS && m.step()) executed++
  if (!m.stopped) return `it was still running after ${MAX_STEPS.toLocaleString('en')} instructions. Is there a loop that never ends?`
  // The instruction that ends the program counts too.
  if (m.stopped.kind === 'exit') { executed++; return '' }
  return `it stopped: ${m.stopped.message}`
}

function checkCase(program: Program, x: Exercise, c: Case64): Result {
  const m = machine
  const name = x.call!
  m.load(program)
  // Registers that are not arguments hold junk, as they would in a real program.
  for (let k = 0; k < 30; k++) m.x[k] = junk(k)
  for (let k = 0; k < 32; k++) m.vectors.write(k, (JUNK_VECTOR << 64n) | JUNK_VECTOR)
  c.doubles?.forEach((v, k) => m.vectors.write(k, new BigUint64Array(Float64Array.of(v).buffer)[0]))
  c.singles?.forEach((v, k) => m.vectors.write(k, BigInt(new Uint32Array(Float32Array.of(v).buffer)[0])))
  const onStack = c.args.slice(IN_REGISTERS) as (number | bigint)[]
  m.x[SP] = BigInt(STACK_TOP - stackSpace(onStack.length))
  const memory = new DataView(m.ram.buffer)
  onStack.forEach((v, k) => memory.setBigInt64(m.sp - RAM_BASE + 8 * k, BigInt.asIntN(64, BigInt(v)), true))
  let at = ARGUMENTS
  const places: number[] = []
  c.args.slice(0, IN_REGISTERS).forEach((a, k) => {
    places.push(at)
    const v = numberOf(a, k)
    if (v !== null) { m.x[k] = v; return }
    if (typeof a === 'object' && 'label' in a) { m.x[k] = BigInt(program.symbols.get(a.label) ?? 0); return }
    const bytes = bytesOf(a, at)
    m.ram.fill(0xa5, at - 16 - RAM_BASE, at + bytes.length + 16 - RAM_BASE)
    m.ram.set(bytes, at - RAM_BASE)
    m.x[k] = BigInt(at)
    at += (bytes.length + 47) & ~15
  })
  m.pc = program.symbols.get(name)!
  const before = m.x.slice()
  const show = (v: number | bigint) => (x.hex ? `0x${BigInt.asUintN(64, BigInt(v)).toString(16)}` : String(BigInt.asIntN(64, BigInt(v))))
  const shown = [...(c.doubles ?? []).map((v) => formatFloat(v, false)), ...(c.singles ?? []).map((v) => formatFloat(Math.fround(v), true)), ...c.args.map((a) => describe(a, show))]
  const call = `${name}(${shown.join(', ')})`
  const fail = (text: string): Result => ({ ok: false, text: `${call}: ${text}` })

  const wrong = run(m)
  if (wrong) return fail(wrong)
  if (m.pc !== RETURN_ADDRESS) return fail('the program ended inside the function. Return with ret instead.')
  const want: string[] = []
  if (c.result !== undefined) {
    const long = c.high !== undefined
    const all = (v: number | bigint) => BigInt.asUintN(64, BigInt(v))
    const text = (low: number | bigint, high: number | bigint) => (long ? `x1 = ${show(high)}, x0 = ${show(low)}` : show(low))
    if (m.x[0] !== all(c.result) || (long && m.x[1] !== all(c.high!))) {
      const half = !long && Number(m.x[0] & 0xffffffffn) === Number(all(c.result) & 0xffffffffn) ? ' The lower halves agree, so look at the upper 32 bits: did you use a w register where an x register is needed?' : ''
      return fail(`should return ${text(c.result, c.high ?? 0)}, but returned ${text(m.x[0], m.x[1])}.${half}`)
    }
    want.push(`returns ${text(c.result, c.high ?? 0)}`)
  }
  if (c.w !== undefined) {
    const got = Number(m.x[0] & 0xffffffffn)
    const text = (v: number) => (x.hex ? `0x${(v >>> 0).toString(16)}` : String(v | 0))
    if (got !== c.w >>> 0) return fail(`should return ${text(c.w)} in w0, but returned ${text(got)}.`)
    want.push(`returns ${text(c.w)}`)
  }
  for (const [expected, got, single] of [[c.double, m.vectors.doubles[0], false], [c.single, m.vectors.singles[0], true]] as const) {
    if (expected === undefined) continue
    const text = (v: number) => formatFloat(v, single)
    if (!near(got, single ? Math.fround(expected) : expected, single)) return fail(`should return ${text(single ? Math.fround(expected) : expected)} in ${single ? 's0' : 'd0'}, but returned ${text(got)}.`)
    want.push(`returns ${text(got)}`)
  }
  for (const [k, v] of Object.entries(c.after ?? {})) {
    const expected = bytesOf(v, places[+k])
    const got = m.ram.slice(places[+k] - RAM_BASE, places[+k] - RAM_BASE + expected.length)
    if (expected.some((b, n) => b !== got[n])) return fail(`the memory should hold ${describe(v, show)} afterwards, but holds ${found(v, got, show)}.`)
    want.push(`leaves ${describe(v, show)}`)
  }
  if (c.output !== undefined) {
    if (m.output !== c.output) return fail(`should print ${quote(c.output)}, but printed ${quote(m.output)}.`)
    want.push(`prints ${quote(c.output)}`)
  }
  if (m.x[SP] !== before[SP]) return fail(`sp moved by ${BigInt.asIntN(64, m.x[SP] - before[SP])} bytes. Add back what you subtracted from it.`)
  for (let k = 19; k < 30; k++) if (m.x[k] !== before[k]) return fail(`the result is right, but x${k} was changed. A function must leave x19 to x29 as it found them; x0 to x17 are free to use.`)
  for (let k = 8; k < 16; k++) if (m.vectors.read(k, 64) !== JUNK_VECTOR) return fail(`the result is right, but d${k} was changed. A function must leave d8 to d15 as it found them.`)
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
  for (const [label, v] of given) memory.setBigInt64(place(label), BigInt(v), true)
  const wrong = run(m)
  if (wrong) return fail(wrong)
  for (const [label, v] of Object.entries(t.words ?? {})) {
    const got = memory.getBigInt64(place(label), true)
    if (got !== BigInt(v)) return fail(`${label} should be ${v}, but is ${got}.`)
  }
  if (t.output !== undefined && m.output !== t.output) return fail(`should print ${quote(t.output)}, but printed ${quote(m.output)}.`)
  return { ok: true, text: prefix + [...Object.entries(t.words ?? {}).map(([n, v]) => `${n} is ${v}`), ...(t.output !== undefined ? [`prints ${quote(t.output)}`] : [])].join(', ') }
}

/** The article about the instruction in a line, or undefined. */
export function articleOf(line: string): string | undefined {
  const m = /^\s*(?:[\w.$]+:\s*)*([a-z][\w.]*)(.*)/i.exec(line.replace(/\/\/.*/, ''))
  if (!m) return undefined
  const vector = isVector(m[2].replace(/\b([vbhsdq])\d+/gi, (_, r: string) => (r.toLowerCase() === 'v' ? 'Vn' : `${r.toUpperCase()}n`)))
  // Only conditional branches have a dot in their name.
  return A64_BOOK.lookup((m[1].includes('.') ? null : A64_BOOK.articleFor(m[1], vector)) ?? m[1])?.id
}
/** The instructions in a source, as article ids. */
export const instructions = (source: string) => new Set(source.split('\n').map(articleOf))

/** Assembles a solution and tries it out. */
export function check(x: Exercise, source: string): Report {
  const { program, errors } = assemble(source, false)
  if (!program) return { ok: false, errors, results: [] }
  const results: Result[] = []
  if (x.call && !program.symbols.has(x.call)) return { ok: false, errors: [], results: [{ ok: false, text: `The label ${x.call} is missing.` }] }
  const counts = new Set<number>()
  for (const c of x.cases64 ?? []) {
    const r = checkCase(program, x, c)
    counts.add(executed)
    results.push(r.ok ? r : { ...r, program: reproduceCase(source, x, c, r.text) })
  }
  if (x.steady && counts.size > 1 && results.every((r) => r.ok)) results.push({ ok: false, text: `The results are right, but the time depends on the data: from ${Math.min(...counts)} to ${Math.max(...counts)} instructions. It must be the same for all inputs.` })
  for (const t of x.trials ?? []) {
    const r = checkTrial(program, t)
    results.push(r.ok ? r : { ...r, program: reproduceTrial(source, t) })
  }
  const used = instructions(source)
  for (const n of x.avoid ?? []) if (used.has(n)) results.push({ ok: false, text: `This exercise is about doing it without ${n.replace('-vector', '')}.` })
  for (const n of x.needs ?? []) if (!used.has(n)) results.push({ ok: false, text: `This exercise is about using ${n.replace('-vector', '')}.` })
  return { ok: results.every((r) => r.ok), errors: [], results }
}
