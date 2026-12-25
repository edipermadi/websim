import { ref } from 'vue'
import { takeHandoff } from './handoff'
import { EXERCISES } from './lessons'
import { keepCode } from './progress'
import { restore } from './reproduce'

/** The exercise whose code last came from the simulator, until it is checked. */
export const received = ref('')

/** Saves code that the simulator left for an exercise. Returns the exercise, or '' if there was none. */
export function receive(): string {
  const h = takeHandoff()
  const x = h && EXERCISES.find((e) => e.id === h.id)
  if (!x) return ''
  keepCode(x.id, restore(h.code, x), x.starter)
  received.value = x.id
  return x.id
}
