/** Where the simulator leaves code for an exercise. The course page picks it up, in this tab or another one. */
export const HANDOFF_KEY = 'websim.learn.incoming'
export interface Handoff { id: string; code: string }

/** Returns whether the browser could store it. */
export function sendToExercise(id: string, code: string): boolean {
  try {
    localStorage.setItem(HANDOFF_KEY, JSON.stringify({ id, code } satisfies Handoff))
    return true
  } catch { return false }
}

export function takeHandoff(): Handoff | null {
  try {
    const h = JSON.parse(localStorage.getItem(HANDOFF_KEY) ?? 'null')
    localStorage.removeItem(HANDOFF_KEY)
    return h && typeof h.id === 'string' && typeof h.code === 'string' ? { id: h.id, code: h.code } : null
  } catch { return null }
}
