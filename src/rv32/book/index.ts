import { createBook } from '../../thumb2/book'
import { SECTIONS } from './articles'
import { CHAPTERS } from './chapters'

export const RV32_BOOK = createBook({
  name: 'RV32', path: 'reference', comment: '#',
  about: 'Every instruction of RV32IM, the 32-bit RISC-V base instruction set with multiplication and division, of the extensions A, F, D, C, Zfh, Zifencei, Zba, Zbb, Zbc, Zbs, Zcb and Zicond, of the integer part of V, of machine and supervisor mode, and every pseudo-instruction that the simulator\'s assembler knows. Each has its encoding and, for nearly all, an example you can run. The bit diagrams and results come from the simulator itself.',
  chapters: CHAPTERS, sections: SECTIONS,
})
