import { describe, expect, it } from 'vitest'
import { MNEMONICS, assemble } from '../src/arm-v8/assembler'
import { examples } from '../src/arm-v8/examples'
import { Machine, RAM_BASE, STACK_TOP } from '../src/arm-v8/machine'
import { describeOp } from '../src/arm-v8/reference'

function load(source: string): Machine {
  const { program, errors } = assemble(source)
  expect(errors).toEqual([])
  const m = new Machine()
  m.load(program!)
  return m
}
const run = (source: string) => { const m = load(source); for (let n = 0; n < 1e6 && m.step(); n++); return m }
const error = (source: string) => assemble(source).errors.map((e) => `${e.line}: ${e.message}`).join('\n')

describe('A64 machine', () => {
  it.each(examples.map((e) => [e.id, e] as const))('example %s', (_id, e) => {
    const m = run(e.source)
    expect(m.stopped?.message).toBe('Program exited with code 0.')
    expect(m.output).toBe(e.output)
    expect(m.sp).toBe(STACK_TOP)
  })
  it('steps back to exactly where it was', () => {
    const more = 'ldr x1, =d\nldxr x0, [x1]\nmsr tpidr_el0, x1\nstxr w2, x1, [x1]\nstxr w2, x1, [x1]\nmsr nzcv, x1\nmrs x3, tpidr_el0\nclrex\nret\n.data\n.align 3\nd: .xword 5'
    for (const source of [...examples.map((e) => e.source), more]) {
      const m = load(source)
      const states: string[] = []
      const state = () => JSON.stringify([[...m.r], m.pc, m.nzcv, m.output, (m as unknown as { thread: bigint }).thread.toString(), (m as unknown as { monitor: unknown }).monitor, [...m.ram.subarray(0, 128)], [...m.ram.subarray(-700)]])
      do states.push(state()); while (m.step() && states.length < 3000)
      while (m.undo()) expect(state()).toBe(states[m.executed])
      expect(m.executed).toBe(0)
    }
  })
  it('steps back at most 20,000 instructions', () => {
    const m = load('mov x0, #30000\n1: subs x0, x0, #1\nb.ne 1b\nret')
    while (m.step());
    const { executed } = m
    let n = 0
    while (m.undo()) n++
    expect(n).toBe(20000)
    expect(m.x[0]).toBe(BigInt(30000 - Math.floor((executed - 20000) / 2)))
    while (m.step());
    expect([m.executed, m.x[0]]).toEqual([executed, 0n])
  })
  it('clears the upper half when a w register is written, and keeps xzr at 0', () => {
    expect(run('mov x0, #-1\nmov w0, w0\nret').x[0]).toBe(0xffffffffn)
    expect(run('mov xzr, x30\nmov x0, xzr\nret').x[0]).toBe(0n)
  })
  it('prints with every service', () => {
    const m = run("mov x0, #-5\nsvc #2\nmov x0, #' '\nsvc #1\nldr x0, =s\nsvc #3\nmov x0, #255\nsvc #4\nmov x0, #1\nldr x1, =s\nmov x2, #3\nmov x8, #64\nsvc #0\nsvc #2\nmov x0, #3\nmov x8, #93\nsvc #0\n.data\ns: .asciz \"é!\"")
    expect(m.output).toBe('-5 é!0x00000000000000ffé!3')
    expect(m.stopped?.message).toBe('Program exited with code 3.')
  })
  it('stops with a clear message', () => {
    const message = (source: string) => run(source).stopped?.message
    expect(message('mov x0, #-7\nret')).toBe('Program returned. x0 = -7')
    expect(message('nop')).toMatch(/ran past the end of the program.*at 0x00400004/)
    expect(message('mov x1, #0\nldr x0, [x1]')).toMatch(/Data abort: nothing is mapped at 0x00000000 \(at 0x00400004\)/)
    expect(message('mov x1, #-8\nldr x0, [x1]')).toMatch(/mapped at 0xfffffffffffffff8/)
    expect(message('str x0, [sp]')).toMatch(/Data abort: nothing is mapped at 0x20010000/)
    expect(message('adr x1, .\nstr x0, [x1]')).toMatch(/in the program, which is read-only/)
    expect(message('sub sp, sp, #8\nldr x0, [sp]')).toMatch(/Stack alignment fault.*multiple of 16/)
    expect(message('ldr x1, =0x20000004\nldxr x0, [x1]')).toMatch(/Alignment fault: ldxr needs an address that is a multiple of 8/)
    expect(message('mov x0, #2\nbr x0')).toMatch(/PC alignment fault: 0x00000002/)
    expect(message('mov x0, #0\nbr x0')).toMatch(/Instruction abort: nothing is mapped at 0x00000000/)
    expect(message('mov x0, #-4\nbr x0')).toMatch(/Instruction abort|PC alignment/)
    expect(message('udf #0')).toMatch(/Undefined instruction 0x00000000/)
    expect(message('b 1f\n1: .word 0x1e622820')).toMatch(/Undefined instruction 0x1e622820/)
    expect(message('svc #9')).toMatch(/svc #9 is not a simulator service/)
    expect(message('mov x8, #1\nsvc #0')).toMatch(/It is 1, but the simulator has 64 \(write\) and 93/)
    expect(message('hlt #1')).toMatch(/semihosting.*use brk/)
    expect(message('mrs x0, s3_0_c1_c0_0')).toMatch(/cannot use s3_0_c1_c0_0/)
    expect(message('b .')).toMatch(/branch to itself/)
    expect(run('brk #0').stopped?.kind).toBe('breakpoint')
  })
  it('continues after brk, and a fault changes nothing', () => {
    const m = run('brk #0\nmov x0, #1\nret')
    while (m.step());
    expect(m.stopped?.message).toBe('Program returned. x0 = 1')
    const f = run('mov x0, #5\nldr x1, =0x2000fffc\nldp x0, x2, [x1], #16')
    expect([f.x[0], f.x[1], f.executed]).toEqual([5n, 0x2000fffcn, 2])
  })
  it('allows unaligned data, but not across the end of RAM', () => {
    expect(run('ldr x1, =d + 1\nldr x0, [x1]\nret\n.data\nd: .byte 0,1,2,3,4,5,6,7,8').x[0]).toBe(0x0807060504030201n)
  })
  it('explains common mistakes', () => {
    expect(error('mov r0, #1')).toMatch(/no register r0. Use x0 for 64 bits, or w0/)
    expect(error('add x0, x1, w2')).toMatch(/w2 has 32 bits.*uxtw.*sxtw/)
    expect(error('add x0, w1, x2')).toMatch(/different sizes/)
    expect(error('add x0, x1, #5000')).toMatch(/does not fit.*ldr x9, =value/)
    expect(error('and x0, x1, #5')).toMatch(/run of ones/)
    expect(error('mov x0, #0x12345')).toMatch(/ldr x0, =value/)
    expect(error('ldrb x0, [x1]')).toMatch(/needs a w register for the data, not x0/)
    expect(error('ldr x0, x1')).toMatch(/brackets|label, not a register/)
    expect(error('ldr x0, [w1]')).toMatch(/starts with an x register or sp/)
    expect(error('ldr x0, [x1, #40000]')).toMatch(/offset is 40000.*0 to 32760 in steps of 8/)
    expect(error('ldr x0, [x0], #8')).toMatch(/two ways/)
    expect(error('mul x0, x1, #3')).toMatch(/registers only/)
    expect(error('b x0')).toMatch(/use br/)
    expect(error('push {x0}')).toMatch(/Unknown instruction "push"/)
    expect(error('ad x0, x0, #1')).toMatch(/Did you mean/)
    expect(error('.thumb\nnop')).toMatch(/32-bit ARM code/)
    expect(error('nop\nfoo @ bar')).toMatch(/2: Unknown instruction/)
    expect(error('b nowhere')).toMatch(/Undefined symbol "nowhere"/)
    expect(error('x0: nop')).toMatch(/register name/)
    expect(error('x: nop\nx: nop')).toMatch(/2: Label "x" is already defined on line 1/)
    expect(error('')).toMatch(/no instructions/)
  })
  it('places .data and .bss, and starts at _start or main', () => {
    const m = load('nop\nmain: ldr x0, =b\n.data\n.byte 1\n.bss\nb: .space 4')
    expect(m.pc).toBe(0x400004)
    m.step()
    expect(m.x[0]).toBe(BigInt(RAM_BASE + 16))
  })
  it('describes every instruction', () => {
    for (const op of MNEMONICS) expect(describeOp(op.replace(/^b(?=(eq|ne|cs|hs|cc|lo|mi|pl|vs|vc|hi|ls|ge|lt|gt|le)$)/, 'b.')), op).not.toMatch(/^Not an/)
  })
  it('runs fast enough for interactive use', () => {
    const m = load('ldr x0, =300000\n1: sub x0, x0, #1\nmul x1, x0, x0\ncbnz x0, 1b\nret')
    const t = performance.now()
    while (m.step());
    const mips = m.executed / (performance.now() - t) / 1000
    console.log(`${mips.toFixed(1)} million instructions per second`)
    expect(mips).toBeGreaterThan(0.5)
  })
})
