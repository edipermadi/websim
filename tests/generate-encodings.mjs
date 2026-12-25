// Regenerates fixtures/encodings.json (Thumb, Cortex-M3) and encodings-arm.json (ARM, Cortex-A15): [source, hex bytes from GNU as + ld].
// Needs arm-none-eabi binutils. Usage: node tests/generate-encodings.mjs
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let cases = []
const add = (...xs) => cases.push(...xs)

for (const op of ['and', 'orr', 'eor', 'bic', 'orn', 'adc', 'sbc', 'rsb', 'add', 'sub']) {
  for (const s of ['', 's']) {
    const m = op + s
    add(`${m} r0, r0, r1`, `${m} r0, r1, r0`, `${m} r0, r1, r2`, `${m} r8, r9, r10`, `${m} r1, r2`, `${m} r3, r4, r5, lsl #7`, `${m} r3, r4, r5, lsr #32`,
      `${m} r3, r4, asr #3`, `${m} r3, r4, r5, ror #31`, `${m} r3, r4, r5, rrx`, `${m} r0, r0, #0`, `${m} r0, r1, #0`, `${m} r0, #1`, `${m} r0, r0, #1`, `${m} r0, r1, #7`,
      `${m} r0, r1, #8`, `${m} r0, r0, #200`, `${m} r5, r6, #0x00ff00ff`, `${m} r5, r6, #0xff00ff00`, `${m} r5, r6, #0x12121212`, `${m} r5, r6, #0x3fc00`, `${m} r5, r6, #0x80000000`)
    if (op !== 'rsb') add(`it ne; ${m}ne r0, r0, r1`, `it ne; ${m}ne r0, r1, r2`)
  }
}
for (const m of ['and', 'bic', 'orr', 'orn', 'adc', 'sbc']) add(`${m} r0, r1, #0xffffff00`)
add('add r0, #300', 'add r0, r1, #4095', 'sub r0, r1, #4001', 'add r0, r1, #-4', 'adds r0, r1, #-4', 'sub r0, r1, #-300', 'adds r0, #-9', 'add sp, #16', 'sub sp, #508', 'sub sp, sp, #512', 'add sp, sp, #4',
  'add r1, sp, #8', 'add r9, sp, #8', 'add r1, sp, #6', 'sub r1, sp, #8', 'add r0, sp', 'add r0, sp, r0', 'add sp, r1', 'add r8, r1', 'add r1, r8', 'add r0, r1, r8', 'add pc, r1', 'add sp, sp, r1, lsl #2',
  'addw r0, r1, #5', 'subw r0, r1, #4095', 'add r0, pc, #16', 'add.w r0, r1, r2', 'adds.w r0, r1, r2', 'adds.n r0, r1, r2', 'sub r0, pc, #8')
for (const m of ['tst', 'teq', 'cmp', 'cmn']) add(`${m} r0, r1`, `${m} r8, r1`, `${m} r1, r9`, `${m} r0, r1, lsl #3`, `${m} r0, #0`, `${m} r0, #255`, `${m} r9, #3`, `${m} r0, #0x1fe00`, `${m}.w r0, r1`)
add('cmp r0, #-1', 'cmn r0, #-5', 'cmp sp, r0', 'cmp r0, sp', 'cmp r9, r10')
for (const m of ['mov', 'movs', 'mvn', 'mvns']) add(`${m} r0, r1`, `${m} r8, r9`, `${m} r0, #0`, `${m} r0, #255`, `${m} r0, #256`, `${m} r9, #1`, `${m} r0, #0xff00ff00`, `${m} r1, #0xfffffffe`, `${m} r0, r1, lsl #4`)
add('mov r0, #0x1234', 'mov r0, #-1', 'mov r0, #0xffff', 'mov sp, r0', 'mov r0, sp', 'mov pc, lr', 'movw r0, #0xabcd', 'movt r12, #0xffff', 'it eq; moveq r0, r1', 'it eq; moveq r0, #1', 'it eq; movseq r0, #1',
  'mov r0, r1, lsl r2', 'movs r0, r0, asr r1', 'mov r0, r1, rrx', 'mvn r0, r1, ror #3')
for (const m of ['lsl', 'lsr', 'asr', 'ror']) for (const s of ['', 's']) add(`${m}${s} r0, r1, #1`, `${m}${s} r0, r1, #31`, `${m}${s} r0, #4`, `${m}${s} r8, r1, #4`, `${m}${s} r0, r0, r1`, `${m}${s} r0, r1`, `${m}${s} r0, r1, r2`, `${m}${s} r9, r1, r2`, `it hi; ${m}${s}hi r0, r1, #2`)
add('lsr r0, r1, #32', 'asrs r0, r1, #32', 'rrx r0, r1', 'rrxs r0, r1', 'neg r0, r1', 'negs r0, r1', 'lsls r0, r1, #0')
add('mul r0, r1, r2', 'mul r0, r1, r0', 'muls r0, r1, r0', 'muls r0, r1', 'muls r0, r0, r1', 'mul r0, r1', 'it lt; mullt r0, r1, r0', 'mla r0, r1, r2, r3', 'mls r8, r9, r10, r11', 'umull r0, r1, r2, r3', 'smull r4, r5, r6, r7', 'umlal r0, r1, r2, r3', 'smlal r0, r1, r2, r3', 'udiv r0, r1, r2', 'sdiv r0, r1, r2', 'sdiv r0, r1',
  'sbfx r0, r1, #3, #7', 'ubfx r8, r9, #31, #1', 'ubfx r0, r1, #0, #32', 'bfi r0, r1, #8, #8', 'bfc r0, #4, #28', 'ssat r0, #8, r1', 'usat r0, #8, r1', 'ssat r0, #16, r1, lsl #4', 'usat r0, #0, r1, asr #31', 'ssat r0, #32, r1')
for (const m of ['sxtb', 'sxth', 'uxtb', 'uxth']) add(`${m} r0, r1`, `${m} r8, r1`, `${m} r0, r1, ror #16`, `${m}.w r0, r1`)
for (const m of ['clz', 'rbit', 'rev', 'rev16', 'revsh']) add(`${m} r0, r1`, `${m} r8, r9`)
for (const [m, size] of [['ldr', 4], ['str', 4], ['ldrh', 2], ['strh', 2], ['ldrb', 1], ['strb', 1], ['ldrsb', 1], ['ldrsh', 2]]) {
  add(`${m} r0, [r1]`, `${m} r0, [r1, #${size}]`, `${m} r0, [r1, #${31 * size}]`, `${m} r0, [r1, #${32 * size}]`, `${m} r0, [r1, #4095]`, `${m} r0, [r1, #-1]`, `${m} r0, [r1, #-255]`, `${m} r0, [r1, r2]`, `${m} r0, [r1, r2, lsl #2]`, `${m} r8, [r1, r2]`, `${m} r0, [r1, r9, lsl #3]`,
    `${m} r0, [r1, #4]!`, `${m} r0, [r1, #-4]!`, `${m} r0, [r1], #4`, `${m} r0, [r1], #-255`, `${m} r0, [sp, #8]`, `${m}t r0, [r1, #4]`, `${m}.w r0, [r1]`, `it cc; ${m}cc r0, [r1]`)
}
add('ldr r8, [sp, #8]', 'ldr r0, [sp, #1020]', 'ldr r0, [sp, #1024]', 'ldr pc, [r0]', 'ldr r0, [pc, #8]', 'ldr.w r0, [pc, #8]', 'ldrb r0, [pc, #8]', 'ldrd r0, r1, [r2]', 'ldrd r0, r1, [r2, #-8]!', 'strd r0, r1, [r2], #1020', 'strd r8, r9, [sp, #16]',
  'ldrex r0, [r1]', 'ldrex r0, [r1, #1020]', 'strex r0, r1, [r2, #4]', 'ldrexb r0, [r1]', 'strexh r0, r1, [r2]', 'clrex', 'pld [r0]', 'pld [r0, #64]', 'pld [r0, r1, lsl #2]', 'pli [r0]',
  'ldm r0, {r0, r1}', 'ldm r0!, {r1, r2}', 'ldm r0, {r1, r2}', 'stm r0!, {r1-r7}', 'stm r0, {r1, r2}', 'ldmia r8!, {r0-r7}', 'ldmdb r0!, {r1, r2}', 'stmdb sp!, {r4, lr}', 'stmfd sp!, {r4-r11, lr}', 'ldmfd sp!, {r4, pc}', 'ldmfd sp!, {r4-r11, pc}', 'stmdb r0, {r1, r2}',
  'push {r0}', 'push {r4-r7, lr}', 'push {r8}', 'push {r4-r11, lr}', 'push {lr}', 'pop {pc}', 'pop {r4-r7, pc}', 'pop {r9}', 'pop {r8, r9}', 'pop {lr}',
  'bx lr', 'bx r3', 'blx r8', 'tbb [pc, r0]', 'tbh [pc, r0, lsl #1]', 'tbb [r1, r2]', 'svc #5', 'bkpt #0xab', 'bkpt', 'udf #1', 'udf.w #300', 'nop', 'nop.w', 'yield', 'wfe', 'wfi', 'sev', 'dmb', 'dsb sy', 'isb', 'mrs r0, apsr', 'mrs r3, control', 'mrs r3, primask', 'msr apsr_nzcvq, r0', 'msr msp, r1', 'msr basepri, r2', 'msr faultmask, r2', 'cpsid i', 'cpsie f', 'cpsid if')
add('ittet gt; movgt r0, r1; addgt r1, r2; suble r1, r2; nopgt', 'itee eq; moveq r0, #1; movne r0, #2; movne r1, #3', 'itttt cs; addcs r0, #1; addcs r0, r1, #1; andcs r0, r1; lslcs r0, r1, #2', 'it al; moval r0, r1', 'it eq; beq . + 8', 'it ne; bxne lr', 'it ne; ldrne r0, =0x12345678')
add('ldr r0, =5', 'ldr r0, =0x1234', 'ldr r8, =0xff000000', 'ldr r0, =-1', 'ldr r0, =0x12345678; bx lr', 'ldr r8, =0x12345678; ldr r1, =0x12345678; ldr r2, =0x9abcdef1; nop', 'ldr r1, =x; nop; x: .word x, 1')
add('x: b x', 'x: beq x', 'b x; .space 2000; x: nop', 'b x; .space 2100; x: nop', 'bne x; .space 250; x: nop', 'bne x; .space 256; x: nop', 'x: .space 3000; b x; bls x; bl x', 'bl x; .space 70000; x: nop', 'x: nop; cbz r0, y; cbnz r7, y; .space 100; y: nop',
  'b.w x; x: nop', 'adr r0, x; nop; nop; x: nop', 'x: nop; adr r0, x', 'adr r8, x; nop; x: nop', 'adr r0, x; .space 1100; x: nop', 'ldr r0, x; nop; x: .word 7', 'ldr r0, x; .space 1100; x: .word 7', 'x: .word 7; ldr r0, x; ldrh r1, x; ldrd r2, r3, x', '1: nop; b 1b; b 1f; 1: nop; bne 1b',
  'beq x; .space 252; bne x; .space 2; x: nop', '.byte 1, 2, 3; .align 2; .hword 0x1234, -1; .word -2; .ascii "ab\\n"; .asciz "c"; .balign 8; nop', 'nop; .align 3; nop', '.equ N, 5; mov r0, #N*2+1; mov r1, #(1<<4)|3; movs r2, #\'A\'', 'nop; .ltorg; ldr r0, =0xdeadbeef; b x; .ltorg; x: ldr r0, =0xcafebabe; nop')

const thumb = cases
cases = []
for (const op of ['and', 'eor', 'sub', 'rsb', 'add', 'adc', 'sbc', 'rsc', 'orr', 'bic']) {
  for (const m of [op, `${op}s`, `${op}ne`, `${op}shi`]) {
    add(`${m} r0, r1, r2`, `${m} r8, r9`, `${m} r0, r1, r2, lsl #7`, `${m} r0, r1, r2, lsr #32`, `${m} r0, r1, r2, asr #32`, `${m} r0, r1, r2, ror #31`, `${m} r0, r1, r2, rrx`,
      `${m} r0, r1, r2, lsl r3`, `${m} r0, r1, r2, ror r12`, `${m} r0, r1, #0`, `${m} r0, #255`, `${m} r0, r1, #0x3fc00`, `${m} r0, r1, #0xf000000f`, `${m} sp, sp, #16`)
  }
}
for (const m of ['add', 'sub', 'adc', 'sbc', 'and', 'bic', 'cmp r5,', 'cmn r5,', 'mov', 'mvn']) add(...['#0xffffff00', '#0xffffffff', '#-4'].map((v) => (/r5/.test(m) ? `${m} ${v}`.replace(',', ',') : /mov|mvn/.test(m) ? `${m} r0, ${v}` : `${m} r0, r1, ${v}`)))
for (const m of ['tst', 'teq', 'cmp', 'cmn', 'cmpeq']) add(`${m} r0, r1`, `${m} r0, #4080`, `${m} r0, r1, asr r2`, `${m} sp, r9, lsl #3`)
for (const m of ['mov', 'movs', 'movge', 'mvn', 'mvns']) add(`${m} r0, r1`, `${m} r0, #0`, `${m} r0, #0xff000000`, `${m} r0, r1, lsl #4`, `${m} r0, r1, lsr r2`, `${m} r0, r1, rrx`)
add('mov r0, #0x1234', 'mov r0, #0xffff', 'movw r0, #0xabcd', 'movt r12, #0xffff', 'movweq r1, #1', 'mov pc, lr', 'add pc, pc, r0, lsl #2', 'mov r0, pc', 'neg r0, r1', 'add r0, sp, #4', 'nop', 'nopne', 'yield', 'wfe', 'wfi', 'sev')
for (const m of ['lsl', 'lsr', 'asr', 'ror', 'lsls', 'asreq']) add(`${m} r0, r1, #3`, `${m} r0, #31`, `${m} r0, r1, r2`, `${m} r0, r1`)
add('lsl r0, r1, #0', 'lsr r0, r1, #32', 'asr r0, r1, #32', 'rrx r0, r1', 'rrxs r0, r1')
add('mul r0, r1, r2', 'muls r0, r1, r2', 'mul r0, r1', 'mulgt r8, r9, r10', 'mla r0, r1, r2, r3', 'mlas r0, r1, r2, r3', 'mls r0, r1, r2, r3', 'umull r0, r1, r2, r3', 'umulls r0, r1, r2, r3', 'smull r4, r5, r6, r7', 'smulls r4, r5, r6, r7', 'umlal r0, r1, r2, r3', 'smlal r0, r1, r2, r3', 'smlalsne r0, r1, r2, r3', 'sdiv r0, r1, r2', 'udivne r0, r1, r2',
  'sbfx r0, r1, #3, #7', 'ubfx r8, r9, #31, #1', 'ubfx r0, r1, #0, #32', 'bfi r0, r1, #8, #8', 'bfceq r0, #4, #28', 'ssat r0, #8, r1', 'usat r0, #8, r1', 'ssat r0, #16, r1, lsl #4', 'usat r0, #0, r1, asr #31', 'ssat r0, #32, r1, asr #32')
for (const m of ['sxtb', 'sxth', 'uxtb', 'uxthle']) add(`${m} r0, r1`, `${m} r8, r1, ror #24`)
for (const m of ['clz', 'rbit', 'rev', 'rev16', 'revsh']) add(`${m} r0, r1`, `${m}mi r8, r9`)
for (const m of ['ldr', 'str', 'ldrb', 'strb', 'ldrne', 'strbcc']) add(`${m} r0, [r1]`, `${m} r0, [r1, #4095]`, `${m} r0, [r1, #-4095]`, `${m} r0, [r1, r2]`, `${m} r0, [r1, -r2]`, `${m} r0, [r1, r2, lsl #2]`, `${m} r0, [r1, -r2, asr #32]`, `${m} r0, [r1, r2, rrx]!`, `${m} r0, [r1, #4]!`, `${m} r0, [r1], #-4`, `${m} r0, [r1], r2`, `${m} r0, [r1], -r2, lsl #3`)
for (const m of ['ldrh', 'strh', 'ldrsb', 'ldrsh', 'ldrshvs']) add(`${m} r0, [r1]`, `${m} r0, [r1, #255]`, `${m} r0, [r1, #-255]`, `${m} r0, [r1, r2]`, `${m} r0, [r1, -r2]!`, `${m} r0, [r1, #4]!`, `${m} r0, [r1], #-4`, `${m} r0, [r1], r2`)
add('ldrd r0, r1, [r2]', 'ldrd r4, r5, [r2, #-8]!', 'strd r0, r1, [r2], #248', 'strd r8, r9, [sp, r3]', 'ldrd r0, [r2]', 'ldrt r0, [r1]', 'strbt r0, [r1], #4', 'ldr pc, [r0]', 'ldr r0, [pc, #8]', 'str pc, [r0]', 'ldrb r0, [pc, #-8]',
  'ldrex r0, [r1]', 'strex r0, r1, [r2]', 'ldrexb r0, [r1]', 'strexb r0, r1, [r2]', 'ldrexh r0, [r1]', 'strexhne r0, r1, [r2]', 'clrex', 'pld [r0]', 'pld [r0, #-64]', 'pld [r0, r1, lsl #2]', 'pli [r0]', 'pli [r0, -r1]')
for (const m of ['ldmia', 'ldmib', 'ldmda', 'ldmdb', 'ldmfd', 'ldmed', 'ldmfa', 'ldmea', 'stmia', 'stmib', 'stmda', 'stmdb', 'stmfd', 'stmed', 'stmfa', 'stmea', 'ldm', 'stmeq']) add(`${m} r0, {r1-r4, lr}`, `${m} r0!, {r1}`, `${m} sp!, {r4, r5}`)
add('push {r0}', 'push {r4-r11, lr}', 'pop {pc}', 'pop {r4-r11, pc}', 'popeq {r4, pc}', 'ldmfd sp!, {r4, pc}', 'stmdb sp!, {r4}',
  'bx lr', 'bxeq r3', 'blx r8', 'svc #5', 'svc #0x123456', 'svceq #0', 'bkpt #0xab', 'bkpt #0xffff', 'udf #1', 'udf #0x1234', 'dmb', 'dsb sy', 'isb', 'mrs r0, apsr', 'mrs r3, cpsr', 'msr apsr_nzcvq, r0', 'msr cpsr_f, r1', 'msr apsr_nzcvq, #0xf0000000')
add('ldr r0, =5', 'ldr r0, =0x1234', 'ldr r8, =0xff000000', 'ldr r0, =-1', 'ldr r0, =0x12345678; bx lr', 'ldrne r8, =0x12345678; ldr r1, =0x12345678; ldr r2, =0x9abcdef1; nop', 'ldr r1, =x; nop; x: .word x, 1',
  'x: b x', 'x: beq x', 'x: bl x', 'x: nop; blls x', 'b x; .space 4000; x: nop', 'adr r0, x; nop; nop; x: nop', 'x: nop; adr r0, x', 'ldr r0, x; ldrh r1, x; ldrd r2, r3, x; x: .word 7', 'x: .word 7; ldrb r0, x; ldrd r2, r3, x', 'ittee eq; addeq r0, r1; addeq r0, r2; addne r0, r3; addne r0, r4',
  '.byte 1; .align 2; nop', 'nop; .align 4; nop', '.thumb; nop; .arm; nop', 'b 1f; .thumb; nop; nop; .arm; 1: nop; b 1b', '.thumb; bx pc; nop; .arm; add r0, r0, #1',
  'blx x; b y; .thumb; .thumb_func; x: bx lr; .arm; y: nop', 'blx x; .thumb; nop; .thumb_func; x: bx lr', '.thumb; blx x; bx lr; .align 2; .arm; x: bx lr', '.thumb; nop; blx x; bx lr; nop; .arm; x: bx lr', 'x: bx lr; .thumb; nop; blx x; nop', '.thumb; mrs r0, apsr; msr apsr_nzcvq, r0; sdiv r0, r1, r2',
  'ldr r0, =f; bx r0; .thumb; .thumb_func; f: bx lr', 'ldr r0, =f; bx r0; .type f, %function; f: bx lr')
const armCases = cases

const dir = mkdtempSync(join(tmpdir(), 'enc-'))
const label = (k) => `case_${k}`
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' })

const assembleOne = (src, k, header) => {
  const f = join(dir, label(k))
  writeFileSync(`${f}.s`, `.syntax unified\n${header}\n${src.replaceAll('; ', '\n')}\n`)
  try {
    run('arm-none-eabi-as', ['-o', `${f}.o`, `${f}.s`])
    run('arm-none-eabi-ld', ['-Ttext=0x8000', '-e', '0x8000', '-o', `${f}.elf`, `${f}.o`])
    run('arm-none-eabi-objcopy', ['-O', 'binary', '-j', '.text', `${f}.elf`, `${f}.bin`])
    const b = readFileSync(`${f}.bin`)
    // Long padded programs are stored without their zero filler.
    return b.toString('hex').replace(/(00){64,}/g, (z) => `<${z.length / 2}>`)
  } catch (e) {
    return `error: ${String(e.stderr ?? e).split('\n').filter((l) => /Error/.test(l)).map((l) => l.replace(/^.*?Error: /, '')).join('; ')}`
  }
}
for (const [file, list, header] of [['encodings.json', thumb, '.cpu cortex-m3\n.thumb'], ['encodings-arm.json', armCases, '.cpu cortex-a15\n.arm']]) {
  const out = [...new Set(list)].map((src, k) => [src, assembleOne(src, k, header)])
  writeFileSync(new URL(`./fixtures/${file}`, import.meta.url), `[\n${out.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`)
  console.log(`${file}: ${out.length} cases, ${out.filter(([, h]) => h.startsWith('error')).length} rejected by as`)
}
rmSync(dir, { recursive: true })
