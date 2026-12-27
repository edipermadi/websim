// Regenerates tests/fixtures/encodings-a64.json with GNU as, ld and objdump.
// Usage: node tests/generate-encodings-a64.mjs   (needs aarch64-linux-gnu binutils)
// Each case is [source, machine code or error, disassembly for single instructions].
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const cases = []
const add = (...c) => cases.push(...c)
/** Every combination of the parts. */
const all = (...lists) => lists.reduce((done, list) => done.flatMap((d) => list.map((x) => d + x)), [''])

for (const op of ['add', 'adds', 'sub', 'subs']) {
  add(...all([op], [' x0, x1, x2', ' w0, w1, w2', ' x30, x29, x28, lsl #63', ' w3, w4, w5, lsr #31', ' x3, x4, x5, asr #1', ' x0, x1, x2, ror #1', ' w0, w1, w2, lsl #32', ' x0, x1, #0', ' x0, x1, #4095', ' x0, x1, #4096', ' x0, x1, #0xfff000', ' x0, x1, #0x1000000', ' x0, x1, #4097', ' w0, w1, #1, lsl #12', ' x0, x1, #5, lsl #0', ' x0, x1, #5, lsl #3', ' x0, x1, #-5', ' w0, w1, #-4096', ' x0, x1, 7',
    ' sp, sp, #16', ' x0, sp, #16', ' wsp, w1, #16', ' x0, sp, x1', ' sp, sp, x1', ' sp, x0, x1, lsl #3', ' x0, sp, x1, lsl #5', ' w0, wsp, w1', ' x0, x1, sp', ' xzr, x1, #1', ' x0, xzr, #1', ' x0, xzr, x1', ' xzr, x1, x2', ' x0, x1, w2', ' x0, w1, x2', ' w0, x1, w2', ' xzr, x1, w2, uxtw', ' x0, xzr, w2, uxtw', ' x0, sp, x1, lsr #1',
    ' x0, x1, w2, uxtb', ' x0, x1, w2, uxth #1', ' x0, x1, w2, uxtw #2', ' x0, x1, x2, uxtx #3', ' x0, x1, w2, sxtb #4', ' x0, x1, w2, sxth', ' x0, x1, w2, sxtw #3', ' x0, x1, x2, sxtx', ' x0, x1, w2, sxtw #5', ' w0, w1, w2, uxtb #2', ' w0, w1, w2, uxtw', ' w0, w1, w2, sxtw #1', ' w0, w1, x2, uxtx', ' x0, x1', ' x0, x1, x2, x3']))
}
for (const op of ['cmp', 'cmn']) add(...all([op], [' x0, x1', ' w0, w1', ' x0, #5', ' x0, #-5', ' w0, #4096', ' sp, #16', ' sp, x1', ' x0, sp', ' x0, w1, sxtw', ' x0, x1, lsl #4', ' w0, w1, uxtb', ' xzr, x1', ' xzr, #1', ' x0, w1', ' x0, #0x1001']))
for (const op of ['and', 'orr', 'eor', 'ands', 'bic', 'orn', 'eon', 'bics']) add(...all([op], [' x0, x1, x2', ' w0, w1, w2', ' x0, x1, x2, ror #63', ' w0, w1, w2, asr #5', ' w0, w1, w2, lsl #32', ' xzr, x1, x2', ' x0, xzr, x2', ' x0, xzr, x2, lsl #2', ' x0, sp, x2', ' sp, x0, x1',
  ' x0, x1, #1', ' w0, w1, #1', ' x0, x1, #0xff', ' x0, x1, #0', ' x0, x1, #-1', ' w0, w1, #-1', ' w0, w1, #-2', ' x0, x1, #-16', ' x0, x1, #0x5555555555555555', ' w0, w1, #0x55555555', ' x0, x1, #0x55555555', ' x0, x1, #0x00ff00ff00ff00ff', ' x0, x1, #0x8000000000000001', ' x0, x1, #0xfffffffffffffffe', ' w0, w1, #0xf000000f', ' x0, x1, #0x5', ' x0, x1, #0x7ffffffffffffffe', ' sp, x1, #-16', ' x0, x1, #0x1111111111111111', ' x0, sp, #1', ' xzr, x1, #1', ' x0, xzr, #6', ' x0, xzr, #1']))
add(...all(['tst'], [' x0, x1', ' w0, #1', ' x0, #0x8000000000000000', ' x0, x1, lsr #3', ' x0, #5', ' sp, #1']), ...all(['mvn'], [' x0, x1', ' w0, w1, lsl #3', ' x0, #1', ' x0, x1, ror #7']))
add(...all(['neg', 'negs'], [' x0, x1', ' w0, w1, asr #3', ' x0, sp', ' x0, #1', ' x0, x1, ror #1', ' xzr, x1']), ...all(['ngc', 'ngcs'], [' x0, x1', ' w0, w1', ' x0, sp']))
for (const op of ['adc', 'adcs', 'sbc', 'sbcs']) add(...all([op], [' x0, x1, x2', ' w29, w30, wzr', ' x0, xzr, x2', ' x0, x1, #1', ' x0, x1, sp']))
for (const r of ['x', 'w']) for (const v of ['0', '1', '-1', '-2', '65535', '65536', '0xffff0000', '0x12340000', '0x123400000000', '0xffffffffffff1234', '0xffff1234', '0xffffffff', '0x5555555555555555', '0x55555555', '0xff00ff', '0x12345', '-65537', '0xffffffffffffffff', '0x7fffffff', '0x80000000', '-0x80000000', '-0x80000001', '0xfffffffe0000ffff', "'A'", '0x0000ffff0000ffff']) add(`mov ${r}0, #${v}`)
add('mov x0, x1', 'mov w0, w1', 'mov x0, sp', 'mov sp, x0', 'mov wsp, w3', 'mov x0, xzr', 'mov xzr, x0', 'mov sp, xzr', 'mov x0, w1', 'mov sp, #16', 'mov sp, #0x12345', 'mov sp, #1', 'mov x29, sp', 'mov fp, sp', 'mov x0, lr', 'mov ip0, ip1', 'mov x31, x0', 'mov r0, r1', 'mov xzr, #5')
for (const op of ['movz', 'movn', 'movk']) add(...all([op], [' x0, #1', ' x0, #0xffff, lsl #48', ' w0, #5, lsl #16', ' w0, #5, lsl #32', ' x0, #0x10000', ' x0, #0', ' x0, #0, lsl #16', ' x0, #1, lsl #8', ' w0, #0xffff', ' w0, #0xffff, lsl #16', ' w0, #0', ' sp, #1']))
for (const op of ['lsl', 'lsr', 'asr', 'ror']) add(...all([op], [' x0, x1, #0', ' x0, x1, #1', ' x0, x1, #63', ' w0, w1, #0', ' w0, w1, #31', ' w0, w1, #32', ' x0, x1, #64', ' x0, x1, x2', ' w0, w1, w2', ' x0, x1, w2', ' x0, sp, #1']), ...all([`${op}v`], [' x0, x1, x2', ' w0, w1, w2']))
for (const op of ['sbfx', 'ubfx', 'bfxil', 'sbfiz', 'ubfiz', 'bfi']) add(...all([op], [' x0, x1, #0, #1', ' x0, x1, #0, #64', ' x0, x1, #63, #1', ' x0, x1, #8, #16', ' w0, w1, #4, #8', ' w0, w1, #0, #8', ' w0, w1, #0, #16', ' x0, x1, #0, #8', ' x0, x1, #0, #32', ' w0, w1, #31, #1', ' w0, w1, #31, #2', ' w0, w1, #32, #1', ' x0, x1, #4, #0', ' x0, x1, #32, #32', ' x0, xzr, #3, #4']))
add(...all(['sbfm', 'ubfm', 'bfm'], [' x0, x1, #3, #5', ' x0, x1, #5, #3', ' x0, x1, #5, #4', ' w0, w1, #0, #31', ' x0, x1, #0, #63', ' w0, w1, #32, #3']), 'bfc x0, #3, #5', 'bfc w0, #31, #1', 'bfc w0, #31, #2', 'bfc x0, #0, #8')
for (const op of ['sxtb', 'sxth', 'sxtw', 'uxtb', 'uxth', 'uxtw']) add(...all([op], [' x0, w1', ' w0, w1', ' x0, x1']))
add(...all(['extr'], [' x0, x1, x2, #0', ' x0, x1, x2, #63', ' w0, w1, w2, #31', ' w0, w1, w2, #32', ' x0, x1, x1, #5']))
for (const op of ['rbit', 'rev', 'rev16', 'rev32', 'rev64', 'clz', 'cls']) add(...all([op], [' x0, x1', ' w0, w1', ' x0, w1', ' x0, sp']))
for (const op of ['udiv', 'sdiv', 'mul', 'mneg', 'smulh', 'umulh', 'smull', 'umull', 'smnegl', 'umnegl']) add(...all([op], [' x0, x1, x2', ' w0, w1, w2', ' x0, w1, w2', ' x0, x1, #3', ' xzr, x1, x2']))
for (const op of ['madd', 'msub', 'smaddl', 'smsubl', 'umaddl', 'umsubl']) add(...all([op], [' x0, x1, x2, x3', ' w0, w1, w2, w3', ' x0, w1, w2, x3', ' x0, x1, x2, xzr', ' x0, w1, w2, xzr', ' x0, x1, x2']))
for (const s of ['b', 'h', 'w', 'x']) add(...all([`crc32${s}`, `crc32c${s}`], [' w0, w1, w2', ' w0, w1, x2', ' x0, x1, x2']))
const conds = ['eq', 'ne', 'cs', 'hs', 'cc', 'lo', 'mi', 'pl', 'vs', 'vc', 'hi', 'ls', 'ge', 'lt', 'gt', 'le', 'al', 'nv']
for (const c of conds) add(`csel x0, x1, x2, ${c}`, `cset w0, ${c}`, `b.${c} .`, `b${c} .`, `cinc x0, x1, ${c}`, `ccmp x0, x1, #3, ${c}`)
for (const op of ['csel', 'csinc', 'csinv', 'csneg']) add(...all([op], [' w0, w1, w2, lt', ' x0, xzr, xzr, eq', ' x0, x1, x1, ne', ' x0, x1, x1, al', ' x0, x1, xzr, gt', ' x0, x1, w2, eq', ' x0, x1, x2']))
add(...all(['cinc', 'cinv', 'cneg'], [' x0, x1, lt', ' w0, w1, eq', ' x0, xzr, eq', ' x0, x1, al']), ...all(['cset', 'csetm'], [' x0, lt', ' w0, eq', ' x0, al', ' sp, eq']))
add(...all(['ccmp', 'ccmn'], [' x0, x1, #0, eq', ' w0, w1, #15, lt', ' x0, #31, #4, ne', ' x0, #32, #4, ne', ' w0, #0, #16, ne', ' x0, w1, #0, eq', ' sp, #1, #0, eq']))
for (const op of ['ldr', 'str', 'ldrb', 'strb', 'ldrh', 'strh', 'ldrsb', 'ldrsh', 'ldrsw']) add(...all([op], [' x0', ' w0'], [', [x1]', ', [sp, #8]', ', [x1, #1]', ', [x1, #4095]', ', [x1, #8190]', ', [x1, #32760]', ', [x1, #32768]', ', [x1, #-256]', ', [x1, #-257]', ', [x1, #255]', ', [x1, #16]!', ', [x1], #-16', ', [x1], #256', ', [sp, #-16]!', ', [x1, x2]', ', [x1, x2, lsl #3]', ', [x1, x2, lsl #2]', ', [x1, x2, lsl #1]', ', [x1, x2, lsl #0]', ', [x1, w2, uxtw]', ', [x1, w2, sxtw #3]', ', [x1, w2, sxtw #2]', ', [x1, w2, uxtw #0]', ', [x1, x2, sxtx]', ', [x1, w2]', ', [x1, x2, sxtw]', ', [w1]', ', [xzr]', ', [x1, sp]', ', [sp, x2]', ', [x1, xzr]', ', x1', ', [x1], x2']))
for (const op of ['ldur', 'stur', 'ldurb', 'sturb', 'ldurh', 'sturh', 'ldursb', 'ldursh', 'ldursw', 'ldtr', 'sttr', 'ldtrb', 'sttrb', 'ldtrh', 'sttrh', 'ldtrsb', 'ldtrsh', 'ldtrsw']) add(...all([op], [' x0', ' w0'], [', [x1]', ', [sp, #-1]', ', [x1, #255]', ', [x1, #256]', ', [x1, #1]!']))
for (const op of ['ldp', 'stp', 'ldnp', 'stnp', 'ldpsw']) add(...all([op], [' x0, x1', ' w0, w1'], [', [x2]', ', [sp, #-16]!', ', [sp], #16', ', [x2, #504]', ', [x2, #512]', ', [x2, #-512]', ', [x2, #252]', ', [x2, #4]', ', [x2, #2]', ', [x2, x3]']), `${op} x0, w1, [x2]`)
for (const op of ['ldxr', 'ldaxr', 'ldar', 'stlr']) for (const s of ['', 'b', 'h']) add(...all([op + s], [' x0', ' w0'], [', [x1]', ', [sp]', ', [x1, #8]', ', [x1, #0]']))
for (const op of ['stxr', 'stlxr']) for (const s of ['', 'b', 'h']) add(...all([op + s], [' w3, x0', ' w3, w0', ' x3, w0'], [', [x1]', ', [sp]']))
for (const op of ['ldxp', 'ldaxp']) add(`${op} x0, x1, [x2]`, `${op} w0, w1, [x2]`, `${op} x0, w1, [x2]`)
for (const op of ['stxp', 'stlxp']) add(`${op} w4, x0, x1, [x2]`, `${op} w4, w0, w1, [x2]`, `${op} x4, x0, x1, [x2]`)
for (const op of ['ldadd', 'ldclr', 'ldeor', 'ldset', 'ldsmax', 'ldsmin', 'ldumax', 'ldumin', 'swp', 'cas']) for (const o of ['', 'a', 'l', 'al']) for (const s of ['', 'b', 'h']) add(...all([op + o + s], [' x3, x0', ' w3, w0'], [', [x1]', ', [sp]']))
for (const op of ['add', 'clr', 'eor', 'set', 'smax', 'smin', 'umax', 'umin']) for (const o of ['', 'l', 'a']) for (const s of ['', 'b', 'h']) add(...all([`st${op}${o}${s}`], [' x3', ' w3'], [', [x1]', ', [sp]']))
for (const op of ['ldadd', 'ldsmin', 'swpa', 'cas', 'casal']) add(...all([op], [' x3, w0', ' w3, x0', ' x3, xzr', ' wzr, w3', ' sp, x0', ' x3, x3', ' x3'], [', [x1]', ', [x1, #0]', ', [x1, #8]', ', [x1], #8', ', [w1]']))
for (const op of ['casp', 'caspa', 'caspl', 'caspal']) add(...all([op], [' x0, x1, x2, x3', ' w4, w5, w28, w29', ' x1, x2, x4, x5', ' x0, x1, x3, x4', ' x0, x2, x4, x5', ' x0, x1, w2, w3', ' x0, x1', ' x0, x1, x0, x1'], [', [x6]', ', [sp]', ', [x6, #16]']))
add('caspb w0, w1, w2, w3, [x4]', 'stswp x0, [x1]', 'ldaddla x0, x1, [x2]')
add('prfm pldl1keep, [x0]', 'prfm pstl3strm, [x0, #8]', 'prfm plil2keep, [x0, x1, lsl #3]', 'prfm #6, [x0]', 'prfm #31, [x0]', 'prfm #32, [x0]', 'prfum pldl1strm, [x0, #-3]', 'prfm pldl1keep, [x0, #-8]', 'prfm pldl1keep, .', 'prfm pldl1keep, [x0, #8]!')
add('b .', 'bl .', 'b .+8', 'b .+2', 'b x0', 'br x0', 'br w0', 'br', 'blr x30', 'ret', 'ret x1', 'cbz x0, .', 'cbnz w0, .+16', 'cbz sp, .', 'tbz x0, #0, .', 'tbz x0, #63, .', 'tbnz w0, #31, .', 'tbnz w0, #32, .', 'tbz x0, #64, .', 'cbz xzr, .')
add('nop; b f; .space 131072 - 16; f: nop', 'f: nop; .space 40000; tbz x0, #1, f', 'f: nop; .space 32760; tbz x0, #1, f', 'b.eq f; .space 100000; f: nop')
add('svc #0', 'svc #65535', 'svc #65536', 'svc 3', 'brk #1', 'hlt #0xf000', 'udf #0', 'udf #77', 'nop', 'yield', 'wfe', 'wfi', 'sev', 'sevl', 'hint #0', 'hint #60', 'hint #127', 'hint #128', 'isb', 'isb sy', 'isb #3', 'clrex', 'clrex #2', 'dmb', 'dmb #7', 'dmb #0', 'dsb #16', 'dsb ish x0')
for (const b of ['oshld', 'oshst', 'osh', 'nshld', 'nshst', 'nsh', 'ishld', 'ishst', 'ish', 'ld', 'st', 'sy']) add(`dmb ${b}`, `dsb ${b}`)
add('mrs x0, nzcv', 'msr nzcv, x0', 'mrs x5, tpidr_el0', 'msr tpidr_el0, xzr', 'mrs x5, tpidrro_el0', 'mrs w0, nzcv', 'mrs x0, s3_3_c4_c2_0', 'msr s3_3_c13_c0_2, x9', 'mrs x0, foo')
add('eret', 'eret x0', ...['CurrentEL', 'daif', 'spsel', 'sp_el0', 'vbar_el1', 'elr_el1', 'spsr_el1', 'esr_el1', 'far_el1', 'tpidr_el1', 'mpidr_el1', 'isr_el1', 'cntfrq_el0', 'cntvct_el0', 'cntpct_el0', 'cntkctl_el1', ...['v', 'p'].flatMap((k) => ['tval', 'ctl', 'cval'].map((n) => `cnt${k}_${n}_el0`))].flatMap((r) => [`mrs x3, ${r}`, ...(/Current|mpidr|isr|cntfrq|ct_el0/.test(r) ? [] : [`msr ${r}, x4`])]), ...['daifset', 'daifclr', 'spsel'].flatMap((f) => ['#0', '#1', '1', '#2', '#15', '#16'].map((n) => `msr ${f}, ${n}`)), 'mrs x0, daifset', 'msr daifset, x0', 'msr vbar_el1, #1')
add('adr x0, .', 'adr x0, d; d: nop', 'adr w0, .', 'adrp x0, d; add x0, x0, :lo12:d; .data; .space 5000; d: .word 1', 'adrp x1, d; ldr x0, [x1, :lo12:d]; str w0, [x1, #:lo12:d + 4]; .data; .space 5000; d: .xword 1', 'adr x0, d; .data; d: .word 1', 'ldr x0, d; .align 3; d: .xword 5', 'ldrsw x0, d; ldr w1, d; d: .word -5')
add('ldr x0, =1', 'ldr w0, =1', 'ldr x0, =0x123456789abcdef0', 'ldr w0, =0x123456789', 'ldr x0, =-1', 'ldr w0, =-1', 'ldrsw x0, =-5', 'ldrb w0, =5', 'ldr w0, =7; ldr x1, =7; ldr w2, =7; ldr x3, =7; ldr x4, =8; ret', 'ldr x0, =d; ldr x1, =d + 8; ldr x2, =d; .data; d: .xword 1', 'ldr x0, =5; ret; .ltorg; nop; ldr x1, =5', 'ldr x0, =1; .word 7; ret', 'ldr x0, =N; .equ N, 0x1122334455667788', 'ldr x0, =5; .byte 1', 'ldr x0, =0x400000; ldr x1, =_s; _s: nop')
add('1: nop; b 1b; b 1f; 1: nop; cbz x0, 1b', '.equ N, 5; mov x0, N*2+1; add x0, x0, #N; .word N', '.set N, 3; sub x0, x0, #-N', 'N = 4; mov x0, #N', '.byte 1, 2, 3, 4; .hword 0x1234, -1; .word -2; .xword -3, 0xffffffffffffffff; .ascii "ab\\n"; .asciz "cdef"; .balign 8; nop', 'nop; .align 4; nop', '.byte 1; .align 2; nop', '.word x, x + 4; .quad x; x: nop', '.string "a//b"; .align 2; nop // comment', '.p2align 3; nop; .space 8, 0xff; .balign 4; nop', '.fill 2, 8, 1; nop', 'nop # c', 'nop @ c', '# c; nop', 'movz x0, #1; movk x0, #2, lsl #16', 'foo x0', 'mov x0, #(1 << 40)', 'mov x0, #~0', 'and x0, x0, #~7', 'and w0, w0, #~7', '.double 1.5; .float -2; nop', '.xword 0x10000000000000000')
add('mov x2, #n; m: .ascii "abcd"; .equ n, . - m; nop', 'm: .ascii "abcd"; n = . - m; mov x0, #n; mov x1, #n', '.set N, 1; .set M, N + 1; mov x0, #N; .set N, 5; mov x0, #N; mov x0, #M', '.set N, 1; .set N, N + 1; mov x0, #N', '.equ A, B + 1; .equ B, 5; mov x0, #A', '.equ A, B; .equ B, A; mov x0, #A', '.equ A, A; mov x0, #A')
add('adds x0, x1', 'mul x0, x1', 'ldr x0, [x1', 'mov x0, #', 'add x0, x1, #1, lsl #13')

const dir = mkdtempSync(join(tmpdir(), 'enc-'))
const run = promisify(execFile)
async function assembleOne(src, k) {
  const f = join(dir, `case_${k}`)
  writeFileSync(`${f}.s`, `${src.replaceAll('; ', '\n')}\n`)
  try {
    const { stderr } = await run('aarch64-linux-gnu-as', ['-march=armv8.1-a', '-o', `${f}.o`, `${f}.s`])
    if (/unpredictable/.test(stderr)) return null
    await run('aarch64-linux-gnu-ld', ['-Ttext=0x400000', '-Tdata=0x20000000', '-e', '0x400000', '-o', `${f}.elf`, `${f}.o`])
    await run('aarch64-linux-gnu-objcopy', ['-O', 'binary', '-j', '.text', `${f}.elf`, `${f}.bin`])
    // Long padded programs are stored without their zero filler.
    const code = readFileSync(`${f}.bin`).toString('hex').replace(/(00){64,}/g, (z) => `<${z.length / 2}>`)
    if (src.includes('; ') || src[0] === '.') return [code]
    const { stdout } = await run('aarch64-linux-gnu-objdump', ['-d', '-z', `${f}.elf`])
    const text = /^ +400000:\t\S+ \t(.*)$/m.exec(stdout)?.[1].replace(/\s*\/\/.*/, '').replaceAll('\t', ' ')
    return code.length === 8 ? [code, text] : [code]
  } catch (e) {
    const why = String(e.stderr ?? e).split('\n').find((l) => /Error|relocation|undefined/.test(l)) ?? 'failed'
    return [`error: ${why.replace(/^.*?(Error: |: )/, '').slice(0, 90)}`]
  }
}
const todo = [...new Set(cases)]
const out = new Array(todo.length)
let next = 0
await Promise.all(Array.from({ length: 6 }, async () => { while (next < todo.length) { const k = next++; const r = await assembleOne(todo[k], k); out[k] = r && [todo[k], ...r] } }))
const kept = out.filter(Boolean)
writeFileSync(new URL('./fixtures/encodings-a64.json', import.meta.url), `[\n${kept.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`)
console.log(`${kept.length} cases, ${kept.filter(([, h]) => h.startsWith('error')).length} rejected, ${out.length - kept.length} unpredictable ones left out`)
rmSync(dir, { recursive: true })
