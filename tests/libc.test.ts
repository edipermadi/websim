import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assemble } from '../src/core/assembler'
import { GROUPS } from '../src/core/libc'
import { Machine } from '../src/core/machine'
import { examples } from '../src/examples'
import { qemuProject } from '../src/qemu'
import { zip } from '../src/zip'

const A = '.cpu cortex-a15\n'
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
/** A program that calls a function with these arguments and returns its result. */
const call = (f: string, args: string[], data = '') => `push {r4, lr}\n${args.map((a, k) => `ldr r${k}, =${a}`).join('\n')}\nbl ${f}\npop {r4, pc}\n.data\n${data}`
const result = (f: string, args: string[], data = '') => Number(/code (-?\d+)/.exec(run(call(f, args, data)).end!)![1])

describe('C library', () => {
  it('prints with printf', () => {
    const f = (format: string, args: string[], data = '') => run(`push {r4, lr}\nsub sp, #8\n${args.slice(3).map((a, k) => `ldr r0, =${a}\nstr r0, [sp, #${4 * k}]\n`).join('')}${args.slice(0, 3).map((a, k) => `ldr r${k + 1}, =${a}\n`).join('')}ldr r0, =f\nbl printf\nadd sp, #8\nmovs r0, #0\npop {r4, pc}\n.data\nf: .asciz "${format}"\n${data}`).out
    expect(f('%d %u %x', ['-5', '0xffffffff', '0xbeef'])).toBe('-5 4294967295 beef')
    expect(f('[%5d|%-5d|%05d]', ['42', '42', '42'])).toBe('[   42|42   |00042]')
    expect(f('%c%s%%', ["'a'", 's'], 's: .asciz "bc"')).toBe('abc%')
    expect(f('%d %d %d %d', ['1', '2', '3', '4'])).toBe('1 2 3 4')
    expect(f('%*.3f', ['9', '0x54442d18', '0x400921fb'])).toBe('    3.142')
    expect(f('%s', ['s'], 's: .asciz "grün €"')).toBe('grün €')
  })
  it('has memory, string and other functions', () => {
    expect(result('strlen', ['s'], 's: .asciz "12345"')).toBe(5)
    expect(result('strcmp', ['s', 's'], 's: .asciz "x"')).toBe(0)
    expect(result('atoi', ['s'], 's: .asciz "-123"')).toBe(-123)
    expect(result('strtol', ['s', '0', '16'], 's: .asciz "ff"')).toBe(255)
    expect(result('toupper', ["'a'"])).toBe(65)
    const { m, program } = run(call('memcpy', ['to', 'from', '7'], 'to: .fill 8, 1, 9\nfrom: .ascii "abcdefgh"'))
    const at = program.symbols.get('to')!
    expect(Array.from({ length: 8 }, (_, k) => m.peek(at + k))).toEqual([97, 98, 99, 100, 101, 102, 103, 9])
  })
  it('allocates memory until there is no more', () => {
    const { end } = run('push {r4, lr}\nmovs r4, #0\n1: mov r0, #1000\nbl malloc\ncbz r0, 2f\nstr r4, [r0]\nadds r4, #1\nb 1b\n2: mov r0, r4\npop {r4, pc}')
    expect(+/\d+/.exec(end!)![0]).toBeGreaterThan(25)
    expect(result('malloc', ['16'])).toBeGreaterThan(0x20010000)
  })
  it('calls back into the program', () => {
    const { out } = run(`push {r4, lr}\nldr r0, =list\nmovs r1, #4\nmovs r2, #4\nldr r3, =compare\nbl qsort\nldr r4, =list\nldmia r4, {r1-r3}\nldr r0, =f\nbl printf\nmovs r0, #0\npop {r4, pc}
.thumb_func\ncompare: ldr r0, [r0]\nldr r1, [r1]\nsubs r0, r0, r1\nbx lr\n.data\nlist: .word 30, 10, 40, 20\nf: .asciz "%d %d %d"`)
    expect(out).toBe('10 20 30')
  })
  it.each(Object.values(GROUPS).flat())('%s can be called from Thumb and ARM code, and by its address', (name) => {
    const { program } = load(`bl ${name}\nldr r0, =${name}`)
    expect(program.libc).toBe(true)
    const pool = program.code.subarray(-4)
    expect(pool[0] | (pool[1] << 8) | (pool[2] << 16)).toBe(program.symbols.get(name)! + 1)
    expect(load(`${A}bl ${name}`).program.code[3]).toBe(0xfa) // blx
  })
  it('works from ARM code, and with svc', () => {
    expect(run(`${A}push {r4, lr}\nldr r0, =s\nbl puts\nmov r0, #3\npop {r4, pc}\ns: .asciz "arm"`)).toMatchObject({ out: 'arm\n', end: 'Program exited with code 3.' })
    // exit prints what is left of a line, and so does svc #0.
    expect(run(`${A}ldr r0, =s\nbl printf\nmov r0, #4\nsvc #0\ns: .asciz "no new line"`)).toMatchObject({ out: 'no new line', end: 'Program exited with code 4.' })
    expect(assemble(`${A}bleq puts`).errors[0].message).toMatch(/plain bl puts/)
  })
  it('gives way to the names of the program', () => {
    const { program, out } = run('bl puts\nsvc #2\nsvc #0\nputs: movs r0, #5\nbx lr')
    expect([program.libc, out]).toEqual([false, '5'])
    expect(assemble('bl put').errors).toHaveLength(1)
    expect(assemble('bl puts', false).errors).toHaveLength(1)
  })
  it('says which function had a fault, and who called it', () => {
    const { m, end } = run('nop\nmovs r0, #0\nbl strlen')
    expect(end).toMatch(/unmapped address 0x00000000 .*in strlen\)/)
    expect(m.libraryCall.from).toBe(0x8004)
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
  it('leaves memory as it was for other programs', () => {
    expect(run('ldr r0, =0x20010000\nldr r0, [r0]').end).toMatch(/unmapped address 0x20010000/)
    expect(run('movs r0, #1\nbx lr').end).toBe('Program returned. r0 = 1')
  })
})

describe('serial port', () => {
  const send = (base: string, body: string) => run(`ldr r1, =${base}\nmovs r0, #'A'\n${body}\nsvc #0`)
  it('sends when it is on', () => {
    expect(send('0x40004000', 'movs r2, #1\nstr r2, [r1, #8]\nstrb r0, [r1]\nstr r0, [r1]').out).toBe('AA')
    // Without the control bit, one byte waits.
    const { out, m } = send('0x40004000', 'str r0, [r1]\nldr r3, [r1, #4]\nmovs r2, #1\nstr r2, [r1, #8]\nldr r4, [r1, #4]')
    expect([out, m.r[3], m.r[4]]).toEqual(['A', 1, 0])
    expect(run(`${A}ldr r1, =0x1c090000\nmov r0, #'A'\nstr r0, [r1]\nsvc #0`).out).toBe('A')
  })
  it('is only where the board has it', () => {
    expect(send('0x1c090000', 'str r0, [r1]').end).toMatch(/unmapped/)
    expect(send('0x40005000', 'str r0, [r1]').end).toMatch(/unmapped/)
  })
})

describe('input', () => {
  const steps = (m: Machine) => { while (m.step()); return m.stopped!.message }
  it('makes the program wait, and go on when it comes', () => {
    for (const source of ['svc #9\nsvc #0', 'push {r4, lr}\nldr r0, =f\nldr r1, =n\nbl scanf\nldr r0, =n\nldr r0, [r0]\npop {r4, pc}\n.data\nf: .asciz "%d"\n.align 2\nn: .word 0']) {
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
  it('is unread again after stepping back', () => {
    const { m } = load('svc #7\nsvc #7\nsvc #0')
    m.type('ab')
    steps(m)
    expect([m.r[0], m.output]).toEqual([98, 'ab'])
    while (m.undo());
    expect(m.output).toBe('')
    steps(m)
    expect([m.r[0], m.output]).toEqual([98, 'ab'])
  })
  it('is forgotten after a reset', () => {
    const { m, program } = load('svc #7\nsvc #0')
    m.type('ab')
    m.load(program)
    expect(steps(m)).toBe('Waiting for input.')
  })
  it('limits numbers and lines', () => {
    expect(run('svc #9\nsvc #0', '99999999999\n').end).toBe('Program exited with code 2147483647.')
    expect(run('ldr r0, =0x20000000\nmovs r1, #0\nsvc #8', 'a\n').end).toMatch(/size of the buffer/)
  })
  it('comes through semihosting and the serial port too', () => {
    expect(run('movs r0, #7\nbkpt 0xab\nsvc #0', 'A').end).toBe('Program exited with code 65.')
    // Not before the receiver is on.
    const { m } = run('ldr r1, =0x40004000\nldr r2, [r1, #4]\nmovs r0, #2\nstr r0, [r1, #8]\nldr r3, [r1, #4]\nldr r4, [r1]\nldr r5, [r1, #4]\nsvc #0', 'A')
    expect([m.r[2], m.r[3], m.r[4], m.r[5]]).toEqual([0, 2, 65, 0])
  })
})

describe('project for QEMU', () => {
  it('is a zip archive', () => {
    const python = spawnSync('python3', ['--version']).status === 0
    const bytes = zip('p', { a: 'one\n', 'b.txt': 'zwölf' })
    expect([...bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 3, 4])
    if (!python) return
    const dir = mkdtempSync(join(tmpdir(), 'websim-zip-'))
    try {
      writeFileSync(join(dir, 'p.zip'), bytes)
      const r = spawnSync('python3', ['-c', 'import sys, zipfile\nz = zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(z.namelist(), z.read("p/b.txt").decode() == "zw\\u00f6lf")', join(dir, 'p.zip')], { encoding: 'utf8' })
      expect(r.stdout.trim(), r.stderr).toBe("['p/a', 'p/b.txt'] True")
    } finally { rmSync(dir, { recursive: true }) }
  })
  it('keeps the Makefile valid', () => {
    for (const e of examples) {
      const files = qemuProject(e.source, assemble(e.source).program!)
      expect(files.Makefile).not.toMatch(/CPU_FLAGS|BOARD|ENTRY|^ /m)
    }
  })

  const hasTools = ['make', 'qemu-system-arm'].every((t) => spawnSync(t, ['--version']).status === 0) && isAbsolute(spawnSync('arm-none-eabi-gcc', ['-mcpu=cortex-m3', '-mthumb', '-print-file-name=nano.specs'], { encoding: 'utf8' }).stdout ?? '')
  /** SVCall has no vector in the tables of these programs. The simulator then runs its services, which a real CPU cannot do. */
  const OWN_VECTORS = examples.filter((e) => /0xe000ed08/i.test(e.source)).map((e) => e.id)
  // They change to an exponent below 1e-6 and from 1e21 on.
  const DOUBLES = ['20', '-100', '5000', '123456789', '1.5', '-0.1', '0.001', '0.0001234', '0.00001', '0.000001', '0.0000015', '1e-7', '-1.25e-7', '1e20', '123456789012345678901', '9.99e20', '1e21', '-1.5e21', '1e100', '1.7976931348623157e308', '5e-324', '2.2250738585072014e-308', '0', '-0.0', '0.3333333333333333', '-0.0000012345678901234567', '9007199254740992', 'inf', '-inf', 'nan']
  const SINGLES = ['20', '-100', '16777216', '0.1', '3.4028235e38', '1e-45', '1e20', '1e21', '1e-6', '1e-7', '0.33333334', '1234.5', '0', '-0.0', 'inf', '-inf', 'nan']
  const NUMBERS = `ldr r4, =d\nmovs r5, #${DOUBLES.length}\n1: vldr d0, [r4]\nsvc #6\nmovs r0, #10\nsvc #1\nadds r4, r4, #8\nsubs r5, r5, #1\nbne 1b\nldr r4, =f\nmovs r5, #${SINGLES.length}\n2: vldr s0, [r4]\nsvc #5\nmovs r0, #10\nsvc #1\nadds r4, r4, #4\nsubs r5, r5, #1\nbne 2b\nmovs r0, #0\nsvc #0\n.data\n.align 3\nd: .double ${DOUBLES.join(', ')}\nf: .float ${SINGLES.join(', ')}`
  const more: Record<string, string> = {
    'numbers of every size': NUMBERS,
    'numbers of every size on ARMv7-A': A + NUMBERS,
    'no names': "movs r0, #'x'\nsvc #1\nmovs r0, #3\nsvc #0",
    'printf in many ways': `push {r4, lr}\nsub sp, #8\nldr r4, =-7\nstr r4, [sp]\nldr r0, =f\nldr r1, =s\nldr r2, =0x9abcdef0\nldr r3, =0x400921fb\nbl printf\nadd sp, #8\nmovs r0, #9\npop {r4, pc}\n.data\nf: .asciz "%s %f %08d|"\ns: .asciz "naïve"`,
    'services after printf': `${A}ldr r0, =f\nmov r1, #1\nbl printf\nmov r0, #-5\nsvc #2\nldr r0, =0xabc\nsvc #4\nldr r0, =f\nmov r1, #2\nbl printf\nmov r0, #0\nsvc #0\n.data\nf: .asciz "<%d>\\n"`,
    'Thumb code on ARMv7-A': `${A}.thumb\npush {r4, lr}\nldr r0, =s\nbl puts\nldr r0, =s + 1\nbl strlen\npop {r4, pc}\n.data\ns: .asciz "unaligned strings need the MMU"`,
    'heap and sorting': `push {r4, lr}\nmovs r0, #16\nbl malloc\nmov r4, r0\nldr r1, =list\nmovs r2, #16\nbl memcpy\nmov r0, r4\nmovs r1, #4\nmovs r2, #4\nldr r3, =compare\nbl qsort\nldmia r4, {r1-r3}\nldr r0, =f\nbl printf\nmovs r0, #0\npop {r4, pc}
.thumb_func\ncompare: ldr r0, [r0]\nldr r1, [r1]\nsubs r0, r0, r1\nbx lr\n.data\nlist: .word 30, 10, 40, 20\nf: .asciz "%d %d %d\\n"`,
  }
  const INPUT: Record<string, [source: string, input: string]> = {
    'scanf and getchar': [`push {r4, lr}\nldr r0, =ask\nbl printf\nldr r0, =f\nldr r1, =n\nldr r2, =s\nbl scanf\nldr r0, =g\nldr r1, =n\nldr r1, [r1]\nldr r2, =s\nbl printf\nbl getchar\nbl getchar\nmov r4, r0\nbl putchar\nmov r0, r4\npop {r4, pc}\n.data\nask: .asciz "number, word? "\nf: .asciz "%d %15s"\ng: .asciz "<%d %s>\\n"\n.align 2\nn: .word 0\ns: .space 16`, '-12 größe\nx\n'],
    'scanf on ARMv7-A': [`${A}push {r4, lr}\nldr r0, =f\nldr r1, =n\nbl scanf\nldr r0, =n\nldr r0, [r0]\npop {r4, pc}\n.data\nf: .asciz "%x"\n.align 2\nn: .word 0`, '5a\n'],
    'input services': ["movs r5, #3\n1: ldr r0, =buffer\nmovs r1, #6\nsvc #8\nmov r4, r0\nldr r0, =buffer\nsvc #3\nmov r0, r4\nsvc #2\nsvc #9\nsvc #2\nsubs r5, #1\nbne 1b\nsvc #7\nsvc #2\nsvc #0\n.bss\nbuffer: .space 8", 'abc\n12\ntoo long\n-7x\n\nnothing\nq'],
    'input services on ARMv7-A': [`${A}svc #9\nadd r0, r0, #1\nsvc #2\nsvc #7\nsvc #1\nldr r0, =buffer\nmov r1, #10\nsvc #8\nmov r4, r0\nldr r0, =buffer\nsvc #3\nmov r0, r4\nsvc #0\n.bss\nbuffer: .space 10`, '41\nzline\n'],
    'polling the serial port': ["ldr r1, =0x40004000\nmovs r0, #3\nstr r0, [r1, #8]\n1: ldr r2, [r1, #4]\ntst r2, #2\nbeq 1b\nldr r0, [r1]\nadds r0, #1\nstr r0, [r1]\ncmp r0, #'d'\nbne 1b\nsvc #0", 'abc'],
  }
  const programs: [string, string, string][] = [...examples.filter((e) => !OWN_VECTORS.includes(e.id)).map((e): [string, string, string] => [e.title, e.source, e.input ?? '']), ...Object.entries(more).map(([t, s]): [string, string, string] => [t, s, '']), ...Object.entries(INPUT).map(([t, [s, i]]): [string, string, string] => [t, s, i])]
  it.skipIf(!hasTools).concurrent.each(programs)('%s prints the same in QEMU', async (_title, source, input) => {
    const { program, out, end } = run(source, input)
    const dir = mkdtempSync(join(tmpdir(), 'websim-qemu-'))
    try {
      mkdirSync(dir, { recursive: true })
      for (const [name, text] of Object.entries(qemuProject(source, program))) writeFileSync(join(dir, name), text)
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
      expect(q.out).toBe(out)
      const code = Number(/(?:code|r0 =) (-?\d+)/.exec(end!)![1]) & 255
      expect(q.err.includes(`Error ${code}`) ? code : q.status, q.err).toBe(code)
    } finally { rmSync(dir, { recursive: true }) }
  }, 60000)
  it('runs the same system code as the simulator', () => {
    expect(readFileSync(new URL('../src/qemu/syscalls.c', import.meta.url), 'utf8')).toBe(qemuProject('nop', assemble('nop').program!)['syscalls.c'])
  })
})
