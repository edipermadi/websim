import { describe, expect, it } from 'vitest'
import type { Arch } from '../src/arch'
import { ARM_V7 } from '../src/arm-v7'
import { A64 } from '../src/arm-v8/arch'
import { createEdits, parseValue } from '../src/edits'
import { RV32 } from '../src/rv32/arch'
import { memoryPlace, resolveWatch, type Watch } from '../src/watch'

const DATA = '\n.data\ntotal: .word 5\n'
const PROGRAMS: [Arch, string, string][] = [
  [ARM_V7 as unknown as Arch, 'r', `ldr r0, =total\nldr r1, [r0]\nadds r2, r1, r1\nstr r2, [r0]\nbx lr${DATA}`],
  [A64 as unknown as Arch, 'x', `ldr x0, =total\nldr w1, [x0]\nadds x2, x1, x1\nstr w2, [x0]\nret${DATA}`],
  [RV32 as unknown as Arch, 'x1', `la x10, total\nlw x11, 0(x10)\nadd x12, x11, x11\nsw x12, 0(x10)\nret${DATA}`],
]

describe('edits by hand', () => {
  it.each(PROGRAMS.map((p) => [p[0].title, ...p] as const))('%s: are used by the program, and undone in order', (_t, arch, r, source) => {
    const { machine } = arch
    const { program, errors } = arch.assemble(source)
    expect(errors).toEqual([])
    arch.load(program!)
    const edits = createEdits(() => machine)
    const total = resolveWatch({ text: 'total', size: 4 }, machine, program!, arch) as Watch
    const one = arch.register(`${r}1`)!, two = arch.register(`${r}2`)!
    const state = () => JSON.stringify([machine.pc, machine.executed, [...arch.snapshot()[0]], Number(total.read()), machine.stopped])
    const past: string[] = []
    const then = (f: () => void) => { past.push(state()); f() }
    const pcOf = (line: number) => [...program!.lineOf].find(([, l]) => l === line)![0]
    const stepTo = (line: number) => { while (machine.pc !== pcOf(line)) then(() => machine.step()) }

    then(() => edits.write(total, 7n))
    stepTo(3)
    expect(Number(one.read())).toBe(7)
    then(() => edits.write(one, 20n))
    then(() => edits.write(one, 21n))
    then(() => machine.step())
    expect(Number(two.read())).toBe(42)
    then(() => machine.step())
    expect(Number(total.read())).toBe(42)
    // Back to the start, one by one.
    while (past.length) {
      expect(edits.canUndo()).toBe(true)
      edits.undo()
      expect(state()).toBe(past.pop())
    }
    expect(edits.canUndo()).toBe(false)
  })
  it('can be taken back after they made an instruction fail', () => {
    for (const [arch, r, source] of PROGRAMS) {
      const { program } = arch.assemble(source)
      arch.load(program!)
      const edits = createEdits(() => arch.machine)
      const at = [...program!.lineOf].find(([, l]) => l === 2)![0]
      while (arch.machine.pc !== at) arch.machine.step()
      const base = arch.register(`${r}0`)!
      const good = base.read()
      edits.write(base, 0x10n)
      expect(arch.machine.step()).toBe(false)
      expect(arch.machine.stopped?.kind).toBe('fault')
      edits.undo()
      expect(base.read()).toBe(good)
      expect(arch.machine.stopped).toBeNull()
      expect(arch.machine.step()).toBe(true)
    }
  })
  it('reach only what can change', () => {
    const [arch, , source] = PROGRAMS[0]
    const { program } = arch.assemble(source)
    arch.load(program!)
    expect(memoryPlace(arch.codeBase, 1, arch.machine, arch.ramBase).write).toBeUndefined()
    expect(memoryPlace(0xe000ed08, 1, arch.machine, arch.ramBase).write).toBeUndefined()
    expect(memoryPlace(arch.stackTop - 1, 1, arch.machine, arch.ramBase).write).toBeDefined()
    expect(memoryPlace(arch.stackTop, 1, arch.machine, arch.ramBase).write).toBeUndefined()
    expect(ARM_V7.register('pc')).toBeNull()
    expect(RV32.register('zero')).toBeNull()
    expect(A64.register('xzr')).toBeNull()
    const sp = ARM_V7.register('sp')!
    sp.write!(0x2000fff7n)
    expect(sp.read()).toBe(0x2000fff4)
    A64.register('x5')!.write!(0xffffffffffffffffn)
    A64.register('w5')!.write!(1n)
    expect(A64.register('x5')!.read()).toBe(1n)
  })
  it('read decimal and hex values that fit', () => {
    expect([parseValue('255', 1), parseValue('-1', 1), parseValue('0xFF', 1), parseValue(' 0xffff_ffff ', 4), parseValue('-1', 8)]).toEqual([255n, 255n, 255n, 0xffffffffn, 0xffffffffffffffffn])
    for (const [t, size] of [['256', 1], ['-129', 1], ['ff', 1], ['', 4], ['1.5', 4], ['0x', 4], ['0x100000000', 4]] as const) expect(parseValue(t, size), t).toBeNull()
  })
})
