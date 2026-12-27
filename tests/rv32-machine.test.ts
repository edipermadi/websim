import { describe, expect, it } from 'vitest'
import { assemble } from '../src/rv32/assembler'
import { examples } from '../src/rv32/examples'
import { ISA } from '../src/rv32/isa'
import { Machine, RAM_BASE, STACK_TOP } from '../src/rv32/machine'
import { GROUPS, SERVICES } from '../src/rv32/reference'
import { speedOf } from './speed'

function load(source: string): Machine {
  const { program, errors } = assemble(source)
  expect(errors).toEqual([])
  const m = new Machine()
  m.load(program!)
  return m
}
const run = (source: string) => { const m = load(source); for (let n = 0; n < 1e6 && m.step(); n++); return m }
const error = (source: string) => assemble(source).errors.map((e) => `${e.line}: ${e.message}`).join('\n')

describe('RV32 machine', () => {
  it.each(examples.map((e) => [e.id, e] as const))('example %s', (_id, e) => {
    const m = run(e.source)
    expect(m.stopped?.message).toBe('Program exited.')
    expect(m.output).toBe(e.output)
    expect(m.sp).toBe(STACK_TOP)
  })
  it('steps back to exactly where it was', () => {
    for (const e of examples) {
      const m = load(e.source)
      const states: string[] = []
      const state = () => JSON.stringify([[...m.r], m.pc, m.output, [...m.ram.subarray(0, 128)], [...m.ram.subarray(-256)]])
      do states.push(state()); while (m.step() && states.length < 3000)
      while (m.undo()) expect(state()).toBe(states[m.executed])
      expect(m.executed).toBe(0)
    }
  })
  it('keeps zero at 0', () => { expect(run('li zero, 5\naddi zero, zero, 1\nmv a0, zero\nret').r[0]).toBe(0) })
  it('prints with every service', () => {
    const call = (n: number, a0: string) => `li a7, ${n}\n${a0}\necall\n`
    const m = run(`${call(1, 'li a0, -5')}${call(11, "li a0, ' '")}${call(36, 'li a0, -1')}${call(4, 'la a0, s')}${call(34, 'li a0, 255')}${call(35, 'li a0, 5')}li a0, 1\nla a1, s\nli a2, 2\nli a7, 64\necall\nli a0, 3\nli a7, 93\necall\n.data\ns: .asciz " é "`)
    expect(m.output).toBe('-5 4294967295 é 0x000000ff0b00000000000000000000000000000101 \ufffd')
    expect(m.stopped?.message).toBe('Program exited with code 3.')
    expect(SERVICES.map(([n]) => n)).toEqual(['1', '2', '3', '4', '10', '11', '34', '35', '36', '64', '93'])
  })
  it('stops with a clear message', () => {
    const message = (source: string) => run(source).stopped?.message
    expect(message('li a0, 7\nret')).toBe('Program returned. a0 = 7')
    expect(message('nop')).toMatch(/ran past the end of the program.*at 0x00010004/)
    expect(message('lw a0, 0(zero)')).toMatch(/Load access fault: nothing is mapped at 0x00000000 \(at 0x00010000\)/)
    expect(message('li a1, 0x20000002\nlw a0, 0(a1)')).toMatch(/Load address misaligned: 0x20000002 is not a multiple of 4/)
    expect(message('sw a0, 1(sp)')).toMatch(/Store address misaligned/)
    expect(message('sw a0, 0(sp)')).toMatch(/Store access fault/)
    expect(message('la a1, x\nx: sw a0, 0(a1)')).toMatch(/in the program, which is read-only/)
    expect(message('li a0, 2\njr a0')).toMatch(/Instruction address misaligned/)
    expect(message('li a0, 2\n.option rvc\njr a0')).toMatch(/Instruction access fault/)
    expect(message('nop\nj x\nx: .half 1, 1')).toMatch(/Illegal instruction 0x00010001/)
    expect(message('.option rvc\nunimp')).toMatch(/Illegal instruction 0x0000 /)
    expect(message('jr zero')).toMatch(/Instruction access fault: nothing is mapped at 0x00000000/)
    expect(message('unimp')).toMatch(/Illegal instruction 0xc0001073/)
    expect(message('li a7, 99\necall')).toMatch(/a7 = 99 is not a simulator service/)
    expect(message('j .')).toMatch(/jump to itself/)
    expect(run('ebreak').stopped?.kind).toBe('breakpoint')
  })
  it('continues after ebreak, and a fault changes nothing', () => {
    const m = run('ebreak\nli a0, 1\nret')
    while (m.step());
    expect(m.stopped?.message).toBe('Program returned. a0 = 1')
    const f = run('li a0, 5\nlw a0, 1(sp)')
    expect([f.r[10], f.executed]).toEqual([5, 1])
  })
  it('explains common mistakes', () => {
    expect(error('add a0, a1, 5\nsub a0, a0, 1')).toMatch(/2: sub takes registers only.*negative one with addi/)
    expect(error('addi a0, a0, 5000')).toMatch(/does not fit.*-2048 to 2047.*li/)
    expect(error('addi a0, a0, a1')).toMatch(/takes a constant.*write add/)
    expect(error('sltiu a0, a0, a1')).toMatch(/write sltu$/)
    expect(error('lw a0, a1')).toMatch(/parentheses: lw a0, 0\(a1\)/)
    expect(error('sw a0, x\n.data\nx: .word 1')).toMatch(/sw a0, x, t0/)
    expect(error('li a0, x\nx: nop')).toMatch(/Use la/)
    expect(error('j ra')).toMatch(/use jr or jalr/)
    expect(error('jr x\nx: nop')).toMatch(/use j$/)
    expect(error('mv a0')).toMatch(/mv needs 2 operands: mv rd, rs/)
    expect(error('beqz a0')).toMatch(/beqz needs 2 operands: beqz rs, label/)
    expect(error('mv a0, r1')).toMatch(/"r1" is not a register/)
    expect(error('adi a0, a0, 1')).toMatch(/Unknown instruction "adi". Did you mean "addi"/)
    expect(error('beq a0, a1, nowhere')).toMatch(/Undefined symbol "nowhere"/)
    expect(error('a0: nop')).toMatch(/register name/)
    expect(error('x: nop\nx: nop')).toMatch(/2: Label "x" is already defined on line 1/)
    expect(error('')).toMatch(/no instructions/)
    expect(error('mul a0, a1, 3')).toMatch(/registers only/)
  })
  it('places .data and .bss, and starts at _start or main', () => {
    const m = load('nop\nmain: la a0, b\n.data\n.byte 1\n.bss\nb: .space 4')
    expect(m.pc).toBe(0x10004)
    m.step(); m.step()
    expect(m.r[10]).toBe(RAM_BASE + 8)
  })
  it('keeps the floating-point state', () => {
    const m = run('li t0, 1\nfcvt.s.w fa0, t0\nfmv.w.x fa1, zero\nfsrmi 1\nfdiv.s fa0, fa0, fa1\nfrcsr a0\nret')
    expect([m.f[10], m.r[10]]).toEqual([0xffffffff7f800000n, 0x28])
    for (let k = 0; k < 3; k++) m.undo()
    expect([m.f[10], m.fcsr]).toEqual([0xffffffff3f800000n, 0x20])
    expect(run('fsrmi 5\nfadd.s fa0, fa0, fa0').stopped?.message).toMatch(/5 is not a mode/)
    expect(run('fsrmi 5\nfadd.s fa0, fa0, fa0, rtz\nret').stopped?.kind).toBe('exit')
    expect(run('csrr a0, 0x300').stopped?.message).toMatch(/no control and status register 0x300/)
    expect(run('li t0, -1\ncsrw fcsr, t0\nfrcsr a0\nfrrm a1\nfrflags a2\nret').r.slice(10, 13)).toEqual(Uint32Array.of(255, 7, 31))
  })
  it('keeps numbers of both precisions apart', () => {
    const m = run('la a1, x\nfld fa0, 0(a1)\nflw fa1, 8(a1)\nfadd.s fa2, fa0, fa1\nfsd fa0, 16(a1)\nfmv.x.w a0, fa0\nret\n.data\nx: .double 0.1\n.float 1.5\n.word 7\n.double 2')
    expect([...m.f.slice(10, 13)]).toEqual([0x3fb999999999999an, 0xffffffff3fc00000n, 0xffffffff7fc00000n])
    expect(m.r[10]).toBe(0x9999999a)
    expect([...m.ram.slice(16, 24)]).toEqual([...m.ram.slice(0, 8)])
    // ret, fmv.x.w and fsd
    for (let k = 0; k < 3; k++) m.undo()
    expect([...m.ram.slice(16, 24)]).toEqual([0, 0, 0, 0, 0, 0, 0, 64])
    expect(run('fld fa0, 4(sp)').stopped?.message).toMatch(/not a multiple of 8/)
    expect(run('fld fa0, 0(sp)').stopped?.message).toMatch(/Load access fault/)
    expect(run('fsd fa0, 0(sp)').stopped?.message).toMatch(/Store access fault/)
  })
  it('describes every instruction', () => {
    const names = new Set(GROUPS.flatMap((g) => Object.keys(g.entries)))
    for (const op of ISA.keys()) expect(names.has(op), op).toBe(true)
  })
  it('runs fast enough for interactive use', () => {
    const m = load('li a0, 300000\n1: addi a0, a0, -1\nmul a1, a0, a0\nbnez a0, 1b\nret')
    const mips = speedOf(m)
    console.log(`${mips.toFixed(1)} million instructions per second`)
    expect(mips).toBeGreaterThan(0.5)
  })
})
