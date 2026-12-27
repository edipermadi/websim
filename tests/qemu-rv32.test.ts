// Differential test: random instructions of RV32IMC, Zba, Zbb, Zbs and Zicond run on this simulator and on QEMU.
// Skipped when qemu-system-riscv32 is not installed.
import { execFile, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/rv32/assembler'
import { CODE_BASE, Machine } from '../src/rv32/machine'

const hasQemu = spawnSync('qemu-system-riscv32', ['--version']).status === 0
const BLOCKS = 600
/** a0-a5, then two words of scratch memory. */
const WORDS = 8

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
  // a6 points at scratch memory, so it is only read here.
  const d = () => pick(['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a5', 'zero'])
  const r = () => pick(['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'zero'])
  const imm = () => pick([0, 1, -1, 2047, -2048, n(4096) - 2048])
  switch (n(19)) {
    case 0: case 1: return `${pick(['add', 'sub', 'sll', 'slt', 'sltu', 'xor', 'srl', 'sra', 'or', 'and'])} ${d()}, ${r()}, ${r()}`
    case 2: case 3: case 4: return `${pick(['mul', 'mulh', 'mulhsu', 'mulhu', 'div', 'divu', 'rem', 'remu'])} ${d()}, ${r()}, ${r()}`
    case 5: case 6: return `${pick(['addi', 'slti', 'sltiu', 'xori', 'ori', 'andi'])} ${d()}, ${r()}, ${imm()}`
    case 7: return `${pick(['slli', 'srli', 'srai'])} ${d()}, ${r()}, ${n(32)}`
    case 8: { const [m, size] = pick([['lb', 1], ['lh', 2], ['lw', 4], ['lbu', 1], ['lhu', 2]] as const); return `${m} ${d()}, ${n(8 / size) * size}(a6)` }
    case 9: { const [m, size] = pick([['sb', 1], ['sh', 2], ['sw', 4]] as const); return `${m} ${r()}, ${n(8 / size) * size}(a6)` }
    case 10: return `${pick(['beq', 'bne', 'blt', 'bge', 'bltu', 'bgeu', 'bgt', 'ble', 'bgtu', 'bleu'])} ${r()}, ${r()}, 1f\naddi a0, a0, 1\n1: xori a1, a1, 1`
    case 12: case 13: return `${pick(['sh1add', 'sh2add', 'sh3add', 'andn', 'orn', 'xnor', 'min', 'minu', 'max', 'maxu', 'rol', 'ror'])} ${d()}, ${r()}, ${r()}`
    case 14: return `${pick(['clz', 'ctz', 'cpop', 'orc.b', 'rev8'])} ${d()}, ${r()}`
    case 15: return pick([`${pick(['bset', 'bclr', 'binv', 'bext', 'czero.eqz', 'czero.nez'])} ${d()}, ${r()}, ${r()}`, `${pick(['rori', 'bseti', 'bclri', 'binvi', 'bexti'])} ${d()}, ${r()}, ${n(32)}`])
    case 16: return `.option arch, +zbb\n${pick(['sext.b', 'sext.h', 'zext.h'])} ${d()}, ${r()}\n.option arch, -zbb`
    // Registers and offsets for which loads and stores can be compressed.
    case 17: return `mv a5, a6\n${pick(['lw', 'sw'])} ${d()}, ${4 * n(2)}(a5)`
    case 18: return `addi sp, a6, -64\n${pick([`addi sp, sp, ${pick([32, -48, 16, -16, 64])}\nmv ${d()}, sp`, `addi ${d()}, sp, ${4 * n(200)}`, `lw ${d()}, ${64 + 4 * n(2)}(sp)`, `sw ${r()}, ${64 + 4 * n(2)}(sp)`])}`
    default: return pick([`lui ${d()}, ${n(0x100000)}`, `auipc ${d()}, ${n(0x100000)}`, `jal ${d()}, 1f\naddi a0, a0, 1\n1:`, `la a5, 1f\njalr ${d()}, 4(a5)\n1: addi a0, a0, 1\naddi a1, a1, 1`, `${pick(['seqz', 'snez', 'sltz', 'sgtz', 'neg', 'not', 'mv', 'sext.b', 'sext.h', 'zext.b', 'zext.h'])} ${d()}, ${r()}`,
      'fence', `sw a0, 0(a6)\nlbu a1, ${n(4)}(a6)`, `li ${d()}, ${next()}`])
  }
}

function buildSource(seed: number, short: boolean): { source: string; blocks: string[] } {
  const next = rng(seed)
  const special = [0, 1, 2, 31, 32, 33, 0x7fffffff, 0x80000000, 0xffffffff, 0xfffffffe, 0xff, 0x8000]
  const value = () => (next() % 3 === 0 ? special[next() % special.length] : next() >>> next() % 28)
  // QEMU recognises these three only within one page of memory.
  const host = ['.option push', '.option norvc', '.balign 16', 'slli zero, zero, 31', 'ebreak', 'srai zero, zero, 7', '.option pop']
  const lines = [short ? '.option rvc' : '', '_start: li s2, 0x20000100', 'li a6, 0x20000040']
  const blocks: string[] = []
  for (let b = 0; b < BLOCKS; b++) {
    const ins = randomInstruction(next)
    blocks.push(ins)
    lines.push('li t0, 0x89abcdef', 'sw t0, 0(a6)', 'li t0, 0x71625344', 'sw t0, 4(a6)')
    for (let k = 0; k < 6; k++) lines.push(`li a${k}, ${value()}`)
    lines.push(ins)
    for (let k = 0; k < 6; k++) lines.push(`sw a${k}, ${4 * k}(s2)`)
    lines.push('lw t0, 0(a6)', 'sw t0, 24(s2)', 'lw t0, 4(a6)', 'sw t0, 28(s2)', 'addi s2, s2, 32')
  }
  // Print the whole buffer as hex, one word per semihosting call.
  lines.push('li s3, 0x20000100', 'li s4, 0x20000000', 'li t0, 10', 'sb t0, 8(s4)', 'sb zero, 9(s4)',
    'dump: lw t0, 0(s3)', 'li t1, 0', '2: srli t2, t0, 28', 'slli t0, t0, 4', 'li t3, 10', 'addi t2, t2, 48', 'li t3, 58', 'blt t2, t3, 3f', 'addi t2, t2, 39', '3: add t4, s4, t1', 'sb t2, 0(t4)', 'addi t1, t1, 1', 'li t3, 8', 'bne t1, t3, 2b',
    'li a0, 4', 'mv a1, s4', ...host, 'addi s3, s3, 4', 'bne s3, s2, dump', 'li a0, 0x18', 'li a1, 0x20026', ...host)
  return { source: lines.join('\n'), blocks }
}

describe.skipIf(!hasQemu)('RV32 execution matches QEMU', () => {
  it.concurrent.each([1, 2, 3, 4, 5, 6, 7, 8, 9].map((seed) => [seed, seed > 5 ? 'with' : 'without'] as const))('random program %i, %s compressed instructions', async (seed, how) => {
    const { source, blocks } = buildSource(seed, how === 'with')
    const { program, errors } = assemble(source)
    expect(errors).toEqual([])
    const dir = mkdtempSync(join(tmpdir(), 'websim-rv32-'))
    const file = join(dir, 'image.bin')
    writeFileSync(file, program!.code)
    // An empty board with flat RAM from address 0. QEMU exits cleanly on SIGTERM, which would make a timeout look like a short run.
    const q = await promisify(execFile)('qemu-system-riscv32', ['-M', 'none', '-cpu', 'rv32,zba=true,zbb=true,zbs=true,zicond=true', '-m', '600M', '-device', `loader,file=${file},addr=${CODE_BASE},force-raw=on`, '-device', `loader,addr=${CODE_BASE},cpu-num=0`,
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
