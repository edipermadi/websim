import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/arm-v8/assembler'
import { examples } from '../src/arm-v8/examples'
import { GROUPS } from '../src/arm-v8/libc'
import { FUNCTIONS } from '../src/arm-v8/libc/docs'
import { Machine } from '../src/arm-v8/machine'
import { qemuProject } from '../src/arm-v8/qemu'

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
  for (let k = 0; k < 3e6 && m.step(); k++) { /* run to the end */ }
  return { m, program, out: m.output, end: m.stopped?.message }
}
const IN = 'stp x29, x30, [sp, #-16]!\n', OUT = '\nldp x29, x30, [sp], #16\nret\n'
/** A program that calls a function with these arguments and returns its result. */
const call = (f: string, args: string[], data = '') => `${IN}${args.map((a, k) => `ldr x${k}, =${a}`).join('\n')}\nbl ${f}${OUT}.data\n${data}`
const result = (f: string, args: string[], data = '') => Number(/code (-?\d+)/.exec(run(call(f, args, data)).end!)![1])
const print = (format: string, setup: string, data = '') => run(`${IN}${setup}\nldr x0, =f\nbl printf\nmov x0, #0${OUT}.data\nf: .asciz "${format}"\n${data}`).out
const SORT = `${IN}ldr x0, =list\nmov x1, #4\nmov x2, #8\nadr x3, compare\nbl qsort\nldr x4, =list\nldp x1, x2, [x4]\nldp x3, x4, [x4, #16]\nldr x0, =f\nbl printf\nmov x0, #0${OUT}
compare: ldr x0, [x0]\nldr x1, [x1]\nsub x0, x0, x1\nret\n.data\nlist: .xword 30, 10, 40, -20\nf: .asciz "%ld %ld %ld %ld\\n"`

describe('A64 C library', () => {
  it('prints with printf', () => {
    expect(print('%d %u %lx', 'mov w1, #-5\nmov w2, #-1\nldr x3, =0x123456789abcdef0')).toBe('-5 4294967295 123456789abcdef0')
    expect(print('[%5d|%-5d|%05d]', 'mov w1, #42\nmov w2, #42\nmov w3, #42')).toBe('[   42|42   |00042]')
    expect(print('%c%s%% %lld', "mov w1, #'a'\nldr x2, =s\nmov x3, #-1", 's: .asciz "bc"')).toBe('abc% -1')
    expect(print('%.3f %g %d', 'fmov d0, #2.5\nfmov d1, #-0.125\nmov w1, #7')).toBe('2.500 -0.125 7')
    expect(print('%s', 'ldr x1, =s', 's: .asciz "grün €"')).toBe('grün €')
    // More than eight arguments go on the stack.
    expect(run(`${IN}sub sp, sp, #16\nmov x8, #8\nmov x9, #9\nstp x8, x9, [sp]\nldr x0, =f\n${[1, 2, 3, 4, 5, 6, 7].map((k) => `mov w${k}, #${k}`).join('\n')}\nbl printf\nadd sp, sp, #16\nmov x0, #0${OUT}.data\nf: .asciz "%d%d%d%d%d%d%d%d%d"`).out).toBe('123456789')
  })
  it('has memory, string and other functions', () => {
    expect(result('strlen', ['s'], 's: .asciz "12345"')).toBe(5)
    expect(result('strcmp', ['s', 's'], 's: .asciz "x"')).toBe(0)
    expect(result('atoi', ['s'], 's: .asciz "-123"')).toBe(-123)
    expect(result('strtol', ['s', '0', '16'], 's: .asciz "ff"')).toBe(255)
    expect(result('toupper', ["'a'"])).toBe(65)
    expect(result('labs', ['-77'])).toBe(77)
    expect(run(`${IN}ldr x0, =s\nbl atof\nsvc #6\nmov x0, #0${OUT}.data\ns: .asciz "-2.75e1"`).out).toBe('-27.5')
    const { m, program } = run(call('memcpy', ['to', 'from', '7'], 'to: .fill 8, 1, 9\nfrom: .ascii "abcdefgh"'))
    const at = program.symbols.get('to')!
    expect(Array.from({ length: 8 }, (_, k) => m.peek(at + k))).toEqual([97, 98, 99, 100, 101, 102, 103, 9])
    // Large enough for the part of memset that would clear by cache lines.
    expect(run(call('memset', ['to', '0', '4000'], 'to: .fill 4001, 1, 9')).m.ram.subarray(0, 4001).reduce((a, b) => a + b, 0)).toBe(9)
  })
  it('allocates memory until there is no more', () => {
    const { end } = run(`stp x19, x30, [sp, #-16]!\nmov x19, #0\n1: mov x0, #1000\nbl malloc\ncbz x0, 2f\nstr x19, [x0]\nadd x19, x19, #1\nb 1b\n2: mov x0, x19\nldp x19, x30, [sp], #16\nret`)
    expect(+/\d+/.exec(end!)![0]).toBeGreaterThan(50)
    expect(result('malloc', ['16'])).toBeGreaterThan(0x20010000)
  })
  it('calls back into the program', () => { expect(run(SORT).out).toBe('-20 10 30 40\n') })
  it.each(Object.values(GROUPS).flat())('%s can be called, and used by its address', (name) => {
    const { program } = load(`bl ${name}\nldr x0, =${name}\nadrp x1, ${name}\nadd x1, x1, :lo12:${name}`)
    expect(program.libc).toBe(true)
    expect(new DataView(program.code.buffer, program.code.length - 8).getBigUint64(0, true)).toBe(BigInt(program.symbols.get(name)!))
    expect(FUNCTIONS).toHaveProperty(name)
  })
  it('gives way to the names of the program, and stays away if it is not used', () => {
    const { program, out } = run('bl puts\nsvc #2\nmov x8, #93\nsvc #0\nputs: mov x0, #5\nret')
    expect([program.libc, out]).toEqual([false, '5'])
    expect(assemble('bl put').errors).toHaveLength(1)
    expect(assemble('bl puts', false).errors).toHaveLength(1)
    expect(run('ldr x0, =0x20010000\nldr x0, [x0]').end).toMatch(/nothing is mapped at 0x20010000/)
    expect(run('ldr x0, =0x420000\nldr x0, [x0]').end).toMatch(/nothing is mapped at 0x00420000/)
    expect(run('mov x0, #1\nret').end).toBe('Program returned. x0 = 1')
  })
  it('prints what is left of a line at the end', () => {
    expect(run(`ldr x0, =s\nbl printf\nmov x0, #4\nmov x8, #93\nsvc #0\n.data\ns: .asciz "no new line"`)).toMatchObject({ out: 'no new line', end: 'Program exited with code 4.' })
  })
  it('says which function had a fault, and who called it', () => {
    const { m, end } = run('nop\nmov x0, #0\nbl strlen')
    expect(end).toMatch(/nothing is mapped at 0x00000000 .*in strlen\)/)
    expect(m.libraryCall.from).toBe(0x400008)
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
})

describe('A64 serial port and input', () => {
  const steps = (m: Machine) => { while (m.step()); return m.stopped!.message }
  it('sends and receives', () => {
    expect(run("ldr x1, =0x09000000\nmov w0, #'A'\nstrb w0, [x1]\nstr w0, [x1]\nret").out).toBe('AA')
    const { m } = run('ldr x1, =0x09000000\nldr w2, [x1, #0x18]\nldr w3, [x1]\nldr w4, [x1, #0x18]\nret', 'A')
    expect([m.x[2] & 0x10n, m.x[3], m.x[4] & 0x10n]).toEqual([0n, 65n, 16n])
    while (m.undo());
    expect(steps(m)).toMatch(/returned/)
    expect(m.x[3]).toBe(65n)
  })
  it('makes the program wait, and go on when input comes', () => {
    for (const source of ['svc #9\nmov x8, #93\nsvc #0', `${IN}ldr x0, =f\nldr x1, =n\nbl scanf\nldr x0, =n\nldr w0, [x0]${OUT}.data\nf: .asciz "%d"\n.align 2\nn: .word 0`]) {
      const { m } = load(source)
      expect(steps(m)).toBe('Waiting for input.')
      const { executed } = m
      expect(steps(m)).toBe('Waiting for input.')
      expect(m.executed).toBe(executed)
      m.type('4')
      expect(steps(m)).toBe('Waiting for input.')
      m.type('2\n')
      expect(steps(m)).toBe('Program exited with code 42.')
      expect(m.output).toBe('42\n')
    }
  })
  it('is unread again after stepping back or a fault, and forgotten after a reset', () => {
    const { m, program } = load('svc #7\nsvc #7\nret')
    m.type('ab')
    steps(m)
    expect([m.x[0], m.output]).toEqual([98n, 'ab'])
    while (m.undo());
    expect(m.output).toBe('')
    steps(m)
    expect([m.x[0], m.output]).toEqual([98n, 'ab'])
    m.load(program)
    expect(steps(m)).toBe('Waiting for input.')
    const f = run('mov x0, #0\nmov x1, #9\nsvc #8', 'abc\n')
    expect([f.out, /mapped at 0x00000000/.test(f.end!)]).toEqual(['', true])
  })
  it('limits numbers and lines', () => {
    expect(run('svc #9\nret', '99999999999999999999\n').m.x[0]).toBe((1n << 63n) - 1n)
    expect(run('svc #9\nret', ' -12x\n').m.x[0]).toBe(BigInt.asUintN(64, -12n))
    expect(run('ldr x0, =b\nmov x1, #0\nsvc #8\n.data\nb: .byte 0', 'a\n').end).toMatch(/size of the buffer/)
    const { m } = run('ldr x0, =b\nmov x1, #4\nsvc #8\nret\n.data\nb: .fill 6, 1, 7', 'hello\n')
    expect([m.x[0], [...m.ram.subarray(0, 6)]]).toEqual([3n, [104, 101, 108, 0, 7, 7]])
  })
})

describe('A64 project for QEMU', () => {
  const hasTools = [['make', '--version'], ['qemu-system-aarch64', '--version'], ['aarch64-linux-gnu-as', '--version']].every(([t, a]) => spawnSync(t, [a]).status === 0)
  const EXIT = '\nmov x8, #93\nsvc #0\n'
  // They change to an exponent below 1e-6 and from 1e21 on.
  const DOUBLES = ['20', '-100', '5000', '123456789', '1.5', '-0.1', '0.001', '0.0001234', '0.00001', '0.000001', '0.0000015', '1e-7', '-1.25e-7', '1e20', '123456789012345678901', '9.99e20', '1e21', '-1.5e21', '1e100', '1.7976931348623157e308', '5e-324', '2.2250738585072014e-308', '0', '-0.0', '0.3333333333333333', '-0.0000012345678901234567', '9007199254740992', 'inf', '-inf', 'nan']
  const SINGLES = ['20', '-100', '16777216', '0.1', '3.4028235e38', '1e-45', '1e20', '1e21', '1e-6', '1e-7', '0.33333334', '1234.5', '0', '-0.0', 'inf', '-inf', 'nan']
  const programs: [string, string, string][] = [
    ['numbers of every size', `ldr x19, =d\nmov x20, #${DOUBLES.length}\n1: ldr d0, [x19], #8\nsvc #6\nmov x0, #10\nsvc #1\nsubs x20, x20, #1\nb.ne 1b\nldr x19, =f\nmov x20, #${SINGLES.length}\n2: ldr s0, [x19], #4\nsvc #5\nmov x0, #10\nsvc #1\nsubs x20, x20, #1\nb.ne 2b\nmov x0, #0${EXIT}.data\n.align 3\nd: .double ${DOUBLES.join(', ')}\nf: .float ${SINGLES.join(', ')}`, ''],
    ...examples.map((e): [string, string, string] => [e.title, e.source, e.input ?? '']),
    ['no names', `mov x0, #'x'\nsvc #1\nmov x0, #3${EXIT}`, ''],
    ['returning', 'mov x0, #7\nret', ''],
    ['services that keep registers', `fmov s1, #3\nmov x1, #1\nmov x9, #9\nmov x30, #30\nldr x0, =-9223372036854775808\nsvc #2\nsvc #4\nldr d0, =0x3fb999999999999a\nsvc #6\nfdiv s0, s0, s1\nldr s0, =0x3dcccccd\nsvc #5\nadd x0, x1, x9\nadd x0, x0, x30\nfcvtzs x1, s1\nadd x0, x0, x1\nsvc #2${EXIT}`, ''],
    ['printf in many ways', `${IN}ldr x0, =f\nldr x1, =s\nldr x2, =0x9abcdef012345678\nldr d0, =0x400921fb54442d18\nbl printf\nldr x0, =p\nldr x1, =s\nldr x2, =printf\nmov x3, sp\nbl printf\nmov x0, #9${OUT}.data\nf: .asciz "%s %.10f %ld|\\n"\ns: .asciz "naïve"\np: .asciz "%p %p %p"`, ''],
    ['services after printf', `ldr x0, =f\nmov w1, #1\nbl printf\nmov x0, #-5\nsvc #2\nldr x0, =f\nmov w1, #2\nbl printf\nmov x0, #0${EXIT}.data\nf: .asciz "<%d>\\n"`, ''],
    ['checksums and atomics', `mov w0, #-1\nmov w1, #65\ncrc32b w0, w0, w1\nsvc #2\nldr x1, =n\nmov w2, #3\nldaddal w2, w0, [x1]\nsvc #2\nldr x0, [x1]\nsvc #2\nmov x0, #0${EXIT}.data\nn: .word 4, 0`, ''],
    ['half precision by itself', `fmov h0, #1.5\nfmul h0, h0, h0\nfcvt s0, h0\nsvc #5\nmov x0, #0${EXIT}`, ''],
    ['AES by itself', `ldr q0, =0x112233445566778899aabbccddeeff\nmovi v1.16b, #7\naesd v0.16b, v1.16b\naesimc v0.16b, v0.16b\npmull v0.1q, v0.1d, v1.1d\nfmov x0, d0\nsvc #4\nmov x0, #0${EXIT}`, ''],
    ['checksums on a CPU without atomics', `mov w0, #-1\nmov w1, #65\ncrc32cb w0, w0, w1\nsvc #2\nmov x0, #0${EXIT}`, ''],
    ['sorting', SORT, ''],
    ['heap', `${IN}mov x0, #3000\nbl malloc\nmov x19, x0\nmov w1, #0\nmov x2, #3000\nbl memset\nldr x1, =s\nadd x0, x19, #1\nbl strcpy\nadd x0, x19, #1\nbl puts\nldr x0, =f\nmov x1, x19\nbl printf\nmov x0, x19\nbl free\nmov x0, #0${OUT}.data\ns: .asciz "unaligned"\nf: .asciz "%p\\n"`, ''],
    ['its own puts', `bl puts\nmov x0, #0${EXIT}puts: mov x0, #'!'\nsvc #1\nret`, ''],
    ['its own exported exit', `.global exit\nmov x0, #5\nbl exit\nexit: add x0, x0, #1${EXIT}`, ''],
    ['bss', `ldr x1, =b\nldr x0, [x1]\nsvc #2\nmov x0, x1\nsvc #4\nmov x0, #0${EXIT}.data\n.byte 1\n.bss\n.align 3\nb: .space 8`, ''],
    ['scanf and getchar', `${IN}ldr x0, =ask\nbl printf\nldr x0, =f\nldr x1, =n\nldr x2, =s\nldr x3, =d\nbl scanf\nldr x0, =g\nldr x1, =n\nldr w1, [x1]\nldr x2, =s\nldr x3, =d\nldr d0, [x3]\nbl printf\nbl getchar\nbl getchar\nmov x19, x0\nbl putchar\nmov x0, x19${OUT}.data\nask: .asciz "number, word, decimal? "\nf: .asciz "%d %15s %lf"\ng: .asciz "<%d %s %g>\\n"\n.align 3\nn: .word 0\n.align 3\nd: .double 0\ns: .space 16`, '-12 größe 2.5\nx\n'],
    ['input services', `mov x19, #3\n1: ldr x0, =buffer\nmov x1, #6\nsvc #8\nmov x4, x0\nldr x0, =buffer\nsvc #3\nmov x0, x4\nsvc #2\nsvc #9\nsvc #2\nsubs x19, x19, #1\nb.ne 1b\nsvc #7\nsvc #2\nmov x0, #0${EXIT}.bss\nbuffer: .space 8`, 'abc\n12\ntoo long\n-7x\n\nnothing\nq'],
    ['polling the serial port', `ldr x1, =0x09000000\n1: ldr w2, [x1, #0x18]\ntbnz w2, #4, 1b\nldr w0, [x1]\nadd w0, w0, #1\nstr w0, [x1]\ncmp w0, #'d'\nb.ne 1b\nmov x0, #0${EXIT}`, 'abc'],
  ]
  const build = async (source: string, input: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'websim-qemu-a64-'))
    try {
      for (const [name, text] of Object.entries(await qemuProject(source, assemble(source).program!))) writeFileSync(join(dir, name), text)
      const make = (target: string) => new Promise<{ status: number | null; out: string; err: string }>((done) => {
        const p = spawn('make', ['-s', target], { cwd: dir, timeout: 20000, stdio: ['pipe', 'pipe', 'pipe'] })
        // The end of the input is left open, as in a terminal.
        if (target === 'run') p.stdin.write(input)
        const got = { out: [] as Buffer[], err: [] as Buffer[] }
        p.stdout.on('data', (d) => got.out.push(d)); p.stderr.on('data', (d) => got.err.push(d))
        p.on('close', (status) => done({ status, out: Buffer.concat(got.out).toString(), err: Buffer.concat(got.err).toString() }))
      })
      expect(await make('main.elf')).toEqual({ status: 0, out: '', err: '' })
      const q = await make('run')
      return { out: q.out, code: Number(/Error (\d+)/.exec(q.err)?.[1] ?? q.status), err: q.err }
    } finally { rmSync(dir, { recursive: true }) }
  }
  it.skipIf(!hasTools).concurrent.each(programs)('%s prints the same in QEMU', async (_title, source, input) => {
    const { out, end } = run(source, input)
    const q = await build(source, input)
    expect(q.out, q.err).toBe(out)
    expect(q.code, q.err).toBe(Number(/(?:code|x0 =) (-?\d+)/.exec(end!)![1]) & 255)
  }, 60000)
  it.skipIf(!hasTools).concurrent.each([['a null pointer', 'mov x0, #0\nldr x0, [x0]', /cannot access memory at 0x0\n/], ['a store to code', 'adr x0, .\nstr x0, [x0]', /cannot access memory at 0x400000\n/], ['an undefined instruction', 'nop\n.word 0', /0x400004: undefined/]] as const)('%s ends the program in QEMU too', async (_title, source, message) => {
    expect(run(source).m.stopped?.kind).toBe('fault')
    const q = await build(source, '')
    expect(q.out).toMatch(message)
    expect(q.code).toBe(1)
  }, 60000)
})
