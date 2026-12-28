import { describe, expect, it } from 'vitest'
import { assemble } from '../src/rv32/assembler'
import { explainCause, explainRules, explainStatus, explainTimer, explainWaiting, rulesOf } from '../src/rv32/csr'
import { examples } from '../src/rv32/examples'
import { ISA } from '../src/rv32/isa'
import { Machine, RAM_BASE, STACK_TOP } from '../src/rv32/machine'
import { GROUPS, vectorNames, SERVICES } from '../src/rv32/reference'
import { elementsOf, roundShift } from '../src/rv32/vector'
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
  it('runs instructions that the program has written, and changed again', () => {
    const m = run('la s0, buffer\nli t0, 0x00550513\nsw t0, 0(s0)\nli t0, 0x00008067\nsw t0, 4(s0)\nfence.i\nmv s1, ra\nli a0, 1\njalr s0\nli t0, 0x00750513\nsw t0, 0(s0)\nfence.i\njalr s0\njr s1\n.data\n.align 2\nbuffer: .space 8')
    expect(m.stopped?.message).toBe('Program returned. a0 = 13')
  })
  it('keeps half-precision numbers apart from others', () => {
    const m = run('la a1, x\nflh fa0, 0(a1)\nfcvt.s.h fa1, fa0\nfadd.h fa2, fa0, fa1\nfadd.s fa3, fa0, fa1\nfsh fa1, 2(a1)\nlhu a0, 2(a1)\nfmv.x.h a2, fa1\nret\n.data\nx: .float16 -1.5, 0')
    expect([10, 11, 12, 13].map((k) => m.f[k])).toEqual([0xffffffffffffbe00n, 0xffffffffbfc00000n, 0xffffffffffff7e00n, 0xffffffff7fc00000n])
    // Storing takes the lowest bits, whatever they are.
    expect([m.r[10], m.r[12]]).toEqual([0, 0])
    expect(run('flh fa0, 1(sp)').stopped?.message).toMatch(/not a multiple of 2/)
    expect(run('.option norvc\nli t0, 0x6000\ncsrc mstatus, t0\nflh fa0, -4(sp)').stopped?.message).toMatch(/floating point is off/)
  })
  describe('vectors', () => {
    const type = 'vsetivli zero, 4, e32, m1, ta, ma\n'
    const list = (m: Machine, register: number) => elementsOf(m.v, register, m.settings.vtype).join(' ')
    it('goes back over groups of registers, settings and stores', () => {
      const m = load(`la a0, x\nvsetvli t0, zero, e32, m4, ta, ma\nvid.v v4\nvse32.v v4, (a0)\nvsetivli t0, 2, e8, m1, ta, ma\nret\n.data\n.align 2\nx: .space 64`)
      const states: string[] = []
      const state = () => JSON.stringify([m.pc, [...m.r], [...m.v], m.settings, m.system.mstatus, [...m.ram.subarray(0, 64)]])
      do states.push(state()); while (m.step())
      expect(list(m, 7)).not.toBe('0 0 0 0')
      expect(m.settings.vl).toBe(2)
      while (m.undo()) expect(state()).toBe(states.pop())
      expect(states.length).toBe(0)
    })
    it('goes back over masks, sums and moved elements', () => {
      const m = load('li a1, 3\nli a2, 9\nvsetvli t0, zero, e16, m2, ta, mu\nvid.v v4\nvmsgt.vi v0, v4, 5\nvmerge.vim v6, v4, 7, v0\nvadc.vvm v8, v4, v6, v0\nvmadc.vv v1, v4, v6\nvmnot.m v2, v0\nvcpop.m a1, v0\nvfirst.m a2, v0\nvmsbf.m v3, v0\nviota.m v10, v0\nvredsum.vs v5, v4, v4\nvslideup.vi v12, v4, 3\nvslide1down.vx v4, v4, a1\nvrgather.vv v14, v4, v6\nvcompress.vm v16, v4, v0\nret')
      const states: string[] = []
      const state = () => JSON.stringify([m.pc, [...m.r], [...m.v], m.settings, m.system.mstatus])
      do states.push(state()); while (m.step())
      expect([m.stopped?.kind, m.r[11], m.r[12]]).toEqual(['exit', 10, 6])
      while (m.undo()) expect(state()).toBe(states.pop())
      expect(states.length).toBe(0)
    })
    it('goes back over wide results, structures and limits', () => {
      const m = load('la a0, x\nvsetvli t0, zero, e8, m2, ta, ma\nvlseg3e8.v v4, (a0)\nvlseg2e8ff.v v10, (a0)\nvwmulu.vv v12, v4, v6\nvwredsumu.vs v1, v4, v0\nvnclipu.wi v16, v12, 2\nvsaddu.vv v18, v16, v16\ncsrwi vxrm, 2\nvssrl.vi v18, v18, 1\nvsseg4e8.v v4, (a0)\nret\n.data\nx: .byte 200, 201, 202, 203, 204, 205\n.space 140')
      const states: string[] = []
      const state = () => JSON.stringify([m.pc, [...m.r], [...m.v], m.settings, m.vcsr, m.system.mstatus, [...m.ram.subarray(0, 160)]])
      do states.push(state()); while (m.step())
      expect([m.stopped?.kind, m.vcsr]).toEqual(['exit', 5])
      while (m.undo()) expect(state()).toBe(states.pop())
      expect(states.length).toBe(0)
    })
    it('goes back over floating point and its flags', () => {
      const m = load('la a0, x\nvsetivli t0, 4, e32, m1, ta, ma\nvle32.v v1, (a0)\nvfdiv.vv v2, v1, v1\nvfmv.f.s fa0, v1\nvfwcvt.f.f.v v4, v1\nvfredosum.vs v3, v1, v2\nvmflt.vf v0, v1, fa0\nvfncvt.x.f.w v6, v4\nret\n.data\n.align 2\nx: .float 3, 0, 1e30, -7')
      const states: string[] = []
      const state = () => JSON.stringify([m.pc, [...m.r], [...m.f].map(String), [...m.v], m.settings, m.fcsr, m.system.mstatus])
      do states.push(state()); while (m.step())
      expect([m.stopped?.kind, m.fcsr & 16, m.system.mstatus >>> 13 & 3]).toEqual(['exit', 16, 3])
      while (m.undo()) expect(state()).toBe(states.pop())
      expect(states.length).toBe(0)
    })
    it('rounds in four ways', () => {
      expect([0, 1, 2, 3].map((mode) => [-3n, -2n, -1n, 1n, 2n, 3n, 5n, 6n].map((v) => Number(roundShift(v, 2n, mode))).join(' '))).toEqual(['-1 0 0 0 1 1 1 2', '-1 0 0 0 0 1 1 2', '-1 -1 -1 0 0 0 1 1', '-1 -1 -1 1 1 1 1 1'])
    })
    it('stops in the middle of a structure, and can go on', () => {
      const m = run('la t0, trap\ncsrw mtvec, t0\nvsetivli zero, 4, e8, m1, ta, ma\naddi a0, sp, -7\nvlseg3e8.v v1, (a0)\n.balign 4\ntrap: csrr a1, vstart\ncsrr a2, mtval\nret')
      expect([m.r[11], m.r[12]]).toEqual([2, STACK_TOP])
      const n = run('vsetivli zero, 4, e8, m1, ta, ma\naddi a0, sp, -7\nvlseg3e8ff.v v1, (a0)\nret')
      expect([n.stopped?.kind, n.settings.vl]).toEqual(['exit', 2])
    })
    it('stores several elements in one step, and shows where', () => {
      const m = load(`${type}vse32.v v1, (sp)`)
      m.step(); m.r[2] -= 32; m.step()
      expect(m.lastWrites.map((w) => w.address - m.r[2])).toEqual([0, 4, 8, 12])
    })
    it('leaves everything as it was if it stops at an error', () => {
      // The last word of RAM is the only one that can be stored.
      const m = run(`${type}vmv.v.i v1, 7\naddi a0, sp, -4\nvse32.v v1, (a0)`)
      expect(m.stopped?.message).toMatch(/^Store access fault: nothing is mapped at 0x20010000/)
      expect([m.peek(STACK_TOP - 4), m.settings.vstart, m.lastWrites.length]).toEqual([0, 0, 0])
    })
    it('tells a handler the element that failed, and goes on from there', () => {
      const m = run(`la t0, trap\ncsrw mtvec, t0\n${type}la a0, x\naddi a0, sp, -8\nvle32.v v1, (a0)\nli a7, 1\nli t0, 0\ncsrw mtvec, t0\nvmv.x.s a3, v1\nret\n.balign 4\ntrap: csrr a1, vstart\ncsrr a2, mtval\naddi a0, a0, -8\nmret\n.data\nx: .word 1`)
      expect(m.stopped?.kind).toBe('exit')
      expect([m.r[11], m.r[12], m.settings.vstart]).toEqual([2, STACK_TOP, 0])
    })
    it('ends a load at the first element that cannot be loaded, but not at element 0', () => {
      const m = run(`${type}addi a0, sp, -8\nvle32ff.v v1, (a0)\nret`)
      expect([m.stopped?.kind, m.settings.vl]).toEqual(['exit', 2])
      expect(run(`${type}vle32ff.v v1, (sp)`).stopped?.message).toMatch(/Load access fault/)
    })
    it('explains what is wrong', () => {
      const why = (source: string) => run(source).stopped?.message
      expect(why('vadd.vv v1, v2, v3')).toMatch(/no valid vector type\. Use vsetvli first/)
      expect(why('vsetvli a0, zero, e64, mf2, ta, ma\nvid.v v1')).toMatch(/no valid vector type/)
      expect(why('vsetvli a0, zero, e32, m2, ta, ma\nvadd.vv v2, v3, v4')).toMatch(/a source is a group of 2 registers, which must start at a multiple of 2, not at v3/)
      expect(why(`${type}vadd.vi v0, v1, 1, v0.t`)).toMatch(/v0 holds the mask, so the result cannot go there/)
      expect(why(`${type}vadd.vi v1, v0, 1, v0.t`)).toMatch(/v0 holds the mask, so it cannot be a source/)
      expect(why(`${type}vluxei64.v v1, (sp), v2`)).toMatch(/only in RV64/)
      expect(why('vsetvli a0, zero, e8, m4, ta, ma\nvle32.v v0, (sp)')).toMatch(/would need a group of 16 registers/)
      expect(why('vsetvli a0, zero, e8, m1, ta, ma\nvzext.vf2 v1, v2')).toMatch(/less than a byte/)
      expect(why(`${type}addi a0, sp, -62\nvle32.v v1, (a0)`)).toMatch(/not a multiple of 4/)
      expect(why('li t0, 0x600\ncsrc mstatus, t0\nvsetvli a0, zero, e8, m1, ta, ma')).toMatch(/vectors are off\. Bits 9 and 10/)
      expect(why('li t0, 0x600\ncsrc mstatus, t0\ncsrr a0, vl')).toMatch(/vectors are off/)
      expect(why('csrw vl, a0')).toMatch(/read-only/)
      expect(why(`${type}vrgather.vv v1, v1, v2`)).toMatch(/cannot go to v1, since it would overwrite the source at v1/)
      expect(why(`${type}vadc.vvm v0, v1, v2, v0`)).toMatch(/v0 holds the mask, so the result cannot go there/)
      expect(why(`${type}vadc.vvm v1, v0, v2, v0`)).toMatch(/v0 holds the mask, so it cannot be a source/)
      expect(why('vsetvli a0, zero, e8, m4, ta, ma\nvmseq.vv v5, v4, v8')).toMatch(/the mask cannot go to v5, which is inside the group of the source at v4/)
      expect(why('vsetvli a0, zero, e64, m1, ta, ma\nvwadd.vv v2, v4, v5')).toMatch(/elements of 128 bits do not exist/)
      expect(why('vsetvli a0, zero, e8, m8, ta, ma\nvwadd.vv v0, v8, v16')).toMatch(/would need a group of 16 registers/)
      expect(why(`${type}vwadd.vv v2, v2, v5`)).toMatch(/v2 and v2 are parts of overlapping groups/)
      expect(why('vsetvli a0, zero, e8, m4, ta, ma\nvlseg3e8.v v0, (sp)')).toMatch(/3 groups of 4 registers are too many/)
      expect(why(`${type}vlseg3e32.v v30, (sp)`)).toMatch(/v31 is the last one/)
      expect(why(`${type}csrwi frm, 5\nvfadd.vv v1, v2, v3`)).toMatch(/the mode for rounding in frm is 5/)
      expect(why('vsetivli zero, 4, e8, m1, ta, ma\nvfadd.vv v1, v2, v3')).toMatch(/no floating-point numbers of 8 bits/)
      expect(why(`${type}li t0, 0x6000\ncsrc mstatus, t0\nvfadd.vv v1, v2, v3`)).toMatch(/floating point is off/)
      expect(why('li t0, 0x600\ncsrc mstatus, t0\ncsrr a0, vxrm')).toMatch(/vectors are off/)
      expect(why(`${type}csrwi vstart, 1\nvredsum.vs v1, v2, v3`)).toMatch(/cannot begin at element 1/)
    })
    it('lets user mode read vl, and notes changes in mstatus', () => {
      const m = run(`csrr a0, mstatus\n${type}csrr a1, mstatus\ncsrr a2, vl\nret`)
      expect([m.r[10] >>> 9 & 3, m.r[10] >>> 31, m.r[11] >>> 9 & 3, m.r[11] >>> 31, m.r[12]]).toEqual([1, 0, 3, 1, 4])
      expect(run(`li t0, -1\ncsrw pmpaddr0, t0\nli t0, 0x1f\ncsrw pmpcfg0, t0\nla t0, u\ncsrw mepc, t0\nli t0, 0x1800\ncsrc mstatus, t0\nmret\nu: ${type}csrr a0, vl\nli a7, 1\necall\nli a7, 10\necall`).output).toBe('4')
    })
    it('explains wrong operands', () => {
      expect(error('vadd.vv v1, v2, a0')).toBe('1: vadd.vv needs a vector register, v0 to v31, here and not a0. To use an integer register, write vadd.vx')
      expect(error('vadd.vx v1, v2, v3')).toBe('1: vadd.vx needs an integer register such as a0 here, not v3. For vectors only, write vadd.vv')
      expect(error('vadd.vi v1, v2, 16')).toBe('1: 16 does not fit: vadd.vi takes -16 to 15. Put larger constants in a register')
      expect(error('vle32.v v1, a0')).toBe('1: Put the address register in parentheses: vle32.v v1, (a0)')
      expect(error('vle32.v v1, 4(a0)')).toBe('1: vle32.v takes no offset. Add it to the register first')
      expect(error('vadd.vv v1, v2, v3, v4')).toBe('1: "v4" is not a mask. The only one is v0.t: vadd.vv vd, vs2, vs1[, v0.t]')
      expect(error('vadd.vv v1, v2')).toBe('1: vadd.vv needs 3 operands: vadd.vv vd, vs2, vs1[, v0.t]')
      expect(error('vmerge.vvm v1, v2, v3, v4')).toMatch(/vmerge\.vvm takes its mask from v0 only/)
      expect(error('vfadd.vf v1, v2, a0')).toBe('1: vfadd.vf needs a floating-point register such as fa0 here, not a0')
      expect(error('vmslt.vi v1, v2, 17')).toMatch(/17 does not fit: vmslt\.vi takes -15 to 16/)
      expect(error('vmsge.vx v0, v1, a0, v0.t')).toMatch(/needs a spare register if the result goes to v0/)
      expect(error('vsetvli a0, a1, e24, m1')).toMatch(/^1: "e24, m1" is not a type of vectors\. It has a width e8, e16, e32 or e64/)
    })
  })
  it('explains what the short forms of Zcb take', () => {
    expect(error('c.lbu a0, 4(a1)')).toMatch(/imm from 0 to 3; registers s0, s1, a0-a5/)
    expect(error('c.not a0, a1')).toMatch(/c\.not needs 1 operand: c\.not rd/)
    expect(error('c.sext.b t0')).toMatch(/registers s0, s1, a0-a5/)
    // Without C, they are their long forms, also those that are two shifts elsewhere.
    expect(assemble('c.sext.b a0\nsext.b a0, a0', false).program!.code.length).toBe(12)
  })
  it.each(examples.map((e) => [e.id, e] as const))('example %s', (_id, e) => {
    const m = run(e.source)
    if (e.input) {
      expect(m.stopped?.kind).toBe('input')
      m.type(e.input)
      while (m.step());
    }
    expect(m.stopped?.message).toBe('Program exited.')
    expect(m.output).toBe(e.output)
    // Those for machine mode bring their own stacks, and those with the C library end in exit.
    if (!m.privileged && !m.libc) expect(m.sp).toBe(STACK_TOP)
  })
  it('steps back to exactly where it was', () => {
    for (const e of examples) {
      const m = load(e.source)
      m.type(e.input ?? '')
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
    expect(SERVICES.map(([n]) => n)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '10', '11', '12', '34', '35', '36', '64', '93'])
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
  const OPEN = 'li t0, -1\ncsrw pmpaddr0, t0\nli t0, 0x1f\ncsrw pmpcfg0, t0\n'
  const USER = `${OPEN}la t0, user\ncsrw mepc, t0\nmret\n.balign 4\nuser:\n`
  const STOP = 'li t0, 0x100000\nli t1, 0x5555\nsw t1, 0(t0)\n'
  it('knows which programs use machine mode', () => {
    for (const s of ['csrr a0, mstatus', 'mret', 'wfi', 'csrw 0x305, t0', 'csrr a0, mhartid']) expect(load(s).privileged, s).toBe(true)
    for (const s of ['csrr a0, fcsr', 'rdcycle a0', 'ecall', 'li a0, 1', '.word 0x30200073']) expect(load(s).privileged, s).toBe(false)
  })
  it('explains mistakes in machine mode', () => {
    const message = (s: string) => run(s).stopped?.message
    expect(message(`${USER}csrr a0, mstatus`)).toMatch(/^Illegal instruction 0x30002573: user mode cannot use the registers of machine mode/)
    expect(message(`${USER}mret`)).toMatch(/mret works only in machine mode/)
    expect(message(`${USER}rdtime a0`)).toMatch(/mcounteren does not allow/)
    expect(message('csrw cycle, a0')).toMatch(/read-only/)
    expect(message('la t0, x\ncsrw mtvec, t0\n.balign 4\nnop\n.balign 4\nx:\nnop')).toMatch(/past the end/)
    expect(message('li t0, 0x10002\ncsrw mtvec, t0')).toMatch(/multiple of 4, but got 0x00010002/)
    expect(message('li t0, 0x40\ncsrw mtvec, t0\necall')).toMatch(/handler causes the same exception again.*nothing is mapped at 0x00000040/)
    expect(message('csrw mstatus, zero\nfadd.s fa0, fa0, fa0')).toMatch(/floating point is off/)
    expect(message('li t0, 0x80\ncsrw mie, t0\ncsrsi mstatus, 8\nnop')).toMatch(/nothing handles it/)
    expect(message('wfi')).toMatch(/none can arrive/)
    expect(message('li t0, 0x2000001\nlb a0, 0(t0)')).toMatch(/no register of 1 byte at 0x02000001/)
    expect(message('li t0, 0x100000\nsw zero, 0(t0)')).toMatch(/does not end the program/)
    expect(message('li t0, 0x100000\nli t1, 0x33333\nsw t1, 0(t0)')).toBe('Program exited with code 3.')
  })
  it('lets mret succeed without any memory protection, and fails after it', () => {
    // QEMU raises the fault at mret instead.
    const m = run('la t0, user\ncsrw mepc, t0\nmret\n.balign 4\nuser: nop')
    expect(m.stopped?.message).toMatch(/does not allow user mode at 0x\w+\. Without any entry in pmpcfg0, user mode can use no memory at all/)
    expect([m.system.mode, m.pc]).toEqual([0, m.system.mepc])
  })
  it('answers ecall until the program has a handler', () => {
    expect(run(`${USER}li a0, 7\nli a7, 1\necall\nli a7, 10\necall`).output).toBe('7')
    const m = run(`la t0, x\ncsrw mtvec, t0\n${USER}li a7, 1\necall\n.balign 4\nx:\ncsrr a1, mcause\n${STOP}`)
    expect([m.output, m.r[11]]).toEqual(['', 8])
  })
  it('steps back over traps, interrupts and changed registers', () => {
    for (const e of examples.filter((x) => /mtvec/.test(x.source))) {
      const m = load(e.source)
      m.type(e.input ?? '')
      const states: string[] = []
      const state = () => JSON.stringify([m.systemValues(), m.serialState, m.system.port, m.system.plic, m.system.mode, m.system.config, m.system.addresses, m.system.trapped, String(m.time), String(m.system.compare)])
      do states.push(state()); while (m.step() && states.length < 15000)
      while (m.undo()) expect(state()).toBe(states[m.executed])
      expect(m.executed).toBe(0)
    }
  })
  it('skips the time until the timer fires, in wfi and in an endless loop', () => {
    const setup = (rest: string) => `la t0, x\ncsrw mtvec, t0\nli t0, 0x2004000\nsw zero, 4(t0)\nli t1, 90000000\nsw t1, 0(t0)\nli t0, 0x80\ncsrw mie, t0\ncsrsi mstatus, 8\n${rest}\n.balign 4\nx:\ncsrr a0, mcause\ncsrr a1, mepc\nrdtime a2\n${STOP}`
    for (const wait of ['wfi', 'j .']) {
      const m = run(setup(wait))
      expect(m.stopped?.message, wait).toBe('Program exited.')
      expect(m.r[10]).toBe(0x80000007)
      expect(m.r[12] - 90000000).toBeLessThan(5)
      expect(m.executed).toBeLessThan(40)
    }
  })
  it('counts instructions and time, and lets a program set them', () => {
    const m = run('rdinstret a0\nnop\nnop\nrdinstret a1\nli t0, 500\ncsrw mcycle, t0\nrdcycle a2\nli t0, 0x200bff8\nli t1, 9\nsw t1, 0(t0)\nrdtime a3\nrdtimeh a4\nret')
    expect([m.r[11] - m.r[10], ...m.r.slice(12, 15)]).toEqual([3, 500, 9, 0])
  })
  it('sends text in UTF-8 through the serial port', () => {
    const m = run('la a1, s\nli a2, 0x10000000\n1:\nlbu a0, 0(a1)\nbeqz a0, 2f\nsb a0, 0(a2)\naddi a1, a1, 1\nj 1b\n2:\nret\n.data\ns: .asciz "Zoë → ok"')
    expect(m.output).toBe('Zoë → ok')
  })
  it('reads with every service', () => {
    const call = (n: number, rest = '') => `li a7, ${n}\n${rest}\necall\n`
    const m = load(`${call(5)}mv s0, a0\n${call(5)}mv s1, a0\n${call(5)}mv s2, a0\n${call(6)}fmv.s fs0, fa0\n${call(7)}${call(12)}mv s3, a0\n${call(8, 'la a0, b\nli a1, 5')}${call(8, 'la a0, c\nli a1, 9')}ret\n.data\nb: .fill 8, 1, 7\nc: .fill 8, 1, 7`)
    const typed = '-42\nx\n99999999999\n0.1\n 2.5e3 \nabcdefg\n'
    // One byte at a time, so that every service has to wait.
    for (const c of typed) { while (m.step()); expect(m.stopped?.kind).toBe('input'); m.type(c) }
    while (m.step());
    expect(m.stopped?.kind).toBe('exit')
    expect([m.r[8] | 0, m.r[9], m.r[18], m.r[19]]).toEqual([-42, 0, 2 ** 31 - 1, 97])
    expect([m.f[8], m.f[10]]).toEqual([0xffffffff3dcccccdn, 0x40a3880000000000n])
    expect(String.fromCharCode(...m.ram.subarray(0, 16))).toBe('bcde\0\x07\x07\x07fg\n\0\x07\x07\x07\x07')
    expect(m.output).toBe(typed)
    // Stepping back makes everything unread again.
    while (m.undo());
    expect([m.output, m.r[10], m.ram[0], m.system.port.taken]).toEqual(['', 0, 7, 0])
    while (m.step());
    expect(m.output).toBe(typed)
    const bad = (s: string) => { const x = load(s); x.type('abc\n'); while (x.step()); return [x.stopped?.message, x.system.port.taken] }
    expect(bad(call(8, 'li a0, 16\nli a1, 9'))).toEqual([expect.stringMatching(/the 5 bytes at 0x00000010 are not all in RAM/), 0])
    expect(bad(call(8, 'li a1, 0'))).toEqual([expect.stringMatching(/size of the buffer in a1, but a1 is 0/), 0])
  })
  const LISTEN = 'li s0, 0x10000000\nli s1, 0x0c200000\nli t0, 0x0c000000\nli t1, 1\nsw t1, 40(t0)\nli t0, 0x0c002000\nli t1, 1024\nsw t1, 0(t0)\nli t1, 1\nsb t1, 1(s0)\nli t0, 0x800\ncsrw mie, t0\n'
  it('waits for the keyboard, unless something is off', () => {
    const wait = (setup: string, sleep = 'wfi') => { const m = load(`la t0, x\ncsrw mtvec, t0\n${LISTEN}${setup}\n${sleep}\n.balign 4\nx:\ncsrr a0, mcause\nlw a1, 4(s1)\nlbu a2, 0(s0)\n${STOP}`); while (m.step()); return m }
    for (const sleep of ['wfi', 'j .']) {
      const m = wait('csrsi mstatus, 8', sleep)
      expect(m.stopped?.kind, sleep).toBe('input')
      m.type('x')
      while (m.step());
      expect([m.stopped?.message, ...m.r.slice(10, 13)], sleep).toEqual(['Program exited.', 0x8000000b, 10, 120])
    }
    const why = (setup: string) => { const m = wait(setup); expect(m.stopped?.kind, setup).toBe('loop'); return m.stopped!.message.replace(/.*no input; /, '') }
    expect(why('sb zero, 1(s0)')).toBe('does not interrupt.')
    expect(why('sw zero, 0(t0)\nli t0, 0x0c002000\nsw zero, 0(t0)'.replace(/^.*\n/, ''))).toBe('interrupt not enabled in the PLIC.')
    expect(why('li t0, 0x0c000000\nsw zero, 40(t0)')).toBe('interrupt has priority 0, which is off.')
    expect(why('li t0, 1\nsw t0, 0(s1)')).toBe('interrupt not above the threshold.')
    expect(wait('csrw mie, zero').stopped?.message).toBe('wfi waits for an interrupt, but none can arrive.')
    expect(wait('nop', 'j .').stopped?.kind).toBe('loop') // held back by mstatus
  })
  it('follows the specification of the PLIC where QEMU does not', () => {
    // Runs some instructions with one byte waiting. a0 to a3 are the result.
    const go = (code: string) => { const m = load(`${LISTEN}${code}\nret`); m.type('ab'); while (m.step()); expect(m.stopped?.kind, m.stopped?.message).toBe('exit'); return [...m.r.slice(10, 14)] }
    const claim = (r: string) => `lw ${r}, 4(s1)\n`, mip = (r: string) => `csrr ${r}, mip\nandi ${r}, ${r}, -0x80\nsrli ${r}, ${r}, 11\n`
    // Bytes that are left ask again after completion, but not before.
    expect(go(`${claim('a0')}${claim('a1')}sw a0, 4(s1)\n${mip('a2')}${claim('a3')}`)).toEqual([10, 0, 1, 10])
    // The threshold holds back the interrupt, but not a claim.
    expect(go(`li t0, 7\nsw t0, 0(s1)\n${mip('a0')}${claim('a1')}`)).toEqual([0, 10, 0, 0])
    // Completing has no effect with another number, or while the source is not enabled.
    expect(go(`${claim('a0')}li t1, 9\nsw t1, 4(s1)\n${mip('a1')}li t0, 0x0c002000\nlw t2, 0(t0)\nsw zero, 0(t0)\nsw a0, 4(s1)\nsw t2, 0(t0)\n${mip('a2')}sw a0, 4(s1)\n${mip('a3')}`)).toEqual([10, 0, 0, 1])
    // A request stays until it is claimed, even if the program has read all bytes.
    expect(go(`lbu t0, 0(s0)\nlbu t0, 0(s0)\n${claim('a0')}sw a0, 4(s1)\n${claim('a1')}`)).toEqual([10, 0, 0, 0])
    // Devices come first, then software, then the timer.
    const m = load(`la t0, x\ncsrw mtvec, t0\n${LISTEN}li t0, 0x2000000\nli t1, 1\nsw t1, 0(t0)\nli t0, 0x888\ncsrw mie, t0\ncsrsi mstatus, 8\nj .\n.balign 4\nx:\nslli s2, s2, 4\ncsrr t0, mcause\nandi t0, t0, 15\nadd s2, s2, t0\nli t1, 1\nsll t1, t1, t0\ncsrc mie, t1\ncsrr t2, mie\nbeqz t2, 1f\nmret\n1:\n${STOP}`)
    m.type('a')
    while (m.step());
    expect(m.r[18]).toBe(0xb37)
  })
  it('explains mistakes with the serial port and the PLIC', () => {
    const message = (s: string) => run(`li s0, 0x10000000\nli s1, 0x0c000000\n${s}`).stopped?.message
    expect(message('lw a0, 5(s0)')).toMatch(/misaligned/)
    expect(message('lw a0, 0(s0)')).toMatch(/no register of 4 bytes at 0x10000000.*8 registers of the serial port, which are bytes/)
    expect(message('lbu a0, 8(s0)')).toMatch(/no register of 1 byte at 0x10000008/)
    expect(message('lbu a0, 40(s1)')).toMatch(/no register of 1 byte at 0x0c000028/)
    expect(message('li t0, 0x202000\nadd t0, t0, s1\nlw a0, 0(t0)')).toMatch(/interrupt controller for one core/)
    expect(message('li t0, 0x10\nsb t0, 4(s0)')).toMatch(/does not have the test mode/)
  })
  it('puts the state of machine mode in words', () => {
    expect([0, 2, 8, 11, 0x80000003, 0x80000007, 24].map(explainCause)).toEqual(['jump to a misaligned address', 'illegal instruction', 'ecall from user mode', 'ecall from machine mode', 'software interrupt', 'timer interrupt', 'cause 0x18'])
    expect([0, 0x1888].map(explainStatus)).toEqual(['interrupts off; mret goes to user mode, interrupts off', 'interrupts on; mret goes to machine mode, interrupts on'])
    expect([0, 0x88].map(explainWaiting)).toEqual(['none', 'software interrupt, timer interrupt'])
    expect([null, 0, 12].map(explainTimer)).toEqual(['never', 'the time has come', 'in 12 counts'])
    const rules = (config: number[], addresses: number[]) => explainRules(rulesOf(config, addresses))
    expect(rules([0], [0])).toBe('only machine mode can use any')
    expect(rules([0x1f], [0xffffffff])).toBe('rwx everywhere')
    expect(rules([0x0d, 0x91, 0x18], [0x4000, 0x8000000, 0x80005ff])).toBe('r-x 0x0 to 0xffff; r-- 0x20000000 to 0x20000003, locked; --- 0x20001000 to 0x20001fff')
  })
  it('keeps the floating-point state', () => {
    const m = run('li t0, 1\nfcvt.s.w fa0, t0\nfmv.w.x fa1, zero\nfsrmi 1\nfdiv.s fa0, fa0, fa1\nfrcsr a0\nret')
    expect([m.f[10], m.r[10]]).toEqual([0xffffffff7f800000n, 0x28])
    for (let k = 0; k < 3; k++) m.undo()
    expect([m.f[10], m.fcsr]).toEqual([0xffffffff3f800000n, 0x20])
    expect(run('fsrmi 5\nfadd.s fa0, fa0, fa0').stopped?.message).toMatch(/5 is not a mode/)
    expect(run('fsrmi 5\nfadd.s fa0, fa0, fa0, rtz\nret').stopped?.kind).toBe('exit')
    expect(run('csrr a0, 0x5c0').stopped?.message).toMatch(/no control and status register 0x5c0/)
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
  it('stores with sc.w only while the word is reserved', () => {
    // Runs some instructions between lr.w and sc.w. a0 is the outcome, and a1 what is in memory then.
    const outcome = (between: string, address = 't0') => { const m = run(`la t0, x\nli t1, 9\nlr.w t2, (t0)\n${between}\nsc.w a0, t1, (${address})\nlw a1, x\nret\n.data\nx: .word 7, 8`); expect(m.stopped?.kind).toBe('exit'); return [...m.r.slice(10, 12)] }
    expect(outcome('')).toEqual([0, 9])
    expect(outcome('sw t1, 4(t0)\nlw t3, 0(t0)')).toEqual([0, 9])
    expect(outcome('sb zero, 3(t0)')).toEqual([1, 7])
    expect(outcome('sw t2, 0(t0)')).toEqual([1, 7])
    expect(outcome('amoadd.w zero, zero, (t0)')).toEqual([1, 7])
    expect(outcome('fsd fa0, 0(t0)')).toEqual([1, 0])
    expect(outcome('addi t3, t0, 4', 't3')).toEqual([1, 7])
    expect(outcome('addi t3, t0, 4\nlr.w t2, (t3)')).toEqual([1, 7])
    expect(outcome('sc.w t3, t2, (t0)')).toEqual([1, 7])
  })
  it('steps back over reservations', () => {
    const m = load('la t0, x\nlr.w t1, (t0)\nsc.w t2, sp, (t0)\nsc.w t2, sp, (t0)\nret\n.data\nx: .word 7')
    const states: unknown[] = []
    const state = () => [[...m.r], [...m.ram.subarray(0, 4)], m.system.reserved]
    do states.push(state()); while (m.step())
    expect(states.map((s) => (s as unknown[])[2])).toEqual([-1, -1, -1, RAM_BASE, -1, -1])
    while (m.undo()) expect(state()).toEqual(states[m.executed])
  })
  it('explains failed atomic instructions', () => {
    const message = (s: string) => run(s).stopped?.message
    expect(message('li a1, 0x20000002\nlr.w a0, (a1)')).toMatch(/^Load address misaligned/)
    expect(message('li a1, 0x20000002\nsc.w a0, a0, (a1)')).toMatch(/^Store address misaligned/)
    expect(message('amoadd.w a0, a0, (zero)')).toMatch(/^Store access fault: nothing is mapped/)
    expect(message('lr.w a0, (zero)')).toMatch(/^Load access fault: nothing is mapped/)
    expect(message('la a1, x\nx: amoor.w a0, a0, (a1)')).toMatch(/in the program, which is read-only/)
    expect(message('li a1, 0x2000000\namoswap.w a0, a0, (a1)')).toMatch(/belongs to a device/)
    expect(message('li a1, 0x2000000\nlr.w a0, (a1)')).toMatch(/belongs to a device/)
    expect(error('amoadd.w a0, a1, a2')).toMatch(/parentheses: amoadd.w a0, a1, \(a2\)/)
    expect(error('lr.w a0, 4(a1)')).toMatch(/takes no offset/)
    expect(error('lr.w a0, x\nx: nop')).toMatch(/with la first/)
    expect(error('sc.w a0, (a1)')).toMatch(/sc.w needs 3 operands: sc.w rd, rs2, \(rs1\)/)
  })
  it('describes every instruction', () => {
    const names = new Set(GROUPS.flatMap((g) => Object.keys(g.entries)).flatMap((k) => (k.startsWith('v') ? vectorNames(k) : [k])))
    for (const op of ISA.keys()) expect(names.has(op), op).toBe(true)
  })
  it('runs fast enough for interactive use', () => {
    const m = load('li a0, 300000\n1: addi a0, a0, -1\nmul a1, a0, a0\nbnez a0, 1b\nret')
    const mips = speedOf(m)
    console.log(`${mips.toFixed(1)} million instructions per second`)
    expect(mips).toBeGreaterThan(0.5)
  })
})
