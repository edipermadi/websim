import { AsmError, evaluate, parseString, splitOperands, type ExprEnv } from './expr'
import { expand, type Dialect, type Part } from './macros'
import { doubleBits, halfBits, singleBits } from './vfp'

/** The parts of an assembler that do not depend on the architecture. */

export interface Diagnostic { line: number; message: string }

export interface SourceStatement {
  line: number
  labels: string[]
  op: string
  args: string
  /** Added to errors: where in a macro the statement is written. */
  note?: string
}

export const errorAt = (st: SourceStatement, message: string): Diagnostic => ({ line: st.line, message: message + (st.note ?? '') })

/** A point in the program: its address, and the numeric labels before it. */
export interface Place { at: number; before: Map<string, number[]> }

export interface SourceListing {
  address: number
  size: number
  line: number
  kind: 'code' | 'data'
}

/** Removes comments while keeping line structure, splits on `;`, and expands macros. */
export function parseSource(source: string, errors: Diagnostic[], startsComment: (line: string, at: number) => boolean, dialect: Dialect): SourceStatement[] {
  const out: Part[] = []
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
      // The number of a macro call, not a comment.
      if (raw.startsWith('\\@', i)) { text += '\\@'; i++; continue }
      if (startsComment(raw, i)) break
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
    for (const part of parts) if (part.trim()) out.push({ line, text: part.trim() })
  })
  if (block) errors.push({ line: source.split('\n').length, message: 'Unterminated /* comment' })
  return expand(out, errors, dialect)
}

export const alignUp = (n: number, to: number) => Math.ceil(n / to) * to
/** The contents of code memory: the instructions, then .rodata. */
export const joinCode = (text: number[], rodata: number[], align: number): number[] => (rodata.length ? [...text, ...new Array<number>(alignUp(text.length, align) - text.length).fill(0), ...rodata] : text)

export function unknownInstruction(name: string, known: Iterable<string>): string {
  const near = [...known].find((b) => Math.abs(b.length - name.length) <= 1 && distance(b, name) === 1)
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

/** Emits the data of directives such as .word. Returns false for any other directive. */
export function emitData(op: string, text: string, emit: (value: number, size: number) => void, envFor: (size: number) => ExprEnv, limit: number): boolean {
  const args = splitOperands(text)
  const num = (k: number, dflt?: number): number => {
    if (args[k] === undefined || args[k] === '') {
      if (dflt === undefined) throw new AsmError(`${op} needs ${k + 1} argument${k ? 's' : ''}`)
      return dflt
    }
    return evaluate(args[k], envFor(0))
  }
  const fill = (n: number, v: number, size = 1) => {
    if (n < 0 || n * size > limit) throw new AsmError(`Size ${n * size} is out of range`)
    for (let k = 0; k < n; k++) emit(v, size)
  }
  const integers = (size: number) => {
    if (!args.length) throw new AsmError(`${op} needs at least one value`)
    const e = envFor(size)
    const values = args.map((p) => evaluate(p, e))
    for (const v of values) {
      if (v >= 2 ** (8 * size) || v < -(2 ** (8 * size - 1))) throw new AsmError(`Value ${v} does not fit in ${size} byte${size > 1 ? 's' : ''}`)
      emit(v < 0 ? v + 2 ** (8 * size) : v, size)
    }
  }
  switch (op) {
    case '.word': case '.long': case '.int': case '.4byte': integers(4); return true
    case '.hword': case '.short': case '.half': case '.2byte': integers(2); return true
    case '.byte': integers(1); return true
    case '.float16': case '.float': case '.single': case '.double':
      if (!args.length) throw new AsmError(`${op} needs at least one value`)
      for (const a of args) {
        const v = parseReal(a)
        if (op === '.double') { const b = doubleBits(v); emit(Number(b & 0xffffffffn), 4); emit(Number(b >> 32n), 4) }
        else if (op === '.float16') {
          if (Number.isFinite(v) && Math.abs(v) >= 65520) throw new AsmError(`Value ${a} does not fit in half precision, whose largest number is 65504`)
          emit(Number(halfBits(v)), 2)
        }
        else emit(Number(singleBits(v)), 4)
      }
      return true
    case '.ascii': for (const a of args) for (const b of parseString(a)) emit(b, 1); return true
    case '.asciz': case '.string': for (const a of args) { for (const b of parseString(a)) emit(b, 1); emit(0, 1) } return true
    case '.space': case '.skip': case '.zero': fill(num(0), num(1, 0)); return true
    case '.fill': { const size = num(1, 1); if (size < 1 || size > 4) throw new AsmError('.fill size must be 1 to 4'); fill(num(0), num(2, 0), size); return true }
    default: return false
  }
}
