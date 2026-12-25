import { NEON_BASES } from '../src/core/encoder-neon'
import { describeOp } from '../src/reference'
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/core/assembler'
import { CODE_BASE, Machine, RAM_BASE, STACK_TOP } from '../src/core/machine'
import { examples } from '../src/examples'

const load = (src: string) => {
  const { program, errors } = assemble(src)
  expect(errors).toEqual([])
  const m = new Machine()
  m.load(program!)
  return m
}
const run = (src: string, limit = 1e6) => {
  const m = load(src)
  while (limit-- && m.step());
  return m
}
const firstError = (src: string) => assemble(src).errors[0]

describe('examples', () => {
  it.each(examples.map((e) => [e.title, e] as const))('%s', (_t, e) => {
    const m = run(e.source)
    expect(m.output).toBe(e.output)
    expect(m.stopped?.kind).toBe('exit')
  })
})

describe('stopping', () => {
  it('ends when the program returns to the reset LR', () => {
    expect(run('movs r0, #42\nbx lr').stopped).toEqual({ kind: 'exit', message: 'Program returned. r0 = 42' })
  })
  it('detects an idle loop', () => { expect(run('b .').stopped?.kind).toBe('loop') })
  it('can continue after bkpt', () => {
    const m = run('bkpt #1\nmovs r0, #3\nbx lr')
    expect(m.stopped?.kind).toBe('breakpoint')
    m.step()
    expect(m.r[0]).toBe(3)
  })
  it.each([
    ['ldr r0, [r1]', /read of 4 bytes from unmapped address 0x00000000/],
    ['ldr r1, =_x\nstr r0, [r1]\nnop\n_x: .word 0', /read-only/],
    ['nop', /past the end/],
    ['ldr r0, =f\nmovs r1, #1\nbic r0, #1\nbx r0\n.align 2\nf: nop', /Thumb state/],
    ['udf #0', /undefined/],
    ['movs r0, #1\nldm r0, {r1, r2}', /alignment/],
    ['svc #99', /not a simulator service/],
  ])('faults: %s', (src, message) => {
    const m = run(src)
    expect(m.stopped?.kind).toBe('fault')
    expect(m.stopped?.message).toMatch(message)
  })
  it('leaves state untouched by a faulting instruction', () => {
    const m = run(`ldr r1, =${STACK_TOP - 4}\nmovs r2, #9\nstrd r2, r2, [r1]`)
    expect(m.stopped?.kind).toBe('fault')
    expect(m.peek(STACK_TOP - 4)).toBe(0)
  })
  it('calls through .thumb_func labels loaded from the pool', () => {
    expect(run('push {lr}\nldr r3, =f\nblx r3\npop {pc}\n.thumb_func\nf: movs r0, #7\nbx lr').r[0]).toBe(7)
  })
})

describe('instruction set selection', () => {
  const target = (src: string) => { const p = assemble(src).program!; return [p.profile, p.entryThumb] }
  it.each([
    ['nop', ['m', true]],
    ['.cpu cortex-m4\nnop', ['m', true]],
    ['.arm\nnop', ['a', false]],
    ['.cpu cortex-a7\nnop', ['a', false]],
    ['.arch armv7-a\n.thumb\nnop', ['a', true]],
    ['.arm\nf: bx lr\n.thumb\n_start: nop', ['a', true]],
    ['.code 32\nnop', ['a', false]],
  ])('%j', (src, want) => { expect(target(src)).toEqual(want) })

  it('returns to the reset LR from ARM state', () => { expect(run('.arm\nmov r0, #42\nbx lr').stopped?.message).toBe('Program returned. r0 = 42') })
  it('rejects a misaligned ARM target', () => { expect(run('.arm\nldr r0, =0x8002\nbx r0').stopped?.message).toMatch(/not a valid ARM address/) })
  it('does not set bit 0 on ARM functions', () => {
    expect(run('.arm\nldr r1, =f\nbx lr\n.type f, %function\nf: nop').r[1] & 1).toBe(0)
  })
  it('undoes a state change', () => {
    const m = load('.arm\nblx f\n.thumb\nf: nop')
    m.step()
    expect(m.thumb).toBe(1)
    m.undo()
    expect(m.thumb).toBe(0)
  })
  it.each([
    ['.cpu cortex-m3\n.arm\nnop', 2, /only run Thumb/],
    ['.cpu z80\nnop', 1, /Unknown cpu/],
    ['.arm\nbl f\n.thumb\nf: nop', 2, /"f" is Thumb code; use blx f/],
    ['.arm\nblx f\nf: nop', 2, /already ARM code; use bl/],
    ['blx f\nf: nop', 1, /already Thumb code/],
    ['.arm\ncbz r0, x\nx: nop', 2, /not available in ARM state/],
    ['rsc r0, r1, r2', 1, /only available in ARM state/],
    ['.arm\nadd r0, r1, #0x101', 2, /cannot be encoded/],
    ['.arm\nldrd r1, r2, [r3]', 2, /even first register/],
    ['.arm\nldrh r0, [r1, #300]', 2, /-255 to 255/],
    ['.arm\nmovs pc, lr', 2, /exception return/],
  ])('reports %j', (src, line, message) => {
    const e = firstError(src)
    expect(e.message).toMatch(message)
    expect(e.line).toBe(line)
  })
})

describe('floating point', () => {
  const fpu = (src: string) => assemble(src).program!.fpu
  it.each([
    ['nop', 'none'], ['vadd.f32 s0, s1, s2', 'sp'], ['.cpu cortex-m4\nnop', 'sp'], ['.cpu cortex-m7\nnop', 'dp'], ['.arm\nnop', 'neon'],
    ['.cpu cortex-m7\n.fpu fpv5-sp-d16\nnop', 'sp'], ['.cpu cortex-a15\n.fpu neon-vfpv4\nnop', 'neon'], ['.cpu cortex-a9\n.fpu vfpv3-d16\nnop', 'dp'], ['.cpu cortex-m3\nnop', 'none'],
  ])('%j selects %s', (src, want) => { expect(fpu(src)).toBe(want) })

  it.each([
    ['.cpu cortex-m3\nvadd.f32 s0, s1, s2', 2, /no floating-point unit/],
    ['vadd.f64 d0, d1, d2', 1, /no double-precision/],
    ['.cpu cortex-m7\nvldr d16, [r0]', 2, /d0 to d15/],
    ['vadd s0, s1, s2', 1, /needs a type/],
    ['vadd.f32 d0, d1, d2', 1, /needs s registers/],
    ['vmov.f32 s0, #0.1', 1, /cannot be encoded/],
    ['vldr s0, =1.5', 1, /0x3fc00000 is 1.5/],
    ['vpush {s0, s2}', 1, /consecutive/],
    ['vcvt.f32 s0, s1', 1, /two types/],
    ['vaddeq.f32 s0, s1, s2', 1, /needs an IT block/],
    ['.float abc\nnop', 1, /not a decimal/],
    ['.fpu fast\nnop', 1, /Unknown FPU/],
  ])('reports %j', (src, line, message) => {
    const e = firstError(src)
    expect(e.message).toMatch(message)
    expect(e.line).toBe(line)
  })

  it.each([['1.5', '1.5'], ['0.1', '0.1'], ['-0.0', '-0'], ['inf', 'inf'], ['1e-45', '1e-45'], ['16777216', '16777216'], ['3.4028235e38', '3.4028235e+38']])('prints .float %s as %s', (text, want) => {
    expect(run(`vldr s0, x\nsvc #5\nbx lr\n.align 2\nx: .float ${text}`).output).toBe(want)
  })
  it('faults on vldr from an unaligned address', () => { expect(run('ldr r0, =0x20000001\nvldr s0, [r0]').stopped?.message).toMatch(/alignment/) })
  it('undoes register and status changes', () => {
    const m = load('vmov.f32 s0, #1.0\nvmov.f32 s1, #3.0\nvdiv.f32 s0, s0, s1\nnop')
    m.step(); m.step(); m.step()
    expect([m.fpu.single(0), m.fpu.fpscr]).toEqual([Math.fround(1 / 3), 16])
    m.undo()
    expect([m.fpu.single(0), m.fpu.fpscr]).toEqual([1, 0])
  })
  it('gives the same results on the fast path and the exact path', () => {
    const src = (ixc: string) => `mov r0, #${ixc}\nvmsr fpscr, r0\nldr r1, =3000\nvmov.f32 s0, #1.0\nvmov.f32 s1, #3.0\nvldr s2, =0x3f8147ae\nl: vdiv.f32 s3, s0, s1\nvmla.f32 s0, s3, s2\nvsub.f32 s4, s0, s3\nvmul.f32 s0, s4, s2\nsubs r1, #1\nbne l\nvmrs r2, fpscr\nbx lr`
    // The fast path needs the inexact flag to be set already.
    const slow = run(src('0'))
    const fast = run(src('16'))
    expect([...fast.fpu.words]).toEqual([...slow.fpu.words])
    expect(fast.r[2]).toBe(slow.r[2])
  })
})

describe('NEON', () => {
  const A15 = '.cpu cortex-a15\n'
  it.each([
    ['vadd.i32 q0, q1, q2', 1, /Cortex-M has no NEON/],
    ['.cpu cortex-m7\nvld1.8 {d0}, [r0]', 2, /Cortex-M has no NEON/],
    ['.cpu cortex-a9\n.fpu vfpv3-d16\nvadd.i32 q0, q1, q2', 3, /no NEON/],
    [`${A15}vaddeq.i32 q0, q1, q2`, 2, /condition/],
    [`${A15}vadd.i32 q0, d1, d2`, 2, /do not fit/],
    [`${A15}vadd q0, q1, q2`, 2, /needs a type/],
    [`${A15}vhadd.f32 q0, q1, q2`, 2, /does not support .f32/],
    [`${A15}vpadd.i32 q0, q1, q2`, 2, /do not fit/],
    [`${A15}vshr.u8 d0, d1, #9`, 2, /1 to 8/],
    [`${A15}vmov.i32 q0, #0x1234`, 2, /cannot be encoded/],
    [`${A15}vmov.f32 q0, #abc`, 2, /cannot be encoded|number/],
    [`${A15}vmla.i16 q0, q1, d8[0]`, 2, /d0 to d7/],
    [`${A15}vdup.32 q0, d1[2]`, 2, /Lane 2 does not exist/],
    [`${A15}vld1.8 {d0, d3}, [r0]`, 2, /consecutive/],
    [`${A15}vld2.8 {d0, d1, d2}, [r0]`, 2, /cannot transfer/],
    [`${A15}vld1.8 {d0}, [r0:128]`, 2, /Alignment/],
    [`${A15}vld1.8 {d0}, [r0], #8`, 2, /use !/],
    [`${A15}vadd.i32 q0, q1, q16`, 2, /do not fit/],
    [`${A15}vadd.i32`, 2, /./],
    [`${A15}vld1.8`, 2, /./],
  ])('reports %j', (src, line, message) => {
    const e = firstError(src)
    expect(e.message).toMatch(message)
    expect(e.line).toBe(line)
  })

  // Results checked against QEMU, which random inputs rarely reach.
  it.each([
    ['0x7e800000', '0x0', 0x08], ['0xff7fffff', '0x80000000', 0x08], ['0x7f800000', '0x0', 0], ['0x80000001', '0xff800000', 0x82], ['0x7f800001', '0x7fc00000', 1], ['0x3f800000', '0x3f7f8000', 0], ['0x7e7fffff', '0x800000', 0],
  ])('vrecpe.f32 of %s is %s', (x, want, flags) => {
    const m = run(`${A15}ldr r0, =${x}\nvdup.32 d0, r0\nvrecpe.f32 d1, d0\nvmov.32 r0, d1[0]\nvmrs r1, fpscr`)
    expect('0x' + m.r[0].toString(16)).toBe(want)
    expect(m.r[1]).toBe(flags)
  })
  it('honours the requested alignment', () => {
    expect(run(`${A15}ldr r0, =0x20000004\nvld1.32 {d0}, [r0:64]`).stopped?.message).toMatch(/Alignment fault/)
    expect(run(`${A15}ldr r0, =0x20000001\nvld1.8 {d0}, [r0]\nbx lr`).stopped?.message).not.toMatch(/fault/)
  })
  it('undoes a load, its write-back and the lanes', () => {
    const m = new Machine()
    m.load(assemble(`${A15}ldr r0, =0x20000000\nvmov.i8 q0, #5\nvst1.8 {q0}, [r0]!\nvld2.8 {d2-d3}, [r0]!`).program!)
    m.step(); m.step()
    const before = [m.r[0], m.fpu.save().join(), m.peek(0x20000000)]
    m.step(); m.step()
    expect(m.peek(0x20000000)).toBe(5)
    m.undo(); m.undo()
    expect([m.r[0], m.fpu.save().join(), m.peek(0x20000000)]).toEqual(before)
  })
  it('describes every instruction', () => {
    for (const base of NEON_BASES.filter((b) => !['vaclt', 'vacle'].includes(b))) expect(describeOp(base), base).not.toMatch(/Undefined/)
  })
})

describe('undo', () => {
  it('rewinds to the exact initial state', () => {
    const state = (m: Machine) => JSON.stringify([[...m.r], m.apsr, m.it, m.output, Buffer.from(m.ram).toString('base64')])
    const m = load(examples.find((e) => e.id === 'sort')!.source)
    const trace = [state(m)]
    while (m.step()) trace.push(state(m))
    for (let k = trace.length - 1; k >= 0; k--) {
      expect(m.undo()).toBe(true)
      expect(state(m) === trace[k]).toBe(true)
    }
    expect(m.undo()).toBe(false)
  })
})

describe('layout', () => {
  it('places sections and symbols', () => {
    const { program } = assemble('main: nop\n.data\na: .byte 1\n.align 2\nb: .word a\n.bss\nc: .space 4')
    expect(program!.symbols.get('main')).toBe(CODE_BASE)
    expect(program!.symbols.get('b')).toBe(RAM_BASE + 4)
    expect(program!.symbols.get('c')).toBe(RAM_BASE + 8)
    expect([...program!.data]).toEqual([1, 0, 0, 0, 0, 0, 0, 0x20])
  })
  it('starts at _start even when it is not first', () => {
    expect(assemble('nop\n_start: nop').program!.entry).toBe(CODE_BASE + 2)
  })
})

describe('diagnostics', () => {
  it.each([
    ['nop\nmvo r0, r1', 2, /Did you mean "m/],
    ['b nowhere', 1, /Undefined symbol "nowhere"/],
    ['addeq r0, r1', 1, /needs an IT block/],
    ['it eq\nmovne r0, r1', 2, /condition "eq"/],
    ['itt eq\nmoveq r0, r1', 2, /not complete/],
    ['itt eq\nbeq .\nmoveq r0, r1', 2, /last instruction/],
    ['x: nop\nx: nop', 2, /already defined on line 1/],
    ['movs r0, #0x12345678', 1, /cannot be encoded/],
    ['ldr r0, [r1, #5000]', 1, /out of range/],
    ['cbz r0, x\n.space 200\nx: nop', 1, /126 bytes/],
    ['.data\nnop', 2, /must be in the \.text/],
    ['.byte 300', 1, /does not fit/],
    ['.equ a, b\n.equ b, a\nmov r0, #a', 3, /in terms of itself/],
    ['add r0, r1, r2, r3', 1, /Expected a shift/],
    ['ldr r0, [r1', 1, /Cannot parse address/],
    ['mov r0', 1, /takes 2 or 3/],
    ['.word 1 +', 1, /ends too early/],
    ['add r0', 1, /missing|takes/],
    ['', 1, /no instructions/],
    ['ldr r0, =nothing', 1, /Undefined symbol/],
  ])('%j', (src, line, message) => {
    const e = firstError(src)
    expect(e.message).toMatch(message)
    expect(e.line).toBe(line)
  })
})

it('runs fast enough for interactive use', () => {
  const m = load('ldr r0, =1000000\nl: subs r0, #1\nbne l\nbx lr')
  const t = performance.now()
  while (m.step());
  const mips = m.executed / (performance.now() - t) / 1000
  console.log(`${mips.toFixed(1)} million instructions per second`)
  expect(mips).toBeGreaterThan(0.5)
})
