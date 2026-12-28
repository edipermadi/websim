import { describe, expect, it } from 'vitest'
import { assemble } from '../src/rv32/assembler'
import { RV32 } from '../src/rv32/arch'
import { CODE_BASE, Machine, RAM_BASE } from '../src/rv32/machine'
import { explainRanges, explainSatp } from '../src/rv32/paging'
import { explainCause, explainSstatus, explainWaiting } from '../src/rv32/csr'
import { hasVirt, runOnVirt } from './rv32-virt'

const load = (source: string) => {
  const { program, errors } = assemble(source)
  if (!program) throw new Error(`${errors[0].message} in line ${errors[0].line}: ${source.split('\n')[errors[0].line - 1]}`)
  const m = new Machine()
  m.load(program)
  return m
}
const run = (source: string) => { const m = load(source); for (let n = 0; n < 1e6 && m.step(); n++); return m }
const STOP = 'li t0, 0x100000\nli t1, 0x5555\nsw t1, 0(t0)'
const OPEN = 'li t0, -1\ncsrw pmpaddr0, t0\nli t0, 0x1f\ncsrw pmpcfg0, t0\n'
/** Goes to a mode: 0 or 1. */
const go = (mode: number, to: string) => `la t0, ${to}\ncsrw mepc, t0\nli t0, 0x1800\ncsrc mstatus, t0\nli t0, ${mode << 11}\ncsrs mstatus, t0\nmret\n`
/** Code, RAM and devices keep their addresses, for supervisor mode. `entry` is for the page at 0x40000000, which is at `page`. */
const paged = (code: string, entry = 0xc7, data = '') => `${OPEN}la s0, root
la a0, program
call same
la a0, root
call same
li a0, 0x100000
call same
la t0, table
srli t0, t0, 2
ori t0, t0, 1
sw t0, 1024(s0)
la t0, page
srli t0, t0, 2
li t1, ${entry}
or t0, t0, t1
sw t0, table, t1
srli t0, s0, 12
li t1, 0x80000000
or t0, t0, t1
csrw satp, t0
li s1, 0x40000000
${go(1, 'program')}
same: srli t0, a0, 22
slli t1, t0, 20
ori t1, t1, 0xcf
sh2add t0, t0, s0
sw t1, 0(t0)
ret
.balign 4
program: ${code}
.data
.balign 4096
root: .space 4096
table: .space 4096
page: .word 1234
${data}`
const message = (source: string) => run(source).stopped?.message

describe('RV32 supervisor mode', () => {
  it('knows which programs use supervisor mode', () => {
    for (const [code, supervisor] of [['csrr a0, mstatus', false], ['csrr a0, sstatus', true], ['sret', true], ['csrw medeleg, a0', true], ['rdcycle a0', false]] as const) expect(load(code).supervisor, code).toBe(supervisor)
  })
  it('explains why a page cannot be used', () => {
    const lw = 'lw a0, 0(s1)', sw = 'sw a0, 0(s1)'
    expect(message(paged(lw, 0))).toMatch(/^Load page fault at 0x40000000: V is 0 in its page table entry 0x\w+ at 0x20001000 /)
    expect(message(paged(sw, 0x43))).toMatch(/^Store page fault at 0x40000000: W is 0/)
    expect(message(paged(sw, 0x47))).toMatch(/D is 0/)
    expect(message(paged(lw, 0x07))).toMatch(/A is 0/)
    expect(message(paged(lw, 0x49))).toMatch(/R is 0/)
    expect(message(paged(lw, 0xc5))).toMatch(/W is 1 and R is 0/)
    expect(message(paged(lw, 0x01))).toMatch(/only two levels/)
    expect(message(paged(lw, 0xd7))).toMatch(/needs SUM/)
    expect(message(paged('jr s1', 0xc7))).toMatch(/^Instruction page fault at 0x40000000: X is 0/)
    expect(message(paged('jr s1', 0xdf))).toMatch(/supervisor mode cannot run code there/)
    expect(message(paged('li t0, 0x50000000\nlw a0, 0(t0)'))).toMatch(/at 0x50000000: V is 0/)
    // A superpage must begin at a multiple of 4 MB.
    expect(message(paged('li t0, 0x4cf\nsw t0, 1028(s0)\nli t0, 0x40400000\nlw a0, 0(t0)'))).toMatch(/multiple of 4 MB/)
    // Tables and pages where nothing is, or beyond what 32 bits can address.
    expect(message(paged('li t0, 0x10000001\nsw t0, 1028(s0)\nli t0, 0x40400000\nlw a0, 0(t0)'))).toMatch(/^Load access fault at 0x40400000: the page table entry at 0x40000000 cannot be read/)
    expect(message(paged('li t0, 0xc00000cf\nsw t0, 1028(s0)\nli t0, 0x40400000\nsw a0, 0(t0)'))).toMatch(/^Store access fault: 0x40400000 is at 0x300000000, where there is no memory/)
    expect(message(paged('li t0, 0x0c0000cf\nsw t0, 1028(s0)\nli t0, 0x40400000\nlw a0, 0(t0)'))).toMatch(/nothing is mapped at 0x40400000, which is 0x30000000 in memory/)
  })
  it('names the handler that is missing', () => {
    // Without one, the simulator still answers.
    expect(run(`li t0, 0x100\ncsrw medeleg, t0\n${OPEN}${go(0, 'u')}u: li a0, 7\nli a7, 1\necall\nli a7, 10\necall`).output).toBe('7')
    expect(message(`li t0, 4\ncsrw medeleg, t0\n${OPEN}${go(0, 'u')}u: .word -1`)).toMatch(/medeleg leaves this to supervisor mode, but stvec has no address/)
    expect(message(`${OPEN}csrwi mideleg, 2\ncsrwi mie, 2\ncsrwi mip, 2\n${go(0, 'u')}u: nop`)).toMatch(/nothing handles it.*into stvec/)
    expect(message(`${OPEN}li t0, 0x40\ncsrw stvec, t0\nli t0, 4\ncsrw medeleg, t0\nli t0, 2\ncsrw medeleg, t0\n${go(1, 's')}s: li t0, 0x40\njr t0`)).toMatch(/Check stvec/)
    expect(message('csrwi stvec, 2')).toMatch(/^stvec needs/)
  })
  it('says what is illegal in which mode', () => {
    const at = (mode: number, code: string, before = '') => message(`${OPEN}${before}\n${go(mode, 'x')}x: ${code}`)
    expect(at(0, 'csrr a0, sstatus')).toMatch(/user mode cannot use the registers of supervisor mode/)
    expect(at(1, 'csrr a0, mstatus')).toMatch(/supervisor mode cannot use the registers of machine mode/)
    expect(at(0, 'sret')).toMatch(/sret does not work in user mode/)
    expect(at(0, 'wfi')).toMatch(/wfi does not work in user mode/)
    expect(at(1, 'mret')).toMatch(/only in machine mode/)
    expect(at(1, 'csrr a0, satp', 'li t0, 0x100000\ncsrs mstatus, t0')).toMatch(/TVM/)
    expect(at(1, 'sret', 'li t0, 0x400000\ncsrs mstatus, t0')).toMatch(/TSR/)
    expect(at(1, 'wfi', 'li t0, 0x200000\ncsrs mstatus, t0')).toMatch(/TW/)
    expect(at(1, 'rdtime a0')).toMatch(/mcounteren does not allow supervisor mode/)
    expect(at(0, 'rdtime a0', 'csrwi mcounteren, 7')).toMatch(/scounteren does not allow user mode/)
  })
  it('answers ecall from supervisor mode, with the addresses of the program', () => {
    // The text goes over the border of two pages that are not neighbours in memory.
    const m = run(paged('la t0, last\nsrli t0, t0, 2\nori t0, t0, 0xc3\nla t1, table\nsw t0, 4(t1)\nli a0, 0x40000ffe\nli a7, 4\necall\nli a7, 10\necall', 0xc7, '.space 4090\n.ascii "Hi"\n.space 4096\nlast: .asciz "gh!"'))
    expect([m.output, m.stopped?.message, m.system.mode]).toEqual(['High!', 'Program exited.', 1])
  })
  it('stores and undoes across pages', () => {
    const m = load(paged('la t0, last\nsrli t0, t0, 2\nori t0, t0, 0xc7\nla t1, table\nsw t0, 4(t1)\nli a0, 0x40000ffe\nli a1, 6\nli a7, 8\necall\nlw a2, page + 4092\nlw a3, last\nli a7, 10\necall', 0xc7, '.space 8188\nlast: .word 0'))
    m.type('abcd\n')
    const before: string[] = []
    const state = () => JSON.stringify([m.pc, m.place, [...m.r], m.systemValues(), String(m.ram)])
    do before.push(state()); while (m.step())
    expect([m.r[12], m.r[13]]).toEqual([0x62610000, 0x000a6463])
    while (m.undo()) if (state() !== before[m.executed]) throw new Error(`different after ${m.executed}`)
    expect(m.executed).toBe(0)
  })
  it('follows the program to where it is in memory', () => {
    const m = load(paged('la t0, there\nsrli t0, t0, 2\nori t0, t0, 0xcb\nla t1, table\nsw t0, 4(t1)\nli t0, 0x40001000\njr t0\n.balign 4096\nthere: nop\nli a0, 5\nli a7, 10\necall'))
    while (m.pc !== 0x40001000 && m.step());
    const there = CODE_BASE + 4096 * Math.ceil((m.place - CODE_BASE) / 4096)
    expect([m.place, m.instructionAt(m.place)?.op]).toEqual([there, 'addi'])
    while (m.step());
    expect([m.stopped?.message, m.r[10]]).toEqual(['Program exited.', 5])
    // Without paging, or if the address leads nowhere, it is pc.
    const plain = load('nop\nli t0, 0x44\njr t0')
    expect(plain.place).toBe(plain.pc)
  })
  it('keeps a reservation for a place in memory, whatever its address', () => {
    const m = run(paged('lr.w a0, (s1)\nla t0, page\nsc.w a1, zero, (t0)\nlr.w a2, (s1)\nsw a0, page, t1\nsc.w a3, zero, (s1)\nli a7, 10\necall'))
    expect([...m.r.slice(10, 14)]).toEqual([1234, 0, 0, 1])
  })
  it('takes interrupts in the order of the specification', () => {
    // Each handler notes the number and turns that interrupt off. QEMU takes the lowest number first.
    const m = run(`${OPEN}la t0, x\ncsrw stvec, t0\nli t0, 0x222\ncsrw mideleg, t0\ncsrw mie, t0\ncsrw mip, t0\n${go(0, 'u')}u: nop\nnop\nnop\n${STOP}\n.balign 4\nx: csrr t0, scause\nandi t0, t0, 15\nslli s2, s2, 4\nadd s2, s2, t0\nli t1, 1\nsll t1, t1, t0\ncsrc sie, t1\nsret`)
    expect([m.stopped?.message, m.r[18]]).toEqual(['Program exited.', 0x915])
  })
  it('sleeps in supervisor mode', () => {
    const sleep = (deleg: number, code: string) => run(`${OPEN}la t0, x\ncsrw mtvec, t0\nli t0, 0x2004000\nsw zero, 4(t0)\nli t1, 500000\nsw t1, 0(t0)\nli t0, 0x80\ncsrw mie, t0\nli t0, ${deleg}\ncsrw mideleg, t0\n${go(1, 's')}s: ${code}\n.balign 4\nx: rdtime a0\ncsrr a1, mcause\n${STOP}`)
    // The timer belongs to machine mode, so supervisor mode cannot hold it back.
    for (const code of ['wfi\nj .', 'j .']) expect([sleep(0x222, code).r[10] >= 500000, sleep(0x222, code).r[11]]).toEqual([true, 0x80000007])
    expect(message(`${OPEN}csrwi mideleg, 2\ncsrwi mie, 2\n${go(1, 's')}s: j .`)).toMatch(/jump to itself/)
  })
  it('puts the state in words', () => {
    expect([9, 12, 13, 15, 0x80000001, 0x80000005, 0x80000009].map(explainCause)).toEqual(['ecall from supervisor mode', 'page fault while fetching an instruction', 'page fault of a load', 'page fault of a store', 'software interrupt for supervisor mode', 'timer interrupt for supervisor mode', 'external interrupt for supervisor mode'])
    expect([0, 0x40122].map(explainSstatus)).toEqual(['interrupts off; sret goes to user mode, interrupts off', 'interrupts on; sret goes to supervisor mode, interrupts on; may use pages of user mode'])
    expect(explainWaiting(0x20)).toBe('timer interrupt for supervisor mode')
    expect([0, 0x80020001].map(explainSatp)).toEqual(['off: addresses are physical', 'on, with the first table at 0x20001000'])
    const m = load(paged('nop\nnop', 0xd7))
    expect(m.mapped).toEqual([])
    while (m.system.mode === 3 && m.step());
    expect(explainRanges(m.mapped)).toBe('rwx- 0x0 to 0x3fffff; rwx- 0x20000000 to 0x203fffff; rw-u 0x40000000 to 0x40000fff at 0x20002000')
    expect(explainRanges([])).toBe('nothing is mapped')
  })
  it('sees every change of a table at once', () => {
    // Each time, the word is loaded through the same address, so an old translation would show.
    const m = run(paged('lw a0, 0(s1)\nla t0, other\nsrli t0, t0, 2\nori t0, t0, 0xc7\nsw t0, table, t1\nlw a1, 0(s1)\nli t0, 0x200000cf\nsub t0, t0, zero\nla t0, page\nsrli t0, t0, 22\nslli t0, t0, 20\nori t0, t0, 0xcf\nlw t2, 1024(s0)\nsw t0, 1024(s0)\nla t1, last\nslli t1, t1, 10\nsrli t1, t1, 10\nor t1, t1, s1\nlw a2, 0(t1)\nsw t2, 1024(s0)\nlw a3, 0(s1)\nsw zero, table, t1\nlw a4, 0(s1)', 0xc7, '.balign 4096\nother: .word 5678\nlast: .word 9'))
    expect([...m.r.slice(10, 14)]).toEqual([1234, 5678, 9, 5678])
    expect(m.stopped?.message).toMatch(/V is 0/)
    // Also after a step back.
    const n = load(paged('la t0, table\nlw t1, 0(t0)\nsw zero, 0(t0)\nsw t1, 0(t0)\nlw a0, 0(s1)'))
    while (n.step() && n.r[10] !== 1234);
    n.undo(); n.undo()
    expect([n.r[10] === 1234, n.mapped.length]).toEqual([false, 2])
    expect([n.step(), n.step(), n.r[10], n.mapped.length]).toEqual([true, true, 1234, 3])
  })
  it('stays fast with paging, and shows any tables quickly', () => {
    const m = load(paged('li a0, 200000\n1: addi a0, a0, -1\nlw a1, 0(s1)\nsw a1, 4(s1)\nbnez a0, 1b\nli a7, 10\necall'))
    let start = performance.now()
    while (m.step());
    const mips = m.executed / (performance.now() - start) / 1000
    console.log(`${mips.toFixed(1)} million instructions per second with paging`)
    expect(mips).toBeGreaterThan(0.3)
    // satp points at entries that all lead to the same table.
    const strange = load(`la a0, x\nsrli a1, a0, 2\nori a1, a1, 1\nli a2, 1024\n1: sw a1, 0(a0)\naddi a0, a0, 4\naddi a2, a2, -1\nbnez a2, 1b\nla a0, x\nsrli a0, a0, 12\nli a1, 0x80000000\nor a0, a0, a1\ncsrw satp, a0\n${STOP}\n.data\n.balign 4096\nx: .space 4096`)
    while (strange.step());
    start = performance.now()
    void strange.mapped
    expect(performance.now() - start).toBeLessThan(200)
  })
  it('names the mode and the registers for the page', () => {
    expect(RV32.subtitle).toMatch(/supervisor mode/)
    expect(new Machine().systemValues().length).toBe(16)
    expect(RAM_BASE % 0x400000).toBe(0)
  })
  /** The timer reaches supervisor mode through machine mode, and the serial port through its own registers of the PLIC. It asks because it can send. */
  const DEVICES = `_start: la sp, stack
${OPEN}la t0, machine
csrw mtvec, t0
li t0, 0x222
csrw mideleg, t0
li t0, 0x80
csrs mie, t0
li s0, 0x2004000
li t0, -1
sw t0, 4(s0)
${go(1, 'kernel')}
kernel: la t0, trap
csrw stvec, t0
li s1, 0x10000000
li s2, 0x0c201000
li t0, 0x0c000000
li t1, 3
sw t1, 40(t0)
li t0, 0x0c002080
li t1, 1024
sw t1, 0(t0)
lw a0, 0(t0)
call hex                # enabled
li t0, 0x0c002000
lw a0, 0(t0)
call hex                # machine mode has its own
sw zero, 0(s2)
li t0, 0x220
csrw sie, t0
csrr a0, sie
call hex
li a7, 1
ecall                   # ask for a tick
csrsi sstatus, 2
1: lw t0, ticks
beqz t0, 1b
li t0, 2
sb t0, 1(s1)
2: lw t0, sent
beqz t0, 2b
li a7, 0
ecall
.balign 4
machine: csrr s3, mcause
bltz s3, 1f
beqz a7, 3f
sw zero, 4(s0)          # the time has come long ago
sw zero, 0(s0)
li s3, 0x20
csrc mip, s3
csrr s3, mepc
addi s3, s3, 4
csrw mepc, s3
mret
1: li s3, -1            # pass it on
sw s3, 4(s0)
li s3, 0x20
csrs mip, s3
mret
3: ${STOP}
4: j 4b
.balign 4
trap: addi sp, sp, -32
sw ra, 0(sp)
sw t0, 4(sp)
sw a0, 8(sp)
sb zero, 1(s1)         # printing must not cause the next one
csrr a0, scause
call hex
csrr t0, scause
andi t0, t0, 15
li a0, 9
beq t0, a0, 1f
li t0, 0x20             # no more ticks
csrc sie, t0
sw t0, ticks, a0
j 2f
1: lw a0, 4(s2)
sw a0, sent, t0
call hex                # claim
li a0, 10
sw a0, 4(s2)            # complete
2: lw ra, 0(sp)
lw t0, 4(sp)
lw a0, 8(sp)
addi sp, sp, 32
sret
hex: li t3, 0x10000000
li t4, 8
1: srli t5, a0, 28
slli a0, a0, 4
addi t5, t5, 48
sb t5, 0(t3)
addi t4, t4, -1
bnez t4, 1b
li t5, 10
sb t5, 0(t3)
ret
.data
ticks: .word 0
sent: .word 0
.balign 16
.space 512
stack:`
  const EXPECTED = '00000400\n00000000\n00000220\n80000005\n80000009\n0000000:\n'
  it('passes interrupts of the timer and of devices on to supervisor mode', () => {
    const m = run(DEVICES)
    expect([m.output, m.stopped?.message]).toEqual([EXPECTED, 'Program exited.'])
  })
  it.skipIf(!hasVirt)('does so like QEMU', async () => { expect(await runOnVirt(`.global _start\n${DEVICES}`.replace(/ +#.*/g, ''), false)).toBe(EXPECTED) })
})
