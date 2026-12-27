import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { assemble } from '../src/core/assembler'
import { ALL_BASES } from '../src/core/encoder'
import { NEON_BASES } from '../src/core/encoder-neon'
import { decode } from '../src/core/decoder'
import { disassemble } from '../src/core/disasm'
import { fieldsOf } from '../src/core/fields'
import { SYSREGS } from '../src/core/sysregs'
import { CFSR, EXCEPTION_NAMES } from '../src/core/system'
import { ENTRIES } from '../src/core/neon-table'
import { encodingOf, exampleSource, runExample } from '../src/thumb2'
import { THUMB } from '../src/thumb2/names'
import { HEADERS, type Block } from '../src/thumb2/types'

const { articles: ARTICLES, chapters: CHAPTERS, anchor, articleFor, lookup, search } = THUMB
const text = (b: Block): string => (typeof b === 'string' ? b : 'table' in b ? b.table.flat().join(' ') : 'list' in b ? b.list.join(' ') : '')
const accepts = (cpu: string, sample: string) => !assemble(`${cpu}${sample}\n`).errors.length

describe('Thumb-2 reference', () => {
  it('covers every Thumb mnemonic once, or twice if NEON shares it', () => {
    const arm = 'rsc swp swpb ldmib ldmed ldmda ldmfa stmib stmfa stmda stmed'.split(' ')
    const want = ALL_BASES.filter((b) => !arm.includes(b))
    const names = (neon: boolean) => ARTICLES.filter((x) => (x.on === 'neon') === neon).flatMap((x) => x.names)
    const scalar = names(false), vector = names(true)
    for (const list of [scalar, vector]) expect(new Set(list).size).toBe(list.length)
    expect([...new Set([...scalar, ...vector])].sort()).toEqual([...new Set([...want, 'it'])].sort())
    expect([...vector].sort()).toEqual([...new Set([...NEON_BASES, 'vmov'])].sort())
    for (const b of arm) expect(accepts('', `${b} r0, {r1}`), b).toBe(false)
  })
  it('has unique ids and working links', () => {
    const ids = [...CHAPTERS.map((c) => c.id), ...ARTICLES.map((x) => x.id)]
    expect(new Set(ids).size).toBe(ids.length)
    const prose = [...CHAPTERS.map((c) => [c.id, c.blocks.map(text).join(' ')]), ...ARTICLES.map((x) => [x.id, [x.about, x.flags, ...x.notes, ...x.forms.map((f) => f[2] ?? ''), ...x.see.map((s) => `[[${s}]]`)].join(' ')])]
    for (const [id, t] of prose) {
      expect(t, `link inside bold in ${id}`).not.toMatch(/\*\*[^*]*(\[\[|`)[^*]*\*\*(?=[ .,]|$)/)
      expect(t.split('`').length % 2, `backticks in ${id}`).toBe(1)
      for (const m of t.matchAll(/\[\[([^\]|]+)/g)) expect(lookup(m[1]), `${id} links to ${m[1]}`).toBeDefined()
    }
    for (const x of ARTICLES) expect(x.see.map((s) => lookup(s)), x.id).not.toContain(x)
  })
  it.each(ARTICLES.map((x) => [x.id, x] as const))('%s: forms encode and the example runs', (_id, x) => {
    for (const form of x.forms) {
      const [syntax, sample] = form
      const e = encodingOf(x, form)
      expect(e.error, sample).toBeUndefined()
      expect(e.halves.flat().reduce((n, f) => n + f.width, 0), syntax).toBe(e.size * 8)
    }
    if (!x.example) return
    const r = runExample(exampleSource(x), x.show)
    if (['udf', 'bkpt'].includes(x.id)) expect(r.message).not.toBe('')
    else expect(r.ok, r.message).toBe(true)
  })
  it.each(ARTICLES.map((x) => [x.id, x] as const))('%s: is available where the article says', (_id, x) => {
    const sample = x.forms[0][1]
    const m3 = accepts('.cpu cortex-m3\n', sample), a15 = accepts(HEADERS.a, sample)
    expect(m3).toBe(x.on === 'base' || x.on === 'm')
    expect(a15).toBe(x.on !== 'm' && x.on !== 'fpv5')
  })
  it.each([
    ['cmp r0, #-2', 'cmn r0, #2'], ['add r0, r1, #-4', 'sub r0, r1, #4'], ['mov r0, #1234', 'movw r0, #1234'], ['mov r0, #0xffffff00', 'mvn r0, #0xff'], ['ldr r0, =200', 'mov r0, #200'],
    ['mov r0, r1, lsl #3', 'lsl r0, r1, #3'], ['neg r0, r1', 'rsb r0, r1, #0'], ['stmdb sp!, {r4, lr}', 'push {r4, lr}'], ['ldmfd r0!, {r8, r9}', 'ldmia r0!, {r8, r9}'], ['ldmea r0, {r1, r2}', 'ldmdb r0, {r1, r2}'],
  ])('notes hold: %s is %s', (one, other) => { expect(assemble(one).program?.code).toEqual(assemble(other).program?.code) })
  it('accepts the directives and operands the text mentions', () => {
    for (const s of ['.cpu cortex-m4\n.fpu fpv4-sp-d16\nvldr s0, =0x3f8ccccd', 'ldr r0, =0x12345678\nbx lr\n.ltorg\nnop', 'yield.w\nwfe.w\nwfi.w\nsev.w', 'mrs r0, basepri_max\nmrs r1, control', '.cpu cortex-a15\n.thumb\nmrs r0, cpsr', '.cpu cortex-m7\n.fpu fpv5-d16\nvcvt.f64.f32 d0, s1\nvcvt.f32.f64 s0, d1\nvadd.f64 d0, d1, d2', '.cpu cortex-m4\nmsr apsr_g, r0\nmsr apsr_nzcvqg, r0', 'add pc, r0', 'sbc r0, r0, r0']) expect(assemble(`${s}\n`).errors, s).toEqual([])
    for (const s of ['.cpu cortex-m3\nmsr apsr_g, r0', 'it eq\ncbz r0, 1f\n1:', 'it eq\ncpsid i', 'cmp r0, r1, lsl r2', 'push {sp}', 'push {pc}', 'pop {sp}', 'push {r0, sp}', 'pop {r0, sp}', 'pop {lr, pc}', 'mlas r0, r1, r2, r3']) expect(assemble(`${s}\n`).errors.length, s).toBeGreaterThan(0)
  })
  it.each([['directives', ['second entry: 200', '10', '27', '9']], ['calls', ['120', '21', '42']], ['neon', ['204']], ['exceptions', ['']], ['interrupts', ['3', '0x00010000']]])('programs in %s print what they say', (id, want) => {
    const page = CHAPTERS.find((c) => c.id === id)!
    const results = page.blocks.flatMap((b) => (typeof b === 'object' && 'code' in b && b.run ? [runExample(`${b.code}\n`)] : []))
    expect(results.map((r) => r.output.trim())).toEqual(want)
    expect(results.every((r) => r.ok)).toBe(true)
  })
  it('the directives chapter matches the assembler', () => {
    const cells = CHAPTERS.find((c) => c.id === 'directives')!.blocks.flatMap((b) => (typeof b === 'object' && 'table' in b ? b.table.slice(1).map((r) => r[0]) : []))
    const named = [...new Set(cells.join(' ').match(/\.[a-z_0-9]+/g))]
    expect(named.length).toBeGreaterThan(40)
    const args: Record<string, string> = { '.section': '.rodata', '.fill': '2, 4, 7', '.ascii': '"a"', '.asciz': '"a"', '.string': '"a"', '.equ': 'a, 1', '.set': 'a, 1', '.equiv': 'a, 1', '.type': 'f, %function', '.global': 'f', '.globl': 'f', '.cpu': 'cortex-m4', '.arch': 'armv7-m', '.fpu': 'fpv4-sp-d16', '.code': '16', '.syntax': 'unified', '.macro': 'm\n.endm', '.irp': 'x, 1\n.endr', '.irpc': 'x, 1\n.endr', '.rept': '1\n.endr', '.if': '1\n.endif', '.ifdef': 'x\n.endif', '.ifndef': 'x\n.endif', '.ifb': '\n.endif', '.ifnb': 'x\n.endif', '.ifc': 'x, y\n.endif', '.ifnc': 'x, y\n.endif' }
    const bare = ['.text', '.data', '.bss', '.even', '.thumb_func', '.thumb', '.arm', '.ltorg', '.pool', '.end']
    for (const d of named) expect(assemble(`nop\n${d} ${args[d] ?? (bare.includes(d) ? '' : '1')}\n`).errors, d).toEqual([])
    for (const d of ['.macro m', '.rept 2', '.if 1', '.include "a"', '.org 4', '.quad 1', '.cpu cortex-m4\n.arm']) expect(assemble(`nop\n${d}\n`).errors.length, d).toBeGreaterThan(0)
    const same = (a: string, b: string) => expect(assemble(`${a}\n`).program?.code, a).toEqual(assemble(`${b}\n`).program?.code)
    same('ldr r0, =f\nbx r0\n.thumb_func\nf: nop', 'ldr r0, =f+1\nbx r0\nf: nop')
    same('ldr r0, =f\nbx r0\n.type f, %function\nf: nop', 'ldr r0, =f+1\nbx r0\nf: nop')
    same('.equ a, 1\nmovs r0, #a\n.equ a, 2\nmovs r1, #a', 'movs r0, #1\nmovs r1, #2')
    same('nop\n.align 2\nnop', 'nop\nnop\nnop')
    expect(assemble('.byte 1\n.word 2\n').program?.code.length).toBe(5)
    expect(assemble('.cpu cortex-a15\nnop\n').program?.code.length).toBe(4)
  })
  it.each([['.word', 'directives'], ['ltorg', 'directives'], ['asciz', 'directives'], ['calling', 'calls']])('search finds %s', (q, want) => { expect(search(q).chapters.map((c) => c.id)).toContain(want) })
  it('has a syntax form for every NEON opcode and type', () => {
    for (const e of ENTRIES) {
      const x = ARTICLES.find((a) => a.on === 'neon' && a.names.includes(e.name))!
      const syntax = x.forms.filter((f) => f[0].split(/[. ]/)[0] === e.name)
      expect(syntax.some((f) => (e.type ? f[0].includes(`.${e.type} `) || f[2]?.includes(`\`${e.type}\``) : !f[0].split(' ')[0].includes('.'))), `${e.name}.${e.type}`).toBe(true)
    }
  })
  it('draws NEON fields that fit the bits', () => {
    // Every type of a form must agree with the bits its diagram calls fixed.
    const forms = ARTICLES.filter((x) => x.on === 'neon').flatMap((x) => x.forms.map((f) => [x, f] as const))
    let compared = 0
    for (const [x, form] of forms) {
      const base = encodingOf(x, form).halves.flat()
      for (const [, type] of (form[2] ?? '').matchAll(/`([suifp]?\d+(?:\.[suf]\d+)?)`/g)) {
        const sample = form[1].replace(/^(\w+)\.[\w.]+/, `$1.${type}`).replace(/#8$/, type === 'i16' ? '#16' : type === 'i32' ? '#32' : '#8').replace('#0x1200', type === 'i8' ? '#0x12' : type === 'i64' ? '#0xff00' : type === 'f32' ? '#1.0' : '#0x1200')
        const r = assemble(`${HEADERS.neon}${sample}\n`)
        if (r.errors.length) { expect(/\[/.test(sample) || type.endsWith('.f32') || type.startsWith('f32.'), `${sample}: ${r.errors[0].message}`).toBe(true); continue }
        const c = r.program!.code
        const bits = (((c[1] << 24) | (c[0] << 16) | (c[3] << 8) | c[2]) >>> 0).toString(2).padStart(32, '0')
        let at = 0
        for (const f of base) { if (f.fixed && !(form[0].startsWith('vmov.type'))) expect(bits.slice(at, at + f.width), `${sample} in ${form[0]}`).toBe(f.text); at += f.width }
        compared++
      }
    }
    expect(compared).toBeGreaterThan(300)
  })
  it('the distances in branch-offsets encode as shown', () => {
    // Beyond the size of code memory, so checked against the text with the formula it gives.
    const rows = CHAPTERS.find((c) => c.id === 'branch-offsets')!.blocks.flatMap((b) => (typeof b === 'object' && 'table' in b && b.table[0].length === 5 ? b.table.slice(1) : []))
    const want = [0x1000, -4, 0x400000, -0x1000000, 0xfffffe]
    rows.forEach((r, k) => {
      const [hi, lo] = r[4].match(/[0-9a-f]{4}/g)!.map((h) => parseInt(h, 16))
      const s = (hi >> 10) & 1, j1 = (lo >> 13) & 1, j2 = (lo >> 11) & 1
      const i1 = 1 ^ j1 ^ s, i2 = 1 ^ j2 ^ s
      expect(-s * 2 ** 24 + (i1 << 23) + (i2 << 22) + ((hi & 1023) << 12) + ((lo & 2047) << 1)).toBe(want[k])
      expect([r[1], r[2], r[3]]).toEqual([String(s), `${i1} ${i2}`, `${j1} ${j2}`])
    })
    expect(rows.length).toBe(5)
  })
  it('the exception chapters match the simulator', () => {
    const tables = (id: string) => CHAPTERS.find((c) => c.id === id)!.blocks.flatMap((b) => (typeof b === 'object' && 'table' in b ? [b.table.slice(1)] : []))
    const code = CHAPTERS.find((c) => c.id === 'exceptions')!.blocks.flatMap((b) => (typeof b === 'object' && 'code' in b ? [b.code] : []))[0]
    expect(runExample(`${code}\n`).message).toBe('Program returned. r0 = 42')
    const [vectors] = tables('exceptions')
    for (const [n, name, offset] of vectors.slice(0, -1)) {
      expect(EXCEPTION_NAMES[+n]).toBe(name)
      expect(+offset.replaceAll('`', ''), name).toBe(4 * +n)
    }
    const [, bits] = tables('interrupts')
    expect(bits.map(([bit, name]) => [name, 2 ** +bit])).toEqual(Object.entries(CFSR).filter(([name]) => name !== 'BFARVALID'))
  })
  it('special-registers shows the real numbers', () => {
    const [regs, masks] = CHAPTERS.find((c) => c.id === 'special-registers')!.blocks.flatMap((b) => (typeof b === 'object' && 'table' in b ? [b.table.slice(1)] : []))
    const code = (s: string) => assemble(`.cpu cortex-m4\n${s}\n`).program!.code
    expect(regs.map((r) => r[0].slice(1, -1)).sort()).toEqual(Object.keys(SYSREGS).sort())
    for (const [name, number] of regs) expect(code(`mrs r0, ${name.slice(1, -1)}`)[2], name).toBe(+number)
    for (const [name, mask] of masks) expect((code(`msr ${name.slice(1, -1)}, r0`)[3] >> 2 & 3).toString(2).padStart(2, '0'), name).toBe(mask.slice(1, -1))
  })
  it.each(['', '-dsp-thumb', '-fp-thumb', '-other-thumb', '-neon-thumb'])('draws an encoding for every instruction in encodings%s', (file) => {
    const drawn = new Map(ARTICLES.map((a) => [a, a.forms.map((f) => encodingOf(a, f).halves.flat().map((b) => (b.fixed ? b.text : '.'.repeat(b.width))).join(''))]))
    const fits = (p: string, bits: string) => p.length === bits.length && [...p].every((c, k) => c === '.' || c === bits[k])
    const missing: string[] = []
    let checked = 0
    for (const [source, hex] of JSON.parse(readFileSync(`tests/fixtures/encodings${file}.json`, 'utf8')) as [string, string][]) {
      const conditional = source.startsWith('it')
      if (!/^([0-9a-f]{4}){1,3}$/.test(hex) || source.startsWith('.')) continue
      const bytes = hex.match(/../g)!.slice(conditional ? 2 : 0).map((b) => parseInt(b, 16))
      if (bytes.length > 4) continue
      // The mnemonic comes from the bits, because the assembler may pick another instruction than the source names.
      const text = disassemble(decode(bytes[0] | (bytes[1] << 8), (bytes[2] ?? 0) | ((bytes[3] ?? 0) << 8)), { address: 0 }).mnemonic
      const x = ARTICLES.filter((a) => [articleFor(text), articleFor(text, true)].some((n) => n && lookup(n) === a))
      const bits = [1, 0, 3, 2].slice(0, bytes.length).map((k) => bytes[k].toString(2).padStart(8, '0')).join('')
      checked++
      if (!x.some((a) => drawn.get(a)!.some((p) => fits(p, bits)))) missing.push(`${source} (${text})`)
    }
    expect(checked).toBeGreaterThan(50)
    expect(missing).toEqual([])
  })
  it('register-fields shows real encodings and field values', () => {
    const rows = CHAPTERS.find((c) => c.id === 'register-fields')!.blocks.flatMap((b) => (typeof b === 'object' && 'table' in b && b.table[0][1] === 'Encoding' ? b.table.slice(1) : []))
    expect(rows.length).toBe(6)
    for (const [source, code, fields] of rows) {
      const text = source.replaceAll('`', '')
      const c = assemble(`${text[0] === 'v' ? HEADERS.neon : ''}${text}\n`).program!.code
      const half = Array.from({ length: c.length / 2 }, (_, k) => c[2 * k] | (c[2 * k + 1] << 8))
      expect(half.map((h) => h.toString(16).padStart(4, '0')).join(' '), text).toBe(code.replaceAll('`', ''))
      if (text[0] === 'v') {
        const [a, b] = half
        const want = `D = ${(a >> 6) & 1}, Vd = ${b >> 12}; N = ${(b >> 7) & 1}, Vn = ${a & 15}; M = ${(b >> 5) & 1}, Vm = ${b & 15}`
        expect(fields.replace('; Q = 1', ''), text).toBe(want)
      } else {
        const drawn = fieldsOf(half.length === 2 ? half[0] * 65536 + half[1] : half[0], c.length as 2 | 4)!
        for (const [, name, first, second] of fields.matchAll(/(R[dnm]) = `(\d+)`(?: and `(\d+)`)?/g)) expect(drawn.filter((f) => f.name === name).map((f) => f.bits), `${text} ${name}`).toEqual(second ? [first, second] : [first])
      }
    }
  })
  it('register-lists shows real encodings', () => {
    const rows = CHAPTERS.find((c) => c.id === 'register-lists')!.blocks.flatMap((b) => (typeof b === 'object' && 'table' in b && b.table[0][2] === 'Encoding' ? b.table.slice(1) : []))
    const encode = (s: string) => { const c = assemble(`${s}\n`).program!.code; return Array.from({ length: c.length / 2 }, (_, k) => (c[2 * k] | (c[2 * k + 1] << 8)).toString(16).padStart(4, '0')).join(' ') }
    for (const [source, , code] of rows) expect(encode(source.replaceAll('`', '')), source).toBe(code.replaceAll('`', ''))
    expect(rows.length).toBe(5)
    expect(encode('ldm r0!, {r5, r3, r1}')).toBe('c82a')
    expect(encode('ldm r0, {r1, r2}')).toBe('e890 0006')
    expect(encode('ldm r0, {r0, r1}')).toBe('c803')
    expect(encode('ldm r8!, {r1}')).toBe(encode('ldr r1, [r8], #4'))
    expect(encode('ldm r0!, {r1}')).toBe('c802')
  })
  it('shows NEON results and links shared names', () => {
    for (const x of ARTICLES) expect(!!x.show, x.id).toBe(x.on === 'neon')
    expect(articleFor('vadd.i16', true)).toBe('vadd-neon')
    expect(articleFor('vqadd.u8', true)).toBe('vqadd')
    expect(lookup('vadd')).not.toBe(lookup('vadd-neon'))
    for (const x of ARTICLES) for (const n of x.names) expect(lookup(anchor(x, n))).toBe(x)
  })
  it('chapter code assembles', () => {
    for (const c of CHAPTERS) for (const b of c.blocks) if (typeof b === 'object' && 'code' in b) expect(assemble(`${b.code}\n`).errors, c.id).toEqual([])
  })
  it.each([['addseq.w', 'add'], ['adds', 'add'], ['bls', 'b'], ['bl', 'bl'], ['ittet', 'it'], ['muls', 'mul'], ['teq', 'teq'], ['vcvtr.s32.f32', 'vcvt'], ['uqsub8ne', 'ssub8'], ['smlalbb', 'smlalbb'], ['lsls.w', 'lsl'], ['svc', 'svc'], ['mrs', 'mrs'], ['vmls.f32', 'vmla'], ['vand', 'vand'], ['vadd.f32', 'vadd'], ['blt', 'b']])('finds %s', (m, want) => {
    const name = articleFor(m)
    const hit = name && lookup(name)
    expect(hit ? hit.id : null).toBe(want)
  })
})
