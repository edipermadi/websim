import { describe, expect, it } from 'vitest'
import { assemble } from '../src/arm-v8/assembler'
import { cookbook } from '../src/arm-v8/cookbook'
import { examples } from '../src/arm-v8/examples'
import { Machine, STACK_TOP } from '../src/arm-v8/machine'

function run(source: string): Machine {
  const { program, errors } = assemble(source, false)
  expect(errors).toEqual([])
  const m = new Machine()
  m.load(program!)
  for (let k = 0; k < 1e5 && m.step(); k++);
  return m
}
const find = (id: string) => cookbook.find((e) => e.id === id)!

describe('A64 cookbook', () => {
  it('has names of its own, and groups that stay together in the menu', () => {
    expect(new Set(examples.map((e) => e.id)).size).toBe(examples.length)
    expect(new Set(examples.map((e) => e.title)).size).toBe(examples.length)
    const groups = examples.map((e) => e.group)
    expect(groups.filter((g, k) => !k || g !== groups[k - 1]).length).toBe(new Set(groups).size)
  })
  it.each(cookbook.map((e) => [e.id, e] as const))('%s works', (_id, e) => {
    const m = run(e.source)
    expect(m.output).toBe(e.output)
    expect(m.stopped).toMatchObject({ kind: 'exit' })
    expect(m.sp).toBe(STACK_TOP)
    // The comments have to fit into the editor.
    for (const l of e.source.split('\n')) expect(l.length, l).toBeLessThanOrEqual(96)
  })
  it.each(cookbook.filter((e) => e.id.endsWith('-neon')).map((e) => [e.id, e] as const))('%s says how many instructions it saves', (id, e) => {
    const plain = find(id.replace('-neon', ''))
    expect(e.output).toBe(plain.output)
    const counts = [e, plain].map((x) => run(x.source).executed)
    expect(e.source).toContain(`It takes ${counts[0]} instructions, and the plain recipe ${counts[1]}.`)
    expect(counts[0]).toBeLessThan(counts[1])
  })
  it('works at the edges, too', () => {
    const text = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-+*/.,:!?'
    for (const v of ['', '-neon']) for (const n of [0, 1, 2, 15, 16, 17, 31, 32, 33, 48, 63, 64, 65, 70]) for (const before of [0, 1, 7, 15]) {
      const t = text.slice(0, n)
      const put = (id: string) => find(`cookbook-${id}${v}`).source.replace(/^text:( +\.asci[iz]) .*\n(?: +\.ascii .*\n)?/m, `        .balign 16\n        .fill ${before}, 1, 1\ntext: $1 "${t}"\n`)
      expect(run(put('length')).output, `${n} at ${before}`).toBe(`${n}\n`)
      expect(run(put('reverse')).output, `${n} at ${before}`).toBe(`${[...t].reverse().join('')}\n`)
      expect(run(put('letter').replace("#'e'", "#'A'")).output).toBe(`${t.includes('A') ? 1 : 0}\n`)
      if (v && n < 32) continue
      const m = run(find(`cookbook-copy${v}`).source.replace(/^from:.*\n.*\n/m, `from: .ascii "${t}"\n`))
      expect(m.output).toBe(`${t}\n`)
    }
    const swap = (id: string, from: string | RegExp, to: string) => { const s = find(`cookbook-${id}`).source; expect(s).toMatch(from); return run(s.replace(from, to)).output }
    for (const n of [0n, 1n, 2n, 3n, 4n, 15n, 16n, 17n, 0x3fffffffn ** 2n - 1n, 0x3fffffffn ** 2n]) {
      let r = 0n
      while ((r + (1n << 20n)) ** 2n <= n) r += 1n << 20n
      while ((r + 1n) ** 2n <= n) r++
      expect(swap('root', /mov     x0, #99/, `ldr     x0, =${n}`).split('\n')[0], String(n)).toBe(String(r))
    }
    for (const [n, want] of [[2, '2 \n'], [97, '97 \n'], [49, '7 7 \n'], [1024, '2 '.repeat(10) + '\n']] as const) expect(swap('factors', '=1234567890', `=${n}`)).toBe(want)
    for (const [key, at] of [[2, 0], [89, 8], [1, -1], [90, -1], [13, 4]]) expect(swap('binary-search', /x2, #21/, `x2, #${key}`).split('\n')[0]).toBe(String(at))
    for (const [t, want] of [['0', 0], ['-0', 0], ['x', 0], ['7', 14], ['99999999999', 199999999998], ['12-3', 24]] as const) expect(swap('to-number', '  -1234 apples', t)).toBe(`${want}\n`)
    for (const list of ['1, 2, 3, 4, 5, 6, 7, 8, 9, 10', '9, 8, 7, 6, 5, 4, 3, 2, 1, 0', '5, 5, 5, 5, 5, 5, 5, 5, 5, 5']) expect(swap('quicksort', /\.xword .*/, `.xword ${list}`)).toBe(`${list.split(', ').map(Number).sort((a, b) => a - b).join(' ')} \n`)
  })
})
