import { describe, expect, it } from 'vitest'
import { ARM_V7 } from '../src/arm-v7'
import { assemble } from '../src/core/assembler'
import { pair, sizeOf, versionOf } from '../src/core/compare'
import { examples } from '../src/examples'

const both = (source: string) => {
  const { program, errors } = assemble(source)
  expect(errors).toEqual([])
  return { arm: versionOf(source, program!, true), thumb: versionOf(source, program!, false) }
}
const code = (v: { program: ReturnType<typeof assemble>['program'] }) => ARM_V7.rows(v.program!).filter((r) => !r.data).map((r) => `${r.mnemonic} ${r.operands}`.trim())
function run(program: NonNullable<ReturnType<typeof assemble>['program']>, input: string) {
  const m = ARM_V7.machine
  ARM_V7.load(program)
  for (let k = 0; k < 3e6 && !m.stopped; k++) {
    m.step()
    if (m.stopped && (m.stopped as { kind: string }).kind === 'input' && input) { m.type!(input); input = '' }
  }
  return [m.stopped?.kind, m.output]
}

describe('ARM and Thumb-2 versions', () => {
  it('keep the program as written', () => {
    const { arm, thumb } = both('main: movs r0, #1\nadds r0, r0, #300\nbx lr')
    expect([arm.written, thumb.written]).toEqual([false, true])
    expect(code(arm)).toEqual(['movs r0, #1', 'adds r0, r0, #0x12c', 'bx lr'])
    expect([sizeOf(arm.program!), sizeOf(thumb.program!)]).toEqual([{ instructions: 3, bytes: 12, constants: 0 }, { instructions: 3, bytes: 8, constants: 0 }])
  })
  it('add IT blocks to conditional ARM code', () => {
    const head = '.cpu cortex-a15\n.arm\nmain: cmp r0, r1\n'
    const its = (body: string) => code(both(`${head}${body}\nbx lr`).thumb).filter((l) => /^it/.test(l))
    expect(its('subgt r0, r0, r1\nsublt r1, r1, r0\nbne main')).toEqual(['it gt', 'it lt'])
    expect(its('movgt r0, #1\nmovle r0, #2\naddgt r2, r2, #1')).toEqual(['itet gt'])
    expect(its('moveq r0, #1\nmoveq r0, #2\nmoveq r0, #3\nmoveq r0, #4\nmoveq r0, #5')).toEqual(['itttt eq', 'it eq'])
    expect(its('moveq r0, #1\nx: moveq r0, #2')).toEqual(['it eq', 'it eq'])
    expect(its('bxeq lr\nmoveq r0, #2')).toEqual(['it eq', 'it eq'])
    expect(its('it eq\nmoveq r0, #1')).toEqual(['it eq'])
    // A label stays in front of its block.
    expect(code(both(`${head}x: moveq r0, #1\nb x`).thumb).at(-1)).toMatch(/<x>/)
  })
  it('name the lines that one of them cannot have', () => {
    const { arm } = both('main: cbz r0, x\nmovs r0, #1\nx: bx lr')
    expect([...arm.missing.keys()]).toEqual([1])
    expect(code(arm)).toEqual(['movs r0, #1', 'bx lr'])
    const { thumb } = both('.cpu cortex-a15\n.arm\nmain: rsc r0, r1, r2\nmoveq r0, #1\nbx lr')
    expect([...thumb.missing.keys()]).toEqual([3])
    expect(code(thumb)).toEqual(['it eq', 'moveq r0, #1', 'bx lr'])
  })
  it('align ARM code after data', () => {
    const { arm } = both('main: b x\n.byte 1, 2\nx: movs r0, #1\nbx lr')
    expect(arm.missing.size).toBe(0)
    expect(arm.program!.symbols.get('x')! % 4).toBe(0)
  })
  it('do the same as the original', () => {
    const converted: string[] = []
    for (const e of examples) {
      const { arm, thumb } = both(e.source)
      expect([arm.program, thumb.program], e.id).not.toContain(null)
      for (const [name, v] of [['arm', arm], ['thumb', thumb]] as const) {
        if (v.written || v.missing.size) continue
        // Interrupts work differently on CPUs with ARM state.
        if (['systick', 'pendsv'].includes(e.id)) continue
        // It calls by reading pc, which is 8 bytes ahead in ARM state only.
        if (e.id === 'arm-pointers') continue
        converted.push(`${e.id} ${name}`)
        const original = assemble(e.source).program!
        expect(run(v.program!, e.input ?? ''), `${e.id} ${name}`).toEqual(run(original, e.input ?? ''))
      }
    }
    expect(converted.length).toBeGreaterThan(12)
  })
  it('pair instructions', () => {
    const m = (...names: string[]) => names.map((mnemonic) => ({ mnemonic }))
    const names = (a: string[], t: string[]) => pair(m(...a), m(...t)).map((p) => p.map((x) => x?.mnemonic ?? '-').join(' '))
    expect(names(['addgt'], ['it', 'addgt'])).toEqual(['- it', 'addgt addgt'])
    expect(names(['a', 'b'], ['a'])).toEqual(['a a', 'b -'])
    expect(names([], ['cbz'])).toEqual(['- cbz'])
  })
})
