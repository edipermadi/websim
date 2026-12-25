import { describe, expect, it } from 'vitest'
import { assemble } from '../src/core/assembler'
import { ALL_BASES } from '../src/core/encoder'
import { NEON_BASES } from '../src/core/encoder-neon'
import { VFP_BASES } from '../src/core/encoder-vfp'
import { ARTICLES, CHAPTERS, articleFor, encodingOf, exampleSource, lookup, runExample } from '../src/thumb2'
import { HEADERS, type Block } from '../src/thumb2/types'

const text = (b: Block): string => (typeof b === 'string' ? b : 'table' in b ? b.table.flat().join(' ') : 'list' in b ? b.list.join(' ') : '')
const accepts = (cpu: string, sample: string) => !assemble(`${cpu}${sample}\n`).errors.length

describe('Thumb-2 reference', () => {
  it('covers every Thumb mnemonic except NEON, once', () => {
    const arm = 'rsc swp swpb ldmib ldmed ldmda ldmfa stmib stmfa stmda stmed'.split(' ')
    const want = ALL_BASES.filter((b) => !arm.includes(b) && !(NEON_BASES.includes(b) && !VFP_BASES.includes(b)))
    const have = ARTICLES.flatMap((x) => x.names)
    expect([...have].sort()).toEqual([...new Set([...want, 'it'])].sort())
    for (const b of arm) expect(accepts('', `${b} r0, {r1}`), b).toBe(false)
  })
  it('has unique ids and working links', () => {
    const ids = [...CHAPTERS.map((c) => c.id), ...ARTICLES.map((x) => x.id)]
    expect(new Set(ids).size).toBe(ids.length)
    const prose = [...CHAPTERS.map((c) => [c.id, c.blocks.map(text).join(' ')]), ...ARTICLES.map((x) => [x.id, [x.about, x.flags, ...x.notes, ...x.forms.map((f) => f[2] ?? ''), ...x.see.map((s) => `[[${s}]]`)].join(' ')])]
    for (const [id, t] of prose) {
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
    const r = runExample(exampleSource(x))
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
  it('chapter code assembles', () => {
    for (const c of CHAPTERS) for (const b of c.blocks) if (typeof b === 'object' && 'code' in b) expect(assemble(`${b.code}\n`).errors, c.id).toEqual([])
  })
  it.each([['addseq.w', 'add'], ['adds', 'add'], ['bls', 'b'], ['bl', 'bl'], ['ittet', 'it'], ['muls', 'mul'], ['teq', 'teq'], ['vcvtr.s32.f32', 'vcvt'], ['uqsub8ne', 'ssub8'], ['smlalbb', 'smlalbb'], ['lsls.w', 'lsl'], ['svc', 'svc'], ['mrs', 'mrs'], ['vmls.f32', 'vmla'], ['vand', null], ['blt', 'b']])('finds %s', (m, want) => {
    const name = articleFor(m)
    const hit = name && lookup(name)
    expect(hit ? hit.id : null).toBe(want)
  })
})
