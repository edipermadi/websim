import { describe, expect, it } from 'vitest'
import { INTEGER_MNEMONICS as MNEMONICS, assemble, register } from '../src/arm-v8/assembler'
import { claimText, claimsOf } from '../src/arm-v8/book/claims'
import { REAL, isVector } from '../src/arm-v8/book/vector-forms'
import { BY_NAME } from '../src/arm-v8/simd'
import { describeOp, isInteger } from '../src/arm-v8/reference'
import { A64_BOOK } from '../src/arm-v8/book'
import { ALIASES, fill, narrow } from '../src/arm-v8/book/forms'
import { KIT, exampleSource, runExample, wordOf } from '../src/arm-v8/book/kit'
import { ATOMIC_NAMES, CONDS, decode, disassemble, fieldsOf } from '../src/arm-v8/isa'
import { Machine } from '../src/arm-v8/machine'
import type { Article, Block } from '../src/thumb2/types'
import cases from './fixtures/encodings-a64.json'
import vectorCases from './fixtures/encodings-a64-simd.json'

const { articles, chapters, lookup, search } = A64_BOOK
const strings = (b: Block): string[] => (typeof b === 'string' ? [b] : 'table' in b ? b.table.flat() : 'list' in b ? b.list : [])
const tables = (id: string) => (lookup(id) as { blocks: Block[] }).blocks.flatMap((b) => (typeof b === 'object' && 'table' in b ? [b.table] : []))
const plain = (s: string) => s.replaceAll('`', '')
const ok = (s: string) => assemble(`${s}\n`).errors.length === 0

/** Runs a program and checks comments such as "// x0 = 5" after the line has run. Returns how many there were. */
function checkComments(source: string): number {
  const { program, errors } = assemble(source)
  expect(errors, source).toEqual([])
  const m = new Machine()
  m.load(program!)
  const lines = source.split('\n')
  const claims = new Map(lines.flatMap((t, k) => { const c = /^[^/]*\S *\/\/ (\w+) = (-?\d\w*)$/.exec(t); return c && (register(c[1]) || c[1] === 'NZCV') ? [[k + 1, [c[1], c[2]] as const] as const] : [] }))
  // A line in a loop counts when it is run for the last time.
  const got = new Map<number, string>()
  const vectors = new Map(claimsOf(source).map((c) => [c.line, c]))
  const seen = new Map<number, string>()
  const value = (text: string, bits: number) => String(BigInt.asUintN(bits, text[0] === '-' ? -BigInt(text.slice(1)) : BigInt(text)))
  for (let n = 0; n < 10000 && !m.stopped; n++) {
    const line = program!.lineOf.get(m.pc)!
    m.step()
    const vector = vectors.get(line)
    if (vector) seen.set(line, claimText(m, vector))
    const claim = claims.get(line)
    if (!claim) continue
    const r = register(claim[0])
    got.set(line, r ? String(r.sf ? m.x[r.n] : m.x[r.n] & 0xffffffffn) : m.nzcv.toString(2).padStart(4, '0'))
  }
  for (const [line, [name, want]] of claims) expect(got.get(line), lines[line - 1]).toBe(name === 'NZCV' ? want : value(want, name[0] === 'w' ? 32 : 64))
  for (const [line, { text }] of vectors) expect(seen.get(line), lines[line - 1]).toBe(text)
  // A comment that looks like a result must be one that was checked.
  lines.forEach((t, k) => { if (/^[^/]*\S *\/\/ [\w.]+ = /.test(t) && !/RMode/.test(t)) expect(claims.has(k + 1) || vectors.has(k + 1), t).toBe(true) })
  return claims.size + vectors.size
}

describe('A64 reference', () => {
  it('has one article for every name the assembler knows', () => {
    const names = articles.filter((x) => x.on !== 'neon').flatMap((x) => x.names)
    const vectors = articles.filter((x) => x.on === 'neon').flatMap((x) => x.names)
    expect([...vectors].sort()).toEqual([...BY_NAME.keys(), 'ldr', 'ldur', 'str', 'stur', 'ldp', 'ldnp', 'stp', 'stnp'].sort())
    for (const n of vectors) {
      // This is the address that the simulator links to.
      const x = lookup(n + (isInteger(n) ? '-vector' : '')) as Article
      expect([x?.on, x?.names.includes(n)], n).toEqual(['neon', true])
      expect(describeOp(n, true)).not.toMatch(/^Not an/)
    }
    expect([...names].sort()).toEqual([...MNEMONICS].filter((n) => !/^b(..)$/.test(n) || !MNEMONICS.has(`b.${n.slice(1)}`)).sort())
    for (const n of MNEMONICS) expect(lookup(n), n).toHaveProperty('forms')
    // Each name has a syntax form of its own.
    for (const x of articles) for (const n of x.names) if (!n.startsWith('b.')) {
      // Of the atomics, the orders have no forms of their own, and neither do the sizes of those that only store.
      const { base, size } = ATOMIC_NAMES.get(n) ?? { base: n, size: -1 }
      expect(x.forms.map((f) => f[0].split(' ')[0]), x.id).toContain(base.startsWith('st') || size < 0 ? base : `${base}${'bh'[size]}`)
    }
  })
  it('has working links and unique names', () => {
    const ids = [...chapters, ...articles].map((x) => x.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const c of chapters) expect(MNEMONICS.has(c.id)).toBe(false)
    const prose = (x: Article) => [x.about, x.flags, ...x.notes, ...x.forms.map((f) => f[2] ?? ''), ...x.see.map((s) => `[[${s}]]`)]
    for (const [id, list] of [...chapters.map((c) => [c.id, c.blocks.flatMap(strings)] as const), ...articles.map((x) => [x.id, prose(x)] as const)]) for (const t of list) {
      expect(t.split('`').length % 2, `backticks in ${id}: ${t}`).toBe(1)
      for (const m of t.matchAll(/\[\[([^\]|]+)/g)) expect(lookup(m[1]), `${id} links to ${m[1]}`).toBeDefined()
      expect(t, id).not.toMatch(/undefined(?! instruction)/)
      // Links show as code by themselves, and are not parsed inside code or bold text.
      for (const [k, part] of t.split('`').entries()) if (k % 2) expect(part, id).not.toContain('[[')
      expect(t, id).not.toMatch(/\*\*[^*]*(\[\[|`)[^*]*\*\*/)
    }
    for (const x of articles) expect(x.see.map((s) => lookup(s)), x.id).not.toContain(x)
  })
  it.each(articles.map((x) => [x.id, x] as const))('%s: forms encode and the example does what it says', (_id, x) => {
    const drawings = KIT.drawings(x)
    x.forms.forEach(([syntax, samples], k) => {
      const [row] = drawings[k].parts[0].rows
      const free = row.filter((f) => !f.fixed).map((f) => f.name)
      expect(row.reduce((n, f) => n + f.width, 0)).toBe(32)
      for (const s of samples.split('\n')) if (wordOf(s) !== null) {
        const bits = wordOf(s)!.toString(2).padStart(32, '0')
        let at = 0
        for (const f of row) { if (f.fixed) expect(f.text, s).toBe(bits.slice(at, at + f.width)); at += f.width }
      }
      // Every register of the syntax is in the diagram, except where an alias uses other fields.
      for (const [, r] of syntax.replace(/^\S+/, '').matchAll(/\b[XW](d|n|m|a|t2|t|s)\b/g)) expect(ALIASES.has(syntax) && r === 'n' && syntax.startsWith('uxtw') ? 'Rm' : `R${r}`, syntax).toSatisfy((n: string) => free.includes(n))
      if (/#[a-z]|label|value/.test(syntax.replace(/lsl #12|#3|#size|(lsl|extend) \{?#amount/, ''))) expect(free.some((n) => /^(imm|b40|CRm|hw|nzcv|abc|scale)/.test(n)), `${syntax}: ${free}`).toBe(true)
      expect(drawings[k].label === 'X or W registers', syntax).toBe(/\bX/.test(syntax) && ok(narrow(samples.split('\n')[0])) && narrow(samples.split('\n')[0]) !== samples.split('\n')[0] && !isVector(syntax))
      if (isVector(syntax)) for (const [, r] of syntax.replace(/^\S+/, '').matchAll(/\b[VBHSDQ](d|n|m|a|t2|t)(?=[.,}\s]|$)/g)) if (!(r === 't2' && syntax.includes('{'))) expect(free, syntax).toContain(`R${r}`)
    })
    if (!x.example) { expect(['brk', 'udf', 'nop', 'yield']).toContain(x.id); return }
    const source = exampleSource(x)
    const r = runExample(source)
    expect(r.ok, r.message).toBe(true)
    expect(source).toMatch(new RegExp(`\\b(${x.names.join('|').replaceAll('.', '\\.')})\\b`))
    expect(checkComments(source), 'comments with results').toBeGreaterThan(0)
  })
  it('aliases stand for what the text says', () => {
    for (const [syntax, { real, values }] of ALIASES) for (const way of [0, 1] as const) {
      const [a, b] = [fill(syntax, way, values), fill(real, way, values)]
      expect(wordOf(a), a).not.toBeNull()
      expect(wordOf(b), `${a} = ${b}`).toBe(wordOf(a))
      if (!/64|63/.test(real) && ok(narrow(a)) && !values.imm) expect(wordOf(narrow(b)), narrow(a)).toBe(wordOf(narrow(a)))
    }
    for (const t of tables('aliases')) for (const [a, b] of t.slice(1).map((r) => r.map(plain))) expect(wordOf(a), a).toBe(wordOf(b))
  })
  it('draws an encoding for every instruction in the fixtures', () => {
    const shapes = articles.flatMap((x) => KIT.drawings(x)).map((d) => d.parts[0].rows[0].map((f) => (f.fixed ? f.text : '.'.repeat(f.width))).join(''))
    const bad: string[] = []
    let checked = 0
    for (const [source, code] of cases as string[][]) {
      if (!/^[0-9a-f]{8}$/.test(code)) continue
      const raw = parseInt(code.match(/../g)!.reverse().join(''), 16)
      if (decode(raw).kind === 'illegal') continue
      // The simulator links to the article by the name that it shows.
      expect(lookup(disassemble(decode(raw), 0x400000, () => undefined).mnemonic), source).toHaveProperty('forms')
      const bits = raw.toString(2).padStart(32, '0')
      if (!shapes.some((s) => [...s].every((c, k) => c === '.' || c === bits[k]))) bad.push(`${source} ${bits}`)
      checked++
    }
    expect(bad).toEqual([])
    expect(checked).toBeGreaterThan(1000)
  })
  it('draws an encoding for every floating-point and vector instruction in the fixtures', () => {
    const shapes = new Map(articles.filter((x) => x.on === 'neon').map((x) => [x, KIT.drawings(x).map((d) => [d.syntax.split(' ')[0], d.parts[0].rows[0].map((f) => (f.fixed ? f.text : '.'.repeat(f.width))).join('')])]))
    const bad: string[] = []
    let checked = 0
    for (const code of new Set(Object.values(vectorCases).flat(2).filter((t) => typeof t === 'string' && /^[0-9a-f]{8}$/.test(t)) as string[])) for (const raw of [parseInt(code, 16), parseInt(code.match(/../g)!.reverse().join(''), 16)]) {
      const i = decode(raw)
      if (i.kind !== 'vector') continue
      const { mnemonic } = disassemble(i, 0x400000, () => undefined)
      const x = lookup(mnemonic + (isInteger(mnemonic) ? '-vector' : '')) as Article
      const bits = raw.toString(2).padStart(32, '0')
      if (!shapes.get(x)?.some(([n, s]) => n === mnemonic && [...s].every((c, k) => c === '.' || c === bits[k]))) bad.push(`${mnemonic} ${bits}`)
      checked++
    }
    expect(bad).toEqual([])
    expect(checked).toBeGreaterThan(3000)
  })
  it('aliases of vector instructions stand for what the text says', () => {
    let n = 0
    for (const x of articles.filter((a) => a.on === 'neon')) for (const [syntax, samples] of x.forms) if (REAL.has(syntax)) for (const s of samples.split('\n')) {
      const args = s.slice(s.indexOf(' ') + 1)
      const op = REAL.get(syntax)!.split(' ')[0]
      const real = op === 'orr' ? `orr ${args}, ${args.split(', ')[1]}` : `${op} ${args}${/#0$/.test(REAL.get(syntax)!) ? ', #0' : ''}`
      expect(wordOf(real), `${s} = ${real}`).toBe(wordOf(s))
      n++
    }
    expect(n).toBeGreaterThan(40)
  })
  it('articles say which instructions set bits in fpsr', () => {
    const m = new Machine()
    // Ordinary, tiny, huge and special numbers, and integers near the limits.
    const values = [0n, 1n, 0x3ff8000000000001n, 0x7f7fffff7f7fffffn, 0x7fefffffffffffffn, 0x7ff0000000000001n, 0x7f8000017f800001n, 0x3fc000013f800003n, 0x8000800080808080n, 0x7fff7fff7f7f7f7fn, 0x0000000100000001n, 0x4170000041700001n, 0x7c017c017c017c01n, 0xffffffffffffffffn, 0x8000000080000000n, 0x8000000000000000n]
    for (const x of articles.filter((a) => a.on === 'neon')) {
      let got = 0
      for (const [, samples] of x.forms) for (const s of samples.split('\n')) {
        const { program } = assemble(`${s}\nnop\n`)
        m.load(program!)
        const start = m.pc
        for (let round = 0; round < 48; round++) {
          // Loading clears all memory, which is slow, and only a fault needs it.
          if (m.stopped) m.load(program!)
          m.pc = start
          for (let k = 0; k < 64; k++) m.vectors.d[k] = values[(k * (round % 7 + 1) + (k >> 1) * 3 + round) % values.length]
          for (let k = 0; k < 31; k++) m.x[k] = round & 1 ? 0x20000100n : 0x7fffffffffffffffn
          m.nzcv = round & 15
          m.vectors.fpsr = 0
          m.step()
          got |= m.vectors.fpsr
        }
      }
      expect({ id: x.id, exceptions: (got & 0x9f) !== 0, qc: (got & (1 << 27)) !== 0 }).toEqual({ id: x.id, exceptions: x.flags.includes('fpsr') && !x.flags.includes('QC'), qc: x.flags.includes('QC') })
    }
  })
  it('the flags of every article are right', () => {
    // Runs the first sample of each form with both flag patterns, to see whether the flags can change.
    const m = new Machine()
    for (const x of articles) {
      let changes = false
      let program: ReturnType<typeof assemble>['program'] = null
      for (const [, samples] of x.forms) for (const s of samples.split('\n')) for (const [start, reg] of [[0, 0], [15, 0], [0, 1], [15, 1]]) {
        if (!start && !reg) program = assemble(`${s}\nnop\nnop\nnop\nnop\n`).program
        m.load(program!)
        m.nzcv = start
        for (let k = 0; k < 31; k++) m.x[k] = reg ? 0x20000100n : 0n
        m.step()
        if (m.nzcv !== start) changes = true
      }
      expect(changes, `${x.id}: ${x.flags}`).toBe(!x.flags.startsWith('Unchanged.'))
    }
  })
  it.each(chapters.map((c) => [c.id, c] as const))('chapter %s: programs do what they say', (_id, c) => {
    for (const b of c.blocks) {
      if (typeof b !== 'object' || !('code' in b)) continue
      if (!b.run) { expect(assemble(`${b.code}\nfar: nop\n`).errors).toEqual([]); continue }
      const r = runExample(`${b.code}\n`)
      expect(r.ok, `${r.message}\n${b.code}`).toBe(true)
      const printed = [...b.code.matchAll(/\/\/ print (\S+)/g)].map((m) => m[1])
      expect(r.output.split(/\s+/).filter(Boolean)).toEqual(printed)
      expect(checkComments(`${b.code}\n`) + printed.length).toBeGreaterThan(0)
    }
  })
  it('tables of conditions and encodings are right', () => {
    const rows = tables('flags')[1].slice(1).map((r) => r.map(plain))
    const m = new Machine()
    expect(rows.flatMap((r) => r[3].split(', '))).toEqual(CONDS.map((_, k) => String(k)))
    for (const [names, , flags, codes] of rows) for (let f = 0; f < 16; f++) {
      const [N, Z, C, V] = [8, 4, 2, 1].map((b) => (f & b ? 1 : 0))
      m.nzcv = f
      for (const code of codes.split(', ')) expect(m.holds(+code), `${names} ${f}`).toBe(flags ? new Function('N', 'Z', 'C', 'V', `return ${flags}`)(N, Z, C, V) : true)
      for (const n of names.split(', ')) expect(decode(wordOf(`b.${n} .`)!).cond, n).toSatisfy((c: number) => codes.split(', ').includes(String(c)))
    }
    const [groups, places, codes, constants] = tables('formats')
    for (const [text, code] of codes.slice(1).map((r) => r.map(plain))) expect(wordOf(text), text).toBe(Number(code))
    for (const [constant, ...parts] of constants.slice(1).map((r) => r.map(plain))) { const f = decode(wordOf(`and x0, x1, #${constant}`)!).f; expect([f.N.toString(2), f.immr.toString(2).padStart(6, '0'), f.imms.toString(2).padStart(6, '0')], constant).toEqual(parts) }
    // The group of every known instruction, and the usual places of fields.
    const patterns = groups.slice(1).map((r) => plain(r[0]))
    const group = (raw: number) => { const b = ((raw >>> 25) & 15).toString(2).padStart(4, '0'); return patterns.findIndex((p) => [...p].every((c, k) => c === 'x' || c === b[k])) }
    const wanted = ['addimm logimm movw bitfield extr adr', 'b bcond cbz tbz svc brk hlt hint barrier sysreg pstate eret br', 'literal pair exclusive atomic cas casp uimm simm regoff', 'logreg addreg addext adc ccmpreg ccmpimm csel dp1 dp2 dp3'].map((t) => t.split(' '))
    const place = new Map(places.slice(1).flatMap(([names, bits]) => plain(names).split(' or ').map((n) => [n, Number(bits.split(' ').at(-1))] as const)))
    for (const [, samples] of articles.flatMap((x) => x.forms)) {
      const raw = wordOf(samples.split('\n')[0])!
      const i = decode(raw)
      if (i.kind === 'udf') continue
      if (i.kind === 'vector' || i.kind[0] === 'f') expect(groups[group(raw) + 1][1], samples).toBe(i.kind !== 'vector' || /^(ld|st)\d/.test(i.op) ? 'loads and stores' : 'floating point and NEON')
      else expect(wanted[group(raw)], i.kind).toContain(i.kind)
      let low = 32
      for (const f of fieldsOf(i)) { low -= f.bits.length; if (place.has(f.name)) expect(low, `${i.kind} ${f.name}`).toBe(place.get(f.name)) }
    }
    for (const cell of tables('ordering')[0].slice(1).flatMap((r) => r.slice(1))) { const [name, n] = plain(cell).split(' '); expect(wordOf(`dmb ${name}`), name).toBe(wordOf(`dmb #${n}`)) }
  })
  it('limits in the text hold', () => {
    for (const s of ['add x0, x1, #4095', 'add x0, x1, #16773120', 'add x0, x1, #4095, lsl #12', 'add x0, sp, x1, lsl #3', 'add x0, x1, w2, sxtw #4', 'add x0, x1, x2, lsl #63', 'and x0, x1, #0x5555555555555555', 'and x0, x1, #0xffff0000', 'and x0, x1, #0x8000000000000001', 'and x0, x1, #0xfffffffffffff00f',
      'movz x0, #65535, lsl #48', 'ldr x0, [x1, #32760]', 'ldr w0, [x1, #16380]', 'ldrb w0, [x1, #4095]', 'ldrh w0, [x1, #8190]', 'ldrsw x0, [x1, #16380]', 'ldr x0, [x1, #-256]', 'ldr x0, [x1], #255', 'ldp x0, x1, [x2, #504]', 'ldp x0, x1, [x2, #-512]', 'ldp w0, w1, [x2, #252]', 'ldp w0, w1, [x2, #-256]', 'ccmp x0, #31, #15, eq', 'hint #127', 'isb sy', 'clrex #3', 'tbnz x0, #63, .', 'ldr w0, [x1, x2, lsl #2]', 'ldr x0, [x1, x2, sxtx]',
      'tbz x0, #0, . + 32764', 'b.eq . - 1048576', 'cbz x0, . + 1048572', 'b . + 134217724', 'b . - 134217728', 'adr x0, . + 1048575', 'dsb #1', 'msr daifset, #15', 'msr spsel, #1', 'mrs x0, currentel', 'cmp x0, w1, sxtw', 'mov x0, #~7',
      'fmov d0, #0.125', 'fmov d0, #31.0', 'fmov s0, #10.0', 'ldr q0, [x1, #65520]', 'ldr b0, [x1, #4095]', 'ldr q0, [x1, x2, lsl #4]', 'ldp q0, q1, [x2, #1008]', 'ldp s0, s1, [x2, #-256]', 'ldp q0, q1, [x1], #32', 'mul v0.8h, v1.8h, v15.h[7]', 'mul v0.4s, v1.4s, v31.s[3]', 'fcvtzs x0, d0, #64', 'sshr v0.4s, v1.4s, #32', 'shl v0.4s, v1.4s, #31', 'sshll v0.8h, v1.8b, #7', 'shll v0.8h, v1.8b, #8', 'ld1 {v31.16b, v0.16b}, [x0]', 'ld1 {v0.1d}, [x0]', 'movi v0.4s, #1, lsl #24', 'mov x0, v1.d[1]']) expect(ok(s), s).toBe(true)
    for (const s of ['fmov d0, #0.0625', 'fmov d0, #32.0', 'fmov d0, #0.1', 'fmov d0, #0.0', 'ldr q0, [x1, #65536]', 'ldr q0, [x1, x2, lsl #3]', 'ldp q0, q1, [x2, #1024]', 'ldp h0, h1, [x2]', 'mul v0.8h, v1.8h, v16.h[0]', 'mul v0.2d, v1.2d, v2.2d', 'smax v0.2d, v1.2d, v2.2d', 'fcvtzs w0, d0, #33', 'shl v0.4s, v1.4s, #32', 'sshll v0.8h, v1.8b, #8', 'ld2 {v0.1d, v1.1d}, [x0]', 'ld1 {v0.16b}, [x0], #8', 'ld1 {v0.16b}, [x0, #16]', 'and v0.4s, v1.4s, v2.4s', 'eor v0.4s, #1', 'fmaxv s0, v1.2s', 'fcmlt v0.4s, v1.4s, v2.4s', 'pmull v0.1q, v1.2d, v2.2d', 'fmlal v0.4s, v1.4h, v2.4h']) expect(ok(s), s).toBe(false)
    for (const s of ['add x0, x1, #4097', 'add x0, x1, #16777216', 'add x0, x1, w2', 'add x0, x1, x2, ror #1', 'add x0, x1, w2, sxtw #5', 'and x0, x1, #5', 'and x0, x1, #0', 'and x0, x1, #-1', 'movz x0, #65536', 'movz w0, #1, lsl #32', 'ldr x0, [x1, #32768]', 'ldr w0, [x1, #16384]', 'ldrb w0, [x1, #4096]', 'ldr x0, [x1], #256', 'ldr x0, [x1, #-257]', 'ldp x0, x1, [x2, #512]',
      'ccmp x0, #32, #0, eq', 'hint #128', 'msr daifset, #16', 'msr spsel, #2', 'msr currentel, x0', 'msr mpidr_el1, x0', 'mrs x0, daifset', 'hvc #0', 'cset x0, al', 'tbz x0, #0, . + 32768', 'b.eq . + 1048576', 'b . + 134217728', 'mul x0, x1, #3', 'mvn x0, #1', 'ldr x0, [x1, x2, lsl #2]', 'ldnp x0, x1, [x2], #16', 'rev32 w0, w1', 'smull x0, x1, x2', 'and x0, sp, x1', 'ldar x0, [x1, #8]', 'ldadd x0, x1, [x2, #8]', 'casp x1, x2, x4, x5, [x0]', 'stadda x0, [x1]', 'ldapr x0, [x1]', 'fmlal v0.4s, v1.4h, v2.4h', 'orrs x0, x1, x2', 'ldrb x0, [x1]']) expect(ok(s), s).toBe(false)
  })
  it('explains every way that the simulator stops', () => {
    const stop = (source: string) => runExample(`${source}\n`).message
    const programs = ['mov x1, #0\nldr x0, [x1]', 'adr x1, .\nstr x0, [x1]', 'sub sp, sp, #8\nldr x0, [sp]', 'ldr x1, =0x20000001\nldxr x0, [x1]', 'mov x0, #2\nbr x0', 'mov x0, #0\nbr x0', 'udf #0', 'nop']
    tables('faults')[0].slice(1).forEach(([message], k) => { for (const part of plain(message).split(': ')) expect(stop(programs[k]).toLowerCase()).toContain(part.toLowerCase()) })
  })
  it('finds instructions, concepts and directives', () => {
    expect(lookup('BEQ')).toMatchObject({ id: 'b.eq' })
    expect(lookup('umulh')).toMatchObject({ id: 'smulh' })
    expect(search('.asciz').chapters.map((c) => c.id)).toEqual(['syntax'])
    expect(search('checksum').sections.flatMap((s) => s.articles.map((x) => x.id))).toEqual(['crc32b', 'crc32cb'])
  })
})
