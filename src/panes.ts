/** The part of the page that each movable pane takes, from 0 to 1. A missing one has its usual size. */
export interface Panes { left?: number; output?: number; top?: number }

/** Keeps a pane, and the one on the other side, at least this large in pixels. In a space too small for both, they share it. */
export function limit(share: number, total: number, first: number, second: number): number {
  if (total <= first + second) return first / (first + second)
  return Math.min(Math.max(share, first / total), 1 - second / total)
}

const valid = (v: unknown): v is number => typeof v === 'number' && v > 0 && v < 1

export function loadPanes(key: string): Panes {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown> | null
    return Object.fromEntries(['left', 'output', 'top'].filter((k) => valid(saved?.[k])).map((k) => [k, saved![k]]))
  } catch { return {} }
}
export function savePanes(key: string, panes: Panes): void {
  try { localStorage.setItem(key, JSON.stringify(panes)) } catch { /* storage may be blocked */ }
}
