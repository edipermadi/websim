import type { Extension } from '@codemirror/state'
import { ref, type InjectionKey } from 'vue'
import type { Help } from '../editor-help'
import type { Book } from '../thumb2/book'
import { takeHandoff } from './handoff'
import { createProgress } from './progress'
import type { Exercise, Lesson, Report, Unit } from './types'

interface Info {
  title: string
  /** The name of the simulator, one folder up. */
  simulator: string
  /** Where the browser keeps the learner's work. */
  key: string
  units: Unit[]
  /** Highlighting for the editor. */
  language: Extension
  help: Help
  /** The reference that the links of a lesson lead to. */
  book(lesson: Lesson): Book
  /** Assembles a solution and tries it out. */
  check(x: Exercise, source: string): Report
  /** The learner's program again, without what was added to show a failed check. */
  restore(source: string, x: Exercise): string
}
/** What the course page needs to know about a course. */
export type Course = ReturnType<typeof createCourse>
export const COURSE: InjectionKey<Course> = Symbol('course')

export function createCourse(info: Info) {
  const lessons = info.units.flatMap((u) => u.lessons)
  const exercises = lessons.flatMap((l) => l.exercises)
  const store = createProgress(info.key)
  /** The exercise whose code last came from the simulator, until it is checked. */
  const received = ref('')
  return {
    ...info, ...store, lessons, exercises, received,
    /** Saves code that the simulator left for an exercise. Returns the exercise, or '' if there was none. */
    receive(): string {
      const h = takeHandoff(info.key)
      const x = h && exercises.find((e) => e.id === h.id)
      if (!x) return ''
      store.keepCode(x.id, info.restore(h.code, x), x.starter)
      received.value = x.id
      return x.id
    },
  }
}
