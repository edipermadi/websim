import { describe, expect, it } from 'vitest'
import type { Arch } from '../src/arch'
import { ARM_V7 } from '../src/arm-v7'
import { A64 } from '../src/arm-v8/arch'
import { format, lineChanges } from '../src/format'
import { RV32 } from '../src/rv32/arch'

const ARCHS = [ARM_V7, A64, RV32] as unknown as Arch[]
const arm = (s: string) => format(s, ARM_V7.startsComment)
const apply = (s: string, changes: ReturnType<typeof lineChanges>) => changes.reduceRight((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), s)

describe('formatting', () => {
  it('lines up labels, instructions, operands and comments', () => {
    expect(arm('main:mov r0,#1@ one\n  add   r0 , r0,r1,lsl  #2 // two\nlong_label_here: nop\n\tbx lr  \n   \n  @ note\n@ top')).toBe([
      'main:   mov     r0, #1          @ one',
      '        add     r0, r0, r1, lsl #2      // two',
      'long_label_here: nop',
      '        bx      lr',
      '',
      '        @ note',
      '@ top',
    ].join('\n'))
  })
  it('leaves strings, characters and block comments alone', () => {
    expect(arm(`x: .asciz "a ,  b @ c; \\"  d"  @ e`)).toBe(`x:      .asciz  "a ,  b @ c; \\"  d"     @ e`)
    expect(arm(`cmp r0,#' '\ncmp r0,#','\ncmp r0,#'@'\ncmp r0,#'\\''`)).toBe(["#' '", "#','", "#'@'", "#'\\''"].map((c) => `        cmp     r0, ${c}`).join('\n'))
    const block = '/* a ,b\n  c,d   e\n*/\n nop /* x */  \n/* one */ mov r0,r1'
    expect(arm(block)).toBe(block)
    expect(arm('/* a */\nnop')).toBe('/* a */\n        nop')
  })
  it('knows .req, assignments, macros and data tables', () => {
    expect(arm('len .req r4\nSIZE=4\n1: b 1b\n\ntext_\\@: .word \\a,  \\b')).toBe('len     .req    r4\nSIZE=4\n1:      b       1b\n\ntext_\\@: .word   \\a,  \\b')
    expect(arm('a: .word 1\nlonger_1: .word 2')).toBe('a:        .word   1\nlonger_1: .word   2')
  })
  it('keeps the column that comments are in', () => {
    const s = `${'        nop'.padEnd(40)}@ a\n${'        nop'.padEnd(40)}@ b\n nop @ c`
    expect(arm(s)).toBe(s.replace(' nop @ c', `${'        nop'.padEnd(40)}@ c`))
  })
  it('does not change any example, and is stable', () => {
    for (const arch of ARCHS) {
      for (const e of arch.examples) {
        // Without its spaces, a program has to get back into shape.
        const squeezed = e.source.split('\n').map((l) => (/["']|\/\*/.test(l) ? l : l.replace(/^\s+/, ' ').replace(/(\S)[ \t]+/g, '$1 '))).join('\n')
        for (const source of [e.source, squeezed, e.source.replaceAll('        ', '\t')]) {
          const out = format(source, arch.startsComment)
          expect(out.split('\n').length).toBe(source.split('\n').length)
          expect(format(out, arch.startsComment), e.id).toBe(out)
          expect(apply(source, lineChanges(source, out))).toBe(out)
          const [a, b] = [arch.assemble(source), arch.assemble(out)]
          expect(b.errors, e.id).toEqual([])
          expect([b.program!.code, b.program!.data, [...b.program!.lineOf]], e.id).toEqual([a.program!.code, a.program!.data, [...a.program!.lineOf]])
        }
      }
    }
  })
  it('accepts anything', () => {
    for (const s of ['', '\n\n', '"', "'", '/*', '*/', ',', ',,', ':', 'a:', '\\', "mov r0, #'", '.asciz "x', 'a b c d', '\r\n nop\r']) {
      const out = arm(s)
      expect(arm(out), JSON.stringify(s)).toBe(out)
      expect(apply(s, lineChanges(s, out))).toBe(out)
    }
  })
})
