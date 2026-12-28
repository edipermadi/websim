// Differential test: random instructions of RV32IMAFDC, Zfh, Zifencei, Zba, Zbb, Zbc, Zbs, Zcb and Zicond run on this simulator and on QEMU.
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
  switch (n(23)) {
    case 0: case 1: return `${pick(['add', 'sub', 'sll', 'slt', 'sltu', 'xor', 'srl', 'sra', 'or', 'and'])} ${d()}, ${r()}, ${r()}`
    case 2: case 3: case 4: return `${pick(['mul', 'mulh', 'mulhsu', 'mulhu', 'div', 'divu', 'rem', 'remu'])} ${d()}, ${r()}, ${r()}`
    case 5: case 6: return `${pick(['addi', 'slti', 'sltiu', 'xori', 'ori', 'andi'])} ${d()}, ${r()}, ${imm()}`
    case 7: return `${pick(['slli', 'srli', 'srai'])} ${d()}, ${r()}, ${n(32)}`
    case 8: { const [m, size] = pick([['lb', 1], ['lh', 2], ['lw', 4], ['lbu', 1], ['lhu', 2]] as const); return `${m} ${d()}, ${n(8 / size) * size}(a6)` }
    case 9: { const [m, size] = pick([['sb', 1], ['sh', 2], ['sw', 4]] as const); return `${m} ${r()}, ${n(8 / size) * size}(a6)` }
    case 10: return `${pick(['beq', 'bne', 'blt', 'bge', 'bltu', 'bgeu', 'bgt', 'ble', 'bgtu', 'bleu'])} ${r()}, ${r()}, 1f\naddi a0, a0, 1\n1: xori a1, a1, 1`
    case 12: case 13: return `${pick(['sh1add', 'sh2add', 'sh3add', 'andn', 'orn', 'xnor', 'min', 'minu', 'max', 'maxu', 'rol', 'ror'])} ${d()}, ${r()}, ${r()}`
    case 21: return `${pick(['clmul', 'clmulh', 'clmulr'])} ${d()}, ${r()}, ${r()}`
    // Those that Zcb makes shorter.
    case 22: { const x = d(); return pick([`mv a5, a6\n${pick([`${pick(['lbu', 'sb'])} ${d()}, ${n(5)}`, `${pick(['lhu', 'lh', 'sh'])} ${d()}, ${2 * n(3)}`])}(a5)`, `mul ${x}, ${x}, ${r()}`, `.option push\n.option arch, +zbb\n${pick(['zext.b', 'sext.b', 'zext.h', 'sext.h', 'not'])} ${x}, ${x}\n.option pop`]) }
    case 14: return `${pick(['clz', 'ctz', 'cpop', 'orc.b', 'rev8'])} ${d()}, ${r()}`
    case 15: return pick([`${pick(['bset', 'bclr', 'binv', 'bext', 'czero.eqz', 'czero.nez'])} ${d()}, ${r()}, ${r()}`, `${pick(['rori', 'bseti', 'bclri', 'binvi', 'bexti'])} ${d()}, ${r()}, ${n(32)}`])
    case 16: return `.option arch, +zbb\n${pick(['sext.b', 'sext.h', 'zext.h'])} ${d()}, ${r()}\n.option arch, -zbb`
    // t5 is one of the two words. A store in between ends the reservation, unless it is to the other word.
    case 19: return `addi t5, a6, ${4 * n(2)}\n${pick(['amoswap.w', 'amoadd.w', 'amoxor.w', 'amoand.w', 'amoor.w', 'amomin.w', 'amomax.w', 'amominu.w', 'amomaxu.w'])}${pick(['', '.aq', '.rl', '.aqrl'])} ${d()}, ${r()}, (t5)`
    case 20: return `addi t5, a6, ${4 * n(2)}\n${pick(['', `lr.w${pick(['', '.aq', '.aqrl'])} ${d()}, (t5)\n`, `lr.w ${d()}, (t5)\n`, `lr.w ${d()}, (t5)\n`])}${pick(['', '', `sw a6, ${4 * n(2)}(a6)\n`, 'lr.w a3, (a6)\n', `sc.w a4, ${r()}, (a6)\n`])}sc.w${pick(['', '.rl'])} ${d()}, ${r()}, (t5)`
    // Registers and offsets for which loads and stores can be compressed.
    case 17: return `mv a5, a6\n${pick(['lw', 'sw'])} ${d()}, ${4 * n(2)}(a5)`
    case 18: return `addi sp, a6, -64\n${pick([`addi sp, sp, ${pick([32, -48, 16, -16, 64])}\nmv ${d()}, sp`, `addi ${d()}, sp, ${4 * n(200)}`, `lw ${d()}, ${64 + 4 * n(2)}(sp)`, `sw ${r()}, ${64 + 4 * n(2)}(sp)`])}`
    default: return pick([`lui ${d()}, ${n(0x100000)}`, `auipc ${d()}, ${n(0x100000)}`, `jal ${d()}, 1f\naddi a0, a0, 1\n1:`, `la a5, 1f\njalr ${d()}, 4(a5)\n1: addi a0, a0, 1\naddi a1, a1, 1`, `${pick(['seqz', 'snez', 'sltz', 'sgtz', 'neg', 'not', 'mv', 'sext.b', 'sext.h', 'zext.b', 'zext.h'])} ${d()}, ${r()}`,
      'fence', 'fence.i', `sw a0, 0(a6)\nlbu a1, ${n(4)}(a6)`, `li ${d()}, ${next()}`])
  }
}

const REAL = [0, 0x80000000, 0x3f800000, 0xbf800000, 0x3f7fffff, 0x3f800001, 0x40000000, 0x3f000000, 0x00800000, 0x80800000, 0x007fffff, 0x00000001, 0x80000001, 0x7f7fffff, 0xff7fffff, 0x7f800000, 0xff800000, 0x7fc00000, 0xffc12345, 0x7f800001, 0xff812345, 0x4b800000, 0x4effffff, 0x4f000000, 0xcf000000, 0x4f800000, 0x34000000, 0x33ffffff, 0x40200000, 0xc0200000]
/** A calculation with numbers of its own, whose result goes to a0 and whose flags go to a1. */
function randomFloat(next: () => number): string {
  const n = (k: number) => next() % k
  const pick = <T>(xs: T[]) => xs[n(xs.length)]
  const near = next()
  // Any bits, special numbers, and some that are close to each other or whose product is close to the smallest normal number.
  const number = () => { const k = n(8); return k < 2 ? next() : k < 5 ? pick(REAL) : k === 5 ? (near ^ n(4096)) >>> 0 : k === 6 ? (near ^ 0x80000000 ^ n(16)) >>> 0 : (pick([0x1f800000, 0x20000000, 0x20400000]) + n(0x800000)) >>> 0 }
  const rm = pick(['', '', ', rne', ', rtz', ', rdn', ', rup', ', rmm'])
  // Random numbers hardly ever give these: products just below the smallest normal number, and results halfway between two numbers.
  const aimed = n(6)
  const values = aimed === 0 ? [0x3f800000 + n(4), 0x00800000 - n(4), pick([0, 0x80000000, 1])] : aimed === 1 ? [0x4b800000 + n(64), pick([0x3f800000, 0xbf800000, 0x40400000]), 0x3f800000] : [number(), number(), number()]
  if (aimed === 1 && n(2)) values[0] = [0x3f000000, 0x3fc00000, 0x40200000, 0x40600000, 0x40900000][n(5)] + 0x80000000 * n(2)
  const op = aimed === 0 ? pick([`fmul.s fa0, fa1, fa2${rm}`, `fmadd.s fa0, fa1, fa2, fa3${rm}`, `fnmadd.s fa0, fa1, fa2, fa3${rm}`]) : aimed === 1 ? pick([`fadd.s fa0, fa1, fa2${rm}`, `fsub.s fa0, fa1, fa2${rm}`, `fcvt.w.s a0, fa1${rm}`, `fcvt.wu.s a0, fa1${rm}`]) : pick([
    ...['fadd.s', 'fsub.s', 'fmul.s', 'fmul.s', 'fdiv.s'].map((m) => `${m} fa0, fa1, fa2${rm}`), ...['fmadd.s', 'fmsub.s', 'fnmsub.s', 'fnmadd.s', 'fmadd.s', 'fnmadd.s'].map((m) => `${m} fa0, fa1, fa2, fa3${rm}`), `fsqrt.s fa0, fa1${rm}`,
    ...['fsgnj.s', 'fsgnjn.s', 'fsgnjx.s', 'fmin.s', 'fmax.s'].map((m) => `${m} fa0, fa1, fa2`), ...['feq.s', 'flt.s', 'fle.s'].map((m) => `${m} a0, fa1, fa2`), 'fclass.s a0, fa1', ...['fcvt.w.s', 'fcvt.wu.s'].map((m) => `${m} a0, fa1${rm}`), ...['fcvt.s.w', 'fcvt.s.wu'].map((m) => `${m} fa0, a2${rm}`),
  ])
  return `li a2, ${values[0]}\nfmv.w.x fa1, a2\nli a3, ${values[1]}\nfmv.w.x fa2, a3\nli a4, ${values[2]}\nfmv.w.x fa3, a4\nfsrmi ${n(5)}\nfsflagsi ${pick([0, 0, 0, n(32)])}\n${op}\nfrflags a1${/ fa0/.test(op) ? pick(['\nfmv.x.w a0, fa0', '\nfsw fa0, 0(a6)\nlw a0, 0(a6)', '\naddi a5, a6, 4\nfsw fa0, 0(a5)\nflw ft3, 0(a5)\nfmv.x.w a0, ft3']) : ''}\nfrcsr a5`
}

const WIDE = [0n, 1n << 63n, 0x3ff0000000000000n, 0xbff0000000000000n, 0x3fefffffffffffffn, 0x3ff0000000000001n, 0x4000000000000000n, 0x3fe0000000000000n, 0x0010000000000000n, 0x8010000000000000n, 0x000fffffffffffffn, 1n, 0x8000000000000001n, 0x7fefffffffffffffn, 0xffefffffffffffffn, 0x7ff0000000000000n, 0xfff0000000000000n, 0x7ff8000000000000n, 0xfff8000012345678n, 0x7ff0000000000001n, 0xfff4000000000000n,
  // Around the limits of integers and of single precision.
  0x4340000000000000n, 0x41dfffffffc00000n, 0x41dfffffffe00000n, 0x41e0000000000000n, 0xc1e0000000000000n, 0xc1e0000000100000n, 0xc1e0000000200000n, 0x41efffffffe00000n, 0x41effffffff00000n, 0x41f0000000000000n, 0xbfeffffffffffffen, 0x47efffffe0000000n, 0x47effffff0000000n, 0x47efffffefffffffn, 0x3810000000000000n, 0x380fffffffffffffn, 0x380fffffe0000000n, 0x380ffffff0000000n, 0x36a0000000000000n, 0x3690000000000000n, 0x3690000000000001n, 0x4004000000000000n, 0xc004000000000000n]
/** The same with double precision, conversions between the two, and registers that hold the other kind of number. The operands come from memory. */
function randomDouble(next: () => number): string {
  const n = (k: number) => next() % k
  const pick = <T>(xs: T[]) => xs[n(xs.length)]
  const near = (BigInt(next()) << 32n) | BigInt(next())
  const wide = () => (BigInt(next()) << 32n) | BigInt(next())
  const number = (): bigint => {
    switch (n(9)) {
      case 0: return wide()
      case 1: case 2: case 3: return pick(WIDE)
      case 4: return near ^ BigInt(n(4096))
      case 5: return near ^ (1n << 63n) ^ BigInt(n(16))
      // Their products are close to the smallest normal number.
      case 6: return (pick([0x1ff0n, 0x2000n, 0x2010n]) << 48n) + (wide() >> 12n)
      // Within the range of single precision, some of them halfway between two such numbers.
      case 7: return (BigInt(0x380 + n(0x100)) << 52n) | (pick([wide() >> 12n, BigInt(n(1 << 23)) << 28n]) & 0xfffffffffffffn)
      default: return 0xffffffff00000000n | BigInt(pick([next(), pick(REAL)]))
    }
  }
  const rm = pick(['', '', ', rne', ', rtz', ', rdn', ', rup', ', rmm'])
  const aimed = n(6)
  const values = aimed === 0 ? [0x3ff0000000000000n + BigInt(n(4)), 0x0010000000000000n - BigInt(n(4)), pick([0n, 1n << 63n, 1n])] : aimed === 1 ? [0x4340000000000000n + BigInt(n(64)), pick([0x3ff0000000000000n, 0xbff0000000000000n, 0x4008000000000000n]), 0n] : [number(), number(), number()]
  if (aimed === 1 && n(2)) values[0] = pick([0x3fe0000000000000n, 0x3ff8000000000000n, 0x4004000000000000n, 0x400c000000000000n, 0x4012000000000000n]) + (BigInt(n(2)) << 63n)
  const three = (names: string[], p: string, mode = rm) => names.map((m) => `${m}.${p} fa0, fa1, fa2${mode}`)
  const four = (p: string) => ['fmadd', 'fmsub', 'fnmsub', 'fnmadd'].map((m) => `${m}.${p} fa0, fa1, fa2, fa3${rm}`)
  const op = aimed === 0 ? pick([`fmul.d fa0, fa1, fa2${rm}`, `fmadd.d fa0, fa1, fa2, fa3${rm}`, `fnmadd.d fa0, fa1, fa2, fa3${rm}`]) : aimed === 1 ? pick([`fadd.d fa0, fa1, fa2${rm}`, `fsub.d fa0, fa1, fa2${rm}`, `fcvt.w.d a0, fa1${rm}`, `fcvt.wu.d a0, fa1${rm}`]) : pick([
    ...three(['fadd', 'fsub', 'fmul', 'fmul', 'fdiv', 'fdiv'], 'd'), ...four('d'), ...four('d'), `fsqrt.d fa0, fa1${rm}`, `fsqrt.d fa0, fa1${rm}`,
    ...three(['fsgnj', 'fsgnjn', 'fsgnjx', 'fmin', 'fmax'], 'd', ''), ...['feq', 'flt', 'fle'].map((m) => `${m}.d a0, fa1, fa2`), 'fclass.d a0, fa1',
    ...Array<string>(5).fill(`fcvt.s.d fa0, fa1${rm}`), 'fcvt.d.s fa0, fa1', 'fcvt.d.s fa0, fa1', `fcvt.w.d a0, fa1${rm}`, `fcvt.wu.d a0, fa1${rm}`, 'fcvt.d.w fa0, a2', 'fcvt.d.wu fa0, a2',
    // Single precision, whose operands may be doubles.
    pick(three(['fadd', 'fmul', 'fdiv'], 's')), pick(four('s')), pick(three(['fsgnj', 'fsgnjn', 'fsgnjx', 'fmin', 'fmax'], 's', '')), pick(['fclass.s a0, fa1', 'feq.s a0, fa1, fa2', `fcvt.w.s a0, fa1${rm}`]), 'fmv.x.w a0, fa1', 'fmv.w.x fa0, a2', 'fsw fa1, 0(a6)\nflw fa0, 0(a6)',
  ])
  const load = values.map((v, k) => `li a2, ${v & 0xffffffffn}\nsw a2, 0(a6)\nli a3, ${v >> 32n}\nsw a3, 4(a6)\nfld fa${k + 1}, 0(a6)`).join('\n')
  const store = / fa0/.test(op) ? pick(['fsd fa0, 0(a6)', 'fsd fa0, 0(a6)\nfld ft3, 0(a6)\nfsd ft3, 0(a6)', 'addi sp, a6, -64\nfsd fa0, 64(sp)\nfld fs1, 64(sp)\nfsd fs1, 0(a6)']) : ''
  return `${load}\nfsrmi ${n(5)}\nfsflagsi ${pick([0, 0, 0, n(32)])}\n${op}\nfrflags a1\n${store}\nfrcsr a5`
}

const HALF = [0, 0x8000, 0x3c00, 0xbc00, 0x3bff, 0x3c01, 0x4000, 0x3800, 0x0400, 0x8400, 0x03ff, 0x0001, 0x8001, 0x7bff, 0xfbff, 0x7c00, 0xfc00, 0x7e00, 0xfe12, 0x7c01, 0xfd23, 0x6400, 0x5bff, 0x3555, 0x3e00, 0x4100, 0x7800]
/** The same with half precision, and conversions between it and the others. */
function randomHalf(next: () => number): string {
  const n = (k: number) => next() % k
  const pick = <T>(xs: T[]) => xs[n(xs.length)]
  const near = next() & 0xffff
  const boxed = (v: number) => 0xffffffffffff0000n | BigInt(v & 0xffff)
  const single = (v: number) => 0xffffffff00000000n | BigInt(v >>> 0)
  const number = (): bigint => {
    switch (n(12)) {
      case 0: case 1: case 2: return boxed(next())
      case 3: case 4: case 5: return boxed(pick(HALF))
      case 6: return boxed(near ^ n(16))
      case 7: return boxed(near ^ 0x8000 ^ n(4))
      // Their products are close to the smallest normal number.
      case 8: case 9: return boxed(pick([0x1c00, 0x2000, 0x2200]) + n(0x400))
      // Registers that hold something else.
      case 10: return single(pick([next(), pick(REAL)]))
      default: return (BigInt(next()) << 32n) | BigInt(next())
    }
  }
  const rm = pick(['', '', ', rne', ', rtz', ', rdn', ', rup', ', rmm'])
  const values = [number(), number(), number()]
  const op = pick([
    ...['fadd', 'fsub', 'fmul', 'fmul', 'fdiv', 'fdiv'].map((m) => `${m}.h fa0, fa1, fa2${rm}`), ...['fmadd', 'fmsub', 'fnmsub', 'fnmadd', 'fmadd', 'fnmadd'].map((m) => `${m}.h fa0, fa1, fa2, fa3${rm}`), `fsqrt.h fa0, fa1${rm}`, `fsqrt.h fa0, fa1${rm}`,
    ...['fsgnj', 'fsgnjn', 'fsgnjx', 'fmin', 'fmax'].map((m) => `${m}.h fa0, fa1, fa2`), ...['feq', 'flt', 'fle'].map((m) => `${m}.h a0, fa1, fa2`), 'fclass.h a0, fa1',
    `fcvt.w.h a0, fa1${rm}`, `fcvt.wu.h a0, fa1${rm}`, `fcvt.h.w fa0, a2${rm}`, `fcvt.h.wu fa0, a2${rm}`, `li a2, ${n(0x40000) - 0x20000}\nfcvt.h.w fa0, a2${rm}`, `li a2, ${n(0x20000)}\nfcvt.h.wu fa0, a2${rm}`,
    'fcvt.s.h fa0, fa1', 'fcvt.d.h fa0, fa1', 'fmv.x.h a0, fa1', 'fmv.h.x fa0, a2', 'fsh fa1, 2(a6)\nflh fa0, 2(a6)', 'fadd.s fa0, fa1, fa2',
    ...Array<string>(3).fill(`fcvt.h.s fa0, fa1${rm}`), ...Array<string>(3).fill(`fcvt.h.d fa0, fa1${rm}`),
  ])
  // Within the range of half precision, or just outside, some of them halfway between two such numbers.
  if (op.startsWith('fcvt.h.s') && n(5)) values[0] = single(((n(2) << 31) | ((100 + n(46)) << 23) | (pick([next(), n(1 << 11) << 12, (n(1 << 11) << 12) + 1, -1]) & 0x7fffff)) >>> 0)
  if (op.startsWith('fcvt.h.d') && n(5)) values[0] = (BigInt(n(2)) << 63n) | (BigInt(996 + n(46)) << 52n) | (pick([(BigInt(next()) << 20n) | 1n, BigInt(n(1 << 11)) << 41n, (BigInt(n(1 << 11)) << 41n) + 1n, -1n]) & 0xfffffffffffffn)
  const load = values.map((v, k) => `li a2, ${v & 0xffffffffn}\nsw a2, 0(a6)\nli a3, ${v >> 32n}\nsw a3, 4(a6)\nfld fa${k + 1}, 0(a6)`).join('\n')
  return `${load}\nfsrmi ${n(5)}\nfsflagsi ${pick([0, 0, 0, n(32)])}\n${op}\nfrflags a1\n${/ fa0/.test(op) ? pick(['fsd fa0, 0(a6)', 'fsd fa0, 0(a6)', 'fsh fa0, 0(a6)\nfmv.x.h a4, fa0']) : ''}\nfrcsr a5`
}

function buildSource(seed: number, how: string): { source: string; blocks: string[] } {
  const next = rng(seed)
  const special = [0, 1, 2, 31, 32, 33, 0x7fffffff, 0x80000000, 0xffffffff, 0xfffffffe, 0xff, 0x8000]
  const value = () => (next() % 3 === 0 ? special[next() % special.length] : next() >>> next() % 28)
  // QEMU recognises these three only within one page of memory.
  const host = ['.option push', '.option norvc', '.balign 16', 'slli zero, zero, 31', 'ebreak', 'srai zero, zero, 7', '.option pop']
  const random = how.includes('half') ? randomHalf : how.includes('double') ? randomDouble : how.includes('floating') ? randomFloat : randomInstruction
  // The third instruction makes room for turning on floating point, which QEMU needs.
  const lines = ['_start: nop', 'lui t0, 2', 'nop', /^with /.test(how) ? '.option arch, +zcb' : '', 'li s2, 0x20000100', 'li a6, 0x20000040']
  const blocks: string[] = []
  for (let b = 0; b < BLOCKS; b++) {
    const ins = random(next)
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
  const kindOf = (seed: number) => `${(seed > 5 && seed < 12) || seed > 16 ? 'with' : 'without'} compressed instructions${seed > 18 ? ', half precision' : seed > 13 ? ', double precision' : seed > 9 ? ', floating point' : ''}`
  it.concurrent.each(Array.from({ length: 22 }, (_, k) => [k + 1, kindOf(k + 1)] as const))('random program %i, %s', async (seed, how) => {
    const { source, blocks } = buildSource(seed, how)
    const { program, errors } = assemble(source)
    expect(errors).toEqual([])
    const dir = mkdtempSync(join(tmpdir(), 'websim-rv32-'))
    const file = join(dir, 'image.bin')
    const image = program!.code.slice()
    // csrrs zero, mstatus, t0
    new DataView(image.buffer).setUint32(8, 0x3002a073, true)
    writeFileSync(file, image)
    // An empty board with flat RAM from address 0. QEMU exits cleanly on SIGTERM, which would make a timeout look like a short run.
    const q = await promisify(execFile)('qemu-system-riscv32', ['-M', 'none', '-cpu', 'rv32,zba=true,zbb=true,zbc=true,zbs=true,zicond=true,zfh=true,zcb=true', '-m', '600M', '-device', `loader,file=${file},addr=${CODE_BASE},force-raw=on`, '-device', `loader,addr=${CODE_BASE},cpu-num=0`,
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
