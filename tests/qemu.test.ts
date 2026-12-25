// Differential test: random instructions run on this simulator and on QEMU's Cortex-M3 (Thumb)
// and Cortex-A15 (ARM, with calls into Thumb code).
// Skipped when qemu-system-arm is not installed.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/core/assembler'
import { CODE_BASE, Machine, STACK_TOP } from '../src/core/machine'

const hasQemu = spawnSync('qemu-system-arm', ['--version']).status === 0
const BLOCKS = 700
const WORDS = 13

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return (t ^ (t >>> 14)) >>> 0
  }
}

function randomInstruction(next: () => number): string {
  const n = (k: number) => next() % k
  const pick = <T>(xs: T[]) => xs[n(xs.length)]
  // r6 always points at scratch memory and r5 is a small index, so they are only read here.
  const d = () => `r${n(5)}`
  const r = () => `r${n(6)}`
  const s = () => pick(['', 's'])
  const w = () => pick(['', '.w'])
  const imm = () => pick(['#0', '#1', '#255', `#${n(256)}`, '#0x80000000', '#0xff00ff00', '#0x3fc00', '#0xffffffff', `#${(1 << n(24)) * 129}`])
  const sh = () => pick(['', '', ', lsl #1', ', lsr #32', ', asr #32', ', rrx', `, lsl #${1 + n(31)}`, `, lsr #${1 + n(31)}`, `, asr #${1 + n(31)}`, `, ror #${1 + n(31)}`])
  const dp = () => pick(['and', 'orr', 'eor', 'bic', 'orn', 'adc', 'sbc', 'rsb', 'add', 'sub'])
  const cond = pick(['eq', 'ne', 'cs', 'cc', 'mi', 'pl', 'vs', 'vc', 'hi', 'ls', 'ge', 'lt', 'gt', 'le'])
  const inv: Record<string, string> = { eq: 'ne', cs: 'cc', mi: 'pl', vs: 'vc', hi: 'ls', ge: 'lt', gt: 'le' }
  const other = inv[cond] ?? Object.keys(inv).find((k) => inv[k] === cond)!
  const lsb = n(32)
  switch (n(22)) {
    case 0: case 1: return `${dp()}${s()} ${d()}, ${r()}, ${r()}${sh()}`
    case 2: case 3: return `${dp()}${s()} ${d()}, ${r()}, ${imm()}`
    case 4: { const x = d(); return `${pick(['ands', 'orrs', 'eors', 'bics', 'adcs', 'sbcs', 'adds', 'subs', 'muls'])} ${x}, ${x}, ${r()}` }
    case 5: return `${pick(['tst', 'teq', 'cmp', 'cmn'])} ${r()}, ${pick([imm(), r() + sh()])}`
    case 6: return `${pick(['mov', 'mvn'])}${s()} ${d()}, ${pick([imm(), r()])}`
    case 7: return `${pick(['lsl', 'lsr', 'asr', 'ror'])}${s()} ${d()}, ${r()}, ${pick([r(), `#${1 + n(31)}`])}`
    case 8: { const x = d(); return `${pick(['lsls', 'lsrs', 'asrs', 'rors'])} ${x}, ${x}, ${pick(['r5', r()])}` }
    case 9: return `${pick(['mla', 'mls'])} ${d()}, ${r()}, ${r()}, ${r()}`
    case 10: { const a = n(4); return `${pick(['umull', 'smull', 'umlal', 'smlal'])} r${a}, r${a + 1}, ${r()}, ${r()}` }
    case 11: return `${pick(['udiv', 'sdiv', 'mul'])} ${d()}, ${r()}, ${r()}`
    case 12: return `${pick(['sbfx', 'ubfx', 'bfi'])} ${d()}, ${r()}, #${lsb}, #${1 + n(32 - lsb)}`
    case 13: return pick([`bfc ${d()}, #${lsb}, #${1 + n(32 - lsb)}`, `ssat ${d()}, #${1 + n(32)}, ${r()}, asr #${1 + n(31)}`, `usat ${d()}, #${n(32)}, ${r()}`, `ssat ${d()}, #${1 + n(32)}, ${r()}, lsl #${n(32)}`])
    case 14: return `${pick(['sxtb', 'sxth', 'uxtb', 'uxth'])} ${d()}, ${r()}${pick(['', ', ror #8', ', ror #16', ', ror #24'])}`
    case 15: return `${pick(['clz', 'rbit', 'rev', 'rev16', 'revsh'])}${''} ${d()}, ${r()}`
    case 16: return `${pick(['ldr', 'ldrh', 'ldrb', 'ldrsh', 'ldrsb', 'str', 'strh', 'strb'])}${w()} ${d()}, ${pick([`[r6, #${n(9)}]`, '[r6, r5]', '[r6, r5, lsl #1]', `[r6, #-${n(5)}]`])}`
    case 17: return `${pick(['ldr', 'ldrsh', 'ldrb', 'str', 'strh'])} ${d()}, ${pick([`[r6, #${n(8)}]!`, `[r6, #-${1 + n(4)}]!`, `[r6], #${n(100)}`, `[r6], #-${1 + n(100)}`])}`
    case 18: return pick(['ldrd r0, r1, [r6, #-4]', 'strd r2, r3, [r6], #8', 'strd r0, r3, [r6, #4]!', 'ldm r6!, {r0-r2}', 'stm r6!, {r1, r3}', 'ldmdb r6!, {r1}'.replace('{r1}', '{r1, r2}'), 'stmdb r6, {r0, r4}', 'push {r0, r1}\npop {r2, r3}', 'ldrex r0, [r6]\nstrex r1, r2, [r6]', 'strex r1, r2, [r6]'])
    case 19: return `itte ${cond}\nadd${cond} r0, r0, r1\n${pick(['lsl', 'sub', 'eor'])}${cond} r1, r1, r2\nmov${other} r2, #7`
    case 20: return `b${cond} 1f\nadds r0, r1, r2\n1: ${pick(['adcs r3, r3, r4', 'mvns r1, r2', 'rsbs r0, r0, #0'])}`
    default: return `cmp ${r()}, ${r()}\nitet ${cond}\nadd${cond}s r0, r1, r2\n`.replace(/add(..)s/, 'adds$1') + `and${other} r1, r1, #15\nsubs${cond} r3, r3, #1`
  }
}

function randomArmInstruction(next: () => number): string {
  const n = (k: number) => next() % k
  const pick = <T>(xs: T[]) => xs[n(xs.length)]
  const d = () => `r${n(5)}`
  const r = () => `r${n(6)}`
  const s = () => pick(['', 's'])
  const c = () => pick(['', '', 'eq', 'ne', 'cs', 'cc', 'mi', 'pl', 'vs', 'vc', 'hi', 'ls', 'ge', 'lt', 'gt', 'le'])
  const imm = () => `#${pick([0, 1, n(256), n(256) * 16, n(256) * 0x1000, 0x80000000, 0xf000000f, 0xff000000, 0xffffffff])}`
  const k = () => 1 + n(31)
  const sh = () => pick(['', `, lsl #${k()}`, `, lsr #${k()}`, `, asr #${k()}`, `, ror #${k()}`, ', lsr #32', ', asr #32', ', rrx', `, lsl ${r()}`, `, lsr ${r()}`, `, asr ${r()}`, `, ror ${r()}`, ', ror r5'])
  const lsb = n(32)
  switch (n(20)) {
    case 0: case 1: case 2: return `${pick(['and', 'orr', 'eor', 'bic', 'adc', 'sbc', 'rsb', 'rsc', 'add', 'sub'])}${s()}${c()} ${d()}, ${r()}, ${r()}${sh()}`
    case 3: case 4: return `${pick(['and', 'orr', 'eor', 'bic', 'adc', 'sbc', 'rsb', 'rsc', 'add', 'sub'])}${s()}${c()} ${d()}, ${r()}, ${imm()}`.replace(/((?:orr|eor|rs[bc])\S* .*)#4294967295$/, '$1#255')
    case 5: return `${pick(['tst', 'teq'])}${c()} ${r()}, ${r()}${sh()}`
    case 6: return `${pick(['cmp', 'cmn'])}${c()} ${r()}, ${pick([imm(), r() + sh()])}`
    case 7: return `${pick(['mov', 'mvn'])}${s()}${c()} ${d()}, ${pick([imm(), r() + sh()])}`
    case 8: return `${pick(['mla', 'umlal', 'smlal', 'umull', 'smull'])}${s()}${c()} r${n(2)}, r${2 + n(2)}, ${r()}, ${r()}`
    case 9: return pick([`mul${s()}${c()} ${d()}, ${r()}, ${r()}`, `mls ${d()}, ${r()}, ${r()}, ${r()}`, `sdiv${c()} ${d()}, ${r()}, ${r()}`, `udiv ${d()}, ${r()}, ${r()}`])
    case 10: return `${pick(['sbfx', 'ubfx', 'bfi'])}${c()} ${d()}, ${r()}, #${lsb}, #${1 + n(32 - lsb)}`
    case 11: return pick([`bfc ${d()}, #${lsb}, #${1 + n(32 - lsb)}`, `ssat ${d()}, #${1 + n(32)}, ${r()}, asr #${1 + n(32)}`, `usat ${d()}, #${n(32)}, ${r()}, lsl #${n(32)}`])
    case 12: return `${pick(['sxtb', 'sxth', 'uxtb', 'uxth'])}${c()} ${d()}, ${r()}${pick(['', ', ror #8', ', ror #16', ', ror #24'])}`
    case 13: return `${pick(['clz', 'rbit', 'rev', 'rev16', 'revsh'])}${c()} ${d()}, ${r()}`
    case 14: return `${pick(['ldr', 'str'])}${c()} ${d()}, ${pick(['[r6]', '[r6, #4]', '[r6, #-4]!', '[r6], #4', '[r6, r5, lsl #2]', '[r6, -r5, lsl #2]!', '[r6], r5, lsl #2', '[r6], -r5, lsl #3'])}`
    case 15: return `${pick(['ldrb', 'strb', 'ldrsb'])}${c()} ${d()}, ${pick([`[r6, #${n(8)}]`, `[r6, #-${1 + n(4)}]!`, `[r6], #${n(9)}`, '[r6, r5]', '[r6, -r5]!', '[r6], -r5'])}`
    case 16: return `${pick(['ldrh', 'strh', 'ldrsh'])}${c()} ${d()}, ${pick([`[r6, #${2 * n(4)}]`, '[r6, #-2]!', '[r6], #6'])}`
    case 17: {
      const mode = pick(['ia', 'ib', 'da', 'db'])
      const w = pick(['', '!'])
      return pick([`ldm${mode} r6${w}, {r0, r2, r3}`, `stm${mode} r6${w}, {r1, r4}`, 'push {r0, r1}\npop {r2, r3}', 'ldrd r0, r1, [r6, #-4]', 'strd r2, r3, [r6], #8', 'mov r3, #4\nldrd r0, r1, [r6, r3]', 'ldrex r0, [r6]\nstrex r1, r2, [r6]', 'strex r1, r2, [r6]'])
    }
    case 18: return `b${c()} 1f\nadds r0, r1, r2\n1: ${pick(['adcs r3, r3, r4', 'add r0, pc, r1', 'sub r2, r2, pc'])}`
    default: return pick([
      'adr r3, 5f + 1\nbx r3\n.thumb\n5: adds r0, r1, r2\neors r1, r0\nbx pc\nnop\n.arm',
      'blx 5f\nb 6f\n.thumb\n5: adcs r0, r1\nbx lr\n.arm\n6:',
      'blx 5f\nb 6f\n.thumb\n5: push {r3, lr}\nblx 7f\nadds r0, r0, #1\npop {r3, pc}\n.arm\n7: sub r1, r1, r2, lsl r5\nbx lr\n6:',
      'add pc, pc, r5, lsl #2\nnop\nadd r0, r0, #1\nadd r0, r0, #2\nadd r0, r0, #4\nadd r0, r0, #8\nadd r0, r0, #16',
      'adr lr, 6f\nadr r3, 5f + 1\nmov pc, r3\n.thumb\n5: it cs\naddcs r0, r1\nbx lr\nnop\n.arm\n6:',
    ])
  }
}

function buildSource(seed: number, arm: boolean): { source: string; blocks: string[] } {
  const next = rng(seed)
  const special = [0, 1, 2, 31, 32, 33, 0x7fffffff, 0x80000000, 0xffffffff, 0xfffffffe, 0xff, 0x8000]
  const value = () => (next() % 3 === 0 ? special[next() % special.length] : next() >>> next() % 28)
  const lines = [...(arm ? ['.cpu cortex-a15', '.arm', 'ldr sp, =0x20010000'] : []), 'ldr r8, =0x20000100']
  const host = arm ? 'svc #0x123456' : 'bkpt #0xab'
  const blocks: string[] = []
  for (let b = 0; b < BLOCKS; b++) {
    const ins = arm ? randomArmInstruction(next) : randomInstruction(next)
    blocks.push(ins)
    for (let k = 0; k < 5; k++) lines.push(`ldr r${k}, =${value()}`)
    lines.push(`movs r5, #${next() % 5}`, 'ldr r6, =0x20000040', 'ldr r12, =0x89abcdef', 'str r12, [r6]', 'ldr r12, =0x71625344', 'str r12, [r6, #4]',
      `ldr r12, =${((next() % 32) << 27) >>> 0}`, 'clrex', 'msr apsr_nzcvq, r12', ins, 'mrs r12, apsr',
      // The A15 also reports its mode, which is supervisor in QEMU and user here.
      ...(arm ? ['and r12, r12, #0xf8000000'] : []),
      'stmia r8!, {r0-r6, r12}', 'ldr r6, =0x2000003c', 'ldmia r6, {r0-r4}', 'stmia r8!, {r0-r4}', 'b 9f', '.ltorg', '9:')
  }
  // Print the whole buffer as hex, one word per semihosting call.
  lines.push('ldr r4, =0x20000100', 'ldr r7, =0x20000000', 'movs r0, #10', 'strb r0, [r7, #8]', 'movs r0, #0', 'strb r0, [r7, #9]',
    'dump: ldr r5, [r4], #4', 'movs r6, #0', '2: ror r5, r5, #28', 'and r1, r5, #15', 'cmp r1, #10', 'ite lo', 'addlo r1, #48', 'addhs r1, #87', 'strb r1, [r7, r6]', 'adds r6, #1', 'cmp r6, #8', 'bne 2b',
    'mov r1, r7', 'movs r0, #4', host, 'cmp r4, r8', 'bne dump', 'movs r0, #0x18', 'ldr r1, =0x20026', host)
  return { source: lines.join('\n'), blocks }
}

const RUNS = ['Cortex-M3', 'Cortex-A15'].flatMap((core) => [1, 2, 3, 4, 5, 6].map((seed) => [core, seed] as const))

describe.skipIf(!hasQemu)('execution matches QEMU', () => {
  it.concurrent.each(RUNS)('%s, random program %i', async (core, seed) => {
    const arm = core === 'Cortex-A15'
    const { source, blocks } = buildSource(seed, arm)
    const { program, errors } = assemble(source)
    expect(errors).toEqual([])
    const dir = mkdtempSync(join(tmpdir(), 'websim-'))
    const image = Buffer.alloc(CODE_BASE + program!.code.length)
    image.writeUInt32LE(STACK_TOP, 0)
    image.writeUInt32LE(CODE_BASE | 1, 4)
    image.set(program!.code, CODE_BASE)
    writeFileSync(join(dir, 'image.bin'), image)
    const file = join(dir, 'image.bin')
    // The A15 runs on an empty board with flat RAM from address 0 and starts at 0x8000 in ARM state.
    const board = arm ? ['-M', 'none', '-cpu', 'cortex-a15', '-m', '600M', '-device', `loader,file=${file},addr=0,force-raw=on`, '-device', `loader,addr=${CODE_BASE},cpu-num=0`] : ['-M', 'mps2-an385', '-kernel', file]
    const q = spawnSync('qemu-system-arm', [...board, '-display', 'none', '-monitor', 'none', '-serial', 'none', '-semihosting-config', 'enable=on,target=native'], { encoding: 'utf8', timeout: 20000 })
    rmSync(dir, { recursive: true })
    const m = new Machine()
    m.load(program!)
    while (m.step());
    expect(m.stopped?.message).toBe('Program exited (semihosting).')
    const want = (q.stderr + q.stdout).trim().split('\n')
    const got = m.output.trim().split('\n')
    expect(want.length).toBe(BLOCKS * WORDS)
    const bad = blocks.flatMap((ins, b) => {
      const a = want.slice(b * WORDS, (b + 1) * WORDS).join(' ')
      const g = got.slice(b * WORDS, (b + 1) * WORDS).join(' ')
      return a === g ? [] : [`${ins}\n  qemu ${a}\n  sim  ${g}`]
    })
    expect(bad).toEqual([])
  }, 30000)
})
