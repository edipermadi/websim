import { hex } from '../../core/bits'
import { formatFloat } from '../../core/vfp'
import type { Case, Exercise, Report, Result, Trial } from '../../learn/types'
import { bytesOf, describe, list, quote, unpack } from '../../learn/values'
import { assemble, type Program } from '../assembler'
import { RV32_BOOK } from '../book'
import { formatRegister, isBoxed, toNumber } from '../float'
import { FLOATS, REGISTERS } from '../isa'
import { Machine, RAM_BASE, RETURN_ADDRESS, STACK_TOP, typist } from '../machine'
import { IN_REGISTERS, floatRegisters, junk, reproduceCase, reproduceTrial, stackSpace } from './reproduce'

const MAX_STEPS = 200_000
/** Arguments go in the upper half of RAM, away from .data and the stack. */
const ARGUMENTS = RAM_BASE + 0x8000
const [SP, A0] = [2, 10]
/** gp, tp and s0-s11, which a function must leave alone. */
const KEPT = REGISTERS.flatMap((name, k) => (/^(gp|tp|s\d+)$/.test(name) ? [k] : []))
const KEPT_FLOATS = FLOATS.flatMap((name, k) => (/^fs/.test(name) ? [k] : []))
const machine = new Machine()

/** Runs until the machine stops. Returns what went wrong, or '' if it ended normally. */
let executed = 0
function run(m: Machine, input = ''): string {
  executed = 0
  const step = typist(m, input)
  while (executed < MAX_STEPS && step()) executed++
  if (!m.stopped) return `it was still running after ${MAX_STEPS.toLocaleString('en')} instructions. Is there a loop that never ends?`
  // The instruction that ends the program counts too.
  if (m.stopped.kind === 'exit') { executed++; return '' }
  if (m.stopped.kind === 'input') return 'it waits for more input than there is.'
  return `it stopped: ${m.stopped.message}`
}

function checkCase(program: Program, x: Exercise, c: Case): Result {
  const m = machine
  const name = x.call!
  m.load(program)
  // Registers that are not arguments hold junk, as they would in a real program.
  for (let k = 3; k < 32; k++) m.r[k] = junk(k)
  m.f.set(floatRegisters(c))
  const onStack = c.args.slice(IN_REGISTERS) as number[]
  m.r[SP] = STACK_TOP - stackSpace(onStack.length)
  const memory = new DataView(m.ram.buffer)
  onStack.forEach((v, k) => memory.setInt32(m.r[SP] - RAM_BASE + 4 * k, v, true))
  let at = ARGUMENTS
  const places: number[] = []
  c.args.slice(0, IN_REGISTERS).forEach((a, k) => {
    places.push(at)
    if (typeof a === 'number') { m.r[A0 + k] = a; return }
    if (typeof a === 'object' && 'label' in a) { m.r[A0 + k] = program.symbols.get(a.label) ?? 0; return }
    const bytes = bytesOf(a, at)
    m.ram.fill(0xa5, at - 16 - RAM_BASE, at + bytes.length + 16 - RAM_BASE)
    m.ram.set(bytes, at - RAM_BASE)
    m.r[A0 + k] = at
    at += (bytes.length + 47) & ~15
  })
  m.pc = program.symbols.get(name)!
  const before = m.r.slice()
  const floatsBefore = m.f.slice()
  const real = (v: number, single: boolean) => formatFloat(single ? Math.fround(v) : v, single)
  const given = [...(c.floats ?? []).map((v) => real(v, true)), ...(c.doubles ?? []).map((v) => real(v, false))].map((v, k) => `fa${k} = ${v}`)
  const call = `${name}(${[...c.args.map((a) => describe(a, !!x.hex)), ...given].join(', ')})`
  const fail = (text: string): Result => ({ ok: false, text: `${call}: ${text}` })
  const show = (v: number) => (x.hex ? `0x${hex(v)}` : String(v | 0))

  const wrong = run(m)
  if (wrong) return fail(wrong)
  if (m.pc !== RETURN_ADDRESS) return fail('the program ended inside the function. Return with ret instead.')
  const want: string[] = []
  if (c.result !== undefined) {
    const long = c.high !== undefined
    const text = (lo: number, hi: number) => (long ? `a1 = ${show(hi)}, a0 = ${show(lo)}` : show(lo))
    if (m.r[A0] !== c.result >>> 0 || (long && m.r[A0 + 1] !== c.high! >>> 0)) return fail(`should return ${text(c.result, c.high ?? 0)}, but returned ${text(m.r[A0], m.r[A0 + 1])}.`)
    want.push(`returns ${text(c.result, c.high ?? 0)}`)
  }
  const number = c.float ?? c.double
  if (number !== undefined) {
    const single = c.float !== undefined
    const got = m.f[A0]
    const kind = single ? 'single' : 'double'
    if (isBoxed(got) !== single) return fail(`should return fa0 = ${real(number, single)} in ${kind} precision, but fa0 holds ${formatRegister(got)} in ${single ? 'double' : 'single'} precision.`)
    const wanted = single ? Math.fround(number) : number
    if (!Object.is(toNumber(got), wanted) && !(Math.abs(toNumber(got) - number) <= Math.abs(number) * (single ? 1e-6 : 1e-14))) return fail(`should return fa0 = ${real(number, single)}, but returned ${formatRegister(got)}.`)
    want.push(`returns fa0 = ${real(number, single)}`)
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
  if (m.r[SP] !== before[SP]) return fail(`sp moved by ${(m.r[SP] - before[SP]) | 0} bytes. Add back what you subtracted from it.`)
  const lost = KEPT.find((k) => m.r[k] !== before[k])
  if (lost !== undefined) return fail(`the result is right, but ${REGISTERS[lost]} was changed. A function must leave s0-s11, gp and tp as it found them; the a and t registers are free to use.`)
  const lostFloat = KEPT_FLOATS.find((k) => m.f[k] !== floatsBefore[k])
  if (lostFloat !== undefined) return fail(`the result is right, but ${FLOATS[lostFloat]} was changed. A function must leave fs0-fs11 as it found them; the fa and ft registers are free to use.`)
  if (m.fcsr >> 5) return fail('the result is right, but the rounding mode in frm was changed. A function must put the old one back.')
  if (x.steps && executed > x.steps) return fail(`the result is right, but it took ${executed} instructions; the goal is ${x.steps} or fewer.`)
  return { ok: true, text: `${call} ${want.join(' and ')}${x.steps || x.steady ? `, in ${executed} instructions` : ''}` }
}

function checkTrial(program: Program, t: Trial): Result {
  const m = machine
  m.load(program)
  const given = Object.entries(t.set ?? {})
  const setup = [...given.map(([n, v]) => `${n} = ${v}`), ...(t.input !== undefined ? [`the input ${quote(t.input)}`] : [])]
  const prefix = setup.length ? `With ${setup.join(', ')}: ` : 'The program: '
  const fail = (text: string): Result => ({ ok: false, text: prefix + text })
  const place = (label: string) => { const a = program.symbols.get(label); return a !== undefined && a >= RAM_BASE ? a - RAM_BASE : -1 }
  for (const label of [...given.map(([n]) => n), ...Object.keys(t.words ?? {})]) if (place(label) < 0) return fail(`the label ${label} is missing from .data.`)
  const memory = new DataView(m.ram.buffer)
  for (const [label, v] of given) memory.setInt32(place(label), v, true)
  const wrong = run(m, t.input)
  if (wrong) return fail(wrong)
  for (const [label, v] of Object.entries(t.words ?? {})) {
    const got = memory.getInt32(place(label), true)
    if (got !== v) return fail(`${label} should be ${v}, but is ${got}.`)
  }
  if (t.output !== undefined && m.output !== t.output) return fail(`should print ${quote(t.output)}, but printed ${quote(m.output)}.`)
  return { ok: true, text: prefix + [...Object.entries(t.words ?? {}).map(([n, v]) => `${n} is ${v}`), ...(t.output !== undefined ? [`prints ${quote(t.output)}`] : [])].join(', ') }
}

/** The instructions in a source, as article ids. */
export function instructions(source: string): Set<string> {
  const used = new Set<string>()
  for (const line of source.split('\n')) {
    const word = /^\s*(?:[\w.$]+:\s*)*([a-z][\w.]*)/i.exec(line.replace(/#.*/, ''))
    const article = word && RV32_BOOK.lookup(word[1])
    // Also by its own name, for articles about several instructions.
    if (article && 'forms' in article) used.add(article.id).add(word[1].toLowerCase().replace(/\.(aq|rl|aqrl)$/, ''))
  }
  return used
}

/** Assembles a solution and tries it out. */
export function check(x: Exercise, source: string): Report {
  const { program, errors } = assemble(source, undefined, false)
  if (!program) return { ok: false, errors, results: [] }
  const results: Result[] = []
  if (x.call && !program.symbols.has(x.call)) return { ok: false, errors: [], results: [{ ok: false, text: `The label ${x.call} is missing.` }] }
  const counts = new Set<number>()
  for (const c of x.cases ?? []) {
    const r = checkCase(program, x, c)
    counts.add(executed)
    results.push(r.ok ? r : { ...r, program: reproduceCase(source, x, c, r.text) })
  }
  if (x.steady && counts.size > 1 && results.every((r) => r.ok)) results.push({ ok: false, text: `The results are right, but the time depends on the data: from ${Math.min(...counts)} to ${Math.max(...counts)} instructions. It must be the same for all inputs.` })
  for (const t of x.trials ?? []) {
    const r = checkTrial(program, t)
    results.push(r.ok ? r : { ...r, program: reproduceTrial(source, t) })
  }
  if (x.bytes && x.call) {
    const from = program.symbols.get(x.call)!
    // Up to the next label with a name, or the end of the code.
    const to = Math.min(...[...program.symbols.values()].filter((a) => a > from))
    const size = program.listing.filter((e) => e.kind === 'code' && e.line && e.address >= from && e.address < to).reduce((n, e) => n + e.size, 0)
    results.push(size <= x.bytes ? { ok: true, text: `${size} bytes of code` } : { ok: false, text: `The function takes ${size} bytes; the goal is ${x.bytes} or fewer.` })
  }
  const used = instructions(source)
  for (const n of x.avoid ?? []) if (used.has(n)) results.push({ ok: false, text: `This exercise is about doing it without ${n}.` })
  for (const n of x.needs ?? []) if (!used.has(n)) results.push({ ok: false, text: `This exercise is about using ${n}.` })
  return { ok: results.every((r) => r.ok), errors: [], results }
}
