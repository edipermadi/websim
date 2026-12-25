import { reactive } from 'vue'

const KEY = 'websim.learn'
interface Progress { /** Solved exercises. */ done: string[]; /** Edited solutions, by exercise. */ code: Record<string, string> }

function load(): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return { done: Array.isArray(p.done) ? p.done : [], code: p.code && typeof p.code === 'object' ? p.code : {} }
  } catch { return { done: [], code: {} } }
}
/** What the learner has done. It stays in this browser. */
export const progress = reactive(load())
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(progress)) } catch { /* storage may be blocked */ } }

export function markDone(id: string): void { if (!progress.done.includes(id)) { progress.done.push(id); save() } }
export function keepCode(id: string, code: string, starter: string): void {
  if (code === starter) delete progress.code[id]
  else progress.code[id] = code
  save()
}
