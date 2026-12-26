import { reactive } from 'vue'

export interface Progress { /** Solved exercises. */ done: string[]; /** Edited solutions, by exercise. */ code: Record<string, string> }

function load(key: string): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(key) ?? '{}')
    return { done: Array.isArray(p.done) ? p.done : [], code: p.code && typeof p.code === 'object' ? p.code : {} }
  } catch { return { done: [], code: {} } }
}
/** What the learner has done in one course. It stays in this browser. */
export function createProgress(key: string) {
  const progress = reactive(load(key))
  const save = () => { try { localStorage.setItem(key, JSON.stringify(progress)) } catch { /* storage may be blocked */ } }
  return {
    progress,
    markDone(id: string): void { if (!progress.done.includes(id)) { progress.done.push(id); save() } },
    keepCode(id: string, code: string, starter: string): void {
      if (code === starter) delete progress.code[id]
      else progress.code[id] = code
      save()
    },
  }
}
