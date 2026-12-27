import { describe, expect, it } from 'vitest'
import { cookbook } from '../src/cookbook'
import { assemble } from '../src/core/assembler'
import { Machine } from '../src/core/machine'
import { examples } from '../src/examples'

describe('cookbook', () => {
  it('has every recipe for both instruction sets', () => {
    const ids = (set: string) => cookbook.filter((e) => e.id.startsWith(`${set}-`)).map((e) => e.id.slice(set.length + 1))
    expect(ids('arm')).toEqual(ids('thumb'))
    expect(new Set(examples.map((e) => e.id)).size).toBe(examples.length)
    expect(new Set(examples.map((e) => e.title)).size).toBe(examples.length)
  })
  it.each(cookbook.map((e) => [e.id, e] as const))('%s is pure and works', (id, e) => {
    const { program, errors } = assemble(e.source, false)
    expect(errors).toEqual([])
    const arm = id.startsWith('arm-')
    for (const x of program!.listing) if (x.kind === 'code') expect(x.arm).toBe(arm)
    expect(program!.profile).toBe(arm ? 'a' : 'm')
    const m = new Machine()
    m.load(program!)
    for (let k = 0; k < 1e5 && !m.stopped; k++) m.step()
    expect(m.output).toBe(e.output)
    expect(m.stopped).toMatchObject({ kind: 'exit' })
    // The comments have to fit into the editor.
    for (const l of e.source.split('\n')) expect(l.length, l).toBeLessThanOrEqual(84)
  })
})
