import { describe, expect, it } from 'vitest'
import type { Article, Block } from '../src/thumb2/types'
import { MNEMONICS, assemble } from '../src/rv32/assembler'
import { EXPANSIONS } from '../src/rv32/book/articles'
import { RV32_BOOK } from '../src/rv32/book'
import { KIT, draw, exampleSource, runExample, wordsOf } from '../src/rv32/book/kit'
import { ISA, REGISTERS, decode, encode, fieldsOf, floatNumber, regNumber } from '../src/rv32/isa'
import { halfBits, halfValue } from '../src/core/vfp'
import { SHORT } from '../src/rv32/compressed'
import { precisionOf, toNumber } from '../src/rv32/float'
import { Machine, typist } from '../src/rv32/machine'
import atomicCases from './fixtures/encodings-rv32-a.json'
import bitCases from './fixtures/encodings-rv32-bits.json'
import doubleCases from './fixtures/encodings-rv32-d.json'
import supervisorCases from './fixtures/encodings-rv32-s.json'
import floatCases from './fixtures/encodings-rv32-f.json'
import halfCases from './fixtures/encodings-rv32-h.json'
import vectorCases from './fixtures/encodings-rv32-v.json'
import cases from './fixtures/encodings-rv32.json'
import { elementsOf, floatWidth, floatsOf, maskOf } from '../src/rv32/vector'
import { slotOf, vectorNumber } from '../src/rv32/vector-isa'

const { articles, chapters, lookup, search } = RV32_BOOK
const strings = (b: Block): string[] => (typeof b === 'string' ? [b] : 'table' in b ? b.table.flat() : 'list' in b ? b.list : [])
const prose = (x: Article) => [x.about, ...x.notes, ...x.forms.map((f) => f[2] ?? ''), ...x.see.map((s) => `[[${s}]]`)]
const tables = (id: string) => (lookup(id) as { blocks: Block[] }).blocks.flatMap((b) => (typeof b === 'object' && 'table' in b ? [b.table] : []))
const plain = (s: string) => s.replaceAll('`', '')

/** Runs a program and checks comments such as "# a0 = 5" after the line has run. Returns how many there were. */
function checkComments(source: string, input = ''): number {
  const { program, errors } = assemble(source)
  expect(errors, source).toEqual([])
  const m = new Machine()
  m.load(program!)
  const step = typist(m, input)
  const lines = source.split('\n')
  const claims = new Map(lines.flatMap((t, k) => { const c = /^[^#]*\S *# (\w+) = (-?\d[\w.-]*)$/.exec(t); return c && (regNumber(c[1]) >= 0 || floatNumber(c[1]) >= 0) ? [[k + 1, [c[1], Number(c[2].replace(/^-/, '')) * (c[2][0] === '-' ? -1 : 1)] as const] as const] : [] }))
  // The first elements of a vector, such as "# v1 = 1 2 3".
  const vectors = new Map(lines.flatMap((t, k) => { const c = /^[^#]*\S *# (v\d+) = ((?:mask )?-?[\d.]+(?: -?[\d.]+)*)$/.exec(t); return c ? [[k + 1, [vectorNumber(c[1]), c[2]] as const] as const] : [] }))
  const elements = new Map<number, string>()
  // A line in a loop counts when it is run for the last time; one that is several instructions, when all have run.
  const got = new Map<number, number>()
  const kinds = new Map<number, string>()
  for (let n = 0; n < 10000 && !m.stopped; n++) {
    const line = program!.lineOf.get(m.pc)!
    step()
    const claim = claims.get(line), vector = vectors.get(line)
    if (vector) elements.set(line, vector[1].startsWith('mask') ? `mask ${[...maskOf(m.v, vector[0], vector[1].split(' ').length - 1)].join(' ')}` : vector[1].includes('.') ? vector[1].split(' ').map((x, k) => Number(floatsOf(m.v, vector[0], floatWidth(m.settings.vtype))[k]).toFixed(x.split('.')[1].length)).join(' ') : elementsOf(m.v, vector[0], m.settings.vtype).slice(0, vector[1].split(' ').length).join(' '))
    if (claim && regNumber(claim[0]) < 0) kinds.set(line, precisionOf(m.f[floatNumber(claim[0])]))
    if (claim) got.set(line, regNumber(claim[0]) >= 0 ? m.r[regNumber(claim[0])] : toNumber(m.f[floatNumber(claim[0])]))
  }
  for (const [line, [name, want]] of claims) expect(got.get(line), lines[line - 1]).toBe(regNumber(name) >= 0 ? want >>> 0 : kinds.get(line) === 'half' ? halfValue(Number(halfBits(want))) : kinds.get(line) === 'single' ? Math.fround(want) : want)
  for (const [line, [, want]] of vectors) expect(elements.get(line), lines[line - 1]).toBe(want)
  return claims.size + vectors.size
}

describe('RV32 reference', () => {
  it('has one article for every name the assembler knows', () => {
    const names = articles.flatMap((x) => x.names)
    expect([...names].sort()).toEqual([...MNEMONICS].sort())
    // These three are pseudo-instructions, unless the program turns on Zbb.
    const both = ['sext.b', 'sext.h', 'zext.h']
    for (const [op, { extension }] of ISA) {
      const x = lookup(op) as Article
      expect(x.names, op).toContain(op)
      if (!extension || extension === 'M') expect(x.id).toBe(op)
      expect(x.since, op).toBe(both.includes(op) ? 'Pseudo-instruction' : / mode$/.test(extension ?? '') ? extension! : extension ? `${extension} extension` : 'RV32I base')
    }
    for (const x of articles) if (!x.names.some((n) => ISA.has(n))) expect(x.since).toBe(x.id.startsWith('c.') ? (SHORT[x.id].zcb ? 'Zcb extension' : 'C extension') : /^(csr|rd)/.test(x.id) ? 'Pseudo-instruction (Zicsr)' : /^v/.test(x.id) ? 'Pseudo-instruction (V)' : /^f.*\.d$/.test(x.id) ? 'Pseudo-instruction (D)' : /^f.*\.h$/.test(x.id) ? 'Pseudo-instruction (Zfh)' : /^f/.test(x.id) ? 'Pseudo-instruction (F)' : 'Pseudo-instruction')
  })
  it('has working links and unique names', () => {
    const ids = [...chapters, ...articles].map((x) => x.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const c of chapters) expect(MNEMONICS.has(c.id)).toBe(false)
    for (const [id, list] of [...chapters.map((c) => [c.id, c.blocks.flatMap(strings)] as const), ...articles.map((x) => [x.id, prose(x)] as const)]) for (const t of list) {
      expect(t.split('`').length % 2, `backticks in ${id}: ${t}`).toBe(1)
      for (const m of t.matchAll(/\[\[([^\]|]+)/g)) expect(lookup(m[1]), `${id} links to ${m[1]}`).toBeDefined()
      expect(t, id).not.toMatch(/undefined|\bAPSR\b/)
    }
    for (const x of articles) expect(x.see.map((s) => lookup(s)), x.id).not.toContain(x)
  })
  it.each(articles.map((x) => [x.id, x] as const))('%s: forms encode and the example does what it says', (_id, x) => {
    const drawings = KIT.drawings(x)
    expect(drawings.length).toBeGreaterThan(0)
    x.forms.forEach(([syntax, sample], k) => {
      expect(x.names).toContain(syntax.split(' ')[0])
      const words = wordsOf(sample)
      const { parts } = drawings[k]
      expect(words.length, sample).toBe(parts.length)
      parts.forEach(({ rows }, n) => {
        const size = (words[n] & 3) === 3 ? 32 : 16
        const bits = words[n].toString(2).padStart(size, '0')
        let at = 0
        for (const f of rows[0]) { if (f.fixed) expect(f.text, syntax).toBe(bits.slice(at, at + f.width)); at += f.width }
        expect(at).toBe(size)
      })
      // Every register of the syntax is in a diagram.
      const drawn = parts.flatMap((p) => p.rows[0].map((f) => f.name))
      for (const [r] of syntax.replace(/^\S+/, '').matchAll(/\b(f?r|v)(d|s[123]?|t)\b/g)) expect(drawn, syntax).toContain(r)
    })
    if (!x.example) { expect(['ebreak', 'unimp', 'nop', 'c.ebreak']).toContain(x.id); return }
    const source = exampleSource(x)
    const r = runExample(source)
    expect(r.ok, r.message).toBe(true)
    expect(source).toMatch(new RegExp(`\\b(${x.names.join('|').replaceAll('.', '\\.')})\\b`))
    if (x.id === 'ecall') expect(r.output).toBe('42')
    else if (x.id !== 'fence') expect(checkComments(source), 'comments with results').toBeGreaterThan(0)
  })
  it('pseudo-instructions stand for what the text says', () => {
    for (const [syntax, to] of EXPANSIONS) {
      const form = articles.flatMap((x) => x.forms).find((f) => f[0] === syntax)!
      const [, ...names] = syntax.split(/[\s,()]+/).filter(Boolean)
      const [, ...values] = form[1].replace(/^1: /, '').split(/[\s,()]+/).filter(Boolean)
      const words = wordsOf(form[1])
      to.forEach((pattern, k) => {
        if (words[k] === 0xc0001073) return
        const i = decode(words[k])
        const { fields } = draw(pattern, words[k])
        const slots = (i.format === 'vector' ? Object.fromEntries(fieldsOf(i).filter((f) => f.kind === 'reg').map((f) => [f.name, i[slotOf(f.name) as 'rd' | 'rs1' | 'rs2']])) : { rd: i.rd, rs1: i.rs1, rs2: i.rs2 }) as Record<string, number>
        fieldsOf(i).forEach((f, n) => {
          const named = names.indexOf(fields[n].name)
          if (f.kind === 'reg' && named >= 0) expect(slots[f.name], `${syntax}: ${f.name}`).toBe(Math.max(regNumber(values[named]), floatNumber(values[named]), vectorNumber(values[named])))
        })
        // Without anything open, the pattern is a complete instruction.
        if (!/\b(f?rd|f?rs[12]?|v[ds]\d?|rt|u?imm|csr|hi|lo|label)\b/.test(pattern)) expect(wordsOf(pattern)).toEqual([words[k]])
        // A constant in the pattern is the one that is encoded.
        const number = /(-?\d+)(\(\w+\))?$/.exec(pattern)
        if (number && !/[a-z]\d+$/.test(pattern)) expect(i.imm, pattern).toBe(+number[1])
        for (const [slot, value] of Object.entries(slots)) { const f = fieldsOf(i).findIndex((g) => g.name === slot); const given = pattern.split(/[\s,()]+/); if (f >= 0 && fields[f].fixed && given.some((g) => regNumber(g) >= 0)) expect(given.map(regNumber), `${pattern} ${slot}`).toContain(value) }
      })
    }
    for (const [name, to] of tables('pseudo-instructions')[0].slice(1).map((r) => r.map(plain))) if (!name.startsWith('[[') && !to.includes('[[')) expect(EXPANSIONS.get(name), name).toEqual([to])
  })
  it('draws an encoding for every instruction in the fixtures', () => {
    // The reference draws these three as the shifts that they are without Zbb.
    const both = ['sext.b', 'sext.h', 'zext.h']
    const seen = new Set<string>()
    // For loads and stores of structures, the reference shows the forms with three fields.
    const drawingOf = (op: string) => {
      const x = lookup(op) as Article, like = x.brief ? op.replace(/seg\d/, 'seg3') : op
      return KIT.drawings(like === op ? x : { ...x, forms: x.forms.map(([syntax, sample]): Article['forms'][number] => [syntax, sample]).filter(([syntax]) => syntax.startsWith(`${like} `)).map(([a, b]) => [a.replace(like, op), b.replace(like, op)]) }).find((d) => d.syntax.split(' ')[0] === op)!
    }
    const shapes = new Map([...ISA.keys()].filter((op) => !both.includes(op)).map((op) => [op, drawingOf(op).parts[0].rows[0].map((f) => (f.fixed ? f.text : '.'.repeat(f.width))).join('')]))
    let checked = 0
    for (const [source, bytes] of [...cases, ...atomicCases, ...bitCases, ...floatCases, ...doubleCases, ...halfCases, ...supervisorCases, ...vectorCases] as [string, string][]) {
      if (bytes.length !== 8 || !/^[0-9a-f]+$/.test(bytes) || source.startsWith('.float')) continue
      const raw = parseInt(bytes.match(/../g)!.reverse().join(''), 16)
      const { op } = decode(raw)
      if (op === 'illegal' || both.includes(op)) continue
      const bits = raw.toString(2).padStart(32, '0')
      expect([...shapes.get(op)!].every((c, k) => c === '.' || c === bits[k]), source).toBe(true)
      seen.add(op)
      checked++
    }
    expect(checked).toBeGreaterThan(100)
    expect([...shapes.keys()].filter((op) => ISA.get(op)!.extension && !seen.has(op))).toEqual([])
  })
  it.each(chapters.map((c) => [c.id, c] as const))('chapter %s: programs do what they say', (_id, c) => {
    for (const b of c.blocks) {
      if (typeof b !== 'object' || !('code' in b)) continue
      // For real hardware only.
      if (b.plain) continue
      if (!b.run) { expect(assemble(`${b.code}\nfar: nop\n`).errors).toEqual([]); continue }
      const r = runExample(`${b.code}\n`, b.input)
      expect(r.ok, `${r.message}\n${b.code}`).toBe(true)
      const printed = [...b.code.matchAll(/# print (\S+)/g)].map((m) => m[1])
      if (!b.input) expect(r.output.split(/\s+/).filter(Boolean)).toEqual(printed)
      expect(checkComments(`${b.code}\n`, b.input) + printed.length).toBeGreaterThan(0)
    }
  })
  it('tables of registers and encodings are right', () => {
    expect(tables('registers')[0].slice(1).map((r) => plain(r[1]))).toEqual(REGISTERS)
    for (const [text, code] of tables('formats')[1].slice(1).map((r) => r.map(plain))) expect(wordsOf(text), text).toEqual([Number(code)])
    const rows = tables('encoding-table')[0].slice(1)
    expect(rows.length).toBe(48)
    for (const [link, , opcode, f3, f7] of rows) {
      const bits = encode(/\w+/.exec(link)![0], {}).toString(2).padStart(32, '0')
      expect(plain(opcode)).toBe(bits.slice(25))
      if (f3) expect(plain(f3)).toBe(bits.slice(17, 20))
      if (f7) expect(plain(f7)).toBe(bits.slice(0, 7))
    }
    const added = tables('encoding-table')[1].slice(1)
    expect(added.length).toBe(34)
    for (const [link, name, opcode, f3, top] of added) {
      const op = /\[([\w.]+)/.exec(link)![1]
      const bits = encode(op, {}).toString(2).padStart(32, '0')
      expect([ISA.get(op)!.extension, bits.slice(25), bits.slice(17, 20), bits.slice(0, plain(top).length)]).toEqual([name, plain(opcode), plain(f3), plain(top)])
    }
    const real = tables('encoding-table')[2].slice(1)
    expect(real.length).toBe(88)
    for (const [link, name, opcode, f3, top] of real) {
      const op = /\[([\w.]+)/.exec(link)![1]
      const bits = encode(op, {}).toString(2).padStart(32, '0')
      expect([ISA.get(op)!.extension, bits.slice(25), f3 === '`rm`' ? 'rm' : bits.slice(17, 20), bits.slice(0, plain(top).length)]).toEqual([name, plain(opcode), plain(f3), plain(top)])
    }
    const atomic = tables('encoding-table')[3].slice(1)
    expect(atomic.length).toBe(11)
    for (const [link, name, opcode, f3, top] of atomic) {
      const op = /\[([\w.]+)/.exec(link)![1]
      const bits = encode(op, {}).toString(2).padStart(32, '0')
      expect([ISA.get(op)!.extension, bits.slice(25), bits.slice(17, 20), bits.slice(0, 5)]).toEqual([name, plain(opcode), plain(f3), plain(top)])
    }
    // The layout table against the core: each field, bit by bit.
    for (const [type, ...cells] of tables('formats')[0].slice(1)) {
      const op = { R: 'add', I: 'addi', S: 'sw', B: 'beq', U: 'lui', J: 'jal' }[type]!
      const imm = (name: string) => (/^imm\[(.*)\]$/.exec(name)?.[1].split('|').flatMap((p) => { const [hi, lo = hi] = p.split(':').map(Number); return Array.from({ length: hi - lo + 1 }, (_, k) => hi - k) }) ?? [])
      const flat = (names: string[]) => names.flatMap((n) => (n.startsWith('imm') ? imm(n).map((b) => `imm${b}`) : [n]))
      const merged = (names: string[]) => flat(names).join(' ')
      expect(merged(cells.slice(0, 6)), type).toBe(merged(fieldsOf(decode(encode(op, {}))).map((f) => f.name)))
    }
  })
  it('states the edge cases of division correctly', () => {
    const [head, zero, wrap] = tables('multiply-divide')[0]
    const result = (op: string, a: string, b: string) => { const r = runExample(`li a1, ${a}\nli a2, ${b}\n${op} a0, a1, a2\nret\n`); return r.registers.find(([n]) => n === 'a0')![1] }
    const shown = (v: number) => (v >>> 0 < 10 ? String(v) : `0x${(v >>> 0).toString(16).padStart(8, '0')} (${v | 0})`)
    head.slice(1).forEach((h, k) => {
      const op = /\w+/.exec(h)![0]
      expect(result(op, '77', '0'), op).toBe(shown(zero[k + 1] === 'x' ? 77 : +zero[k + 1]))
      if (wrap[k + 1] !== '-') expect(result(op, '-2147483648', '-1'), op).toBe(shown(+wrap[k + 1]))
    })
  })
  it('limits in the text hold', () => {
    const ok = (s: string) => assemble(`${s}\n`).errors.length === 0
    for (const s of ['addi a0, a1, -2048', 'addi a0, a1, 2047', 'slli a0, a1, 31', 'lui a0, 0xfffff', 'li a0, -2147483648', 'li a0, 4294967295', 'andi a0, a1, 0xfffff800', 'add a0, a1, 5', 'sltu a0, a1, 5', 'sra a0, a1, 5']) expect(ok(s), s).toBe(true)
    for (const s of ['addi a0, a1, 2048', 'addi a0, a1, -2049', 'slli a0, a1, 32', 'lui a0, 0x100000', 'li a0, 4294967296', 'subi a0, a1, 1', 'sub a0, a1, 1', 'mul a0, a1, 3', 'ori a0, a1, 0x800', 'fence.i a0', 'clmul a0, a1, 1', 'andn a0, a1, 1', 'bseti a0, a1, 32', 'rol a0, a1, 1', 'sw a0, a1', 'lw a0, a1']) expect(ok(s), s).toBe(false)
    // A branch beyond its reach becomes the pair that the text shows.
    const words = wordsOf(`beq a0, a1, far\n.space 8192\nfar: nop`)
    expect([decode(words[0]).op, decode(words[1]).op]).toEqual(['bne', 'jal'])
  })
  it('finds instructions, concepts and directives', () => {
    expect(lookup('SEXT.H')).toMatchObject({ id: 'sext.b' })
    expect(lookup('bleu')).toMatchObject({ id: 'bgt' })
    expect(search('.asciz').chapters.map((c) => c.id)).toEqual(['syntax'])
    expect(search('remainder').sections.flatMap((s) => s.articles.map((x) => x.id))).toEqual(['rem', 'remu'])
    expect(search('alignment').sections.length + search('memory').chapters.length).toBeGreaterThan(0)
  })
})
