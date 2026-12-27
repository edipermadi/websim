import { createBook } from '../../thumb2/book'
import { SECTIONS } from './articles'
import { CHAPTERS } from './chapters'

const book = createBook({
  name: 'A64', path: 'reference', comment: '//',
  about: 'Every instruction of A64, the instruction set of 64-bit ARM CPUs (AArch64), that a program can use in user mode on ARMv8.0-A, and what a small kernel needs for exceptions, with floating point and NEON, the atomics of ARMv8.1, the AES and SHA instructions, half precision and dot products from ARMv8.2, and every alias that the simulator\'s assembler knows. Each has its encoding and, for nearly all, an example you can run. The bit diagrams and results come from the simulator itself.',
  chapters: CHAPTERS, sections: SECTIONS,
})
export const A64_BOOK: typeof book = {
  ...book,
  /** Conditional branches can be written without the dot. A name such as umull-vector leads to the article for vector registers. */
  lookup: (name) => book.lookup(name) ?? (/-vector$/i.test(name) ? book.lookup(book.articleFor(name.slice(0, -7), true) ?? '') : book.lookup(name.replace(/^b(?=\w\w$)/i, 'b.'))),
}
