/** The extensions C and Zcb: instructions of 16 bits. Each does the same as one of 32 bits, its long form. */

interface Short {
  /** The layout's name in the manual. */
  type: string
  syntax: string
  /** The long form, with $0 for the first operand. */
  long: string
  /** From bit 15 down. A field with a value is fixed. Registers with a ' are x8 to x15, in three bits. */
  layout: string
  limits: string
  signed?: boolean
  zcb?: true
}
const s = (type: string, syntax: string, long: string, layout: string, limits: string, signed = false): Short => ({ type, syntax, long, layout, limits, signed })
/** The same for the later extension Zcb. */
const z = (type: string, syntax: string, long: string, layout: string, limits = SMALL): Short => ({ type, syntax, long, layout, limits, zcb: true })

const SMALL = 'registers `s0`, `s1`, `a0`-`a5`'
const SIX = 'imm from -32 to 31'
const DISTANCE = 'shamt from 1 to 31'
const WORDS = `imm a multiple of 4 from 0 to 124; ${SMALL}`
const FLOAT_WORDS = 'imm a multiple of 4 from 0 to 124; registers `fs0`, `fs1`, `fa0`-`fa5` and `s0`, `s1`, `a0`-`a5`'
const DOUBLES = FLOAT_WORDS.replace('4 from 0 to 124', '8 from 0 to 248')
const BYTES = `imm from 0 to 3; ${SMALL}`
const HALVES = `imm 0 or 2; ${SMALL}`
const STACK = 'imm a multiple of 4 from 0 to 252'
const WIDE_STACK = 'imm a multiple of 8 from 0 to 504'
const JUMP = 'imm[11|4|9:8|10|6|7|3:1|5]'

export const SHORT: Record<string, Short> = {
  'c.li': s('CI', 'rd, imm', 'addi $0, zero, $1', 'funct3=010 imm[5] rd imm[4:0] op=01', SIX, true),
  'c.lui': s('CI', 'rd, imm', 'lui $0, $1', 'funct3=011 imm[17] rd imm[16:12] op=01', 'imm from 1 to 31, or from 0xfffe0 to 0xfffff; not for `sp`', true),
  'c.mv': s('CR', 'rd, rs2', 'add $0, zero, $1', 'funct4=1000 rd rs2 op=10', 'rs2 not `zero`'),
  'c.addi': s('CI', 'rd, imm', 'addi $0, $0, $1', 'funct3=000 imm[5] rd/rs1 imm[4:0] op=01', SIX, true),
  'c.nop': s('CI', '', 'addi zero, zero, 0', 'funct3=000 imm[5] rd/rs1=00000 imm[4:0] op=01', '', true),
  'c.addi16sp': s('CI', 'sp, imm', 'addi $0, $0, $1', 'funct3=011 imm[9] rd/rs1=00010 imm[4|6|8:7|5] op=01', 'imm a multiple of 16 from -512 to 496, but not 0', true),
  'c.addi4spn': s('CIW', 'rd, sp, imm', 'addi $0, $1, $2', "funct3=000 imm[5:4|9:6|2|3] rd' op=00", `imm a multiple of 4 from 4 to 1020; ${SMALL}`),
  'c.add': s('CR', 'rd, rs2', 'add $0, $0, $1', 'funct4=1001 rd/rs1 rs2 op=10', 'rs2 not `zero`'),
  'c.sub': s('CA', 'rd, rs2', 'sub $0, $0, $1', "funct6=100011 rd'/rs1' funct2=00 rs2' op=01", SMALL),
  'c.and': s('CA', 'rd, rs2', 'and $0, $0, $1', "funct6=100011 rd'/rs1' funct2=11 rs2' op=01", SMALL),
  'c.or': s('CA', 'rd, rs2', 'or $0, $0, $1', "funct6=100011 rd'/rs1' funct2=10 rs2' op=01", SMALL),
  'c.xor': s('CA', 'rd, rs2', 'xor $0, $0, $1', "funct6=100011 rd'/rs1' funct2=01 rs2' op=01", SMALL),
  'c.andi': s('CB', 'rd, imm', 'andi $0, $0, $1', "funct3=100 imm[5] funct2=10 rd'/rs1' imm[4:0] op=01", `${SIX}; ${SMALL}`, true),
  'c.slli': s('CI', 'rd, shamt', 'slli $0, $0, $1', 'funct3=000 shamt[5]=0 rd/rs1 shamt[4:0] op=10', DISTANCE),
  'c.srli': s('CB', 'rd, shamt', 'srli $0, $0, $1', "funct3=100 shamt[5]=0 funct2=00 rd'/rs1' shamt[4:0] op=01", `${DISTANCE}; ${SMALL}`),
  'c.srai': s('CB', 'rd, shamt', 'srai $0, $0, $1', "funct3=100 shamt[5]=0 funct2=01 rd'/rs1' shamt[4:0] op=01", `${DISTANCE}; ${SMALL}`),
  'c.lw': s('CL', 'rd, imm(rs1)', 'lw $0, $1', "funct3=010 imm[5:3] rs1' imm[2|6] rd' op=00", WORDS),
  'c.sw': s('CS', 'rs2, imm(rs1)', 'sw $0, $1', "funct3=110 imm[5:3] rs1' imm[2|6] rs2' op=00", WORDS),
  'c.lwsp': s('CI', 'rd, imm(sp)', 'lw $0, $1', 'funct3=010 imm[5] rd imm[4:2|7:6] op=10', `${STACK}; rd not \`zero\``),
  'c.swsp': s('CSS', 'rs2, imm(sp)', 'sw $0, $1', 'funct3=110 imm[5:2|7:6] rs2 op=10', STACK),
  'c.flw': s('CL', 'frd, imm(rs1)', 'flw $0, $1', "funct3=011 imm[5:3] rs1' imm[2|6] rd' op=00", FLOAT_WORDS),
  'c.fsw': s('CS', 'frs2, imm(rs1)', 'fsw $0, $1', "funct3=111 imm[5:3] rs1' imm[2|6] rs2' op=00", FLOAT_WORDS),
  'c.flwsp': s('CI', 'frd, imm(sp)', 'flw $0, $1', 'funct3=011 imm[5] rd imm[4:2|7:6] op=10', STACK),
  'c.fswsp': s('CSS', 'frs2, imm(sp)', 'fsw $0, $1', 'funct3=111 imm[5:2|7:6] rs2 op=10', STACK),
  'c.fld': s('CL', 'frd, imm(rs1)', 'fld $0, $1', "funct3=001 imm[5:3] rs1' imm[7:6] rd' op=00", DOUBLES),
  'c.fsd': s('CS', 'frs2, imm(rs1)', 'fsd $0, $1', "funct3=101 imm[5:3] rs1' imm[7:6] rs2' op=00", DOUBLES),
  'c.fldsp': s('CI', 'frd, imm(sp)', 'fld $0, $1', 'funct3=001 imm[5] rd imm[4:3|8:6] op=10', WIDE_STACK),
  'c.fsdsp': s('CSS', 'frs2, imm(sp)', 'fsd $0, $1', 'funct3=101 imm[5:3|8:6] rs2 op=10', WIDE_STACK),
  'c.j': s('CJ', 'label', 'jal zero, $0', `funct3=101 ${JUMP} op=01`, 'label within about 2 KB', true),
  'c.jal': s('CJ', 'label', 'jal ra, $0', `funct3=001 ${JUMP} op=01`, 'label within about 2 KB', true),
  'c.jr': s('CR', 'rs1', 'jalr zero, 0($0)', 'funct4=1000 rs1 rs2=00000 op=10', 'rs1 not `zero`'),
  'c.jalr': s('CR', 'rs1', 'jalr ra, 0($0)', 'funct4=1001 rs1 rs2=00000 op=10', 'rs1 not `zero`'),
  'c.beqz': s('CB', 'rs1, label', 'beq $0, zero, $1', "funct3=110 imm[8|4:3] rs1' imm[7:6|2:1|5] op=01", `label within about 256 bytes; ${SMALL}`, true),
  'c.bnez': s('CB', 'rs1, label', 'bne $0, zero, $1', "funct3=111 imm[8|4:3] rs1' imm[7:6|2:1|5] op=01", `label within about 256 bytes; ${SMALL}`, true),
  'c.ebreak': s('CR', '', 'ebreak', 'funct4=1001 rd/rs1=00000 rs2=00000 op=10', ''),
  'c.lbu': z('CLB', 'rd, imm(rs1)', 'lbu $0, $1', "funct6=100000 rs1' imm[0|1] rd' op=00", BYTES),
  'c.lhu': z('CLH', 'rd, imm(rs1)', 'lhu $0, $1', "funct6=100001 rs1' funct1=0 imm[1] rd' op=00", HALVES),
  'c.lh': z('CLH', 'rd, imm(rs1)', 'lh $0, $1', "funct6=100001 rs1' funct1=1 imm[1] rd' op=00", HALVES),
  'c.sb': z('CSB', 'rs2, imm(rs1)', 'sb $0, $1', "funct6=100010 rs1' imm[0|1] rs2' op=00", BYTES),
  'c.sh': z('CSH', 'rs2, imm(rs1)', 'sh $0, $1', "funct6=100011 rs1' funct1=0 imm[1] rs2' op=00", HALVES),
  'c.zext.b': z('CU', 'rd', 'andi $0, $0, 255', "funct6=100111 rd'/rs1' funct5=11000 op=01"),
  'c.sext.b': z('CU', 'rd', 'sext.b $0, $0', "funct6=100111 rd'/rs1' funct5=11001 op=01"),
  'c.zext.h': z('CU', 'rd', 'zext.h $0, $0', "funct6=100111 rd'/rs1' funct5=11010 op=01"),
  'c.sext.h': z('CU', 'rd', 'sext.h $0, $0', "funct6=100111 rd'/rs1' funct5=11011 op=01"),
  'c.not': z('CU', 'rd', 'xori $0, $0, -1', "funct6=100111 rd'/rs1' funct5=11101 op=01"),
  'c.mul': z('CA', 'rd, rs2', 'mul $0, $0, $1', "funct6=100111 rd'/rs1' funct2=10 rs2' op=01"),
}

export interface Operands { rd: number; rs1: number; rs2: number; imm: number }
interface Part { name: string; width: number; /** Fixed bits. */ value?: number; /** For constants: which bit of it each one holds. */ places?: number[] }
interface Layout { name: string; op: string; parts: Part[]; mask: number; value: number; top: number; given: Partial<Operands> }

const placesOf = (list: string) => list.split('|').flatMap((p) => { const [hi, lo = hi] = p.split(':').map(Number); return Array.from({ length: hi - lo + 1 }, (_, k) => hi - k) })
const LAYOUTS = new Map(Object.entries(SHORT).map(([name, { layout, long }]): [string, Layout] => {
  const parts = layout.split(' ').map((text): Part => {
    const [field, bits] = text.split('=')
    if (bits) return { name: field, width: bits.length, value: parseInt(bits, 2) }
    const list = /\[(.*)\]/.exec(field)
    if (list) { const places = placesOf(list[1]); return { name: field, width: places.length, places } }
    return { name: field, width: field.includes("'") ? 3 : 5 }
  })
  let mask = 0, value = 0
  for (const p of parts) { mask = (mask << p.width) | (p.value === undefined ? 0 : 2 ** p.width - 1); value = (value << p.width) | (p.value ?? 0) }
  // Registers and constants that the short form does not name.
  const given: Partial<Operands> = /^c\.(f?lwsp|f?swsp|fldsp|fsdsp|addi4spn)$/.test(name) ? { rs1: 2 } : name === 'c.addi16sp' ? { rd: 2, rs1: 2 } : /^c\.jal/.test(name) ? { rd: 1 } : name === 'c.zext.b' ? { imm: 255 } : name === 'c.not' ? { imm: -1 } : {}
  return [name, { name, op: long.split(' ')[0], parts, mask, value, given, top: Math.max(0, ...parts.flatMap((p) => p.places ?? [])) }]
}))
/** Those with the most fixed bits come first, since they are special cases of others. */
const count = (v: number) => v.toString(2).replaceAll('0', '').length
const BY_BITS = [...LAYOUTS.values()].sort((a, b) => count(b.mask) - count(a.mask))

/** The parts of 16-bit code with their bits, highest first. */
export function shortFields(name: string, raw: number): { name: string; bits: string; fixed: boolean }[] {
  const bits = raw.toString(2).padStart(16, '0')
  let at = 0
  return LAYOUTS.get(name)!.parts.map((p) => ({ name: p.name, bits: bits.slice(at, (at += p.width)), fixed: p.value !== undefined }))
}

/** What 16-bit code means, as the operation and operands of its long form; null if it means nothing. */
export function unpack(raw: number): ({ name: string; op: string } & Operands) | null {
  const layout = BY_BITS.find((l) => (raw & l.mask) === l.value)
  if (!layout) return null
  const { name, op } = layout
  const f: Operands = { rd: 0, rs1: 0, rs2: 0, imm: 0, ...layout.given }
  let below = 16
  for (const p of layout.parts) {
    below -= p.width
    const v = (raw >> below) & (2 ** p.width - 1)
    if (p.value !== undefined) continue
    if (p.places) p.places.forEach((bit, k) => { f.imm |= ((v >> (p.width - 1 - k)) & 1) << bit })
    else for (const r of p.name.split('/')) f[r.replace("'", '') as 'rd' | 'rs1' | 'rs2'] = p.width === 3 ? v + 8 : v
  }
  if (SHORT[name].signed) f.imm = (f.imm << (31 - layout.top)) >> (31 - layout.top)
  if (/^c\.(lui|addi16sp|addi4spn)$/.test(name) && !f.imm) return null
  if ((name === 'c.jr' && !f.rs1) || (name === 'c.lwsp' && !f.rd)) return null
  return { name, op, ...f }
}

/** The bits of a short form. Whatever does not fit is cut off, so compare what they mean with what they should. */
export function packBits(name: string, f: Operands): number {
  let raw = 0
  for (const p of LAYOUTS.get(name)!.parts) {
    let v = p.value ?? 0
    if (p.places) for (const bit of p.places) v = (v << 1) | ((f.imm >> bit) & 1)
    else if (p.value === undefined) v = f[p.name.split('/')[0].replace("'", '') as 'rd' | 'rs1' | 'rs2'] & (2 ** p.width - 1)
    raw = (raw << p.width) | v
  }
  return raw
}
