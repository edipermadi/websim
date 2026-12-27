import { describe, expect, it } from 'vitest'
import { ARM_V7 } from '../src/arm-v7'
import { FORMATS, SIZES, howToWrite, readValue, showValue, widthOf, withFormat, withSize, type Format, type Size } from '../src/memory-format'
import { memoryPlace } from '../src/watch'

const show = (v: bigint, size: Size, format: Format) => showValue(v, { size, format })
const read = (t: string, size: Size, format: Format) => readValue(t, { size, format })

describe('memory formats', () => {
  it('show values', () => {
    expect([show(7n, 1, 'hex'), show(7n, 4, 'hex'), show(0xfffen, 2, 'signed'), show(0xfffen, 2, 'unsigned'), show(1n << 63n, 8, 'signed')]).toEqual(['07', '00000007', '-2', '65534', '-9223372036854775808'])
    expect([show(0x3dcccccdn, 4, 'float'), show(0x3fb999999999999an, 8, 'float'), show(0x80000000n, 4, 'float'), show(0xff800000n, 4, 'float'), show(0x7fc00000n, 4, 'float')]).toEqual(['0.1', '0.1', '-0', '-inf', 'nan'])
    expect(show(0x5a55dcc5n, 4, 'float')).toMatch(/^1\.50\d+e\+16$/)
  })
  it('read back what they show, within the width of a column', () => {
    for (const size of SIZES) {
      const bits = BigInt(8 * size)
      const values = [0n, 1n, (1n << (bits - 1n)) - 1n, 1n << (bits - 1n), (1n << bits) - 1n]
      let x = 0x9e3779b97f4a7c15n
      for (let k = 0; k < 300; k++) { x = BigInt.asUintN(64, x * 6364136223846793005n + 1442695040888963407n); values.push(x >> (64n - bits)) }
      if (size === 4) values.push(0x80800000n, 0xff7fffffn, 0x80000001n)
      if (size === 8) values.push(0x8010000000000000n, 0xffefffffffffffffn, 0x8000000000000001n)
      for (const format of FORMATS) {
        if (format === 'float' && size < 4) continue
        for (const v of values) {
          const text = show(v, size, format)
          expect(text.length, text).toBeLessThanOrEqual(widthOf({ size, format }))
          if (text !== 'nan') expect(read(text, size, format), `${format} ${text}`).toBe(v)
        }
      }
    }
  })
  it('refuse what does not fit', () => {
    for (const [t, size, format] of [['100', 1, 'hex'], ['-1', 1, 'hex'], ['', 1, 'hex'], ['g', 1, 'hex'], ['128', 1, 'signed'], ['-129', 1, 'signed'], ['-1', 1, 'unsigned'], ['256', 1, 'unsigned'], ['1.5', 4, 'signed'], ['', 4, 'float'], ['1e39', 4, 'float'], ['1e999', 8, 'float'], ['0x10', 4, 'float'], ['.', 4, 'float']] as const) expect(read(t, size, format), `${t} ${format}`).toBeNull()
    expect([read('0xff', 1, 'signed'), read('-inf', 4, 'float'), read('.5', 4, 'float'), read('nan', 4, 'float'), read('0x7', 1, 'hex'), read('1_000', 2, 'signed')]).toEqual([255n, 0xff800000n, 0x3f000000n, 0x7fc00000n, 7n, 1000n])
    expect(howToWrite({ size: 1, format: 'signed' })).toContain('from -128 to 127')
  })
  it('keep to the sizes of floats', () => {
    expect(withFormat('float', { size: 1, format: 'hex' })).toEqual({ size: 4, format: 'float' })
    expect(withFormat('float', { size: 8, format: 'hex' })).toEqual({ size: 8, format: 'float' })
    expect(withSize(2, { size: 4, format: 'float' })).toEqual({ size: 2, format: 'hex' })
    expect(withSize(2, { size: 4, format: 'signed' })).toEqual({ size: 2, format: 'signed' })
  })
  it('are little-endian in memory', () => {
    const { program } = ARM_V7.assemble('main: bx lr\n.data\n.byte 1, 2, 3, 4, 5, 6, 7, 8\n')
    ARM_V7.load(program!)
    const at = (size: number) => memoryPlace(ARM_V7.ramBase, size, ARM_V7.machine, ARM_V7.ramBase)
    expect(SIZES.map((s) => BigInt(at(s).read()))).toEqual([1n, 0x201n, 0x4030201n, 0x807060504030201n])
    at(8).write!(0x1122334455667788n)
    expect(BigInt(at(2).read())).toBe(0x7788n)
  })
})
