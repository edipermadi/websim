// Differential test: random floating-point and NEON instructions of A64 run on this simulator and on QEMU.
// Skipped when qemu-system-aarch64 is not installed.
import { execFile, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/arm-v8/assembler'
import { decode, disassemble } from '../src/arm-v8/isa'
import { CODE_BASE, Machine } from '../src/arm-v8/machine'
import { BY_NAME, FORMS, isArmv82, type Form } from '../src/arm-v8/simd'

const hasQemu = spawnSync('qemu-system-aarch64', ['--version']).status === 0
const BLOCKS = 280
/** v0-v3, x0-x3, fpsr, the flags, x6 and one spare, then 64 bytes of memory. */
const WORDS = 24
/** What a random program is made of, and the CPU for it. */
interface Kind { title: string; cpu: string; names: string[]; fits: (f: Form) => boolean; memory?: boolean; /** With half-precision numbers in the registers. */ half?: boolean }
const namesOf = (fits: (f: Form) => boolean) => [...new Set(FORMS.filter(fits).map((f) => f.name))]
const base = (f: Form) => !isArmv82(f)
const ALL: Kind = { title: 'all of ARMv8.0', cpu: 'cortex-a53', names: namesOf(base), fits: base, memory: true }

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return (t ^ (t >>> 14)) >>> 0
  }
}

/** Fills in the operands of a form at random, with registers that the test prints. */
function randomWord(f: Form, next: () => number): number {
  let raw = f.match
  for (const o of f.operands) {
    let bits = (next() & o.mask) >>> 0
    const text = o.get((f.match | bits) >>> 0) ?? ''
    const memory = text[0] === '['
    for (const low of [0, 5, 10, 16]) {
      const all = (31 << low) >>> 0
      if ((o.mask & all) >>> 0 !== all || f.layout.startsWith('imm') || /^#/.test(text)) continue
      const n = memory ? 6 : /^x/.test(text) && f.layout.endsWith('post') ? 7 : /^[xw]/.test(text) ? next() % 4 : text[0] === '{' && low === 0 ? [0, 31][next() % 2] : low === 0 ? next() % 4 : next() % 8
      bits = ((bits & ~all) | (n << low)) >>> 0
    }
    // Both sources of mov are one register.
    if (f.name === 'mov' && f.op === 'orr') bits = ((bits & ~(31 << 16)) | (((bits >> 5) & 31) << 16)) >>> 0
    raw = (raw | bits) >>> 0
  }
  return raw
}

const MEMORY = ['ldr q0, [x6, #16]', 'ldr d1, [x6, #8]!', 'ldr s2, [x6], #-4', 'ldr h3, [x6, #2]', 'ldr b0, [x6, #5]', 'str q1, [x6], #16', 'str d2, [x6, x7, lsl #3]', 'str s3, [x6, w7, sxtw #2]', 'str h4, [x6, #6]', 'str b5, [x6, x7]', 'ldr q3, [x6, xzr, lsl #4]',
  'ldp q0, q1, [x6, #32]', 'ldp d1, d2, [x6], #24', 'ldp s2, s3, [x6, #-8]!', 'stp q4, q5, [x6, #16]', 'stp d6, d7, [x6, #-16]!', 'stp s6, s7, [x6], #8', 'ldnp d0, d3, [x6]', 'stnp q1, q2, [x6]', 'ldur q0, [x6, #-16]', 'stur d1, [x6, #-8]', 'ldr q2, =0x0123456789abcdeffedcba9876543210', 'ldr d2, =0x7ff0000000000001', 'ldr s1, =0x80000001']

const CRYPTO: Kind = { ...ALL, title: 'AES and SHA', names: ALL.names.filter((n) => /^(aes|sha\d|pmull)/.test(n)), memory: false }
const LATER: Kind = { title: 'half precision and dot products', cpu: 'cortex-a76', names: namesOf(isArmv82), fits: isArmv82, half: true }

function randomInstruction(next: () => number, kind: Kind): { source: string; text: string } {
  if (kind.memory && next() % 25 === 0) { const text = MEMORY[next() % MEMORY.length]; return { source: text, text } }
  const forms = BY_NAME.get(kind.names[next() % kind.names.length])!.filter(kind.fits)
  const raw = randomWord(forms[next() % forms.length], next)
  const t = disassemble(decode(raw), 0, () => undefined)
  return { source: `.word 0x${raw.toString(16)}`, text: `${t.mnemonic} ${t.operands}` }
}

const SPECIAL: Record<number, bigint[]> = {
  16: [0n, 0x8000n, 0x3c00n, 0xc000n, 0x7c00n, 0xfc00n, 0x7e00n, 0x7d01n, 1n, 0x8001n, 0x3ffn, 0x400n, 0x7bffn, 0x7fffn, 0xffffn],
  32: [0n, 0x80000000n, 0x3f800000n, 0xbf800000n, 0x40000000n, 0x3f000000n, 0x7f800000n, 0xff800000n, 0x7fc00000n, 0x7f800001n, 0xffc12345n, 0xffa00000n, 1n, 0x80000001n, 0x7fffffn, 0x800000n, 0x7f7fffffn, 0x3effffffn, 0x4b000001n, 0x4f000000n, 0xcf000000n, 0x5f000000n, 0x5f800000n, 0x33000000n, 0x477ff000n, 0x1fffffn, 0x200000n, 0x400000n, 0x7e800000n, 0x7fffffffn, 0xffffffffn],
  64: [0n, 1n << 63n, 0x3ff0000000000000n, 0xbff8000000000000n, 0x4000000000000000n, 0x3fe0000000000000n, 0x7ff0000000000000n, 0xfff0000000000000n, 0x7ff8000000000000n, 0x7ff0000000000001n, 0xfff8000000012345n, 1n, 0x800fffffffffffffn, 0x10000000000000n, 0x7fefffffffffffffn, 0x3fdfffffffffffffn, 0x4330000000000001n, 0x43e0000000000000n, 0xc3e0000000000000n, 0x41dfffffffc00000n, 0x47efffffffffffffn, 0x36a0000000000001n, 0x380fffffffffffffn, 0x4000000000000n, 0x2000000000000n, 0x7fd0000000000000n, 0x7fffffffffffffffn, 0xffffffffffffffffn],
}
/** 64 bits of one or more elements, special or ordinary. */
function value(next: () => number, half = false): bigint {
  const any = () => (BigInt(next()) << 32n) | BigInt(next())
  const kind = next() % 8
  if (kind === 0) return any()
  if (kind === 1) return any() >> BigInt(next() % 60)
  const bits = half ? 16 : [16, 32, 32, 64, 64, 8][kind - 2]
  let v = 0n
  for (let at = 0; at < 64; at += bits) {
    // Ordinary numbers have exponents close to each other, so that sums do not lose one side.
    const special = SPECIAL[bits]
    const e = bits === 32 ? BigInt(120 + (next() % 16)) << 23n : bits === 64 ? BigInt(1012 + (next() % 24)) << 52n : 0n
    const x = special && next() % 2 ? special[next() % special.length] : bits === 32 ? e | (any() & 0x807fffffn) : bits === 64 ? e | (any() & 0x800fffffffffffffn) : half ? (BigInt(12 + (next() % 7)) << 10n) | (any() & 0x83ffn) : next() % 3 ? any() : [0n, 0x7fn, 0x80n, 0xffn][next() % 4]
    v |= BigInt.asUintN(bits, x) << BigInt(at)
  }
  return v
}

function buildSource(seed: number, kind: Kind): { source: string; blocks: string[] } {
  const next = rng(seed)
  const lines = ['_start: ldr x20, =0x20000200', 'ldr x9, =0x2000fff0', 'mov sp, x9', 'b 9f', '.ltorg', '9:']
  const blocks: string[] = []
  for (let b = 0; b < BLOCKS; b++) {
    const { source, text } = randomInstruction(next, kind)
    const control = next() % 3 ? 0 : (((next() % 32) << 22) | (kind.half ? (next() & 1) << 19 : 0)) >>> 0
    blocks.push(`${text}  (fpcr ${control.toString(16)})`)
    const data = Array.from({ length: 24 }, () => value(next, kind.half))
    lines.push('b 1f', '.balign 16', `7: .xword ${data.map(String).join(', ')}`, '1: adr x9, 7b', 'ldr x6, =0x20000110', ...[0, 2, 4, 6].map((k) => `ldp q${k}, q${k + 1}, [x9], #32`),
      // The memory gets half of the same data.
      'stp q0, q3, [x6]', 'stp q5, q6, [x6, #32]', 'ldp x0, x1, [x9]', 'ldp x2, x3, [x9, #16]', `mov x7, #${next() % 8}`, `mov x10, #${control}`, 'msr fpcr, x10', 'msr fpsr, xzr', `mov x10, #${(next() % 16) * 2 ** 28}`, 'msr nzcv, x10',
      source, 'mrs x9, fpsr', 'mrs x10, nzcv', 'msr fpcr, xzr', 'stp q0, q1, [x20], #32', 'stp q2, q3, [x20], #32', 'stp x0, x1, [x20], #16', 'stp x2, x3, [x20], #16', 'stp x9, x10, [x20], #16', 'stp x6, xzr, [x20], #16',
      'ldr x6, =0x20000110', 'ldp q0, q1, [x6]', 'stp q0, q1, [x20], #32', 'ldp q0, q1, [x6, #32]', 'stp q0, q1, [x20], #32', ...(b % 20 ? [] : ['b 9f', '.ltorg', '9:']))
  }
  // Print the whole buffer as hex, one doubleword per semihosting call.
  lines.push('b 9f', '.ltorg', '9: ldr x21, =0x20000200', 'ldr x22, =0x20000000', 'mov w9, #10', 'strh w9, [x22, #16]',
    'dump: ldr x9, [x21], #8', 'mov x10, #0', '2: ror x9, x9, #60', 'and x11, x9, #15', 'cmp x11, #10', 'add x12, x11, #48', 'add x13, x11, #87', 'csel x11, x12, x13, lo', 'strb w11, [x22, x10]', 'add x10, x10, #1', 'cmp x10, #16', 'b.ne 2b',
    'mov w0, #4', 'mov x1, x22', 'hlt #0xf000', 'cmp x21, x20', 'b.ne dump', 'mov x9, #0x26', 'movk x9, #2, lsl #16', 'stp x9, xzr, [x22]', 'mov w0, #0x18', 'mov x1, x22', 'hlt #0xf000')
  return { source: lines.join('\n'), blocks }
}

const SEEDS = process.env.SEEDS ? Number(process.env.SEEDS) : 16
describe.skipIf(!hasQemu)('A64 floating point and NEON match QEMU', () => {
  const programs = Array.from({ length: SEEDS }, (_, k) => [k + 1 + Number(process.env.FIRST ?? 0), ALL] as const)
  const crypto = [101, 102, 103].map((seed) => [seed, CRYPTO] as const)
  const later = [201, 202, 203, 204, 205, 206].map((seed) => [seed, LATER] as const)
  it.concurrent.each([...programs, ...crypto, ...later].map(([seed, kind]) => [seed, kind.title, kind] as const))('random program %i: %s', async (seed, _title, kind) => {
    const { source, blocks } = buildSource(seed, kind)
    const { program, errors } = assemble(source)
    expect(errors.map((e) => `${source.split('\n')[e.line - 1]}: ${e.message}`)).toEqual([])
    const dir = mkdtempSync(join(tmpdir(), 'websim-simd-'))
    const file = join(dir, 'image.bin')
    writeFileSync(file, program!.code)
    const q = await promisify(execFile)('qemu-system-aarch64', ['-M', 'none', '-cpu', kind.cpu, '-m', '600M', '-device', `loader,file=${file},addr=${CODE_BASE},force-raw=on`, '-device', `loader,addr=${CODE_BASE},cpu-num=0`,
      '-display', 'none', '-monitor', 'none', '-serial', 'none', '-semihosting-config', 'enable=on,target=native'], { encoding: 'utf8', timeout: 45000, killSignal: 'SIGKILL' }).finally(() => rmSync(dir, { recursive: true }))
    const m = new Machine()
    m.load(program!)
    while (m.step());
    expect(m.stopped?.message).toBe('Program exited (semihosting).')
    const want = (q.stderr + q.stdout).trim().split('\n')
    const got = m.output.trim().split('\n')
    expect(want.length).toBe(BLOCKS * WORDS)
    const names = ['v0', 'v0h', 'v1', 'v1h', 'v2', 'v2h', 'v3', 'v3h', 'x0', 'x1', 'x2', 'x3', 'fpsr', 'nzcv', 'x6', '']
    const bad = blocks.flatMap((ins, b) => {
      const at = b * WORDS
      const d = want.slice(at, at + WORDS).flatMap((w, k) => (w === got[at + k] ? [] : [`${names[k] ?? `m${k - 16}`}: qemu ${w}, sim ${got[at + k]}`]))
      return d.length ? [`${ins} :: ${d.slice(0, 3).join(' | ')}`] : []
    })
    expect(bad).toEqual([])
  }, 60000)
})
