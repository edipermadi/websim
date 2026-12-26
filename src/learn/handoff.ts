/** The course for ARM. Each course keeps its data in the browser under its own name. */
export const ARM_KEY = 'websim.learn'
/** Where a simulator leaves code for an exercise. The course page picks it up, in this tab or another one. */
export const handoffKey = (course: string) => `${course}.incoming`
export interface Handoff { id: string; code: string }

/** Returns whether the browser could store it. */
export function sendToExercise(id: string, code: string, course = ARM_KEY): boolean {
  try {
    localStorage.setItem(handoffKey(course), JSON.stringify({ id, code } satisfies Handoff))
    return true
  } catch { return false }
}

export function takeHandoff(course: string): Handoff | null {
  try {
    const h = JSON.parse(localStorage.getItem(handoffKey(course)) ?? 'null')
    localStorage.removeItem(handoffKey(course))
    return h && typeof h.id === 'string' && typeof h.code === 'string' ? { id: h.id, code: h.code } : null
  } catch { return null }
}
