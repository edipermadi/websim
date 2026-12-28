import { createCourse } from '../../learn/course'
import type { Unit } from '../../learn/types'
import { RV32_BOOK } from '../book'
import { RV32_COURSE_HELP } from '../help'
import { riscv } from '../language'
import { ADVANCED } from './advanced'
import { BEGINNER } from './beginner'
import { check } from './check'
import { EXTENSIONS } from './extensions'
import { FLOATS } from './floats'
import { INTERMEDIATE } from './intermediate'
import { KERNEL } from './kernel'
import { RV32_KEY } from './key'
import { restore } from './reproduce'
import { VECTORS } from './vectors'
import { VIRTUAL } from './virtual'

/** The levels come in this order, so that beginners can leave out the rest. Every program and solution is run by the tests. */
export const UNITS: Unit[] = [...BEGINNER, ...INTERMEDIATE, FLOATS, ...ADVANCED.filter((u) => u.level), KERNEL, VIRTUAL, EXTENSIONS, VECTORS, ...ADVANCED.filter((u) => !u.level)]
export const RV32_COURSE = createCourse({ title: 'Learn RISC-V assembly', simulator: 'RV32 simulator', key: RV32_KEY, units: UNITS, language: riscv, help: RV32_COURSE_HELP, book: () => RV32_BOOK, check, restore })
