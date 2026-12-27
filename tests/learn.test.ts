import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { check } from '../src/learn/check'
import { layout } from '../src/learn/frame'
import { ARM_COURSE } from '../src/learn/arm-course'
import { ARM_KEY, handoffKey, sendToExercise } from '../src/learn/handoff'
import { junk, restore } from '../src/learn/reproduce'
import { exerciseFromHash, programFromHash, programHash, withExercise } from '../src/share'
import { EXERCISES, LESSONS, UNITS } from '../src/learn/lessons'
import { assemble } from '../src/core/assembler'
import { Machine, RAM_BASE } from '../src/core/machine'
import { examples } from '../src/examples'
import { runExample } from '../src/thumb2'
import { ARM } from '../src/arm/book'
import { THUMB } from '../src/thumb2/names'
import type { Lesson } from '../src/learn/types'
import { USES } from '../src/learn/uses'
import type { Block } from '../src/thumb2/types'

const { progress, receive, received } = ARM_COURSE
const strings = (b: Block): string[] => (typeof b === 'string' ? [b] : 'table' in b ? b.table.flat() : 'list' in b ? b.list : [])
const blocksOf = (l: Lesson) => [...l.blocks, ...(l.uses ?? [])]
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
      const text = [l.goal, ...blocksOf(l).flatMap(strings), ...l.quiz.flat(), ...l.exercises.flatMap((x) => [x.task, x.hint])]
      for (const t of text) {
        expect(t.split('`').length % 2, `backticks in ${l.id}: ${t}`).toBe(1)
        expect(t, 'code inside bold text').not.toMatch(/\*\*[^*]*`[^*]*\*\*(?=[ .,]|$)/)
        for (const m of t.matchAll(/\[\[([^\]|]+)/g)) expect((l.arm ? ARM : THUMB).lookup(m[1]), `${l.id} links to ${m[1]}`).toBeDefined()
        for (const m of t.matchAll(/example "([^"]+)"/g)) expect(examples.map((e) => e.title), l.id).toContain(m[1])
      }
    }
  })
  it('shows a use case before the exercises', () => {
    expect(LESSONS.filter((l) => l.exercises.length && !l.uses).map((l) => l.id)).toEqual([])
    expect(Object.keys(USES).filter((id) => !LESSONS.some((l) => l.id === id))).toEqual([])
  })
  it('teaches every instruction of both references', () => {
    // These cannot do anything here: they stop the program, or need a coprocessor that user code cannot reach.
    const onlyExplained = ['bkpt', 'udf', 'cdp', 'ldc', 'mrrc', 'ldrt', 'pld', 'fldmiax']
    const lessons = LESSONS.filter((l) => l.id !== 'instruction-map')
    const run = new Set<string>()
    const named = new Set<string>()
    for (const l of lessons) {
      const neon = l.id.startsWith('neon-')
      const programs = [...blocksOf(l).flatMap((b) => (typeof b === 'object' && 'code' in b && b.run ? [b.code] : [])), ...l.exercises.map((x) => x.solution)]
      for (const line of programs.join('\n').split('\n')) {
        const word = /^\s+([a-z][\w.]*)/.exec(line)
        if (!word) continue
        named.add(word[1].split('.')[0])
        for (const book of [l.arm ? ARM : THUMB]) {
          const found = book.lookup(book.articleFor(word[1], neon) ?? '')
          if (found) run.add(found.id)
        }
      }
      for (const t of blocksOf(l).flatMap(strings)) for (const m of t.matchAll(/`([^`]*)`|\[\[([^\]]*)\]\]/g)) for (const w of (m[1] ?? m[2]).match(/[a-z][a-z0-9]*/g) ?? []) named.add(w)
    }
    const articles = [...THUMB.articles, ...ARM.articles]
    expect([...new Set(articles.map((x) => x.id))].filter((id) => !run.has(id) && !onlyExplained.includes(id))).toEqual([])
    expect([...new Set(articles.flatMap((x) => x.names))].filter((n) => !named.has(n) && !named.has(`${n}s`))).toEqual([])
  })
  it.each(LESSONS.map((l) => [l.id, l] as const))('programs in %s print what they say', (_id, l) => {
    for (const b of blocksOf(l)) {
      if (typeof b !== 'object' || !('code' in b)) continue
      if (!b.run) { expect(b.code).not.toMatch(/\bsvc\b/); continue }
      const r = runExample(`${b.code}\n`)
      expect(r.ok, r.message).toBe(true)
      expect(r.output.replaceAll(' ', '')).toBe([...b.code.matchAll(/@ print (\S+)/g)].map((m) => m[1]).join(''))
    }
  })
  it.each(LESSONS.map((l) => [l.id, l] as const))('comments in %s give the right values', (_id, l) => {
    for (const source of [...blocksOf(l).flatMap((b) => (typeof b === 'object' && 'code' in b && b.run ? [b.code] : [])), ...l.exercises.map((x) => x.solution)]) {
      if (!/@ [rsdq]\d+ = [-\d]/.test(source)) continue
      const { program } = assemble(source)
      const m = new Machine()
      m.load(program!)
      const lines = source.split('\n')
      const seen = new Set<number>()
      for (let n = 0; n < 10000 && !m.stopped; n++) {
        const line = program!.lineOf.get(m.r[15])!
        m.step()
        // Such as "@ r0 = 5", or the lanes of a vector: "@ d0 = 1 2 3 4".
        const claim = /@ ([rsdq])(\d+) = (-?[\d.][\da-fx.]*(?: -?[\d.][\da-fx.]*)*)$/.exec(lines[line - 1] ?? '')
        if (!claim || seen.has(line)) continue
        seen.add(line)
        const values = claim[3].split(' ')
        const at = +claim[2]
        const words = claim[1] === 'r' ? m.r.slice(at, at + 1) : claim[1] === 's' ? m.fpu.words.slice(at, at + 1) : claim[1] === 'd' ? m.fpu.words.slice(2 * at, 2 * at + 2) : m.fpu.words.slice(4 * at, 4 * at + 4)
        const size = words.byteLength / values.length
        const view = new DataView(words.buffer)
        values.forEach((v, k) => {
          const where = `${lines[line - 1].trim()} (value ${k})`
          if (v.includes('.')) expect(size === 8 ? view.getFloat64(0, true) : view.getFloat32(4 * k, true), where).toBeCloseTo(+v, 5)
          else {
            const bits = size === 8 ? view.getBigUint64(8 * k, true) : BigInt(size === 4 ? view.getUint32(4 * k, true) : size === 2 ? view.getUint16(2 * k, true) : view.getUint8(k))
            const negative = v.startsWith('-')
            const want = BigInt(negative ? v.slice(1) : v)
            expect(bits, where).toBe(BigInt.asUintN(8 * size, negative ? -want : want))
          }
        })
      }
      lines.forEach((t, k) => { if (/^[^@]*\S *@ [rsdq]\d+ = -?\d[\da-fx.]*( -?\d[\da-fx.]*)*$/.test(t)) expect(seen.has(k + 1), `never checked: ${t.trim()}`).toBe(true) })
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
  it('keeps the levels in order, so that beginners can skip the rest', () => {
    const order = ['Beginner', 'Intermediate', 'Advanced', undefined]
    const levels = UNITS.map((u) => order.indexOf(u.level))
    expect(levels).toEqual([...levels].sort((a, b) => a - b))
    expect(new Set(levels).size).toBe(4)
  })
  it('limits instructions, and notices time that depends on the data', () => {
    expect(failure(altered('sum-fast', 'ldmia   r0!, {r2, r3, r4, r12}', 'ldmia r0!, {r2, r3}\n ldmia r0!, {r4, r12}\n nop\n nop\n nop'))).toMatch(/it took \d+ instructions; the goal is 75 or fewer/)
    expect(altered('same-secret', /subs +r2, r2, #1/, 'nop\n subs r2, r2, #1').ok).toBe(true)
    expect(failure(altered('same-secret', /subs +r2, r2, #1/, 'cbz r3, 2f\n nop\n2:\n subs r2, r2, #1'))).toMatch(/time depends on the data/)
    expect(altered('choose', /cmp +r2, #1/, 'cbz r2, 2f\n nop\n2:\n cmp r2, #1').results.map((r) => r.text).join()).toMatch(/without cbz/)
    for (const x of EXERCISES) for (const n of x.avoid ?? []) expect(THUMB.lookup(n) ?? ARM.lookup(n), `${x.id} avoids ${n}`).toBeDefined()
  })
  it('asks for the instructions an exercise is about', () => {
    for (const x of EXERCISES) for (const n of x.needs ?? []) expect((x.arm ? ARM : THUMB).lookup(n)?.id, `${x.id} needs ${n}`).toBe(n)
    expect(altered('swap-lock', /swp +r2, r1, \[r0\]/, 'ldr r2, [r0]\n str r1, [r0]').results.filter((r) => !r.ok).map((r) => r.text)).toEqual(['This exercise is about using swp.'])
    expect(failure(altered('set-outside', /orn +r0, r0, r1/, 'mvns r1, r1\n orrs r0, r1'))).toBe('This exercise is about using orn.')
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
    const close = (got: number, want: number) => expect(Math.abs(got - want)).toBeLessThanOrEqual(Math.abs(want) * 1e-6)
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
      if (c.float !== undefined) close(m.fpu.single(0), c.float)
      if (c.high !== undefined) expect(m.r[1]).toBe(c.high >>> 0)
      if (c.output !== undefined) expect(m.output).toBe(c.output)
      for (const [arg, v] of Object.entries(c.after ?? {})) {
        const at = program!.symbols.get(`check_r${arg}`)! - RAM_BASE
        const want = typeof v === 'string' ? [...new TextEncoder().encode(v), 0] : [...new Uint8Array((Array.isArray(v) ? Int32Array.from(v) : 'bytes' in v ? Int8Array.from(v.bytes) : 'halves' in v ? Int16Array.from(v.halves) : Float32Array.from(v.floats)).buffer)]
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
  it.each(EXERCISES.map((x) => [x.id, x] as const))('%s: code comes back from the simulator as the learner wrote it', (_id, x) => {
    expect(restore(x.solution, x)).toBe(x.solution)
    for (const r of check(x, x.starter).results) if (r.program) expect(restore(r.program, x)).toBe(x.starter)
  })
  it('changes made in the simulator are kept', () => {
    const x = exercise('smaller')
    const failed = check(x, x.solution.replace('ble', 'bge')).results.find((r) => r.program)!.program!
    expect(restore(failed.replace('bge', 'ble'), x)).toBe(x.solution)
    const total = exercise('total')
    const wrong = total.solution.replace(/mul +r0, r0, r2/, 'movs r0, #84')
    expect(restore(check(total, wrong).results[1].program!, total)).toBe(wrong)
  })
  it('the course takes code that the simulator left, once', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) })
    try {
      expect(receive()).toBe('')
      sendToExercise('smaller', '@ mine\n')
      expect(receive()).toBe('smaller')
      expect(progress.code.smaller).toBe('@ mine\n')
      expect(received.value).toBe('smaller')
      expect(receive()).toBe('')
      sendToExercise('no-such-exercise', 'x')
      expect(receive()).toBe('')
      store.set(handoffKey(ARM_KEY), '{broken')
      expect(receive()).toBe('')
      expect(Object.keys(progress.code)).toEqual(['smaller'])
    } finally { vi.unstubAllGlobals(); delete progress.code.smaller; received.value = '' }
  })
  it('links name the exercise they came from', async () => {
    const plain = await programHash('nop\n')
    const link = withExercise(plain, 'sum-to')
    expect(await programFromHash(link)).toBe('nop\n')
    expect(await programFromHash(plain)).toBe('nop\n')
    expect([link, '#exercise=sum-to', plain, '#exercise=a/b', ''].map(exerciseFromHash)).toEqual(['sum-to', 'sum-to', '', '', ''])
    // An address names a lesson or an exercise, so no name may be both.
    const lessons = LESSONS.map((l) => l.id)
    expect(EXERCISES.filter((x) => lessons.includes(x.id)).map((x) => x.id)).toEqual([])
  })
  it('bug hunts fail in a way that can be stepped through', () => {
    const hunts = EXERCISES.filter((x) => x.id.startsWith('hunt-'))
    expect(hunts).toHaveLength(9)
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
    const bytes = (source: string) => assemble(`${source}\n`).program!.code.length
    const constants = LESSONS.find((l) => l.id === 'constants')!.blocks.flatMap((b) => (typeof b === 'object' && 'code' in b ? [...b.code.matchAll(/^ +(.*?) +@ (\d) bytes$/gm)] : []))
    expect(constants.length).toBe(6)
    for (const [, line, n] of constants) expect(bytes(line), line).toBe(+n)
    // The pool counts from an even start: a 2-byte ldr is followed by 2 bytes of padding, which other code would fill.
    expect(bytes('nop\nldr r0, =0x12345678') - 2).toBe(6)
    expect(bytes('nop\nldr r0, =0x12345678\nldr r1, =0x12345678\nldr r2, =0x12345678') - 2).toBe(10)
    expect(bytes('ldr r8, =0x12345678')).toBe(8)
    expect(bytes('ldr r0, =200')).toBe(4)
    expect(bytes('mov r0, #1000')).toBe(4)
    expect(bytes('.arm\n.cpu cortex-a15\nldr r0, =0x1234')).toBe(8)
  })
  it('lines up code', () => { expect(layout("movs r0, #1 @ one\nx:\nwfi  @ sleep\n.data")).toBe('        movs    r0, #1          @ one\nx:\n        wfi                     @ sleep\n.data') })
})
