import { COND_NAMES } from './bits'
import { dspByName } from './dsp'
import { alignUp, emitData, errorAt, joinCode, parseSource, unknownInstruction, type Diagnostic, type Place, type SourceListing, type SourceStatement } from './source'
import { ALL_BASES, condIndex, encode, parseMnemonic, type Mnemonic } from './encoder'
import { regNumber, type EncodeEnv } from './operands'
import { encodeArm } from './encoder-arm'
import { AsmError, evaluate, splitOperands, type ExprEnv } from './expr'
import { LIBC_CODE, libcAddress } from './libc'
import { CODE_BASE, CODE_SIZE, RAM_BASE, RAM_SIZE, type FpuKind, type Image, type Profile } from './machine'

export type { Diagnostic }

export interface ListingEntry extends SourceListing {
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

type Section = 'text' | 'rodata' | 'data' | 'bss'
/** Where .rodata starts after the code: at a multiple of this. */
const ROM_ALIGN = 8

interface Statement extends SourceStatement {
  /** Size only grows between passes, which guarantees that layout converges. */
  size: number
  arm: boolean
  mnemonic?: Mnemonic
  operands?: string[]
}

const IGNORED = new Set(('.syntax .cpu .arch .global .globl .extern .type .size .func .endfunc .file .ident ' +
  '.eabi_attribute .weak .fnstart .fnend .cantunwind .loc .arch_extension').split(' '))

export const startsComment = (line: string, at: number) => line[at] === '@' || line.startsWith('//', at) || (line[at] === '#' && !line.slice(0, at).trim())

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
    else errors.push(errorAt(st, `Unknown FPU "${st.args}" (for example fpv4-sp-d16 or neon-vfpv4)`))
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
    else errors.push(errorAt(st, `Unknown ${st.op.slice(1)} "${st.args}" (for example cortex-m4 or cortex-a15)`))
  }
  const armCode = statements.find((st) => stateAfter(st, false))
  if (named === 'm' && armCode) errors.push(errorAt(armCode, 'Cortex-M cores only run Thumb code; use .cpu cortex-a15 for ARM instructions'))
  return named ?? (armCode ? 'a' : 'm')
}

/** Assembles all code for one state, to compare them. Statements on some lines can be left out. */
export interface Conversion { arm: boolean; without: Set<number> }

/** Instructions after which an IT block ends. */
const leaves = (st: Statement) => ['b', 'bl', 'bx', 'blx', 'tbb', 'tbh'].includes(st.mnemonic!.base) || /\bpc\b/i.test(st.args)
/** Gives conditional ARM instructions the IT blocks that they need in Thumb code. A plain b has its own condition there. */
function addIT(statements: Statement[], wasArm: Set<Statement>): Statement[] {
  const needs = (st?: Statement) => !!st?.mnemonic && wasArm.has(st) && st.mnemonic.cond !== 14 && st.mnemonic.base !== 'b'
  const out: Statement[] = []
  for (let k = 0; k < statements.length;) {
    const first = statements[k]
    if (!needs(first)) { if (!(wasArm.has(first) && /^it[te]{0,3}$/.test(first.op))) out.push(first); else if (first.labels.length) out.push({ ...first, op: '', args: '' }); k++; continue }
    const { cond } = first.mnemonic!
    const block = [first]
    while (block.length < 4 && !leaves(block.at(-1)!)) {
      const next = statements[k + block.length]
      if (!needs(next) || next.labels.length || next.mnemonic!.cond >> 1 !== cond >> 1) break
      block.push(next)
    }
    const pattern = block.slice(1).map((st) => (st.mnemonic!.cond === cond ? 't' : 'e')).join('')
    out.push({ line: first.line, note: first.note, labels: first.labels, op: `it${pattern}`, args: COND_NAMES[cond], size: 0, arm: false }, { ...first, labels: [] }, ...block.slice(1))
    k += block.length
  }
  return out
}

/** `library`: whether names that are not defined can be functions of the C library. */
export function assemble(source: string, library = true, as?: Conversion): AssembleResult {
  const errors: Diagnostic[] = []
  let statements: Statement[] = parseSource(source, errors, startsComment, { isRegister: (t) => regNumber(t) >= 0 || /^([sd]([12]?\d|3[01])|q(\d|1[0-5]))$/i.test(t), braces: true }).map((st) => ({ ...st, size: 0, arm: false }))
  const equs = new Map<string, { expr: string; st: Statement }>()
  const functions = new Set<string>()
  const defined = new Map<string, number>()

  const profile = as ? 'a' : chooseProfile(statements, errors)
  const fpu = chooseFpu(statements, profile, errors)
  const { dsp, fpv5 } = chooseExtensions(statements, profile, fpu)
  /** Which labels name ARM code, to catch calls that would need a state change. */
  const armLabels = new Map<string, boolean>()
  // Like GNU as, an ARMv7-A target starts in ARM state when the source names its CPU.
  let arm = (as ? chooseProfile(statements, []) : profile) === 'a' && statements.some((st) => st.op === '.cpu' || st.op === '.arch')

  const wasArm = new Set<Statement>()

  // Static facts that do not depend on layout.
  let pendingFunc = false
  for (const st of statements) {
    arm = stateAfter(st, arm)
    st.arm = as?.arm ?? arm
    if (arm) wasArm.add(st)
    if (as?.without.has(st.line)) st.op = st.args = ''
    for (const l of st.labels) {
      if (/^\d+$/.test(l)) continue
      armLabels.set(l, st.arm)
      if (defined.has(l)) errors.push(errorAt(st, `Label "${l}" is already defined on line ${defined.get(l)}`))
      else defined.set(l, st.line)
      if (regNumber(l) >= 0) errors.push(errorAt(st, `"${l}" is a register name and cannot be a label`))
      if (pendingFunc) { functions.add(l); pendingFunc = false }
    }
    if (st.op === '.thumb_func') pendingFunc = true
    if (st.op === '.type') {
      const [name, kind] = splitOperands(st.args)
      if (kind && /function/i.test(kind)) functions.add(name)
    }
    if (st.op === '.equ' || st.op === '.set' || st.op === '.equiv') {
      const [name, ...expr] = splitOperands(st.args)
      if (!name || !expr.length) errors.push(errorAt(st, `${st.op} needs a name and a value`))
      else equs.set(name, { expr: expr.join(','), st })
    }
    if (st.op && st.op[0] !== '.' && !/^it[te]{0,3}$/.test(st.op)) {
      const m = parseMnemonic(st.op)
      if (!m) errors.push(errorAt(st, unknownInstruction(st.op, ALL_BASES)))
      else { st.mnemonic = m; st.operands = splitOperands(st.args) }
    }
  }
  if (errors.length) return { program: null, errors }
  if (as && !as.arm) statements = addIT(statements, wasArm)

  /** The functions of the C library that the program uses. */
  const imported = new Map<string, number>()
  const importable = (name: string) => (library && !defined.has(name) && !equs.has(name) ? libcAddress(name) : undefined)

  let symbols = new Map<string, number>()
  let locals = new Map<string, number[]>()
  let poolSlots = new Map<string, number>()
  /** Where each constant is defined, since . and labels such as 1b in its expression mean that place. */
  let places = new Map<string, Place>()

  const run = (final: boolean): { changed: boolean; sections: Record<Section, number[]>; listing: ListingEntry[]; lineOf: Map<number, number> } => {
    let changed = false
    const newSymbols = new Map<string, number>()
    const newLocals = new Map<string, number[]>()
    const newSlots = new Map<string, number>()
    const newPlaces = new Map<string, Place>()
    const bytes: Record<Section, number[]> = { text: [], rodata: [], data: [], bss: [] }
    // .rodata follows the code and .bss follows .data, so their bases come from the previous pass.
    const bases: Record<Section, number> = { text: CODE_BASE, rodata: symbols.get('\0rodata') ?? CODE_BASE, data: RAM_BASE, bss: symbols.get('\0bss') ?? RAM_BASE }
    const listing: ListingEntry[] = []
    const lineOf = new Map<number, number>()
    let section: Section = 'text'
    let itConds: number[] = []
    let armState = false
    let poolId = 0
    /** Constants that wait for the next pool, with the place of the instruction that needs them. */
    let pool = new Map<string, { expr: string; from: Place }>()

    const here = () => bases[section] + bytes[section].length

    const place = (): Place => ({ at: here(), before: newLocals })
    const resolve = (name: string, thumbBit: boolean, seen: Set<string>, from: Place): number | undefined => {
      const lm = /^(\d+)([bf])$/.exec(name)
      if (lm) {
        const k = (from.before.get(lm[1])?.length ?? 0) - (lm[2] === 'b' ? 1 : 0)
        return newLocals.get(lm[1])?.[k] ?? locals.get(lm[1])?.[k]
      }
      const equ = equs.get(name)
      if (equ) {
        if (seen.has(name)) throw new AsmError(`"${name}" is defined in terms of itself`)
        const inner = new Set(seen).add(name)
        const defined = newPlaces.get(name) ?? places.get(name) ?? from
        return evaluate(equ.expr, { here: defined.at, lookup: (n) => resolve(n, thumbBit, inner, defined) })
      }
      const v = symbols.get(name)
      if (v !== undefined) return v + (thumbBit && functions.has(name) && !armLabels.get(name) ? 1 : 0)
      const imports = importable(name)
      if (imports !== undefined) {
        imported.set(name, imports)
        return imports + (thumbBit ? 1 : 0)
      }
      // Unknown on early passes only: anything nearby will do until layout settles.
      return !final && defined.has(name) ? here() + 4 : undefined
    }
    const env = (thumbBit = false, from = place()): ExprEnv => {
      const { at } = from
      return {
        here: at,
        lookup: (n) => {
          const v = resolve(n, thumbBit, new Set(), from)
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
      if (!pool.size) return
      while (here() % 4) emit(0, 1)
      for (const [key, { expr, from }] of pool) {
        newSlots.set(`${poolId}:${key}`, here())
        listing.push({ address: here(), size: 4, line: 0, kind: 'data', arm: false })
        let v = 0
        try { v = evaluate(expr, env(true, from)) } catch { /* reported at the instruction that uses it */ }
        emit(v < 0 ? v >>> 0 : v, 4)
      }
      pool = new Map()
      poolId++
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
      if (emitData(st.op, st.args, emit, (size) => env(size === 4), CODE_SIZE)) return
      switch (st.op) {
        case '.text': section = 'text'; return
        case '.data': section = 'data'; return
        case '.bss': section = 'bss'; return
        case '.section': {
          const name = args[0]?.replace(/"/g, '') ?? ''
          if (/^\.(text|init)/.test(name)) section = 'text'
          else if (/^\.rodata/.test(name)) section = 'rodata'
          else if (/^\.data/.test(name)) section = 'data'
          else if (/^\.bss/.test(name)) section = 'bss'
          else throw new AsmError(`Unknown section "${name}" (use .text, .rodata, .data or .bss)`)
          return
        }
        case '.fpu': case '.thumb_func': return
        case '.equ': case '.set': case '.equiv': if (equs.get(args[0])?.st === st) newPlaces.set(args[0], { at: here(), before: new Map(newLocals) }); return
        case '.align': case '.p2align': align(2 ** num(0, 2), args[1] ? num(1) : undefined); return
        case '.balign': align(num(0), args[1] ? num(1) : undefined); return
        case '.even': align(2); return
        case '.ltorg': case '.pool': if (section === 'text') flushPool(); return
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

    /** Calls from ARM code to the C library switch the instruction set, which a linker does for bl. */
    const callLibrary = (st: Statement, m: Mnemonic): Mnemonic => {
      const target = st.operands![0]
      if (!['b', 'bl', 'blx'].includes(m.base) || importable(target) === undefined) return m
      if (!st.arm) return m.base === 'blx' ? { ...m, base: 'bl' } : m
      if (m.base !== 'b' && m.cond === 14) return { ...m, base: 'blx' }
      throw new AsmError(`"${target}" is Thumb code in the C library, so ARM code can only call it with a plain bl ${target}`)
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
        let m = callLibrary(st, st.mnemonic!)
        // With only one state left, no call switches it.
        if (as && m.base === 'blx' && armLabels.has(st.operands![0])) m = { ...m, base: 'bl' }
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
            // Equal constants share a slot. A label such as 1b counts as the one it means here, and . is different each time.
            let key = expr.replace(/\b(\d+)([bf])\b/g, (_, n, way) => `${n}:${(newLocals.get(n)?.length ?? 0) - (way === 'b' ? 1 : 0)}`)
            if (/(^|[^\w.'])\.(?![\w.])/.test(expr)) key += `@${statements.indexOf(st)}`
            if (!pool.has(key)) pool.set(key, { expr, from: { at: here(), before: new Map(newLocals) } })
            return poolSlots.get(`${poolId}:${key}`) ?? ((here() + (st.arm ? 8 : 4)) & ~3)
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

    for (const [index, st] of statements.entries()) {
      if (st.op === '.end') break
      armState = st.arm
      const isCode = st.op !== '' && st.op[0] !== '.'
      // Data in Thumb code can end where no ARM instruction can start.
      if (as?.arm && section === 'text' && here() % 4 && /^[^.]/.test(statements.slice(index).find((x) => x.op)?.op ?? '')) while (here() % 4) emit(0, 1)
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
        if (final) errors.push(errorAt(st, e.message))
        // Keep later addresses sensible while layout is still settling.
        if (isCode && section === 'text') { st.size ||= st.arm ? 4 : 2; for (let k = 0; k < st.size; k++) emit(0, 1) }
      }
      if (!isCode && before === section && (section === 'text' || section === 'rodata') && listing.length === listed && here() > start) {
        listing.push({ address: start, size: here() - start, line: st.line, kind: 'data', arm: false })
      }
    }
    if (final && itConds.length) errors.push({ line: statements.at(-1)?.line ?? 1, message: 'IT block is not complete at the end of the program' })
    section = 'text'
    flushPool()
    newSymbols.set('\0rodata', CODE_BASE + alignUp(bytes.text.length, ROM_ALIGN))
    newSymbols.set('\0bss', RAM_BASE + ((bytes.data.length + 7) & ~7))

    const same = (a: Map<string, unknown>, b: Map<string, unknown>) => a.size === b.size && [...a].every(([k, v]) => String(b.get(k)) === String(v))
    if (!same(symbols, newSymbols) || !same(locals, newLocals) || !same(poolSlots, newSlots) || [...newPlaces].some(([k, p]) => places.get(k)?.at !== p.at)) changed = true
    symbols = newSymbols
    locals = newLocals
    poolSlots = newSlots
    places = newPlaces
    return { changed, sections: bytes, listing, lineOf }
  }

  for (let pass = 0; pass < 50 && run(false).changed; pass++);
  const result = run(true)
  const { text, rodata, data, bss } = result.sections
  if (!text.length && !errors.length) errors.push({ line: 1, message: 'The program has no instructions' })
  const code = joinCode(text, rodata, ROM_ALIGN)
  if (code.length > CODE_SIZE) errors.push({ line: 1, message: 'Code does not fit in 128 KB' })
  if (imported.size && CODE_BASE + code.length > LIBC_CODE) errors.push({ line: 1, message: 'Code does not fit in 64 KB, which is the space left next to the C library' })
  const ramUsed = ((data.length + 7) & ~7) + bss.length
  if (ramUsed > RAM_SIZE) errors.push({ line: 1, message: 'Data does not fit in 64 KB of RAM' })
  if (errors.length) return { program: null, errors: errors.sort((a, b) => a.line - b.line) }

  symbols.delete('\0rodata')
  symbols.delete('\0bss')
  const entryName = ['_start', 'main'].find((n) => symbols.has(n))
  const entry = entryName ? symbols.get(entryName)! : CODE_BASE
  const entryThumb = !(entryName ? armLabels.get(entryName) : statements.find((st) => st.mnemonic)?.arm)
  return {
    program: { code: Uint8Array.from(code), data: Uint8Array.from([...data]), entry, profile, fpu, dsp, fpv5, entryThumb, libc: imported.size > 0, symbols: new Map([...symbols, ...imported]), listing: result.listing.sort((a, b) => a.address - b.address), lineOf: result.lineOf },
    errors: [],
  }
}

