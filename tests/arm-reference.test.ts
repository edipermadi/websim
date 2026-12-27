import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { CHANGED } from '../src/arm/articles'
import { ARM } from '../src/arm/book'
import { assemble } from '../src/core/assembler'
import { COND_NAMES } from '../src/core/bits'
import { decode } from '../src/core/decoder'
import { decodeArm } from '../src/core/decoder-arm'
import { disassemble } from '../src/core/disasm'
import { ALL_BASES } from '../src/core/encoder'
import { fieldsOf } from '../src/core/fields'
import { encodingOf, exampleSource, runExample } from '../src/thumb2'
import { THUMB } from '../src/thumb2/names'
import type { Block } from '../src/thumb2/types'

const { articles, chapters, lookup, articleFor, anchor } = ARM
const HEADER = '.cpu cortex-a15\n.fpu neon-vfpv4\n'
const strings = (b: Block): string[] => (typeof b === 'string' ? [b] : 'table' in b ? b.table.flat() : 'list' in b ? b.list : [])
const errors = (s: string) => assemble(`${HEADER}${s}\n`).errors
const word = (s: string) => {
  const r = assemble(`${HEADER}${s}\n`)
  expect(r.errors, s).toEqual([])
  const c = r.program!.code
  return (c[0] | c[1] << 8 | c[2] << 16 | c[3] << 24) >>> 0
}
const hex8 = (n: number) => n.toString(16).padStart(8, '0')
const tables = (id: string) => (lookup(id) as { blocks: Block[] }).blocks.flatMap((b) => (typeof b === 'object' && 'table' in b ? [b.table] : []))
const plain = (s: string) => s.replaceAll('`', '')
/** Adds a condition to the mnemonic of a sample, before any type suffix. */
const conditional = (s: string) => s.replace(/^((?:\w+:\s*)?)(\w+)/, '$1$2ne')

describe('ARM reference', () => {
  it('covers every mnemonic that ARM state has', () => {
    const names = articles.flatMap((x) => x.names)
    const thumbOnly = ALL_BASES.filter((b) => !names.includes(b))
    expect(thumbOnly.sort()).toEqual('addw cbnz cbz cpsid cpsie orn subw tbb tbh vcvta vcvtm vcvtn vcvtp vmaxnm vminnm vrinta vrintm vrintn vrintp vrintr vrintx vrintz vseleq vselge vselgt vselvs'.split(' '))
    const operands = ['r0, r1, #1', 'r0, 1f\n1: nop', '[pc, r0]', '[pc, r0, lsl #1]', 'i', 'r0, r1, r2', 's0, s1', 's0, s1, s2']
    for (const n of thumbOnly) for (const o of operands) for (const type of n[0] === 'v' ? ['.f32', '.s32.f32'] : ['']) expect(errors(`${n}${type} ${o}`).length, n).toBeGreaterThan(0)
    for (const neon of [true, false]) { const list = articles.filter((x) => (x.on === 'neon') === neon).flatMap((x) => x.names); expect(new Set(list).size).toBe(list.length) }
    for (const id of CHANGED) expect(lookup(id), id).toHaveProperty('id', id)
  })
  it('has working links and no text about Thumb state by accident', () => {
    const ids = [...chapters, ...articles].map((x) => x.id)
    expect(new Set(ids).size).toBe(ids.length)
    const prose = [...chapters.map((c) => [c.id, c.blocks.flatMap(strings)] as const), ...articles.map((x) => [x.id, [x.about, x.flags, ...x.notes, ...x.forms.map((f) => f[2] ?? ''), ...x.see.map((s) => `[[${s}]]`)]] as const)]
    for (const [id, list] of prose) for (const t of list) {
      expect(t.split('`').length % 2, `backticks in ${id}`).toBe(1)
      for (const m of t.matchAll(/\[\[([^\]|]+)/g)) expect(lookup(m[1]), `${id} links to ${m[1]}`).toBeDefined()
      expect(t, id).not.toMatch(/IT block|16-bit form|low registers|Cortex-M[347]|v7-M|v7E-M|plus 4\b|to stay in Thumb/)
      if ('names' in lookup(id)!) expect(t, id).not.toMatch(/`r0`-`r7`/)
    }
    for (const x of articles) { expect(x.see.map((s) => lookup(s)), x.id).not.toContain(x); for (const n of x.names) expect(lookup(anchor(x, n))).toBe(x) }
  })
  it('leaves the Thumb-2 reference alone', () => {
    for (const x of THUMB.articles) { expect(x.since, x.id).toBeUndefined(); for (const s of x.see) expect(THUMB.lookup(s), `${x.id} sees ${s}`).toBeDefined() }
    expect(THUMB.lookup('rsc')).toBeUndefined()
  })
  it.each(articles.map((x) => [x.id, x] as const))('%s: forms encode, conditions are right and the example runs', (_id, x) => {
    const seen = new Set<string>()
    for (const form of x.forms) {
      const [syntax, sample] = form
      const e = encodingOf(x, form, true)
      expect(e.error, sample).toBeUndefined()
      expect(e.size).toBe(4)
      expect(e.halves.map((h) => h.reduce((n, f) => n + f.width, 0)), syntax).toEqual([16, 16])
      expect(errors(conditional(sample)).length === 0, `${sample} conditional`).toBe(e.conditional)
      const key = `${syntax} ${e.halves.flat().map((f) => f.text).join(' ')}`
      expect(seen, 'two equal forms').not.toContain(key)
      seen.add(key)
      // Every register and constant that the syntax names must be in the diagram, except the second one of a pair.
      const drawn = new Set(e.halves.flat().map((f) => f.name))
      if (x.on !== 'neon' && x.on !== 'fp') for (const [name] of syntax.replace(/^\S+ ?/, '').matchAll(/\b(R[dnmsta]|RdLo|RdHi)\b/g)) expect(drawn, `${name} of ${syntax}`).toContain(name)
      if (/\{s\}/.test(syntax)) expect(drawn, syntax).toContain('S')
    }
    if (x.notes.includes('`pc` is not allowed.') && x.on !== 'neon') {
      const sample = x.forms[0][1]
      const m = /\br\d+\b/.exec(sample)
      if (m) expect(errors(sample.replace(m[0], 'pc')).length, `${sample} with pc`).toBeGreaterThan(0)
    }
    if (!x.example) return
    const r = runExample(exampleSource(x, true), x.show)
    if (['udf', 'bkpt'].includes(x.id)) expect(r.message).not.toBe('')
    else expect(r.ok, r.message).toBe(true)
    if (/^\s*it[te]* /m.test(x.example)) throw new Error('IT in an ARM example')
  })
  it('gives the same results as Thumb state where the example is the same', () => {
    let same = 0
    for (const x of articles) {
      const t = THUMB.articles.find((y) => y.id === x.id)
      if (!t?.example || t.example !== x.example || /\b(pc|adr|push|=f|mrs)\b/.test(x.example)) continue
      const clean = (r: ReturnType<typeof runExample>) => [r.registers, r.flags, r.output]
      expect(clean(runExample(exampleSource(x, true), x.show)), x.id).toEqual(clean(runExample(exampleSource(t), t.show)))
      same++
    }
    expect(same).toBeGreaterThan(150)
  })
  it.each(['-arm', '-dsp-arm', '-fp-arm', '-other-arm', '-neon-arm'])('draws an encoding for every instruction in encodings%s', (file) => {
    const drawn = new Map(articles.map((a) => [a, a.forms.map((f) => encodingOf(a, f, true).halves.flat().map((b) => (b.fixed ? b.text : '.'.repeat(b.width))).join(''))]))
    const fits = (p: string, bits: string) => p.length === 32 && [...p].every((c, k) => c === '.' || c === bits[k])
    const missing: string[] = []
    let checked = 0
    for (const [source, code] of JSON.parse(readFileSync(`tests/fixtures/encodings${file}.json`, 'utf8')) as [string, string][]) {
      if (!/^[0-9a-f]{8}$/.test(code) || source.startsWith('.thumb')) continue
      const b = code.match(/../g)!.map((h) => parseInt(h, 16))
      const w = (b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24) >>> 0
      const text = disassemble(decodeArm(w), { address: 0 }).mnemonic
      const x = articles.filter((a) => [articleFor(text), articleFor(text, true)].some((n) => n && lookup(n) === a))
      checked++
      if (!x.some((a) => drawn.get(a)!.some((p) => fits(p, w.toString(2).padStart(32, '0'))))) missing.push(`${source} (${text})`)
    }
    expect(checked).toBeGreaterThan(50)
    expect(missing).toEqual([])
  })
  it('chapter code assembles, and programs print what they say', () => {
    let ran = 0
    for (const c of chapters) for (const b of c.blocks) {
      if (typeof b !== 'object' || !('code' in b)) continue
      expect(errors(b.code), c.id).toEqual([])
      if (!b.run) continue
      expect(b.code).toMatch(/^\.cpu cortex-a15\n/)
      expect(b.code).not.toMatch(/^\.cpu cortex-a15\n(\.fpu.*\n)?\.thumb/)
      const r = runExample(`${b.code}\n`)
      expect(r.ok, r.message).toBe(true)
      const want = [...b.code.matchAll(/@ print (?!the)(\S+)/g)].map((m) => m[1]).join('')
      expect(r.output.replaceAll('second entry: ', ''), c.id).toBe(want)
      ran++
    }
    expect(ran).toBe(13)
  })
  it('tables of encodings are right', () => {
    let rows = 0
    for (const c of chapters) for (const t of tables(c.id)) {
      const at = t[0].indexOf('Encoding')
      if (at < 0) continue
      for (const r of t.slice(1)) {
        const w = word(plain(r[0]))
        expect(hex8(w), r[0]).toBe(plain(r[at]))
        const drawn = fieldsOf(w, 4, true)!
        for (const [, name, bits] of (r[2] ?? '').matchAll(/(R[dnm]) = `(\d+)`/g)) expect(drawn.find((f) => f.name === name)?.bits, `${r[0]} ${name}`).toBe(bits)
        if (r[0][1] === 'v') expect(r[2].replace('; Q = 1', '')).toBe(`D = ${w >> 22 & 1}, Vd = ${w >> 12 & 15}; N = ${w >> 7 & 1}, Vn = ${w >> 16 & 15}; M = ${w >> 5 & 1}, Vm = ${w & 15}`)
        if (t[0][2] === 'rot') expect([parseInt(r[2]), Number(plain(r[3]))]).toEqual([w >> 8 & 15, w & 255])
        if (t[0][1] === 'List bits') expect(r[1].split(', ').reduce((n, b) => n + 2 ** +b, 0)).toBe(w & 0xffff)
        rows++
      }
    }
    expect(rows).toBe(18)
  })
  it('conditions, operations, shifts, masks and directions have the codes shown', () => {
    const [conds] = tables('conditional')
    for (const [a, b, c, d] of conds.slice(1)) for (const [bits, name] of [[a, b], [c, d]]) if (!name.startsWith('no')) expect([...name.matchAll(/`(\w+)`/g)].map((m) => COND_NAMES.indexOf(m[1] as never)), name).toContain(parseInt(plain(bits), 2))
    const ops = tables('layout')[1].slice(1).flatMap(([a, b, c, d]) => [[a, b], [c, d]])
    expect(ops.length).toBe(16)
    for (const [bits, name] of ops) { const n = /\[\[(\w+)/.exec(name)![1]; expect(word(/^(tst|teq|cmp|cmn|mov|mvn)$/.test(n) ? `${n} r0, #1` : `${n} r0, r1, #1`) >>> 21 & 15, n).toBe(parseInt(plain(bits), 2)) }
    for (const [suffix, , , pu] of tables('block-transfer')[0].slice(1)) for (const n of ['ldm', 'stm']) expect(word(`${n}${plain(suffix)} r0, {r1}`) >>> 23 & 3, suffix).toBe(parseInt(plain(pu), 2))
    for (const row of tables('block-transfer')[1].slice(1)) for (const cell of row.slice(1)) { const [a, b] = plain(cell).split(' = '); expect(word(`${a} r0!, {r1, r2}`), cell).toBe(word(`${b} r0!, {r1, r2}`)) }
    for (const [name, mask] of tables('special-registers')[1].slice(1)) expect(word(`msr ${plain(name)}, r0`) >>> 18 & 3, name).toBe(parseInt(plain(mask), 2))
    for (const [name, bits] of tables('operand2')[1].slice(1)) { const n = plain(name); expect(word(`mov r0, r1, ${n}${n === 'rrx' ? '' : ' #3'}`) >>> 5 & 3, n).toBe(parseInt(plain(bits), 2)) }
    expect(word('lsr r0, r1, #32') >>> 7 & 31).toBe(0)
    // Too far for code memory, so checked against the formula in the text.
    const distances = [0x1000, -8, -0x2000000, 0x1fffffc]
    tables('branch-offsets')[1].slice(1).forEach((r, k) => { expect(plain(r[1])).toBe(`0x${(distances[k] >> 2 & 0xffffff).toString(16).padStart(6, '0')}`); expect(plain(r[2])).toBe(`eb${plain(r[1]).slice(2)}`) })
    expect(word('1: bl 1b')).toBe(0xebfffffe)
  })
  it.each([
    ['add r0, r1, #-4', 'sub r0, r1, #4'], ['cmp r0, #-2', 'cmn r0, #2'], ['and r0, r0, #0xffffff00', 'bic r0, r0, #0xff'], ['mov r0, #1234', 'movw r0, #1234'], ['ldr r0, =200', 'mov r0, #200'],
    ['mov r0, r1, lsl r2', 'lsl r0, r1, r2'], ['mov r0, r1, ror #3', 'ror r0, r1, #3'], ['neg r0, r1', 'rsb r0, r1, #0'], ['push {r4, lr}', 'stmdb sp!, {r4, lr}'], ['pop {r4, pc}', 'ldm sp!, {r4, pc}'], ['push {r4}', 'str r4, [sp, #-4]!'], ['pop {r4}', 'ldr r4, [sp], #4'],
    ['msr cpsr_f, r0', 'msr apsr_nzcvq, r0'], ['msr cpsr_s, r0', 'msr apsr_g, r0'], ['msr cpsr_fs, r0', 'msr apsr_nzcvqg, r0'], ['mrs r0, cpsr', 'mrs r0, apsr'],
  ])('notes hold: %s is %s', (one, other) => { expect(word(one)).toBe(word(other)) })
  it('limits hold', () => {
    for (const s of ['mov r0, #0x101000', 'and r0, r1, #0x1fe', 'and r0, r1, #0x101', 'ldrh r0, [r1, #256]', 'ldrh r0, [r1, r2, lsl #1]', 'ldr r0, [r1, #4096]', 'ldrd r1, r2, [r3]', 'ldrd r0, r2, [r3]', 'ldrex r0, [r1, #4]', 'movs pc, lr', 'ldm r0!, {r0, r1}', 'add r0, r1, r2, lsl pc', 'svc #0x1000000', 'swp r0, r1, [r1]', 'ldrt r0, [r1, #4]', 'str r0, 1f\n1: nop', 'ldrb pc, [r0]', 'strb pc, [r0]', 'ldrt pc, [r0]', 'ldrex pc, [r0]', 'strex r0, pc, [r1]', 'ldrex r0, [pc]', 'ldrexd r0, r1, [pc]', 'strexd pc, r0, r1, [r2]']) expect(errors(s).length, s).toBeGreaterThan(0)
    for (const s of ['ldr pc, [pc, r0, lsl #2]', 'add pc, pc, r0, lsl #2', 'mov pc, lr', 'adr r0, 1f\n.space 1024\n1: nop', 'ldrsb r0, [r1], -r2', 'subsgt r0, r0, r1', 'str r0, [r1, r2, ror #3]!']) expect(errors(s), s).toEqual([])
  })
  it.each([['addseq', 'add'], ['bls', 'b'], ['bleq', 'bl'], ['smlalsne', 'smlal'], ['rscs', 'rsc'], ['ldmibne', 'ldmib'], ['swpb', 'swp'], ['vadd.f32', 'vadd'], ['ldrsht', 'ldrt'], ['blt', 'b'], ['movw', 'movw']])('finds %s', (m, want) => {
    const name = articleFor(m)
    expect(name && lookup(name)!.id).toBe(want)
  })
  it('the bit view tells bkpt from bx and swpb from ldrh', () => {
    expect(fieldsOf(word('bkpt #65535'), 4, true)!.filter((f) => f.name === 'imm').map((f) => f.bits).join('')).toBe('1'.repeat(16))
    expect(fieldsOf(word('swpb r8, r9, [r10]'), 4, true)!.some((f) => f.name === 'imm')).toBe(false)
    expect(fieldsOf(word('bx r3'), 4, true)!.some((f) => f.name === 'Rm')).toBe(true)
  })
  it('Thumb decoding is still separate', () => { expect(disassemble(decode(0xb530, 0), { address: 0 }).mnemonic).toBe('push') })
})
