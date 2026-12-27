import type { Form as Entry } from '../../thumb2/types'
import { BY_NAME, formText, isArmv82, type Form, type Operand } from '../simd'

/** Whether a syntax belongs to floating-point or vector registers. */
export const isVector = (syntax: string) => /\b(V\w+\.|[BHSDQ][dnmat]\d?\b)/.test(syntax)
/** What an alias stands for, by its syntax. */
export const REAL = new Map<string, string>()

/** The real instruction behind an alias. It works on a syntax and on an instruction alike. */
export function realOf(f: Form, text: string): string | undefined {
  const [name, ...rest] = text.split(' ')
  const operands = rest.join(' ')
  if (f.op === name || f.op === name.replace(/2$/, '')) return undefined
  if (f.op === 'orr') return `orr ${operands}, ${operands.split(', ')[1]}`
  if (f.shape === 'shiftlong') return `${f.op}${name.endsWith('2') ? '2' : ''} ${operands}, #0`
  return `${f.op} ${operands}`
}

const ROLES: [low: number, role: string][] = [[0, 'd'], [5, 'n'], [16, 'm'], [10, 'a']]
/** One operand: its text with `%` in the place of the type, and the type. */
interface Part { text: string; type: string; kind: 'vector' | 'element' | 'scalar' | 'general' | 'other' }

function part(f: Form, o: Operand): Part {
  const text = o.get(f.match) ?? ''
  const low = ROLES.find(([l]) => (o.mask >>> l) % 32 === 31 || (l === 16 && f.layout === 'elem' && (o.mask >>> 16) % 16 === 15))
  const memory = /multi|single/.test(f.layout)
  const role = low ? (memory && low[0] === 0 ? 't' : low[1]) : 'd'
  let m: RegExpExecArray | null
  if ((m = /^v\d+\.(\d+\w)$/.exec(text))) return { text: `V${role}.%`, type: m[1], kind: 'vector' }
  if ((m = /^v\d+\.([bhsd])\[/.exec(text))) return { text: `V${role}.%[${o.get(f.match)!.endsWith('[1]') && f.op === 'fmov' ? '1' : 'index'}]`, type: m[1], kind: 'element' }
  if ((m = /^v\d+\.(4b)\[/.exec(text))) return { text: `V${role}.%[index]`, type: m[1], kind: 'element' }
  if ((m = /^\{v\d+\.(\w+)(?:-.*)?\}(\[.*\])?$/.exec(text))) {
    const n = f.count
    // ld1 and st1 take lists of any length.
    const list = f.shape === 'multi' && f.op.endsWith('1') ? '{Vt.%, ...}' : n === 1 ? '{Vt.%}' : n === 2 ? '{Vt.%, Vt2.%}' : `{Vt.%-Vt${n}.%}`
    if (f.shape === 'table') return { text: '{Vn.%, ...}', type: m[1], kind: 'other' }
    return { text: list + (m[2] ? '[index]' : ''), type: m[1], kind: m[2] ? 'element' : 'vector' }
  }
  if ((m = /^([bhsdq])\d+$/.exec(text))) return { text: `%${role}`, type: m[1].toUpperCase(), kind: 'scalar' }
  if ((m = /^([xw])\d+$/.exec(text))) return { text: `%${role}`, type: m[1].toUpperCase(), kind: f.layout.endsWith('post') ? 'other' : 'general' }
  const other = (t: string): Part => ({ text: t, type: '', kind: 'other' })
  if (text[0] === '[') return other('[Xn|SP]')
  if (!o.mask) return other(memory ? '#size' : text || '{, lsl #0}')
  if (text === 'eq') return other('cond')
  if (f.shape === 'fixed' || f.layout === 'fpfix') return other('#fbits')
  if (f.layout === 'shift') return other('#shift')
  if (f.shape === 'fccmp') return other('#nzcv')
  if (f.shape === 'ext') return other('#index')
  if (f.shape === 'imm' && !/^#/.test(text)) return other(text ? 'msl #amount' : '{, lsl #amount}')
  return other(f.name === 'fmov' ? '#fimm' : f.bits === 64 ? '#imm64' : '#imm8')
}
const code = (s: string) => `\`${s}\``
const list = (xs: string[], word = 'or') => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${word} ${xs.at(-1)}`)
const unique = <T>(xs: T[]) => [...new Set(xs)]
const join = (name: string, texts: string[]) => `${name} ${texts.join(', ').replace(/, (\{, lsl.*)$/, ' $1')}`

/** Every syntax of a mnemonic. Forms that differ only in types share a line, whose limits list the types. */
export function vectorForms(name: string): Entry[] {
  const groups = new Map<string, { f: Form; parts: Part[] }[]>()
  for (const f of BY_NAME.get(name)!) {
    const parts = f.operands.map((o) => part(f, o))
    const mixed = parts.some((p) => p.kind === 'vector')
    // Beside vectors, scalar registers have their types in the syntax.
    const key = [f.layout, f.shape, ...parts.map((p) => p.text + (mixed && (p.kind === 'scalar' || p.kind === 'general') ? p.type : ''))].join('|')
    groups.set(key, [...(groups.get(key) ?? []), { f, parts }])
  }
  return [...groups.values()].map((rows): Entry => {
    const limits: string[] = []
    const { f, parts } = rows.at(-1)!
    const mixed = parts.some((p) => p.kind === 'vector')
    const show = (ps: Part[]) => ps.map((p) => p.text.replaceAll('%', p.type))
    let syntax: string
    const variable = (k: number) => mixed && (parts[k].kind === 'vector' || parts[k].kind === 'element') && unique(rows.map((r) => r.parts[k].type)).length > 1
    if (mixed) {
      // Operands whose types always agree share a letter.
      const columns = parts.map((_, k) => rows.map((r) => r.parts[k].type).join())
      const classes = unique(columns.filter((_, k) => variable(k)))
      const vectors = classes.filter((c) => /\d/.test(c))
      const nameOf = (c: string) => (/\d/.test(c) ? (vectors.length === 1 ? 'T' : `T${'ab'[vectors.indexOf(c)]}`) : 'Ts')
      syntax = join(name, parts.map((p, k) => p.text.replaceAll('%', variable(k) ? nameOf(columns[k]) : p.type)))
      const choices = unique(rows.map((r) => classes.map((c) => code(r.parts[columns.indexOf(c)].type)).join(' and ')))
      if (classes.length) limits.push(`${list(classes.map((c) => code(nameOf(c))), 'and')} ${classes.length > 1 ? 'are' : 'is'} ${classes.length > 1 && choices.length > 1 ? `${choices.slice(0, -1).join(', ')}, or ${choices.at(-1)}` : list(choices)}`)
    } else {
      syntax = join(name, show(parts))
      const others = unique(rows.slice(0, -1).map((r) => join('', show(r.parts)).trim())).filter((t) => t !== join('', show(parts)).trim())
      if (others.length) limits.push(`also ${list(others.map(code), 'and')}`)
    }
    const bits = unique(rows.map((r) => r.f.bits))
    if (f.shape === 'multi' && f.op.endsWith('1')) limits.push('the list has 1 to 4 registers')
    if (f.shape === 'table') limits.push('the list has 1 to 4 registers')
    if (syntax.includes('[index]') || syntax.includes('#index')) limits.push(f.shape === 'ext' ? '`index` goes from 0 to 7 with `8b`, or 15 with `16b`' : `\`index\` goes from 0 to ${list(bits.map((b) => (bits.length > 1 ? `${128 / b - 1} for \`${{ 8: 'b', 16: 'h', 32: 's', 64: 'd' }[b]}\`` : `${128 / b - 1}`)))}`)
    if (f.layout === 'elem' && bits.includes(16)) limits.push('`Vm` is one of `v0` to `v15` with `h`')
    if (syntax.includes('#shift')) {
      const right = f.operands.at(-1)!.get(f.match) === `#${f.bits}`
      const size = f.shape === 'shiftnarrow' ? 'the size of a result' : f.shape === 'shiftlong' ? 'the size of a source' : 'the size of an element'
      limits.push(right ? `\`shift\` goes from 1 to ${size} in bits` : `\`shift\` goes from 0 to 1 less than ${size} in bits`)
    }
    if (syntax.includes('#fbits')) limits.push(f.layout === 'fpfix' ? '`fbits` goes from 1 to 64, or 32 with W registers' : '`fbits` goes from 1 to the size of an element in bits')
    if (syntax.includes('#size')) limits.push(`\`size\` is the number of bytes that are ${f.op[0] === 'l' ? 'loaded' : 'stored'}`)
    if (syntax.includes('#nzcv')) limits.push('`nzcv` goes from 0 to 15')
    if (syntax.includes('#fimm')) limits.push('`fimm` is ±n/16 * 2^r, with n from 16 to 31 and r from -3 to 4; see [[floating-point]]')
    if (syntax.includes('#imm64')) limits.push('each byte of `imm64` is 0 or 0xff')
    if (syntax.includes('#imm8')) limits.push('`imm8` goes from 0 to 255')
    if (syntax.includes('#amount')) limits.push(`\`amount\` is ${syntax.includes('msl') ? '8 or 16' : bits.includes(32) ? (bits.includes(16) ? '0, 8, 16 or 24, or up to 8 with `h`' : '0, 8, 16 or 24') : '0 or 8'}`)
    if (rows.some((r) => r.f.bits === 16 && isArmv82(r.f))) limits.push('half precision came with ARMv8.2')
    // Two samples of each form, with all operand bits clear and then set, show which fields belong to operands.
    const samples = rows.flatMap(({ f: g }) => {
      const ones = (g.match | ~g.mask) >>> 0
      // Register 31 after an address means a constant.
      const last = g.layout.endsWith('post') && g.operands.length === 3 && g.operands[2].mask ? (ones & ~(1 << 16)) >>> 0 : ones
      return [g.match, last].map((raw) => `${g.name} ${formText(g, raw)}`)
    })
    const real = realOf(f, syntax)
    if (real) REAL.set(syntax, real)
    return [syntax, samples.join('\n'), limits.join('; ') || undefined]
  })
}
