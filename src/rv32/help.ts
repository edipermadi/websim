import type { Help } from '../editor-help'
import { RV32_BOOK } from './book'
import { floatNumber, regNumber } from './isa'

export const RV32_HELP: Help = { book: () => RV32_BOOK, isRegister: (name) => regNumber(name) >= 0 || floatNumber(name) >= 0, calls: /^(call|tail|jal|j|c\.jal|c\.j)$/i, vector: () => false }
