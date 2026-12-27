import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/arm-v8/assembler'
import { Machine } from '../src/arm-v8/machine'
import { qemuProject } from '../src/arm-v8/qemu'

/** Random numbers that are the same in every run. */
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }

const CASES = 60
const WORDS = 18
/** Addresses at the edges of what is mapped, and far away. */
const PLACES = ['0', '8', '0x3ffff8', '0x3ffffc', '0x3fffff', '0x45fffc', '0x460000', '0x600000', '0x08ffffff', '0x09001000', '0x1ffffffc', '0x1fffffff', '0x2001fffc', '0x2001ffff', '0x20020000', '0x201ffffc', '0x20200000', '0x40200000', '0x7ffffff8', '0x80000000', '0x4000000000', '0x7ffffffff8', '0x8000000000', '0x1000000000000', '0xff00000020000000', '-8', '-1', '0x7ffffffffffffffc']

/** Each case runs some instructions at a random level and ends with an exception. The handler writes down all it can see, and goes on with the next case.
 * Left out is what QEMU 10 does not do: it ignores a misaligned sp, a misaligned stxr just fails, and for daifset at EL0 it exchanges two fields of esr_el1. */
function kernel(seed: number): string {
  const rnd = random(seed)
  const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]
  const reg = () => `x${Math.floor(rnd() * 8)}`
  const imm = (n: number) => Math.floor(rnd() * n)
  const cases: string[] = [], table: string[] = []
  for (let k = 0; k < CASES; k++) {
    const mode = pick([0, 0, 4, 5, 5])
    const plain = () => pick([
      () => `add ${reg()}, ${reg()}, #${imm(4096)}`, () => `subs ${reg()}, ${reg()}, ${reg()}`, () => `msr nzcv, ${reg()}`, () => `mrs ${reg()}, nzcv`, () => `msr tpidr_el0, ${reg()}`, () => `mrs ${reg()}, tpidr_el0`,
      () => `sub sp, sp, #${16 * imm(8)}`, () => `mov ${reg()}, sp`, () => `str ${reg()}, [sp, #-16]!`, () => `ldr ${reg()}, [sp], #16`,
      ...(mode ? [
        () => `msr daifset, #${imm(16)}`, () => `msr daifclr, #${imm(16)}`, () => `mrs ${reg()}, daif`, () => `msr daif, ${reg()}`, () => `msr spsel, #${imm(2)}`, () => `mrs ${reg()}, spsel`, () => `mrs ${reg()}, currentel`, () => `mrs ${reg()}, mpidr_el1`,
        () => { const [r, x] = [pick(['elr_el1', 'esr_el1', 'far_el1', 'tpidr_el1']), reg()]; return pick([`mrs ${x}, ${r}`, `msr ${r}, ${x}`]) },
        () => `msr spsel, #1\n${pick(['msr sp_el0, x9', `mrs ${reg()}, sp_el0`])}`,
      ] : []),
    ])()
    const end = () => pick([
      () => `svc #${imm(65536)}`, () => `brk #${imm(65536)}`, () => `udf #${imm(9)}`, () => 'hlt #1', () => '.word 0xffffffff',
      () => `ldr x9, =${pick(PLACES)}\n${pick(['ldr x0, [x9]', 'ldrb w1, [x9]', 'str x2, [x9]', 'strh w3, [x9]', 'ldp x4, x5, [x9]', 'stp x4, x5, [x9]', 'ldr q0, [x9]', 'str q1, [x9]', 'ldr x0, [x9], #8', 'str x0, [x9, #8]!', 'ldtr x1, [x9]'])}`,
      () => `ldr x9, =${pick(PLACES)}\n${pick(['br', 'blr'])} x9`,
      () => `ldr x9, =${pick(['0x400000', '0x400ffc', '0x420000'])}\n${pick(['str x0, [x9]', 'strb w0, [x9]', 'stp x0, x1, [x9]'])}`,
      () => `ldr x9, =buffer + ${1 + imm(7)}\n${pick(['ldxr x0, [x9]', 'ldar x2, [x9]', 'stlr x2, [x9]', 'ldaxr x3, [x9]'])}`,
      () => `ldr x9, =buffer\nstr xzr, [x9]\n${pick(['br x9', 'add x9, x9, #2\nbr x9'])}`,
      () => 'ldr x9, =0x09000000\nbr x9',
      () => `ldr x9, =0x09000018\n${mode ? pick(['ldtr w0, [x9]', 'sttr w0, [x9]']) : pick(['ldr w0, [x9]', 'str w0, [x9]'])}`,
      () => (mode ? 'msr spsel, #0\nmrs x0, sp_el0' : pick([`mrs ${reg()}, daif`, `msr daif, ${reg()}`, 'msr spsel, #1', 'mrs x0, currentel', 'mrs x0, spsr_el1', 'msr vbar_el1, x0', 'mrs x5, sp_el0', 'mrs x0, mpidr_el1', 'eret'])),
      // From EL1 to somewhere else first.
      () => (mode ? `ldr x9, =${pick(['0', '4', '5'])} + ${(imm(16) * 2 ** 28 + imm(16) * 64)}\nmsr spsr_el1, x9\nadr x9, 5f\nmsr elr_el1, x9\neret\n5: mov x3, sp\n${pick(['svc #7', 'brk #8', 'mov x9, #0\nldr x0, [x9]'])}` : 'svc #9'),
    ])()
    cases.push(`case${k}:`, ...Array.from({ length: imm(7) }, plain), end(), 'svc #99', '.ltorg')
    table.push(`.xword case${k}, ${mode + imm(16) * 2 ** 28 + imm(16) * 64}`)
  }
  return `
_start: mrs x25, vbar_el1
        ldr x0, =vectors
        msr vbar_el1, x0
        msr far_el1, xzr
        ldr x19, =table
        ldr x20, =log
next:   ldp x0, x1, [x19], #16
        cbz x0, done
        msr elr_el1, x0
        msr spsr_el1, x1
        ldr x9, =buffer + 512
        msr sp_el0, x9
        ldr x9, =buffer + 1024
        mov sp, x9
        ${Array.from({ length: 8 }, (_, k) => `ldr x${k}, =0x${Math.floor(rnd() * 2 ** 32).toString(16)}${k}`).join('\n')}
        eret
        .ltorg
common: mrs x22, esr_el1
        stp x21, x22, [x20], #16
        mrs x21, elr_el1
        mrs x22, spsr_el1
        stp x21, x22, [x20], #16
        mrs x21, far_el1
        mrs x22, sp_el0
        stp x21, x22, [x20], #16
        mov x21, sp
        mrs x22, daif
        stp x21, x22, [x20], #16
        mrs x21, spsel
        mrs x22, tpidr_el1
        stp x21, x22, [x20], #16
        stp x0, x1, [x20], #16
        stp x2, x3, [x20], #16
        stp x4, x5, [x20], #16
        stp x6, x7, [x20], #16
        b next
done:   msr vbar_el1, x25
        ldr x19, =log
1:      cmp x19, x20
        b.hs 2f
        ldr x0, [x19], #8
        svc #4
        mov x0, #'\\n'
        svc #1
        b 1b
2:      mrs x0, spsr_el1
        svc #4
        mrs x0, esr_el1
        svc #4
        mov x0, #0
        mov x8, #93
        svc #0
        .ltorg
        .balign 2048
vectors:
${Array.from({ length: 16 }, (_, k) => `.balign 128\nmov x21, #${k}\nb common`).join('\n')}
${cases.join('\n')}
        .data
        .balign 8
        .xword printf           // so that the library is there in both
table:  ${table.join('\n')}
        .xword 0, 0
        .bss
        .balign 16
buffer: .space 1024
log:    .space ${8 * WORDS * CASES}
`
}

const NAMES = 'entry esr elr spsr far sp_el0 sp daif spsel tpidr x0 x1 x2 x3 x4 x5 x6 x7'.split(' ')
describe('EL0 and EL1 against QEMU', () => {
  const hasTools = [['make', '--version'], ['qemu-system-aarch64', '--version'], ['aarch64-linux-gnu-as', '--version']].every(([t, a]) => spawnSync(t, [a]).status === 0)
  it.skipIf(!hasTools).concurrent.each(Array.from({ length: 12 }, (_, k) => k + 1))('kernel %i', async (seed) => {
    const source = kernel(seed)
    const { program, errors } = assemble(source)
    expect(errors).toEqual([])
    const m = new Machine()
    m.load(program!)
    for (let k = 0; k < 1e6 && m.step(); k++);
    expect(m.stopped?.message).toBe('Program exited with code 0.')
    const dir = mkdtempSync(join(tmpdir(), 'websim-el1-'))
    let out = ''
    try {
      for (const [name, text] of Object.entries(await qemuProject(source, program!))) writeFileSync(join(dir, name), text)
      await new Promise<void>((done) => {
        const p = spawn('make', ['-s', 'run'], { cwd: dir, timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] })
        p.stdout.on('data', (d) => { out += d }); p.stderr.on('data', (d) => { out += d })
        p.on('close', () => done())
      })
    } finally { rmSync(dir, { recursive: true }) }
    const lines = source.split('\n')
    const [got, want] = [m.output.split('\n'), out.split('\n')]
    const bad: string[] = []
    for (let k = 0; k < CASES; k++) {
      const diff = NAMES.flatMap((n, w) => { const [a, b] = [got[k * WORDS + w], want[k * WORDS + w]]; return a === b ? [] : [`${n}: sim ${a}, qemu ${b}`] })
      const start = lines.indexOf(`case${k}:`)
      if (diff.length) bad.push(`${lines.slice(start, lines.indexOf('svc #99', start)).join('; ')}\n   ${diff.join('\n   ')}`)
    }
    expect(bad.join('\n')).toBe('')
    expect(got).toEqual(want)
    expect(got.length).toBe(CASES * WORDS + 1)
  }, 60000)
})
