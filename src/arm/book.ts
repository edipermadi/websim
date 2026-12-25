import { createBook } from '../thumb2/book'
import { SECTIONS } from './articles'
import { CHAPTERS } from './chapters'

export const ARM = createBook({
  name: 'ARM', path: 'arm', arm: true,
  about: 'Every core, DSP, floating-point and NEON instruction of ARM state (A32) that user code can run, with its encodings and, for nearly all, an example you can run. The bit diagrams and results come from the simulator itself.',
  chapters: CHAPTERS, sections: SECTIONS,
})
