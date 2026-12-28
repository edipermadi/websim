import type { Help } from '../editor-help'
import { RV32_BOOK } from './book'
import { floatNumber, regNumber } from './isa'
import { FUNCTIONS } from './libc/docs'
import { vectorNumber } from './vector-isa'

export const RV32_HELP: Help = { book: () => RV32_BOOK, isRegister: (name) => regNumber(name) >= 0 || floatNumber(name) >= 0 || vectorNumber(name) >= 0, calls: /^(call|tail|jal|j|c\.jal|c\.j)$/i, addresses: /^ll?a$/i, vector: () => false, functions: FUNCTIONS, library: 'library' }
/** Exercises cannot call the C library. */
export const RV32_COURSE_HELP: Help = { ...RV32_HELP, functions: undefined }
