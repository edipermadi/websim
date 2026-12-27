export class AsmError extends Error {}

export interface ExprEnv {
  /** Value of a symbol; undefined when it is unknown. */
  lookup(name: string): number | bigint | undefined
  /** Address of the current statement, the value of `.`. */
  here: number
}

const ESCAPES: Record<string, number> = { n: 10, t: 9, r: 13, b: 8, f: 12, '0': 0, '\\': 92, "'": 39, '"': 34 }
const TOKEN = /\s*(0[xX][0-9a-fA-F]+|0[bB][01]+(?![\w])|\d+[bf](?![\w])|\d+|'(?:\\.|[^\\])'?|[A-Za-z_.$][\w.$]*|<<|>>|&&|\|\||[=!<>]=|<>|[-+*/%&|^~()!<>])/y

/** Lowest precedence first. This is the order of GNU as, which differs from C. */
const LEVELS: string[][] = [['||'], ['&&'], ['==', '!=', '<>', '<', '<=', '>', '>='], ['+', '-'], ['|', '^', '&'], ['*', '/', '%', '<<', '>>']]

/** Evaluates an integer expression for a 32-bit CPU. Unknown symbols are reported as errors. */
export function evaluate(text: string, env: ExprEnv): number {
  const { value: v, wraps } = calculate(text, env)
  if (v < -0x80000000n && (wraps || v >= -0xffffffffn)) return Number(BigInt.asUintN(32, v))
  return Number(wraps && v > 0xffffffffn ? BigInt.asIntN(32, v) : v)
}
/** The same for a 64-bit CPU. */
export const evaluate64 = (text: string, env: ExprEnv): bigint => calculate(text, env).value

/** `wraps` tells whether the value may have high bits set that a 32-bit CPU should drop. */
function calculate(text: string, env: ExprEnv): { value: bigint; wraps: boolean } {
  const tokens: string[] = []
  TOKEN.lastIndex = 0
  const src = text.trimEnd()
  while (TOKEN.lastIndex < src.length) {
    const at = TOKEN.lastIndex
    const m = TOKEN.exec(src)
    if (!m) throw new AsmError(`Cannot parse expression "${text.trim()}" near "${src.slice(at).trim()}"`)
    tokens.push(m[1])
  }
  if (!tokens.length) throw new AsmError('Expected an expression')
  let p = 0

  // GNU as calculates in 64 bits and stores the low 32. Inverting, or shifting a negative
  // number right, makes large values out of ordinary ones, so only then are high bits dropped.
  let wraps = false
  const int = (v: bigint) => BigInt.asIntN(64, v)
  const primary = (): bigint => {
    const t = tokens[p++]
    if (t === undefined) throw new AsmError(`Expression "${text.trim()}" ends too early`)
    if (t === '-') return int(-primary())
    if (t === '+') return primary()
    if (t === '!') return primary() ? 0n : 1n
    if (t === '~') { wraps = true; return ~primary() }
    if (t === '(') {
      const v = binary(0)
      if (tokens[p++] !== ')') throw new AsmError('Missing ")" in expression')
      return v
    }
    if (t[0] === "'") return BigInt(t[1] === '\\' ? (ESCAPES[t[2]] ?? t.charCodeAt(2)) : t.charCodeAt(1))
    if (/^\d+[bf]$/.test(t) && !/^0b/i.test(t)) return symbol(t)
    if (/^0[xX]/.test(t)) return BigInt(t)
    if (/^0[bB]/.test(t)) return BigInt(t)
    if (/^\d/.test(t)) {
      if (t.length > 1 && t[0] === '0') {
        if (/[89]/.test(t)) throw new AsmError(`"${t}" is not a valid octal number (a leading 0 means octal)`)
        return BigInt(`0o${t.slice(1)}`)
      }
      return BigInt(t)
    }
    if (/^[A-Za-z_.$]/.test(t)) return symbol(t)
    throw new AsmError(`Unexpected "${t}" in expression`)
  }
  const symbol = (name: string): bigint => {
    if (name === '.') return BigInt(env.here)
    const v = env.lookup(name)
    if (v === undefined) throw new AsmError(/^\d+[bf]$/.test(name) ? `No local label "${name}"` : `Undefined symbol "${name}"`)
    return BigInt(v)
  }
  const binary = (level: number): bigint => {
    if (level === LEVELS.length) return primary()
    let a = binary(level + 1)
    while (LEVELS[level].includes(tokens[p])) {
      const op = tokens[p++]
      const b = binary(level + 1)
      switch (op) {
        case '||': a = a || b ? 1n : 0n; break
        case '&&': a = a && b ? 1n : 0n; break
        // A comparison that is true gives -1, with all bits set.
        case '==': a = a === b ? -1n : 0n; break
        case '!=': case '<>': a = a !== b ? -1n : 0n; break
        case '<': a = a < b ? -1n : 0n; break
        case '<=': a = a <= b ? -1n : 0n; break
        case '>': a = a > b ? -1n : 0n; break
        case '>=': a = a >= b ? -1n : 0n; break
        case '|': a = a | b; break
        case '^': a = a ^ b; break
        case '&': a = a & b; break
        case '<<': a = b < 0n || b > 63n ? 0n : int(a << b); break
        case '>>': wraps ||= a < 0n; a = b < 0n || b > 63n ? 0n : int(BigInt.asUintN(64, a) >> b); break
        case '+': a = int(a + b); break
        case '-': a = int(a - b); break
        case '*': a = int(a * b); break
        default:
          if (b === 0n) throw new AsmError('Division by zero in expression')
          a = op === '/' ? a / b : a % b
      }
    }
    return a
  }
  const v = binary(0)
  if (p < tokens.length) throw new AsmError(`Unexpected "${tokens[p]}" in expression "${text.trim()}"`)
  return { value: v, wraps }
}

/** Splits on commas that are not inside brackets, braces or quotes. */
export function splitOperands(text: string): string[] {
  const out: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') { for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++ }
    else if (ch === "'") { i += text[i + 1] === '\\' ? 2 : 1; if (text[i + 1] === "'") i++ }
    else if ('[{('.includes(ch)) depth++
    else if (')}]'.includes(ch)) depth--
    else if (ch === ',' && depth === 0) { out.push(text.slice(start, i).trim()); start = i + 1 }
  }
  const last = text.slice(start).trim()
  if (last || out.length) out.push(last)
  return out
}

export function parseString(text: string): number[] {
  const m = /^"((?:\\.|[^"\\])*)"$/.exec(text)
  if (!m) throw new AsmError(`Expected a quoted string, got ${text || 'nothing'}`)
  const bytes: number[] = []
  const enc = new TextEncoder()
  const body = m[1]
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '\\') {
      const cp = String.fromCodePoint(body.codePointAt(i)!)
      bytes.push(...enc.encode(cp))
      i += cp.length - 1
      continue
    }
    i++
    const oct = /^[0-7]{1,3}/.exec(body.slice(i))
    const hx = /^x([0-9a-fA-F]+)/.exec(body.slice(i))
    if (oct) { bytes.push(parseInt(oct[0], 8) & 0xff); i += oct[0].length - 1 }
    else if (hx) { bytes.push(parseInt(hx[1], 16) & 0xff); i += hx[0].length - 1 }
    else bytes.push(ESCAPES[body[i]] ?? body.charCodeAt(i))
  }
  return bytes
}
