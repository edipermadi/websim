import { AsmError, evaluate64 } from './expr'
import type { Diagnostic, SourceStatement } from './source'

/** Macros, repetition, conditions and register names of GNU as. They work on text, before anything is assembled. */

/** One statement of the source, without comments. */
export interface Part { line: number; text: string }
export interface Dialect {
  /** Whether a text names a register that .req can give another name. Missing if the assembler has no .req. */
  isRegister?(text: string): boolean
  /** Whether a space next to braces and brackets separates the arguments of a macro, as on 32-bit ARM. */
  braces?: boolean
}

interface Param { name: string; fallback: string; kind: string }
interface Macro { name: string; params: Param[]; body: Part[] }
/** Where text came from, if a macro made it. */
interface From { line: number; macro: string }

const MAX_STATEMENTS = 100_000
const MAX_DEPTH = 100
const LABELS = /^((?:[A-Za-z_.$][\w.$]*|\d+)\s*:\s*)+/
/** In a macro body, a label can still contain the name of a parameter. */
const BODY_LABELS = /^(?:[\w.$\\@()]+\s*:\s*)+/
const CONDITION = /^\.if/
const QUOTED = String.raw`"(?:\\.|[^"\\])*"?|'(?:\\.|[^\\])'?`

/** Runs out of patience, such as with a macro that uses itself forever. */
class TooMuch extends Error {}

const opOf = (text: string) => /^\S*/.exec(text.replace(BODY_LABELS, ''))![0].toLowerCase()
const unquote = (text: string) => (/^"(?:\\.|[^"\\])*"$/.test(text) ? text.slice(1, -1).replaceAll('\\"', '"') : text)

/** Drops the spaces that do not separate two words, as GNU as does: `1 + 2` is one argument and `a b` are two. */
function squeeze(text: string, braces = false): string {
  const word = braces ? /[\w.$"'\\{}[\]]/ : /[\w.$"'\\]/
  let out = ''
  for (const [piece] of text.trim().matchAll(new RegExp(`${QUOTED}|\\s+|[^\\s"']+|.`, 'g'))) out += /^\s/.test(piece) ? ' ' : piece
  return out.replace(new RegExp(`${QUOTED}| `, 'g'), (m, at: number) => (m !== ' ' || (word.test(out[at - 1]) && word.test(out[at + 1])) ? m : ''))
}

/** Splits squeezed text at commas and spaces. Brackets do not keep commas together, but quotes do. */
function splitArguments(text: string): { text: string; at: number }[] {
  if (!text) return []
  const out = [{ text: '', at: 0 }]
  for (const m of text.matchAll(new RegExp(`${QUOTED}|.`, 'gs'))) {
    if (m[0] === ',' || m[0] === ' ') out.push({ text: '', at: m.index + 1 })
    else out[out.length - 1].text += m[0]
  }
  return out
}

/** Puts the arguments in place of \name. \@ is the number of the macro call, and \() only ends a name. */
const substitute = (text: string, values: Map<string, string>, count?: number) => text.replace(/\\(?:([A-Za-z_.$][\w.$]*)|\(\)|@)/g, (m, name?: string) => {
  if (name !== undefined) return values.get(name) ?? m
  return m === '\\@' ? (count === undefined ? m : String(count)) : count === undefined ? m : ''
})

/** Replaces names in code, but not in strings, characters or longer names. */
const replaceNames = (text: string, skip: string, change: (name: string, next: string) => string) =>
  text.replace(new RegExp(`${QUOTED}${skip}|(?<![\\w.$])[A-Za-z_][\\w$]*(?:\\.[\\w$]+)*`, 'g'), (m, at: number) => (/^[A-Za-z_]/.test(m) ? change(m, text[at + m.length] ?? '') : m))

/** Splits a statement into labels, operation and operands. */
export function parseStatement({ line, text }: Part): SourceStatement {
  let rest = text.trim()
  const labels: string[] = []
  for (let m; (m = /^([A-Za-z_.$][\w.$]*|\d+)\s*:\s*/.exec(rest)); rest = rest.slice(m[0].length)) labels.push(m[1])
  const eq = /^([A-Za-z_.$][\w.$]*)\s*=(?!=)\s*(.+)$/.exec(rest)
  if (eq) rest = `.set ${eq[1]}, ${eq[2]}`
  const om = /^(\S+)\s*(.*)$/s.exec(rest)
  return { line, labels, op: om ? om[1].toLowerCase() : '', args: om ? om[2].trim() : '' }
}

export function expand(parts: Part[], errors: Diagnostic[], dialect: Dialect): SourceStatement[] {
  const out: SourceStatement[] = []
  const macros = new Map<string, Macro>()
  /** All macros of the program, to explain a use that comes too early. */
  const all = new Set(parts.filter((p) => opOf(p.text) === '.macro').map((p) => /\.macro\s+([^\s,]*)/i.exec(p.text)?.[1].toLowerCase()))
  const constants = new Map<string, bigint>()
  const known = new Set<string>()
  const aliases = new Map<string, string>()
  let calls = 0
  let seen = 0
  let ended = false

  const note = (part: Part, from?: From) => (from ? ` (line ${part.line}, in macro ${from.macro})` : '')

  const evaluate = (text: string, op: string): bigint => evaluate64(text.trim().replace(/^#/, ''), {
    get here(): number { throw new AsmError(`${op} cannot use addresses, which are not known yet`) },
    lookup(name) {
      if (constants.has(name)) return constants.get(name)
      throw new AsmError(`${op} needs a value that is known here, but "${name}" is ${known.has(name) ? 'an address' : 'not a constant defined above'}`)
    },
  })

  function define(text: string, body: Part[]): void {
    const m = /^([^\s,(]+)\s*,?\s*(.*)$/s.exec(text.trim())
    if (!m) throw new AsmError('.macro needs a name, for example .macro swap a, b')
    if (macros.has(m[1].toLowerCase())) throw new AsmError(`The macro ${m[1]} is already defined. Remove it first with .purgem ${m[1]}`)
    const params = splitArguments(squeeze(m[2], dialect.braces)).map(({ text: t }): Param => {
      const p = /^([A-Za-z_.$][\w.$]*)(?::(req|vararg))?(?:=(.*))?$/s.exec(t)
      if (!p) throw new AsmError(`"${t}" is not a parameter. Write names such as a, b=4 or c:req`)
      return { name: p[1], kind: p[2] ?? '', fallback: unquote(p[3] ?? '') }
    })
    if (params.slice(0, -1).some((p) => p.kind === 'vararg')) throw new AsmError('Only the last parameter can be :vararg')
    macros.set(m[1].toLowerCase(), { name: m[1], params, body })
  }

  /** The body of a macro with the arguments of one call. */
  function call(macro: Macro, text: string): Part[] {
    const values = new Map<string, string>()
    const given = squeeze(text, dialect.braces)
    let next = 0
    for (const { text: arg, at } of splitArguments(given)) {
      const named = /^([A-Za-z_.$][\w.$]*)=(?!=)(.*)$/s.exec(arg)
      if (named) {
        if (!macro.params.some((p) => p.name === named[1])) throw new AsmError(`${macro.name} has no parameter called ${named[1]}`)
        values.set(named[1], unquote(named[2]))
        continue
      }
      const p = macro.params[next++]
      if (!p) throw new AsmError(`${macro.name} takes ${macro.params.length || 'no'} argument${macro.params.length === 1 ? '' : 's'}, but got more`)
      if (p.kind === 'vararg') { values.set(p.name, given.slice(at)); break }
      values.set(p.name, unquote(arg))
    }
    for (const p of macro.params) {
      if (values.get(p.name)) continue
      if (p.kind === 'req') throw new AsmError(`${macro.name} needs a value for ${p.name}`)
      values.set(p.name, p.fallback)
    }
    const count = calls++
    return macro.body.map((b) => ({ line: b.line, text: substitute(b.text, values, count) }))
  }

  /** What .irp and .irpc repeat: the body once for each value. */
  function each(op: string, text: string, body: Part[]): Part[] {
    const m = /^([A-Za-z_.$][\w.$]*)[\s,]*(.*)$/s.exec(squeeze(text, dialect.braces))
    if (!m) throw new AsmError(`${op} needs a name and values, for example ${op} ${op === '.irp' ? 'reg, r0, r1' : 'digit, 123'}`)
    const values = op === '.irpc' ? [...unquote(m[2])] : splitArguments(m[2]).map((a) => unquote(a.text))
    return (values.length ? values : ['']).flatMap((v) => body.map((b) => ({ line: b.line, text: substitute(b.text, new Map([[m[1], v]])) })))
  }

  function repeat(text: string, body: Part[]): Part[] {
    const n = evaluate(text, '.rept')
    if (n < 0n) throw new AsmError('.rept cannot repeat a negative number of times')
    if (n * BigInt(body.length) > MAX_STATEMENTS) throw new TooMuch()
    return Array.from({ length: Number(n) }, () => body).flat()
  }

  function holds(op: string, text: string): boolean {
    const two = () => {
      const i = text.indexOf(',')
      if (i < 0) throw new AsmError(`${op} compares two texts, separated by a comma`)
      return text.slice(0, i).trim() === text.slice(i + 1).trim()
    }
    switch (op) {
      case '.ifdef': return known.has(text.trim())
      case '.ifndef': case '.ifnotdef': return !known.has(text.trim())
      case '.ifb': return !text.trim()
      case '.ifnb': return !!text.trim()
      case '.ifc': return two()
      case '.ifnc': return !two()
      case '.if': case '.ifne': return evaluate(text, op) !== 0n
      case '.ifeq': return evaluate(text, op) === 0n
      case '.ifgt': return evaluate(text, op) > 0n
      case '.ifge': return evaluate(text, op) >= 0n
      case '.iflt': return evaluate(text, op) < 0n
      case '.ifle': return evaluate(text, op) <= 0n
      default: throw new AsmError(`Unknown directive "${op}"`)
    }
  }

  const registerOf = (text: string) => aliases.get(text) ?? text
  function rename(name: string, text: string): void {
    if (!dialect.isRegister) throw new AsmError('RISC-V has no .req. Use the names that registers have, such as s1, or a macro with the register as parameter')
    const register = registerOf(text.trim())
    if (!dialect.isRegister(register)) throw new AsmError(`.req needs a register, got "${text.trim()}"`)
    if (dialect.isRegister(name)) throw new AsmError(`"${name}" is a register itself, so it cannot be a name for another one`)
    if (aliases.has(name) && aliases.get(name) !== register) throw new AsmError(`"${name}" already stands for ${aliases.get(name)}. Write .unreq ${name} before you use it again`)
    // GNU as accepts the name as written, and all in upper or lower case.
    for (const n of [name, name.toUpperCase(), name.toLowerCase()]) if (!aliases.has(n)) aliases.set(n, register)
  }
  function release(name: string): void {
    if (!aliases.has(name)) throw new AsmError(`"${name}" is not a name from .req`)
    for (const n of [name, name.toUpperCase(), name.toLowerCase()]) aliases.delete(n)
  }
  /** Constants such as #count and =count are not registers. */
  const withRegisters = (args: string) => replaceNames(args, '|=.*$|#[^,\\]}]*', (name, next) => {
    const whole = aliases.get(name)
    if (whole) return next === '.' ? name : whole
    // A vector register can have lanes, such as sum.4s.
    const dot = name.indexOf('.')
    const vector = dot > 0 ? aliases.get(name.slice(0, dot)) : undefined
    return vector && /^v\d+$/i.test(vector) ? vector + name.slice(dot) : name
  })

  function emit(part: Part, from?: From): void {
    const st = parseStatement(part)
    if (from) { st.line = from.line; st.note = note(part, from) }
    if (all.has(st.op)) st.note = `. The macro ${st.op} is defined further down; move it above its first use${st.note ?? ''}`
    for (const l of st.labels) known.add(l)
    if (st.op === '.equ' || st.op === '.set' || st.op === '.equiv') {
      const i = st.args.indexOf(',')
      const name = st.args.slice(0, i).trim()
      known.add(name)
      try { constants.set(name, evaluate64(st.args.slice(i + 1).trim().replace(/^#/, ''), { get here(): number { throw new AsmError('') }, lookup: (n) => constants.get(n) })) } catch (e) {
        if (!(e instanceof AsmError)) throw e
        // Its value depends on addresses. The assembler finds it later.
        constants.delete(name)
      }
    }
    if (aliases.size && st.op[0] !== '.') st.args = withRegisters(st.args)
    if (st.op || st.labels.length) out.push(st)
  }

  /** Works through statements. The calls of a macro and the rounds of a loop are worked through in turn. */
  function run(list: Part[], depth: number, from?: From): void {
    if (depth > MAX_DEPTH) throw new TooMuch()
    /** For each open .if: whether its lines count, whether a branch was already taken, and whether .else is over. */
    const open: { on: boolean; taken: boolean; last: boolean; part: Part }[] = []
    const fail = (part: Part, message: string) => { errors.push({ line: from?.line ?? part.line, message: message + note(part, from) }) }
    for (let i = 0; i < list.length && !ended; i++) {
      const part = list[i]
      if (++seen > MAX_STATEMENTS) throw new TooMuch()
      const active = open.every((o) => o.on)
      const labels = LABELS.exec(part.text.trim())?.[0] ?? ''
      const body = part.text.trim().slice(labels.length)
      const op = /^\S*/.exec(body)![0].toLowerCase()
      const args = body.slice(op.length).trim()
      const before = () => { if (labels) emit({ line: part.line, text: labels }, from) }
      try {
        if (CONDITION.test(op)) {
          if (active) before()
          // Keep track of conditions in lines that are left out too.
          const entry = { on: false, taken: true, last: false, part }
          open.push(entry)
          if (active) entry.on = entry.taken = holds(op, args)
          continue
        }
        if (op === '.else' || op === '.elseif' || op === '.endif') {
          const top = open.at(-1)
          if (!top) throw new AsmError(`${op} without .if`)
          if (op === '.endif') { open.pop(); continue }
          if (top.last) throw new AsmError(`${op} after .else`)
          top.last = op === '.else'
          const outer = open.slice(0, -1).every((o) => o.on)
          top.on = false
          top.on = outer && !top.taken && (op === '.else' || holds('.if', args))
          top.taken ||= top.on
          continue
        }
        if (!active) continue
        if (op === '.macro' || op === '.rept' || op === '.irp' || op === '.irpc') {
          before()
          const end = op === '.macro' ? '.endm' : '.endr'
          const opens = op === '.macro' ? /^\.macro$/ : /^\.(rept|irpc?)$/
          const start = i + 1
          let nested = 1
          while (nested && ++i < list.length) {
            const o = opOf(list[i].text)
            if (opens.test(o)) nested++
            else if (o === end) nested--
          }
          if (nested) throw new AsmError(`${op} has no ${end}`)
          const lines = list.slice(start, i)
          if (op === '.macro') define(args, lines)
          else run(op === '.rept' ? repeat(args, lines) : each(op, args, lines), depth + 1, from)
          continue
        }
        if (op === '.endm' || op === '.endr') throw new AsmError(`${op} without ${op === '.endm' ? '.macro' : '.rept, .irp or .irpc'}`)
        if (op === '.exitm') { before(); return }
        if (op === '.purgem') {
          if (!macros.delete(args.toLowerCase())) throw new AsmError(`There is no macro called ${args}`)
          continue
        }
        const macro = macros.get(op)
        if (macro) {
          before()
          run(call(macro, args), depth + 1, { line: from?.line ?? part.line, macro: macro.name })
          continue
        }
        const req = /^([A-Za-z_][\w$]*)\s+\.req\b(.*)$/i.exec(body)
        if (req) { before(); rename(req[1], req[2]); continue }
        if (op === '.unreq') { before(); release(args); continue }
        emit(part, from)
        if (op === '.end') ended = true
      } catch (e) {
        if (!(e instanceof AsmError)) throw e
        fail(part, e.message)
      }
    }
    if (!ended) for (const o of open) fail(o.part, `${opOf(o.part.text)} has no .endif`)
  }

  let current = 1
  try {
    for (const p of parts) { if (/^\.(rept|irpc?)$/.test(opOf(p.text)) || all.has(opOf(p.text))) { current = p.line; break } }
    run(parts, 0)
  } catch (e) {
    if (!(e instanceof TooMuch)) throw e
    errors.push({ line: out.at(-1)?.line ?? current, message: `This makes more than ${MAX_STATEMENTS.toLocaleString('en')} lines, or macros that use each other more than ${MAX_DEPTH} deep. Does a macro use itself without an end?` })
  }
  return constantsInOrder(out)
}

/** A constant that is defined again has its new value only from there on. Later definitions get names of their own. */
function constantsInOrder(statements: SourceStatement[]): SourceStatement[] {
  const nameOf = (st: SourceStatement) => (st.op === '.equ' || st.op === '.set' ? st.args.slice(0, st.args.indexOf(',')).trim() : '')
  const count = new Map<string, number>()
  for (const st of statements) { const n = nameOf(st); if (n) count.set(n, (count.get(n) ?? 0) + 1) }
  if (![...count.values()].some((n) => n > 1)) return statements
  const versions = new Map<string, number>()
  const current = (name: string) => { const k = versions.get(name); return k ? `${name}$$${k}` : name }
  const update = (text: string) => replaceNames(text, '', (name) => current(name))
  return statements.map((st) => {
    const name = nameOf(st)
    if (!name) return { ...st, args: update(st.args) }
    const value = update(st.args.slice(st.args.indexOf(',')))
    if (count.get(name)! > 1) versions.set(name, versions.has(name) ? versions.get(name)! + 1 : 0)
    return { ...st, args: current(name) + value }
  })
}
