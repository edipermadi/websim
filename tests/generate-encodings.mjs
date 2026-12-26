// Regenerates fixtures/encodings.json (Thumb, Cortex-M3) and encodings-arm.json (ARM, Cortex-A15),
// and the floating-point sets encodings-fp-thumb.json (Cortex-M7) and encodings-fp-arm.json (Cortex-A15),
// and encodings-neon-arm.json and encodings-neon-thumb.json (Cortex-A15),
// and encodings-dsp-arm.json (Cortex-A15) and encodings-dsp-thumb.json (Cortex-M7),
// and the coprocessor and rarer instructions in encodings-other-arm.json and encodings-other-thumb.json (Cortex-A15): [source, hex bytes from GNU as + ld].
// Needs arm-none-eabi binutils. Usage: node tests/generate-encodings.mjs
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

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
  'beq x; .space 252; bne x; .space 2; x: nop', '.byte 1, 2, 3; .align 2; .hword 0x1234, -1; .word -2; .ascii "ab\\n"; .asciz "c"; .balign 8; nop', 'nop; .align 3; nop', 'nop; nop; ldr r1, =.; bx lr', 'nop; ldr r1, =.; ldr r2, =.; ldr r3, =. + 4; bx lr', '1: nop; ldr r0, =1b; ldr r1, =1f; 1: nop; ldr r2, =1b; 1: nop; bx lr', 'nop; 1: nop; ldr r0, =1b + 4; b x; .ltorg; 1: nop; x: ldr r0, =1b + 4; bx lr', 'm: .ascii "abcd"; .equ n, . - m; nop; nop; mov r0, #n', 'mov r0, #n; nop; m: .ascii "abcdef"; n = . - m; mov r1, #n', '1: .word 1, 2; .equ n, . - 1b; 1: nop; mov r0, #n; .word n', '.equ n, 1f - .; nop; 1: nop; 1: nop; mov r0, #n', 'b x; .space 3000; m: .hword 1; x: nop; .equ n, . - m; mov r0, #n', '.equ N, 5; mov r0, #N*2+1; mov r1, #(1<<4)|3; movs r2, #\'A\'', 'nop; .ltorg; ldr r0, =0xdeadbeef; b x; .ltorg; x: ldr r0, =0xcafebabe; nop')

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

cases = []
for (const m of ['vadd', 'vsub', 'vmul', 'vnmul', 'vdiv', 'vmla', 'vmls', 'vnmla', 'vnmls', 'vfma', 'vfms', 'vfnma', 'vfnms']) add(`${m}.f32 s0, s1, s2`, `${m}.f32 s31, s16, s17`, `${m}.f64 d0, d1, d2`, `${m}.f64 d15, d8, d9`)
for (const m of ['vadd', 'vmul']) add(`${m}.f32 s4, s5`, `${m}.f64 d4, d5`)
for (const m of ['vmov', 'vabs', 'vneg', 'vsqrt', 'vcmp', 'vcmpe']) add(`${m}.f32 s0, s1`, `${m}.f32 s31, s2`, `${m}.f64 d3, d12`)
add('vcmp.f32 s3, #0.0', 'vcmpe.f64 d3, #0', 'vmov s0, s1', 'vmov.f32 s0, #1', 'vmov.f32 s1, #-0.125', 'vmov.f64 d1, #31.0', 'vmov s2, #2.5', 'vmov.f32 s5, #1.9375e0',
  'vmov s1, r2', 'vmov r12, s31', 'vmov.f32 s0, r1', 'vmov.32 d3[1], r2', 'vmov.32 r2, d15[0]', 'vmov r0, r1, s3, s4', 'vmov s30, s31, r5, r6', 'vmov r0, r1, d9', 'vmov d9, r2, r3',
  'vmrs apsr_nzcv, fpscr', 'vmrs r4, fpscr', 'vmsr fpscr, r5')
for (const t of ['s32.f32', 'u32.f32', 'f32.s32', 'f32.u32']) add(`vcvt.${t} s1, s2`)
add('vcvt.s32.f64 s1, d2', 'vcvt.u32.f64 s3, d4', 'vcvt.f64.s32 d5, s6', 'vcvt.f64.u32 d7, s9', 'vcvt.f32.f64 s1, d2', 'vcvt.f64.f32 d2, s1', 'vcvtr.s32.f32 s0, s1', 'vcvtr.u32.f64 s0, d1')
for (const t of ['s16', 'u16', 's32', 'u32']) add(`vcvt.${t}.f32 s3, s3, #7`, `vcvt.f32.${t} s2, s2, #16`, `vcvt.f64.${t} d2, d2, #1`, `vcvt.${t}.f64 d9, d9, #15`)
for (const m of ['vldr', 'vstr']) add(`${m} s0, [r1]`, `${m} s1, [r1, #1020]`, `${m} d1, [r1, #-1020]`, `${m}.32 s7, [sp, #4]`, `${m}.f64 d7, [r9, #8]`)
for (const m of ['vldm', 'vstm', 'vldmia', 'vstmia']) add(`${m} r0, {s0-s3}`, `${m} r0!, {s5}`, `${m} r8!, {d2-d9}`, `${m} sp!, {s1, s2, s3}`)
add('vldmdb r0!, {d0, d1}', 'vstmdb sp!, {s0-s31}', 'vpush {s16-s31}', 'vpop {d8-d15}', 'vpush {d3}', 'vpop {s7}',
  'vldr s0, =0x3f800000', 'vldr s9, =0xc0400000', 'vldr s0, =0x3fc00001', 'vldr s0, x; vldr d1, x; nop; x: .word 1, 2', 'x: .word 1, 2; vldr d1, x', 'vldr s3, =x; nop; x: .word 0',
  '.float 1.5, -0.1, 1e10, inf, 0e2.5, 1e-45, 16777219', '.double 1.5, -0.1, 1e300, -inf, 5e-324', '.single 3.14159265358979')
const fpCases = cases
const halves = ['vcvtb.f16.f32 s1, s30', 'vcvtt.f16.f32 s0, s1', 'vcvtb.f32.f16 s1, s30', 'vcvtt.f32.f16 s0, s1']
const fpv5 = []
for (const c of ['eq', 'vs', 'ge', 'gt']) fpv5.push(`vsel${c}.f32 s0, s31, s2`, `vsel${c}.f64 d1, d15, d3`)
for (const m of ['vmaxnm', 'vminnm']) fpv5.push(`${m}.f32 s0, s31, s2`, `${m}.f64 d1, d15, d3`)
for (const m of ['a', 'n', 'p', 'm', 'r', 'x', 'z']) fpv5.push(`vrint${m}.f32 s1, s30`, `vrint${m}.f64 d1, d15`)
for (const m of ['a', 'n', 'p', 'm']) for (const t of ['s32', 'u32']) fpv5.push(`vcvt${m}.${t}.f32 s1, s30`, `vcvt${m}.${t}.f64 s1, d15`)
fpv5.push('vcvtb.f16.f64 s1, d15', 'vcvtt.f16.f64 s0, d1', 'vcvtb.f64.f16 d15, s1', 'vcvtt.f64.f16 d1, s30', 'it eq; vrintzeq.f32 s0, s1', 'it ne; vcvtbne.f16.f32 s0, s1')
const fpThumb = [...fpCases, ...halves, ...fpv5, 'itte gt; vaddgt.f32 s0, s1, s2; vmovgt s3, r0; vnegle.f32 s0, s0', 'it eq; vldreq s0, [r0]']
const fpArm = [...fpCases, ...halves, 'vcvttlt.f16.f32 s0, s1', 'vaddgt.f32 s0, s1, s2', 'vmoveq s0, r1', 'vcvtne.s32.f32 s0, s1', 'vldrmi d0, [r1]', 'vcmpeq.f32 s0, s1', 'vcmpeeq.f32 s0, s1', 'vmlsls.f64 d0, d1, d2', 'vpushvs {d0}', 'vadd.f64 d16, d17, d31', 'vldmia r0, {d16-d31}', 'vmrsne apsr_nzcv, fpscr']

cases = []
const each = (names, types, f) => { for (const n of names.split(' ')) for (const t of types.split(' ')) add(...f(`${n}${t && '.'}${t}`, Number(/\d+$/.exec(t)?.[0] ?? 8))) }
const SU3 = 's8 s16 s32 u8 u16 u32'
const SU4 = `${SU3} s64 u64`
const same = (m) => [`${m} d1, d18, d3`, `${m} q9, q2, q15`]
each('vhadd vrhadd vhsub vcgt vcge vmax vmin vabd vaba vclt vcle', SU3, same)
each('vqadd vqsub', SU4, same)
each('vshl vqshl vrshl vqrshl', SU4, same)
each('vadd vsub', 'i8 i16 i32 i64 f32', same)
each('vmla vmls vmul vceq', 'i8 i16 i32 f32', same)
each('vand vbic vorr vorn veor vbsl vbit vbif', '', same)
each('vtst', '8 16 32', same)
each('vfma vfms vcge vcgt vacge vacgt vaclt vacle vmax vmin vabd vrecps vrsqrts', 'f32', same)
each('vqdmulh vqrdmulh', 's16 s32', (m) => [...same(m), `${m} q1, q2, d3[1]`])
each('vmul', 'p8', same)
each('vpmax vpmin', `${SU3} f32`, (m) => [`${m} d1, d18, d3`])
each('vpadd', 'i8 i16 i32 f32', (m) => [`${m} d1, d18, d3`])
add('vadd.i32 q1, q2', 'vadd.s16 d0, d1, d2', 'vand.u8 q0, q1, q2', 'vmul.u32 d1, d2, d3', 'vmov q1, q2', 'vmov.i32 d1, d2', 'vshl.i8 d1, #3', 'vqadd.s8 d1, d2')
each('vaddl vsubl vabal vabdl vmlal vmlsl vmull', SU3, (m) => [`${m} q1, d18, d3`])
each('vaddw vsubw', SU3, (m) => [`${m} q1, q9, d3`])
each('vaddhn vraddhn vsubhn vrsubhn', 'i16 i32 i64', (m) => [`${m} d1, q9, q3`])
each('vqdmlal vqdmlsl vqdmull', 's16 s32', (m) => [`${m} q1, d18, d3`, `${m} q1, d18, d3[1]`])
each('vmull', 'p8', (m) => [`${m} q1, d18, d3`])
each('vmla vmls vmul', 'i16 i32 f32', (m, b) => [`${m} d1, d18, d3[${64 / b - 1}]`, `${m} q9, q2, d7[1]`, `${m} d1, d2, d5[0]`])
each('vmlal vmlsl vmull', 's16 s32 u16 u32', (m, b) => [`${m} q9, d2, d7[${64 / b - 1}]`, `${m} q1, d2, d4[0]`])
add('vmul.f32 d1, d2, d15[1]', 'vext.8 d1, d2, d3, #7', 'vext.8 q1, q2, q3, #15', 'vext.16 q1, q2, q3, #3', 'vext.32 d1, d2, d3, #1', 'vext.8 q0, q1, #4')
add('vtbl.8 d1, {d2}, d3', 'vtbl.8 d17, {d18-d19}, d20', 'vtbl.8 d1, {d2, d3, d4}, d5', 'vtbx.8 d1, {d4-d7}, d5', 'vtbx.8 d1, {d6}, d5')
each('vdup', '8 16 32', (m, b) => [`${m} d1, d18[${64 / b - 1}]`, `${m} q9, d2[0]`, `${m} q9, r3`, `${m} d1, r12`])
each('vrev64', '8 16 32', (m) => [`${m} d1, d18`, `${m} q9, q2`])
each('vrev32', '8 16', (m) => [`${m} d1, d18`, `${m} q9, q2`])
each('vrev16 vcnt vswp vmvn', '8', (m) => { const x = m.replace(/^(vswp|vmvn)\.8/, '$1'); return [`${x} d1, d18`, `${x} q9, q2`] })
each('vpaddl vpadal', SU3, (m) => [`${m} d1, d18`, `${m} q9, q2`])
each('vcls vqabs vqneg', 's8 s16 s32', (m) => [`${m} d1, d18`, `${m} q9, q2`])
each('vabs vneg', 's8 s16 s32 f32', (m) => [`${m} d1, d18`, `${m} q9, q2`])
each('vclz', 'i8 i16 i32', (m) => [`${m} d1, d18`, `${m} q9, q2`])
each('vtrn vuzp vzip', '8 16 32', (m) => [`${m} d1, d18`, `${m} q9, q2`])
each('vcgt vcge vceq vcle vclt', 's8 s16 s32 f32', (m) => { const x = m.replace(/(vceq\.)s/, '$1i'); return [`${x} d1, d18, #0`, `${x} q9, q2, #0`] })
each('vmovn', 'i16 i32 i64', (m) => [`${m} d1, q9`])
each('vqmovun', 's16 s32 s64', (m) => [`${m} d1, q9`])
each('vqmovn', 's16 s32 s64 u16 u32 u64', (m) => [`${m} d1, q9`])
each('vmovl', SU3, (m) => [`${m} q1, d18`])
each('vshll', `${SU3} i8 i16 i32`, (m, b) => [`${m} q1, d18, #${b}`, ...(m.includes('.i') ? [] : [`${m} q1, d18, #1`, `${m} q1, d18, #${b - 1}`])])
add('vcvt.f16.f32 d1, q9', 'vcvt.f32.f16 q1, d18')
each('vrecpe vrsqrte', 'u32 f32', (m) => [`${m} d1, d18`, `${m} q9, q2`])
for (const t of ['f32.s32', 'f32.u32', 's32.f32', 'u32.f32']) add(`vcvt.${t} d1, d18`, `vcvt.${t} q9, q2`, `vcvt.${t} d1, d18, #1`, `vcvt.${t} q9, q2, #32`)
each('vshr vsra vrshr vrsra', SU4, (m, b) => [`${m} d1, d18, #1`, `${m} q9, q2, #${b}`, `${m} q9, q2, #${b / 2 + 1}`])
each('vsri', '8 16 32 64', (m, b) => [`${m} d1, d18, #1`, `${m} q9, q2, #${b}`])
each('vshl', 'i8 i16 i32 i64', (m, b) => [`${m} d1, d18, #0`, `${m} q9, q2, #${b - 1}`])
each('vsli', '8 16 32 64', (m, b) => [`${m} d1, d18, #1`, `${m} q9, q2, #${b - 1}`])
each('vqshlu', 's8 s16 s32 s64', (m, b) => [`${m} d1, d18, #0`, `${m} q9, q2, #${b - 1}`])
each('vqshl', SU4, (m, b) => [`${m} d1, d18, #0`, `${m} q9, q2, #${b - 1}`])
each('vshrn vrshrn', 'i16 i32 i64', (m, b) => [`${m} d1, q9, #1`, `${m} d1, q9, #${b / 2}`])
each('vqshrun vqrshrun', 's16 s32 s64', (m, b) => [`${m} d1, q9, #1`, `${m} d1, q9, #${b / 2}`])
each('vqshrn vqrshrn', 's16 s32 s64 u16 u32 u64', (m, b) => [`${m} d1, q9, #1`, `${m} d1, q9, #${b / 2}`])
for (const v of ['0', '255', '0x1200', '0xab0000', '0xff000000', '0x12ff', '0x12ffff']) add(`vmov.i32 q9, #${v}`, `vmvn.i32 d1, #${v}`)
for (const v of ['0x12', '0x1200']) add(`vmov.i16 q1, #${v}`, `vmvn.i16 d1, #${v}`, `vorr.i16 q1, #${v}`, `vbic.i16 d1, #${v}`)
for (const v of ['0x12', '0x1200', '0x120000', '0x12000000']) add(`vorr.i32 q1, #${v}`, `vbic.i32 d1, #${v}`)
add('vmov.i8 q1, #0xa5', 'vmov.i64 d1, #0xff00ff00ffff00ff', 'vmov.f32 q1, #1.0', 'vmov.f32 d1, #-0.125', 'vmov.f32 q1, #31.0', 'vmov.i32 q0, #0xffffffff', 'vmov.i64 q0, #0', 'vmov.i32 d0, #0xffffff00')
add('vmov.8 d1[7], r2', 'vmov.16 d18[3], r2', 'vmov.s8 r2, d1[5]', 'vmov.u8 r2, d18[2]', 'vmov.s16 r2, d1[3]', 'vmov.u16 r2, d18[0]')
for (const n of ['vld1', 'vst1']) {
  each(n, '8 16 32 64', (m) => [`${m} {d1}, [r0]`, `${m} {d1, d2}, [r0:128]`, `${m} {q9}, [r0]!`, `${m} {d1-d3}, [r0:64]`, `${m} {d0-d3}, [r0:256], r2`, `${m} {q1, q2}, [sp]!`])
  add(`${n}.8 {d1[7]}, [r0]`, `${n}.16 {d1[3]}, [r0:16]!`, `${n}.32 {d18[1]}, [r0:32], r3`, `${n}.32 {d1[0]}, [r0]`)
}
for (const n of ['vld2', 'vst2']) {
  each(n, '8 16 32', (m) => [`${m} {d1, d2}, [r0]`, `${m} {d1, d3}, [r0:64]!`, `${m} {d0-d3}, [r0:256]`, `${m} {q1, q2}, [r0]!`])
  add(`${n}.8 {d1[7], d2[7]}, [r0:16]`, `${n}.16 {d1[3], d3[3]}, [r0]!`, `${n}.32 {d1[1], d2[1]}, [r0:64]`, `${n}.32 {d1[1], d3[1]}, [r0]`)
}
for (const n of ['vld3', 'vst3']) {
  each(n, '8 16 32', (m) => [`${m} {d1, d2, d3}, [r0]`, `${m} {d1, d3, d5}, [r0:64]!`])
  add(`${n}.8 {d1[7], d2[7], d3[7]}, [r0]`, `${n}.16 {d1[2], d3[2], d5[2]}, [r0]!`, `${n}.32 {d1[1], d2[1], d3[1]}, [r0], r4`)
}
for (const n of ['vld4', 'vst4']) {
  each(n, '8 16 32', (m) => [`${m} {d0-d3}, [r0]`, `${m} {d1, d3, d5, d7}, [r0:128]!`])
  add(`${n}.8 {d0[7], d1[7], d2[7], d3[7]}, [r0:32]`, `${n}.16 {d1[2], d3[2], d5[2], d7[2]}, [r0:64]!`, `${n}.32 {d0[1], d1[1], d2[1], d3[1]}, [r0:128], r4`, `${n}.32 {d0[1], d1[1], d2[1], d3[1]}, [r0:64]`)
}
each('vld1', '8 16 32', (m, b) => [`${m} {d1[]}, [r0]`, `${m} {d1[], d2[]}, [r0]!`, ...(b > 8 ? [`${m} {d1[]}, [r0:${b}]`] : [])])
each('vld2', '8 16 32', (m, b) => [`${m} {d1[], d2[]}, [r0]`, `${m} {d1[], d3[]}, [r0:${2 * b}]!`])
each('vld3', '8 16 32', (m) => [`${m} {d1[], d2[], d3[]}, [r0]`, `${m} {d1[], d3[], d5[]}, [r0], r1`])
each('vld4', '8 16 32', (m, b) => [`${m} {d0[], d1[], d2[], d3[]}, [r0]`, `${m} {d1[], d3[], d5[], d7[]}, [r0:${b === 32 ? 64 : 4 * b}]!`])
add('vld4.32 {d0[], d1[], d2[], d3[]}, [r0:128]', 'vpush {q4-q7}', 'vpop {q1}', 'vldmia r0!, {q0, q1}')
const neonCases = cases
cases = []
const flavours = ['s', 'q', 'sh', 'u', 'uq', 'uh']
for (const f of flavours) for (const o of ['add16', 'asx', 'sax', 'sub16', 'add8', 'sub8']) add(`${f}${o} r1, r10, r3`, `${f}${o} r9, r2, r12`)
for (const m of ['sel', 'qadd', 'qsub', 'qdadd', 'qdsub', 'usad8', 'smuad', 'smuadx', 'smusd', 'smusdx', 'smmul', 'smmulr', 'smulbb', 'smulbt', 'smultb', 'smultt', 'smulwb', 'smulwt']) add(`${m} r1, r10, r3`, `${m} r9, r2, r12`)
for (const m of ['usada8', 'smlad', 'smladx', 'smlsd', 'smlsdx', 'smmla', 'smmlar', 'smmls', 'smmlsr', 'smlabb', 'smlabt', 'smlatb', 'smlatt', 'smlawb', 'smlawt']) add(`${m} r1, r10, r3, r12`, `${m} r9, r2, r12, r4`)
for (const m of ['smlald', 'smlaldx', 'smlsld', 'smlsldx', 'smlalbb', 'smlalbt', 'smlaltb', 'smlaltt', 'umaal']) add(`${m} r1, r10, r3, r12`, `${m} r9, r2, r12, r4`)
for (const m of ['sxtb16', 'uxtb16']) add(`${m} r1, r10`, `${m} r9, r2, ror #8`, `${m} r1, r2, ror #24`)
for (const m of ['sxtab', 'sxtah', 'sxtab16', 'uxtab', 'uxtah', 'uxtab16']) add(`${m} r1, r10, r3`, `${m} r9, r2, r12, ror #16`, `${m} r1, r2, r3, ror #24`)
add('pkhbt r1, r10, r3', 'pkhbt r1, r2, r3, lsl #1', 'pkhbt r9, r2, r12, lsl #31', 'pkhtb r1, r2, r3', 'pkhtb r1, r2, r3, asr #1', 'pkhtb r9, r2, r12, asr #32', 'pkhtb r1, r2, r3, asr #19')
add('ssat16 r1, #1, r2', 'ssat16 r9, #16, r12', 'usat16 r1, #0, r2', 'usat16 r9, #15, r12', 'msr apsr_g, r1', 'msr apsr_nzcvqg, r2', 'msr apsr_nzcvq, r3')
const dspCases = cases
cases = []
for (const m of ['mcr', 'mrc', 'mcr2', 'mrc2']) add(`${m} p15, 0, r1, c13, c0, 2`, `${m} p7, #5, r8, c1, c15, #7`, `${m} p14, 0, r0, c1, c2`)
for (const m of ['mcrr', 'mrrc', 'mcrr2', 'mrrc2']) add(`${m} p15, 1, r1, r8, c14`, `${m} p4, #15, r3, r2, c0`)
for (const m of ['cdp', 'cdp2']) add(`${m} p1, 15, c2, c3, c4, 7`, `${m} p7, 0, c0, c1, c2`)
for (const m of ['ldc', 'stc', 'ldcl', 'stcl', 'ldc2', 'stc2', 'ldc2l', 'stc2l']) add(`${m} p5, c3, [r1]`, `${m} p5, c3, [r8, #1020]`, `${m} p5, c3, [r1, #-4]`, `${m} p5, c3, [r1, #8]!`, `${m} p5, c3, [r1], #-1020`, `${m} p5, c3, [r1], {255}`)
add('ldc p5, c3, x; nop; x: .word 1', 'mrc p14, 0, apsr_nzcv, c0, c1, 0', 'setend be', 'setend le', 'dbg #0', 'dbg #15', 'bxj r3', 'pldw [r1]', 'pldw [r8, #4095]', 'pldw [r1, #-255]', 'pldw [r1, r2]', 'pldw [r1, r9, lsl #3]')
for (const m of ['dmb', 'dsb']) for (const o of ['sy', 'st', 'ish', 'ishst', 'nsh', 'nshst', 'osh', 'oshst']) add(`${m} ${o}`)
const otherThumb = [...cases, 'itt ne; mrcne p15, 0, r0, c13, c0, 3; dbgne #3', 'ldrht r0, [r1]', 'ldrsht r8, [r9, #255]']
const otherArm = [...cases, 'mcrne p15, 0, r0, c7, c10, 5', 'ldclls p5, c3, [r1]', 'ldcls p5, c3, [r1]', 'stclt p5, c3, [r1]', 'dbgeq #3', 'bxjhi r9', 'pldw [r1, #-4095]', 'pldw [r1, -r2, asr #32]']
for (const m of ['ldrht', 'strht', 'ldrsbt', 'ldrsht']) otherArm.push(`${m} r0, [r1]`, `${m} r8, [r9], #255`, `${m} r0, [r1], #-1`, `${m} r0, [r1], r2`, `${m} r0, [r1], -r12`, `${m}ne r0, [r1], #18`)
cases = dspCases
for (const list of [otherThumb, otherArm]) {
  for (const m of ['fldmiax', 'fldmfdx', 'fstmiax', 'fstmeax']) list.push(`${m} r0, {d1}`, `${m} r8!, {d0-d15}`, `${m} sp!, {d16-d31}`)
  for (const m of ['fldmdbx', 'fldmeax', 'fstmdbx', 'fstmfdx']) list.push(`${m} r0!, {d1}`, `${m} sp!, {d8-d23}`)
}
// A list with one register becomes a plain load or store.
for (const r of ['r1', 'r8']) for (const b of ['r0', 'r9', 'sp']) for (const w of ['', '!']) for (const m of ['ldm', 'ldmdb', 'stm', 'stmdb', 'ldm.w', 'stm.w']) {
  // GNU as 2.44 encodes ldm sp, {r8} as ldr r0, [sp], and refuses .w there.
  if (b !== 'sp' || w || !/^(ldm|stm)/.test(m) || (r === 'r1' && !m.endsWith('.w')) || m.endsWith('db')) otherThumb.push(`${m} ${b}${w}, {${r}}`)
}
otherThumb.push('ldm r0, {r0}', 'stm r0, {r0}', 'stm r0!, {r0}', 'ldm r8, {pc}', 'ldm r8!, {lr}', 'it eq; ldmeq r8!, {r1}')
otherThumb.push('it eq; fldmiaxeq r0!, {d0-d3}')
otherArm.push('fstmdbxne r0!, {d0-d3}', 'fldmiax pc, {d0}', 'vldmia pc, {s0-s3}', 'vstmia pc, {d0}', 'vstr s1, [pc, #8]', 'vstr d1, [pc, #-1020]', 'vstr s1, x; nop; x: .word 1', 'vmov s8, s9, sp, r7', 'vmov s8, s9, r7, sp', 'vmov sp, r7, s8, s9', 'vmov d0, sp, r1',
  'vmov r0, sp, d0', 'vmov s0, sp', 'vmov sp, s0', 'vmov.32 d0[1], sp', 'vmov.32 sp, d0[0]', 'vmov.16 d0[1], sp', 'vmov.u8 sp, d17[3]', 'vdup.32 q0, sp', 'vmrs sp, fpscr')
const dspThumb = [...cases, 'it eq; uadd8eq r0, r1, r2', 'ite ge; smladge r0, r1, r2, r3; smlalttlt r0, r1, r2, r3', 'it ne; pkhbtne r0, r1, r2, lsl #4', 'uadd8 r0, r1, sp']
const dspArm = [...cases, 'uadd8eq r0, r1, r2', 'smladge r0, r1, r2, r3', 'smlalttlt r0, r1, r2, r3', 'pkhbtne r0, r1, r2, lsl #4', 'seleq r0, r1, r2', 'uxtab16hi r0, r1, r2, ror #8', 'msr apsr_g, #0xf0000', 'msr apsr_nzcvqg, #0xf0000000', 'uadd8 r0, r1, sp',
  'ldrexd r0, r1, [r2]', 'ldrexd r4, r5, [r8]', 'strexd r6, r0, r1, [r2]', 'strexdne r9, r4, r5, [r8]', 'swp r0, r1, [r2]', 'swpb r8, r9, [r10]', 'swpeq r0, r0, [r2]',
  '.thumb; ldrexd r0, r3, [r2]', '.thumb; strexd r6, r0, r3, [r2]', '.thumb; umaal r0, r1, r2, r3']

const dir = mkdtempSync(join(tmpdir(), 'enc-'))
const label = (k) => `case_${k}`
const run = promisify(execFile)

const assembleOne = async (src, k, header) => {
  const f = join(dir, label(k))
  writeFileSync(`${f}.s`, `.syntax unified\n${header}\n${src.replaceAll('; ', '\n')}\n`)
  try {
    await run('arm-none-eabi-as', ['-o', `${f}.o`, `${f}.s`])
    await run('arm-none-eabi-ld', ['-Ttext=0x8000', '-e', '0x8000', '-o', `${f}.elf`, `${f}.o`])
    await run('arm-none-eabi-objcopy', ['-O', 'binary', '-j', '.text', `${f}.elf`, `${f}.bin`])
    const b = readFileSync(`${f}.bin`)
    // Long padded programs are stored without their zero filler.
    return b.toString('hex').replace(/(00){64,}/g, (z) => `<${z.length / 2}>`)
  } catch (e) {
    return `error: ${String(e.stderr ?? e).split('\n').filter((l) => /Error/.test(l)).map((l) => l.replace(/^.*?Error: /, '')).join('; ')}`
  }
}
for (const [file, list, header] of [
  ['encodings.json', thumb, '.cpu cortex-m3\n.thumb'],
  ['encodings-arm.json', armCases, '.cpu cortex-a15\n.arm'],
  ['encodings-fp-thumb.json', fpThumb, '.cpu cortex-m7\n.fpu fpv5-d16\n.thumb'],
  ['encodings-fp-arm.json', fpArm, '.cpu cortex-a15\n.fpu neon-vfpv4\n.arm'],
  ['encodings-dsp-arm.json', dspArm, '.cpu cortex-a15\n.arm'],
  ['encodings-dsp-thumb.json', dspThumb, '.cpu cortex-m7\n.thumb'],
  ['encodings-other-arm.json', otherArm, '.cpu cortex-a15\n.fpu neon-vfpv4\n.arm'],
  ['encodings-other-thumb.json', otherThumb, '.cpu cortex-a15\n.fpu neon-vfpv4\n.thumb'],
  ['encodings-neon-arm.json', neonCases, '.cpu cortex-a15\n.fpu neon-vfpv4\n.arm'],
  ['encodings-neon-thumb.json', neonCases, '.cpu cortex-a15\n.fpu neon-vfpv4\n.thumb'],
]) {
  const todo = [...new Set(list)]
  const out = new Array(todo.length)
  let next = 0
  await Promise.all(Array.from({ length: 6 }, async () => { while (next < todo.length) { const k = next++; out[k] = [todo[k], await assembleOne(todo[k], k, header)] } }))
  writeFileSync(new URL(`./fixtures/${file}`, import.meta.url), `[\n${out.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`)
  console.log(`${file}: ${out.length} cases, ${out.filter(([, h]) => h.startsWith('error')).length} rejected by as`)
}
rmSync(dir, { recursive: true })
