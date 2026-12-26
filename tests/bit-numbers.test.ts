import { describe, expect, it } from 'vitest'
import { A64_BOOK } from '../src/arm-v8/book'
import { KIT } from '../src/arm-v8/book/kit'
import { topBits, type BitField } from '../src/thumb2/book'

const row = (...widths: number[]): BitField[] => widths.map((width) => ({ text: '', width, fixed: false, name: 'x' }))

describe('bit numbers of encodings', () => {
  it('count down from the highest bit of each row', () => {
    expect(topBits([row(7, 5, 5, 3, 5, 7)])).toEqual([31])
    expect(topBits([row(10, 3, 3)])).toEqual([15])
    expect(topBits([row(10, 3, 3)], true)).toEqual([15])
    expect(topBits([row(12, 4), row(4, 4, 8)])).toEqual([15, 15])
    expect(topBits([row(12, 4), row(4, 4, 8)], true)).toEqual([31, 15])
  })
  it('agree with where A64 has its registers', () => {
    for (const x of A64_BOOK.articles) for (const d of KIT.drawings(x)) for (const { rows } of d.parts) {
      let high = topBits(rows)[0]
      for (const f of rows[0]) { if (f.name === 'Rn') expect(high, d.syntax).toBe(9); if (f.name === 'Rd') expect(high, d.syntax).toBe(4); high -= f.width }
      expect(high).toBe(-1)
    }
  })
})
