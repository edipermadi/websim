// Exceptions of ARMv7-M, compared with QEMU: random programs, then particular cases.
// Interrupts are raised by software only, since QEMU's SysTick runs on real time.
import { execFile, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/core/assembler'
import { CODE_BASE, Machine, STACK_TOP } from '../src/core/machine'

const hasQemu = spawnSync('qemu-system-arm', ['--version']).status === 0
const BOARDS: Record<string, [string, string]> = { m3: ['mps2-an385', '.cpu cortex-m3'], m4: ['mps2-an386', '.cpu cortex-m4\n.fpu fpv4-sp-d16'], m7: ['mps2-an500', '.cpu cortex-m7\n.fpu fpv5-d16'] }

/** Prints the words from 0x20000200 up to r8, one per line, and exits. */
const PRINT = `
finish: cpsid i
  ldr r4, =0x20000200
  ldr r7, =0x20000000
  movs r0, #10
  strb r0, [r7, #8]
  movs r0, #0
  strb r0, [r7, #9]
dump: cmp r4, r8
  beq quit
  ldr r5, [r4], #4
  movs r6, #0
2: ror r5, r5, #28
  and r1, r5, #15
  cmp r1, #10
  ite lo
  addlo r1, #48
  addhs r1, #87
  strb r1, [r7, r6]
  adds r6, #1
  cmp r6, #8
  bne 2b
  mov r1, r7
  movs r0, #4
  bkpt #0xab
  b dump
quit: movs r0, #0x18
  ldr r1, =0x20026
  bkpt #0xab
  .ltorg
`
const table = (handler: (n: number) => string) => `.align 8\nvectors: .word 0x20010000${Array.from({ length: 47 }, (_, k) => `, ${handler(k + 1)}`).join('')}\n`
const START = (cpu: string) => `${cpu}
  mov r0, #0
  msr apsr_nzcvq, r0
  ldr r8, =0x20000200
  ldr r0, =0xe000ed08
  ldr r1, =vectors
  str r1, [r0]
  ldr r0, =0xe000ed88
  mov r1, #0xf00000
  str r1, [r0]
  dsb
  isb
`

async function both(source: string, board: string): Promise<{ qemu: string[]; sim: string[]; end: string }> {
  const { program, errors } = assemble(source)
  expect(errors).toEqual([])
  const dir = mkdtempSync(join(tmpdir(), 'websim-'))
  const image = Buffer.alloc(CODE_BASE + program!.code.length)
  image.writeUInt32LE(STACK_TOP, 0)
  image.writeUInt32LE(CODE_BASE | 1, 4)
  image.set(program!.code, CODE_BASE)
  const file = join(dir, 'image.bin')
  writeFileSync(file, image)
  const m = new Machine()
  m.load(program!)
  for (let k = 0; k < 500000 && m.step(); k++);
  const q = await promisify(execFile)('qemu-system-arm', ['-M', board, '-kernel', file, '-display', 'none', '-monitor', 'none', '-serial', 'none', '-semihosting-config', 'enable=on,target=native'], { encoding: 'utf8', timeout: 20000, killSignal: 'SIGKILL' })
    .catch((e: Error & { stderr?: string }) => ({ stdout: '', stderr: `QEMU failed: ${(e.stderr ?? '').split('\n')[0]}; simulator: ${m.stopped?.message}` }))
  rmSync(dir, { recursive: true })
  return { qemu: (q.stderr + q.stdout).trim().split('\n'), sim: m.output.trim().split('\n'), end: m.stopped?.message ?? 'still running' }
}

// ---- random programs ------------------------------------------------------

const WORDS = 16
/** Every exception runs this. It records the machine state, then takes the next action from the list at r9. */
const HANDLER = `
.thumb_func
handler:
  mrs r0, ipsr
  mov r1, lr
  mrs r2, msp
  mrs r3, psp
  stmia r8!, {r0-r3}
  tst lr, #4
  ite eq
  moveq r12, r2
  movne r12, r3
  ldmia r12, {r0-r3}            @ the frame: r0-r3
  stmia r8!, {r0-r3}
  ldrd r1, r3, [r12, #24]       @ return address and xPSR
  mrs r0, ipsr
  cmp r0, #14                   @ when an interrupt arrives exactly is up to the CPU
  it hs
  movhs r1, #0
  stmia r8!, {r1, r3}
  ldr r0, =0xe000ed00
  ldr r1, [r0, #0x04]           @ ICSR
  ldr r2, [r0, #0x24]           @ SHCSR
  ldr r3, [r0, #0x28]           @ CFSR
  stmia r8!, {r1-r3}
  str r3, [r0, #0x28]
  ldr r1, [r0, #0x2c]           @ HFSR
  str r1, [r0, #0x2c]
  ldr r2, =0xe000e300
  ldr r2, [r2]                  @ IABR
  mrs r0, control
  stmia r8!, {r0-r2}
  cmp r3, #0                    @ step over the instruction that faulted
  ittt ne
  ldrne r0, [r12, #24]
  addne r0, #4
  strne r0, [r12, #24]
  push {r4, lr}
  ldrb r0, [r9], #1
  cmp r0, #9
  bhi 9f
  tbb [pc, r0]
1: .byte (10f-1b)/2, (11f-1b)/2, (12f-1b)/2, (13f-1b)/2, (14f-1b)/2, (15f-1b)/2, (16f-1b)/2, (17f-1b)/2, (18f-1b)/2, (19f-1b)/2
10: ldr r1, =0xe000ed04          @ pend PendSV
  mov r2, #0x10000000
  str r2, [r1]
  b 9f
11: ldr r1, =0xe000e200          @ pend three interrupts
  ldr r2, =0x00010203
  str r2, [r1]
  b 9f
12: ldr r1, =0xe000ef00
  movs r2, #5
  str r2, [r1]
  b 9f
13: bl safe
  svc #7
  b 9f
14: bl safe
  udf.w #1
  b 9f
15: bl safe
  ldr r1, =0x30000001
  ldrb.w r2, [r1]
  b 9f
16: movs r1, #0x60
  msr basepri, r1
  b 9f
17: movs r1, #0
  msr basepri, r1
  b 9f
18: cpsie i
  b 9f
19: FLOAT
9: dsb
  isb
  pop {r4, pc}
safe: mrs r1, ipsr               @ a fault in HardFault would lock up
  cmp r1, #3
  bne 1f
  pop {r4, pc}
1: bx lr
  .ltorg
`

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return (t ^ (t >>> 14)) >>> 0
  }
}

function randomProgram(seed: number, cpu: string): string {
  const next = rng(seed)
  const n = (k: number) => next() % k
  const fpu = cpu.includes('.fpu')
  const store = (address: string, value: number) => `ldr r0, =${address}\nldr r1, =${value >>> 0}\nstr r1, [r0]\ndsb\nisb`
  // STKALIGN stays on with an FPU: frames with floating-point registers are always aligned, but not in QEMU.
  const actions: (() => string)[] = [
    () => store('0xe000e200', next() & next()), () => store('0xe000e200', 1 << n(32)), () => store('0xe000ed04', 0x10000000), () => store('0xe000ed04', 0x04000000), () => store('0xe000ef00', n(32)),
    () => store(`0xe000e4${(4 * n(8)).toString(16).padStart(2, '0')}`, next() & 0xf0f0f0f0), () => store(`0xe000ed${['18', '1c', '20'][n(3)]}`, next() & 0xf0f0f0f0),
    () => store('0xe000ed0c', 0x05fa0000 | (n(8) << 8)), () => store('0xe000ed24', n(8) << 16), () => store('0xe000ed14', (fpu ? 0x200 : 0x200 * n(2)) + 8 * n(2) + 16 * n(2)), () => store('0xe000e180', next() & next() & next()),
    () => `svc #${n(256)}`, () => 'udf.w #3', () => `ldr r3, =${0x30000000 + 4 * n(9)}\nldr.w r2, [r3]`, 
    // Without the isb, QEMU saves an outdated r3 when the division faults.
    () => 'movs r2, #0\nmovs r1, #5\nisb\nudiv r3, r1, r2', () => 'ldr r3, =0x20000101\nldr.w r2, [r3]', () => 'ldr r3, =0x20000102\nldrd r1, r2, [r3]',
    () => `movs r0, #${n(16) * 16}\nmsr basepri, r0\nisb`, () => (n(3) ? 'cpsie i' : 'cpsid i'), () => `cpsid f\n${store('0xe000e200', 1 << n(32))}\ncpsie f\nisb`, () => `cmp r0, r1\nite eq\nsvceq #1\nsvcne #2`, () => 'cmp r2, r3\nitet ne\nmovne r1, #1\nmoveq r1, #2\nudfne.w #9',
    () => `movs r0, #${2 * n(2)}\nmsr control, r0\nisb`, () => `ldr r0, =${0x2000f000 + 4 * n(8)}\nmsr psp, r0`, () => `sub sp, #${4 * (1 + n(2))}`, ...(fpu ? [() => `vmov.f32 s${n(4)}, #${1 + n(8)}.0`, () => 'vmrs r1, fpscr', () => `ldr r0, =${(n(4) << 22) | n(32)}\nvmsr fpscr, r0`, () => 'vmov s5, r2\nvmov r3, s1'] : []),
  ]
  const body: string[] = []
  for (let k = 0; k < 90; k++) {
    body.push(actions[n(actions.length)](), `ldr r0, =${next()}\nldr r1, =${next()}\nldr r2, =${next()}\nldr r3, =${n(2)}\nmov lr, r2`)
    // Too many frames of padding would use up the stack.
    if (k % 10 === 9) body.push('movs r0, #0\nmsr control, r0\nisb\nldr r0, =0x20010000\nmov sp, r0\ncpsie f')
    if (k % 6 === 5) body.push('b 3f\n.ltorg\n3:')
  }
  const list = Array.from({ length: 4000 }, () => (n(100) < 35 ? n(10) : 200))
  return `${START(cpu)}
  ldr r0, =0x2000f000
  msr psp, r0
  ldr r0, =0xe000e100
  mvn r1, #0
  str r1, [r0]
  ldr r9, =list
  ${body.join('\n')}
  b finish
  .ltorg
${HANDLER.replace('FLOAT', fpu ? 'vmov.f32 s1, #3.0\n  vmrs r1, fpscr' : 'nop')}
${PRINT}
${table(() => 'handler')}
list: .byte ${list.join(', ')}
`
}

describe.skipIf(!hasQemu)('exceptions match QEMU', () => {
  const runs = Object.keys(BOARDS).flatMap((b) => Array.from({ length: 8 }, (_, k) => [b, k + 1] as const))
  it.concurrent.each(runs)('%s, random program %i', async (b, seed) => {
    const [board, cpu] = BOARDS[b]
    const { qemu, sim, end } = await both(randomProgram(seed, cpu), board)
    expect(end).toBe('Program exited (semihosting).')
    const rows = (x: string[]) => Array.from({ length: Math.ceil(x.length / WORDS) }, (_, k) => x.slice(k * WORDS, (k + 1) * WORDS).join(' '))
    const a = rows(sim), q = rows(qemu)
    expect(a.length).toBeGreaterThan(25)
    const at = q.findIndex((row, k) => row !== a[k])
    if (at >= 0 || a.length !== q.length) expect(`entry ${at} of ${a.length}\n${a.slice(Math.max(0, at - 2), at + 2).join('\n')}`).toBe(`entry ${at} of ${q.length}\n${q.slice(Math.max(0, at - 2), at + 2).join('\n')}`)
  }, 60000)

  // Each prints what the handlers and the main code recorded at r8.
  const RECORD = `
.thumb_func
handler:
  mrs r0, ipsr
  mov r1, lr
  tst lr, #4
  ite eq
  mrseq r2, msp
  mrsne r2, psp
  ldr r3, =0xe000ed28
  ldr r3, [r3]
  stmia r8!, {r0-r3}
  ldr r3, =0xe000ed28
  ldr r1, [r3]
  str r1, [r3]
  ldr r1, [r3, #4]
  str r1, [r3, #4]
  ldr r3, [r3, #0x10]
  stmia r8!, {r1, r3}
`
  const SKIP = '  ldr r1, [r2, #24]\n  adds r1, #4\n  str r1, [r2, #24]\n'
  const ENABLE = 'ldr r0, =0xe000ed24\nldr r1, =0x70000\nstr r1, [r0]\n'
  const cases: [string, string, string][] = [
    ['fault with an escalated supervisor call', 'movs r0, #1\nmsr primask, r0\nsvc #1\nmov r5, #9\nstmia r8!, {r5}\nb finish', '  bx lr'],
    ['branch to an address without bit 0', `${ENABLE}movs r0, #0\nldr r3, =there\nbx r3\nthere: nop\nb finish`, '  ldr r1, [r2, #28]\n  stmia r8!, {r1}\n  orr r1, #0x1000000\n  str r1, [r2, #28]\n  bx lr'],
    ['an invalid exception return', `${ENABLE}svc #1\nb finish`, '  mrs r0, ipsr\n  cmp r0, #11\n  itt eq\n  ldreq lr, =0xfffffff3\n  bxeq lr\n  ldr lr, =0xfffffff9\n  bx lr'],
    ['returning to a handler when none is left', `${ENABLE}svc #1\nb finish`, '  mrs r0, ipsr\n  cmp r0, #11\n  itt eq\n  ldreq lr, =0xfffffff1\n  bxeq lr\n  ldr lr, =0xfffffff9\n  bx lr'],
    ['no room on the process stack', `${ENABLE}ldr r0, =0x30000100\nmsr psp, r0\nmovs r0, #2\nmsr control, r0\nisb\nsvc #1`, '  mrs r0, ipsr\n  cmp r0, #11\n  it eq\n  beq finish\n  ldr r0, =0x2000f000\n  msr psp, r0\n  bx lr'],
    ['an unprivileged system access', `${ENABLE}movs r0, #1\nmsr control, r0\nisb\nmovs r5, #7\nmsr primask, r5\nmsr basepri, r5\nmrs r6, primask\nmrs r7, control\nmrs r4, msp\nstmia r8!, {r4, r6, r7}\nldr r3, =0xe000ed00\nldr.w r3, [r3]\nudf.w #1`, '  mrs r0, ipsr\n  cmp r0, #6\n  beq finish\n' + SKIP + '  bx lr'],
    ['execution in the peripheral region', `${ENABLE}ldr r3, =0x50000001\nblx r3\nb finish`, '  ldr r1, [r2, #20]\n  str r1, [r2, #24]\n  bx lr'],
    ['the interrupt registers', `ldr r4, =0xe000e100\nldr r1, =0x80010006\nstr r1, [r4]\nmovs r1, #2\nstr r1, [r4, #0x80]\nldr r1, [r4]\nldr r2, [r4, #0x80]\nstmia r8!, {r1, r2}\ncpsid i\nmvn r1, #0\nstr r1, [r4, #0x100]\nldr r1, =0xffff0000\nstr r1, [r4, #0x180]\nldr r1, [r4, #0x100]\nldr r2, =0xe000ed04\nldr r2, [r2]\nmovs r3, #0x50\nstrb r3, [r4, #0x303]\nldr r3, [r4, #0x300]\nldrb r5, [r4, #0x303]\nstmia r8!, {r1-r3, r5}\ncpsie i\nisb\nnop\nb finish`, '  bx lr'],
    ['a supervisor call in an IT block', 'movs r0, #0\nmovs r5, #0\ncmp r0, #0\nittee eq\nsvceq #1\nmoveq r5, #1\nmovne r5, #2\naddne r5, #8\nstmia r8!, {r5}\nb finish', '  ldr r1, [r2, #28]\n  stmia r8!, {r1}\n  cmp r0, #99\n  bx lr'],
  ]
  it.concurrent.each(cases)('%s', async (_name, main, handler) => {
    const { qemu, sim, end } = await both(`${START(BOARDS.m3[1])}\n${main}\n.ltorg\n${RECORD}${handler}\n.ltorg\n${PRINT}\n${table(() => 'handler')}`, 'mps2-an385')
    expect(end).toBe('Program exited (semihosting).')
    expect(sim.length).toBeGreaterThan(5)
    expect(sim).toEqual(qemu)
  }, 60000)
})
