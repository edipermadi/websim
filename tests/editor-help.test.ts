import { describe, expect, it } from 'vitest'
import { ARM_COURSE_HELP, ARM_HELP } from '../src/arm-help'
import { A64_COURSE_HELP, A64_HELP } from '../src/arm-v8/help'
import { MNEMONICS as A64_NAMES } from '../src/arm-v8/assembler'
import { GROUPS } from '../src/core/libc'
import { FUNCTIONS } from '../src/core/libc/docs'
import { explain, namesIn, statementAt, suggest, type Help } from '../src/editor-help'
import { RV32_COURSE_HELP, RV32_HELP } from '../src/rv32/help'
import { MNEMONICS as RV32_NAMES } from '../src/rv32/assembler'

/** `|` marks the place in the text. */
const at = (text: string) => { const [before] = text.split('|'); const lines = before.split('\n'); return [text.replace('|', ''), lines.length, lines.at(-1)!.length] as const }
const names = (help: Help, text: string, explicit = false) => suggest(help, ...at(text), explicit)?.list.map((s) => s.name) ?? []
const about = (help: Help, text: string) => explain(help, ...at(text))?.entry

describe('suggestions', () => {
  it('offers instructions at the start of a statement', () => {
    expect(names(ARM_HELP, 'ad|').slice(0, 3).sort()).toEqual(['adc', 'add', 'adr'])
    for (const t of ['  mo|', 'x: mo|', 'a: b: mo|', 'nop; mo|']) expect(names(ARM_HELP, t), t).toContain('mov')
    expect(names(ARM_HELP, 'be|')).toEqual(['beq'])
    expect(names(A64_HELP, 'b.e|')).toEqual(['b.eq'])
    expect(names(A64_HELP, 'cse|')).toContain('csel')
    expect(names(RV32_HELP, 'mul|')).toContain('mulhsu')
  })
  it('knows the state of ARM code', () => {
    expect(names(ARM_HELP, 'rs|')).not.toContain('rsc')
    expect(names(ARM_HELP, '.cpu cortex-a15\nrs|')).toContain('rsc')
    expect(names(ARM_HELP, '.cpu cortex-a15\n.thumb\nrs|')).not.toContain('rsc')
    expect(names(ARM_HELP, '.thumb\n.arm\nrs|')).toContain('rsc')
  })
  it('offers directives and macros', () => {
    for (const h of [ARM_HELP, A64_HELP, RV32_HELP]) expect(names(h, '.as|')).toEqual(expect.arrayContaining(['.ascii', '.asciz']))
    expect(names(ARM_HELP, '.macro swap a, b\n.endm\nsw|')[0]).toBe('swap')
  })
  it('offers the names of the program as operands', () => {
    const program = 'loop: nop\n.equ LOOPS, 4\nlong .req r4\n'
    expect(names(ARM_HELP, `${program}b lo|`)).toEqual(['loop', 'long', 'LOOPS'])
    expect(names(ARM_HELP, `${program}ldr r0, =lo|`)).toContain('loop')
    // Not the word that is being typed, nor registers.
    expect(names(ARM_HELP, 'lo| ')).not.toContain('lo')
    expect(names(ARM_HELP, 'r10x: nop\nmov r1, r10|')).toEqual([])
  })
  it('offers the C library where a function can be, but not in exercises', () => {
    expect(names(ARM_HELP, 'bl prin|')).toEqual(['printf'])
    expect(names(ARM_HELP, 'ldr r3, =put|')).toEqual(['puts', 'putchar'])
    expect(names(ARM_HELP, 'mov r0, prin|')).toEqual([])
    expect(names(ARM_COURSE_HELP, 'bl prin|')).toEqual([])
    expect(names(A64_HELP, 'bl prin|')).toEqual(['printf'])
    expect(names(A64_COURSE_HELP, 'bl prin|')).toEqual([])
    expect(names(RV32_HELP, 'call prin|')).toEqual(['printf'])
    expect(names(RV32_HELP, 'la a0, prin|')).toEqual(['printf'])
    for (const t of ['la prin|', 'li a0, prin|']) expect(names(RV32_HELP, t), t).toEqual([])
    expect(names(RV32_COURSE_HELP, 'call prin|')).toEqual([])
  })
  it('keeps out of the way', () => {
    for (const t of ['a|', 'mov r0, #12|', 'nop|', '.cpu cort|', '|']) expect(names(ARM_HELP, t), t).toEqual([])
    expect(names(ARM_HELP, 'a|', true).length).toBeGreaterThan(3)
  })
})

describe('explanations', () => {
  it('describes instructions as written', () => {
    expect(about(ARM_HELP, 'ad|ds r0, r1')).toMatchObject({ name: 'adds', title: 'Add', link: 'add' })
    expect(about(ARM_HELP, 'x: b|ne x')?.text).toMatch(/Here only if not equal\.$/)
    expect(about(ARM_HELP, 's|vc #3')?.text).toMatch(/Here: Print the zero-terminated string at r0\.$/)
    expect(about(ARM_HELP, '.cpu cortex-a15\nvadd|.i32 q0, q1, q2')?.title).not.toBe(about(ARM_HELP, 'vadd|.f32 s0, s1, s2')?.title)
    expect(about(A64_HELP, 'add| v0.4s, v1.4s, v2.4s')?.link).toBe('add-vector')
    expect(about(A64_HELP, 'add| x0, x1, x2')?.link).toBe('add')
    expect(about(A64_HELP, 'b.|eq x')?.text).toMatch(/Here if equal\.$/)
    for (const t of ['b.h|s x', 'bh|s x']) expect(about(A64_HELP, t)?.text, t).toMatch(/Here if higher or same, unsigned\.$/)
    expect(about(RV32_HELP, 'ad|d a0, a1, a2')?.lines[0]).toMatch(/^add /)
  })
  it('describes directives, names and functions', () => {
    expect(about(ARM_HELP, '.wo|rd 1')?.text).toMatch(/^Stores 4 bytes/)
    expect(about(ARM_HELP, 'x: nop\nb |x')?.title).toBe('label in line 1')
    expect(about(ARM_HELP, '.equ N, 4 * 2 @ eight\nmov r0, #|N')?.title).toBe('constant, 4 * 2')
    expect(about(RV32_HELP, '.equ N, 4 # four\nli a0, |N')?.title).toBe('constant, 4')
    expect(about(ARM_HELP, 'n .req r4\nmov |n, #1')?.title).toBe('another name for r4')
    expect(about(ARM_HELP, 'mov r|0, #1')?.title).toBe('register')
    expect(about(ARM_HELP, 'bl pri|ntf')?.lines[0]).toMatch(/^int printf/)
    for (const t of ['bl nothing|', 'nothing| r0', 'bl to|String', 'mov r0, #|1']) expect(about(ARM_HELP, t), t).toBeUndefined()
  })
  it('has help for every instruction of the assemblers', () => {
    const missing = (help: Help, list: Iterable<string>) => [...list].filter((n) => !about(help, `|${n} x0`) && !about(help, `|${n} v0.4s`))
    expect(missing(RV32_HELP, RV32_NAMES)).toEqual([])
    expect(missing(A64_HELP, A64_NAMES)).toEqual([])
  })
  it('describes every function of the C library that is offered', () => {
    const { 'Compiler support': _, ...groups } = GROUPS
    expect(Object.keys(FUNCTIONS)).toEqual(expect.arrayContaining(Object.values(groups).flat()))
    expect(Object.keys(FUNCTIONS)).toHaveLength(Object.values(groups).flat().length)
  })
  it('links only to places that exist', () => {
    for (const help of [ARM_HELP, A64_HELP, RV32_HELP]) {
      const book = help.book('')
      for (const t of ['.', 'a', 'v', 'c']) for (const s of suggest(help, t, 1, 1, true)?.list ?? []) expect(book.lookup(s.entry!()!.link), s.name).toBeDefined()
    }
    for (const help of [ARM_HELP, A64_HELP, RV32_HELP]) expect(help.book('').lookup(help.library!)).toBeDefined()
  })
  it('splits lines', () => {
    expect(statementAt('a: mov r0, r1; nop', 5)).toEqual({ op: 'mov', from: 3, to: 6, operands: ' r0, r1' })
    expect(statementAt('a: mov r0, r1; nop', 16)).toMatchObject({ op: 'nop', from: 15 })
    expect([...namesIn('a: b: nop\n c:').labels]).toEqual([['a', 1], ['b', 1], ['c', 2]])
  })
})
