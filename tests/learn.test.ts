import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { check } from '../src/learn/check'
import { layout } from '../src/learn/frame'
import { junk } from '../src/learn/reproduce'
import { EXERCISES, LESSONS } from '../src/learn/lessons'
import { assemble } from '../src/core/assembler'
import { Machine, RAM_BASE } from '../src/core/machine'
import { examples } from '../src/examples'
import { runExample } from '../src/thumb2'
import { ARM } from '../src/arm/book'
import { THUMB } from '../src/thumb2/names'
import type { Block } from '../src/thumb2/types'

const strings = (b: Block): string[] => (typeof b === 'string' ? [b] : 'table' in b ? b.table.flat() : 'list' in b ? b.list : [])
const exercise = (id: string) => EXERCISES.find((x) => x.id === id)!
/** The solution of an exercise with a part replaced. */
const altered = (id: string, from: string | RegExp, to: string) => {
  const x = exercise(id)
  const s = x.solution.replace(from, to)
  expect(s).not.toBe(x.solution)
  return check(x, s)
}
/** GCC prints the full path of a file it has, so this also tells whether newlib is there. */
const hasTools = ['make', 'qemu-system-arm'].every((t) => spawnSync(t, ['--version']).status === 0) && isAbsolute(spawnSync('arm-none-eabi-gcc', ['-mcpu=cortex-m3', '-mthumb', '-print-file-name=rdimon.specs'], { encoding: 'utf8' }).stdout ?? '')
const failure = (r: ReturnType<typeof check>) => r.results.find((x) => !x.ok)?.text ?? ''

describe('course', () => {
  it('has unique names and working links', () => {
    for (const ids of [LESSONS.map((l) => l.id), EXERCISES.map((x) => x.id)]) expect(new Set(ids).size).toBe(ids.length)
    for (const l of LESSONS) {
      const text = [l.goal, ...l.blocks.flatMap(strings), ...l.quiz.flat(), ...l.exercises.flatMap((x) => [x.task, x.hint])]
      for (const t of text) {
        expect(t.split('`').length % 2, `backticks in ${l.id}: ${t}`).toBe(1)
        expect(t, 'code inside bold text').not.toMatch(/\*\*[^*]*`[^*]*\*\*(?=[ .,]|$)/)
        for (const m of t.matchAll(/\[\[([^\]|]+)/g)) expect((l.arm ? ARM : THUMB).lookup(m[1]), `${l.id} links to ${m[1]}`).toBeDefined()
        for (const m of t.matchAll(/example "([^"]+)"/g)) expect(examples.map((e) => e.title), l.id).toContain(m[1])
      }
    }
  })
  it.each(LESSONS.map((l) => [l.id, l] as const))('programs in %s print what they say', (_id, l) => {
    for (const b of l.blocks) {
      if (typeof b !== 'object' || !('code' in b)) continue
      if (!b.run) { expect(b.code).not.toMatch(/\bsvc\b/); continue }
      const r = runExample(`${b.code}\n`)
      expect(r.ok, r.message).toBe(true)
      expect(r.output.replaceAll(' ', '')).toBe([...b.code.matchAll(/@ print (\S+)/g)].map((m) => m[1]).join(''))
    }
  })
  it.each(EXERCISES.map((x) => [x.id, x] as const))('%s: the solution passes and the starter does not', (_id, x) => {
    const solved = check(x, x.solution)
    expect(solved.errors).toEqual([])
    expect(solved.results.filter((r) => !r.ok)).toEqual([])
    expect(solved.results.length).toBeGreaterThan(0)
    const begun = check(x, x.starter)
    expect(begun.errors).toEqual([])
    expect(begun.ok).toBe(false)
    for (const s of [x.starter, x.solution]) for (const line of s.split('\n')) expect(line.length, line).toBeLessThan(80)
    // The sample call at the top must work too, and print what its comment says.
    const sample = runExample(x.solution)
    expect(sample.ok, sample.message).toBe(true)
    const should = /@ should print (\S+)/.exec(x.solution)
    if (should) expect(sample.output).toBe(should[1])
  })
  it('explains what is wrong', () => {
    expect(failure(altered('smaller', 'ble', 'bge'))).toBe('smaller(20, 8): should return 8, but returned 20.')
    expect(failure(altered('sum-to', 'subs', 'adds'))).toMatch(/still running after 200,000/)
    expect(failure(altered('sum-of-squares', '        push    {r4, lr}\n', ''))).not.toBe('')
    expect(failure(altered('largest', /movgt +r2, r3/, 'movgt r2, r1'))).toMatch(/largest\(\[3, 17, -40, 8, 12\], 5\): should return 17/)
    expect(failure(altered('upper', '#0x20', '#0x21'))).toMatch(/memory should hold "ROUTE 66, WEST" afterwards, but holds "/)
    expect(failure(altered('green', /bx +lr/, 'svc #0'))).toMatch(/ended inside the function/)
    expect(failure(altered('perimeter', /bx +lr/, 'movs r5, #0\n bx lr'))).toMatch(/result is right, but r5 was changed/)
    expect(failure(altered('perimeter', /bx +lr/, 'push {r1}\n bx lr'))).toMatch(/sp moved by -4 bytes/)
    expect(failure(altered('times-ten', /lsls +r0, r0, #1/, 'movs r1, #2\n mul r0, r0, r1'))).toMatch(/without mul/)
    expect(failure(altered('swap', /str +r3, \[r0\]/, 'str r3, [r3]'))).toMatch(/it stopped: .*Bus fault|it stopped: .*fault/)
    expect(failure(check(exercise('total'), 'svc #0\n'))).toMatch(/the label total is missing|the label price is missing/)
    expect(failure(check(exercise('swap'), 'nop\nsvc #0\n'))).toBe('The label swap is missing.')
    expect(failure(altered('add64', 'adds', 'add'))).toMatch(/should return r1 = 0x00000001, r0 = 0x00000000, but/)
    expect(check(exercise('swap'), 'movs r0, #999\n').errors[0].line).toBe(1)
  })
  it.each(EXERCISES.filter((x) => x.call).map((x) => [x.id, x] as const))('%s: a failed case can be repeated in the simulator', (_id, x) => {
    // Expecting something else makes every case fail with correct code, so the outcome is known.
    const cases = x.cases!.map((c) => ({ ...c, result: (c.result ?? 0) ^ 0x5a5a5a5a }))
    const r = check({ ...x, cases }, x.solution)
    for (const [k, c] of x.cases!.entries()) {
      const source = r.results[k].program!
      expect(source.startsWith(x.solution.trimEnd())).toBe(true)
      const { program, errors } = assemble(source)
      expect(errors).toEqual([])
      const m = new Machine()
      m.load(program!)
      for (let n = 0; n < 200_000 && m.step(); n++);
      expect(m.stopped?.kind, m.stopped?.message).toBe('exit')
      if (c.result !== undefined) expect(m.r[0]).toBe(c.result >>> 0)
      if (c.high !== undefined) expect(m.r[1]).toBe(c.high >>> 0)
      if (c.output !== undefined) expect(m.output).toBe(c.output)
      for (const [arg, v] of Object.entries(c.after ?? {})) {
        const at = program!.symbols.get(`check_r${arg}`)! - RAM_BASE
        const want = typeof v === 'string' ? [...new TextEncoder().encode(v), 0] : [...new Uint8Array(Int32Array.from(v).buffer)]
        expect([...m.ram.slice(at, at + want.length)]).toEqual(want)
      }
      for (let n = 4; n < 12; n++) expect(m.r[n]).toBe(junk(n))
    }
  })
  it('repeats failures as they happened, and only when it can', () => {
    const rerun = (source: string) => { const m = new Machine(); m.load(assemble(source).program!); for (let n = 0; n < 200_000 && m.step(); n++); return m }
    const failed = (r: ReturnType<typeof check>) => r.results.find((c) => !c.ok)!
    expect(rerun(failed(altered('smaller', 'ble', 'bge')).program!).r[0]).toBe(20)
    // Code without a return must not run into the added lines.
    expect(rerun(failed(altered('perimeter', /bx +lr/, 'nop')).program!).stopped?.kind).toBe('fault')
    // A register that was never set holds the same junk.
    expect(rerun(failed(altered('sum-to', /movs +r1, #0/, 'nop')).program!).r[0]).toBe((junk(1) + 55) >>> 0)
    const total = check(exercise('total'), exercise('total').solution.replace(/mul +r0, r0, r2/, 'movs r0, #84'))
    expect(total.results.map((c) => c.ok)).toEqual([true, false, false])
    expect(total.results[1].program).toMatch(/price: +\.word 250\nquantity: +\.word 4\n/)
    expect(failed(altered('smaller', 'ble', '_start:\n bge')).program).toBeUndefined()
    expect(failed(altered('times-ten', /lsls +r0, r0, #1/, 'movs r1, #2\n mul r0, r0, r1')).program).toBeUndefined()
  })
  it('bug hunts fail in a way that can be stepped through', () => {
    const hunts = EXERCISES.filter((x) => x.id.startsWith('hunt-'))
    expect(hunts).toHaveLength(7)
    for (const x of hunts) for (const r of check(x, x.starter).results) expect(!!r.program, `${x.id}: ${r.text}`).toBe(!r.ok)
    // These are said to work for some inputs, and to run forever.
    const starts = (id: string) => check(exercise(id), exercise(id).starter).results
    for (const id of ['hunt-larger', 'hunt-digits']) expect(starts(id)[0].ok, id).toBe(true)
    expect(starts('hunt-lost').map((r) => r.ok)).toEqual([false, true, false])
    for (const id of ['hunt-squares', 'hunt-return']) for (const r of starts(id)) expect(r.text, id).toMatch(/still running/)
  })
  it('checks ARM exercises in ARM state', () => {
    for (const x of EXERCISES.filter((x) => x.arm)) {
      const r = check(x, x.solution.replace('.arm\n', '.thumb\n'))
      expect(r.ok, x.id).toBe(false)
      if (!r.errors.length) expect(failure(r)).toMatch(/is not ARM code/)
    }
    expect(failure(altered('largest-of-three', /movlt +r0, r1/, 'bge 1f\n mov r0, r1\n1:'))).toMatch(/without b\./)
    expect(failure(altered('call-twice', /blx +r4/, 'bl add_ten'))).toMatch(/call_twice\(.*should return/)
  })
  it('offers a Makefile with tabs, and names the right line for GDB', () => {
    const blocks = LESSONS.find((l) => l.id === 'qemu')!.blocks
    const file = (name: string) => (blocks.find((b) => typeof b === 'object' && 'code' in b && b.file === name) as { code: string }).code
    expect(file('Makefile').match(/^\t/gm)).toHaveLength(6)
    expect(file('Makefile')).not.toMatch(/^ /m)
    const line = +/`advance (\d+)`/.exec(blocks.flatMap(strings).join())![1]
    expect(file('main.s').split('\n')[line - 2]).toMatch(/bl +sum/)
  })
  it.skipIf(!hasTools)('the program for QEMU prints with newlib and reports faults', () => {
    const dir = mkdtempSync(join(tmpdir(), 'websim-learn-'))
    const run = () => { const r = spawnSync('make', ['run'], { cwd: dir, encoding: 'utf8', timeout: 15000, input: '' }); return { out: r.stdout + r.stderr, status: r.status } }
    try {
      cpSync(new URL('../src/learn/qemu', import.meta.url), dir, { recursive: true })
      const good = run()
      expect(good.out).toMatch(/^The sum of 4 numbers is 100$/m)
      expect(good.out).not.toMatch(/warning/)
      expect(good.status).toBe(0)
      const main = readFileSync(join(dir, 'main.s'), 'utf8')
      rmSync(join(dir, 'main.o'))
      writeFileSync(join(dir, 'main.s'), main.replace(/ldr +r3, \[r0\], #4/, 'ldr r2, =0xf0000000\n ldr r3, [r2]'))
      const bad = run()
      expect(bad.out).toMatch(/^Exception 3 at address 0x1da$/m)
      expect(bad.status).not.toBe(0)
    } finally { rmSync(dir, { recursive: true }) }
  }, 40000)
  it('the sizes in the text are right', () => {
    const size = (s: string) => check({ ...exercise('shrink'), bytes: 1 }, s).results.at(-1)!.text
    expect(size(exercise('shrink').starter)).toMatch(/takes 22 bytes/)
    expect(size(exercise('shrink').solution)).toMatch(/takes 14 bytes/)
    const b = LESSONS.find((l) => l.id === 'code-size')!.blocks.find((b) => typeof b === 'object' && 'code' in b) as { code: string }
    for (const [, line, bits] of b.code.matchAll(/^ +(.*?) +@ (\d+) bits/gm)) expect(assemble(`${line}\n`).program!.code.length * 8, line).toBe(+bits)
    expect(THUMB.articles.find((x) => x.id === 'add')!.forms.length).toBe(9)
  })
  it('lines up code', () => { expect(layout("movs r0, #1 @ one\nx:\nwfi  @ sleep\n.data")).toBe('        movs    r0, #1          @ one\nx:\n        wfi                     @ sleep\n.data') })
})
