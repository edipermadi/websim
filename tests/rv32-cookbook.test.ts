import { crc32 } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/rv32/assembler'
import { cookbook } from '../src/rv32/cookbook'
import { examples } from '../src/rv32/examples'
import { Machine, STACK_TOP } from '../src/rv32/machine'

function run(source: string): Machine {
  const { program, errors } = assemble(source)
  expect(errors).toEqual([])
  const m = new Machine()
  m.load(program!)
  for (let k = 0; k < 3e6 && m.step(); k++);
  expect(m.stopped?.message).toBe('Program exited.')
  expect(m.sp).toBe(STACK_TOP)
  return m
}
const find = (id: string) => cookbook.find((e) => e.id === `cookbook-${id}`)!
/** The output of a recipe after a change. */
const swap = (id: string, ...changes: [from: string | RegExp, to: string][]) => run(changes.reduce((s, [from, to]) => { expect(s).toMatch(from); return s.replace(from, () => to) }, find(id).source)).output
const first = (s: string) => s.split('\n')[0]
/** The plain recipe, and those with bit manipulation or vectors, if there are any. */
const both = (id: string) => [id, `${id}-zb`, `${id}-v`].filter(find)
/** How many instructions run in the function with this name, in all calls together. */
function inside(source: string, name: string): number {
  const { program } = assemble(source)
  const m = new Machine(), start = program!.symbols.get(name)!
  m.load(program!)
  let count = 0
  do if (m.pc === start) for (const back = m.r[1]; m.pc !== back; count++) m.step()
  while (m.step())
  return count
}

describe('RV32 cookbook', () => {
  it('has names of its own, and groups that stay together in the menu', () => {
    expect(new Set(examples.map((e) => e.id)).size).toBe(examples.length)
    expect(new Set(examples.map((e) => e.title)).size).toBe(examples.length)
    const groups = examples.map((e) => e.group)
    expect(groups.filter((g, k) => !k || g !== groups[k - 1]).length).toBe(new Set(groups).size)
  })
  it.each(cookbook.map((e) => [e.id, e] as const))('%s works', (_id, e) => {
    expect(run(e.source).output).toBe(e.output)
    // The comments have to fit into the editor.
    for (const l of e.source.split('\n')) expect(l.length, l).toBeLessThanOrEqual(100)
    // Only the Zb recipes need these instructions.
    expect(/\b(orc\.b|orn|ctz|clz|cpop|min|max|sh[123]add|bset|clmul)\b +a/.test(e.source)).toBe(e.group === 'Cookbook: Zb')
  })
  it.each(cookbook.filter((e) => e.id.endsWith('-zb')).map((e) => [e.id, e] as const))('%s says how many instructions it saves', (id, e) => {
    const plain = cookbook.find((x) => x.id === id.replace('-zb', ''))!
    expect(e.output).toBe(plain.output)
    const counts = [e, plain].map((x) => run(x.source).executed)
    expect(e.source.replace(/\n# /g, ' ')).toContain(`It takes ${counts[0]} instructions, and the plain recipe ${counts[1]}.`)
    expect(counts[0]).toBeLessThan(counts[1])
  })
  it.each(cookbook.filter((e) => e.id.endsWith('-v')).map((e) => [e.id, e] as const))('%s says how many instructions it saves', (id, e) => {
    const plain = cookbook.find((x) => x.id === id.replace(/-v$/, ''))!
    expect(e.output).toBe(plain.output)
    // Everything except the comment at the top and the function is the same.
    const name = /^\s+call +(\w+)/m.exec(e.source)![1]
    const rest = (s: string) => s.replace(/^(#.*\n)+/, '').replace(new RegExp(`^(#.*\\n)+${name}:\\n[^]*?\\n\\n`, 'm'), '')
    expect(rest(e.source)).toBe(rest(plain.source))
    expect(e.source).not.toBe(plain.source)
    const all = [e, plain].map((x) => run(x.source).executed), part = [e, plain].map((x) => inside(x.source, name))
    expect(e.source.replace(/\n# /g, ' ')).toContain(`It takes ${all[0]} instructions, and the plain recipe ${all[1]}. The function alone takes ${part[0]} instead of ${part[1]}.`)
    expect(part[0]).toBeLessThan(part[1])
  })
  it('handles texts of any length and at any address', () => {
    const text = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-+*/.,:!?'
    for (const n of [0, 1, 2, 3, 4, 5, 7, 8, 15, 16, 17, 20, 31, 32, 33, 63, 64, 70]) {
      const t = text.slice(0, n)
      for (const before of [0, 1, 2, 3]) {
        const put: [RegExp, string] = [/^text:( +\.asci[iz]) .*\n(?: +\.ascii .*\n)?/m, `        .balign 4\n        .fill ${before}, 1, 1\ntext: .ascii "${t}"\n`]
        for (const id of both('length')) expect(swap(id, [put[0], `${put[1]}        .byte 0\n`]), `${id} ${n} at ${before}`).toBe(`${n}\n`)
        for (const id of both('reverse')) expect(swap(id, put), `${id} ${n} at ${before}`).toBe(`${[...t].reverse().join('')}\n`)
        for (const id of both('letter')) expect(swap(id, put, ["'e'", "'A'"])).toBe(`${t.includes('A') ? 1 : 0}\n`)
      }
      for (const id of both('copy')) expect(swap(id, [/^from:.*\n.*\n/m, `from: .ascii "${t}"\n`])).toBe(`${t}\n`)
    }
  })
  it('handles other texts', () => {
    for (const [t, want] of [['', 0], ['   ', 0], ['a', 1], [' a', 1], ['a b', 2], ['a  b ', 2]] as const) expect(swap('words', ['  one two   three four ', t]), t).toBe(`${want}\n`)
    for (const id of both('to-number')) for (const [t, want] of [['', 0], ['0', 0], ['-0', 0], ['x', 0], ['7', 14], ['-1000000000', -2000000000], ['12-3', 24], ['5:', 10], ['5/', 10]] as const) expect(swap(id, ['  -1234 apples', t]), t).toBe(`${want}\n`)
    for (const [text, word] of [['aaab', 'aab'], ['', 'a'], ['abc', ''], ['abc', 'c'], ['ab', 'abc'], ['mississippi', 'issip']]) expect(first(swap('find', ['a needle in a haystack', text], ['"hay"', `"${word}"`])), `${word} in ${text}`).toBe(String(text.indexOf(word)))
    for (const [a, b] of [['', ''], ['', 'a'], ['a', ''], ['é', 'z'], ['ab', 'aa'], ['0123456789abcdef', '0123456789abcdef'], ['0123456789abcdef', '0123456789abcdefg'], ['0123456789abcdefghijZ', '0123456789abcdefghija']]) for (const id of both('compare')) expect(first(swap(id, ['"apple"', `"${a}"`], ['"apricot"', `"${b}"`]))).toBe(`${a} ${a < b ? '<' : a > b ? '>' : '='} ${b}`)
    for (const [t, ok] of [['', 'yes'], ['('.repeat(64) + ')'.repeat(64), 'yes'], ['('.repeat(65) + ')'.repeat(65), 'no'], ['}', 'no'], ['{)', 'no'], ['[]]', 'no']]) expect(first(swap('brackets', ['"{[()]}()"', `"${t}"`]))).toBe(`${t} ${ok}`)
  })
  it('handles other arrays', () => {
    const lists = ['1, 2, 3, 4, 5, 6, 7, 8, 9, 10', '9, 8, 7, 6, 5, 4, 3, 2, 1, 0', '5, 5, 5, 5, 5, 5, 5, 5, 5, 5', '-2147483648, 2147483647, 0, -1, 1, 2147483647, -2147483648, 0, 3, -3']
    for (const list of lists) {
      const sorted = `${list.split(', ').map(Number).sort((a, b) => a - b).join(' ')} \n`
      expect(swap('quicksort', [/\.word .*/, `.word ${list}`])).toBe(sorted)
      expect(swap('insertion-sort', [/\.word .*/, `.word ${list}`], ['a1, 7', 'a1, 10'], ['s1, 7', 's1, 10'])).toBe(sorted)
      const [low, ...rest] = sorted.trim().split(' ')
      for (const id of both('min-max')) expect(swap(id, [/\.word .*/, `.word ${list}`], ['a1, 16', 'a1, 10'])).toBe(`${low} ${rest.at(-1)}\n`)
    }
    for (const id of both('min-max')) expect(swap(id, ['a1, 16', 'a1, 1'])).toBe('17 17\n')
    for (const id of both('binary-search')) {
      for (const [key, at] of [[2, 0], [89, 8], [1, -1], [90, -1], [13, 4], [-5, -1]]) expect(first(swap(id, ['a2, 21', `a2, ${key}`]))).toBe(String(at))
      expect(first(swap(id, ['a1, 9', 'a1, 0']))).toBe('-1')
    }
  })
  it('keeps some numbers', () => {
    const list = [5, -1, 0, 7, 2147483647, -2147483648, 1, 1, -9, 3, 12, 0, 8, -4, 6, 10]
    for (const id of both('keep')) for (const n of [0, 1, 2, 3, 4, 5, 8, 9, 15, 16]) expect(swap(id, [/\.word .*\n.*\.word .*/, `.word ${list}`], ['a2, 16', `a2, ${n}`]), `${id} ${n}`).toBe(`${list.slice(0, n).filter((x) => x > 0).map((x) => `${x} `).join('')}\n`)
  })
  it('multiplies matrices of other sizes', () => {
    for (const n of [1, 2, 3, 5, 8, 9, 16]) {
      const a = Array.from({ length: n * n }, (_, k) => (k * 7) % 11 - 5), b = a.map((_, k) => (k * 5) % 13 - 6)
      const want = Array.from({ length: n }, (_, i) => `${Array.from({ length: n }, (_, j) => a.slice(0, n).reduce((sum, _, k) => sum + a[i * n + k] * b[k * n + j], 0)).join(' ')} \n`).join('')
      const rows = (name: string, x: number[]): [RegExp, string] => [new RegExp(`^${name}:.*\\n( +\\.float.*\\n)*`, 'm'), `${name}: .float ${x.join(', ')}\n`]
      for (const id of both('matrix')) expect(swap(id, ['N, 4', `N, ${n}`], rows('left', a), rows('right', b)), `${id} ${n}`).toBe(want)
    }
  })
  it('handles pictures of any size and with any weight', () => {
    const line = (x: number[]) => `${x.map((v) => `${v} `).join('')}\n`
    const bytes = Array.from({ length: 120 }, (_, k) => (k * 89 + 255) & 255)
    for (const n of [1, 2, 15, 16, 17, 33, 40]) {
      const grey = Array.from({ length: n }, (_, k) => (77 * bytes[3 * k] + 150 * bytes[3 * k + 1] + 29 * bytes[3 * k + 2]) >> 8)
      for (const id of both('grey')) expect(swap(id, ['PIXELS, 18', `PIXELS, ${n}`], [/^colours:.*\n( +\.byte.*\n)*/m, `colours: .byte ${bytes}\n`]), `${id} ${n}`).toBe(line(grey))
      const a = bytes.slice(0, n), b = bytes.slice(50, 50 + n)
      for (const w of [0, 1, 64, 127, 128]) for (const id of both('mix')) {
        expect(swap(id, ['SIZE, 20', `SIZE, ${n}`], ['a4, 96', `a4, ${w}`], [/^day:.*\n( +\.byte.*\n)*/m, `day: .byte ${a}\n`], [/^night:.*\n( +\.byte.*\n)*/m, `night: .byte ${b}\n`]), `${id} ${n} ${w}`).toBe(line(a.map((x, k) => (x * w + b[k] * (128 - w) + 64) >> 7)))
      }
    }
  })
  it('computes checksums like zlib', () => {
    const text = 'The quick brown fox jumps over the lazy dog, twice a day.....'
    for (let n = 4; n <= 60; n += 4) for (const id of both('crc')) expect(swap(id, [/"Was .*"/, `"${text.slice(0, n)}"`], ['a1, 32', `a1, ${n}`]), `${id} ${n}`).toBe(`0x${crc32(text.slice(0, n)).toString(16).padStart(8, '0')}\n`)
  })
  it('calculates with other numbers', () => {
    const numbers = [0, 1, 2, 3, 4, 7, 10, 15, 16, 17, 99, 1000, 65535, 65536, 0x7fffffff, 0x80000000, 0xfffe0001, 0xfffe0000, 0xffffffff]
    for (const n of numbers) {
      for (const id of both('root')) expect(first(swap(id, ['a0, 99', `a0, ${n}`])), `${id} ${n}`).toBe(String(Math.floor(Math.sqrt(n))))
      expect(first(swap('to-text', ['a0, -1 ', `a0, ${n} `]))).toBe(String(n))
      for (const id of both('ones')) expect(swap(id, [/0xff, -1/, `0xff, ${n}`])).toBe(`${77 - 32 + n.toString(2).replaceAll('0', '').length}\n`)
      for (const d of numbers) {
        expect(first(swap('multiply', ['a0, 123', `a0, ${n}`], ['a1, 456', `a1, ${d}`]))).toBe(String(Math.imul(n, d)))
        if (d && d <= 0x80000000) expect(swap('divide', ['a0, 1000', `a0, ${n}`], ['a1, 7', `a1, ${d}`])).toBe(`${Math.floor(n / d)} ${n % d}\n`)
      }
    }
    for (const [n, want] of [[1, '\n'], [2, '2 \n'], [97, '97 \n'], [49, '7 7 \n'], [1024, `${'2 '.repeat(10)}\n`], [4294967291, '4294967291 \n'], [4294967295, '3 5 17 257 65537 \n']] as const) expect(swap('factors', ['s0, 1234567890', `s0, ${n}`])).toBe(want)
    for (const [a, b, m] of [[2, 0, 7], [0, 5, 7], [3, 1000, 1009], [65535, 65535, 65536], [4294967295, 4294967295, 65521], [5, 1, 2]]) {
      let want = 1n
      for (const bit of b.toString(2)) want = want * want * (bit === '1' ? BigInt(a) : 1n) % BigInt(m)
      expect(swap('power', ['a0, 4', `a0, ${a}`], ['a1, 13', `a1, ${b}`], ['a2, 497', `a2, ${m}`])).toBe(`${want}\n`)
    }
    let product = 1n
    for (let n = 1; n <= 34; n++) { product *= BigInt(n); expect(swap('big', ['s0, 34', `s0, ${n}`])).toBe(`${product}\n`) }
  })
})
