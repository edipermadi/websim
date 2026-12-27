import { describe, expect, it } from 'vitest'
import type { Arch } from '../src/arch'
import { ARM_V7 } from '../src/arm-v7'
import { A64 } from '../src/arm-v8/arch'
import { RV32 } from '../src/rv32/arch'
import { changedWatch, resolveWatch, watchHex, watchSigned, type Watch } from '../src/watch'

/** Runs a program, and lists each change of a watched value with the line that made it. */
function changes(arch: Arch, source: string, text: string, size = 4): string[] {
  const { program, errors } = arch.assemble(source)
  expect(errors).toEqual([])
  arch.load(program!)
  const w = resolveWatch({ text, size }, arch.machine, program!, arch.register)
  if (typeof w === 'string') return [w]
  const list: string[] = []
  for (let alive = true; alive;) {
    const line = program!.lineOf.get(arch.machine.pc)
    alive = arch.machine.step()
    const c = changedWatch([w])
    if (c) list.push(`${line}: ${c.from} to ${c.to}`)
  }
  expect(arch.machine.stopped?.kind).toBe('exit')
  return list
}

const DATA = '\n.data\nfirst: .word 5\ntotal: .word 0x100\n'
const ARM = `ldr r0, =total\nmovs r1, #7\nstr r1, [r0]\nstr r1, [r0]\nmovs r1, #9\nstrb r1, [r0, #1]\nbx lr${DATA}`
const A64_SOURCE = `ldr x0, =total\nmov w1, #7\nstr w1, [x0]\nstr w1, [x0]\nmov x2, #-1\nstr x2, [x0, #-4]\nret${DATA}`
const RISCV = `la a0, total\nli a1, 7\nsw a1, 0(a0)\nsw a1, 0(a0)\nli a1, 9\nsb a1, 1(a0)\nret${DATA}`

describe('watches', () => {
  it('notice writes that change memory, and only those', () => {
    expect(changes(ARM_V7 as unknown as Arch, ARM, 'total')).toEqual(['3: 256 to 7', `6: 7 to ${0x907}`])
    expect(changes(RV32 as unknown as Arch, RISCV, 'total')).toEqual(['3: 256 to 7', `6: 7 to ${0x907}`])
    // The last store covers both words.
    expect(changes(A64 as unknown as Arch, A64_SOURCE, 'total')).toEqual(['3: 256 to 7', `6: 7 to ${0xffffffff}`])
  })
  it('look at the given size and place only', () => {
    const arm = ARM_V7 as unknown as Arch
    expect(changes(arm, ARM, 'total', 1)).toEqual(['3: 0 to 7'])
    expect(changes(arm, ARM, 'total + 1', 1)).toEqual(['3: 1 to 0', '6: 0 to 9'])
    expect(changes(arm, ARM, 'first')).toEqual([])
    expect(changes(arm, ARM, '20000004')).toEqual(changes(arm, ARM, 'first+0x4'))
    expect(changes(A64 as unknown as Arch, A64_SOURCE, 'first', 8)).toEqual([`3: ${0x10000000005n} to ${0x700000005n}`, `6: ${0x700000005n} to ${0xffffffffffffffffn}`])
  })
  it('follow registers, by any name', () => {
    expect(changes(ARM_V7 as unknown as Arch, ARM, 'R1')).toEqual(['2: 0 to 7', '5: 7 to 9'])
    expect(changes(RV32 as unknown as Arch, RISCV, 'x11')).toEqual(changes(RV32 as unknown as Arch, RISCV, 'a1'))
    expect(changes(A64 as unknown as Arch, A64_SOURCE, 'x2')).toEqual([`5: 0 to ${0xffffffffffffffffn}`])
    expect(changes(A64 as unknown as Arch, A64_SOURCE, 'w2')).toEqual([`5: 0 to ${0xffffffff}`])
  })
  it('follow the stack pointer', () => {
    expect(changes(ARM_V7 as unknown as Arch, 'push {r0, lr}\npop {r0, pc}', 'sp')).toEqual([`1: ${0x20010000} to ${0x2000fff8}`, `2: ${0x2000fff8} to ${0x20010000}`])
  })
  it('explain what cannot be watched', () => {
    const arm = ARM_V7 as unknown as Arch
    expect(changes(arm, ARM, 'missing')).toEqual(['There is no register or label called missing.'])
    expect(changes(arm, ARM, 'total * 2')[0]).toMatch(/^Enter a register/)
    expect(changes(arm, ARM, '0x10')).toEqual(['Nothing is mapped at 0x10.'])
    expect(changes(arm, ARM, '2000ffff')).toEqual(['Nothing is mapped at 0x20010000.'])
    for (const a of [ARM_V7, A64, RV32]) expect(changes(a as unknown as Arch, a === RV32 ? RISCV : a === A64 ? A64_SOURCE : ARM, 'pc')[0]).toMatch(/breakpoint/)
  })
  it('report a change once, also when several values change', () => {
    let a = 1, b = 2
    const w: (Watch | string)[] = [{ read: () => a, size: 4, last: 1 }, 'missing', { read: () => b, size: 4, last: 2 }]
    a = b = 3
    expect(changedWatch(w)).toEqual({ index: 0, from: 1, to: 3 })
    expect(changedWatch(w)).toBeNull()
  })
  it('format values by size', () => {
    expect([watchHex(5, 1), watchHex(5, 4), watchHex(5n, 8)]).toEqual(['0x05', '0x00000005', '0x0000000000000005'])
    expect([watchSigned(255, 1), watchSigned(0xffffffff, 4), watchSigned(0x8000000000000000n, 8)]).toEqual(['-1', '-1', '-9223372036854775808'])
  })
})
