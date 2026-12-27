import { ARM_COURSE_HELP } from '../arm-help'
import { ARM } from '../arm/book'
import { assembly } from '../assembly-language'
import { THUMB } from '../thumb2/names'
import { check } from './check'
import { createCourse } from './course'
import { ARM_KEY } from './handoff'
import { UNITS } from './lessons'
import { restore } from './reproduce'

export const ARM_COURSE = createCourse({
  title: 'Learn ARM assembly', simulator: 'ARM v7 simulator', key: ARM_KEY, units: UNITS, language: assembly, help: ARM_COURSE_HELP,
  book: (l) => (l.arm ? ARM : THUMB), check, restore,
})
