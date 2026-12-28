import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/rv32/assembler'
import { CODE_BASE, Machine, RAM_BASE } from '../src/rv32/machine'
import { VIRT_CODE, VIRT_DATA, hasVirt, runOnVirt } from './rv32-virt'

/** Random numbers that are the same in every run. */
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }

const CASES = 60
const NAMES = 'mcause mepc mtval mstatus mie mip medeleg mideleg paged marker scause sepc stval sstatus a0 a1 a2 a3 a4 a5 a6 a7 memory tables'.split(' ')
/** Bits of mstatus and sstatus that both have, without the state of floating point. */
const STATUS = 0x007e19aa, SSTATUS = 0x000c0122
/** User mode sees the program at another place, because supervisor mode cannot run code of pages for user mode. */
const ALIAS = 0x40000000
/** Pages of 4 KB, one of 4 MB, and nothing. Without page tables, nothing is there on either side. */
const SMALL = 0x2c000000, LARGE = 0x2c400000, NONE = 0x2c800000

/** Each case makes page tables, delegates some traps, and runs instructions in a random mode until a trap ends it. If that goes to supervisor mode, the handler there
 * writes down what it sees, and calls machine mode with a software interrupt, which cannot be delegated. Of the interrupts for supervisor mode, only one waits at a time:
 * QEMU takes the one with the lowest number first. QEMU also begins amoadd with a load, so it reports what the memory protection says before a page that cannot be written,
 * and gives a wrong address for wfi in the last word of a page. */
function kernel(seed: number, compressed: boolean): string {
  const rnd = random(seed)
  const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]
  const imm = (n: number) => Math.floor(rnd() * n)
  const reg = () => `a${imm(7)}`
  const flags = () => pick([0xdf, 0xcf, 0xd7, 0xd7, 0xc7, 0xc7, 0xd3, 0xd9, 0xc9, 0xdb, 0x57, 0x97, 0xd5, 0xc1, 0xd1, 0x01, 0xde, 0x47, 0x3df, imm(1024)])
  const leaf = (n: number) => `la t0, page${imm(2)}\nsrli t0, t0, 2\nori t0, t0, ${flags()}\nsw t0, ${4 * n}(s8)`.replace(/ori t0, t0, (\d+)/, (_, f) => `li t1, ${f}\nor t0, t0, t1`)
  const cases = Array.from({ length: CASES }, (_, k) => {
    const mode = pick([0, 0, 1, 1, 1, 3]), paged = rnd() < 0.85
    const status = () => (pick([0, 0x40000]) | pick([0, 0x80000]) | pick([0, 0, 0, 0x100000]) | pick([0, 0, 0x200000]) | pick([0, 0, 0, 0x400000]) | pick([0, 2]) | pick([0, 0x20]) | pick([0, 0x100]) | pick([0, 0x80]) | 0x2000) >>> 0
    const first = status(), pending = pick([0, 0, 0, 2, 0x20, 0x200]), protection = pick([0, 0, 0, 0, 0x18, 0x19, 0x1b])
    const place = (): string => pick([
      ...Array(8).fill(`li t2, ${SMALL + 4096 * imm(6) + pick([0, 4, 64, 128, 4088, 4092])}`),
      `la t2, page0 + ${8 * imm(8)}\nli t3, 0x3fffff\nand t2, t2, t3\nli t3, ${LARGE}\nor t2, t2, t3`, `li t2, ${NONE + 4 * imm(9)}`, `la t2, page1 + ${8 * imm(8)}`, `li t2, ${SMALL + 4096 * (6 + imm(1018))}`,
    ])
    const access = () => pick([`lw ${reg()}, 0(t2)`, `lbu ${reg()}, 3(t2)`, `lh ${reg()}, 2(t2)`, `sw ${reg()}, 0(t2)`, `sb ${reg()}, 1(t2)`, 'andi t2, t2, -8\nfld fa1, 0(t2)', 'andi t2, t2, -8\nfsd fa1, 0(t2)', ...(protection === 0x18 ? [] : [`amoadd.w ${reg()}, ${reg()}, (t2)`]), `lr.w ${reg()}, (t2)`, `lr.w a2, (t2)\nsc.w ${reg()}, ${reg()}, (t2)`])
    const use = () => `${place()}\n${access()}`
    const csr = () => pick(['sstatus', 'sie', 'sip', 'scounteren', 'sscratch', 'scause', 'medeleg', 'mideleg', 'mie', 'mip'])
    /** What only depends on the program. */
    const mask = (c: string, r: string) => (c === 'sstatus' ? `\nli t0, ${SSTATUS}\nand ${r}, ${r}, t0` : c === 'medeleg' ? `\nli t0, 0xb3ff\nand ${r}, ${r}, t0` : c === 'scounteren' ? `\nandi ${r}, ${r}, 7` : '')
    const free = mode && rnd() < 0.95 || rnd() < 0.1
    const plain = () => pick([
      use, use, use, use, () => `addi ${reg()}, ${reg()}, ${imm(2000)}`, () => pick(['rdcycle a3\nli a3, 0', 'rdtime a3\nli a3, 0', 'rdinstret a3\nli a3, 0']),
      ...(free ? [
        () => { const c = csr(), r = reg(); return `csrr ${r}, ${c}${mask(c, r)}` }, () => { const c = csr(), r = reg(); return `csrr ${r}, ${c}${mask(c, r)}` },
        () => `csrw ${pick(['sscratch', 'scause', 'stval', 'scounteren'])}, ${reg()}`, () => `${pick(['csrs', 'csrc'])} sscratch, ${reg()}`,
        // Handlers rely on satp only as far as code and data are at the same address in both cases.
        () => 'csrr a4, satp\nsrli a4, a4, 31', () => `csrw satp, ${pick(['s9', 's9', 'zero'])}`, () => pick(['sfence.vma', 'sfence.vma t2', 'sfence.vma zero, zero', 'sfence.vma t2, a0']),
        () => `li t0, ${pick([0x40000, 0x80000, 0xc0000, 0x100, 0x20])}\n${pick(['csrs', 'csrc'])} sstatus, t0`, () => `${leaf(imm(6))}\nsfence.vma\n${use()}`,
        () => `la t0, 7f\ncsrw sepc, t0\nli t0, 0x100\ncsrs sstatus, t0\nsret\n.balign 4\n7:`,
        ...(pending ? [] : [() => `csrci sstatus, 2\ncsrsi sie, 2\ncsrsi sip, 2\n${pick(['csrsi sstatus, 2', 'csrci sip, 2', 'csrr a1, sip'])}\nnop`]),
      ] : []),
      ...(mode === 3 ? [
        () => `li t0, 0x1800\ncsrc mstatus, t0\nli t0, ${0x20000 | pick([0, 0x800, 0x1800])}\ncsrs mstatus, t0\n${use()}\nli t0, 0x20000\ncsrc mstatus, t0`,
        () => `li t0, ${pending || pick([2, 0x20, 0x200, 0])}\ncsrs mip, t0\ncsrr ${reg()}, mip\ncsrc mip, t0`, () => `csrw medeleg, ${reg()}\ncsrr a5, medeleg\nli t0, 0xb3ff\nand a5, a5, t0\ncsrw medeleg, zero`,
        () => `li t0, ${imm(4) << 11}\ncsrw mstatus, t0\ncsrr a6, mstatus\nli t0, ${STATUS}\nand a6, a6, t0\nli t0, 0x2000\ncsrs mstatus, t0`,
      ] : []),
    ])()
    const end = () => pick([
      () => 'ecall', () => 'ecall', () => 'ebreak', () => '.word 0xffffffff', () => 'csrw mhartid, a0', () => (mode === 3 ? 'ecall' : 'mret'), () => 'csrr a0, mstatus', () => 'csrr a0, sstatus\necall', () => 'csrw satp, zero\necall',
      () => (mode === 0 || (mode === 1 && first & 0x200000) ? '.balign 8\nwfi' : 'ecall'), () => 'sfence.vma\necall',
      // Leaves supervisor mode.
      () => `la t0, 6f${paged ? ` + ${ALIAS}` : ''}\nli t1, 0x100\ncsrc sstatus, t1\ncsrw sepc, t0\nsret\n.balign 4\n6: ${pick(['ecall', 'csrr a0, sscratch', 'sret', 'sfence.vma', 'rdcycle a0\nli a0, 0', 'lw a0, page0'])}`.replace(/la t0, 6f \+ (\d+)/, 'la t0, 6f\nli t1, $1\nor t0, t0, t1'),
      // Runs code in the pages. At the end of a page, an instruction may go on in the next one.
      ...Array(4).fill(() => `li t2, ${SMALL + 4096 * imm(6) + (compressed ? pick([64, 4094, 4094]) : 64)}\n${pick(['jr t2', 'jalr a1, 0(t2)'])}`),
      () => `li t2, ${pick([NONE, 0x2cc00000])}\njr t2`, () => `la t2, page0 + 64\nli t3, 0x3fffff\nand t2, t2, t3\nli t3, ${LARGE}\nor t2, t2, t3\njr t2`,
    ])()
    return `
setup${k}:
        csrw satp, zero
        csrw mip, zero
        li t0, ${pick([0, -1, -1, imm(65536)])}
        csrw medeleg, t0
        li t0, ${pick([0, 0x222, 0x222, 0x20, 0x202])}
        csrw mideleg, t0
        li t0, ${pick([0, 1, 5, 7, 7])}
        csrw mcounteren, t0
        li t0, ${pick([0, 1, 5, 7, 7])}
        csrw scounteren, t0
        li t0, ${8 | pick([0, 0x222, 0x222, 2])}
        csrw mie, t0
        // one entry lets everybody use all memory. In some cases, the tables or a page are left out
        li t0, -1
        csrw pmpaddr1, t0
        la t0, ${pick(['page0', 'page1', 'small'])}
        srli t0, t0, 2
        ori t0, t0, 511
        csrw pmpaddr0, t0
        li t0, ${0x1f00 | protection}
        csrw pmpcfg0, t0
        // what is in the pages
        la t0, page0
        la t1, page1
        li t2, 0x00000073       // ecall
${[64].map((o) => `        sw t2, ${o}(t0)\n        sw t2, ${o}(t1)`).join('\n')}
        sw zero, 0(t0)
        sw zero, 0(t1)
        sw zero, 128(t0)
        sw zero, 128(t1)
        li t3, 4092
        add t0, t0, t3
        add t1, t1, t3
        li t2, 0x00730001       // c.nop, and the first half of ecall
        sw t2, 0(t0)
        sw t2, 0(t1)
${Array.from({ length: 6 }, (_, n) => leaf(n)).join('\n')}
        la t0, small
        srli t0, t0, 2
        ori t0, t0, ${pick([1, 1, 1, 1, 1, 1, 0x21, 0x11, 0x81, 0x41, 0])}
        sw t0, ${4 * (SMALL >>> 22)}(s7)
        la t0, page0
        srli t0, t0, 22
        slli t0, t0, 20
        li t1, ${pick([flags(), flags(), 0x4c7])}
        or t0, t0, t1
        sw t0, ${4 * (LARGE >>> 22)}(s7)
        csrw sscratch, zero
        csrw scause, zero
        csrw stval, zero
        csrw sepc, zero
        li s10, 0
        la t0, case${k}
${paged && !mode ? `        li t1, ${ALIAS}\n        or t0, t0, t1` : ''}
        csrw mepc, t0
        li t0, ${first | (mode << 11)}
        csrw mstatus, t0
        fmv.w.x fa1, zero
        li t0, ${pending}
        csrw mip, t0
${paged ? '        csrw satp, s9' : ''}
${Array.from({ length: 8 }, (_, r) => `        li a${r}, ${imm(2 ** 32)}`).join('\n')}
        mret
        .balign 4
case${k}:
${Array.from({ length: imm(6) }, plain).join('\n')}
${end()}
        ecall
        ebreak
        .balign 4`
  })
  return `${compressed ? '        .option rvc' : ''}
        .text
        .global _start
_start: li t0, 0x02004000
        li t1, -1
        sw t1, 0(t0)
        sw t1, 4(t0)
        la t0, handler
        csrw mtvec, t0
        la t0, supervisor
        csrw stvec, t0
        la s2, log
        la s7, root
        la s8, small
        li s11, 0x02000000
        // code, data and devices where they are, and the program once more for user mode
        la t0, _start
        jal same
        la t0, log
        jal same
        li t0, 0x02000000
        jal same
        li s9, 1
        slli s9, s9, 31
        srli t0, s7, 12
        or s9, s9, t0
        j setup0
same:   srli t1, t0, 22
        slli t2, t1, 20
        slli t1, t1, 2
        add t1, t1, s7
        ori t3, t2, 0xcf
        sw t3, 0(t1)
        ori t3, t2, 0xdf
        li t2, ${4 * (ALIAS >>> 22)}
        add t1, t1, t2
        sw t3, 0(t1)
        ret
        .balign 4
supervisor: li s10, 1
        csrr s4, scause
        sw s4, 40(s2)
        csrr s4, sepc
        sw s4, 44(s2)
        csrr s4, stval
        sw s4, 48(s2)
        csrr s4, sstatus
        li s5, ${SSTATUS}
        and s4, s4, s5
        sw s4, 52(s2)
        li s4, 1
        sw s4, 0(s11)
1:      j 1b
        .balign 4
handler: li s6, 0x20000         // loads and stores of the handler itself
        csrr s5, mstatus
        csrc mstatus, s6
        sw zero, 0(s11)
        li s6, ${STATUS}
        and s5, s5, s6
        sw s5, 12(s2)
        csrr s6, mcause
        sw s6, 0(s2)
        csrr s6, mepc
        sw s6, 4(s2)
        csrr s6, mtval
        sw s6, 8(s2)
        csrr s6, mie
        sw s6, 16(s2)
        csrr s6, mip
        andi s6, s6, 0x222
        sw s6, 20(s2)
        csrr s6, medeleg
        li s5, 0xb3ff
        and s6, s6, s5
        sw s6, 24(s2)
        csrr s6, mideleg
        andi s6, s6, 0x222
        sw s6, 28(s2)
        csrr s6, satp
        srli s6, s6, 31
        sw s6, 32(s2)
        sw s10, 36(s2)
${Array.from({ length: 8 }, (_, k) => `        sw a${k}, ${56 + 4 * k}(s2)`).join('\n')}
        csrw satp, zero
        li s5, 0
        la s3, page0
        jal sum
        la s3, page0 + 4032
        jal sum
        la s3, page1
        jal sum
        la s3, page1 + 4032
        jal sum
        sw s5, 88(s2)
        li s5, 0
        li s6, 6
        mv s3, s8
1:      lw s4, 0(s3)
        andi s4, s4, 0x3ff
        slli s0, s5, 5
        sub s5, s0, s5
        add s5, s5, s4
        addi s3, s3, 4
        addi s6, s6, -1
        bnez s6, 1b
        sw s5, 92(s2)
        addi s2, s2, ${4 * NAMES.length}
        la s6, count
        lw s4, 0(s6)
        addi s4, s4, 1
        sw s4, 0(s6)
        slli s4, s4, 2
        la s6, table
        add s6, s6, s4
        lw s6, 0(s6)
        jr s6
sum:    li s6, 16
1:      lw s4, 0(s3)
        slli s0, s5, 5
        sub s5, s0, s5
        add s5, s5, s4
        addi s3, s3, 4
        addi s6, s6, -1
        bnez s6, 1b
        ret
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
        .balign 4096
root:   .space 4096
small:  .space 4096
page0:  .space 4096
page1:  .space 4096
count:  .word 0
table:  .word ${Array.from({ length: CASES }, (_, k) => `setup${k}`).join(', ')}, done
log:    .space ${4 * NAMES.length * CASES}
`.replace(/ +\/\/.*/g, '')
}

/** Addresses of code and data, as offsets that are the same on both. */
const relative = (v: string, code: number, data: number, large: number): string => {
  const n = parseInt(v, 16)
  for (const [base, size, name] of [[code, 0x20000, 'code'], [data, 0x10000, 'data'], [code + ALIAS, 0x20000, 'user code'], [data + ALIAS, 0x10000, 'user data'], [large, 0x10000, 'large']] as const) if (n >= base && n < base + size) return `${name}+${n - base}`
  return v
}

/** Without compressed instructions, QEMU still takes one that begins like these for 16 bits long, and shows only those. */
const shorter = (name: string, sim: string, qemu: string): boolean => /^[ms]tval$/.test(name) && qemu === `0000${sim.slice(4)}` && (parseInt(sim, 16) & 3) !== 3

describe('RV32 supervisor mode against QEMU', () => {
  it.skipIf(!hasVirt).concurrent.each(Array.from({ length: Number(process.env.SEEDS ?? 16) }, (_, k) => k + 1 + Number(process.env.FIRST ?? 0)))('kernel %i', async (seed) => {
    const compressed = seed % 2 === 0
    const source = kernel(seed, compressed)
    if (process.env.DUMP) writeFileSync(`${process.env.DUMP}/s${seed}.s`, source)
    const { program, errors } = assemble(source)
    expect(errors.slice(0, 5).map((e) => `${e.message}: ${source.split('\n')[e.line - 1]}`)).toEqual([])
    const m = new Machine()
    m.load(program!)
    for (let k = 0; k < 1e6 && m.step(); k++);
    expect(m.stopped?.message, `at 0x${m.pc.toString(16)}, ${m.output.slice(0, 80)}`).toBe('Program exited.')
    const got = m.output.trim().split('\n'), want = (await runOnVirt(source, compressed)).trim().split('\n')
    const bad: string[] = []
    for (let k = 0; k < CASES; k++) {
      const diff = NAMES.flatMap((n, w) => { const [a, b] = [got, want].map((list) => list[k * NAMES.length + w] ?? ''); return a === b || shorter(n, a, b) || relative(a, CODE_BASE, RAM_BASE, LARGE) === relative(b, VIRT_CODE, VIRT_DATA, LARGE + 0x20000) ? [] : [`${n}: sim ${a}, qemu ${b}`] })
      if (diff.length) bad.push(`${source.split(`setup${k}:\n`)[1].split(`setup${k + 1}:`)[0]}\n  ${diff.join('\n  ')}`)
    }
    expect(bad.length ? `${bad.length} cases\n${bad.slice(0, Number(process.env.SHOW ?? 1)).join('\n----\n')}` : '').toBe('')
    expect([got.length, want.length]).toEqual([CASES * NAMES.length, CASES * NAMES.length])
    if (process.env.STATISTICS) {
      const ends: Record<string, number> = {}
      for (let k = 0; k < CASES; k++) { const [m0, marker, s0] = [0, 9, 10].map((w) => got[k * NAMES.length + w]), end = Number(marker) ? `s${s0}` : m0; ends[end] = (ends[end] ?? 0) + 1 }
      console.log(JSON.stringify(ends))
    }
  }, 60000)
})
