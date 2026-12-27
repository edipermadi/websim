import { afterEach, describe, expect, it, vi } from 'vitest'
import { limit, loadPanes, savePanes } from '../src/panes'

describe('panes', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  it('keeps both sides large enough', () => {
    expect(limit(0.5, 1000, 280, 320)).toBe(0.5)
    expect(limit(0, 1000, 280, 320)).toBe(0.28)
    expect(limit(2, 1000, 280, 320)).toBeCloseTo(0.68)
    expect(limit(0.9, 400, 100, 300)).toBe(0.25)
  })
  it('remembers sizes and ignores what is damaged', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) })
    expect(loadPanes('p')).toEqual({})
    savePanes('p', { left: 0.4, top: undefined })
    expect(loadPanes('p')).toEqual({ left: 0.4 })
    for (const bad of ['{', 'null', '7', '{"left":"1","top":3,"output":0}']) { store.set('p', bad); expect(loadPanes('p'), bad).toEqual({}) }
  })
  it('works when storage is blocked', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error() }, setItem() { throw new Error() } })
    savePanes('p', { left: 0.4 })
    expect(loadPanes('p')).toEqual({})
  })
})
