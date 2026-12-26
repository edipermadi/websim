import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { A64 } from '../src/arm-v8/arch'
import { assemble } from '../src/arm-v8/assembler'
import { A64_BOOK } from '../src/arm-v8/book'
import { claimsOf, claimText } from '../src/arm-v8/book/claims'
import { articleOf, check } from '../src/arm-v8/learn/check'
import { A64_COURSE, UNITS } from '../src/arm-v8/learn/course'
import { layout } from '../src/arm-v8/learn/frame'
import { A64_KEY } from '../src/arm-v8/learn/key'
import { junk, JUNK_VECTOR, numberOf, restore, usesVectors } from '../src/arm-v8/learn/reproduce'
import { Machine, RAM_BASE } from '../src/arm-v8/machine'
import { handoffKey, sendToExercise } from '../src/learn/handoff'
import type { Lesson } from '../src/learn/types'
import type { Block } from '../src/thumb2/types'

const { lessons: LESSONS, exercises: EXERCISES, progress, receive, received } = A64_COURSE
const strings = (b: Block): string[] => (typeof b === 'string' ? [b] : 'table' in b ? b.table.flat() : 'list' in b ? b.list : [])
const blocksOf = (l: Lesson) => [...l.blocks, ...(l.uses ?? [])]
const programs = (l: Lesson) => blocksOf(l).flatMap((b) => (typeof b === 'object' && 'code' in b && b.run ? [b.code] : []))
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
function run(source: string, each?: (line: number) => void): string {
  const { program, errors } = assemble(source)
  expect(errors, source).toEqual([])
  m.load(program!)
  for (let n = 0; n < 20000 && !m.stopped; n++) {
    const line = program!.lineOf.get(m.pc)!
    m.step()
    each?.(line)
  }
  expect(m.stopped, `${source}\n${m.stopped?.message}`).toMatchObject({ kind: 'exit' })
  return m.output
}

/** Instructions that the course explains without a program. */
const ONLY = ['brk', 'hlt', 'udf']

describe('A64 course', () => {
  it('has unique names and working links', () => {
    for (const ids of [LESSONS.map((l) => l.id), EXERCISES.map((x) => x.id), [...LESSONS, ...EXERCISES].map((x) => x.id)]) expect(ids.filter((x, k) => ids.indexOf(x) !== k)).toEqual([])
    const wrong: string[] = []
    for (const l of LESSONS) {
      for (const t of [l.goal, ...blocksOf(l).flatMap(strings), ...l.quiz.flat(), ...l.exercises.flatMap((x) => [x.task, x.hint])]) {
        if (t.split('`').length % 2 !== 1) wrong.push(`backticks in ${l.id}: ${t}`)
        if (/\*\*[^*]*`[^*]*\*\*(?=[ .,]|$)/.test(t)) wrong.push(`code inside bold text in ${l.id}: ${t}`)
        for (const x of t.matchAll(/\[\[([^\]|]+)/g)) if (!A64_BOOK.lookup(x[1])) wrong.push(`${l.id} links to ${x[1]}`)
      }
    }
    expect(wrong).toEqual([])
  })
  it('has all levels in order, and a use case and a quiz in every lesson', () => {
    expect([...new Set(UNITS.map((u) => u.level))]).toEqual(['Beginner', 'Intermediate', 'Advanced', undefined])
    const lessons = UNITS.filter((u) => u.level).flatMap((u) => u.lessons)
    expect(lessons.filter((l) => !l.exercises.length || !l.uses?.length || !l.quiz.length).map((l) => l.id)).toEqual([])
  })
  it('uses or names every instruction of the reference, and uses all common ones', () => {
    const used = new Set<string>()
    const linked = new Set<string>()
    for (const l of LESSONS) {
      for (const source of [...programs(l), ...l.exercises.map((x) => x.solution)]) for (const line of source.split('\n')) if (/^\s+[a-z]/.test(line)) used.add(articleOf(line) ?? `unknown: ${line}`)
      for (const t of blocksOf(l).flatMap(strings)) for (const x of t.matchAll(/\[\[([^\]|]+)/g)) linked.add(A64_BOOK.lookup(x[1])!.id)
    }
    expect([...used].filter((u) => u.startsWith('unknown'))).toEqual([])
    expect(A64_BOOK.articles.map((x) => x.id).filter((id) => !used.has(id) && !linked.has(id))).toEqual([])
    // Only explained: they have no effect that a program here could show, or are variants of others.
    const integer = A64_BOOK.articles.filter((x) => x.on !== 'neon' && !/^f|^[su]cvtf|^cnt/.test(x.id)).map((x) => x.id)
    expect(integer.filter((id) => !used.has(id))).toEqual(ONLY)
  })
  it.each(LESSONS.map((l) => [l.id, l] as const))('programs in %s print what they say, and their comments are right', (_id, l) => {
    for (const b of blocksOf(l)) {
      if (typeof b !== 'object' || !('code' in b)) continue
      if (!b.plain) for (const line of b.code.split('\n')) expect(line.length, line).toBeLessThan(80)
      if (!b.run) { expect(b.code).not.toMatch(/\bsvc\b.*\bprint\b/); continue }
      const says = [...b.code.matchAll(/\/\/ print (\S+)$/gm)].map((x) => x[1]).join('')
      expect(run(b.code).replaceAll(' ', ''), b.code).toBe(says)
    }
    for (const source of [...programs(l), ...l.exercises.map((x) => x.solution)]) {
      const lines = source.split('\n')
      const claims = lines.map((t) => /^[^/]*\S *\/\/ x(\d+) = (-?(?:0x[\da-f]+|0b[01]+|\d+))$/.exec(t))
      const vectors = new Map(claimsOf(source).map((c) => [c.line, c]))
      if (!claims.some(Boolean) && !vectors.size) continue
      const seen = new Set<number>()
      run(source, (line) => {
        const c = claims[line - 1]
        const v = vectors.get(line)
        if ((!c && !v) || seen.has(line)) return
        seen.add(line)
        if (v) expect(claimText(m, v), lines[line - 1].trim()).toBe(v.text)
        if (!c) return
        const n = BigInt(c[2].replace('-', ''))
        expect(BigInt.asIntN(64, m.x[+c[1]]), lines[line - 1].trim()).toBe(BigInt.asIntN(64, c[2][0] === '-' ? -n : n))
      })
      lines.forEach((t, k) => { if (claims[k] || vectors.has(k + 1)) expect(seen.has(k + 1), `never checked: ${t.trim()}`).toBe(true) })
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
    const output = run(x.solution)
    const should = /\/\/ should print (\S+)/.exec(x.solution)
    if (should) expect(output).toBe(should[1])
  })
  it.each(EXERCISES.filter((x) => x.call).map((x) => [x.id, x] as const))('%s: a failed case can be repeated in the simulator', (_id, x) => {
    // Stopping at once shows the registers as they came in, so every case can be compared with what the check set up.
    const wrong = x.solution.replace(new RegExp(`^${x.call}:\n`, 'm'), `${x.call}:\n        brk     #9\n`)
    const failed = check(x, wrong).results.filter((r) => !r.ok && r.program)
    expect(failed.length).toBe(x.cases64!.length)
    failed.forEach((r, n) => {
      const c = x.cases64![n]
      expect(r.program!.startsWith(wrong.trimEnd())).toBe(true)
      expect(restore(r.program!, x)).toBe(wrong)
      m.load(assemble(r.program!).program!)
      const stops: string[] = []
      for (let k = 0; k < 1000 && stops.length < 2 && !(m.stopped && m.stopped.kind !== 'breakpoint'); k++) { m.step(); if (m.stopped?.kind === 'breakpoint') stops.push(m.stopped.message) }
      expect(stops, 'stops before the call and in the function').toEqual(['Hit brk #0.', 'Hit brk #9.'])
      c.args.slice(0, 8).forEach((a, k) => { const v = numberOf(a, k); if (v !== null) expect(m.x[k]).toBe(v) })
      const memory = new DataView(m.ram.buffer)
      c.args.slice(8).forEach((a, k) => expect(memory.getBigInt64(m.sp - RAM_BASE + 8 * k, true)).toBe(BigInt(a as number)))
      for (let k = Math.min(8, c.args.length); k < 30; k++) expect(m.x[k], `x${k}`).toBe(junk(k))
      if (!usesVectors(wrong)) return
      c.doubles?.forEach((v, k) => expect(m.vectors.doubles[2 * k]).toBe(v))
      c.singles?.forEach((v, k) => expect(m.vectors.singles[4 * k]).toBe(Math.fround(v)))
      for (let k = Math.max(c.doubles?.length ?? 0, c.singles?.length ?? 0); k < 32; k++) expect(m.vectors.read(k, 64)).toBe(JUNK_VECTOR)
    })
  })
  it('explains what is wrong', () => {
    expect(altered('negate', 'add     x0, x0, #1', 'add     x0, x0, #2')).toMatch(/should return -9, but returned -8/)
    expect(altered('sum-to', 'mov     x1, #0', 'mov     x19, #0\n        mov     x1, #0')).toMatch(/x19 was changed/)
    expect(altered('mean', 'fdiv    d0, d0, d1', 'fdiv    d0, d0, d1\n        fmov    d8, d0')).toMatch(/d8 was changed/)
    expect(altered('nine', 'ldr     x9, [sp]', 'ldr     x9, [sp], #16')).toMatch(/sp moved by 16 bytes/)
    expect(altered('sum-to', 'sub     x0, x0, #1', 'nop')).toMatch(/still running/)
    expect(altered('swap', 'str     x3, [x0]', 'nop')).toMatch(/memory should hold/)
    expect(altered('write-text', 'svc     #0\n        ret', 'ret')).toMatch(/should print "Done\."/)
    expect(altered('times-ten', 'lsl     x0, x0, #1', 'mov     x1, #2\n        mul     x0, x0, x1')).toMatch(/without mul/)
    expect(altered('sum-to', 'mov     x0, x1\n        ret', 'mov     x8, #93\n        svc     #0')).toMatch(/ended inside the function/)
    expect(altered('total', 'str     x0, [x1]', 'nop')).toMatch(/total should be 84, but is 1/)
    expect(altered('hypotenuse', 'fsqrt   d0, d0', 'nop')).toMatch(/hypotenuse\(3, 4\): should return 5 in d0, but returned 25/)
    expect(altered('add-ints', 'sxtw    x0, w0', 'mov     w0, w0')).toMatch(/lower halves agree/)
    expect(altered('largest', 'ldr     x2, [x0] ', 'ldr     x2, [x9] ')).toMatch(/nothing is mapped at 0x0bad/)
    expect(altered('brighten', 'uqadd', 'add')).toMatch(/bytes \[/)
    expect(failure(check(exercise('same-secret'), exercise('same-secret').starter))).toMatch(/time depends on the data/)
    expect(failure(check(exercise('fast-sum'), exercise('fast-sum').starter))).toMatch(/the goal is 75 or fewer/)
  })
  it('hands code over between the simulator and the exercise, apart from the other course', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) })
    expect(A64.course).toBe(A64_KEY)
    const x = exercise('negate')
    const r = check(x, x.starter).results.find((y) => y.program)!
    expect(sendToExercise(x.id, r.program!.replace('// your code here', 'neg x0, x0'), A64.course)).toBe(true)
    expect([...store.keys()]).toEqual([handoffKey(A64_KEY)])
    expect(receive()).toBe('negate')
    expect(received.value).toBe('negate')
    expect(progress.code.negate).toBe(x.starter.replace('// your code here', 'neg x0, x0'))
    expect(receive()).toBe('')
    expect([...store.keys()]).toEqual([A64_KEY])
    vi.unstubAllGlobals()
  })
  it('puts back the values that a trial changed', () => {
    const x = exercise('total')
    const wrong = x.solution.replace('mul ', 'add ')
    const programs = check(x, wrong).results.filter((r) => !r.ok).map((r) => r.program!)
    expect(programs.length).toBe(3)
    expect(programs[1]).toContain('.xword 250')
    for (const p of programs) expect(restore(p, x)).toBe(wrong)
  })
  it('lines up code', () => { expect(layout('mov x0, #1 // one\nx:\nret  // back\n.data\n// note')).toBe('        mov     x0, #1          // one\nx:\n        ret                     // back\n.data\n// note') })

  const has = (...tools: string[]) => tools.every((t) => spawnSync(t, ['--version']).status === 0)
  const folder = (use: (dir: string) => void) => {
    const dir = mkdtempSync(join(tmpdir(), 'a64-course-'))
    try {
      for (const b of LESSONS.find((l) => l.id === 'tools')!.blocks) if (typeof b === 'object' && 'code' in b && b.file) writeFileSync(join(dir, b.file), b.code)
      use(dir)
    } finally { rmSync(dir, { recursive: true }) }
  }
  it.skipIf(!has('make', 'aarch64-linux-gnu-as', 'aarch64-linux-gnu-ld', 'qemu-system-aarch64'))('the files of the last unit build and run', () => folder((dir) => {
    const r = spawnSync('make', ['run'], { cwd: dir, encoding: 'utf8', timeout: 20000, input: '' })
    expect(r.stdout + r.stderr).toMatch(/The sum is 100\r?\n/)
    expect(r.status, r.stderr).toBe(0)
    expect(r.stderr).not.toMatch(/warning/i)
  }), 30000)
  it.skipIf(!has('aarch64-linux-gnu-as', 'aarch64-linux-gnu-ld'))('the program for Linux builds, and does the same here', () => folder((dir) => {
    for (const [tool, args] of [['as', ['-g', '-o', 'hello.o', 'hello.s']], ['ld', ['-o', 'hello', 'hello.o']]] as const) {
      const r = spawnSync(`aarch64-linux-gnu-${tool}`, args, { cwd: dir, encoding: 'utf8' })
      expect(r.stderr).toBe('')
      expect(r.status).toBe(0)
    }
    const code = LESSONS.find((l) => l.id === 'tools')!.blocks.find((b) => typeof b === 'object' && 'code' in b && b.file === 'hello.s') as { code: string }
    expect(run(code.code)).toBe('Hello from A64\n')
  }))
})
