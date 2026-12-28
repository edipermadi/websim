import { spawn, spawnSync } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/rv32/assembler'
import { examples } from '../src/rv32/examples'
import { GROUPS } from '../src/rv32/libc'
import { FUNCTIONS } from '../src/rv32/libc/docs'
import { Machine } from '../src/rv32/machine'
import { qemuProject } from '../src/rv32/qemu'

function load(source: string) {
  const { program, errors } = assemble(source)
  expect(errors).toEqual([])
  const m = new Machine()
  m.load(program!)
  return { m, program: program! }
}
function run(source: string, input = '') {
  const { m, program } = load(source)
  m.type(input)
  for (let k = 0; k < 5e6 && m.step(); k++) { /* run to the end */ }
  return { m, program, out: m.output, end: m.stopped?.message }
}
const IN = 'addi sp, sp, -16\nsw ra, 12(sp)\n', OUT = '\nlw ra, 12(sp)\naddi sp, sp, 16\nret\n'
/** A program that calls a function with these arguments. The result is in s0 at the end. */
const call = (f: string, args: string[], data = '') => `${IN}${args.map((a, k) => `${/^[-\d']/.test(a) ? 'li' : 'la'} a${k}, ${a}`).join('\n')}\ncall ${f}\nmv s0, a0\nli a0, 0${OUT}.data\n${data}`
const result = (f: string, args: string[], data = '') => { const r = run(call(f, args, data)); expect(r.end).toBe('Program exited.'); return r.m.r[8] | 0 }
const print = (format: string, setup: string, data = '') => run(`${IN}${setup}\nla a0, f\ncall printf\nli a0, 0${OUT}.data\n.balign 8\n${data}\nf: .asciz "${format}"`).out
/** Puts a double in a pair of registers, as printf needs it. */
const pair = (label: string, low: number) => `la t0, ${label}\nlw a${low}, 0(t0)\nlw a${low + 1}, 4(t0)\n`
const SORT = `${IN}la a0, list\nli a1, 4\nli a2, 4\nla a3, compare\ncall qsort\nla t0, list\nlw a1, 0(t0)\nlw a2, 4(t0)\nlw a3, 8(t0)\nlw a4, 12(t0)\nla a0, f\ncall printf\nli a0, 0${OUT}
compare: lw a0, 0(a0)\nlw a1, 0(a1)\nsub a0, a0, a1\nret\n.data\nlist: .word 30, 10, 40, -20\nf: .asciz "%d %d %d %d\\n"`

describe('RV32 C library', () => {
  it('prints with printf', () => {
    expect(print('%d %u %x', 'li a1, -5\nli a2, -1\nli a3, 0x12345678')).toBe('-5 4294967295 12345678')
    expect(print('[%5d|%-5d|%05d]', 'li a1, 42\nli a2, 42\nli a3, 42')).toBe('[   42|42   |00042]')
    expect(print('%c%s%% %lld', "li a1, 'a'\nla a2, s\nli a4, -1\nli a5, -1", 's: .asciz "bc"')).toBe('abc% -1')
    // Doubles go in pairs that begin with an even register, so a1 is left out.
    expect(print('%.3f %g %d', `${pair('x', 2)}${pair('y', 4)}li a6, 7`, 'x: .double 2.5\ny: .double -0.125')).toBe('2.500 -0.125 7')
    expect(print('%s', 'la a1, s', 's: .asciz "grün €"')).toBe('grün €')
    // More than eight arguments go on the stack.
    expect(run(`${IN}addi sp, sp, -16\nli t0, 8\nsw t0, 0(sp)\nli t0, 9\nsw t0, 4(sp)\nla a0, f\n${[1, 2, 3, 4, 5, 6, 7].map((k) => `li a${k}, ${k}`).join('\n')}\ncall printf\naddi sp, sp, 16\nli a0, 0${OUT}.data\nf: .asciz "%d%d%d%d%d%d%d%d%d"`).out).toBe('123456789')
  })
  it('has memory, string and other functions', () => {
    expect(result('strlen', ['s'], 's: .asciz "12345"')).toBe(5)
    expect(result('strcmp', ['s', 's'], 's: .asciz "x"')).toBe(0)
    expect(result('atoi', ['s'], 's: .asciz "-123"')).toBe(-123)
    expect(result('strtol', ['s', '0', '16'], 's: .asciz "ff"')).toBe(255)
    // Too large, which sets errno.
    expect(result('strtol', ['s', '0', '10'], 's: .asciz "99999999999"')).toBe(2 ** 31 - 1)
    expect(result('toupper', ["'a'"])).toBe(65)
    expect(result('abs', ['-77'])).toBe(77)
    expect(run(`${IN}la a0, s\ncall atof\nli a7, 3\necall\nli a0, 0${OUT}.data\ns: .asciz "-2.75e1"`).out).toBe('-27.5')
    const { m, program } = run(call('memcpy', ['to', 'from', '7'], 'to: .fill 8, 1, 9\nfrom: .ascii "abcdefgh"'))
    const at = program.symbols.get('to')!
    expect(Array.from({ length: 8 }, (_, k) => m.peek(at + k))).toEqual([97, 98, 99, 100, 101, 102, 103, 9])
    expect(run(call('memset', ['to', '0', '4000'], 'to: .fill 4001, 1, 9')).m.ram.subarray(0, 4001).reduce((a, b) => a + b, 0)).toBe(9)
    // Two different numbers, and the same ones again after the same srand.
    const r = run(`${IN}li a0, 5\ncall srand\ncall rand\nmv s0, a0\ncall rand\nmv s1, a0\nli a0, 5\ncall srand\ncall rand\nmv s2, a0\nli a0, 0${OUT}`).m.r
    expect([r[18] === r[8], r[9] === r[8]]).toEqual([true, false])
  })
  it('allocates memory until there is no more', () => {
    const { m, end } = run(`${IN}li s0, 0\n1: li a0, 1000\ncall malloc\nbeqz a0, 2f\nsw s0, 0(a0)\naddi s0, s0, 1\nj 1b\n2: li a0, 0${OUT}`)
    expect(end).toBe('Program exited.')
    expect(m.r[8]).toBeGreaterThan(50)
    expect(result('malloc', ['16'])).toBeGreaterThan(0x20010000)
  })
  it('calls back into the program', () => { expect(run(SORT).out).toBe('-20 10 30 40\n') })
  it('works in programs with compressed instructions and with interrupts', () => {
    expect(run(`.option rvc\n${SORT}`).out).toBe('-20 10 30 40\n')
    // The handler interrupts the library, so it must keep all registers.
    const ticks = `la t0, trap\ncsrw mtvec, t0\nli t1, 0x2004000\nsw zero, 4(t1)\nli t0, 100\nsw t0, 0(t1)\nli t0, 0x80\ncsrw mie, t0\ncsrsi mstatus, 8\nla a0, s\ncall puts\nlw a0, n\nsltiu a0, a0, 10\naddi a0, a0, 2\ncall exit\n.balign 4
trap: addi sp, sp, -16\nsw t0, 0(sp)\nsw t1, 4(sp)\nla t1, n\nlw t0, 0(t1)\naddi t0, t0, 1\nsw t0, 0(t1)\nli t1, 0x2004000\nlw t0, 0(t1)\naddi t0, t0, 50\nsw t0, 0(t1)\nlw t0, 0(sp)\nlw t1, 4(sp)\naddi sp, sp, 16\nmret\n.data\nn: .word 0\ns: .asciz "${'long '.repeat(20)}"`
    expect(run(ticks)).toMatchObject({ out: `${'long '.repeat(20)}\n`, end: 'Program exited with code 2.' })
  })
  it.each(Object.values(GROUPS).flat())('%s can be called, and used by its address', (name) => {
    const { program } = load(`call ${name}\nla a0, ${name}\n.rodata\n.balign 4\n.word ${name}`.replace('.rodata', '.section .rodata'))
    expect(program.libc).toBe(true)
    expect(new DataView(program.code.buffer, program.code.length - 4).getUint32(0, true)).toBe(program.symbols.get(name)!)
    expect(FUNCTIONS).toHaveProperty(name)
  })
  it('describes every function, and no other', () => { expect(Object.keys(FUNCTIONS).sort()).toEqual(Object.values(GROUPS).flat().sort()) })
  it('gives way to the names of the program, and stays away if it is not used', () => {
    const { program, out } = run('call puts\nli a7, 1\necall\nli a7, 10\necall\nputs: li a0, 5\nret')
    expect([program.libc, out]).toEqual([false, '5'])
    expect(run('.equ exit, 7\nli a0, exit\nret').end).toBe('Program returned. a0 = 7')
    expect(assemble('call put').errors).toHaveLength(1)
    expect(assemble('call puts', undefined, false).errors).toHaveLength(1)
    expect(run('li a0, 0x20010000\nlw a0, 0(a0)').end).toMatch(/nothing is mapped at 0x20010000/)
    expect(run('li a0, 0x30000\nlw a0, 0(a0)').end).toMatch(/nothing is mapped at 0x00030000/)
    expect(run('li a0, 1\nret').end).toBe('Program returned. a0 = 1')
  })
  it('gives the exit code, also a negative one', () => {
    expect(run('li a0, -3\ncall exit').end).toBe('Program exited with code -3.')
    expect(run(call('puts', ['s'], 's: .asciz "x"').replace('li a0, 0', 'li a0, 4')).end).toBe('Program exited with code 4.')
  })
  it('says which function had a fault, and who called it', () => {
    const { m, end } = run('nop\nli a0, 0\ncall strlen')
    expect(end).toMatch(/nothing is mapped at 0x00000000 .*in strlen\)/)
    expect(m.libraryCall.from).toBe(0x10008)
    expect(run(call('puts', ['s'], 's: .asciz "x"').replace('call puts', 'li t0, 0x30000\nsw t0, 0(t0)\ncall puts')).end).toMatch(/0x00030000 is in the program, which is read-only/)
  })
  it('can be undone', () => {
    const { m } = load(call('puts', ['s'], 's: .asciz "€"'))
    const ram = m.ram.slice()
    while (m.step());
    expect(m.output).toBe('€\n')
    while (m.undo());
    expect(m.output).toBe('')
    expect(m.ram).toEqual(ram)
    while (m.step());
    expect(m.output).toBe('€\n')
  })
  it('waits for a whole line of input', () => {
    const { m } = load(`${IN}la a0, f\nla a1, n\ncall scanf\nlw a0, n${OUT}.data\nn: .word 0\nf: .asciz "%d"`)
    const steps = () => { while (m.step()); return m.stopped!.message }
    expect(steps()).toBe('Waiting for input.')
    const { executed } = m
    expect(steps()).toBe('Waiting for input.')
    expect(m.executed).toBe(executed)
    m.type('4')
    expect(steps()).toBe('Waiting for input.')
    m.type('2\n')
    expect(steps()).toBe('Program exited with code 42.')
    expect(m.output).toBe('42\n')
  })
})

describe('RV32 project for QEMU', () => {
  const hasTools = [['make', '--version'], ['qemu-system-riscv32', '--version'], ['riscv64-unknown-elf-as', '--version']].every(([t, a]) => spawnSync(t, [a]).status === 0)
  const EXIT = '\nli a0, 0\nli a7, 93\necall\n'
  const say = (n: number, setup = '') => `${setup}${setup && '\n'}li a7, ${n}\necall\n`
  const line = say(11, "li a0, '\\n'")
  // They change to an exponent below 1e-6 and from 1e21 on.
  const DOUBLES = ['20', '-100', '5000', '123456789', '1.5', '-0.1', '0.001', '0.0001234', '0.00001', '0.000001', '0.0000015', '1e-7', '-1.25e-7', '1e20', '123456789012345678901', '9.99e20', '1e21', '-1.5e21', '1e100', '1.7976931348623157e308', '5e-324', '2.2250738585072014e-308', '0', '-0.0', '0.3333333333333333', '9007199254740992', 'inf', '-inf', 'nan']
  const SINGLES = ['20', '-100', '16777216', '0.1', '3.4028235e38', '1e-45', '1e20', '1e21', '1e-6', '1e-7', '0.33333334', '1234.5', '0', '-0.0', 'inf', '-inf', 'nan']
  const programs: [string, string, string][] = [
    ...examples.map((e): [string, string, string] => [e.title, e.source, e.input ?? '']),
    ['no names', `li a0, 'x'\nli a7, 11\necall\nli a0, 3\nli a7, 93\necall`, ''],
    ['returning', 'li a0, 7\nret', ''],
    ['services that keep registers', `la t0, d\nfld fa0, 0(t0)\nflw fs1, 8(t0)\nli a1, 1\nli t6, 9\nli s0, 30\nli a0, -2147483648\n${[1, 34, 35, 36, 3].map((n) => say(n) + line.replace("li a0, '\\n'", "mv s2, a0\nli a0, '\\n'") + 'mv a0, s2\n').join('')}flw fa0, 12(t0)\n${say(2)}li t1, 3\nfcvt.s.w ft0, t1\nfcvt.s.w ft1, a1\nfdiv.s fa0, ft1, ft0\n${say(2)}add a0, a1, t6\nadd a0, a0, s0\nfcvt.w.s a2, fs1\nadd a0, a0, a2\nadd a0, a0, sp\nli t0, 0x20010000\nsltu t0, a0, t0\nli a0, 0\n${say(1)}frcsr a0\n${say(1)}${EXIT}.data\n.balign 8\nd: .double 0.1\n.float 3, 0.1`, ''],
    ['printf in many ways', `${IN}la a0, f\nla a1, s\n${pair('x', 2)}li a4, 0x12345678\ncall printf\nla a0, p\nla a1, s\nla a2, printf\nmv a3, sp\ncall printf\nli a0, 9${OUT}.data\n.balign 8\nx: .double 3.141592653589793\nf: .asciz "%s %.10f %lx|\\n"\ns: .asciz "naïve"\np: .asciz "%p %p %p"`, ''],
    ['services after printf', `la a0, f\nli a1, 1\ncall printf\nli a0, -5\n${say(1)}la a0, f\nli a1, 2\ncall printf${EXIT}.data\nf: .asciz "<%d>"`, ''],
    ['atomics and conditional zeros', `la a1, n\nli a2, 3\namoadd.w a0, a2, (a1)\n${say(1)}lw a0, 0(a1)\nczero.eqz a0, a0, a2\n${say(1)}sh1add a0, a0, a0\nrev8 a0, a0\n${say(34)}${EXIT}.data\nn: .word 4`, ''],
    ['half precision, and the short forms of Zcb', `.option arch, +zcb\nflh fa0, h, t0\nfsqrt.h fa0, fa0\nfcvt.s.h fa0, fa0\n${say(2)}la a1, h\nlbu a0, 1(a1)\nnot a0, a0\nc.sext.b a0\nclmul a0, a0, a0\n${say(1)}${EXIT}.data\n.align 1\nh: .float16 3`, ''],
    ['vectors in half and double precision', `la a1, h\nvsetivli zero, 4, e16, mf2, ta, ma\nvle16.v v1, (a1)\nvfadd.vv v1, v1, v1\nvfwcvt.f.f.v v2, v1\nvsetvli zero, zero, e32, m1, ta, ma\nvfwmul.vv v4, v2, v2\nvsetvli zero, zero, e64, m2, ta, ma\nvmv.s.x v1, zero\nvfredosum.vs v1, v4, v1\nvfmv.f.s fa0, v1\n${say(3)}${EXIT}.data\n.align 1\nh: .float16 1.5, 2, -3, 0.25`, ''],
    ['numbers of every size', `${IN}la s0, d\nli s1, ${DOUBLES.length}\n1: fld fa0, 0(s0)\n${say(3)}${line}addi s0, s0, 8\naddi s1, s1, -1\nbnez s1, 1b\nla s0, f\nli s1, ${SINGLES.length}\n2: flw fa0, 0(s0)\n${say(2)}${line}addi s0, s0, 4\naddi s1, s1, -1\nbnez s1, 2b\nli a0, 0${OUT}.data\n.balign 8\nd: .double ${DOUBLES.join(', ')}\nf: .float ${SINGLES.join(', ')}`, ''],
    ['compressed instructions and a breakpoint', `.option rvc\nli a0, 5\nebreak\nc.ebreak\naddi a0, a0, 1\n${say(1)}${EXIT}`, ''],
    ['sorting', SORT, ''],
    ['heap and rand', `${IN}li a0, 3000\ncall malloc\nmv s0, a0\nli a1, 0\nli a2, 3000\ncall memset\nla a1, s\naddi a0, s0, 1\ncall strcpy\naddi a0, s0, 1\ncall puts\ncall rand\nmv a2, a0\nla a0, f\nmv a1, s0\ncall printf\nmv a0, s0\ncall free\nli a0, 0${OUT}.data\ns: .asciz "unaligned"\nf: .asciz "%p %d\\n"`, ''],
    ['its own puts', `call puts${EXIT}puts: li a0, '!'\nli a7, 11\necall\nret`, ''],
    ['its own exported exit', `.globl exit\nli a0, 5\ncall exit\nexit: addi a0, a0, 1\nli a7, 93\necall`, ''],
    ['bss', `la a1, b\nlw a0, 0(a1)\n${say(1)}mv a0, a1\n${say(34)}${EXIT}.data\n.byte 1\n.bss\n.balign 8\nb: .space 8`, ''],
    ['semihosting', `la a1, s\nli a0, 4\nslli zero, zero, 0x1f\nebreak\nsrai zero, zero, 7${EXIT}.data\ns: .asciz "half\\n"`, ''],
    ['scanf and getchar', `${IN}la a0, ask\ncall printf\nla a0, f\nla a1, n\nla a2, s\nla a3, d\ncall scanf\nla a0, g\nlw a1, n\nla a2, s\n${pair('d', 4)}call printf\ncall getchar\ncall getchar\nmv s0, a0\ncall putchar\nmv a0, s0${OUT}.data\n.balign 8\nd: .double 0\nn: .word 0\ns: .space 16\nask: .asciz "number, word, decimal? "\nf: .asciz "%d %15s %lf"\ng: .asciz "<%d %s %g>\\n"`, '-12 größe 2.5\nx\n'],
    ['input services', `li s0, 3\n1: la a0, buffer\nli a1, 6\n${say(8)}la a0, buffer\n${say(4)}${say(5)}${say(1)}addi s0, s0, -1\nbnez s0, 1b\n${say(6)}${say(2)}${say(7)}${say(3)}${say(12)}${say(1)}${EXIT}.bss\nbuffer: .space 8`, 'abc\n12\nshort\n-7x\n\nnothing\n0.1\n-2.5e3\nq'],
    ['polling the serial port', `li a1, 0x10000000\n1: lbu a2, 5(a1)\nandi a2, a2, 1\nbeqz a2, 1b\nlbu a0, 0(a1)\naddi a0, a0, 1\nsb a0, 0(a1)\nli t0, 'd'\nbne a0, t0, 1b${EXIT}`, 'abc'],
    ['services in user mode', `li t0, -1\ncsrw pmpaddr0, t0\nli t0, 0x1f\ncsrw pmpcfg0, t0\nla t0, user\ncsrw mepc, t0\nmret\n.balign 4\nuser: li a0, 8\n${say(1)}${EXIT}`, ''],
  ]
  /** Addresses are higher in QEMU. */
  const lower = (s: string) => s.replace(/0x([89ab])([0-9a-f]{7})\b/g, (_, first, rest) => `0x${(parseInt(first, 16) - 8).toString(16)}${rest}`.replace(/^0x0+(?=[1-9a-f])/, '0x'))
  const build = async (source: string, input: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'websim-qemu-rv32-'))
    try {
      for (const [name, text] of Object.entries(await qemuProject(source, assemble(source).program!))) writeFileSync(join(dir, name), text)
      const make = (target: string) => new Promise<{ status: number | null; out: string; err: string }>((done) => {
        // A file takes the output at once. A pipe can fill up on a busy computer, and programs that do not wait for the serial port then lose bytes.
        const file = join(dir, 'output'), fd = openSync(file, 'w')
        const p = spawn('make', ['-s', target], { cwd: dir, timeout: 20000, stdio: ['pipe', fd, 'pipe'] })
        closeSync(fd)
        // The end of the input is left open, as in a terminal.
        if (target === 'run') p.stdin!.write(input)
        const errors: Buffer[] = []
        p.stderr!.on('data', (d) => errors.push(d))
        p.on('close', (status) => done({ status, out: readFileSync(file, 'utf8'), err: Buffer.concat(errors).toString() }))
      })
      expect(await make('main.elf')).toEqual({ status: 0, out: '', err: '' })
      const q = await make('run')
      return { out: q.out, code: Number(/Error (\d+)/.exec(q.err)?.[1] ?? q.status), err: q.err }
    } finally { rmSync(dir, { recursive: true }) }
  }
  it.skipIf(!hasTools).concurrent.each(programs)('%s prints the same in QEMU', async (title, source, input) => {
    const { m, end } = run(/breakpoint/.test(title) ? source.replace(/^(c\.)?ebreak$/gm, 'nop') : source, input)
    expect(m.stopped?.kind, end).toBe('exit')
    const q = await build(source, input)
    const constant = /0x8/.test(m.output)
    expect(constant ? q.out : lower(q.out), q.err).toBe(m.output)
    expect(q.code, q.err).toBe(Number(/(?:code|a0 =) (-?\d+)/.exec(end!)?.[1] ?? 0) & 255)
  }, 60000)
  it.skipIf(!hasTools).concurrent.each([
    ['a null pointer', 'li a0, 0\nlw a0, 0(a0)', /Trap at 0x80010004: cannot access memory at 0x0\n/], ['a store to code', 'la a0, .\nsw a0, 0(a0)', /cannot access memory at 0x80010000\n/],
    ['an illegal instruction', 'nop\nunimp', /0x80010004: illegal instruction 0xc0001073/], ['an unknown service', 'li a7, 99\necall', /99 is not a service/],
  ] as const)('%s ends the program in QEMU too', async (_title, source, message) => {
    expect(run(source).m.stopped?.kind).toBe('fault')
    const q = await build(source, '')
    expect(q.out).toMatch(message)
    expect(q.code).toBe(1)
  }, 60000)
})
