import { dspLayouts } from './dsp'

/** Bit layouts used to annotate machine code. Digits are fixed bits; each letter is a field. */

export interface Field {
  /** Field name, or '' for fixed opcode bits. */
  name: string
  bits: string
  /** Bit number of the leftmost bit. */
  high: number
}

const NAMES: Record<string, string> = {
  d: 'Rd', D: 'Rd', n: 'Rn', m: 'Rm', t: 'Rt', u: 'Rt2', a: 'Ra', l: 'RdLo', h: 'RdHi', i: 'imm', o: 'op', c: 'cond', S: 'S',
  y: 'shift', r: 'list', k: 'mask', P: 'P', U: 'U', W: 'W', L: 'L', j: 'J', s: 'sign', w: 'width-1', e: 'msb', f: 'sat', b: 'lsb', A: 'Vd', N: 'Vn', M: 'Vm', E: 'D', F: 'N', G: 'M', Z: 'sz', v: 'rot', g: 'Rs', B: 'B', X: 'sx', Q: 'Q', z: 'H', x: 'SYSm', q: 'mask',
  p: 'coproc', O: 'opc1', T: 'opc2', H: 'CRn', J: 'CRd', K: 'CRm', I: 'N',
}

/** First match wins, so special cases come before general ones. */
const LAYOUTS = `
000110ommmnnnddd
000111oiiinnnddd
000ooiiiiimmmddd
00101nnniiiiiiii
001oodddiiiiiiii
0100001001mmmnnn
010000101ommmnnn
010000oooommmddd
01000101nmmmmnnn
01000111ommmm000
010001ooDmmmmddd
01001tttiiiiiiii
0101ooommmnnnttt
011oLiiiiinnnttt
1000Liiiiinnnttt
1001Ltttiiiiiiii
1010odddiiiiiiii
10110000oiiiiiii
1011o0i1iiiiinnn
10110010oommmddd
1011L10rrrrrrrrr
101101100101o000
10110110011o00ii
10111010oommmddd
10111110iiiiiiii
10111111oooo0000
10111111cccckkkk
1100Lnnnrrrrrrrr
1101111oiiiiiiii
1101cccciiiiiiii
11100iiiiiiiiiii
111010001101nnnnttttuuuu01111111
111010001100nnnnttttuuuu0111dddd
111010000100nnnnttttddddiiiiiiii
111010000101nnnntttt1111iiiiiiii
111010001100nnnntttt111101oodddd
111010001101nnnntttt111101oo1111
111010001101nnnn11110000000ommmm
1110100PU1WLnnnnttttuuuuiiiiiiii
1110100oo0WLnnnnrrrrrrrrrrrrrrrr
11101010010S11110iiiddddiiyymmmm
11101010011S11110iiiddddiiyymmmm
11101010ooo1nnnn0iii1111iiyymmmm
11101011ooo1nnnn0iii1111iiyymmmm
1110101ooooSnnnn0iiiddddiiyymmmm
11110i0ooooSnnnn0iiiddddiiiiiiii
11110i10o100iiii0iiiddddiiiiiiii
11110i10o0o0nnnn0iiiddddiiiiiiii
111100110110nnnn0bbbddddbb0eeeee
111100111100nnnn0bbbddddbb0wwwww
111100110100nnnn0bbbddddbb0wwwww
11110011o0y0nnnn0iiiddddii0fffff
1111001110101111100000001111iiii
111100111100mmmm1000111100000000
1111001110101111100000000000oooo
1111001110111111100011110oooiiii
111100111000nnnn1000qq00xxxxxxxx
11110011111011111000ddddxxxxxxxx
111101111111iiii1010iiiiiiiiiiii
11110siiiiiiiiii11j1jiiiiiiiiiii
11110siiiiiiiiii11j0jiiiiiiiiiii
11110siiiiiiiiii10j1jiiiiiiiiiii
11110scccciiiiii10j0jiiiiiiiiiii
1111100oUoo11111ttttiiiiiiiiiiii
1111100o1ooLnnnnttttiiiiiiiiiiii
1111100o0ooLnnnntttt000000iimmmm
1111100o0ooLnnnntttt1PUWiiiiiiii
111110100ooSnnnn1111dddd0000mmmm
111110100ooo11111111dddd10vvmmmm
1111101010o1nnnn1111dddd10oommmm
111110110000nnnn1111dddd0000mmmm
111110110000nnnnaaaadddd000ommmm
1111101110o1nnnn1111dddd1111mmmm
111110111oo0nnnnllllhhhh0000mmmm
`

const ARM_LAYOUTS = `
1111101ziiiiiiiiiiiiiiiiiiiiiiii
111101010111111111110000ooooiiii
1111000100000001000000o000000000
1111010oUo01nnnn1111iiiiiiiiiiii
1111011oUo01nnnn1111iiiiiyy0mmmm
cccc00010010iiiiiiiiiiii0111iiii
cccc000100101111111111110oo1mmmm
cccc000100101111111111110010mmmm
cccc000101101111dddd11110001mmmm
cccc000100001111dddd000000000000
cccc00010010qq0011110000 0000mmmm
cccc00010B00nnnntttt00001001mmmm
cccc0000000Sdddd0000mmmm1001nnnn
cccc0000001Sddddaaaammmm1001nnnn
cccc00000110ddddaaaammmm1001nnnn
cccc00001ooShhhhllllmmmm1001nnnn
cccc00011oo1nnnntttt111110011111
cccc00011oo0nnnndddd11111001tttt
cccc000PU1WLnnnnttttiiii1oo1iiii
cccc000PU0WLnnnntttt00001oo1mmmm
cccc001100100000111100001111iiii
cccc00110010000011110000oooooooo
cccc00110o00iiiiddddiiiiiiiiiiii
cccc00110010qq001111vvvviiiiiiii
cccc00010oo1nnnn0000gggg0yy1mmmm
cccc00010oo1nnnn0000iiiiiyy0mmmm
cccc00110oo1nnnn0000vvvviiiiiiii
cccc0001101S0000ddddgggg0yy1mmmm
cccc0001111S0000ddddgggg0yy1mmmm
cccc0001101S0000ddddiiiiiyy0mmmm
cccc0001111S0000ddddiiiiiyy0mmmm
cccc0011101S0000ddddvvvviiiiiiii
cccc0011111S0000ddddvvvviiiiiiii
cccc000ooooSnnnnddddgggg0yy1mmmm
cccc000ooooSnnnnddddiiiiiyy0mmmm
cccc001ooooSnnnnddddvvvviiiiiiii
cccc010PUBWLnnnnttttiiiiiiiiiiii
cccc011PUBWLnnnnttttiiiiiyy0mmmm
cccc011100o1dddd1111mmmm0001nnnn
cccc01111o1wwwwwddddbbbbb101nnnn
cccc0111110eeeeeddddbbbbb001nnnn
cccc01101o1fffffddddiiiiiy01nnnn
cccc01101o1o1111ddddvv000111mmmm
cccc01101o1o1111dddd1111o011mmmm
111001111111iiiiiiiiiiii1111iiii
cccc100PU0WLnnnnrrrrrrrrrrrrrrrr
cccc101Liiiiiiiiiiiiiiiiiiiiiiii
cccc1111iiiiiiiiiiiiiiiiiiiiiiii
`

const compile = (layouts: string) => layouts.trim().split('\n').map((l) => l.replaceAll(' ', '')).map((text) => {
  let mask = 0
  let bits = 0
  for (const ch of text) {
    mask = mask * 2 + (ch === '0' || ch === '1' ? 1 : 0)
    bits = bits * 2 + (ch === '1' ? 1 : 0)
  }
  return { text, mask: mask >>> 0, bits: bits >>> 0 }
})

/** Shared by both states: `cccc` is the condition in ARM state and 1110 in Thumb state. */
const VFP_LAYOUTS = `
cccc111000ooNNNNtttt1010F0010000
cccc11100ooLNNNNtttt1011F0010000
cccc1110111L0001tttt101000010000
cccc11101BQ0NNNNtttt1011F0B10000
cccc1110UooLNNNNtttt1011Foo10000
cccc11101E110oooAAAA101Zo1G0MMMM
cccc11101E110111AAAA101Zo1G0MMMM
cccc11101E111o0oAAAA101Zo1G0MMMM
cccc11101E111o1UAAAA101ZX1i0iiii
cccc11101E11iiiiAAAA101Z0000iiii
cccc1110oEooNNNNAAAA101ZFoG0MMMM
cccc1100010Luuuutttt101Z00G1MMMM
cccc110PUEWLnnnnAAAA101Ziiiiiiii
`
const COPROC_LAYOUTS = `
cccc1110OOOLHHHHttttppppTTT1KKKK
cccc1110OOOOHHHHJJJJppppTTT0KKKK
cccc1100010LuuuuttttppppOOOOKKKK
cccc110PUIWLnnnnJJJJppppiiiiiiii`
/** Cortex-M7 additions, which only exist in Thumb state. */
const FPV5_LAYOUTS = `111111100EooNNNNAAAA101ZF0G0MMMM
111111101E00NNNNAAAA101ZFoG0MMMM
111111101E111oooAAAA101Zo1G0MMMM
`
/** NEON, with `zzzz` for the top bits that differ between ARM and Thumb state. */
const NEON_LAYOUTS = `
zzzzzzzU1E000iiiAAAAoooo0QB1iiii
zzzzzzzU1EiiiiiiAAAAooooiQG1MMMM
zzzzzzz01E11NNNNAAAAiiiiFQG0MMMM
zzzzzzz11E11ooooAAAA0oooooG0MMMM
zzzzzzz11E11NNNNAAAA10iiFBG0MMMM
zzzzzzz11E11iiiiAAAA11000QG0MMMM
zzzzzzzU1EZZNNNNAAAAooooF1G0MMMM
zzzzzzzU1EZZNNNNAAAAooooF0G0MMMM
zzzzzzzU0EZZNNNNAAAAooooFQGBMMMM
`
const STRUCTURE = 'zzzzzzzzPEL0nnnnAAAAooooZZiimmmm'
const neon = (top: string, structure: string) => [...NEON_LAYOUTS.trim().split('\n').map((l) => (top === 'arm' ? `1111001${l.slice(7)}` : `111U1111${l.slice(8)}`)), structure + STRUCTURE.slice(8)].join('\n') + '\n'

const THUMB = compile(neon('thumb', '11111001') + dspLayouts(false) + LAYOUTS.trim() + '\n' + FPV5_LAYOUTS + (VFP_LAYOUTS.trim() + COPROC_LAYOUTS).replaceAll('cccc', '1110') + COPROC_LAYOUTS.replaceAll('cccc', '1111'))
const ARM = compile(neon('arm', '11110100') + dspLayouts(true) + ARM_LAYOUTS.trim() + '\n' + VFP_LAYOUTS.trim() + COPROC_LAYOUTS)

export function fieldsOf(raw: number, size: 2 | 4, arm = false): Field[] | null {
  const width = size * 8
  const hit = (arm ? ARM : THUMB).find((l) => l.text.length === width && ((raw & l.mask) >>> 0) === l.bits)
  if (!hit) return null
  const binary = (raw >>> 0).toString(2).padStart(width, '0')
  const fields: Field[] = []
  for (let k = 0; k < width; k++) {
    const ch = hit.text[k]
    const name = ch === '0' || ch === '1' ? '' : (NAMES[ch] ?? ch)
    const last = fields.at(-1)
    // Split at the middle so that a 32-bit instruction can be drawn as two rows.
    if (last && last.name === name && k !== 16) last.bits += binary[k]
    else fields.push({ name, bits: binary[k], high: width - 1 - k })
  }
  return fields
}
