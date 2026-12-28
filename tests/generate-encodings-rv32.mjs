// Regenerates fixtures/encodings-rv32.json, encodings-rv32-a.json, encodings-rv32-bits.json, encodings-rv32-c.json, encodings-rv32-f.json, encodings-rv32-d.json, encodings-rv32-h.json, encodings-rv32-zcb.json, encodings-rv32-s.json and encodings-rv32-v.json: [source, hex bytes from GNU as + ld], or the error from as.
// Needs riscv64-unknown-elf binutils. Usage: node tests/generate-encodings-rv32.mjs [file ...]
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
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
  if (only.length && !only.includes(file)) return
  const todo = [...new Set(list)]
  const out = new Array(todo.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.max(2, availableParallelism() - 2) }, async () => { while (next < todo.length) { const k = next++; out[k] = [todo[k], await assembleOne(todo[k], k, march)] } }))
  writeFileSync(new URL(`./fixtures/${file}`, import.meta.url), `[\n${out.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`)
  console.log(`${file}: ${out.length} cases, ${out.filter(([, h]) => h.startsWith('error')).length} rejected by as`)
}
/** With names of files as arguments, only those are made. */
const only = process.argv.slice(2)
await generate('encodings-rv32.json', cases, 'rv32im')

// Bit manipulation and conditional zero. The names that also exist without Zbb are single instructions here.
const bits = []
for (const m of ['sh1add', 'sh2add', 'sh3add', 'andn', 'orn', 'xnor', 'min', 'minu', 'max', 'maxu', 'rol', 'ror', 'bset', 'bclr', 'binv', 'bext', 'czero.eqz', 'czero.nez']) bits.push(`${m} a0, a1, a2`, `${m} x31, x1, x16`, `${m} zero, t6, s0`, `${m} a0, a1, 5`, `${m} a0, a1`)
for (const m of ['rori', 'bseti', 'bclri', 'binvi', 'bexti']) bits.push(`${m} a0, a1, 0`, `${m} s11, t6, 31`, `${m} a0, a1, 32`, `${m} a0, a1, -1`, `${m} a0, a1, a2`)
for (const m of ['clz', 'ctz', 'cpop', 'sext.b', 'sext.h', 'zext.h', 'orc.b', 'rev8', 'zext.b']) bits.push(`${m} a0, a1`, `${m} t6, s0`, `${m} a0, a1, a2`, `${m} a0, 5`)
for (const m of ['clmul', 'clmulh', 'clmulr']) bits.push(`${m} a0, a1, a2`, `${m} x31, x1, x16`, `${m} zero, t6, s0`, `${m} a0, a1, 5`, `${m} a0, a1`)
bits.push('.option arch, -zbb; sext.b a0, a1; .option arch, +zbb; sext.b a0, a1', '.option push; .option arch, -zbb; zext.h a0, a1; .option pop; zext.h a0, a1', '.option arch, rv32im; sext.h a0, a1', '.option arch, rv32im_zbb; sext.h a0, a1', '.option pop; nop')
await generate('encodings-rv32-bits.json', bits, 'rv32im_zba_zbb_zbc_zbs_zicond')

// Atomic instructions.
const atomic = []
for (const m of ['lr.w', 'sc.w', 'amoswap.w', 'amoadd.w', 'amoxor.w', 'amoand.w', 'amoor.w', 'amomin.w', 'amomax.w', 'amominu.w', 'amomaxu.w']) for (const end of ['', '.aq', '.rl', '.aqrl', '.rlaq']) {
  const values = m === 'lr.w' ? ['a0', 't6', 'zero'] : ['a0, a1', 't6, s0', 'zero, x16']
  atomic.push(`${m}${end} ${values[0]}, (a2)`, `${m}${end} ${values[1]}, (x31)`, `${m}${end} ${values[2]}, 0(sp)`)
  if (!end) atomic.push(`${m} ${values[0]}, 4(a2)`, `${m} ${values[0]}, a2`, `${m} ${values[0]}`, `${m} ${values[0]}, a1, (a2)`, `${m} (a2)`, `${m} ${values[0]}, x`, `${m} fa0, (a2)`, `.option rvc; ${m} ${values[0]}, (a2); ecall`)
}
await generate('encodings-rv32-a.json', atomic, 'rv32ima')

// With compressed instructions: those written as such, and those that as chooses itself.
const short = ['nop', 'ret', 'ebreak', 'ecall', 'fence', 'jr a0', 'jr 0(a0)', 'jr 4(a0)', 'jalr a0', 'jalr ra', 'jalr ra, a0', 'jalr ra, 0(a0)', 'jalr zero, 0(ra)', 'jalr 0(a0)', 'c.nop', 'c.nop 5', 'c.nop -32', 'c.nop 0', 'c.nop 32', 'c.ebreak', 'c.jr ra', 'c.jr zero', 'c.jalr t0', 'c.jalr zero', 'c.jr a0, a1', 'c.neg a0']
const few = ['a0, a1', 'a0, a0', 'a0, zero', 'zero, a0', 't0, a1', 'a0, t0', 's0, a5', 'sp, sp', 'a0, 3']
for (const m of ['c.mv', 'c.add', 'c.sub', 'c.and', 'c.or', 'c.xor', 'mv', 'not', 'neg', 'seqz', 'sext.b', 'zext.h', 'zext.b']) short.push(...few.map((x) => `${m} ${x}`))
for (const m of ['add', 'sub', 'and', 'or', 'xor', 'sll', 'slt', 'mul']) short.push(...['a0, a0, a1', 'a0, a1, a0', 'a0, a1, a2', 'a0, zero, a1', 'a0, a1, zero', 'a0, a0, zero', 'a0, zero, a0', 'a0, zero, zero', 'zero, a0, a1', 'zero, zero, a0', 't0, t0, a0', 't0, a0, t0', 'a0, a0, t0', 'a0, a0, a0', 'a0, a0, 5'].filter((x) => m !== 'mul' || !/5/.test(x)).map((x) => `${m} ${x}`))
const sizes = [0, 1, 4, 8, 16, 18, 31, 32, 48, 63, 64, 124, 128, 252, 256, 496, 512, 1020, 1024, -1, -16, -32, -33, -48, -496, -512, -528]
for (const m of ['addi', 'andi', 'ori']) for (const r of ['a0, a0', 'a0, a1', 'a0, zero', 'zero, zero', 'zero, a0', 'sp, sp', 'a0, sp', 't0, sp', 't0, t0', 'sp, a0']) short.push(...sizes.map((n) => `${m} ${r}, ${n}`))
for (const m of ['c.addi', 'c.li', 'c.andi', 'c.addi16sp', 'li']) for (const r of ['a0', 't0', 'sp', 'zero']) short.push(...sizes.map((n) => `${m} ${r}, ${n}`))
for (const r of ['a0, sp', 't0, sp', 'a0, a1']) short.push(...sizes.map((n) => `c.addi4spn ${r}, ${n}`))
for (const m of ['slli', 'srli', 'srai']) short.push(...['a0, a0', 't0, t0', 'a0, a1', 'zero, zero'].flatMap((r) => [0, 1, 7, 31].map((n) => `${m} ${r}, ${n}`)), ...['a0', 't0', 'zero'].flatMap((r) => [0, 1, 31, 32].map((n) => `c.${m} ${r}, ${n}`)))
for (const m of ['lui', 'c.lui']) for (const r of ['a0', 't0', 'sp', 'zero']) short.push(...['0', '1', '31', '32', '0xfffff', '0xfffe0', '0xfffdf', '-1'].map((n) => `${m} ${r}, ${n}`))
for (const m of ['lw', 'sw', 'c.lw', 'c.sw', 'c.lwsp', 'c.swsp', 'lb', 'sh']) for (const r of ['a0', 't0', 'zero']) for (const b of ['a1', 'sp', 't1']) short.push(...[0, 2, 4, 64, 124, 128, 252, 256, -4].map((n) => `${m} ${r}, ${n}(${b})`))
short.push('lw a0, (sp)', 'c.lw a0, (a1)', 'c.lwsp a0, 0', 'c.lw a0, a1')
for (const v of ['0x1000', '0x1001', '0x1f000', '0x20000', '0x10fff', '-4096', '0x12345678', '0xfffe0000', '0xfffff800', '0x1f7ff', '0x1f800']) short.push(`li a0, ${v}`, `li sp, ${v}`)
for (const m of ['beqz a0,', 'bnez a5,', 'beqz t0,', 'beq a0, zero,', 'beq zero, a0,', 'bne a0, a1,', 'blez a0,', 'c.beqz a0,', 'c.bnez s0,', 'c.beqz t0,', 'j', 'jal', 'jal ra,', 'jal zero,', 'jal t0,', 'call', 'tail', 'c.j', 'c.jal']) {
  // The linker shortens call and tail, and is careful close to the limit.
  for (const n of [0, 2, 250, 252, 254, 2042, 2044, 2046, 4090, 4096, 5000]) if (n < 2000 || !/call|tail/.test(m)) short.push(`${m} x; .space ${n}; x: nop`)
  for (const n of [0, 254, 256, 258, 2046, 2048, 2050, 4096, 4098]) if (n < 2047 || !/call|tail/.test(m)) short.push(`x: .space ${n}; ${m} x`)
}
short.push('beqz a0, y; .space 250; j x; y: nop; .space 2040; x: nop', 'x: beqz a0, y; .space 252; y: j x; nop; beqz a1, x', 'x: nop; add a0, a1, a2; bnez a0, x; j x', '1: addi a0, a0, -1; bnez a0, 1b; ret',
  'la a0, x; nop; x: nop', 'nop; la a0, x; x: nop', 'lw a0, d; .data; d: .word 1', 'sw a0, d, t0; .data; d: .word 1', 'lui a0, %hi(d); addi a0, a0, %lo(d); lw a1, %lo(d)(a0); .data; d: .word 1', 'nop; h: auipc a0, %pcrel_hi(d); addi a0, a0, %pcrel_lo(h); .data; d: .word 1',
  'nop; .align 3; add a0, a1, a2', 'nop; .align 2; ecall', 'nop; .word 7; ecall', '.byte 1, 2; ecall', 'nop; m: .half 1; .equ n, . - m; li a0, n; ecall', 'j . + 2; ecall', 'j . + 1', 'nop; li a0, 5; .word x; x: ecall',
  '.option norvc; nop; .option rvc; nop; ecall', '.option push; .option norvc; nop; .option pop; nop; ecall', '.option arch, -c; nop; ecall', '.option arch, rv32im; nop; ecall', '.option arch, rv32imc_zbb; nop; sext.b a0, a0; ecall', '.option norvc; nop; .option rvc; nop; .option norvc; .align 3; ecall', '.option arch, rv32im_zicond; nop; ecall', '.option norvc; nop; unimp', 'unimp; ecall',
  'call f; call f; li a7, 10; ecall; f: addi sp, sp, -16; sw ra, 12(sp); lw ra, 12(sp); addi sp, sp, 16; ret')
await generate('encodings-rv32-c.json', short, 'rv32imc')

// Floating point, and the control and status registers that belong to it.
const real = []
const modes = ['', ', rne', ', rtz', ', rdn', ', rup', ', rmm', ', dyn', ', foo']
for (const m of ['fadd.s', 'fsub.s', 'fmul.s', 'fdiv.s']) real.push(...modes.map((r) => `${m} fa0, fa1, fa2${r}`), `${m} f31, ft0, fs11`, `${m} fa0, a1, fa2`, `${m} fa0, fa1`)
for (const m of ['fmadd.s', 'fmsub.s', 'fnmsub.s', 'fnmadd.s']) real.push(...modes.map((r) => `${m} fa0, fa1, fa2, fa3${r}`), `${m} ft11, ft10, ft9, ft8`, `${m} fa0, fa1, fa2, a3`, `${m} fa0, fa1, fa2`)
for (const m of ['fsqrt.s', 'fcvt.w.s', 'fcvt.wu.s', 'fcvt.s.w', 'fcvt.s.wu']) for (const r of ['fa0, fa1', 'fa0, a1', 'a0, fa1', 'a0, a1']) real.push(...modes.map((x) => `${m} ${r}${x}`))
for (const m of ['fsgnj.s', 'fsgnjn.s', 'fsgnjx.s', 'fmin.s', 'fmax.s', 'feq.s', 'flt.s', 'fle.s', 'fgt.s', 'fge.s']) for (const r of ['fa0, fa1, fa2', 'a0, fa1, fa2', 't6, ft11, fs11', 'fa0, fa1', 'fa0, fa1, fa2, rtz', 'a0, fa1, 1']) real.push(`${m} ${r}`)
for (const m of ['fmv.s', 'fneg.s', 'fabs.s', 'fmv.x.w', 'fmv.w.x', 'fmv.x.s', 'fmv.s.x', 'fclass.s']) for (const r of ['fa0, fa1', 'fa0, a1', 'a0, fa1', 'a0, a1', 'fa0']) real.push(`${m} ${r}`)
for (const m of ['flw', 'fsw']) real.push(...['fa0, 4(a1)', 'ft0, (sp)', 'fs11, -2048(t6)', 'fa0, 2048(a1)', 'a0, 0(a1)', 'fa0, 0(fa1)', 'fa0, x', 'fa0, x, t0; .data; .word 1; x: .float 1.5', 'fa0, x, ft0; .data; x: .float 1.5'].map((r) => `${m} ${r}`))
for (const m of ['csrrw', 'csrrs', 'csrrc', 'csrrwi', 'csrrsi', 'csrrci']) for (const r of ['a0, fcsr, a1', 'a0, frm, 1', 'zero, fflags, 31', 'a0, 3, 0', 'a0, 0x300, zero', 'a0, fcsr, 32', 'a0, fcsr, -1', 'a0, foo, a1', 'a0, fcsr', 'a0, 4096, a1']) real.push(`${m} ${r}`)
for (const m of ['csrw', 'csrs', 'csrc', 'csrwi', 'csrsi', 'csrci']) real.push(`${m} fcsr, a0`, `${m} frm, 2`, `${m} fcsr`)
real.push('csrr a0, fcsr', 'csrr a0, frm', 'csrr fcsr, a0', ...['mstatus', 'misa', 'mie', 'mtvec', 'mcounteren', 'mstatush', 'mscratch', 'mepc', 'mcause', 'mtval', 'mip', 'pmpcfg0', 'pmpcfg3', 'pmpaddr0', 'pmpaddr15', 'mcycle', 'minstret', 'mcycleh', 'minstreth', 'mvendorid', 'marchid', 'mimpid', 'mhartid', 'cycle', 'time', 'instret', 'cycleh', 'timeh', 'instreth'].map((r) => `csrr a0, ${r}`), 'mret', 'wfi', 'mret a0', 'wfi 1', 'csrw mtvec, t0', 'csrrw sp, mscratch, sp', 'csrsi mstatus, 8',
  ...['rdcycle', 'rdcycleh', 'rdtime', 'rdtimeh', 'rdinstret', 'rdinstreth'].flatMap((m) => [`${m} a0`, m]), 'frcsr a0', 'frrm t0', 'frflags t6', 'frcsr')
for (const m of ['fscsr', 'fsrm', 'fsflags', 'fsrmi', 'fsflagsi']) real.push(`${m} a0`, `${m} a0, a1`, `${m} 1`, `${m} a0, 1`, m)
real.push('.float 1.5, -2, 1e10, 0.1, -0.0, .5, 3., 1e-45, 3.4028235e38, 1.17549435e-38', '.float inf, -inf', '.single 2.5', 'fli.s fa0, 1.0', '.option arch, +f; fmv.s fa0, fa1')
for (const m of ['flw', 'fsw', 'c.flw', 'c.fsw', 'c.flwsp', 'c.fswsp']) for (const r of ['fa0', 'ft0', 'fs1']) for (const b of ['a1', 'sp', 't1']) real.push(...[0, 2, 4, 124, 128, 252, 256].map((n) => `.option rvc; ${m} ${r}, ${n}(${b}); ecall`))
await generate('encodings-rv32-f.json', real, 'rv32imf_zicsr')

// Double precision.
const double = []
for (const m of ['fadd.d', 'fsub.d', 'fmul.d', 'fdiv.d']) double.push(...modes.map((r) => `${m} fa0, fa1, fa2${r}`), `${m} f31, ft0, fs11`, `${m} fa0, a1, fa2`, `${m} fa0, fa1`)
for (const m of ['fmadd.d', 'fmsub.d', 'fnmsub.d', 'fnmadd.d']) double.push(...modes.map((r) => `${m} fa0, fa1, fa2, fa3${r}`), `${m} ft11, ft10, ft9, ft8`, `${m} fa0, fa1, fa2, a3`, `${m} fa0, fa1, fa2`)
for (const m of ['fsqrt.d', 'fcvt.s.d', 'fcvt.d.s', 'fcvt.w.d', 'fcvt.wu.d', 'fcvt.d.w', 'fcvt.d.wu']) for (const r of ['fa0, fa1', 'fa0, a1', 'a0, fa1', 'a0, a1']) double.push(...modes.map((x) => `${m} ${r}${x}`))
for (const m of ['fsgnj.d', 'fsgnjn.d', 'fsgnjx.d', 'fmin.d', 'fmax.d', 'feq.d', 'flt.d', 'fle.d', 'fgt.d', 'fge.d']) for (const r of ['fa0, fa1, fa2', 'a0, fa1, fa2', 't6, ft11, fs11', 'fa0, fa1', 'fa0, fa1, fa2, rtz', 'a0, fa1, 1']) double.push(`${m} ${r}`)
for (const m of ['fmv.d', 'fneg.d', 'fabs.d', 'fclass.d', 'fmv.x.d', 'fmv.d.x']) for (const r of ['fa0, fa1', 'fa0, a1', 'a0, fa1', 'a0, a1', 'fa0']) double.push(`${m} ${r}`)
for (const m of ['fld', 'fsd']) double.push(...['fa0, 8(a1)', 'ft0, (sp)', 'fs11, -2048(t6)', 'fa0, 2048(a1)', 'a0, 0(a1)', 'fa0, 0(fa1)', 'fa0, x', 'fa0, x, t0; .data; .double 1; x: .double 1.5', 'fa0, x, ft0; .data; x: .double 1.5'].map((r) => `${m} ${r}`))
double.push('.double 1.5, -2, 1e10, 0.1, -0.0, .5, 3., 5e-324, 1.7976931348623157e308, 2.2250738585072014e-308', '.double inf, -inf', '.option arch, +d; fmv.d fa0, fa1')
for (const m of ['fld', 'fsd', 'c.fld', 'c.fsd', 'c.fldsp', 'c.fsdsp']) for (const r of ['fa0', 'ft0', 'fs1']) for (const b of ['a1', 'sp', 't1']) double.push(...[0, 4, 8, 248, 256, 504, 512].map((n) => `.option rvc; ${m} ${r}, ${n}(${b}); ecall`))
await generate('encodings-rv32-d.json', double, 'rv32imfd_zicsr')

const half = ['fence.i', 'fence.i; ecall', 'fence.i a0', 'fence.i zero, zero']
for (const m of ['fadd.h', 'fsub.h', 'fmul.h', 'fdiv.h']) half.push(...modes.map((r) => `${m} fa0, fa1, fa2${r}`), `${m} f31, ft0, fs11`, `${m} fa0, a1, fa2`, `${m} fa0, fa1`)
for (const m of ['fmadd.h', 'fmsub.h', 'fnmsub.h', 'fnmadd.h']) half.push(...modes.map((r) => `${m} fa0, fa1, fa2, fa3${r}`), `${m} ft11, ft10, ft9, ft8`, `${m} fa0, fa1, fa2, a3`, `${m} fa0, fa1, fa2`)
for (const m of ['fsqrt.h', 'fcvt.s.h', 'fcvt.h.s', 'fcvt.d.h', 'fcvt.h.d', 'fcvt.w.h', 'fcvt.wu.h', 'fcvt.h.w', 'fcvt.h.wu']) for (const r of ['fa0, fa1', 'fa0, a1', 'a0, fa1', 'a0, a1']) half.push(...modes.map((x) => `${m} ${r}${x}`))
for (const m of ['fsgnj.h', 'fsgnjn.h', 'fsgnjx.h', 'fmin.h', 'fmax.h', 'feq.h', 'flt.h', 'fle.h', 'fgt.h', 'fge.h']) for (const r of ['fa0, fa1, fa2', 'a0, fa1, fa2', 't6, ft11, fs11', 'fa0, fa1', 'fa0, fa1, fa2, rtz', 'a0, fa1, 1']) half.push(`${m} ${r}`)
for (const m of ['fmv.h', 'fneg.h', 'fabs.h', 'fclass.h', 'fmv.x.h', 'fmv.h.x']) for (const r of ['fa0, fa1', 'fa0, a1', 'a0, fa1', 'a0, a1', 'fa0']) half.push(`${m} ${r}`)
for (const m of ['flh', 'fsh']) half.push(...['fa0, 2(a1)', 'ft0, (sp)', 'fs11, -2048(t6)', 'fa0, 2048(a1)', 'a0, 0(a1)', 'fa0, 0(fa1)', 'fa0, x', 'fa0, x, t0; .data; .half 1; x: .float16 1.5', 'fa0, x, ft0; .data; x: .float16 1.5'].map((r) => `${m} ${r}`))
half.push('.float16 1.5, -2, 65504, 0.1, -0.0, .5, 3., 6e-8, 6.1e-5', '.float16 inf, -inf', '.option arch, +zfh; fmv.h fa0, fa1')
await generate('encodings-rv32-h.json', half, 'rv32imfd_zicsr_zifencei_zfh')

// The line at the end keeps as from filling up the code.
const later = []
for (const m of ['c.lbu', 'c.lhu', 'c.lh', 'c.sb', 'c.sh', 'lbu', 'lhu', 'lh', 'lb', 'sb', 'sh']) for (const r of ['a0', 't0', 'zero']) for (const b of ['a5', 's0', 'sp', 't1']) later.push(...[0, 1, 2, 3, 4, -1, -2].map((n) => `${m} ${r}, ${n}(${b}); ecall`))
later.push('c.lbu a0, (a1); ecall', 'c.lbu a0, a1', 'c.sh a0, (a1); ecall')
for (const m of ['c.zext.b', 'c.sext.b', 'c.zext.h', 'c.sext.h', 'c.not']) later.push(...['a0', 's1', 't0', 'zero', 'a0, a0', '5'].map((r) => `${m} ${r}; ecall`))
for (const m of ['zext.b', 'sext.b', 'zext.h', 'sext.h', 'not']) later.push(...['a0, a0', 's1, s1', 'a0, a1', 't0, t0', 'zero, zero'].map((r) => `${m} ${r}; ecall`))
later.push(...['a0, a1', 'a0, a0', 'a0, t0', 't0, a0', 'a0', 'a0, 5'].map((r) => `c.mul ${r}; ecall`), ...['a0, a0, a1', 'a0, a1, a0', 'a0, a1, a2', 'a0, a0, a0', 'a0, a0, t0', 't0, t0, a0'].map((r) => `mul ${r}; ecall`))
later.push(...['a0, a0, 255', 'a0, a1, 255', 't0, t0, 255', 'a0, a0, 254', 'a0, a0, 15'].map((r) => `andi ${r}; ecall`), 'xori a0, a0, -1; ecall', 'lbu a0, x; x: ecall', 'lui a0, %hi(d); lbu a0, %lo(d)(a0); ecall; .data; d: .word 1')
const both = 'lbu a0, 0(a1); addi a0, a0, 1; ecall'
later.push(both, ...['.option arch, -zbb; sext.b a0, a0; zext.h a0, a0; ecall', `.option arch, -c; ${both}`, `.option arch, -zca; ${both}`, `.option arch, -zcb; ${both}`, `.option norvc; ${both}`, `.option norvc; nop; .option rvc; ${both}`, `.option arch, rv32im; ${both}`,
  `.option arch, rv32imc; ${both}`, `.option arch, rv32im; .option arch, +zcb; ${both}`, `.option arch, rv32im_zcb; ${both}`, `.option arch, rv32im_zcb; .option norvc; nop; .option rvc; ${both}`, `.option push; .option arch, rv32im; nop; .option pop; ${both}`])
await generate('encodings-rv32-zcb.json', later, 'rv32imc_zbb_zcb')

// Supervisor mode.
const supervisor = ['sret', 'mret', 'wfi', 'sret a0', 'sfence.vma', 'sfence.vma a0', 'sfence.vma zero, a1', 'sfence.vma a0, a1', 'sfence.vma t6, x31', 'sfence.vma a0, a1, a2', 'sfence.vma 5', 'sfence.vma a0, 5', 'sfence.vma fa0', '.option rvc; sfence.vma a0; sret; ecall']
for (const c of ['sstatus', 'sie', 'stvec', 'scounteren', 'sscratch', 'sepc', 'scause', 'stval', 'sip', 'satp', 'medeleg', 'mideleg']) supervisor.push(`csrr a0, ${c}`, `csrw ${c}, t6`, `csrsi ${c}, 2`, `csrrc a0, ${c}, a1`)
await generate('encodings-rv32-s.json', supervisor, 'rv32im_zicsr')

// Vectors.
const vector = ['vneg.v v1, v2', 'vneg.v v1, v2, v0.t', 'vnot.v v31, v30, v0.t', 'vnot.v v1, v2, v3', 'vneg.v v1', 'vid.v v1', 'vid.v v31, v0.t', 'vid.v v1, v2', 'csrr a0, vl', 'csrr a0, vtype', 'csrr a0, vlenb', 'csrw vstart, zero', 'csrwi vstart, 3']
for (const t of ['e8, m1, ta, ma', 'e16, mf2, tu, mu', 'e32, m8, ta, mu', 'e64, mf8, tu, ma', 'e8, mf4', 'e8', 'e16, m2, ta', 'e32, ta, ma', 'e32, ma', 'e128, m1', 'e32, m3', 'm1, e32', 'e32, m1, ma, ta', '0', '208', '255', '256', '1023', '1024', '2047', '2048', '-1', 'x'])
  for (const m of ['vsetvli a0, a1', 'vsetvli zero, t6', 'vsetivli a0, 4']) vector.push(`${m}, ${t}`)
vector.push('vsetivli a0, 31, e8, m1, ta, ma', 'vsetivli a0, 32, e8, m1, ta, ma', 'vsetivli a0, a1, e8, m1, ta, ma', 'vsetvli a0, 4, e8, m1, ta, ma', 'vsetvli a0, a1', 'vsetvl a0, a1, a2', 'vsetvl zero, zero, t6', 'vsetvl a0, a1, 5')
const places = ['v1, (a0)', 'v31, (x31), v0.t', 'v8, 0(a0)', 'v1, 4(a0)', 'v1, a0', 'a0, (a1)', 'v1', 'v1, (a0), a1', 'v1, (a0), v4', 'v31, (sp), t6, v0.t', 'v24, (t6), v16, v0.t', 'v1, (a0), v1', 'v32, (a0)', 'v0, (a0), v0.t', 'v1, (a0), v0']
for (const p of ['vl', 'vs']) {
  for (const n of [8, 16, 32, 64]) for (const m of [`e${n}`, `se${n}`, `uxei${n}`, `oxei${n}`, ...(p === 'vl' ? [`e${n}ff`, ...[1, 2, 4, 8].map((k) => `${k}re${n}`)] : [])]) vector.push(...places.map((r) => `${p}${m}.v ${r}`))
  for (const m of ['m', '1r', '2r', '4r', '8r']) vector.push(...places.map((r) => `${p}${m}.v ${r}`), `${p}${m}.v v16, (a0)`)
}
const both3 = ['v1, v2, v3', 'v31, v30, v29, v0.t', 'v1, v2, a0', 'v1, v2, x31, v0.t', 'v1, v2, 0', 'v1, v2, 15', 'v1, v2, 16', 'v1, v2, -16, v0.t', 'v1, v2, -17', 'v1, v2, 31', 'v1, v2, 32', 'v1, a0, v2', 'v1, t6, v31, v0.t', 'v1, v2', 'v0, v2, v3, v0.t', 'v0, v0, v0', 'a0, v1, v2', 'v1, v2, v3, v1']
for (const m of ['vadd', 'vsub', 'vrsub', 'vand', 'vor', 'vxor', 'vsll', 'vsrl', 'vsra', 'vminu', 'vmin', 'vmaxu', 'vmax', 'vmul', 'vmulh', 'vmulhsu', 'vmulhu', 'vdiv', 'vdivu', 'vrem', 'vremu', 'vmacc', 'vnmsac', 'vmadd', 'vnmsub']) for (const kind of ['vv', 'vx', 'vi']) vector.push(...both3.map((r) => `${m}.${kind} ${r}`))
for (const m of ['vzext.vf2', 'vzext.vf4', 'vzext.vf8', 'vsext.vf2', 'vsext.vf4', 'vsext.vf8', 'vmv.v.v', 'vmv.v.x', 'vmv.v.i', 'vmv.x.s', 'vmv.s.x', 'vmv1r.v', 'vmv2r.v', 'vmv4r.v', 'vmv8r.v']) vector.push(...['v8, v16', 'v31, v30, v0.t', 'v1, a0', 'a0, v1', 'v1, 15', 'v1, 16', 'v1, -16', 'v1, v2', 'v1'].map((r) => `${m} ${r}`))
for (const m of ['vmseq', 'vmsne', 'vmslt', 'vmsltu', 'vmsle', 'vmsleu', 'vmsgt', 'vmsgtu', 'vmsge', 'vmsgeu', 'vslideup', 'vslidedown', 'vslide1up', 'vslide1down', 'vrgather', 'vrgatherei16', 'vmadc', 'vmsbc', 'vadc', 'vsbc', 'vmerge']) for (const kind of ['vv', 'vx', 'vi']) {
  vector.push(...['v1, v2, v3', 'v31, v30, v29, v0.t', 'v1, v2, a0', 'v1, v2, x31, v0.t', 'v1, v2, 0', 'v1, v2, 0, v0.t', 'v1, v2, 15', 'v1, v2, 16, v0.t', 'v1, v2, 17', 'v1, v2, 31', 'v1, v2, 32', 'v1, v2, -15', 'v1, v2, -16', 'v1, v2, -17', 'v1, v2', 'v1, v2, v3, v0'].map((r) => `${m}.${kind} ${r}`))
  if (/adc|sbc|merge/.test(m)) vector.push(...['v1, v2, v3, v0', 'v31, v30, a0, v0', 'v1, v2, -16, v0', 'v1, v2, 16, v0', 'v1, v2, v3', 'v1, v2, v3, v1', 'v1, v2, v3, v0.t'].map((r) => `${m}.${kind}m ${r}`))
}
for (const m of ['vmsge.vx', 'vmsgeu.vx']) vector.push(...['v0, v2, a0', 'v0, v2, a0, v0.t', 'v0, v2, a0, v0.t, v3', 'v1, v2, a0, v0.t, v3', 'v1, v2, a0, v0.t, v0', 'v1, v2, a0, v0.t, v1', 'v1, v2, a0, v3', 'v1, v2, a0, v0.t, v3, v4'].map((r) => `${m} ${r}`))
for (const m of ['vmandn', 'vmand', 'vmor', 'vmxor', 'vmorn', 'vmnand', 'vmnor', 'vmxnor']) vector.push(...['v1, v2, v3', 'v31, v30, v29', 'v0, v0, v0', 'v1, v2, v3, v0.t', 'v1, v2', 'v1, v2, a0'].map((r) => `${m}.mm ${r}`))
for (const m of ['vcpop.m', 'vfirst.m', 'vmsbf.m', 'vmsof.m', 'vmsif.m', 'viota.m', 'vmmv.m', 'vmnot.m', 'vmclr.m', 'vmset.m']) vector.push(...['v1, v2', 'a0, v2', 't6, v31, v0.t', 'v31, v30, v0.t', 'v1', 'a0', 'v1, v2, v3'].map((r) => `${m} ${r}`))
for (const m of ['sum', 'and', 'or', 'xor', 'minu', 'min', 'maxu', 'max']) vector.push(...['v1, v2, v3', 'v31, v30, v29, v0.t', 'v1, v2, a0', 'v1, v2'].map((r) => `vred${m}.vs ${r}`))
vector.push(...['v1, v2, v3', 'v31, v30, v29', 'v1, v2, v0', 'v1, v2, v3, v0.t', 'v1, v2'].map((r) => `vcompress.vm ${r}`))
for (const m of ['vwadd', 'vwaddu', 'vwsub', 'vwsubu', 'vwmul', 'vwmulu', 'vwmulsu', 'vnsrl', 'vnsra', 'vnclip', 'vnclipu', 'vsadd', 'vsaddu', 'vssub', 'vssubu', 'vaadd', 'vaaddu', 'vasub', 'vasubu', 'vsmul', 'vssrl', 'vssra']) for (const kind of ['vv', 'vx', 'vi', 'wv', 'wx', 'wi']) vector.push(...['v2, v4, v6', 'v30, v28, v26, v0.t', 'v2, v4, a0', 'v2, v4, x31, v0.t', 'v2, v4, 5', 'v2, v4, -16', 'v2, v4, 31, v0.t', 'v2, v4, 32', 'v2, v4'].map((r) => `${m}.${kind} ${r}`))
for (const m of ['vwmacc', 'vwmaccu', 'vwmaccsu', 'vwmaccus']) for (const kind of ['vv', 'vx']) vector.push(...['v2, v4, v6', 'v2, a0, v6', 'v30, x31, v28, v0.t', 'v30, v28, v26, v0.t', 'v2, v4, a0'].map((r) => `${m}.${kind} ${r}`))
for (const m of ['vwredsum', 'vwredsumu']) vector.push(...['v1, v2, v3', 'v31, v30, v29, v0.t', 'v1, v2, a0'].map((r) => `${m}.vs ${r}`))
for (const m of ['vwcvt.x.x.v', 'vwcvtu.x.x.v', 'vncvt.x.x.w']) vector.push(...['v2, v4', 'v2, v4, v0.t', 'v2', 'v2, v4, v6'].map((r) => `${m} ${r}`))
for (let n = 1; n <= 9; n++) for (const bits of [8, 16, 32, 64]) {
  for (const m of [`vlseg${n}e${bits}`, `vlseg${n}e${bits}ff`, `vsseg${n}e${bits}`]) vector.push(...['v1, (a0)', 'v20, (t6), v0.t', 'v1, a0', 'v1, 0(a0)'].map((r) => `${m}.v ${r}`))
  for (const m of [`vlsseg${n}e${bits}`, `vssseg${n}e${bits}`]) vector.push(...['v1, (a0), a1', 'v20, (t6), zero, v0.t', 'v1, (a0)'].map((r) => `${m}.v ${r}`))
  for (const m of [`vluxseg${n}ei${bits}`, `vloxseg${n}ei${bits}`, `vsuxseg${n}ei${bits}`, `vsoxseg${n}ei${bits}`]) vector.push(...['v1, (a0), v16', 'v20, (t6), v8, v0.t', 'v1, (a0), a1'].map((r) => `${m}.v ${r}`))
}
vector.push('csrr a0, vxrm', 'csrwi vxrm, 2', 'csrr a0, vxsat', 'csrwi vxsat, 0', 'csrr a0, vcsr', 'csrw vcsr, a1')
const rows = (names, operands) => { for (const m of names) vector.push(...operands.map((r) => `${m} ${r}`)) }
const ends = (names, kinds) => names.split(' ').flatMap((m) => kinds.split(' ').map((k) => `${m}.${k}`))
rows(ends('vfadd vfsub vfrsub vfmul vfdiv vfrdiv vfmin vfmax vfsgnj vfsgnjn vfsgnjx vmfeq vmfne vmflt vmfle vmfgt vmfge vfwadd vfwsub vfwmul vfslide1up vfslide1down', 'vv vf wv wf'), ['v2, v4, v6', 'v30, v28, v26, v0.t', 'v2, v4, fa0', 'v2, v4, ft11, v0.t', 'v2, v4, a0', 'v2, v4'])
rows(ends('vfmacc vfnmacc vfmsac vfnmsac vfmadd vfnmadd vfmsub vfnmsub vfwmacc vfwnmacc vfwmsac vfwnmsac', 'vv vf'), ['v2, v4, v6', 'v30, v28, v26, v0.t', 'v2, fa0, v6', 'v30, ft11, v28, v0.t', 'v2, v4, fa0'])
rows(ends('vfredusum vfredosum vfredmin vfredmax vfwredusum vfwredosum', 'vs'), ['v1, v2, v3', 'v31, v30, v29, v0.t', 'v1, v2, fa0'])
rows(['vfsqrt.v', 'vfrsqrt7.v', 'vfrec7.v', 'vfclass.v', 'vfneg.v', 'vfabs.v', ...['xu.f', 'x.f', 'f.xu', 'f.x', 'f.f', 'rod.f.f', 'rtz.xu.f', 'rtz.x.f'].flatMap((w) => [`vfcvt.${w}.v`, `vfwcvt.${w}.v`, `vfncvt.${w}.w`])], ['v2, v4', 'v30, v28, v0.t', 'v2', 'v2, fa0'])
rows(['vfmerge.vfm', 'vfmv.v.f', 'vfmv.f.s', 'vfmv.s.f'], ['v1, v2, fa0, v0', 'v1, v2, ft11, v0', 'v1, v2, fa0, v0.t', 'v1, fa0', 'v31, ft11', 'fa0, v1', 'ft11, v31', 'a0, v1', 'v1, a0'])
await generate('encodings-rv32-v.json', vector, 'rv32imv_zicsr')
rmSync(dir, { recursive: true })
