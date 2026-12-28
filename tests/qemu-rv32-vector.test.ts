// Differential test: random instructions of the V extension run on this simulator and in QEMU, also with types and registers that do not go together.
// Skipped when QEMU or the GNU tools for RISC-V are not installed.
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/rv32/assembler'
import { Machine } from '../src/rv32/machine'
import { VECTOR_ISA } from '../src/rv32/vector-isa'
import { hasVirt, runOnVirt } from './rv32-virt'

const BLOCKS = 250
/** What each block prints: the cause and value of a trap, vl, vtype, vstart, a0, vcsr, fcsr, and sums over all registers and the memory. */
const WORDS = 10

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return (t ^ (t >>> 14)) >>> 0
  }
}

/** The same in each group, so that those with few instructions come up as often. */
const NAMES = [
  [...VECTOR_ISA.keys()].filter((op) => /^v[ls]/.test(op) && VECTOR_ISA.get(op)!.memory?.fields === 1),
  [...VECTOR_ISA.keys()].filter((op) => (VECTOR_ISA.get(op)!.memory?.fields ?? 1) > 1),
  ...['v(add|sub|rsub|and|or|xor)\\.', 'v(sll|srl|sra)\\.', 'v(min|max)', 'vmul', 'v(div|rem)', 'v(macc|nmsac|madd|nmsub)', 'v[sz]ext', 'v(id|mv)\\d?r?\\.', 'vms(eq|ne|l[te]u?|gtu?)', 'vm?(adc|sbc)|vmerge', '.*\\.mm', 'v(cpop|first|iota|ms[bio]f)', 'vred', 'vred', 'vslide', 'vrgather', 'vcompress', 'vw(add|sub)', 'vwmul', 'vwmacc', 'vwred', 'vn(srl|sra)', 'vnclip', 'vs(add|sub)', 'va(add|sub)', 'vsmul|vssr[la]\\.',
    'vfr?(add|sub)', 'vfr?(mul|div)', 'vf(min|max|sgnj)', 'vfn?m(acc|sac|add|sub)', 'vf(sqrt|rsqrt7|rec7|class)', 'vmf', 'vf(mv|merge|slide)', 'vfcvt', 'vfwcvt', 'vfncvt', 'vfw(add|sub|mul)', 'vfwn?m', 'vfred', 'vfwred'].map((p) => [...VECTOR_ISA.keys()].filter((op) => new RegExp(`^${p}`).test(op))),
]
const MEMORY = 4096
/** The end of it, which nothing may touch. */
const GUARD = 256

function block(next: () => number): string[] {
  const n = (k: number) => next() % k
  const pick = <T>(xs: readonly T[]) => xs[n(xs.length)]
  const list = pick([...NAMES, NAMES[0], NAMES[0], NAMES[1]]), op = pick(list), { operands, memory } = VECTOR_ISA.get(op)!
  const sew = pick([8, 16, 32, 64]), lmul = pick(['m1', 'm2', 'm4', 'm8', 'mf2', 'mf4', 'mf8', 'm1', 'm2'])
  const size = lmul.startsWith('mf') ? 1 : Number(lmul.slice(1))
  const indexed = memory?.how === 'index'
  /** Mostly registers that can start a group. */
  const v = () => { const k = n(32); return `v${n(7) ? k - (k % size) : k}` }
  const wide = (memory?.bits ?? 8) / 8
  const text = operands.flatMap((name) => {
    switch (name) {
      case 'v0': return ['v0']
      case 'vm': return n(3) ? [] : ['v0.t']
      case 'rd': return ['a0']
      case 'frs1': case 'frd': return ['fa0']
      case 'rs1': return [pick(['a1', 'a1', 'a1', 'zero'])]
      case '(rs1)': return ['(a2)']
      case 'rs2': return [pick(['a3', 'a3', 'zero'])]
      case 'imm': return [String(n(32) - 16)]
      case 'uimm': return [String(n(32))]
      default: return [indexed && name === 'vs2' ? `v${pick([16, 16, 16, 24, 20])}` : v()]
    }
  })
  // Mostly distances that stay within the vector.
  const near = /^v(slide(up|down)|rgather)\.vx/.test(op) && n(5) !== 0
  // The specification reserves v0 as a mask and a source at once. QEMU does it for stores, comparisons, carries and reductions.
  if (memory?.store && !indexed && text[0] === 'v0' && text.at(-1) === 'v0.t') text.pop()
  if (/^vm[sf]|^vm?adc|^vsbc|^vf?w?red/.test(op) && /^v0(\.t)?$/.test(text.at(-1)!)) for (const k of [1, 2]) if (text[k] === 'v0') text[k] = 'v8'
  // It also reserves registers that are read as two widths. QEMU does not notice that for widening sums, and for all but the first field of a store.
  const eight = (name: string) => Number(name.slice(1)) >> 3
  if (/^vf?wred/.test(op) && eight(text[1]) === eight(text[2])) text[2] = eight(text[1]) === 1 ? 'v16' : 'v8'
  if (memory?.store && indexed && memory.fields > 1) text[0] = `v${n(9)}`
  // Loads such as vle8ff.v should end early there, but in QEMU they trap unless another page begins.
  const guarded = memory && memory.how !== 'first' && !n(5)
  const special = [0, 1, 2, 7, 31, 32, 63, 127, 128, 255, 0x7fff, 0x8000, 0x7fffffff, 0x80000000, 0xffffffff]
  return [
    `addi t0, s1, ${16 * n(32)}`, 'call fill',
    // Offsets that fit: small multiples of 8.
    ...(indexed ? [`la t0, offsets${memory.bits}`, `vl8re8.v v16, (t0)`, `addi t0, t0, 64`, 'vl8re8.v v24, (t0)'] : []),
    `csrwi vcsr, ${n(8)}`,
    `li t0, ${n(40) ? n(5) << 5 : n(256)}`, 'csrw fcsr, t0', `${pick(['fld', 'flw', 'flh'])} fa0, ${8 * n(64)}(s1)`,
    `li a0, ${next()}`, `li a1, ${near ? n(20) : pick([next(), next(), pick(special)])}`, guarded ? `addi a2, s11, ${-8 * n(9)}` : `addi a2, s2, ${(indexed ? 0 : MEMORY / 2 - 64) + 8 * n(8)}`, `li a3, ${pick([0, wide, -wide, 8, -8, 2 * wide])}`,
    `li t0, ${pick([0, 1, 2, 3, 5, 8, 16, 100, 200, 0xffffffff])}`,
    pick([`vsetvli a4, t0, e${sew}, ${lmul}, ${pick(['ta', 'tu'])}, ${pick(['ma', 'mu'])}`, `vsetvli a4, t0, e${sew}, ${lmul}`, `vsetivli a4, ${n(32)}, e${sew}, ${lmul}`, `vsetvli a4, zero, e${sew}, ${lmul}`, `li t1, ${n(12) ? n(256) & ~4 : next()}\nvsetvl a4, t0, t1`]),
    ...(n(5) ? [] : ['vsetvli zero, zero, e8, m1, ta, ma'].filter(() => !n(4))),
    ...(n(6) ? [] : [`csrwi vstart, ${n(memory?.how === 'whole' ? 2 * memory.registers : 20)}`]),
    `${op} ${text.join(', ')}`, 'call report',
  ]
}

function build(seed: number): { source: string; blocks: string[] } {
  const next = rng(seed), blocks = Array.from({ length: BLOCKS }, () => block(next))
  const special = [0, 1, 2, 0xff, 0x80, 0x7f, 0xffff, 0x8000, 0x7fff, 0x7fffffff, 0x80000000, 0xffffffff, 0x00010001, 0xfffffffe]
  // The upper words of numbers near 1, special ones and very small ones, in all three formats.
  const real = [0x3f800000, 0x40490fdb, 0xbf800000, 0x3ff00000, 0xbff00000, 0x40300000, 0x3c003c00, 0xc2004248, 0x7f800000, 0xff800000, 0x7fc00000, 0x7ff00000, 0xfff80000, 0x7c007e00, 0xfc007c01, 0x00400000, 0x80000000, 0x47e00000, 0x38100000, 0x7f7fffff, 0x7feFffff, 0x04000200, 0x4f000000, 0x41e00000]
  const words = Array.from({ length: 256 }, () => { const k = next() % 6; return k > 3 ? (real[next() % real.length] ^ (next() >>> (9 + next() % 23))) >>> 0 : k === 0 ? special[next() % special.length] : k === 1 ? next() >>> (next() % 31) : next() })
  const offsets = (bits: number) => Array.from({ length: 1024 / bits * 2 }, () => 8 * (next() % 32)).join(', ')
  const source = `
_start: li    t0, 0x2200
        csrw  mstatus, t0
        la    t0, trap
        csrw  mtvec, t0
        la    sp, stack
        la    s1, pool
        la    s2, memory
        li    s0, 0x10000000
        li    s11, ${MEMORY - GUARD}
        add   s11, s11, s2
        srli  t0, s11, 2
        ori   t0, t0, ${GUARD / 8 - 1}
        csrw  pmpaddr0, t0
        li    t0, 0x98
        csrw  pmpcfg0, t0
        li    s6, 0
${blocks.map((b) => b.join('\n')).join('\n')}
        li    t0, 0x100000
        li    t1, 0x5555
        sw    t1, 0(t0)
1:      j     1b

fill:   vl8re8.v v0, (t0)
        addi  t0, t0, 128
        vl8re8.v v8, (t0)
        addi  t0, t0, 128
        vl8re8.v v16, (t0)
        addi  t0, t0, 128
        vl8re8.v v24, (t0)
        ret

report: mv    s8, ra
        mv    s9, a0
        csrr  s3, vl
        csrr  s4, vtype
        csrr  s5, vstart
        csrwi vstart, 0
        mv    a0, s6
        call  hex
        li    t0, 2
        beq   s6, t0, 1f
        beqz  s6, 1f
        sub   s7, s7, s2
1:      mv    a0, s7
        call  hex
        mv    a0, s3
        call  hex
        mv    a0, s4
        call  hex
        mv    a0, s5
        call  hex
        mv    a0, s9
        call  hex
        csrr  a0, vcsr
        call  hex
        csrr  a0, fcsr
        call  hex
        la    t0, saved
        vs8r.v v0, (t0)
        addi  t0, t0, 128
        vs8r.v v8, (t0)
        addi  t0, t0, 128
        vs8r.v v16, (t0)
        addi  t0, t0, 128
        vs8r.v v24, (t0)
        fsd   fa0, 128(t0)
        la    t0, saved
        li    t1, 520
        call  sum
        mv    t0, s2
        li    t1, ${MEMORY - GUARD}
        call  sum
        li    s6, 0
        li    s7, 0
        li    t3, 10
        sb    t3, 0(s0)
        jr    s8

sum:    mv    s10, ra
        add   t1, t0, t1
        li    a0, 0
1:      lw    t2, 0(t0)
        slli  t3, a0, 5
        sub   a0, t3, a0
        add   a0, a0, t2
        addi  t0, t0, 4
        bne   t0, t1, 1b
        call  hex
        jr    s10

hex:    li    t2, 8
1:      srli  t3, a0, 28
        slli  a0, a0, 4
        addi  t3, t3, 48
        li    t4, 58
        blt   t3, t4, 2f
        addi  t3, t3, 39
2:      sb    t3, 0(s0)
        addi  t2, t2, -1
        bnez  t2, 1b
        li    t3, 32
        sb    t3, 0(s0)
        ret

        .balign 4
trap:   csrr  s6, mcause
        csrr  s7, mtval
        csrr  t3, mepc
        addi  t3, t3, 4
        csrw  mepc, t3
        mret

        .data
        # QEMU itself fails if some loads cross from one page into another.
        .balign 4096
pool:   .word ${words.join(', ')}
offsets8: .byte ${offsets(8)}
offsets16: .half ${offsets(16)}
offsets32: .word ${offsets(32)}
offsets64: .word ${offsets(32)}
        .balign 16
saved:  .space 520
        .balign 4096
memory: .space ${MEMORY}
        .space 256
stack:
`
  return { source, blocks: blocks.map((b) => b.join('\n')) }
}

/** All 65536 values of the upper 16 bits of an element go through the instructions. It prints a sum and the flags for each 1024. */
const estimates = (sew: number) => `
_start: li    t0, 0x2200
        csrw  mstatus, t0
        li    s0, 0x10000000
        li    s1, 0                   # the upper bits
        li    s2, 65536
        li    s5, 0                   # the rounding mode
again:  li    s3, 0                   # the sum
        csrw  frm, s5
        csrwi fflags, 0
        addi  s5, s5, 1
        li    t0, 5
        bne   s5, t0, 1f
        li    s5, 0
1:      vsetvli t0, zero, e${sew}, m8, ta, ma
        vid.v v8
        vadd.vx v8, v8, s1
        li    t1, ${sew - 16}
        vsll.vx v8, v8, t1
        li    t1, ${sew === 16 ? 0 : 0x5a5a}
        vor.vx v8, v8, t1
        vmv.v.i v24, 0
${['vfrec7.v', 'vfrsqrt7.v', 'vfsqrt.v'].map((op) => `        ${op} v16, v8
        li    t1, 31
        vmul.vx v24, v24, t1
        vadd.vv v24, v24, v16`).join('\n')}
        vid.v v16
        vmadd.vv v24, v16, v24
        vmv.s.x v16, zero
        vredsum.vs v16, v24, v16
        vsetivli zero, ${Math.max(sew / 32, 1)}, e${Math.min(sew, 32)}, m1, ta, ma
        vmv.s.x v17, zero
        vredsum.vs v16, v16, v17
        vmv.x.s t1, v16
        slli  t2, s3, 5
        sub   s3, t2, s3
        add   s3, s3, t1
        vsetvli t0, zero, e${sew}, m8, ta, ma
        add   s1, s1, t0
        andi  t1, s1, 1023
        bnez  t1, 1b
        csrr  t0, fflags
        slli  s3, s3, 5
        or    a0, s3, t0
        li    t2, 8
2:      srli  t3, a0, 28
        slli  a0, a0, 4
        addi  t3, t3, 65
        sb    t3, 0(s0)
        addi  t2, t2, -1
        bnez  t2, 2b
        li    t3, 10
        sb    t3, 0(s0)
        bltu  s1, s2, again
        li    t0, 0x100000
        li    t1, 0x5555
        sw    t1, 0(t0)
3:      j     3b
`

describe.skipIf(!hasVirt)('RV32 vectors match QEMU', () => {
  it.concurrent.each([16, 32, 64])('estimates and roots for e%i', async (sew) => {
    const { program, errors } = assemble(estimates(sew))
    expect(errors).toEqual([])
    const m = new Machine()
    m.load(program!)
    while (m.step());
    expect(m.stopped?.message).toBe('Program exited.')
    expect(m.output.split('\n').length).toBe(65)
    expect(m.output).toBe(await runOnVirt(estimates(sew), false))
  }, 60000)
  it.concurrent.each(Array.from({ length: 16 }, (_, k) => k + 1))('random program %i', async (seed) => {
    const { source, blocks } = build(seed)
    const { program, errors } = assemble(source)
    expect(errors).toEqual([])
    const m = new Machine()
    m.load(program!)
    while (m.step());
    expect(m.stopped?.message).toBe('Program exited.')
    const got = m.output.trim().split('\n'), want = (await runOnVirt(source, false)).trim().split('\n')
    expect(want.length).toBe(BLOCKS)
    expect(want[0].trim().split(' ').length).toBe(WORDS)
    const bad = blocks.flatMap((b, k) => (want[k] === got[k] ? [] : [`${b}\n  qemu ${want[k]}\n  sim  ${got[k]}`]))
    // The memory stays different after the first.
    expect(`${bad.length} differences\n${bad.slice(0, 3).join('\n')}`).toBe('0 differences\n')
  }, 60000)
})
