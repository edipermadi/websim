// Regenerates fixtures/encodings-rv32.json and encodings-rv32-bits.json: [source, hex bytes from GNU as + ld], or the error from as.
// Needs riscv64-unknown-elf binutils. Usage: node tests/generate-encodings-rv32.mjs
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const cases = []
const add = (...xs) => cases.push(...xs)
for (const m of ['add', 'sub', 'sll', 'slt', 'sltu', 'xor', 'srl', 'sra', 'or', 'and', 'mul', 'mulh', 'mulhsu', 'mulhu', 'div', 'divu', 'rem', 'remu']) add(`${m} a0, a1, a2`, `${m} x31, x1, x16`, `${m} zero, t6, s11`, `${m} a0, a1, 5`, `${m} a0, a1`)
for (const m of ['addi', 'slti', 'sltiu', 'xori', 'ori', 'andi']) add(`${m} a0, a1, 0`, `${m} t3, s0, 2047`, `${m} fp, tp, -2048`, `${m} a0, a1, -1`, `${m} a0, a1, 0xffffffff`, `${m} a0, a1, 0xfffff800`, `${m} a0, a1, 2048`, `${m} a0, a1, -2049`, `${m} a0, a1, 0xfff`, `${m} a0, a1, a2`)
for (const m of ['slli', 'srli', 'srai']) add(`${m} a0, a1, 0`, `${m} a0, a1, 1`, `${m} s11, t6, 31`, `${m} a0, a1, 32`, `${m} a0, a1, -1`)
for (const m of ['lb', 'lh', 'lw', 'lbu', 'lhu', 'sb', 'sh', 'sw']) add(`${m} a0, 0(a1)`, `${m} a0, (a1)`, `${m} t6, 2047(sp)`, `${m} s1, -2048(gp)`, `${m} a0, -4(s0)`, `${m} a0, 2048(a1)`, `${m} a0, a1`, `${m} a0, 4+4*2(sp)`)
for (const m of ['beq', 'bne', 'blt', 'bge', 'bltu', 'bgeu', 'bgt', 'ble', 'bgtu', 'bleu']) add(`${m} a0, a1, x; nop; x: nop`, `x: nop; ${m} s11, t6, x`, `${m} a0, a1, x; .space 4088; x: nop`, `${m} a0, a1, x; .space 4092; x: nop`, `x: .space 4096; ${m} a0, a1, x`, `x: .space 4100; ${m} a0, a1, x`)
for (const m of ['beqz', 'bnez', 'blez', 'bgez', 'bltz', 'bgtz']) add(`${m} a0, x; nop; x: nop`, `x: .space 5000; ${m} t0, x`)
for (const m of ['lui', 'auipc']) add(`${m} a0, 0`, `${m} a0, 1`, `${m} t6, 0xfffff`, `${m} a0, 0x12345`, `${m} a0, 0x100000`, `${m} a0, -1`)
for (const v of ['0', '1', '-1', '2047', '2048', '-2048', '-2049', '4096', '0x1000', '0x12345678', '0x12345800', '0x12345fff', '0x7fffffff', '0x80000000', '0xffffffff', '0xfffff800', '0xfffff7ff', '-0x80000000', '65535', "'A'", '1<<20', '(3+4)*2', '0x7ffff800', '0b1010', '010']) add(`li a0, ${v}`)
for (const m of ['mv', 'not', 'neg', 'seqz', 'snez', 'sltz', 'sgtz', 'sext.b', 'sext.h', 'zext.b', 'zext.h']) add(`${m} a0, a1`, `${m} t6, t6`)
add('nop', 'ret', 'ecall', 'ebreak', 'unimp', 'fence', 'fence rw, w', 'fence iorw, iorw', 'fence r, rw', 'fence w, r', 'fence wr, r', 'sgt a0, a1, a2', 'sgtu a0, a1, a2', 'move a0, a1', 'nop a0', 'addi a0, 5', 'mv a0', 'foo a0',
  'jal x; nop; x: nop', 'jal t0, x; nop; x: nop', 'x: nop; jal zero, x', 'x: j x', 'j x; .space 60000; x: nop', 'x: .space 60000; j x', 'call x; nop; x: ret', 'tail x; nop; x: ret', 'x: nop; call x', 'j .', 'j . + 8; nop; nop', 'beq a0, a1, . + 8; nop; nop',
  'jalr a0', 'jalr 4(a0)', 'jalr a1, a0', 'jalr a1, a0, 4', 'jalr a1, 4(a0)', 'jalr a1, (a0)', 'jr a0', 'jr 4(a0)', 'jr a0, 4', 'jr -2048(ra)',
  'la a0, x; nop; x: nop', 'x: nop; la a0, x', 'lla a0, x; nop; x: nop', 'la a0, x; .space 4000; x: nop', 'la a0, d; .data; .word 1; d: .word 2', 'la a0, d + 4; .data; d: .word 2, 3', 'la a0, b; .data; .word 1, 2; .bss; b: .space 4',
  'lw a0, d; .data; d: .word 2', 'lbu a0, d; .data; .byte 1; d: .byte 2', 'sw a0, d, t0; .data; d: .word 2', 'sb a0, d + 3, t1; .data; d: .word 2', 'sw a0, d; .data; d: .word 2',
  'lui a0, %hi(d); addi a0, a0, %lo(d); lw a1, %lo(d + 4)(a0); .data; .space 2048; d: .word 1, 2', 'lui a0, %hi(d); sw a1, %lo(d)(a0); .data; .space 2044; d: .word 1',
  '1: auipc a0, %pcrel_hi(d); lw a1, %pcrel_lo(1b)(a0); .data; .space 3000; d: .word 1', 'h: auipc a0, %pcrel_hi(d); nop; addi a1, a0, %pcrel_lo(h); .data; d: .word 1',
  '1: nop; j 1b; j 1f; 1: nop; bne a0, a1, 1b', '1: 1: nop; j 1b', 'm: .ascii "abcd"; .equ n, . - m; nop; nop; li a0, n', 'm: .ascii "abcd"; n = . - m; nop; addi a0, a0, n; .word n', '1: .word 1, 2; .equ n, . - 1b; 1: nop; li a0, n', 'nop; .data; m: .word 1, 2; .equ k, . - m; .text; li a0, k', 'beq a0, a1, x; .space 5000; m: .word 1; x: nop; .equ n, . - m; li a0, n', '.equ N, 5; li a0, N*2+1; addi a0, a0, N; andi a1, a1, ~N; .word N', '.set N, 3; addi a0, a0, -N',
  '.byte 1, 2, 3, 4; .align 2; .half 0x1234, -1; .word -2; .ascii "ab\\n"; .asciz "cdef"; .balign 8; nop', 'nop; .align 4; nop', '.byte 1; .half 2; .byte 3; .align 3; nop', '.word x, x + 4; x: nop', '.byte 1; .word 2; .byte 3, 4, 5; .align 2; nop', '.string "a#b"; nop # comment', '.p2align 3; nop; .space 8, 0xff; .balign 4; nop', '.fill 4, 2, 0x1234; .align 2; nop',
  '.option arch, +zbb; sext.b a0, a1', '.option push; .option arch, +zbb; zext.h a0, a1; .option pop; zext.h a0, a1', '.option arch, +b; sext.h a0, a1', '.attribute arch, "rv32im_zbb"; sext.b a0, a1', '.option norvc; nop',
  'nop // c', 'li a0, x; x: nop', 'lw a0, 4[a1]', 'add x32, x1, x2')

const dir = mkdtempSync(join(tmpdir(), 'enc-'))
const run = promisify(execFile)
async function assembleOne(src, k, march) {
  const f = join(dir, `case_${k}`)
  writeFileSync(`${f}.s`, `${src.replaceAll('; ', '\n')}\n`)
  try {
    await run('riscv64-unknown-elf-as', [`-march=${march}`, '-mabi=ilp32', '-o', `${f}.o`, `${f}.s`])
    // Without --no-relax-gp, the linker would use gp for addresses near the start of .data.
    await run('riscv64-unknown-elf-ld', ['-m', 'elf32lriscv', '--no-relax-gp', '-Ttext=0x10000', '-Tdata=0x20000000', '-e', '0x10000', '-o', `${f}.elf`, `${f}.o`])
    await run('riscv64-unknown-elf-objcopy', ['-O', 'binary', '-j', '.text', `${f}.elf`, `${f}.bin`])
    // Long padded programs are stored without their zero filler.
    return readFileSync(`${f}.bin`).toString('hex').replace(/(00){64,}/g, (z) => `<${z.length / 2}>`)
  } catch (e) {
    return `error: ${String(e.stderr ?? e).split('\n').filter((l) => /Error/.test(l)).map((l) => l.replace(/^.*?Error: /, '')).join('; ')}`
  }
}
async function generate(file, list, march) {
  const todo = [...new Set(list)]
  const out = new Array(todo.length)
  let next = 0
  await Promise.all(Array.from({ length: 6 }, async () => { while (next < todo.length) { const k = next++; out[k] = [todo[k], await assembleOne(todo[k], k, march)] } }))
  writeFileSync(new URL(`./fixtures/${file}`, import.meta.url), `[\n${out.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`)
  console.log(`${file}: ${out.length} cases, ${out.filter(([, h]) => h.startsWith('error')).length} rejected by as`)
}
await generate('encodings-rv32.json', cases, 'rv32im')

// Bit manipulation and conditional zero. The names that also exist without Zbb are single instructions here.
const bits = []
for (const m of ['sh1add', 'sh2add', 'sh3add', 'andn', 'orn', 'xnor', 'min', 'minu', 'max', 'maxu', 'rol', 'ror', 'bset', 'bclr', 'binv', 'bext', 'czero.eqz', 'czero.nez']) bits.push(`${m} a0, a1, a2`, `${m} x31, x1, x16`, `${m} zero, t6, s0`, `${m} a0, a1, 5`, `${m} a0, a1`)
for (const m of ['rori', 'bseti', 'bclri', 'binvi', 'bexti']) bits.push(`${m} a0, a1, 0`, `${m} s11, t6, 31`, `${m} a0, a1, 32`, `${m} a0, a1, -1`, `${m} a0, a1, a2`)
for (const m of ['clz', 'ctz', 'cpop', 'sext.b', 'sext.h', 'zext.h', 'orc.b', 'rev8', 'zext.b']) bits.push(`${m} a0, a1`, `${m} t6, s0`, `${m} a0, a1, a2`, `${m} a0, 5`)
bits.push('.option arch, -zbb; sext.b a0, a1; .option arch, +zbb; sext.b a0, a1', '.option push; .option arch, -zbb; zext.h a0, a1; .option pop; zext.h a0, a1', '.option arch, rv32im; sext.h a0, a1', '.option arch, rv32im_zbb; sext.h a0, a1', '.option pop; nop')
await generate('encodings-rv32-bits.json', bits, 'rv32im_zba_zbb_zbs_zicond')
rmSync(dir, { recursive: true })
