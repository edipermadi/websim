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
  y: 'shift', r: 'list', k: 'mask', P: 'P', U: 'U', W: 'W', L: 'L', j: 'J', s: 'sign', w: 'width-1', e: 'msb', f: 'sat', b: 'lsb', v: 'rot', x: 'SYSm', q: 'mask',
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
10110110011o00ii
10111010oommmddd
10111110iiiiiiii
10111111oooo0000
10111111cccckkkk
1100Lnnnrrrrrrrr
1101111oiiiiiiii
1101cccciiiiiiii
11100iiiiiiiiiii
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
111100111o00nnnn0bbbddddbb0wwwww
111100110100nnnn0bbbddddbb0wwwww
11110011o0y0nnnn0iiiddddii0fffff
1111001110101111100000000000oooo
1111001110111111100011110oooiiii
111100111000nnnn1000qq00xxxxxxxx
11110011111011111000ddddxxxxxxxx
111101111111iiii1010iiiiiiiiiiii
11110siiiiiiiiii11j1jiiiiiiiiiii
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
`.trim().split('\n')

const compiled = LAYOUTS.map((text) => {
  let mask = 0
  let bits = 0
  for (const ch of text) {
    mask = mask * 2 + (ch === '0' || ch === '1' ? 1 : 0)
    bits = bits * 2 + (ch === '1' ? 1 : 0)
  }
  return { text, mask: mask >>> 0, bits: bits >>> 0 }
})

export function fieldsOf(raw: number, size: 2 | 4): Field[] | null {
  const width = size * 8
  const hit = compiled.find((l) => l.text.length === width && ((raw & l.mask) >>> 0) === l.bits)
  if (!hit) return null
  const binary = (raw >>> 0).toString(2).padStart(width, '0')
  const fields: Field[] = []
  for (let k = 0; k < width; k++) {
    const ch = hit.text[k]
    const name = ch === '0' || ch === '1' ? '' : (NAMES[ch] ?? ch)
    const last = fields.at(-1)
    // Fields never span the halfword boundary of a 32-bit instruction.
    if (last && last.name === name && k !== 16) last.bits += binary[k]
    else fields.push({ name, bits: binary[k], high: width - 1 - k })
  }
  return fields
}
