import { createBook } from './book'
import { CHAPTERS } from './chapters'
import { DSP_SECTIONS, FLOAT_SECTIONS } from './extensions'
import { CONTROL, DATA, MEMORY } from './integer'
import { NEON_SECTIONS } from './neon'

export const THUMB = createBook({
  name: 'Thumb-2', path: 'thumb-2', arm: false,
  about: 'Every core, DSP, floating-point and NEON instruction, with its encodings and, for nearly all, an example you can run. The bit diagrams and results come from the simulator itself.',
  chapters: CHAPTERS, sections: [...DATA, ...MEMORY, ...CONTROL, ...DSP_SECTIONS, ...FLOAT_SECTIONS, ...NEON_SECTIONS],
})
