import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/rv32/assembler'
import { examples } from '../src/rv32/examples'
import { CODE_BASE, Machine, RAM_BASE } from '../src/rv32/machine'
import { VIRT_CODE, VIRT_DATA, hasVirt, runOnVirt } from './rv32-virt'

/** Random numbers that are the same in every run. */
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }

const CASES = 60
const NAMES = 'entry mcause mepc mtval mstatus mscratch mie mip a0 a1 a2 a3 a4 a5 a6 a7 cfg0 cfg1 addr0 addr1 addr2 buffer'.split(' ')
/** Bits of mstatus that both have, without the state of floating point: QEMU is less exact about when registers have changed. */
const STATUS = 0x00221888

/** Each case sets up the memory protection, the timer and so on, runs some instructions in a random mode, and ends with a trap. The handler writes down all it can see.
 * Interrupts are off while devices change, so that both sides take them at the same place. Left out are misaligned loads and stores, which QEMU carries out, and stores to the program. */
function kernel(seed: number, compressed: boolean): string {
  const rnd = random(seed)
  const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]
  const imm = (n: number) => Math.floor(rnd() * n)
  const reg = () => `a${imm(7)}`
  /** Addresses are not the same on both, so nothing computes with a7, which receives them. */
  const into = (csr: string) => (/addr|mepc|mtval/.test(csr) ? 'a7' : reg())
  const cases = Array.from({ length: CASES }, (_, k) => {
    const locked = k >= CASES - 12
    const rights = () => pick([0, 1, 3, 4, 5, 7, 7, 7])
    /** The address register for a region in or around the buffer. */
    const region = (): string => {
      const at = 8 * imm(8)
      return pick([
        () => `la t0, buffer + ${at + 4 * imm(2)}\nsrli t0, t0, 2`,
        () => { const size = pick([8, 16, 32, 64]); return `la t0, buffer + ${Math.floor(at / size) * size}\nsrli t0, t0, 2\nori t0, t0, ${size / 8 - 1}` },
      ])()
    }
    const device = () => pick([
      () => `li t0, 0x02000000\nli t1, ${imm(4)}\nsw t1, 0(t0)`, () => 'li t0, 0x02000000\nsw zero, 0(t0)',
      () => `li t0, 0x02004000\nli t1, ${pick([0, 0, -1])}\nsw t1, 0(t0)\nsw t1, 4(t0)`, () => 'li t0, 0x02004000\nli t1, -1\nsw t1, 4(t0)',
      () => `li t0, ${pick([0, 8, 0x80, 0x88, 0x888, 0x808])}\ncsrw mie, t0`, () => `li t0, ${pick([0, 1, 2, 4, 7])}\ncsrw mcounteren, t0`,
      () => `la t0, ${pick(['handler', 'table + 1'])}\ncsrw mtvec, t0`,
    ])()
    const user = k !== CASES - 12 && rnd() < 0.6
    const setup = [
      ...Array.from({ length: 3 }, device),
      // The last entry lets user mode use all memory, or some of it. It is never off: without any entry, QEMU faults at mret instead of after it.
      `li t0, -1\ncsrw pmpaddr3, t0`, ...[0, 1, 2].map((e) => `${region()}\ncsrw pmpaddr${e}, t0`),
      `li t0, ${(pick([0x1f, 0x1f, 0x1f, 0x1f, 0x1d, 0x1b, 0x18]) << 24) | [0, 1, 2].reduce((v, e) => v | ((rights() | (pick([0, 0, 1, 2, 3]) << 3)) << (8 * e)), 0)}\ncsrw pmpcfg0, t0`,
      // From here on, machine mode is bound by an entry, too.
      ...(k === CASES - 12 ? ['la t0, locked\nsrli t0, t0, 2\nori t0, t0, 7\ncsrw pmpaddr5, t0', 'li t0, 0x9900\ncsrw pmpcfg1, t0', 'csrw pmpaddr5, zero\ncsrw pmpcfg1, zero', 'la t0, locked + 64\nsrli t0, t0, 2\ncsrw pmpaddr6, t0\nsrli t0, t0, 1\ncsrw pmpaddr7, t0\nli t0, 0x8c000000\ncsrs pmpcfg1, t0\ncsrw pmpaddr6, zero'] : []),
    ]
    const status = () => (pick([0, 0x1800]) | pick([0, 0x80]) | pick([0, 0, 0, 0x200000]) | pick([0, 0, 0x20000]) | 0x2000) >>> 0
    const csr = () => pick(['mscratch', 'mepc', 'mcause', 'mtval', 'mie', 'mip', 'mhartid', 'mvendorid', 'mstatush', 'misa', 'mcounteren', 'pmpaddr0', 'pmpaddr2', 'pmpcfg0', 'pmpcfg1', 'pmpaddr5', 'pmpaddr6', 'fcsr', 'frm'])
    const place = () => `la t2, buffer + ${8 * imm(9) - 4 * imm(2)}`
    const access = () => pick([`lw ${reg()}, 0(t2)`, `lh ${reg()}, 2(t2)`, `lbu ${reg()}, 3(t2)`, `sw ${reg()}, 0(t2)`, `sb ${reg()}, 1(t2)`, `sh ${reg()}, 0(t2)`, 'flw fa0, 0(t2)', 'fsw fa0, 0(t2)', 'andi t2, t2, -8\nfld fa1, 0(t2)', 'andi t2, t2, -8\nfsd fa1, 0(t2)', `amoadd.w ${reg()}, ${reg()}, (t2)`, `amomaxu.w ${reg()}, ${reg()}, (t2)`, `lr.w ${reg()}, (t2)`, `lr.w a2, (t2)\nsc.w ${reg()}, ${reg()}, (t2)`])
    const plain = () => pick([
      () => `addi ${reg()}, ${reg()}, ${imm(2000)}`, () => `xor ${reg()}, ${reg()}, ${reg()}`, () => `${place()}\n${access()}`, () => `${place()}\n${access()}`, () => 'fadd.s fa0, fa0, fa1',
      () => `csrr ${reg()}, fcsr`, () => `rdcycle a3\nli a3, 0`, () => 'rdtime a3\nli a3, 0', () => 'rdinstret a3\nli a3, 0',
      ...(user && rnd() < 0.8 ? [] : [
        ...[0, 1].map(() => () => { const c = csr(); return `csrr ${into(c)}, ${c}` }),
        () => { const c = pick(['mscratch', 'mepc', 'mcause', 'mtval']); /* QEMU before version 11 keeps the low bits of mepc. */ return `${c === 'mepc' ? 'andi a6, a6, -4\n' : ''}${into(c) === 'a7' ? 'csrrw' : pick(['csrrw', 'csrrs', 'csrrc'])} ${into(c)}, ${c}, ${c === 'mepc' ? 'a6' : reg()}` }, () => `csrrwi ${reg()}, mscratch, ${imm(32)}`, () => `csrrsi ${reg()}, mhartid, 0`,
        () => `li t0, ${status() | (pick([0, 1, 2, 3]) << 11)}\ncsrw mstatus, t0`, () => `csrci mstatus, 8\n${device()}\ncsrsi mstatus, 8\nnop`, () => 'csrr a4, mstatus\nli t0, 0x221888\nand a4, a4, t0',
        // Loads and stores with the rights of user mode.
        () => `li t0, 0x1800\ncsrc mstatus, t0\nli t0, 0x20000\ncsrs mstatus, t0\n${place()}\n${access()}\nli t0, 0x20000\ncsrc mstatus, t0`,
        () => 'li a3, 77\ncsrw minstret, a3\ncsrw minstreth, a3\ncsrr a6, minstreth\ncsrw minstreth, zero',
        () => `la t0, 7f\ncsrw mepc, t0\nli t0, ${status()}\ncsrw mstatus, t0\nmret\n.balign 4\n7:`,
        () => 'csrci mstatus, 8\nli t0, 0x02000000\nli t1, 1\nsw t1, 0(t0)\ncsrsi mie, 8\nwfi\nsw zero, 0(t0)',
        ...(locked ? [() => `la t2, locked + ${4 * imm(17)}\n${pick(['lw a0, 0(t2)', 'sw a0, 0(t2)', 'sb a0, 0(t2)'])}`] : []),
      ]),
    ])()
    const end = () => pick([
      () => 'ecall', () => 'ecall', () => 'ebreak', () => '.word 0xffffffff', () => (compressed ? '.half 0' : '.word 0'), () => 'csrr a0, 0x5c0', () => 'csrw mhartid, a0', () => 'csrw cycle, a0', () => 'la t0, 6f\ncsrw mepc, t0\nmret\n.balign 4\n6:', () => 'fsrmi 5\nfadd.s fa0, fa0, fa0, dyn',
      () => `li t2, ${pick([0, 16, 0x200000, 0x1000000, -0x40000000, -16])}\n${pick(['lw a0, 0(t2)', 'lbu a0, 0(t2)', 'sw a0, 0(t2)', 'sb a0, 0(t2)', 'jr t2', 'jalr a0, 0(t2)', 'fld fa0, 0(t2)', 'fsw fa0, 0(t2)'])}`,
      () => `la t2, buffer\nli t0, 0x13\nsw t0, 0(t2)\nsw t0, 4(t2)\n${compressed ? 'li t0, 0\nsh t0, 10(t2)\nli t0, 1\nsh t0, 8(t2)' : 'sw zero, 8(t2)'}\njr t2`,
      () => `la t2, 8f + 2\n8: ${pick(['jr t2', 'jalr a2, 0(t2)'])}\n.word 0xffffffff`,
      () => 'csrw mstatus, zero\nfadd.s fa0, fa0, fa0', () => 'csrw mstatus, zero\nfrcsr a0', () => 'csrw mstatus, zero\nflw fa0, 0(sp)', () => 'li t0, 0x200000\ncsrs mstatus, t0\necall',
    ])()
    return `
setup${k}:
${setup.join('\n')}
        la t0, case${k}
        csrw mepc, t0
        li t0, ${(status() & ~0x1800) | (user ? 0 : 0x1800)}
        csrw mstatus, t0
        fmv.w.x fa0, zero
        fmv.w.x fa1, zero
        fsrmi 0
        li t0, ${(status() & ~0x1800) | (user ? 0 : 0x1800)}
        csrw mstatus, t0
${Array.from({ length: 8 }, (_, r) => `        li a${r}, ${imm(2 ** 32)}`).join('\n')}
        mret
        .balign 4
case${k}:
${Array.from({ length: imm(7) }, plain).join('\n')}
${k === CASES - 12 ? 'csrr a7, pmpaddr6' : ''}
${end()}
        ecall
        .balign 4`
  })
  return `${compressed ? '        .option rvc' : ''}
        .text
        .global _start
_start: li t0, 0x2000
        csrw mstatus, t0
        la t0, handler
        csrw mtvec, t0
        la sp, stack_end
        la s2, log
        la s3, table
        j setup0
        .balign 4
handler: li s4, 99
common: csrr s5, mstatus
        li s6, 0x20000          // loads and stores of the handler itself
        csrc mstatus, s6
        li s6, ${STATUS}
        and s5, s5, s6
        sw s4, 0(s2)
        csrr s6, mcause
        sw s6, 4(s2)
        csrr s6, mepc
        sw s6, 8(s2)
        csrr s6, mtval
        sw s6, 12(s2)
        sw s5, 16(s2)
        csrr s6, mscratch
        sw s6, 20(s2)
        csrr s6, mie
        sw s6, 24(s2)
        csrr s6, mip
        sw s6, 28(s2)
${Array.from({ length: 8 }, (_, k) => `        sw a${k}, ${32 + 4 * k}(s2)`).join('\n')}
        csrr s6, pmpcfg0
        sw s6, 64(s2)
        csrr s6, pmpcfg1
        sw s6, 68(s2)
        li s8, 0
        la s6, buffer
        li s7, 16
1:      lw s5, 0(s6)
        slli s9, s8, 5
        sub s8, s9, s8
        add s8, s8, s5
        addi s6, s6, 4
        addi s7, s7, -1
        bnez s7, 1b
        la s6, buffer
        srli s6, s6, 2
        csrr s7, pmpaddr0
        sub s7, s7, s6
        sw s7, 72(s2)
        csrr s7, pmpaddr1
        sub s7, s7, s6
        sw s7, 76(s2)
        csrr s7, pmpaddr2
        sub s7, s7, s6
        sw s7, 80(s2)
        sw s8, 84(s2)
        addi s2, s2, ${4 * NAMES.length}
        la s6, count
        lw s7, 0(s6)
        addi s7, s7, 1
        sw s7, 0(s6)
        slli s7, s7, 3
        add s7, s7, s3
        jr s7
        .balign 4
        .option push
        .option norvc
table:
${Array.from({ length: CASES }, (_, k) => `        tail setup${k}, t0`).join('\n').replace(/tail (setup\d+), t0/g, 'lui t0, %hi($1)\n        jr %lo($1)(t0)')}
        lui t0, %hi(done)
        jr %lo(done)(t0)
        .balign 256
vectors:
${Array.from({ length: 16 }, (_, k) => `        j vector${k}`).join('\n')}
        .option pop
${Array.from({ length: 16 }, (_, k) => `vector${k}: li s4, ${k}\n        j common`).join('\n')}
${cases.join('\n')}
done:   la s3, log
        li s4, 0x10000000
1:      lw t0, 0(s3)
        li t1, 8
2:      srli t2, t0, 28
        slli t0, t0, 4
        li t3, 10
        addi t4, t2, 48
        blt t2, t3, 3f
        addi t4, t4, 39
3:      sb t4, 0(s4)
        addi t1, t1, -1
        bnez t1, 2b
        li t4, 10
        sb t4, 0(s4)
        addi s3, s3, 4
        bne s3, s2, 1b
        li t0, 0x00100000
        li t1, 0x5555
        sw t1, 0(t0)
4:      j 4b
        .data
        .balign 64
        .space 64
buffer: .space 128
locked: .space 128
count:  .word 0
        .balign 16
        .space 256
stack_end:
        .space 16
log:    .space ${4 * NAMES.length * CASES}
`.replace(/ +\/\/.*/g, '').replaceAll('table + 1', 'vectors + 1')
}

/** Addresses of code and data, as offsets that are the same on both. */
const relative = (v: string, code: number, data: number): string => {
  const n = parseInt(v, 16)
  for (const [shift, name] of [[1, ''], [4, '/4']] as const) {
    if (n >= code / shift && n < (code + 0x20000) / shift) return `code${name}+${n - code / shift}`
    if (n >= data / shift && n < (data + 0x10000) / shift) return `data${name}+${n - data / shift}`
  }
  return v
}

describe('RV32 machine mode against QEMU', () => {
  it.skipIf(!hasVirt).concurrent.each(Array.from({ length: Number(process.env.SEEDS ?? 12) }, (_, k) => k + 1))('kernel %i', async (seed) => {
    const compressed = seed % 2 === 0
    const source = kernel(seed, compressed)
    if (process.env.DUMP) writeFileSync(`${process.env.DUMP}/k${seed}.s`, source)
    const { program, errors } = assemble(source)
    expect(errors.slice(0, 5).map((e) => `${e.message}: ${source.split('\n')[e.line - 1]}`)).toEqual([])
    const m = new Machine()
    m.load(program!)
    for (let k = 0; k < 1e6 && m.step(); k++);
    expect(m.stopped?.message, `at 0x${m.pc.toString(16)}`).toBe('Program exited.')
    const got = m.output.trim().split('\n'), want = (await runOnVirt(source, compressed)).trim().split('\n')
    const bad: string[] = []
    for (let k = 0; k < CASES; k++) {
      const diff = NAMES.flatMap((n, w) => { const [a, b] = [got, want].map((list) => list[k * NAMES.length + w] ?? ''); return a === b || relative(a, CODE_BASE, RAM_BASE) === relative(b, VIRT_CODE, VIRT_DATA) ? [] : [`${n}: sim ${a}, qemu ${b}`] })
      if (diff.length) bad.push(`${source.split(`setup${k}:\n`)[1].split(`setup${k + 1}:`)[0]}\n  ${diff.join('\n  ')}`)
    }
    expect(bad.length ? `${bad.length} cases\n${bad.slice(0, Number(process.env.SHOW ?? 1)).join('\n----\n')}` : '').toBe('')
    expect([got.length, want.length]).toEqual([CASES * NAMES.length, CASES * NAMES.length])
  }, 60000)
})

/** Prints the outcome of sc.w after a trap or mret, and mcause for atomic instructions that fail. The handler goes on after the instruction. */
const TRAPS = `
        .option norvc
        .globl _start
_start: la t0, handler
        csrw mtvec, t0
        li s2, 0x10000000
        la s0, x
        li t1, 9
        lr.w t2, (s0)
        ecall
        sc.w s1, t1, (s0)
        call digit
        la t0, 1f
        csrw mepc, t0
        li t0, 0x1800
        csrs mstatus, t0
        lr.w t2, (s0)
        mret
1:      sc.w s1, t1, (s0)
        call digit
        lr.w t2, (s0)
        sc.w s1, t2, (s0)
        call digit
        addi s0, s0, 2
${['lr.w t2, (s0)', 'amoadd.w t2, t1, (s0)', 'amoswap.w.aqrl t2, t1, (s0)', 'lr.w t2, (zero)', 'amoor.w t2, t1, (zero)'].map((s) => `        ${s}\n        call digit`).join('\n')}
        li t0, 0x100000
        li t1, 0x5555
        sw t1, 0(t0)
        j .
digit:  addi s1, s1, 48
        sb s1, 0(s2)
        ret
        .balign 4
handler: csrr s1, mcause
        csrr t6, mepc
        addi t6, t6, 4
        csrw mepc, t6
        mret
        .data
        .balign 4
x:      .word 7, 0`
describe('RV32 atomic instructions around traps', () => {
  it.skipIf(!hasVirt)('behave as in QEMU', async () => {
    const { program, errors } = assemble(TRAPS)
    expect(errors).toEqual([])
    const m = new Machine()
    m.load(program!)
    for (let k = 0; k < 1e4 && m.step(); k++);
    expect(m.stopped?.message).toBe('Program exited.')
    expect(m.output).toBe('11046657')
    expect(await runOnVirt(TRAPS, false)).toBe(m.output)
  }, 60000)
})

/** Uses the registers of the serial port and the interrupt controller, and prints each value that it reads.
 * Left out is where QEMU differs from the specification: it sends no second request when an interrupt is completed and its cause is still there, a claim respects the threshold,
 * a source that is not enabled can be completed, and enabling does not take effect at once. Input that arrives between claim and completion counts as a second request.
 * Of several interrupts, it takes the one with the lowest number first. Reading the serial port when it is empty gives the last byte again. */
function devices(): string {
  const UART = 0x10000000, PLIC = 0x0c000000, THRESHOLD = PLIC + 0x200000, CLAIM = PLIC + 0x200004
  const code: string[] = []
  const show = (load: string, a: number) => code.push(`li t0, ${a}\n${load} a0, 0(t0)\ncall log`)
  const byte = (at: number) => show('lbu', UART + at), word = (a: number) => show('lw', a)
  const put = (at: number, v: number) => code.push(`li t0, ${UART + at}\nli t1, ${v}\nsb t1, 0(t0)`)
  const store = (a: number, v: number) => code.push(`li t0, ${a}\nli t1, ${v}\nsw t1, 0(t0)`)
  const state = () => { word(PLIC + 0x1000); code.push('csrr a0, mip\ncall log') }
  // The receiver only takes one byte while its buffer is off, so the next one arrives soon after each read.
  const arrive = () => code.push('li t0, 0x10000005\n1: lbu t1, 0(t0)\nandi t1, t1, 1\nbeqz t1, 1b')
  arrive()
  for (let k = 1; k < 8; k++) byte(k)
  put(3, 0x83); put(0, 0x12); put(1, 0x34); byte(0); byte(1); byte(3); put(3, 3); byte(1)
  put(1, 0xf0); byte(1); put(4, 0xef); byte(4); put(4, 8); put(7, 0x5a); byte(7); put(5, 0); byte(5); put(6, 0); byte(6)
  for (const [a, v] of [[0, 7], [4 * 95, 0xff], [40, 9], [4, 3]]) { store(PLIC + a, v); word(PLIC + a) }
  for (const k of [0, 4, 8]) { store(PLIC + 0x2000 + k, -1); word(PLIC + 0x2000 + k) }
  store(PLIC + 0x2000, 1024); word(PLIC + 0x2000)
  for (const v of [0xff, 9, 0]) { store(THRESHOLD, v); word(THRESHOLD) }
  store(PLIC + 0x1000, -1); state(); word(CLAIM)
  // The sender.
  put(1, 2); state(); byte(2); byte(2); state(); word(CLAIM); state(); store(CLAIM, 10); state(); word(CLAIM)
  put(0, 46); state(); byte(2); word(CLAIM); store(CLAIM, 5); put(1, 0); state(); store(CLAIM, 10); state()
  // Held back by the threshold or the priority. It stays pending when the reason has gone.
  put(1, 2); store(THRESHOLD, 1); state(); store(THRESHOLD, 0); state(); store(PLIC + 40, 0); state(); word(CLAIM); store(PLIC + 40, 7); store(THRESHOLD, 6); state(); store(THRESHOLD, 0)
  put(1, 0); state(); word(CLAIM); state(); word(CLAIM); store(CLAIM, 10); state()
  // The receiver.
  put(1, 1); state(); byte(2); state(); word(CLAIM); byte(5); put(1, 0)
  for (let k = 0; k < 3; k++) { if (k) arrive(); byte(0) }
  byte(5); store(CLAIM, 10); state(); byte(2); put(1, 3); byte(2); byte(2)
  // Vectored: the handler has number 11.
  code.push('la t0, vectors + 1\ncsrw mtvec, t0\nli t0, 0x800\ncsrw mie, t0\nli t0, 0x2000000\nli t1, 1\nsw t1, 0(t0)')
  put(0, 46); state(); code.push('csrsi mstatus, 8\nj .')
  return `
        .option norvc
        .globl _start
_start: la s2, buffer
${code.join('\n')}
log:    sw a0, 0(s2)
        addi s2, s2, 4
        ret
        .balign 256
vectors:
${Array.from({ length: 12 }, (_, k) => `        j ${k === 11 ? 'external' : 'other'}`).join('\n')}
other:  li a0, 0xbad
        call log
        j done
external: csrr a0, mcause
        call log
done:   la s3, buffer
        li s4, 0x10000000
        li t4, 10
        sb zero, 1(s4)
        sb t4, 0(s4)
1:      lw t0, 0(s3)
        li t1, 8
2:      srli t2, t0, 28
        slli t0, t0, 4
        li t3, 10
        addi t4, t2, 48
        blt t2, t3, 3f
        addi t4, t4, 39
3:      sb t4, 0(s4)
        addi t1, t1, -1
        bnez t1, 2b
        li t4, 10
        sb t4, 0(s4)
        addi s3, s3, 4
        bne s3, s2, 1b
        li t0, 0x00100000
        li t1, 0x5555
        sw t1, 0(t0)
        j .
        .bss
        .balign 4
buffer: .space 2048`
}
describe('RV32 serial port and interrupt controller', () => {
  it.skipIf(!hasVirt)('read as in QEMU', async () => {
    const source = devices()
    const { program, errors } = assemble(source)
    expect(errors).toEqual([])
    const m = new Machine()
    m.load(program!)
    m.type('abc')
    for (let k = 0; k < 1e5 && m.step(); k++);
    expect(m.stopped?.message).toBe('Program exited.')
    const got = m.output.split('\n')
    expect(got.length).toBeGreaterThan(80)
    expect(got.at(-2)).toBe('8000000b')
    expect(got).toEqual((await runOnVirt(source, false, 'abc')).split('\n'))
  }, 60000)
})

describe('RV32 examples in machine mode', () => {
  it.skipIf(!hasVirt).concurrent.each(examples.filter((e) => /mtvec/.test(e.source)).map((e) => [e.id, e] as const))('%s prints the same in QEMU', async (_id, e) => {
    expect(await runOnVirt(e.source, false, e.input)).toBe(e.output)
  }, 60000)
})
