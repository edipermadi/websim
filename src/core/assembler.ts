import { COND_NAMES } from './bits'
import { ALL_BASES, condIndex, encode, parseMnemonic, regNumber, type Mnemonic } from './encoder'
import { AsmError, evaluate, parseString, splitOperands, type ExprEnv } from './expr'
import { CODE_BASE, CODE_SIZE, RAM_BASE, RAM_SIZE, type Image } from './machine'

export interface Diagnostic { line: number; message: string }

export interface ListingEntry {
  address: number
  size: number
  line: number
  kind: 'code' | 'data'
}

export interface Program extends Image {
  symbols: Map<string, number>
  /** Everything emitted into .text, in address order. */
  listing: ListingEntry[]
  /** 1-based source line for each instruction address. */
  lineOf: Map<number, number>
}

export interface AssembleResult {
  program: Program | null
  errors: Diagnostic[]
}

type Section = 'text' | 'data' | 'bss'

interface Statement {
  line: number
  labels: string[]
  op: string
  args: string
  /** Size only grows between passes, which guarantees that layout converges. */
  size: number
  mnemonic?: Mnemonic
  operands?: string[]
}

const IGNORED = new Set(('.syntax .cpu .arch .thumb .global .globl .extern .type .size .func .endfunc .file .ident .fpu ' +
  '.eabi_attribute .code .weak .fnstart .fnend .cantunwind .loc .arch_extension').split(' '))

/** Removes comments while keeping line structure, and splits on `;`. */
function parseSource(source: string, errors: Diagnostic[]): Statement[] {
  const out: Statement[] = []
  let block = false
  source.split(/\r?\n/).forEach((raw, idx) => {
    const line = idx + 1
    let text = ''
    const parts: string[] = []
    for (let i = 0; i < raw.length; i++) {
      if (block) {
        if (raw.startsWith('*/', i)) { block = false; i++ }
        continue
      }
      const ch = raw[i]
      if (raw.startsWith('/*', i)) { block = true; i++; text += ' '; continue }
      if (ch === '@' || raw.startsWith('//', i) || (ch === '#' && !raw.slice(0, i).trim())) break
      if (ch === ';') { parts.push(text); text = ''; continue }
      if (ch === '"') {
        let j = i + 1
        while (j < raw.length && raw[j] !== '"') j += raw[j] === '\\' ? 2 : 1
        text += raw.slice(i, j + 1)
        i = j
        continue
      }
      if (ch === "'" && i + 1 < raw.length) {
        const len = raw[i + 1] === '\\' ? 3 : 2
        text += raw.slice(i, i + len)
        i += len - 1
        continue
      }
      text += ch
    }
    parts.push(text)
    for (const part of parts) {
      let rest = part.trim()
      const labels: string[] = []
      for (let m; (m = /^([A-Za-z_.$][\w.$]*|\d+)\s*:\s*/.exec(rest)); rest = rest.slice(m[0].length)) labels.push(m[1])
      const eq = /^([A-Za-z_.$][\w.$]*)\s*=\s*(.+)$/.exec(rest)
      if (eq) rest = `.set ${eq[1]}, ${eq[2]}`
      const om = /^(\S+)\s*(.*)$/s.exec(rest)
      if (!labels.length && !om) continue
      out.push({ line, labels, op: om ? om[1].toLowerCase() : '', args: om ? om[2].trim() : '', size: 0 })
    }
  })
  if (block) errors.push({ line: source.split('\n').length, message: 'Unterminated /* comment' })
  return out
}

function unknownInstruction(name: string): string {
  const near = ALL_BASES.find((b) => Math.abs(b.length - name.length) <= 1 && distance(b, name) === 1)
  return `Unknown instruction "${name}"${near ? `. Did you mean "${near}"?` : ''}`
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

export function assemble(source: string): AssembleResult {
  const errors: Diagnostic[] = []
  const statements = parseSource(source, errors)
  const equs = new Map<string, { expr: string; line: number }>()
  const functions = new Set<string>()
  const defined = new Map<string, number>()

  // Static facts that do not depend on layout.
  let pendingFunc = false
  for (const st of statements) {
    for (const l of st.labels) {
      if (/^\d+$/.test(l)) continue
      if (defined.has(l)) errors.push({ line: st.line, message: `Label "${l}" is already defined on line ${defined.get(l)}` })
      else defined.set(l, st.line)
      if (regNumber(l) >= 0) errors.push({ line: st.line, message: `"${l}" is a register name and cannot be a label` })
      if (pendingFunc) { functions.add(l); pendingFunc = false }
    }
    if (st.op === '.thumb_func') pendingFunc = true
    if (st.op === '.type') {
      const [name, kind] = splitOperands(st.args)
      if (kind && /function/i.test(kind)) functions.add(name)
    }
    if (st.op === '.equ' || st.op === '.set' || st.op === '.equiv') {
      const [name, ...expr] = splitOperands(st.args)
      if (!name || !expr.length) errors.push({ line: st.line, message: `${st.op} needs a name and a value` })
      else equs.set(name, { expr: expr.join(','), line: st.line })
    }
    if (st.op && st.op[0] !== '.' && !/^it[te]{0,3}$/.test(st.op)) {
      const m = parseMnemonic(st.op)
      if (!m) errors.push({ line: st.line, message: unknownInstruction(st.op) })
      else { st.mnemonic = m; st.operands = splitOperands(st.args) }
    }
  }
  if (errors.length) return { program: null, errors }

  let symbols = new Map<string, number>()
  let locals = new Map<string, number[]>()
  let poolSlots = new Map<string, number>()

  const run = (final: boolean): { changed: boolean; sections: Record<Section, number[]>; listing: ListingEntry[]; lineOf: Map<number, number> } => {
    let changed = false
    const newSymbols = new Map<string, number>()
    const newLocals = new Map<string, number[]>()
    const newSlots = new Map<string, number>()
    const bytes: Record<Section, number[]> = { text: [], data: [], bss: [] }
    // .bss follows .data, so its base comes from the previous pass.
    const bssBase = symbols.get('\0bss') ?? RAM_BASE
    const listing: ListingEntry[] = []
    const lineOf = new Map<number, number>()
    let section: Section = 'text'
    let itConds: number[] = []
    let poolId = 0
    let pool: string[] = []

    const base = (s: Section) => (s === 'text' ? CODE_BASE : s === 'data' ? RAM_BASE : bssBase)
    const here = () => base(section) + bytes[section].length

    const resolve = (name: string, thumbBit: boolean, seen: Set<string>): number | undefined => {
      const lm = /^(\d+)([bf])$/.exec(name)
      if (lm) {
        const list = locals.get(lm[1]) ?? []
        const at = (newLocals.get(lm[1]) ?? []).length
        return lm[2] === 'b' ? (newLocals.get(lm[1]) ?? [])[at - 1] : list[at]
      }
      const equ = equs.get(name)
      if (equ) {
        if (seen.has(name)) throw new AsmError(`"${name}" is defined in terms of itself`)
        const inner = new Set(seen).add(name)
        return evaluate(equ.expr, { here: here(), lookup: (n) => resolve(n, thumbBit, inner) })
      }
      const v = symbols.get(name)
      if (v !== undefined) return v + (thumbBit && functions.has(name) ? 1 : 0)
      // Unknown on early passes only: anything nearby will do until layout settles.
      return !final && defined.has(name) ? here() + 4 : undefined
    }
    const env = (thumbBit = false): ExprEnv => {
      const at = here()
      return {
        here: at,
        lookup: (n) => {
          const v = resolve(n, thumbBit, new Set())
          return v === undefined && !final && /^\d+[bf]$/.test(n) ? at + 4 : v
        },
      }
    }

    const emit = (value: number, size: number) => { for (let k = 0; k < size; k++) bytes[section].push(Math.floor(value / 2 ** (8 * k)) & 0xff) }
    const align = (n: number, fill?: number) => {
      if (!Number.isInteger(n) || n < 1 || n > 4096 || n & (n - 1)) throw new AsmError('Alignment must be a power of two up to 4096')
      while (here() % n) {
        // Pad code with nops, as GNU as does, so that falling through is harmless.
        if (section === 'text' && fill === undefined && here() % 2 === 0 && here() % n <= n - 2) {
          const size = here() % 4 ? 2 : 4
          listing.push({ address: here(), size, line: 0, kind: 'code' })
          emit(size === 2 ? 0xbf00 : 0x8000f3af, size)
        } else emit(fill ?? 0, 1)
      }
    }
    const flushPool = () => {
      if (!pool.length) return
      while (here() % 4) emit(0, 1)
      for (const expr of pool) {
        newSlots.set(`${poolId}:${expr}`, here())
        listing.push({ address: here(), size: 4, line: 0, kind: 'data' })
        let v = 0
        try { v = evaluate(expr, env(true)) } catch { /* reported at the instruction that uses it */ }
        emit(v < 0 ? v >>> 0 : v, 4)
      }
      pool = []
      poolId++
    }

    const data = (st: Statement, size: number) => {
      const parts = splitOperands(st.args)
      if (!parts.length) throw new AsmError(`${st.op} needs at least one value`)
      const e = env(size === 4)
      const values = parts.map((p) => evaluate(p, e))
      for (const v of values) {
        if (v >= 2 ** (8 * size) || v < -(2 ** (8 * size - 1))) throw new AsmError(`Value ${v} does not fit in ${size} byte${size > 1 ? 's' : ''}`)
        emit(v < 0 ? v + 2 ** (8 * size) : v, size)
      }
    }

    const directive = (st: Statement): void => {
      const args = splitOperands(st.args)
      const num = (k: number, dflt?: number): number => {
        if (args[k] === undefined || args[k] === '') {
          if (dflt === undefined) throw new AsmError(`${st.op} needs ${k + 1} argument${k ? 's' : ''}`)
          return dflt
        }
        return evaluate(args[k], env())
      }
      const fill = (n: number, v: number, size = 1) => {
        if (n < 0 || n * size > CODE_SIZE) throw new AsmError(`Size ${n * size} is out of range`)
        for (let k = 0; k < n; k++) emit(v, size)
      }
      switch (st.op) {
        case '.text': section = 'text'; return
        case '.data': section = 'data'; return
        case '.bss': section = 'bss'; return
        case '.section': {
          const name = args[0]?.replace(/"/g, '') ?? ''
          if (/^\.(text|rodata|init)/.test(name)) section = 'text'
          else if (/^\.data/.test(name)) section = 'data'
          else if (/^\.bss/.test(name)) section = 'bss'
          else throw new AsmError(`Unknown section "${name}" (use .text, .rodata, .data or .bss)`)
          return
        }
        case '.thumb_func': case '.equ': case '.set': case '.equiv': return
        case '.word': case '.long': case '.int': case '.4byte': data(st, 4); return
        case '.hword': case '.short': case '.half': case '.2byte': data(st, 2); return
        case '.byte': data(st, 1); return
        case '.ascii': for (const a of args) for (const b of parseString(a)) emit(b, 1); return
        case '.asciz': case '.string': for (const a of args) { for (const b of parseString(a)) emit(b, 1); emit(0, 1) } return
        case '.space': case '.skip': case '.zero': fill(num(0), num(1, 0)); return
        case '.fill': { const size = num(1, 1); if (size < 1 || size > 4) throw new AsmError('.fill size must be 1 to 4'); fill(num(0), num(2, 0), size); return }
        case '.align': case '.p2align': align(2 ** num(0, 2), args[1] ? num(1) : undefined); return
        case '.balign': align(num(0), args[1] ? num(1) : undefined); return
        case '.even': align(2); return
        case '.ltorg': case '.pool': flushPool(); return
        case '.arm': throw new AsmError('Cortex-M cores only run Thumb code; .arm is not available')
        default:
          if (!IGNORED.has(st.op)) throw new AsmError(`Unknown directive "${st.op}"`)
      }
    }

    const instruction = (st: Statement): void => {
      if (section !== 'text') throw new AsmError('Instructions must be in the .text section')
      if (here() % 2) throw new AsmError('Instruction is not halfword aligned; add .align after the data above')
      let halves: number[]
      const itm = /^i(t[te]{0,3})$/.exec(st.op)
      if (itm) {
        if (itConds.length) throw new AsmError('IT blocks cannot be nested')
        const cond = condIndex(st.args.toLowerCase())
        if (cond < 0) throw new AsmError(`Expected a condition such as eq or gt, got "${st.args}"`)
        const pattern = itm[1]
        if (cond === 14 && pattern.includes('e')) throw new AsmError('An "al" IT block cannot have an else slot')
        itConds = [...pattern].map((c) => (c === 't' ? cond : cond ^ 1))
        let mask = 0
        for (let k = 1; k < pattern.length; k++) mask |= (pattern[k] === 't' ? cond & 1 : (cond & 1) ^ 1) << (4 - k)
        halves = [0xbf00 | (cond << 4) | mask | (1 << (4 - pattern.length))]
      } else {
        const m = st.mnemonic!
        const inIT = itConds.length > 0
        if (inIT) {
          const want = itConds.shift()!
          if (m.cond !== want) throw new AsmError(`This slot of the IT block needs the condition "${COND_NAMES[want]}"`)
          if (itConds.length && (['b', 'bl', 'bx', 'blx', 'tbb', 'tbh'].includes(m.base) || (m.base === 'pop' && /\bpc\b/i.test(st.args)))) {
            throw new AsmError('A branch must be the last instruction in an IT block')
          }
        } else if (m.cond !== 14 && m.base !== 'b') {
          throw new AsmError(`"${st.op}" is conditional and needs an IT block, for example "it ${COND_NAMES[m.cond]}" on the line before`)
        }
        halves = encode(m, st.operands!, {
          ...env(),
          inIT,
          literal: (expr) => {
            evaluate(expr, env(true))
            if (!pool.includes(expr)) pool.push(expr)
            return poolSlots.get(`${poolId}:${expr}`) ?? ((here() + 4) & ~3)
          },
        }, st.size === 4)
      }
      const size = halves.length * 2
      if (size > st.size) { st.size = size; changed = true }
      listing.push({ address: here(), size, line: st.line, kind: 'code' })
      lineOf.set(here(), st.line)
      for (const h of halves) emit(h, 2)
    }

    for (const st of statements) {
      if (st.op === '.end') break
      const isCode = st.op !== '' && st.op[0] !== '.'
      for (const l of st.labels) {
        if (/^\d+$/.test(l)) newLocals.set(l, [...(newLocals.get(l) ?? []), here()])
        else newSymbols.set(l, here())
      }
      if (!st.op) continue
      const start = here()
      const before = section as Section
      const listed = listing.length
      try {
        if (isCode) instruction(st)
        else {
          if (itConds.length && !IGNORED.has(st.op)) throw new AsmError('IT block is not complete')
          directive(st)
        }
      } catch (e) {
        if (!(e instanceof AsmError)) throw e
        if (final) errors.push({ line: st.line, message: e.message })
        // Keep later addresses sensible while layout is still settling.
        if (isCode && section === 'text') { st.size ||= 2; for (let k = 0; k < st.size; k++) emit(0, 1) }
      }
      if (!isCode && before === 'text' && section === 'text' && listing.length === listed && here() > start) {
        listing.push({ address: start, size: here() - start, line: st.line, kind: 'data' })
      }
    }
    if (final && itConds.length) errors.push({ line: statements.at(-1)?.line ?? 1, message: 'IT block is not complete at the end of the program' })
    section = 'text'
    flushPool()
    newSymbols.set('\0bss', RAM_BASE + ((bytes.data.length + 7) & ~7))

    const same = (a: Map<string, unknown>, b: Map<string, unknown>) => a.size === b.size && [...a].every(([k, v]) => String(b.get(k)) === String(v))
    if (!same(symbols, newSymbols) || !same(locals, newLocals) || !same(poolSlots, newSlots)) changed = true
    symbols = newSymbols
    locals = newLocals
    poolSlots = newSlots
    return { changed, sections: bytes, listing, lineOf }
  }

  for (let pass = 0; pass < 50 && run(false).changed; pass++);
  const result = run(true)
  const { text, data, bss } = result.sections
  if (!text.length && !errors.length) errors.push({ line: 1, message: 'The program has no instructions' })
  if (text.length > CODE_SIZE) errors.push({ line: 1, message: 'Code does not fit in 128 KB' })
  const ramUsed = ((data.length + 7) & ~7) + bss.length
  if (ramUsed > RAM_SIZE) errors.push({ line: 1, message: 'Data does not fit in 64 KB of RAM' })
  if (errors.length) return { program: null, errors: errors.sort((a, b) => a.line - b.line) }

  symbols.delete('\0bss')
  const entry = symbols.get('_start') ?? symbols.get('main') ?? CODE_BASE
  return {
    program: { code: Uint8Array.from(text), data: Uint8Array.from([...data]), entry, symbols, listing: result.listing, lineOf: result.lineOf },
    errors: [],
  }
}

