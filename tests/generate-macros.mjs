// Regenerates fixtures/macros.json: [architecture, source, hex bytes of .text from GNU as + ld].
// Needs binutils for arm-none-eabi, aarch64-linux-gnu and riscv64-unknown-elf. Usage: node tests/generate-macros.mjs
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const M = '.macro m a b=9 c=8\n.ascii "<\\a|\\b|\\c>"\n.endm\n'
/** Only data and directives, so that they mean the same everywhere. */
const shared = [
  ...['1 2 3', '1 + 2, 3', '1 -2', '4 - 1', '1, -2', '[r0, 4]', '(1, 2)', '"r0, r1", 2', '"x y"', 'b=1, a=2', '5, c=3', '1,,2', 'a = 5, b= 6', 'a:b c', '4(sp), 1', 'x0! x1', '"a" "b"', '1 % 2', ''].map((a) => `${M}m ${a}`),
  '.macro Mm Aa\n.word \\Aa\n.endm\nmM 3\nMM 4', '.macro m a, b:vararg\n.word \\a\n.word \\b\n.endm\nm 1, 2, 3 , 4', '.macro m a\n.ascii "\\a\\().4s"\n.endm\nm v0',
  '.macro m\n.word \\@\n.endm\nm\nm\n.macro n\nm\n.word \\@\n.endm\nn\nm', '.macro m a\n.word 1\n.if \\a\n.exitm\n.endif\n.word 2\n.endm\nm 1\nm 0',
  '.macro s f=0,t=3\n.word \\f\n.if \\t-\\f\ns "(\\f+1)",\\t\n.endif\n.endm\ns', '.macro m a = 4, b= 5\n.word \\a,\\b\n.endm\nm', '.macro m, a, b\n.word \\a,\\b\n.endm\nm 1 2',
  '.macro v\n.rept 3\n.byte 1\n.exitm\n.endr\n.byte 2\n.endm\nv\n.byte 0, 0', '.macro m\n.word 1\n.endm\nm\n.purgem m\n.macro m\n.word 2\n.endm\nm',
  '.set i,0\n.rept 3\n.word i\n.set i,i+1\n.endr\n.word i', 'i = 1\n.rept 4\n.word i * 3\ni = i * 2\n.endr', '.rept 0\n.word 1\n.endr\n.word 2', '.rept 2\n.rept 2\n.word 7\n.endr\n.word 8\n.endr',
  `${M}.irp r,1,2,3\nm \\r\n.endr\n.irp r 4 5,6\nm \\r\n.endr\n.irpc c,678\nm \\c\n.endr\n.irp r\nm \\r\n.endr`, '.macro m x\n.irp r,1,2\n.word \\r*\\x\n.endr\n.endm\nm 10',
  '.word 1==1, 1==2, 1<2, 2>=3, 1!=2, 1<>1, 1&&2, 0||0, 3||0, !5, !0, 2<=2, 3>2', '.word 1+1==2, 2==1+1, 1|2==3, 1==1&&0==0, 0&&0||1, 1||0&&0, 1<2+5, 4-1<2, -1<1',
  '.set A,3\n.if A==3\n.word 1\n.elseif 1\n.word 2\n.else\n.word 3\n.endif\n.ifdef B\n.word 4\n.else\n.word 5\n.endif\n.ifndef B\n.word 6\n.endif\n.ifeq A-3\n.word 7\n.endif\n.ifgt A\n.word 8\n.endif\n.iflt A\n.word 9\n.endif\n.ifge A-3\n.word 10\n.endif\n.ifle A\n.word 11\n.endif',
  '.set A,2\n.if A==1\n.word 1\n.elseif A==2\n.word 2\n.elseif A==2\n.word 3\n.else\n.word 4\n.endif', '.if 0\n.macro z\n.endm\n.if 1\n.word 1\n.else\n.word 2\n.endif\n.else\n.word 3\n.endif',
  '.macro m a\n.ifb \\a\n.word 1\n.else\n.word 2\n.endif\n.ifnb \\a\n.word 3\n.endif\n.ifc \\a,foo\n.word 4\n.endif\n.ifnc \\a,foo\n.word 5\n.endif\n.endm\nm\nm foo\nm bar',
  'a: .word 0\n.ifdef a\n.word 2\n.endif\n.ifdef zz\n.word 3\n.endif\nzz:', '.word x\n.set x,1\n.word x\n.set x,2\n.word x', '.macro f name\n.global \\name\n\\name: .word 5\n.endm\nq: f foo\n.word foo - q',
  '.macro w\n.Lx\\@: .word .Lx\\@ - q\n.endm\nq: w\nw', 'a: .rept 2\n.word 1\n.endr\n.word a', '.macro e a; .word \\a; .word \\a+1; .endm; e 3; e 4',
  '.macro t s:req, n=2\n.rept \\n\n.asciz "\\s"\n.endr\n.endm\nt "a, b"\nt n=1, s=x', '.word 1\n.end\n.endm\n.if 1',
  // GNU as for RISC-V would fill up the section with a compressed nop.
].map((s) => (s.includes('.end\n') ? s : `${s}\n.balign 4, 0`))
const HEAD = '.syntax unified\n.cpu cortex-a15\n.fpu neon-vfpv4\n.arm\n'
const arm = [
  'cnt .req r4\nmov cnt, #1\nMOV CNT, #1\nadd r0, cnt, cnt\npush {cnt, lr}\nldr r0, [cnt, cnt, lsl #2]\nldmia r0!, {cnt-r7}', 'c .req r4\n.unreq c\nc .req r5\nmov c, #1', 'c .req r4\nd1x .req c\nmov d1x, #1',
  '.set c, 5\nc .req r4\nmov c, #c\n.word c', 'f .req s3\nd .req d4\nq .req q5\nvadd.f32 f, f, f\nvadd.f64 d, d, d\nvadd.i32 q, q, q\nvmov.32 d[0], r0\nvpush {d-d6}',
  '.macro m a\nx\\a .req r\\a\nmov x\\a, #\\a\n.unreq x\\a\n.endm\nm 1\nm 2', '.macro m\n1: subs r0, #1\nbne 1b\n.endm\n1: m\nb 1b', '.set x, 1000000\nldr r0, =x\n.set x, 3000000\nldr r0, =x',
  '.macro m a b\nadd r0, \\a, \\b\n.endm\nm r1, #4 + 4\nm r1 r2\nm r1, r2', `${M}m {r0} r1\nm [r0] r1\nm r1 {r2}\n.align`, '.macro save r:vararg\npush {\\r}\n.endm\nsave r4, r5-r7, lr', '.macro nop\nmov r0, r1\n.endm\nnop',
  '.macro each op, regs:vararg\n.irp r, \\regs\n\\op \\r, \\r, #1\n.endr\n.endm\neach add, r0, r3\neach subs, r1', '.macro w\n.Lw\\@: subs r0, #1 @ count \\@\nbne .Lw\\@\n.endm\nw\nw',
].map((s) => HEAD + s)
const thumb = ['.macro inc r, by=1\nadds \\r, #\\by\n.endm\ninc r0\ninc r1, 300\ninc by=2, r=r3', '.macro minimum a, b\ncmp \\a, \\b\nit gt\nmovgt \\a, \\b\n.endm\nminimum r0, r1\nminimum r8 r9', 'p .req r1\nldrb r0, [p], #1\nstrd r2, p, [p, #8]\ntbb [pc, p]'].map((s) => `.syntax unified\n.cpu cortex-m4\n.thumb\n${s}`)
const a64 = [
  'v .req v3\nc .req x4\nw .req w5\nd .req d6\nq .req q7\nadd v.4s, v.4s, v.4s\nadd c, c, w, uxtw\nfadd d, d, d\nldr q, [c]\nmov v.s[1], w\nld1 {v.4s}, [c]\nldr C, [c, w, uxtw]',
  '.macro push2 a, b\nstp \\a, \\b, [sp, #-16]!\n.endm\npush2 x0, x1\npush2 x29 x30', '.macro sum n, t\nadd v\\n\\().\\t, v\\n\\().\\t, v0.\\t\n.endm\nsum 1, 4s\nsum 31, 16b', '.set i, 0\n.rept 3\nadd x0, x0, #i\n.set i, i + 1\n.endr\nldr x1, =i + 0x123456789',
  '.macro mov64 r, v\nmovz \\r, #(\\v) & 0xffff\n.if (\\v) >> 16\nmovk \\r, #((\\v) >> 16) & 0xffff, lsl #16\n.endif\n.endm\nmov64 x0, 5\nmov64 x1, 0x12345678',
]
const riscv = [
  '.macro push reg\naddi sp, sp, -4\nsw \\reg, 0(sp)\n.endm\npush ra\npush s0', '.macro load r, at\nlw \\r, \\at\n.endm\nload a0, 4(sp)\nload a1 8(sp)', '.irp r, s0, s1, s2\nsw \\r, 0(sp)\n.endr',
  '.macro repeat n # how often\n1: addi a0, a0, -1\nbnez a0, 1b\n.if \\n > 1\nnop\n.endif\n.endm\nrepeat 1\nrepeat 2',
]
const TOOLS = { arm: ['arm-none-eabi-', [], ['-Ttext=0x8000']], a64: ['aarch64-linux-gnu-', [], ['-Ttext=0x400000']], rv32: ['riscv64-unknown-elf-', ['-march=rv32im', '-mabi=ilp32'], ['-melf32lriscv', '--no-relax', '-Ttext=0x10000']] }
const dir = mkdtempSync(join(tmpdir(), 'macros-'))
const out = []
try {
  const file = (n) => join(dir, n)
  for (const [arch, list] of [['arm', [...shared.map((s) => HEAD + s), ...arm, ...thumb]], ['a64', [...shared, ...a64]], ['rv32', [...shared, ...riscv]]]) for (const source of list) {
    const [prefix, as, ld] = TOOLS[arch]
    writeFileSync(file('a.s'), `${source}\n`)
    try {
      execFileSync(`${prefix}as`, [...as, file('a.s'), '-o', file('a.o')], { stdio: 'pipe' })
      execFileSync(`${prefix}ld`, [...ld, '-e0', file('a.o'), '-o', file('a.elf')], { stdio: 'pipe' })
      execFileSync(`${prefix}objcopy`, ['-O', 'binary', '-j', '.text', file('a.elf'), file('a.bin')], { stdio: 'pipe' })
    } catch (e) { throw new Error(`${arch}:\n${source}\n${e.stderr}`) }
    out.push([arch, source, readFileSync(file('a.bin')).toString('hex')])
  }
} finally { rmSync(dir, { recursive: true }) }
writeFileSync(new URL('./fixtures/macros.json', import.meta.url), `[\n${out.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`)
console.log(`${out.length} programs`)
