import { createCourse } from '../../learn/course'
import type { Unit } from '../../learn/types'
import { A64_BOOK } from '../book'
import { A64_COURSE_HELP } from '../help'
import { a64 } from '../language'
import { ADVANCED } from './advanced'
import { BEGINNER } from './beginner'
import { check } from './check'
import { FLOATING } from './floating'
import { INTERMEDIATE } from './intermediate'
import { A64_KEY } from './key'
import { NEON } from './neon'
import { restore } from './reproduce'

/** The levels come in this order, so that beginners can leave out the rest. Every program and solution is run by the tests. */
export const UNITS: Unit[] = [...BEGINNER, ...INTERMEDIATE, FLOATING, NEON, ...ADVANCED]
export const A64_COURSE = createCourse({ title: 'Learn A64 assembly', simulator: 'ARM v8 simulator', key: A64_KEY, units: UNITS, language: a64, help: A64_COURSE_HELP, book: () => A64_BOOK, check, restore })
