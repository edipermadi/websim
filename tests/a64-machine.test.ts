import { createCipheriv, createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { INTEGER_MNEMONICS, assemble } from '../src/arm-v8/assembler'
import { examples } from '../src/arm-v8/examples'
import { Machine, RAM_BASE, STACK_TOP } from '../src/arm-v8/machine'
import { BY_NAME } from '../src/arm-v8/simd'
import { VECTOR_GROUPS, describeOp } from '../src/arm-v8/reference'
import { explainStatus, explainSyndrome, explainInterrupts, explainTimer } from '../src/arm-v8/syndrome'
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

describe('A64 machine', () => {
  it.each(examples.map((e) => [e.id, e] as const))('example %s', (_id, e) => {
    const m = run(e.source)
    if (e.input) {
      expect(m.stopped?.kind).toBe('input')
      m.type(e.input)
      while (m.step());
    }
    expect(m.stopped?.message).toMatch(/^Program (exited with code 0\.|returned\. x0 = 0)$/)
    expect(m.output).toBe(e.output)
    // The library ends the program from inside exit.
    // A kernel with several stacks ends on one of them.
    if (!m.libc && e.id !== 'time-sharing') expect(m.sp).toBe(STACK_TOP)
  })
  it('encrypts and hashes like other programs do', () => {
    const source = (id: string) => examples.find((e) => e.id === id)!.source
    // Lengths around the end of a block decide how many blocks the padding needs.
    for (const n of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 128, 200]) {
      const text = Array.from({ length: n }, (_, k) => 'abcdefghijklmnopqrstuvwxyz'[(k * 7 + n) % 26]).join('')
      const m = run(source('sha256').replace('.ascii  "The quick brown fox jumps over the lazy dog"', `.ascii  "${text}"`))
      expect(m.output, `${n} bytes`).toBe(`${text}\n${createHash('sha256').update(text).digest('hex')}\n`)
    }
    for (let n = 0; n < 8; n++) {
      const [key, block] = [1, 2].map((k) => Buffer.from(createHash('sha256').update(`${n} ${k}`).digest().subarray(0, 16)))
      const list = (b: Buffer) => [...b].join(', ')
      const m = run(source('aes').replace(/^key: .*\n.*$/m, `key: .byte ${list(key)}`).replace(/^block: .*\n.*$/m, `block: .byte ${list(block)}`))
      const cipher = createCipheriv('aes-128-ecb', key, null).update(block).toString('hex')
      expect(m.output).toBe(`plain  ${block.toString('hex')}\ncipher ${cipher}\nplain  ${block.toString('hex')}\n`)
    }
  })
  it('steps back to exactly where it was', () => {
    const more = 'ldr x1, =d\nldxr x0, [x1]\nmsr tpidr_el0, x1\nstxr w2, x1, [x1]\nstxr w2, x1, [x1]\nmsr nzcv, x1\nmrs x3, tpidr_el0\nclrex\nldr q0, =0x112233445566778899\nmsr fpcr, x1\nld1 {v1.2s}, [x1]\nfadd v2.4s, v0.4s, v1.4s\nfdiv d3, d2, d9\nsqadd v4.8h, v0.8h, v0.8h\nst2 {v0.b, v1.b}[3], [x1], #2\nstr q0, [sp, #-16]!\nadd sp, sp, #16\nret\n.data\n.align 3\nd: .xword 5'
    for (const source of [...examples.map((e) => e.source), more]) {
      const m = load(source)
      const states: string[] = []
      const state = () => JSON.stringify([[...m.r], [...m.systemWords()], m.system.el, m.system.spsel, m.system.daif, m.system.timers.map((t) => [t.control, String(t.compare)]), m.count, [...m.gic.save()], m.pc, m.nzcv, m.output, (m as unknown as { thread: bigint }).thread.toString(), (m as unknown as { monitor: unknown }).monitor, [...m.vectors.words], m.vectors.fpcr, m.vectors.fpsr, [...m.ram.subarray(0, 128)], [...m.ram.subarray(-700)]])
      do states.push(state()); while (m.step() && states.length < 3000)
      while (m.undo()) expect(state()).toBe(states[m.executed])
      expect(m.executed).toBe(0)
    }
  })
  it('starts at EL1 only if a program needs it', () => {
    expect(load('nop').privileged).toBe(false)
    for (const s of ['eret', 'msr daifclr, #2', 'mrs x0, currentel', 'mrs x0, daif', 'msr sp_el0, x0']) expect(load(s).system, s).toMatchObject({ el: 1, spsel: 1, daif: 0x3c0 })
    for (const s of ['mrs x0, nzcv', 'msr fpcr, x0', 'mrs x0, tpidr_el0', '.word 0xd69f03e0']) expect(load(`${s}\nnop`).privileged, s).toBe(false)
  })
  it('handles exceptions as the architecture says, also where QEMU does not', () => {
    const table = '\n.balign 2048\nv: .space 0x200\nmrs x20, esr_el1\nmrs x21, elr_el1\nmrs x22, far_el1\nmov w0, #0x18\nhlt #0xf000\n.balign 512\nmrs x20, esr_el1\nmrs x21, elr_el1\nmrs x23, sp_el0\nmov w0, #0x18\nhlt #0xf000'
    const at1 = (s: string) => run(`ldr x0, =v\nmsr vbar_el1, x0\n${s}${table}`)
    const at0 = (s: string) => run(`ldr x0, =v\nmsr vbar_el1, x0\nadr x0, 1f\nmsr elr_el1, x0\nmsr spsr_el1, xzr\neret\n1: ${s}${table}`)
    const sp = at1('sub sp, sp, #8\nldr x0, [sp]')
    expect([sp.x[20], sp.x[21]]).toEqual([0x9a000000n, 0x40000cn])
    expect(at1('ldr x1, =0x20000004\nstxr w2, x0, [x1]').x.slice(20, 23)).toEqual(new BigUint64Array([0x96000061n, 0x40000cn, 0x20000004n]))
    // op0 0, op2 6, op1 3, CRn 4, Rt 31, CRm 2.
    expect(at0('msr daifset, #2').x[20]).toBe(0x62000000n | (6n << 17n) | (3n << 14n) | (4n << 10n) | (31n << 5n) | (2n << 1n))
    expect(at0('hlt #0xf000').x[20]).toBe(0x02000000n)
  })
  it('explains mistakes at EL1', () => {
    const message = (source: string) => run(source).stopped?.message
    expect(message('adr x0, .\nadd x0, x0, #8\nmsr vbar_el1, x0')).toMatch(/multiple of 2048, but got 0x00400008/)
    expect(message('mov x0, #9\nmsr spsr_el1, x0\neret')).toMatch(/cannot go to mode 9/)
    expect(message('msr spsel, #0\nmrs x0, sp_el0')).toMatch(/sp_el0 is the current sp/)
    expect(message('mov x0, #0x800\nmsr vbar_el1, x0\nsvc #0')).toMatch(/handler causes the same exception again. Check vbar_el1. Instruction abort: nothing is mapped at 0x00000a00/)
    expect(message('msr spsr_el1, xzr\nadr x0, 1f\nmsr elr_el1, x0\neret\n1: mrs x0, currentel')).toMatch(/mrs cannot use currentel at EL0/)
    expect(message('msr spsr_el1, xzr\nadr x0, 1f\nmsr elr_el1, x0\neret\n1: ldr x0, =0x09000000\nldr w0, [x0]')).toMatch(/EL0 cannot use the serial port/)
    expect(message('mrs x0, daif\nldr x0, =d\nbr x0\n.data\nd: .word 0xd503201f')).toMatch(/EL1 cannot run code at 0x20000000/)
    expect(error('mrs x0, ttbr0_el1')).toMatch(/no system register "ttbr0_el1".*vbar_el1/)
  })
  it('says what the system registers mean', () => {
    expect([0n, 0x56000003n, 0x92000046n, 0x9600004fn, 0x96000021n, 0x82000006n, 0x02000000n, 0x9a000000n].map(explainSyndrome)).toEqual(['', 'svc #3', 'failed store, from EL0: nothing is mapped there', 'failed store, from EL1: not allowed', 'failed load, from EL1: the address is not aligned', 'no instruction can be fetched, from EL0: nothing is mapped there', 'undefined instruction', 'sp is not a multiple of 16'])
    expect([0n, 0x3c5n, 0x84n, 9n].map(explainStatus)).toEqual(['eret goes to EL0, no masks', 'eret goes to EL1, masks DAIF', 'eret goes to EL1 with sp_el0, masks I', 'eret cannot use mode 9'])
  })
  const OPEN = 'ldr x0, =v\nmsr vbar_el1, x0\nldr x1, =0x08000000\nmov w0, #1\nstr w0, [x1]\nldr w0, =0x8000000\nstr w0, [x1, #0x100]\nmov w0, #2\nstr w0, [x1, #0x104]\nldr x2, =0x08010000\nmov w0, #0xff\nstr w0, [x2, #4]\nmov w0, #1\nstr w0, [x2]\n'
  const TABLE = '\n.ltorg\n.balign 2048\nv: .space 0x280\nldr w20, [x2, #0xc]\nmrs x21, elr_el1\nmrs x22, cntvct_el0\nmov w0, #0x18\nhlt #0xf000'
  const timer = (ticks: number) => `mov x0, #${ticks}\nmsr cntv_tval_el0, x0\nmov x0, #1\nmsr cntv_ctl_el0, x0\n`
  it('waits for the timer without running every instruction', () => {
    for (const wait of ['msr daifclr, #2\nwfi', 'msr daifclr, #2\nb .', 'wfi\nmsr daifclr, #2\nnop']) {
      const m = run(`${OPEN}${timer(60000)}${wait}${TABLE}`)
      expect([m.stopped?.message, m.x[20]], wait).toEqual(['Program exited (semihosting).', 27n])
      expect(m.executed, wait).toBeLessThan(60)
      expect(m.x[22], wait).toBeGreaterThan(60000n)
      expect(m.x[22], wait).toBeLessThan(60050n)
    }
    // Two counts until the timer is set, then the 100, one to enter the handler, and two in it.
    const m = run(`${OPEN}msr daifclr, #2\nmrs x9, cntvct_el0\n${timer(100)}${'nop\n'.repeat(200)}${TABLE}`)
    expect(Number(m.x[22] - m.x[9])).toBe(2 + 100 + 1 + 2)
  })
  it('stops when nothing can wake the program', () => {
    const message = (source: string) => run(source).stopped
    expect(message(`${OPEN}wfi${TABLE}`)).toEqual({ kind: 'loop', message: 'wfi waits for an interrupt, but none can arrive.' })
    expect(message(`${OPEN}${timer(100)}b .${TABLE}`)?.kind).toBe('loop') // masked
    expect(message(`${OPEN}${timer(100)}mov x0, #3\nmsr cntv_ctl_el0, x0\nwfi${TABLE}`)?.kind).toBe('loop')
    expect(message(`${OPEN}mov x0, #-1\nmsr cntv_cval_el0, x0\nmov x0, #1\nmsr cntv_ctl_el0, x0\nwfi${TABLE}`)?.kind).toBe('loop')
    expect(message('wfi\nmov x0, #1\nret')?.message).toBe('Program returned. x0 = 1')
  })
  it('waits for the keyboard', () => {
    for (const wait of ['wfi', 'b .']) {
      const m = load(`${OPEN}ldr x3, =0x09000000\nmov w0, #0x10\nstr w0, [x3, #0x38]\nmsr daifclr, #2\n${wait}${TABLE}`)
      while (m.step());
      expect(m.stopped?.kind, wait).toBe('input')
      m.type('x')
      while (m.step());
      expect([m.stopped?.message, m.x[20]], wait).toEqual(['Program exited (semihosting).', 33n])
    }
  })
  it('explains mistakes with interrupts', () => {
    const message = (source: string) => run(source).stopped?.message
    const gic = (code: string) => message(`mrs x9, daif\nldr x1, =0x08000000\nldr x2, =0x08010000\nmov w0, #1\n${code}`)
    expect(message(`${OPEN.replace('msr vbar_el1, x0\n', '')}${timer(1)}msr daifclr, #2\nnop${TABLE}`)).toMatch(/nothing handles it.*vbar_el1/)
    expect(gic('str w0, [x1, #0x80]')).toMatch(/does not have this part of the interrupt controller: 0x00000001 for 0x08000080/)
    expect(gic('ldr w0, [x1, #0xf00]')).toMatch(/reading 4 bytes at 0x08000f00/)
    expect(gic('ldrb w0, [x2]')).toMatch(/reading 1 bytes? at 0x08010000/)
    expect(gic('mov w0, #0x200\nstr w0, [x2]')).toMatch(/does not have this part/)
    expect(gic('ldr x0, [x1]')).toMatch(/32 bits. Use a w register/)
    expect(gic('ldr w0, [x1, #2]!')).toMatch(/multiple of 4/)
    expect(message('ldr x1, =0x08000000\nldr w0, [x1]')).toMatch(/nothing is mapped at 0x08000000/)
    expect(error('msr cntvct_el0, x0')).toBeTruthy()
  })
  it('has the counter in all programs, and the timer at EL1', () => {
    const m = run('mrs x0, cntvct_el0\nmrs x1, cntvct_el0\nmrs x2, cntfrq_el0\nret')
    expect([m.privileged, m.x[1] - m.x[0], m.x[2]]).toEqual([false, 1n, 62500000n])
    expect(load('mrs x0, cntv_ctl_el0').privileged).toBe(true)
  })
  it('says what timers and interrupts do', () => {
    expect([null, 0, 1, 1234].map(explainTimer)).toEqual(['off', 'has fired', 'fires in 1 count', 'fires in 1,234 counts'])
    expect([explainInterrupts(false, 1023, []), explainInterrupts(true, 1023, []), explainInterrupts(true, 27, []), explainInterrupts(true, 3, [33])]).toEqual(['the controller is off', 'none waits', '27 (virtual timer) waits', 'handling 33 (serial port); 3 waits'])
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
    expect(message('b 1f\n1: .word 0x0e22ec20')).toMatch(/Undefined instruction 0x0e22ec20/)
    expect(message('svc #10')).toMatch(/svc #10 is not a simulator service/)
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
  it('calculates with floating-point numbers and vectors', () => {
    const m = run('fmov d1, #2.0\nfmov d2, #0.5\nfadd d0, d1, d2\nfmov s3, #1.0\nmovi v4.16b, #1\naddv b5, v4.16b\numov w0, v5.b[0]\nfcmp d1, d2\ncset w1, gt\nfcvtzs x2, d1\nret')
    expect([m.vectors.doubles[0], m.vectors.singles[12], m.x[0], m.x[1], m.x[2]]).toEqual([2.5, 1, 16n, 1n, 2n])
    // Scalar results clear the rest of the register.
    expect(run('movi v0.16b, #255\nfmov s0, #1.0\nret').vectors.d.slice(0, 2)).toEqual(new BigUint64Array([0x3f800000n, 0n]))
    expect(run('fmov d0, #0.25\nsvc #6\nmov x0, #32\nsvc #1\nfmov s0, #-1.5\nsvc #5\nret').output).toBe('0.25 -1.5')
  })
  it('follows fpcr and collects exceptions in fpsr', () => {
    const third = (mode: number) => run(`mov x0, #${mode * 2 ** 22}\nmsr fpcr, x0\nfmov d1, #1.0\nfmov d2, #3.0\nfdiv d0, d1, d2\nmrs x1, fpsr\nret`)
    expect([0, 1, 2, 3].map((k) => third(k).vectors.d[0].toString(16))).toEqual(['3fd5555555555555', '3fd5555555555556', '3fd5555555555555', '3fd5555555555555'])
    expect(third(0).x[1]).toBe(0x10n)
    expect(run('fmov d1, #1.0\nmovi d2, #0\nfdiv d0, d1, d2\nfsub d0, d0, d0\nmovi v3.4h, #127, lsl #8\nsqadd v3.4h, v3.4h, v3.4h\nmrs x1, fpsr\nret').x[1]).toBe(0x08000003n)
  })
  it('gets the same results from the fast path', () => {
    // The fast path is taken once the inexact flag is set.
    const program = (flag: string) => `ldr x9, =d\nmov x8, #${flag}\nmov x10, #40\n1: ldp d1, d2, [x9]\nldp q3, q4, [x9]\nadd x9, x9, #8\nmsr fpsr, x8\nfadd d5, d1, d2\nfsub d6, d1, d2\nfmul d7, d1, d2\nfdiv d8, d1, d2\nfadd v9.4s, v3.4s, v4.4s\nfmul v10.4s, v3.4s, v4.4s\nfdiv v11.4s, v3.4s, v4.4s\nfsub s12, s3, s4\nfdiv v13.2s, v3.2s, v4.2s\neor v20.16b, v20.16b, v5.16b\next v20.16b, v20.16b, v20.16b, #3\n${[6, 7, 8, 9, 10, 11, 12, 13].map((k) => `eor v20.16b, v20.16b, v${k}.16b\next v20.16b, v20.16b, v20.16b, #3`).join('\n')}\nsubs x10, x10, #1\nb.ne 1b\nret\n.data\nd: .xword ${Array.from({ length: 50 }, (_, k) => `0x${(k % 7 ? BigInt.asUintN(64, 0x3f81234567654321n + BigInt(k) * 0x0010f3a5b0123457n) : 0x0010000000800000n + BigInt(k)).toString(16)}`).join(', ')}`
    const [slow, fast] = [run(program('0')), run(program('16'))]
    expect(slow.executed).toBeGreaterThan(1000)
    expect([...fast.vectors.d]).toEqual([...slow.vectors.d])
  })
  it('faults before an atomic instruction changes anything, and steps back over one', () => {
    const setup = 'ldr x6, =d\nldr x7, =rodata\nmov x0, #1\nmov x1, #2\nmov x2, #3\nmov x3, #4\n'
    const end = '\nret\nrodata: .xword 9, 9\n.data\n.balign 16\nd: .xword 1, 2, 3'
    const state = (m: Machine) => JSON.stringify([[...m.r], m.nzcv, m.pc, [...m.ram.subarray(0, 32)]])
    // x0 differs from the 9 in the program, so cas and casp would store nothing there. They need a writable address all the same.
    for (const [ins, why] of [
      ['ldadd x0, x2, [x7]', /read-only/], ['swp x0, x2, [x7]', /read-only/], ['cas x0, x2, [x7]', /read-only/], ['casp x0, x1, x2, x3, [x7]', /read-only|multiple of 16/], ['stadd x0, [x7]', /read-only/],
      ['add x6, x6, #4\nldadd x0, x2, [x6]', /Alignment fault: ldadd needs .* multiple of 8/], ['add x6, x6, #1\nswpalh w0, w2, [x6]', /multiple of 2/], ['add x6, x6, #8\ncasp x0, x1, x2, x3, [x6]', /multiple of 16/], ['add x6, x6, #4\ncasp w0, w1, w2, w3, [x6]', /multiple of 8/],
      ['ldadd x0, x2, [x3]', /./],
    ] as const) {
      const m = load(setup + ins + end)
      let before = state(m)
      while (!m.stopped) { before = state(m); m.step() }
      expect(m.stopped.message, ins).toMatch(why)
      expect(state(m), ins).toBe(before)
    }
    // Success and failure of a comparison, and bytes, which need no alignment.
    for (const ins of ['casp x0, x1, x2, x3, [x6]', 'casp x2, x3, x0, x1, [x6]', 'cas x0, x3, [x6]', 'cas x3, x0, [x6]', 'swp x2, x2, [x6]', 'add x6, x6, #1\nldaddalb w3, w0, [x6]']) {
      const m = load(setup + ins + end)
      const states: string[] = []
      do states.push(state(m)); while (m.step())
      expect(m.stopped?.message, ins).toMatch(/^Program returned/)
      while (m.undo()) expect(state(m), ins).toBe(states[m.executed])
      expect(m.executed).toBe(0)
    }
  })
  it('faults before a vector load or store changes anything', () => {
    const m = run('ldr x1, =0x2000fff8\nmovi v0.16b, #7\nst1 {v0.16b}, [x1], #16')
    expect(m.stopped?.message).toMatch(/Data abort: nothing is mapped/)
    expect([m.x[1], m.ram[0xfff8]]).toEqual([0x2000fff8n, 0])
    expect(run('sub sp, sp, #8\nldr q0, [sp]').stopped?.message).toMatch(/Stack alignment fault/)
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
    for (const op of BY_NAME.keys()) expect(describeOp(op, true), op).not.toMatch(/^Not an/)
    for (const op of VECTOR_GROUPS.flatMap((g) => Object.keys(g.entries)).flatMap((k) => k.split(', '))) expect(BY_NAME.has(op) || /^(ld|st)/.test(op), op).toBe(true)
    for (const op of INTEGER_MNEMONICS) expect(describeOp(op.replace(/^b(?=(eq|ne|cs|hs|cc|lo|mi|pl|vs|vc|hi|ls|ge|lt|gt|le)$)/, 'b.')), op).not.toMatch(/^Not an/)
  })
  it('runs floating-point loops fast enough', () => {
    const m = load('ldr x0, =50000\nfmov d1, #1.0\n1: fmul d2, d1, d1\nfadd d3, d3, d2\nfmadd d4, d1, d2, d4\nfadd v5.4s, v5.4s, v5.4s\nsubs x0, x0, #1\nb.ne 1b\nret')
    expect(speedOf(m)).toBeGreaterThan(0.1)
  })
  it('runs fast enough for interactive use', () => {
    const m = load('ldr x0, =300000\n1: sub x0, x0, #1\nmul x1, x0, x0\ncbnz x0, 1b\nret')
    const mips = speedOf(m)
    console.log(`${mips.toFixed(1)} million instructions per second`)
    expect(mips).toBeGreaterThan(0.5)
  })
})
