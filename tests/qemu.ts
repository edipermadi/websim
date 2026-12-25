// Shared by the qemu-*.test.ts files. Differential test: random instructions run on this simulator and on QEMU's Cortex-M3 (Thumb)
// and Cortex-A15 (ARM, with calls into Thumb code). Floating point is compared with the M4, M7 and A15,
// including every rounding mode, NaNs, denormals and the exception flags in FPSCR.
// Skipped when qemu-system-arm is not installed.
import { execFile, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import dspFixtures from './fixtures/encodings-dsp-arm.json'
import neonFixtures from './fixtures/encodings-neon-arm.json'
import { assemble } from '../src/core/assembler'
import { CODE_BASE, Machine, STACK_TOP } from '../src/core/machine'

const hasQemu = spawnSync('qemu-system-arm', ['--version']).status === 0
/** NEON blocks also dump all of d0-d7 and the scratch memory, so fewer of them fit in RAM. */
const blocksFor = (fp: string) => (fp === 'neon' ? 400 : 700)
const wordsFor = (fp: string) => (fp === 'neon' ? 38 : 13)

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

/** One of the DSP encoding fixtures with its registers replaced, followed by SEL half of the time to use the GE flags. */
function randomDspInstruction(next: () => number, index: number, arm: boolean): string {
  const n = (k: number) => next() % k
  const pick = <T>(xs: T[]) => xs[n(xs.length)]
  for (;; index++) {
    const ins = dspFixtures[index % dspFixtures.length][0]
    // Conditions, sp and Thumb snippets are covered by the encoding tests.
    if (/;|\bsp\b|^msr .*#/.test(ins) || /^(smlad|smlaltt|pkhbt|sel|uadd8|uxtab16|strexd|swp)(ge|lt|ne|eq|hi)\b/.test(ins)) continue
    if (/^(ldrexd|strexd|swpb?) /.test(ins)) {
      if (!arm) continue
      if (ins.startsWith('swp')) return `${ins.split(' ')[0]} r${n(5)}, r${n(5)}, [r6]`
      if (ins.startsWith('l')) return pick(['ldrexd r0, r1, [r6]', 'ldrexd r2, r3, [r6]'])
      return pick(['ldrexd r0, r1, [r6]\nstrexd r4, r2, r3, [r6]', 'strexd r4, r2, r3, [r6]'])
    }
    const used: number[] = []
    const long = /^(smlal|smlsld|umaal)/.test(ins)
    const res = ins.replace(/\br\d+/g, () => {
      let r = n(5)
      while (long && used.length === 1 && r === used[0]) r = n(5)
      used.push(r)
      return `r${r}`
    })
    return n(2) ? res : `${res}\nsel r4, r0, r1`
  }
}

/** Big-endian data accesses of every kind, the unprivileged halfword loads, and the CP15 registers open to user code. */
function randomOtherInstruction(next: () => number): string {
  const n = (k: number) => next() % k
  const pick = <T>(xs: T[]) => xs[n(xs.length)]
  const bits = pick([8, 16, 32])
  const count = 1 + n(4)
  const lane = n(64 / bits)
  const regs = (suffix: string) => Array.from({ length: count }, (_, k) => `d${k}${suffix}`).join(', ')
  /** Fills d0-d3 from core registers, or moves two of them back. */
  const fill = 'vmov d0, r0, r1\nvmov d1, r2, r3\nvmov d2, r1, r4\nvmov d3, r3, r0\n'
  const show = '\nveor d0, d0, d2\nveor d1, d1, d3\nvmov r0, r1, d0\nvmov r2, r3, d1'
  const access = () => pick([
    // Aligned, because QEMU runs without an MMU, where unaligned accesses fault.
    `${pick(['ldr', 'str'])} r${n(5)}, [r6, #${4 * n(2)}]`, `${pick(['ldrh', 'ldrsh', 'strh'])} r${n(5)}, [r6, #${2 * n(4)}]`, `${pick(['ldrb', 'strb'])} r${n(5)}, [r6, #${n(8)}]`,
    `${pick(['ldrd', 'strd'])} r${pick([0, 2])}, [r6]`, 'ldmia r6!, {r0, r3}', 'stmdb r6, {r1, r2, r4}', 'ldr r0, =0x12345678', 'mrs r0, apsr\nand r0, r0, #0x220',
    'ldrex r0, [r6]\nstrex r1, r2, [r6]', 'ldrexh r0, [r6]\nstrexh r1, r2, [r6]', 'ldrexd r0, r1, [r6]\nstrexd r4, r2, r3, [r6]', `${pick(['swp', 'swpb'])} r0, r1, [r6]`,
    `${fill}vldr ${pick(['s1', 'd0', 'd1'])}, [r6]${show}`, `${fill}${pick(['vstr d1, [r6]', 'vstr s3, [r6, #4]', 'vstmia r6, {d2}', 'vstmia r6, {s2-s3}'])}`, `${fill}vldmia r6!, ${pick(['{d0}', '{s0-s1}'])}${show}`,
    `${fill}vld${count}.${bits} {${regs(pick(['', '[]', `[${lane}]`]))}}, [r6]${pick(['', '!'])}${show}`, `${fill}vst1.${pick([8, 16, 32, 64])} {d1}, [r6]`, `${fill}vld1.64 {d0-d1}, [r6]${show}`,
    `${fill}vst${count}.${bits} {${regs(`[${lane}]`)}}, [r6]`,
  ])
  switch (n(8)) {
    case 0: return `${pick(['ldrht', 'strht', 'ldrsbt', 'ldrsht'])} r${n(5)}, [r6]${pick(['', ', #2', ', #-4', ', r5', ', -r5'])}`
    case 3: return `${fill}fldmiax r6${pick(['', '!'])}, {d0}${show}\nldr r6, =0x20000060\n${pick(['fstmiax r6, {d2-d3}', 'fstmiax r6!, {d1}', 'fstmdbx r6!, {d1-d2}', 'fldmdbx r6!, {d1}'])}\nldrd r0, r1, [r6]`
    case 4: return pick(['mov r4, sp\nmov sp, r0\nvmov s0, s1, sp, r1\nvmov r2, r3, d0\nvmov s3, r1\nvmov sp, s3\nmov r0, sp\nmov sp, r4\nmov r4, #0', 'vldmia pc, {s0-s1}\nvmov r0, r1, d0'])
    case 1: return pick(['mcr p15, 0, r0, c13, c0, 2\nmov r0, #0\nmrc p15, 0, r1, c13, c0, 2', 'mrc p15, 0, r3, c13, c0, 2', 'mcr p15, 0, r2, c13, c0, 2\nmrc p15, 0, apsr_nzcv, c13, c0, 2', 'mcr p15, 0, r0, c7, c10, 5', 'mcr p15, 0, r0, c7, c5, 4', 'mcr p15, 0, r0, c7, c10, 4'])
    case 2: return pick(['pldw [r6]', 'dbg #3', 'dmb ish', 'adr r3, 5f + 1\nbxj r3\n.thumb\n5: adds r0, r1, r2\nnop\nbx pc\nnop\n.arm', `adr r3, 5f + 1\nbx r3\n.thumb\n5: setend be\nldr r0, [r6]\nstrh r1, [r6, #2]\nsetend le\nadr r3, 6f\nbxj r3\n.align 2\n.arm\n6:`])
    default: return `setend be\n${access()}\nsetend le`
  }
}

/** Code that switches the FPU on under QEMU, which the simulator does at reset, then jumps to 0x8000. */
const ENABLE_FPU = {
  // CPACR |= 0xf00000 through the System Control Space
  m: '4ef68850cef20000016841f470010160bff34f8fbff36f8f48f201000047',
  // CPACR through cp15, then FPEXC.EN
  a: '500f11ee0f0680e3500f01ee6ff07ff50101a0e3100ae8ee0209a0e310ff2fe1',
}

function randomFloatInstruction(next: () => number, double: boolean, thumb: boolean): string {
  const fpv5 = double && thumb
  const n = (k: number) => next() % k
  const pick = <T>(xs: T[]) => xs[n(xs.length)]
  const wide = double && n(2) === 0
  const t = wide ? 'f64' : 'f32'
  const r = () => (wide ? `d${n(3)}` : `s${n(6)}`)
  const s = () => `s${n(6)}`
  const x = r()
  switch (n(fpv5 ? 18 : 14)) {
    case 12: case 13: {
      const half = pick(['vcvtb', 'vcvtt'])
      return wide && fpv5 ? pick([`${half}.f16.f64 ${s()}, ${r()}`, `${half}.f64.f16 ${r()}, ${s()}`]) : pick([`${half}.f16.f32 ${s()}, ${s()}`, `${half}.f32.f16 ${s()}, ${s()}`])
    }
    case 14: return `${pick(['vmaxnm', 'vminnm'])}.${t} ${r()}, ${r()}, ${r()}`
    case 15: return `vrint${pick(['a', 'n', 'p', 'm', 'r', 'x', 'z'])}.${t} ${r()}, ${r()}`
    case 16: return `vcvt${pick(['a', 'n', 'p', 'm'])}.${pick(['s32', 'u32'])}.${t} ${s()}, ${r()}`
    case 17: return `vcmp.${t} ${r()}, ${r()}\nvmrs apsr_nzcv, fpscr\nvsel${pick(['eq', 'vs', 'ge', 'gt'])}.${t} ${r()}, ${r()}, ${r()}`
    case 0: case 1: case 2: return `${pick(['vadd', 'vsub', 'vmul', 'vdiv', 'vnmul'])}.${t} ${r()}, ${r()}, ${r()}`
    case 3: return `${pick(['vmla', 'vmls', 'vnmla', 'vnmls'])}.${t} ${r()}, ${r()}, ${r()}`
    case 4: case 5: return `${pick(['vfma', 'vfms', 'vfnma', 'vfnms'])}.${t} ${r()}, ${r()}, ${r()}`
    case 6: return `${pick(['vsqrt', 'vsqrt', 'vabs', 'vneg', 'vmov'])}.${t} ${r()}, ${r()}`
    case 7: return `${pick(['vcmp', 'vcmpe'])}.${t} ${r()}, ${pick([r(), '#0.0'])}\nvmrs apsr_nzcv, fpscr\n${thumb ? 'ite gt\n' : ''}movgt r3, #1\nmovle r3, #0`
    case 8: return pick([`vcvt.${pick(['s32', 'u32'])}.${t} ${s()}, ${r()}`, `vcvtr.${pick(['s32', 'u32'])}.${t} ${s()}, ${r()}`, `vcvt.${t}.${pick(['s32', 'u32'])} ${r()}, ${s()}`])
    case 9: {
      const f = pick(['s16', 'u16', 's32', 'u32'])
      return `vcvt.${pick([`${f}.${t}`, `${t}.${f}`])} ${x}, ${x}, #${1 + n(f.endsWith('16') ? 16 : 32)}`
    }
    case 10: return double ? pick([`vcvt.f32.f64 ${s()}, d${n(3)}`, `vcvt.f64.f32 d${n(3)}, ${s()}`]) : 'vadd.f32 s0, s1, s2\nvmla.f32 s3, s0, s1'
    default: return pick(['vpush {s0-s3}\nvpop {s1-s4}', 'vmov s1, s2, r0, r1', 'vmov r0, r1, d1', 'vmov.32 d1[1], r2', 'vstr d0, [r6]\nvldr s4, [r6, #4]', 'vldmia r6!, {s1, s2}', 'vstmia r6, {s0-s1}', `vmov.${t} ${r()}, #${pick(['1.0', '-0.125', '31.0'])}`])
  }
}

/** Edges of the single and half-precision ranges: huge, tiny, denormal, infinite and NaN. */
const EXTREMES = [0, 1, 0x7fffff, 0x800000, 0x800001, 0x7e7fffff, 0x7e800000, 0x7effffff, 0x7f000000, 0x7f7fffff, 0x7f800000, 0x7f800001, 0x7fc00000, 0x3f800000, 0x40000000, 0x477fefff, 0x477ff000, 0x33000000, 0x33000001, 0x387fc000, 0x38800000,
  0x7c000001, 0x7c017e01, 0x03ff0400, 0x7bfffbff, 0x4f000000, 0x4effffff, 0x4f800000]

/** One of the encoding fixtures with its registers replaced, limited to d0-d7 and scratch memory at r6. */
function randomNeonInstruction(next: () => number, index: number): string {
  const n = (k: number) => next() % k
  // Goes through the fixtures in order, so that the seeds together cover all of them.
  for (;; index++) {
    let ins = neonFixtures[index % neonFixtures.length][0]
    if (/vpush|vpop|vldmia/.test(ins)) continue
    if (/^v(ld|st)/.test(ins)) {
      // Keep the list shape but move it into range.
      const list = /^(\S+) \{(.*)\}(.*)$/.exec(ins)!
      const regs = [...list[2].matchAll(/([dq])(\d+)/g)].map((m) => Number(m[2]) * (m[1] === 'q' ? 2 : 1))
      const shift = Math.min(...regs)
      const body = list[2].replace(/([dq])(\d+)/g, (_m, c, r) => (c === 'q' ? `q${Number(r) - (shift >> 1)}` : `d${Number(r) - shift}`))
      return `${list[1]} {${body}}${list[3].replace(/\[(r0|sp)/, '[r6').replace(/, r\d+$/, ', r3')}`
    }
    if (/\{/.test(ins)) {
      const size = 1 + n(4)
      const first = n(9 - size)
      return `${ins.split(' ')[0]} d${n(8)}, {d${first}-d${first + size - 1}}, d${n(8)}`
    }
    const permutes = /^v(swp|trn|uzp|zip)/.test(ins)
    ins = ins.replace(/\b([dq])\d+/g, (_m, c) => `${c}${n(c === 'q' ? 4 : 8)}`).replace(/\br\d+/g, () => `r${n(4)}`)
    const [a, b] = ins.split(' ').slice(1)
    // A register permuted with itself is unpredictable.
    if (!permutes || a.replace(',', '') !== b) return ins
  }
}

/** Bit patterns weighted towards the values where floating-point units differ. */
function randomFloat(next: () => number): number {
  const special = [0, 0x80000000, 1, 0x80000001, 0x007fffff, 0x00800000, 0x00800001, 0x3f800000, 0xbf800000, 0x3f800001, 0x3f7fffff, 0x7f7fffff, 0xff7fffff, 0x7f800000, 0xff800000,
    0x7fc00000, 0xffc12345, 0x7f800001, 0xffa00000, 0x4b000001, 0x4effffff, 0x4f000000, 0xcf000000, 0x4f800000, 0x3f000000, 0x40200000,
    // High words of interesting doubles
    0x3ff00000, 0x7ff00000, 0xfff80000, 0x7ff00001, 0x00100000, 0x000fffff, 0x7fefffff, 0x41dfffff, 0x41efffff, 0x47efffff, 0x380fffff, 0x36a00000]
  switch (next() % 4) {
    case 0: return special[next() % special.length]
    case 1: return next()
    case 2: return (((next() % 2) << 31) | ((117 + (next() % 24)) << 23) | (next() & 0x7fffff)) >>> 0
    default: return (((next() % 2) << 31) | ((1015 + (next() % 24)) << 20) | (next() & 0xfffff)) >>> 0
  }
}

function buildSource(seed: number, arm: boolean, fp: '' | 'sp' | 'dp' | 'neon', dsp: boolean, other: boolean): { source: string; blocks: string[] } {
  const next = rng(seed)
  const special = [0, 1, 2, 31, 32, 33, 0x7fffffff, 0x80000000, 0xffffffff, 0xfffffffe, 0xff, 0x8000]
  const value = () => (next() % 3 === 0 ? special[next() % special.length] : next() >>> next() % 28)
  const cpu = fp === 'sp' || (dsp && !arm) ? ['.cpu cortex-m4'] : fp && !arm ? ['.cpu cortex-m7'] : []
  const lines = [...cpu, ...(arm ? ['.cpu cortex-a15', '.arm', 'ldr sp, =0x20010000'] : []), 'ldr r8, =0x20000100']
  const host = arm ? 'svc #0x123456' : 'bkpt #0xab'
  const blocks: string[] = []
  for (let b = 0; b < blocksFor(fp); b++) {
    if (fp === 'neon') {
      const ins = randomNeonInstruction(next, seed * blocksFor(fp) + b)
      blocks.push(ins)
      // Mostly floats for float instructions, otherwise raw bits with some runs of ones and zeros.
      const float = /f32|f16/.test(ins)
      const word = () => (float ? (next() % 3 ? randomFloat(next) : (EXTREMES[next() % EXTREMES.length] | (next() % 2 << 31)) >>> 0) : next() % 4 ? next() : [0, 0xffffffff, 0x80000000, 0x7fffffff, 0x80808080, 0x7f7f7f7f, 0x80008000, 0x01010101, 0x00ff00ff, 0xfe03fd04][next() % 10])
      lines.push('adr r5, 8f', 'vldmia r5!, {d0-d7}', 'ldmia r5, {r0-r3}', 'and r3, r3, #24', 'ldr r6, =0x20000040', 'vstmia r6, {d0-d7}', `mov r12, #${next() % 2 ? 16 : 0}`, ...(next() % 4 ? [] : ['orr r12, r12, #0x4000000']), 'vmsr fpscr, r12', ins,
        'vmrs r12, fpscr', 'vstmia r8!, {d0-d7}', 'stmia r8!, {r0-r3, r6, r12}', 'ldr r6, =0x20000040', 'vldmia r6, {d0-d7}', 'vstmia r8!, {d0-d7}', 'b 9f', '.ltorg',
        `8: .word ${Array.from({ length: 20 }, word).join(', ')}`, '9:')
      continue
    }
    if (fp) {
      const ins = randomFloatInstruction(next, fp === 'dp', !arm)
      blocks.push(ins)
      for (let k = 0; k < 6; k++) lines.push(`ldr r3, =${randomFloat(next)}`, `vmov s${k}, r3`)
      for (let k = 0; k < 4; k++) lines.push(`ldr r${k}, =${randomFloat(next)}`)
      // Any rounding mode, flush-to-zero and default-NaN setting, with the inexact flag set half of the time.
      const fpscr = ((next() % 32) << 22) >>> 0 & (next() % 2 ? 0x7c00000 : 0) | (next() % 2 ? 0x10 : 0)
      lines.push('ldr r6, =0x20000040', 'mov r12, #0', 'str r12, [r6]', 'str r12, [r6, #4]', `ldr r12, =${fpscr}`, 'vmsr fpscr, r12', ins,
        'vmrs r12, fpscr', 'vstmia r8!, {s0-s5}', 'stmia r8!, {r0-r3, r6, r12}', 'mov r12, #0', 'str r12, [r8], #4', 'b 9f', '.ltorg', '9:')
      continue
    }
    const ins = other ? randomOtherInstruction(next) : dsp ? randomDspInstruction(next, seed * blocksFor(fp) + b, arm) : arm ? randomArmInstruction(next) : randomInstruction(next)
    blocks.push(ins)
    for (let k = 0; k < 5; k++) lines.push(`ldr r${k}, =${value()}`)
    lines.push(`movs r5, #${next() % 5}`, 'ldr r6, =0x20000040', 'ldr r12, =0x89abcdef', 'str r12, [r6]', 'ldr r12, =0x71625344', 'str r12, [r6, #4]',
      `ldr r12, =${(((next() % 32) << 27) | (dsp ? (next() % 16) << 16 : 0)) >>> 0}`, 'clrex', `msr apsr_nzcvq${dsp ? 'g' : ''}, r12`, ins, 'mrs r12, apsr',
      // The A15 also reports its mode, which is supervisor in QEMU and user here.
      ...(arm ? ['ldr r7, =0xf80f0000', 'and r12, r12, r7'] : []),
      'stmia r8!, {r0-r6, r12}', 'ldr r6, =0x2000003c', 'ldmia r6, {r0-r4}', 'stmia r8!, {r0-r4}', 'b 9f', '.ltorg', '9:')
  }
  // Print the whole buffer as hex, one word per semihosting call.
  lines.push('ldr r4, =0x20000100', 'ldr r7, =0x20000000', 'movs r0, #10', 'strb r0, [r7, #8]', 'movs r0, #0', 'strb r0, [r7, #9]',
    'dump: ldr r5, [r4], #4', 'movs r6, #0', '2: ror r5, r5, #28', 'and r1, r5, #15', 'cmp r1, #10', 'ite lo', 'addlo r1, #48', 'addhs r1, #87', 'strb r1, [r7, r6]', 'adds r6, #1', 'cmp r6, #8', 'bne 2b',
    'mov r1, r7', 'movs r0, #4', host, 'cmp r4, r8', 'bne dump', 'movs r0, #0x18', 'ldr r1, =0x20026', host)
  return { source: lines.join('\n'), blocks }
}

export const compareWithQemu = (...cores: string[]) => describe.skipIf(!hasQemu)('execution matches QEMU', () => {
  const runs = cores.flatMap((core) => [1, 2, 3, 4, 5, 6].map((seed) => [core, seed] as const))
  it.concurrent.each(runs)('%s, random program %i', async (core, seed) => {
    const arm = core.startsWith('Cortex-A15')
    const fp = core.endsWith('NEON') ? 'neon' : !core.endsWith('FPU') ? '' : core.startsWith('Cortex-M4') ? 'sp' : 'dp'
    const dsp = core.endsWith('DSP')
    const other = core.endsWith('other')
    const { source, blocks } = buildSource(seed, arm, fp, dsp, other)
    const BLOCKS = blocksFor(fp)
    const WORDS = wordsFor(fp)
    const start = fp || other ? 0x400 : CODE_BASE
    const { program, errors } = assemble(source)
    expect(errors).toEqual([])
    const dir = mkdtempSync(join(tmpdir(), 'websim-'))
    const image = Buffer.alloc(CODE_BASE + program!.code.length)
    image.writeUInt32LE(STACK_TOP, 0)
    image.writeUInt32LE(start | 1, 4)
    if (fp || other) image.write(ENABLE_FPU[arm ? 'a' : 'm'], start, 'hex')
    image.set(program!.code, CODE_BASE)
    writeFileSync(join(dir, 'image.bin'), image)
    const file = join(dir, 'image.bin')
    // The A15 runs on an empty board with flat RAM from address 0 and starts at 0x8000 in ARM state.
    const board = arm ? ['-M', 'none', '-cpu', 'cortex-a15', '-m', '600M', '-device', `loader,file=${file},addr=0,force-raw=on`, '-device', `loader,addr=${start},cpu-num=0`] : ['-M', fp === 'sp' || dsp ? 'mps2-an386' : fp ? 'mps2-an500' : 'mps2-an385', '-kernel', file]
    // QEMU exits cleanly on SIGTERM, which would make a timeout look like a short but successful run.
    const q = await promisify(execFile)('qemu-system-arm', [...board, '-display', 'none', '-monitor', 'none', '-serial', 'none', '-semihosting-config', 'enable=on,target=native'], { encoding: 'utf8', timeout: 45000, killSignal: 'SIGKILL' })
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
  }, 60000)
})
