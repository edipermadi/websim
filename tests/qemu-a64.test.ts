// Differential test: random A64 instructions run on this simulator and on QEMU.
// Skipped when qemu-system-aarch64 is not installed.
import { execFile, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/arm-v8/assembler'
import { CONDS } from '../src/arm-v8/isa'
import { CODE_BASE, Machine } from '../src/arm-v8/machine'

const hasQemu = spawnSync('qemu-system-aarch64', ['--version']).status === 0
const BLOCKS = 500
/** x0-x5, the flags, x6 as an offset, then four doublewords of scratch memory. */
const WORDS = 12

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
  const pick = <T>(xs: readonly T[]) => xs[n(xs.length)]
  const wide = n(2) === 1
  const size = wide ? 64 : 32
  const R = (k: number | string, w = wide) => (w ? 'x' : 'w') + (k === 31 ? 'zr' : k)
  // x6 points at scratch memory and x7 is a small index, so they are only changed by writeback.
  const d = (w = wide) => R(pick([0, 1, 2, 3, 4, 5, 5, 31]), w)
  const r = (w = wide) => R(pick([0, 1, 2, 3, 4, 5, 7, 31]), w)
  const cond = () => pick(CONDS.slice(0, 14))
  const s = () => pick(['', 's'])
  const k = () => n(size)
  const lsb = n(size), width = 1 + n(size - lsb)
  const ones = (1n << BigInt(1 + n(size - 1))) - 1n
  const turn = BigInt(n(size))
  const mask = BigInt.asUintN(size, (ones << turn) | (ones >> (BigInt(size) - turn)))
  switch (n(26)) {
    case 0: case 1: return `${pick(['add', 'sub'])}${s()} ${d()}, ${r()}, ${r()}${pick(['', `, lsl #${k()}`, `, lsr #${k()}`, `, asr #${k()}`])}`
    case 2: return `${pick(['add', 'sub'])}s ${d()}, ${R(n(6))}, #${pick([0, 1, 4095, n(4096), 4096 * n(4096)])}`
    case 3: return `${pick(['adds', 'subs'])} ${d()}, ${R(n(6))}, ${pick(wide ? ['w1, uxtb', 'w2, uxth #1', 'w3, uxtw #2', 'w4, sxtb #3', 'w5, sxth #4', 'w0, sxtw', 'x1, uxtx #1', 'x2, sxtx #3'] : ['w1, uxtb', 'w2, uxth #1', 'w3, uxtw #2', 'w4, sxtb #3', 'w5, sxth #4', 'w0, sxtw'])}`
    case 4: return `${pick(['adc', 'sbc'])}${s()} ${d()}, ${r()}, ${r()}`
    case 5: case 6: return `${pick(['and', 'orr', 'eor', 'ands', 'bic', 'orn', 'eon', 'bics'])} ${d()}, ${r()}, ${r()}${pick(['', `, lsl #${k()}`, `, lsr #${k()}`, `, asr #${k()}`, `, ror #${k()}`])}`
    case 7: return `${pick(['and', 'orr', 'eor', 'ands'])} ${R(n(6))}, ${r()}, #${mask}`
    case 8: return `${pick(['movz', 'movn', 'movk'])} ${d()}, #${n(65536)}, lsl #${16 * n(size / 16)}`
    case 9: case 10: return `${pick(['sbfx', 'ubfx', 'bfxil', 'sbfiz', 'ubfiz', 'bfi'])} ${d()}, ${r()}, #${lsb}, #${width}`
    case 11: return `${pick(['sbfm', 'ubfm', 'bfm'])} ${d()}, ${r()}, #${k()}, #${k()}`
    case 12: return pick([`extr ${d()}, ${r()}, ${r()}, #${k()}`, `ror ${d()}, ${r()}, #${k()}`, `sxtw ${d(true)}, ${r(false)}`, `sxtb ${d()}, ${r(false)}`, `uxth ${d(false)}, ${r(false)}`])
    case 13: return `${pick(['lsl', 'lsr', 'asr', 'ror'])} ${d()}, ${r()}, ${r()}`
    case 14: return `${pick(['udiv', 'sdiv', 'mul', 'mneg'])} ${d()}, ${r()}, ${r()}`
    case 15: return `${pick(['madd', 'msub'])} ${d()}, ${r()}, ${r()}, ${r()}`
    case 16: return pick([`${pick(['smaddl', 'smsubl', 'umaddl', 'umsubl'])} ${d(true)}, ${r(false)}, ${r(false)}, ${r(true)}`, `${pick(['smulh', 'umulh'])} ${d(true)}, ${r(true)}, ${r(true)}`])
    case 17: return `${pick(['rbit', 'rev', 'rev16', 'clz', 'cls', wide ? 'rev32' : 'rev'])} ${d()}, ${r()}`
    case 18: return `cmp ${r()}, ${r()}\n${pick(['csel', 'csinc', 'csinv', 'csneg'])} ${d()}, ${r()}, ${r()}, ${cond()}`
    case 19: return `cmp ${r()}, ${r()}\n${pick(['ccmp', 'ccmn'])} ${r()}, ${pick([r(), `#${n(32)}`])}, #${n(16)}, ${cond()}\n${pick(['cset', 'csetm'])} ${d()}, ${cond()}`
    case 20: return `${pick([`cmp ${r()}, ${r()}\nb.${cond()} 1f`, `cbz ${r()}, 1f`, `cbnz ${r()}, 1f`, `tbz ${r()}, #${k()}, 1f`, `tbnz ${r()}, #${k()}, 1f`, 'bl 1f\nadd x0, x0, x30, lsl #60', 'adr x5, 1f\nbr x5', 'adr x5, 1f\nblr x5'])}\nadd x0, x0, #1\n1: eor x1, x1, #1`
    // Without an MMU, QEMU allows only aligned accesses.
    case 21: case 22: {
      const [m, bytes, x] = pick([['ldr', 8, true], ['ldr', 4, false], ['ldrb', 1, false], ['ldrh', 2, false], ['ldrsb', 1, wide], ['ldrsh', 2, wide], ['ldrsw', 4, true], ['str', 8, true], ['str', 4, false], ['strb', 1, false], ['strh', 2, false]] as const)
      const o = n(16 / bytes) * bytes
      return `${m} ${m[0] === 's' ? r(x) : d(x)}, ${pick([`[x6, #${o}]`, `[x6, #${o - 8 * (bytes === 8 ? 2 : 1)}]`, `[x6], #${8 * n(9) - 32}`, `[x6, #${8 * n(3)}]!`, `[x6, #${8 * n(2) - 8}]!`, ...(bytes === 1 ? ['[x6, x7]', '[x6, w7, sxtw]'] : [`[x6, x7, lsl #${Math.log2(bytes)}]`.replace('x7', bytes === 8 ? 'xzr' : 'x7'), `[x6, w7, uxtw #${Math.log2(bytes)}]`.replace('w7', bytes === 8 ? 'wzr' : 'w7')])])}`
    }
    case 23: return pick([`ldp ${R(n(3))}, ${R(3 + n(3))}, ${pick(['[x6]', '[x6, #-16]', '[x6], #16', '[x6, #-16]!'])}`, `stp ${r()}, ${r()}, ${pick(['[x6]', '[x6, #-16]', '[x6], #-32', '[x6, #-16]!'])}`, 'ldpsw x0, x1, [x6, #8]', 'stp x1, x2, [sp, #-16]!\nldp x3, x4, [sp], #16', 'ldnp x0, x1, [x6]', 'ldur x2, [x6, #-8]', 'sttr w1, [x6, #4]'])
    case 24: return pick([`crc32${pick(['', 'c'])}${pick(['b', 'h', 'w'])} ${d(false)}, ${r(false)}, ${r(false)}`, `crc32${pick(['', 'c'])}x ${d(false)}, ${r(false)}, ${r(true)}`, `msr nzcv, ${r(true)}\n${pick(['adc', 'sbcs'])} x0, x1, x2`, 'mrs x3, nzcv', `ldr x2, =0x${next().toString(16)}${next().toString(16)}`, `ldr w2, =${next()}`])
    default: return pick(['ldxr x0, [x6]\nadd x0, x0, #1\nstxr w1, x0, [x6]', 'ldaxr w0, [x6]\nclrex\nstlxr w1, w0, [x6]', 'stxr w1, x0, [x6]', 'ldxrb w0, [x6]\nstxrb w1, w2, [x6]', 'ldxp x0, x1, [x6]\nstxp w2, x1, x0, [x6]', 'ldar x1, [x6]\nstlr w2, [x6]', 'stlrh w2, [x6]\nldarb w3, [x6]', 'msr tpidr_el0, x3\nmrs x4, tpidr_el0', 'dmb ish\ndsb sy\nisb', 'neg x0, x1, lsl #3\nmvn w1, w0'])
  }
}

/** An atomic instruction of ARMv8.1. Often the expected value of a comparison is the right one. */
function randomAtomic(next: () => number): string {
  const n = (k: number) => next() % k
  const pick = <T>(xs: readonly T[]) => xs[n(xs.length)]
  const [suffix, bytes, w] = pick([['', 8, 'x'], ['', 4, 'w'], ['b', 1, 'w'], ['h', 2, 'w']] as const)
  const r = () => pick([0, 1, 2, 3, 4, 5, 5, 31].map((k) => (k === 31 ? `${w}zr` : w + k)))
  const at = (size: number) => `add x6, x6, #${n(16 / size) * size}\n`
  const order = pick(['', 'a', 'l', 'al'])
  if (n(5) === 0) {
    const v = pick(['x', 'w']), big = v === 'x' ? 16 : 8
    const [s, t] = [2 * n(3), 2 * n(3)]
    return `${at(big)}${pick(['', `ldp ${v}${s}, ${v}${s + 1}, [x6]\n`])}casp${order} ${v}${s}, ${v}${s + 1}, ${v}${t}, ${v}${t + 1}, [x6]`
  }
  if (n(3) === 0) { const s = `${w}${n(6)}`; return `${at(bytes)}${pick(['', `ldr${suffix} ${s}, [x6]\n`])}cas${order}${suffix} ${s}, ${r()}, [x6]` }
  const op = pick(['add', 'clr', 'eor', 'set', 'smax', 'smin', 'umax', 'umin'])
  return at(bytes) + pick([`ld${op}${order}${suffix} ${r()}, ${r()}, [x6]`, `ld${op}${order}${suffix} ${r()}, ${r()}, [x6]`, `st${op}${pick(['', 'l'])}${suffix} ${r()}, [x6]`, `swp${order}${suffix} ${r()}, ${r()}, [x6]`])
}

function buildSource(seed: number, random = randomInstruction): { source: string; blocks: string[] } {
  const next = rng(seed)
  const special = [0n, 1n, 2n, 31n, 63n, 64n, 0x7fffffffn, 0x80000000n, 0xffffffffn, 0x100000000n, 0x7fffffffffffffffn, 0x8000000000000000n, 0xffffffffffffffffn, 0xfffffffffffffffen, 0xffffffff80000000n]
  const value = () => (next() % 3 === 0 ? special[next() % special.length] : ((BigInt(next()) << 32n) | BigInt(next())) >> BigInt(next() % 60))
  const lines = ['_start: ldr x20, =0x20000200', 'ldr x9, =0x2000fff0', 'mov sp, x9']
  const blocks: string[] = []
  const constant = (r: string, v: bigint) => { lines.push(`movz ${r}, #${v & 0xffffn}`); for (let k = 1; k < 4; k++) if ((v >> BigInt(16 * k)) & 0xffffn) lines.push(`movk ${r}, #${(v >> BigInt(16 * k)) & 0xffffn}, lsl #${16 * k}`) }
  for (let b = 0; b < BLOCKS; b++) {
    const ins = random(next)
    blocks.push(ins)
    lines.push('ldr x6, =0x20000110', 'ldr x9, =0x89abcdef71625344', 'ldr x10, =0x0123456789abcdef', 'stp x9, x10, [x6, #-16]', 'stp x10, x9, [x6]', `mov x7, #${next() % 8}`, `mov x9, #${(next() % 16) * 2 ** 28}`, 'msr nzcv, x9')
    for (let k = 0; k < 6; k++) constant(`x${k}`, value())
    lines.push(ins, 'mrs x9, nzcv', 'stp x0, x1, [x20], #16', 'stp x2, x3, [x20], #16', 'stp x4, x5, [x20], #16', 'stp x9, x6, [x20], #16',
      'ldr x6, =0x20000110', 'ldp x9, x10, [x6, #-16]', 'stp x9, x10, [x20], #16', 'ldp x9, x10, [x6]', 'stp x9, x10, [x20], #16', ...(b % 20 ? [] : ['b 9f', '.ltorg', '9:']))
  }
  // Print the whole buffer as hex, one doubleword per semihosting call.
  lines.push('ldr x21, =0x20000200', 'ldr x22, =0x20000000', 'mov w9, #10', 'strh w9, [x22, #16]',
    'dump: ldr x9, [x21], #8', 'mov x10, #0', '2: ror x9, x9, #60', 'and x11, x9, #15', 'cmp x11, #10', 'add x12, x11, #48', 'add x13, x11, #87', 'csel x11, x12, x13, lo', 'strb w11, [x22, x10]', 'add x10, x10, #1', 'cmp x10, #16', 'b.ne 2b',
    'mov w0, #4', 'mov x1, x22', 'hlt #0xf000', 'cmp x21, x20', 'b.ne dump', 'mov x9, #0x26', 'movk x9, #2, lsl #16', 'stp x9, xzr, [x22]', 'mov w0, #0x18', 'mov x1, x22', 'hlt #0xf000')
  return { source: lines.join('\n'), blocks }
}

describe.skipIf(!hasQemu)('A64 execution matches QEMU', () => {
  const programs = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => [seed, 'cortex-a53', randomInstruction] as const)
  const atomics = [11, 12, 13, 14].map((seed) => [seed, 'cortex-a76', randomAtomic] as const)
  it.concurrent.each([...programs, ...atomics])('random program %i on a %s', async (seed, cpu, random) => {
    const { source, blocks } = buildSource(seed, random)
    const { program, errors } = assemble(source)
    expect(errors.map((e) => `${source.split('\n')[e.line - 1]}: ${e.message}`)).toEqual([])
    const dir = mkdtempSync(join(tmpdir(), 'websim-a64-'))
    const file = join(dir, 'image.bin')
    writeFileSync(file, program!.code)
    // An empty board with flat RAM from address 0. A clean exit on SIGTERM would make a timeout look like a short run.
    const q = await promisify(execFile)('qemu-system-aarch64', ['-M', 'none', '-cpu', cpu, '-m', '600M', '-device', `loader,file=${file},addr=${CODE_BASE},force-raw=on`, '-device', `loader,addr=${CODE_BASE},cpu-num=0`,
      '-display', 'none', '-monitor', 'none', '-serial', 'none', '-semihosting-config', 'enable=on,target=native'], { encoding: 'utf8', timeout: 45000, killSignal: 'SIGKILL' })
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
