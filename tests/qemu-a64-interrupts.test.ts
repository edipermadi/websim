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

const CASES = 50
/** Each case changes the interrupt controller, the timers and the serial port while interrupts are masked. Then it lets them in at one certain instruction, so that both sides take them at the same place.
 * The time itself differs, since QEMU uses a real clock. So each timer has either fired long ago or never will.
 * Left out is a controller with only the second group on, where QEMU still shows interrupts of the first. */
function kernel(seed: number): string {
  const rnd = random(seed)
  const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]
  const imm = (n: number) => Math.floor(rnd() * n)
  const log = 'str x0, [x20], #8'
  // x27 is the distributor, x28 the interface for the CPU, and x26 the serial port.
  const source = () => pick([0, 1, 2, 3, 7, 15, 27, 27, 30, 30, 33, 33, 40, 100, 287])
  const set = (base: number) => { const n = source(); return `ldr w0, =${(1 << (n % 32)) >>> 0}\nstr w0, [x27, #${base + 4 * (n >> 5)}]` }
  const op = (): string => pick([
    () => set(0x100), () => set(0x100), () => set(0x100), () => set(0x180), () => set(0x200), () => set(0x200), () => set(0x280), () => set(0x380),
    () => `mov w0, #${imm(256)}\nstrb w0, [x27, #${0x400 + source()}]`, () => `mov w0, #${16 * imm(16)}\nstrb w0, [x27, #${0x400 + source()}]`,
    () => `ldr w0, =${pick([0x02000000, 0x02000000, 0x00010000, 0x01000000, 0]) + imm(16)}\nstr w0, [x27, #0xf00]`, () => `ldr w0, =${0x02000000 + imm(4)}\nstr w0, [x27, #0xf00]`,
    () => `mov w0, #${pick([0xff, 0xff, 0xf0, 0x80, imm(256)])}\nstr w0, [x28, #4]`, () => `mov w0, #${imm(8)}\nstr w0, [x28, #8]`,
    () => `mov w0, #${pick([1, 1, 1, 3, 9, 0])}\nstr w0, [x28]`, () => `mov w0, #${pick([1, 1, 1, 3, 0])}\nstr w0, [x27]`,
    ...['v', 'p'].flatMap((t) => [() => `mov x0, #${pick([0, 1, 1, 1, 3])}\nmsr cnt${t}_ctl_el0, x0`, () => `mov x0, #${pick([0, 0, -1])}\nmsr cnt${t}_cval_el0, x0`, () => `mrs x0, cnt${t}_ctl_el0\n${log}`, () => `mrs x0, cnt${t}_cval_el0\n${log}`]),
    () => `mov w0, #${pick([0x20, 0x30, 0, 0x7ff])}\nstr w0, [x26, #0x38]`, () => `mov w0, #${pick([0x20, 0x10, 0x7ff])}\nstr w0, [x26, #0x44]`, () => "mov w0, #'a'\nstr w0, [x26]", () => `ldr w0, [x26, #${pick([0x38, 0x3c, 0x40])}]\n${log}`,
    () => `ldr w0, [x27, #${pick([0, 4, 0x80, 0x100, 0x104, 0x120, 0x180, 0x200, 0x204, 0x220, 0x280, 0x300, 0x304, 0x380, 0x400, 0x418, 0x420, 0x51c, 0x800, 0x820, 0xc00, 0xc04, 0xc08])}]\n${log}`,
    () => `${pick(['ldrb w0', 'ldrh w0'])}, [x27, #${pick([0x100, 0x102, 0x200, 0x302, 0x41a, 0x41e])}]\n${log}`,
    () => `ldr w0, [x28, #${pick([0, 4, 8, 0x14, 0x18])}]\n${log}`, () => `mrs x0, isr_el1\n${log}`, () => `ldr w0, [x28, #0xc]\nmov w24, w0\n${log}`, () => 'str w24, [x28, #0x10]',
    () => `mrs x0, cntfrq_el0\n${log}`, () => `mov x0, #${imm(1024)}\nmsr cntkctl_el1, x0\nmrs x0, cntkctl_el1\n${log}`,
  ])()
  const user = () => pick(['nop', 'mrs x0, cntfrq_el0', 'mrs x0, cntv_cval_el0', 'mrs x5, cntp_ctl_el0', 'msr cntv_ctl_el0, xzr', 'mrs x3, cntvct_el0\nmov x3, #0', 'mrs x3, cntpct_el0\nmov x3, #0', 'mrs x0, isr_el1', 'ldr x9, =0x08000100\nldr w0, [x9]', 'ldr x9, =0x08010004\nstr w0, [x9]', 'ldr x9, =0x08001000\nldr w0, [x9]', 'ldr x9, =0x08010000\nbr x9'])
  const allow = (k: number) => pick([
    () => 'msr daifclr, #3\nnop\nmsr daifset, #3', () => `msr daifclr, #${1 + imm(2)}\nnop\nmsr daifset, #3`, () => 'msr spsel, #0\nmsr daifclr, #3\nnop\nmsr daifset, #3\nmsr spsel, #1',
    () => 'mrs x0, isr_el1\ncbz x0, 1f\nwfi\n1: mrs x0, isr_el1\nstr x0, [x20], #8',
    () => `ldr x0, =user${k}\nmsr elr_el1, x0\nmov x0, #${pick([0, 0, 0x40, 0x80, 0xc0])}\nmsr spsr_el1, x0\nadr x23, 1f\neret\nuser${k}: ${user()}\nsvc #${k}\n1:`,
    // A timer that fires soon, with nothing else in the way.
    () => `msr cntp_ctl_el0, xzr\nldr w0, =0xffffffff\nstr w0, [x27, #0x180]\nmov w0, #0x8000000\nstr w0, [x27, #0x100]\nstr wzr, [x27, #0x418]\nmov w0, #0xff\nstr w0, [x28, #4]\nmov w0, #1\nstr w0, [x27]\nstr w0, [x28]\nstr w0, [x27, #0x380]\nmov w0, #0x8000000\nstr w0, [x27, #0x380]\n3: ldr w0, [x28, #0x14]\ncmp w0, #0xff\nb.eq 4f\nmov w0, #1\nstr w0, [x28, #0x10]\nb 3b\n4: mov x0, #${1 + imm(3000)}\nmsr cntv_tval_el0, x0\nmov x0, #1\nmsr cntv_ctl_el0, x0\n${pick(['wfi\n', ''])}2: mrs x0, cntv_ctl_el0\ntbz x0, #2, 2b\nmsr cntv_cval_el0, xzr\nmrs x0, isr_el1\nstr x0, [x20], #8\nmsr daifclr, #3\nnop\nmsr daifset, #3`,
  ])()
  const cases = Array.from({ length: CASES }, (_, k) => `
        ldr x0, =0xca5e${String(k).padStart(4, '0')}
        ${log}
        mov x25, #0             // how deep the handlers are
${Array.from({ length: 2 + imm(14) }, op).join('\n')}
${allow(k)}
9:      ldr w0, [x28, #0x14]    // finish all that is active
        cmp w0, #0xff
        b.eq 8f
        mov w0, #1
        str w0, [x28, #0x10]
        b 9b
8:      ldr w0, =0xffffffff
        str w0, [x27, #0x380]
        str w0, [x27, #0x384]
        str w0, [x27, #0x38c]
        str w0, [x27, #0x3a0]
        b case${k + 1}
        .ltorg
case${k + 1}:`)
  return `
_start: msr nzcv, xzr           // the start code leaves other flags
        mrs x19, vbar_el1
        ldr x0, =vectors
        msr vbar_el1, x0
        msr far_el1, xzr
        ldr x20, =log
        ldr x27, =0x08000000
        ldr x28, =0x08010000
        ldr x26, =0x09000000
        mov w24, #0
        mov w0, #1
        str w0, [x27]
        str w0, [x28]
        mov w0, #0xff
        str w0, [x28, #4]
        b case0
        .ltorg
case0:  ${cases.join('\n')}
        msr cntv_ctl_el0, xzr
        msr cntp_ctl_el0, xzr
        str wzr, [x28]
        msr vbar_el1, x19
        ldr x19, =log
1:      cmp x19, x20
        b.hs 2f
        ldr x0, [x19], #8
        svc #4
        mov x0, #'\\n'
        svc #1
        b 1b
2:      mov x0, #0
        mov x8, #93
        svc #0
        .ltorg
interrupted:
        str x21, [x20], #8
        mrs x0, elr_el1
        mrs x1, spsr_el1
        stp x0, x1, [sp, #-32]!
        stp x0, x1, [x20], #16
        mrs x0, esr_el1
        str x0, [x20], #8
        mov x1, sp
        mrs x0, daif
        stp x0, x1, [x20], #16
        ldr w0, [x28, #0x18]
        ${log}
        ldr w2, [x28, #0xc]
        str x2, [x20], #8
        str x2, [sp, #16]
        ldr w0, [x28, #0x14]
        ${log}
        cmp w2, #27
        b.ne 1f
        msr cntv_ctl_el0, xzr
1:      cmp w2, #30
        b.ne 1f
        msr cntp_ctl_el0, xzr
1:      cmp w2, #33
        b.ne 1f
        str wzr, [x26, #0x38]
1:      add x25, x25, #1
        cmp x25, #3
        b.hi 2f
        // Cause one more, and let the more important ones in.
        and w0, w20, #0x38
        lsr w0, w0, #3
        orr w0, w0, #0x02000000
        str w0, [x27, #0xf00]
        msr daifclr, #3
        nop
        msr daifset, #3
2:      ldr x2, [sp, #16]
        str w2, [x28, #0x10]
        ldp x0, x1, [sp], #32
        msr elr_el1, x0
        msr spsr_el1, x1
        eret
        .ltorg
service:
        str x21, [x20], #8
        mrs x0, esr_el1
        ${log}
        mrs x0, elr_el1
        ${log}
        mrs x0, spsr_el1
        ${log}
        mrs x0, far_el1
        ${log}
        msr elr_el1, x23
        mov x0, #0x3c5
        msr spsr_el1, x0
        eret
        .balign 2048
vectors:
${Array.from({ length: 16 }, (_, k) => `.balign 128\nmov x21, #${k}\nb ${k % 4 === 1 || k % 4 === 2 ? 'interrupted' : 'service'}`).join('\n')}
        .data
        .balign 8
        .xword printf           // so that the library is there in both
        .bss
        .balign 16
log:    .space 50000
`
}

describe('timers and interrupts against QEMU', () => {
  const hasTools = [['make', '--version'], ['qemu-system-aarch64', '--version'], ['aarch64-linux-gnu-as', '--version']].every(([t, a]) => spawnSync(t, [a]).status === 0)
  it.skipIf(!hasTools).concurrent.each(Array.from({ length: Number(process.env.SEEDS ?? 12) }, (_, k) => k + 1))('kernel %i', async (seed) => {
    const source = kernel(seed)
    const { program, errors } = assemble(source)
    expect(errors).toEqual([])
    const m = new Machine()
    m.load(program!)
    for (let k = 0; k < 1e6 && m.step(); k++);
    expect(m.stopped?.message).toBe('Program exited with code 0.')
    const dir = mkdtempSync(join(tmpdir(), 'websim-irq-'))
    let out = ''
    try {
      for (const [name, text] of Object.entries(await qemuProject(source, program!))) writeFileSync(join(dir, name), text)
      await new Promise<void>((done) => {
        const p = spawn('make', ['-s', 'run'], { cwd: dir, timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] })
        p.stdout.on('data', (d) => { out += d }); p.stderr.on('data', (d) => { out += d })
        p.on('close', () => done())
      })
    } finally { rmSync(dir, { recursive: true }) }
    const [got, want] = [m.output.split('\n'), out.split('\n')]
    const k = got.findIndex((line, n) => line !== want[n])
    if (k >= 0) {
      const from = got.slice(0, k + 1).findLastIndex((line) => /ca5e\d{4}$/.test(line))
      const n = Number(got[from]?.slice(-4))
      expect.fail(`line ${k}: sim ${got[k]}, qemu ${want[k]}\nsim:  ${got.slice(from, k + 14).join(' ')}\nqemu: ${want.slice(from, k + 14).join(' ')}\n${source.split(`=0xca5e${String(n).padStart(4, '0')}`)[1]?.split('\n9: ')[0]}`)
    }
    expect(got).toEqual(want)
    expect(got.length).toBeGreaterThan(CASES * 4)
  }, 60000)
})
