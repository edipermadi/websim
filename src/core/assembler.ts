import { COND_NAMES } from './bits'
import { doubleBits, singleBits } from './vfp'
import { dspByName } from './dsp'
import { ALL_BASES, condIndex, encode, parseMnemonic, type Mnemonic } from './encoder'
import { regNumber, type EncodeEnv } from './operands'
import { encodeArm } from './encoder-arm'
import { AsmError, evaluate, parseString, splitOperands, type ExprEnv } from './expr'
import { CODE_BASE, CODE_SIZE, RAM_BASE, RAM_SIZE, type FpuKind, type Image, type Profile } from './machine'

export interface Diagnostic { line: number; message: string }

export interface ListingEntry {
  address: number
  size: number
  line: number
  kind: 'code' | 'data'
  /** Encoded for ARM state rather than Thumb. */
  arm: boolean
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
  arm: boolean
  mnemonic?: Mnemonic
  operands?: string[]
}

const IGNORED = new Set(('.syntax .cpu .arch .global .globl .extern .type .size .func .endfunc .file .ident ' +
  '.eabi_attribute .weak .fnstart .fnend .cantunwind .loc .arch_extension').split(' '))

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
      out.push({ line, labels, op: om ? om[1].toLowerCase() : '', args: om ? om[2].trim() : '', size: 0, arm: false })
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

function parseReal(text: string): number {
  const t = text.replace(/^([+-]?)0[efdr](?=[+-]?[\d.])/i, '$1')
  const m = /^([+-]?)(inf(?:inity)?|nan)$/i.exec(t)
  if (m) return /nan/i.test(m[2]) ? NaN : m[1] === '-' ? -Infinity : Infinity
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) throw new AsmError(`"${text}" is not a decimal number`)
  return Number(t)
}

/** From `.fpu` if present, else what the named CPU usually has, else whatever the code needs. */
function chooseFpu(statements: Statement[], profile: Profile, errors: Diagnostic[]): FpuKind {
  let kind: FpuKind | null = null
  for (const st of statements) {
    if (st.op !== '.fpu') continue
    const name = st.args.toLowerCase()
    if (/^(fpv\d-sp-d16|vfpv\dxd(-d16)?(-fp16)?)$/.test(name)) kind = 'sp'
    else if (/^(neon|crypto)/.test(name)) kind = 'neon'
    else if (/^(fpv5-d16|vfp|fp-armv8)/.test(name)) kind = 'dp'
    else if (/^soft/.test(name)) kind = 'none'
    else errors.push({ line: st.line, message: `Unknown FPU "${st.args}" (for example fpv4-sp-d16 or neon-vfpv4)` })
  }
  if (kind === 'neon' && profile === 'm') return 'dp'
  if (kind) return kind
  if (profile === 'a') return 'neon'
  const cpu = statements.findLast((st) => st.op === '.cpu' || st.op === '.arch')?.args.toLowerCase()
  if (cpu) return /m7|m55|m85/.test(cpu) ? 'dp' : /m4|m33|m35|armv7e-m|armv8-m\.main/.test(cpu) ? 'sp' : 'none'
  return statements.some((st) => /^v[a-z]/.test(st.op)) ? 'sp' : 'none'
}

/** Without a named CPU, the DSP instructions are available if the program uses them. */
function chooseExtensions(statements: Statement[], profile: Profile, fpu: FpuKind): { dsp: boolean; fpv5: boolean } {
  if (profile === 'a') return { dsp: true, fpv5: false }
  const last = (op: RegExp) => statements.findLast((st) => op.test(st.op))?.args.toLowerCase()
  const cpu = last(/^\.(cpu|arch)$/)
  const unit = last(/^\.fpu$/)
  const dsp = cpu ? /m4|m7|m33|m35|m55|m85|armv7e-m|armv8/.test(cpu) : fpu !== 'none' || statements.some((st) => dspByName.has(parseMnemonic(st.op)?.base ?? '') || /apsr_(nzcvq)?g\b/i.test(st.args))
  return { dsp, fpv5: fpu !== 'none' && (unit ? /^fpv5/.test(unit) : fpu === 'dp') }
}

function stateAfter(st: Statement, arm: boolean): boolean {
  if (st.op === '.arm') return true
  if (st.op === '.thumb' || st.op === '.thumb_func') return false
  return st.op === '.code' ? st.args.trim() === '32' : arm
}

/** Cortex-M unless the source names an A-profile CPU or contains ARM-state code. */
function chooseProfile(statements: Statement[], errors: Diagnostic[]): Profile {
  let named: Profile | null = null
  for (const st of statements) {
    if (st.op !== '.cpu' && st.op !== '.arch') continue
    const name = st.args.toLowerCase()
    if (/^(cortex-m|armv[678]e?s?-?m)/.test(name)) named = 'm'
    else if (/^(cortex-a|cortex-r|arm\d|armv\d)/.test(name)) named = 'a'
    else errors.push({ line: st.line, message: `Unknown ${st.op.slice(1)} "${st.args}" (for example cortex-m4 or cortex-a15)` })
  }
  const armCode = statements.find((st) => stateAfter(st, false))
  if (named === 'm' && armCode) errors.push({ line: armCode.line, message: 'Cortex-M cores only run Thumb code; use .cpu cortex-a15 for ARM instructions' })
  return named ?? (armCode ? 'a' : 'm')
}

export function assemble(source: string): AssembleResult {
  const errors: Diagnostic[] = []
  const statements = parseSource(source, errors)
  const equs = new Map<string, { expr: string; line: number }>()
  const functions = new Set<string>()
  const defined = new Map<string, number>()

  const profile = chooseProfile(statements, errors)
  const fpu = chooseFpu(statements, profile, errors)
  const { dsp, fpv5 } = chooseExtensions(statements, profile, fpu)
  /** Which labels name ARM code, to catch calls that would need a state change. */
  const armLabels = new Map<string, boolean>()
  // Like GNU as, an ARMv7-A target starts in ARM state when the source names its CPU.
  let arm = profile === 'a' && statements.some((st) => st.op === '.cpu' || st.op === '.arch')

  // Static facts that do not depend on layout.
  let pendingFunc = false
  for (const st of statements) {
    arm = stateAfter(st, arm)
    st.arm = arm
    for (const l of st.labels) {
      if (/^\d+$/.test(l)) continue
      armLabels.set(l, arm)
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
    let armState = false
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
      if (v !== undefined) return v + (thumbBit && functions.has(name) && !armLabels.get(name) ? 1 : 0)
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
          listing.push({ address: here(), size, line: 0, kind: armState && size === 2 ? 'data' : 'code', arm: armState })
          emit(armState ? (size === 2 ? 0 : 0xe320f000) : size === 2 ? 0xbf00 : 0x8000f3af, size)
        } else emit(fill ?? 0, 1)
      }
    }
    const flushPool = () => {
      if (!pool.length) return
      while (here() % 4) emit(0, 1)
      for (const expr of pool) {
        newSlots.set(`${poolId}:${expr}`, here())
        listing.push({ address: here(), size: 4, line: 0, kind: 'data', arm: false })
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
        case '.fpu': case '.thumb_func': case '.equ': case '.set': case '.equiv': return
        case '.word': case '.long': case '.int': case '.4byte': data(st, 4); return
        case '.hword': case '.short': case '.half': case '.2byte': data(st, 2); return
        case '.byte': data(st, 1); return
        case '.float': case '.single': case '.double':
          if (!args.length) throw new AsmError(`${st.op} needs at least one value`)
          for (const a of args) {
            const v = parseReal(a)
            if (st.op === '.double') { const b = doubleBits(v); emit(Number(b & 0xffffffffn), 4); emit(Number(b >> 32n), 4) }
            else emit(Number(singleBits(v)), 4)
          }
          return
        case '.ascii': for (const a of args) for (const b of parseString(a)) emit(b, 1); return
        case '.asciz': case '.string': for (const a of args) { for (const b of parseString(a)) emit(b, 1); emit(0, 1) } return
        case '.space': case '.skip': case '.zero': fill(num(0), num(1, 0)); return
        case '.fill': { const size = num(1, 1); if (size < 1 || size > 4) throw new AsmError('.fill size must be 1 to 4'); fill(num(0), num(2, 0), size); return }
        case '.align': case '.p2align': align(2 ** num(0, 2), args[1] ? num(1) : undefined); return
        case '.balign': align(num(0), args[1] ? num(1) : undefined); return
        case '.even': align(2); return
        case '.ltorg': case '.pool': flushPool(); return
        case '.arm': if (section === 'text') while (here() % 4) emit(0, 1); return
        case '.thumb': return
        case '.code': if (args[0] === '32' && section === 'text') while (here() % 4) emit(0, 1); return
        default:
          if (!IGNORED.has(st.op)) throw new AsmError(`Unknown directive "${st.op}"`)
      }
    }

    /** bl and b keep the instruction set, blx to a label switches it. */
    const checkState = (st: Statement, m: Mnemonic) => {
      const target = st.operands![0]
      const to = armLabels.get(target)
      if (to === undefined || !['b', 'bl', 'blx'].includes(m.base) || equs.has(target)) return
      const names = to ? 'ARM' : 'Thumb'
      if (m.base === 'blx') {
        if (to === st.arm) throw new AsmError(`"${target}" is already ${names} code; use bl, because blx to a label switches instruction set`)
      } else if (to !== st.arm) {
        throw new AsmError(`"${target}" is ${names} code; use ${m.base === 'bl' ? `blx ${target}` : `ldr rX, =${target} and bx rX`} to switch instruction set`)
      }
    }

    const instruction = (st: Statement): void => {
      if (section !== 'text') throw new AsmError('Instructions must be in the .text section')
      if (st.arm && here() % 4) throw new AsmError('ARM instruction is not word aligned; add .align after the data above')
      if (here() % 2) throw new AsmError('Instruction is not halfword aligned; add .align after the data above')
      let halves: number[]
      const itm = /^i(t[te]{0,3})$/.exec(st.op)
      if (itm) {
        if (itConds.length) throw new AsmError('IT blocks cannot be nested')
        const cond = condIndex(st.args.toLowerCase())
        // ARM instructions carry their own condition, so IT emits nothing there.
        if (st.arm && cond >= 0) return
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
        checkState(st, m)
        if (inIT) {
          const want = itConds.shift()!
          if (m.cond !== want) throw new AsmError(`This slot of the IT block needs the condition "${COND_NAMES[want]}"`)
          if (itConds.length && (['b', 'bl', 'bx', 'blx', 'tbb', 'tbh'].includes(m.base) || (m.base === 'pop' && /\bpc\b/i.test(st.args)))) {
            throw new AsmError('A branch must be the last instruction in an IT block')
          }
        } else if (!st.arm && m.cond !== 14 && m.base !== 'b') {
          throw new AsmError(`"${st.op}" is conditional and needs an IT block, for example "it ${COND_NAMES[m.cond]}" on the line before`)
        }
        const encodeEnv: EncodeEnv = {
          ...env(),
          inIT,
          profile,
          fpu,
          dsp,
          fpv5,
          literal: (expr) => {
            evaluate(expr, env(true))
            if (!pool.includes(expr)) pool.push(expr)
            return poolSlots.get(`${poolId}:${expr}`) ?? ((here() + (st.arm ? 8 : 4)) & ~3)
          },
        }
        halves = st.arm ? encodeArm(m, st.operands!, encodeEnv) : encode(m, st.operands!, encodeEnv, st.size === 4)
      }
      const size = halves.length * 2
      if (size > st.size) { st.size = size; changed = true }
      listing.push({ address: here(), size, line: st.line, kind: 'code', arm: st.arm })
      lineOf.set(here(), st.line)
      for (const h of halves) emit(h, 2)
    }

    for (const st of statements) {
      if (st.op === '.end') break
      armState = st.arm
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
        if (isCode && section === 'text') { st.size ||= st.arm ? 4 : 2; for (let k = 0; k < st.size; k++) emit(0, 1) }
      }
      if (!isCode && before === 'text' && section === 'text' && listing.length === listed && here() > start) {
        listing.push({ address: start, size: here() - start, line: st.line, kind: 'data', arm: false })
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
  const entryName = ['_start', 'main'].find((n) => symbols.has(n))
  const entry = entryName ? symbols.get(entryName)! : CODE_BASE
  const entryThumb = !(entryName ? armLabels.get(entryName) : statements.find((st) => st.mnemonic)?.arm)
  return {
    program: { code: Uint8Array.from(text), data: Uint8Array.from([...data]), entry, profile, fpu, dsp, fpv5, entryThumb, symbols, listing: result.listing, lineOf: result.lineOf },
    errors: [],
  }
}

