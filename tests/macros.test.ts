import { describe, expect, it } from 'vitest'
import { assemble as a64 } from '../src/arm-v8/assembler'
import { assemble as arm } from '../src/core/assembler'
import { assemble as rv32 } from '../src/rv32/assembler'
import programs from './fixtures/macros.json'

const ASSEMBLERS = { arm, a64, rv32 }
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex')
/** The first error, as "line: message". */
const problem = (source: string, assemble: typeof arm | typeof a64 | typeof rv32 = arm) => { const [e] = assemble(`${source}\n`).errors; return e ? `${e.line}: ${e.message}` : '' }

describe('macros', () => {
  it.each((programs as [keyof typeof ASSEMBLERS, string, string][]).map(([arch, source, want], k) => [`${k} ${arch}`, arch, source, want] as const))('%s: gives the bytes of GNU as', (_n, arch, source, want) => {
    const assemble = ASSEMBLERS[arch]
    let { program, errors } = assemble(`${source}\n`)
    // The simulator wants an instruction in every program.
    if (errors[0]?.message === 'The program has no instructions') ({ program, errors } = assemble(`${source.replace(/^\.end$/m, 'nop\n.end')}\nnop\n`))
    expect(errors, source).toEqual([])
    expect(hex(program!.code).slice(0, want.length), source).toBe(want)
  })
  it('belong to the line of the call, and loops to their own lines', () => {
    const { program } = arm('.macro two\nmovs r0, #1\nmovs r0, #2\n.endm\nnop\ntwo\n.rept 2\nmovs r1, #1\nmovs r1, #2\n.endr\n')
    expect([...program!.lineOf.values()]).toEqual([5, 6, 6, 8, 9, 8, 9])
  })
  it('explain mistakes, and where they are', () => {
    expect(problem('.macro bad r\nnop\nadd \\r, #99999\n.endm\nnop\nbad r0')).toMatch(/^6: .* \(line 3, in macro bad\)$/)
    expect(problem('.macro in\nbogus r0\n.endm\n.macro out\nin\n.endm\nout')).toMatch(/^7: Unknown instruction "bogus".*\(line 2, in macro in\)$/)
    expect(problem('twice r0\n.macro twice r\nadds \\r, \\r\n.endm')).toMatch(/^1: .*twice is defined further down/)
    expect(problem('nop\n.macro m')).toBe('2: .macro has no .endm')
    expect(problem('nop\n.rept 3\nnop')).toBe('2: .rept has no .endr')
    expect(problem('nop\n.if 1\nnop')).toBe('2: .if has no .endif')
    expect(problem('nop\n.endm')).toMatch(/^2: \.endm without \.macro/)
    expect(problem('nop\n.else')).toBe('2: .else without .if')
    expect(problem('.macro m a\nnop\n.endm\nm 1, 2')).toBe('4: m takes 1 argument, but got more')
    expect(problem('.macro m a:req\nnop\n.endm\nm')).toBe('4: m needs a value for a')
    expect(problem('.macro m a\nnop\n.endm\nm b=1')).toBe('4: m has no parameter called b')
    expect(problem('.macro m\nnop\n.endm\n.macro m\nnop\n.endm')).toMatch(/^4: The macro m is already defined/)
    expect(problem('.if size\nnop\n.endif')).toMatch(/^1: \.if needs a value .*"size" is not a constant defined above/)
    expect(problem('a: nop\n.if a\nnop\n.endif')).toMatch(/"a" is an address/)
    expect(problem('.if . > 4\nnop\n.endif')).toMatch(/^1: \.if cannot use addresses/)
    expect(problem('.rept -1\nnop\n.endr')).toMatch(/negative/)
  })
  it('that never end are stopped', () => {
    for (const s of ['.macro m\nm\n.endm\nm', '.macro m\nnop\nm\nm\n.endm\nm', '.rept 1000000000\nnop\n.endr', '.rept 1000\n.rept 1000\n.rept 1000\nnop\n.endr\n.endr\n.endr']) for (const a of [arm, a64, rv32]) expect(problem(s, a), s).toMatch(/This makes more than/)
  })
  it('do not change labels in a round twice', () => {
    expect(problem('.rept 2\nhere: nop\n.endr')).toMatch(/^2: Label "here" is already defined/)
  })
})

describe('.req', () => {
  it('explains mistakes', () => {
    expect(problem('n .req 5\nnop')).toBe('1: .req needs a register, got "5"')
    expect(problem('r0 .req r1\nnop')).toMatch(/^1: "r0" is a register itself/)
    expect(problem('n .req r1\nn .req r2\nnop')).toMatch(/^2: "n" already stands for r1/)
    expect(problem('n .req r1\nn .req r1\nmovs n, #1')).toBe('')
    expect(problem('nop\n.unreq n')).toBe('2: "n" is not a name from .req')
    expect(problem('n .req r1\n.unreq n\nmovs n, #1')).toMatch(/^3: /)
    expect(problem('n .req s1\nnop', rv32)).toMatch(/^1: RISC-V has no \.req/)
  })
  it('leaves strings and symbols alone', () => {
    const { program, errors } = arm('n .req r4\n.arm\nldr n, =n\nbx lr\n.data\nn: .asciz "n r4"\n')
    expect(errors).toEqual([])
    expect(hex(program!.data)).toBe(hex(new TextEncoder().encode('n r4\0')))
  })
})
