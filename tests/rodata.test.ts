import { describe, expect, it } from 'vitest'
import type { Arch } from '../src/arch'
import { ARM_V7 } from '../src/arm-v7'
import { A64 } from '../src/arm-v8/arch'
import { RV32 } from '../src/rv32/arch'

/** A program that defines constants in the middle of its code, by name of the simulator. */
const PROGRAMS: [Arch, string, number][] = [
  [ARM_V7 as unknown as Arch, 'ldr r4, =text\n.section .rodata\ntext: .asciz "Hi"\n.text\nldrb r0, [r4]\nsvc #1\n.section .rodata.more\n.align 2\nnumber: .word 0x12345678, text\n.text\nldr r1, =number\nldr r2, [r1]\nldr r3, =0x12345678\nsubs r0, r2, r3\nsvc #0\n', 8],
  [A64 as unknown as Arch, 'ldr x4, =text\n.section .rodata\ntext: .asciz "Hi"\n.text\nldrb w0, [x4]\nsvc #1\n.section .rodata.more\n.align 2\nnumber: .word 0x12345678, text\n.text\nldr x1, =number\nldr w2, [x1]\nldr w3, =0x12345678\nsubs w0, w2, w3\nmov x8, #93\nsvc #0\n', 16],
  [RV32 as unknown as Arch, 'la s0, text\n.section .rodata\ntext: .asciz "Hi"\n.text\nlbu a0, 0(s0)\nli a7, 11\necall\n.section .rodata.more\n.align 2\nnumber: .word 0x12345678, text\n.text\nla a1, number\nlw a2, 0(a1)\nli a3, 0x12345678\nsub a0, a2, a3\nli a7, 93\necall\n', 8],
]

describe('.rodata', () => {
  it.each(PROGRAMS.map((p) => [p[0].title, ...p] as const))('%s: goes after the code, wherever it is written', (_t, arch, source, align) => {
    const { program, errors } = arch.assemble(source)
    expect(errors).toEqual([])
    const p = program!
    const text = p.symbols.get('text')!, number = p.symbols.get('number')!
    expect(text % align).toBe(0)
    expect(number).toBe(text + 4)
    expect([...p.symbols.keys()].sort()).toEqual(['number', 'text'])
    // Instructions and constant pools come first, and the listing is in order of addresses.
    expect(Math.max(...p.lineOf.keys())).toBeLessThan(text)
    const at = p.listing.map((e) => e.address)
    expect(at).toEqual([...at].sort((a, b) => a - b))
    expect(p.listing.filter((e) => e.address >= text).every((e) => e.kind === 'data')).toBe(true)
    expect(p.code.length).toBe(number + 8 - arch.codeBase)
    expect(new DataView(p.code.buffer).getUint32(number + 4 - arch.codeBase, true)).toBe(text)
    arch.load(p)
    while (arch.machine.step());
    expect(arch.machine.output).toBe('H')
    expect(arch.machine.stopped).toMatchObject({ kind: 'exit', message: expect.not.stringMatching(/code [1-9]/) })
  })
  it('holds no instructions, and counts towards the size of the code', () => {
    for (const [arch] of PROGRAMS) {
      expect(arch.assemble('nop\n.section .rodata\nnop\n').errors[0]).toMatchObject({ line: 3, message: expect.stringMatching(/must be in the \.text section/) })
      expect(arch.assemble('nop\n.section .rodata\n.space 0x1fffc\n').errors[0]?.message).toMatch(/does not fit in 128 KB/)
      expect(arch.assemble('nop\n.section .rodata\n.space 0x1fff0\n').errors).toEqual([])
      expect(arch.assemble('.section .rodata\n.word 1\n').errors[0]?.message).toBe('The program has no instructions')
    }
  })
})
