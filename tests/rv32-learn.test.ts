import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { handoffKey, sendToExercise } from '../src/learn/handoff'
import type { Lesson } from '../src/learn/types'
import { RV32 } from '../src/rv32/arch'
import { assemble } from '../src/rv32/assembler'
import { RV32_BOOK } from '../src/rv32/book'
import { floatRegisters } from '../src/rv32/learn/reproduce'
import { halfBits, halfValue } from '../src/core/vfp'
import { precisionOf, toNumber } from '../src/rv32/float'
import { floatNumber, regNumber } from '../src/rv32/isa'
import { check } from '../src/rv32/learn/check'
import { RV32_COURSE, UNITS } from '../src/rv32/learn/course'
import { layout } from '../src/rv32/learn/frame'
import { RV32_KEY } from '../src/rv32/learn/key'
import { junk, restore } from '../src/rv32/learn/reproduce'
import { Machine, typist } from '../src/rv32/machine'
import { elementsOf, floatWidth, floatsOf, maskOf } from '../src/rv32/vector'
import { vectorNumber } from '../src/rv32/vector-isa'
import type { Block } from '../src/thumb2/types'

const { lessons: LESSONS, exercises: EXERCISES, progress, receive, received } = RV32_COURSE
const strings = (b: Block): string[] => (typeof b === 'string' ? [b] : 'table' in b ? b.table.flat() : 'list' in b ? b.list : [])
const blocksOf = (l: Lesson) => [...l.blocks, ...(l.uses ?? [])]
const programs = (l: Lesson) => blocksOf(l).flatMap((b) => (typeof b === 'object' && 'code' in b && b.run ? [b] : []))
const exercise = (id: string) => EXERCISES.find((x) => x.id === id)!
const failure = (r: ReturnType<typeof check>) => r.results.find((x) => !x.ok)?.text ?? ''
/** The solution of an exercise with a part replaced. */
const altered = (id: string, from: string | RegExp, to: string) => {
  const x = exercise(id)
  const s = x.solution.replace(from, to)
  expect(s).not.toBe(x.solution)
  return failure(check(x, s))
}
const m = new Machine()
/** Runs a program, and calls `each` after every instruction with its line. */
function run(source: string, each?: (line: number) => void, input = ''): string {
  const { program, errors } = assemble(source)
  expect(errors, source).toEqual([])
  m.load(program!)
  const step = typist(m, input)
  for (let n = 0; n < 20000 && !m.stopped; n++) {
    const line = program!.lineOf.get(m.pc)!
    step()
    // A line such as `sext.b a0, t0` has two instructions, and is done after the second.
    if (program!.lineOf.get(m.pc) !== line) each?.(line)
  }
  expect(m.stopped, `${source}\n${m.stopped?.message}`).toMatchObject({ kind: 'exit' })
  return m.output
}

describe('RV32 course', () => {
  it('has unique names and working links', () => {
    for (const ids of [LESSONS.map((l) => l.id), EXERCISES.map((x) => x.id), [...LESSONS, ...EXERCISES].map((x) => x.id)]) expect(ids.filter((x, k) => ids.indexOf(x) !== k)).toEqual([])
    for (const l of LESSONS) {
      for (const t of [l.goal, ...blocksOf(l).flatMap(strings), ...l.quiz.flat(), ...l.exercises.flatMap((x) => [x.task, x.hint])]) {
        expect(t.split('`').length % 2, `backticks in ${l.id}: ${t}`).toBe(1)
        expect(t, 'code inside bold text').not.toMatch(/\*\*[^*]*`[^*]*\*\*(?=[ .,]|$)/)
        for (const x of t.matchAll(/\[\[([^\]|]+)/g)) expect(RV32_BOOK.lookup(x[1]), `${l.id} links to ${x[1]}`).toBeDefined()
      }
    }
  })
  it('has all levels in order, and a use case and a quiz in every lesson', () => {
    expect([...new Set(UNITS.map((u) => u.level))]).toEqual(['Beginner', 'Intermediate', 'Advanced', undefined])
    const lessons = UNITS.filter((u) => u.level).flatMap((u) => u.lessons)
    expect(lessons.filter((l) => !l.exercises.length || !l.uses?.length || !l.quiz.length).map((l) => l.id)).toEqual([])
  })
  it('teaches every instruction of the reference', () => {
    // These have no effect that a program here could show.
    const onlyExplained = ['ebreak', 'fence', 'unimp', 'nop']
    const used = new Set<string>()
    const named = new Set<string>()
    for (const l of LESSONS) {
      for (const source of [...programs(l).map((b) => b.code), ...l.exercises.map((x) => x.solution)]) for (const line of source.split('\n')) { const w = /^\s+([a-z][\w.]*)/.exec(line); if (w) { used.add(RV32_BOOK.lookup(w[1])?.id ?? ''); named.add(w[1]) } }
      for (const t of blocksOf(l).flatMap(strings)) for (const x of t.matchAll(/`([^`]*)`|\[\[([^\]]*)\]\]/g)) for (const w of (x[1] ?? x[2]).match(/[a-z][a-z0-9.]*/g) ?? []) named.add(w)
    }
    const taught = RV32_BOOK.articles.filter((x) => !/^(Z|A |C |F |D |V )|\(/.test(x.since ?? ''))
    // The extensions: every article is named, and all but some of the compressed instructions, which the assembler chooses, and rare ones are used.
    const added = RV32_BOOK.articles.filter((x) => !taught.includes(x))
    expect(added.filter((x) => !x.names.some((n) => named.has(n)) && !x.id.startsWith('c.')).map((x) => x.id)).toEqual([])
    expect(added.filter((x) => /^Z(b|icond)|^[AF] /.test(x.since ?? '') && !used.has(x.id)).map((x) => x.id)).toEqual([])
    expect(taught.map((x) => x.id).filter((id) => !used.has(id) && !onlyExplained.includes(id))).toEqual([])
    expect(taught.flatMap((x) => x.names).filter((n) => !named.has(n))).toEqual([])
  })
  it.each(LESSONS.map((l) => [l.id, l] as const))('programs in %s print what they say, and their comments are right', (_id, l) => {
    for (const b of blocksOf(l)) {
      if (typeof b !== 'object' || !('code' in b)) continue
      if (!b.plain) for (const line of b.code.split('\n')) expect(line.length, line).toBeLessThan(80)
      if (!b.run) { expect(b.code).not.toMatch(/\becall\b/); continue }
      const says = [...b.code.matchAll(/# print (\S+)$/gm)].map((x) => x[1]).join('')
      expect(run(b.code, undefined, b.input).replace(/^.*\n/, b.input ? '' : '$&').replaceAll(' ', ''), b.code).toBe(says)
    }
    for (const { code: source, input } of [...programs(l), ...l.exercises.map((x) => ({ code: x.solution, input: x.trials?.[0].input }))]) {
      const lines = source.split('\n')
      const claims = lines.map((t) => /^[^#]*\S *# (?:(f?[ast]\d+) = (-?(?:0x[\da-f]+|0b[01]+|\d+(?:\.\d+)?))|(v\d+) = ((?:mask )?-?[\d.]+(?: -?[\d.]+)*))$/.exec(t))
      if (!claims.some(Boolean)) continue
      const seen = new Set<number>()
      run(source, (line) => {
        const c = claims[line - 1]
        if (!c || seen.has(line)) return
        seen.add(line)
        // The first elements of a vector.
        if (c[4]?.startsWith('mask')) { expect(`mask ${[...maskOf(m.v, vectorNumber(c[3]), c[4].split(' ').length - 1)].join(' ')}`, lines[line - 1].trim()).toBe(c[4]); return }
        if (c[3] && c[4].includes('.')) { const all = floatsOf(m.v, vectorNumber(c[3]), floatWidth(m.settings.vtype)); expect(c[4].split(' ').map((x, k) => Number(all[k]).toFixed(x.split('.')[1].length)).join(' '), lines[line - 1].trim()).toBe(c[4]); return }
        if (c[3]) { expect(elementsOf(m.v, vectorNumber(c[3]), m.settings.vtype).slice(0, c[4].split(' ').length).join(' '), lines[line - 1].trim()).toBe(c[4]); return }
        const v = c[2].startsWith('-') ? -c[2].slice(1) : +c[2]
        const f = m.f[floatNumber(c[1])]
        if (f !== undefined) expect(toNumber(f), lines[line - 1].trim()).toBe({ half: halfValue(Number(halfBits(v))), single: Math.fround(v), double: v }[precisionOf(f)])
        else expect(m.r[regNumber(c[1])], lines[line - 1].trim()).toBe(v >>> 0)
      }, input)
      claims.forEach((c, k) => { if (c) expect(seen.has(k + 1), `never checked: ${lines[k].trim()}`).toBe(true) })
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
    const output = run(x.solution, undefined, x.trials?.[0].input)
    const should = /# should print (\S+)/.exec(x.solution)
    if (should) expect(output).toBe(should[1])
  })
  it.each(EXERCISES.filter((x) => x.call).map((x) => [x.id, x] as const))('%s: a failed case can be repeated in the simulator', (_id, x) => {
    // Returning at once fails with the registers as they came in, so every case can be compared with what the check set up.
    const wrong = x.solution.replace(new RegExp(`^${x.call}:\n`, 'm'), `${x.call}:\n        ebreak\n`)
    const failed = check(x, wrong).results.filter((r) => !r.ok && r.program)
    expect(failed.length).toBe(x.cases!.length)
    failed.forEach((r, n) => {
      const c = x.cases![n]
      expect(r.program!.startsWith(wrong.trimEnd())).toBe(true)
      expect(restore(r.program!, x)).toBe(wrong)
      const { program } = assemble(r.program!)
      m.load(program!)
      const stops: number[][] = []
      let floats: bigint[] = []
      for (let k = 0; k < 1000 && stops.length < 2 && m.stopped?.kind !== 'exit'; k++) { m.step(); if (m.stopped?.kind === 'breakpoint') { stops.push([...m.r]); floats = [...m.f]; m.stopped = null } }
      expect(stops.length, 'stops before the call and in the function').toBe(2)
      const r1 = stops[1]
      if (c.floats || c.doubles || c.float !== undefined || c.double !== undefined) expect(floats).toEqual(floatRegisters(c))
      c.args.slice(0, 8).forEach((a, k) => { if (typeof a === 'number') expect(r1[10 + k]).toBe(a >>> 0) })
      const memory = new DataView(m.ram.buffer)
      c.args.slice(8).forEach((a, k) => expect(memory.getInt32(r1[2] - 0x20000000 + 4 * k, true)).toBe(a))
      for (let k = 3; k < 32; k++) if (k < 10 || k >= 10 + Math.min(8, c.args.length) && k !== 1) expect(r1[k], `x${k}`).toBe(junk(k))
    })
  })
  it('explains what is wrong', () => {
    expect(altered('negate', 'addi    a0, a0, 1', 'addi    a0, a0, 2')).toMatch(/should return -9, but returned -8/)
    expect(altered('sum-to', 'li      t0, 0', 'li      s0, 0\n        li      t0, 0')).toMatch(/s0 was changed/)
    expect(altered('sum-of-squares', /addi {4}sp, sp, 16/, 'nop')).toMatch(/sp moved by -16 bytes/)
    expect(altered('sum-to', 'addi    a0, a0, -1', 'nop')).toMatch(/still running/)
    expect(altered('sum-array', 'addi    a0, a0, 4', 'addi    a0, a0, 2')).toMatch(/misaligned/)
    expect(altered('swap', 'sw      t1, 0(a0)', 'nop')).toMatch(/memory should hold/)
    expect(altered('write-text', 'ecall\n        ret', 'ret')).toMatch(/should print "Done\."/)
    expect(altered('times-ten', 'slli    t1, a0, 1', 'li      t1, 2\n        mul     t1, a0, t1')).toMatch(/without mul/)
    expect(altered('sum-to', 'mv      a0, t0\n        ret', 'li      a7, 10\n        ecall')).toMatch(/ended inside the function/)
    expect(altered('total', 'sw      a0, 0(t0)', 'nop')).toMatch(/total should be 84, but is 1/)
    expect(failure(check(exercise('same-secret'), exercise('same-secret').starter))).toMatch(/time depends on the data/)
    expect(failure(check(exercise('fast-sum'), exercise('fast-sum').starter))).toMatch(/the goal is 90 or fewer/)
  })
  it('explains what is wrong with floating-point numbers and with size', () => {
    expect(altered('point-distance', 'fsqrt.s fa0, ft0', 'fsqrt.s ft1, ft0\n        fmv.s   fa0, ft0')).toMatch(/fa0 = 3, fa1 = 4\): should return fa0 = 5, but returned 25/)
    expect(altered('dot-product', /ft1/g, 'fs1')).toMatch(/fs1 was changed/)
    expect(altered('round-down', 'fcvt.w.s a0, fa0, rdn', 'fsrmi   2\n        fcvt.w.s a0, fa0')).toMatch(/rounding mode in frm was changed/)
    expect(altered('mean-double', 'fdiv.d  fa0, fa0, ft1', 'fdiv.d  fa0, fa0, ft1\n        fcvt.s.d fa0, fa0')).toMatch(/in double precision, but fa0 holds 2\.3333333 in single/)
    // Saving only half of a register is noticed where doubles are used.
    expect(altered('newton-root', /fld {5}ft1, half, t0([^]*)ret/, 'addi    sp, sp, -16\n        fsw     fs0, 0(sp)\n        fmv.d   fs0, fa0\n        fld     ft1, half, t0$1flw     fs0, 0(sp)\n        addi    sp, sp, 16\n        ret')).toMatch(/fs0 was changed/)
    expect(failure(check(exercise('small-sum'), exercise('small-sum').starter))).toMatch(/takes 28 bytes; the goal is 16 or fewer/)
  })
  it('hands code over between the simulator and the exercise, apart from the other course', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) })
    expect(RV32.course).toBe(RV32_KEY)
    const x = exercise('negate')
    const r = check(x, x.starter).results.find((y) => y.program)!
    expect(sendToExercise(x.id, r.program!.replace('# your code here', 'neg a0, a0'), RV32.course)).toBe(true)
    expect([...store.keys()]).toEqual([handoffKey(RV32_KEY)])
    expect(receive()).toBe('negate')
    expect(received.value).toBe('negate')
    expect(progress.code.negate).toBe(x.starter.replace('# your code here', 'neg a0, a0'))
    expect(receive()).toBe('')
    expect([...store.keys()]).toEqual([RV32_KEY])
    vi.unstubAllGlobals()
  })
  it('types the input of an exercise, and says what is wrong with it', () => {
    expect(altered('line-length', 'li      t2, 10', 'li      t2, 13')).toMatch(/^With the input "hello\\n": it was still running/)
    expect(altered('capitals', '-97', '-96')).toMatch(/should print/)
    expect(altered('two-lines', /sw {6}t3, 4\(s1\).*/, '')).toMatch(/none can arrive\. Serial port: no input; interrupt claimed, not completed/)
    expect(altered('two-lines', 'lw      t0, bytes', 'li      t0, 7')).toMatch(/bytes should be 5/)
    expect(altered('first-key', 'sw      t1, 40(t0)', 'sw      t1, 44(t0)')).toMatch(/priority 0, which is off/)
    expect(altered('first-key', 'sb      t1, 1(s0)', 'nop')).toMatch(/2 bytes to read; does not interrupt/)
  })
  it('puts back the values that a trial changed', () => {
    const x = exercise('total')
    const wrong = x.solution.replace('mul ', 'add ')
    const programs = check(x, wrong).results.filter((r) => !r.ok).map((r) => r.program!)
    expect(programs.length).toBe(3)
    expect(programs[1]).toContain('.word 250')
    for (const p of programs) expect(restore(p, x)).toBe(wrong)
  })
  it('lines up code', () => { expect(layout('li a0, 1 # one\nx:\nret  # back\n.data\n# note')).toBe('        li      a0, 1           # one\nx:\n        ret                     # back\n.data\n# note') })

  const hasTools = ['make', 'riscv64-unknown-elf-gcc', 'qemu-system-riscv32'].every((t) => spawnSync(t, ['--version']).status === 0)
  it.skipIf(!hasTools)('the files of the last unit build and run', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rv32-course-'))
    try {
      for (const b of LESSONS.find((l) => l.id === 'tools')!.blocks) if (typeof b === 'object' && 'code' in b && b.file) writeFileSync(join(dir, b.file), b.code)
      const r = spawnSync('make', ['run'], { cwd: dir, encoding: 'utf8', timeout: 20000, input: '' })
      if (process.env.KEEP) cpSync(dir, process.env.KEEP, { recursive: true })
      expect(r.stdout + r.stderr).toMatch(/The sum is 100\r?\n/)
      expect(r.status, r.stderr).toBe(0)
      expect(r.stderr).not.toMatch(/warning/i)
    } finally { rmSync(dir, { recursive: true }) }
  }, 30000)
})
