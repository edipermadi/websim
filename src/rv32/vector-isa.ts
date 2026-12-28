/** The V extension: names, operands and layouts. The rest of the simulator treats them all as one format, `vector`. */

export const VECTORS = Array.from({ length: 32 }, (_, k) => `v${k}`)
/** The number of a vector register, or -1. */
export const vectorNumber = (name: string): number => VECTORS.indexOf(name.trim().toLowerCase())

export interface VectorDefinition {
  /** The name of the layout: that of the manual for calculations, which starts with OP. */
  type: string
  /** The operands in the order in which they are written. The names are those of the fields. */
  operands: string[]
  parts: { name: string; width: number; value?: number }[]
  opcode: number
  f3: number
  mask: number
  value: number
  /** How a load or store finds its elements, and how wide those in the instruction's name are: the data, or for indexed ones the indices. */
  memory?: { how: 'unit' | 'stride' | 'index' | 'first' | 'mask' | 'whole'; store: boolean; bits: number; registers: number; /** How many registers or groups get the parts of each structure. */ fields: number }
}

function define(type: string, operands: string, layout: string, memory?: VectorDefinition['memory']): VectorDefinition {
  let mask = 0, value = 0
  const parts = layout.split(' ').map((text) => {
    const [name, bits] = text.split('=')
    const width = bits ? bits.length : name === 'vm' ? 1 : name.startsWith('vtypei') ? (type === 'vsetvli' ? 11 : 10) : 5
    const fixed = bits === undefined ? undefined : parseInt(bits, 2)
    mask = mask * 2 ** width + (bits ? 2 ** width - 1 : 0)
    value = value * 2 ** width + (fixed ?? 0)
    return { name, width, value: fixed }
  })
  return { type, operands: operands ? operands.split(', ') : [], parts, opcode: value & 0x7f, f3: (value >>> 12) & 7, mask: mask >>> 0, value: value >>> 0, memory }
}
const bits = (v: number, width: number) => v.toString(2).padStart(width, '0')

const LIST: [string, VectorDefinition][] = []
const add = (name: string, d: VectorDefinition) => { LIST.push([name, d]) }

// ---- settings --------------------------------------------------------------
add('vsetvli', define('vsetvli', 'rd, rs1, vtypei', 'fixed=0 vtypei rs1 funct3=111 rd opcode=1010111'))
add('vsetivli', define('vsetivli', 'rd, avl, vtypei', 'fixed=11 vtypei avl funct3=111 rd opcode=1010111'))
add('vsetvl', define('vsetvl', 'rd, rs1, rs2', 'funct7=1000000 rs2 rs1 funct3=111 rd opcode=1010111'))

// ---- loads and stores ------------------------------------------------------
const WIDTHS = [[8, '000'], [16, '101'], [32, '110'], [64, '111']] as const
for (const store of [false, true]) {
  const data = store ? 'vs3' : 'vd', opcode = store ? '0100111' : '0000111', kind = store ? 'VS' : 'VL', verb = store ? 'vs' : 'vl'
  const memory = (how: NonNullable<VectorDefinition['memory']>['how'], size: number, registers = 1, fields = 1) => ({ how, store, bits: size, registers, fields })
  for (const [size, width] of WIDTHS) {
    const tail = `rs1 width=${width} ${data} opcode=${opcode}`
    for (let n = 1; n <= 8; n++) {
      // With more than one field, the name has seg and their number.
      const seg = n > 1 ? `seg${n}` : '', nf = bits(n - 1, 3)
      add(`${verb}${seg}e${size}.v`, define(kind, `${data}, (rs1), vm`, `nf=${nf} mew=0 mop=00 vm ${store ? 'sumop' : 'lumop'}=00000 ${tail}`, memory('unit', size, 1, n)))
      add(`${verb}s${seg}e${size}.v`, define(`${kind}S`, `${data}, (rs1), rs2, vm`, `nf=${nf} mew=0 mop=10 vm rs2 ${tail}`, memory('stride', size, 1, n)))
      for (const [order, mop] of [['u', '01'], ['o', '11']]) add(`${verb}${order}x${seg}ei${size}.v`, define(`${kind}X`, `${data}, (rs1), vs2, vm`, `nf=${nf} mew=0 mop=${mop} vm vs2 ${tail}`, memory('index', size, 1, n)))
      if (!store) add(`vl${seg}e${size}ff.v`, define(kind, 'vd, (rs1), vm', `nf=${nf} mew=0 mop=00 vm lumop=10000 ${tail}`, memory('first', size, 1, n)))
    }
    if (!store) {
      for (const n of [1, 2, 4, 8]) add(`vl${n}re${size}.v`, define(kind, 'vd, (rs1)', `nf=${bits(n - 1, 3)} mew=0 mop=00 vm=1 lumop=01000 ${tail}`, memory('whole', size, n)))
    }
  }
  const tail = `rs1 width=000 ${data} opcode=${opcode}`
  add(store ? 'vsm.v' : 'vlm.v', define(kind, `${data}, (rs1)`, `nf=000 mew=0 mop=00 vm=1 ${store ? 'sumop' : 'lumop'}=01011 ${tail}`, memory('mask', 8)))
  if (store) for (const n of [1, 2, 4, 8]) add(`vs${n}r.v`, define(kind, 'vs3, (rs1)', `nf=${bits(n - 1, 3)} mew=0 mop=00 vm=1 sumop=01000 ${tail}`, memory('whole', 8, n)))
}

// ---- calculations ----------------------------------------------------------
/** By the ending of the name: the last operand, and funct3 for calculations and for multiplications. */
const KINDS: Record<string, [operand: string, plain: string, multiply: string]> = { vv: ['vs1', '000', '010'], vx: ['rs1', '100', '110'], vi: ['imm', '011', ''], wv: ['vs1', '000', '010'], wx: ['rs1', '100', '110'], wi: ['imm', '011', ''], vf: ['frs1', '101', ''], wf: ['frs1', '101', ''] }
const TYPES: Record<string, string> = { '000': 'OPIVV', '010': 'OPMVV', '100': 'OPIVX', '110': 'OPMVX', '011': 'OPIVI', '001': 'OPFVV', '101': 'OPFVF' }
const calculation = (f6: number, vm: string, vs2: string, vs1: string, f3: string, vd = 'vd') => `funct6=${bits(f6, 6)} ${vm} ${vs2} ${vs1} funct3=${f3} ${vd} opcode=1010111`
function family(name: string, f6: number, kinds: string, multiply = false, last = 'imm'): void {
  for (const kind of kinds.split(' ')) {
    const [first, plain, other] = KINDS[kind], operand = first === 'imm' ? last : first, f3 = multiply ? other : plain
    add(`${name}.${kind}`, define(TYPES[f3], `vd, vs2, ${operand}, vm`, calculation(f6, 'vm', 'vs2', operand, f3)))
  }
}
family('vadd', 0x00, 'vv vx vi'); family('vsub', 0x02, 'vv vx'); family('vrsub', 0x03, 'vx vi')
family('vand', 0x09, 'vv vx vi'); family('vor', 0x0a, 'vv vx vi'); family('vxor', 0x0b, 'vv vx vi')
// The distance has no sign.
family('vsll', 0x25, 'vv vx vi', false, 'uimm'); family('vsrl', 0x28, 'vv vx vi', false, 'uimm'); family('vsra', 0x29, 'vv vx vi', false, 'uimm')
family('vminu', 0x04, 'vv vx'); family('vmin', 0x05, 'vv vx'); family('vmaxu', 0x06, 'vv vx'); family('vmax', 0x07, 'vv vx')
family('vmul', 0x25, 'vv vx', true); family('vmulh', 0x27, 'vv vx', true); family('vmulhsu', 0x26, 'vv vx', true); family('vmulhu', 0x24, 'vv vx', true)
family('vdiv', 0x21, 'vv vx', true); family('vdivu', 0x20, 'vv vx', true); family('vrem', 0x23, 'vv vx', true); family('vremu', 0x22, 'vv vx', true)
// These also read vd, and name the factors the other way round.
for (const [name, f6] of [['vmacc', 0x2d], ['vnmsac', 0x2f], ['vmadd', 0x29], ['vnmsub', 0x2b]] as const) for (const [kind, first, f3] of [['vv', 'vs1', '010'], ['vx', 'rs1', '110']]) add(`${name}.${kind}`, define(TYPES[f3], `vd, ${first}, vs2, vm`, calculation(f6, 'vm', 'vs2', first, f3)))
;['zext.vf8', 'sext.vf8', 'zext.vf4', 'sext.vf4', 'zext.vf2', 'sext.vf2'].forEach((name, k) => add(`v${name}`, define('OPMVV', 'vd, vs2, vm', calculation(0x12, 'vm', 'vs2', `vs1=${bits(k + 2, 5)}`, '010'))))
add('vid.v', define('OPMVV', 'vd, vm', calculation(0x14, 'vm', 'vs2=00000', 'vs1=10001', '010')))
// ---- wider and narrower results --------------------------------------------
// With w, vs2 already has elements of twice the width.
;['vwaddu', 'vwadd', 'vwsubu', 'vwsub'].forEach((name, k) => { family(name, 0x30 + k, 'vv vx', true); family(name, 0x34 + k, 'wv wx', true) })
family('vwmulu', 0x38, 'vv vx', true); family('vwmulsu', 0x3a, 'vv vx', true); family('vwmul', 0x3b, 'vv vx', true)
for (const [name, f6, kinds] of [['vwmaccu', 0x3c, 'vv vx'], ['vwmacc', 0x3d, 'vv vx'], ['vwmaccus', 0x3e, 'vx'], ['vwmaccsu', 0x3f, 'vv vx']] as const) for (const kind of kinds.split(' ')) { const [first, , f3] = KINDS[kind]; add(`${name}.${kind}`, define(TYPES[f3], `vd, ${first}, vs2, vm`, calculation(f6, 'vm', 'vs2', first, f3))) }
;['vwredsumu.vs', 'vwredsum.vs'].forEach((name, k) => add(name, define('OPIVV', 'vd, vs2, vs1, vm', calculation(0x30 + k, 'vm', 'vs2', 'vs1', '000'))))
family('vnsrl', 0x2c, 'wv wx wi', false, 'uimm'); family('vnsra', 0x2d, 'wv wx wi', false, 'uimm')
// ---- fixed point -----------------------------------------------------------
family('vsaddu', 0x20, 'vv vx vi'); family('vsadd', 0x21, 'vv vx vi'); family('vssubu', 0x22, 'vv vx'); family('vssub', 0x23, 'vv vx')
family('vaaddu', 0x08, 'vv vx', true); family('vaadd', 0x09, 'vv vx', true); family('vasubu', 0x0a, 'vv vx', true); family('vasub', 0x0b, 'vv vx', true)
family('vsmul', 0x27, 'vv vx'); family('vssrl', 0x2a, 'vv vx vi', false, 'uimm'); family('vssra', 0x2b, 'vv vx vi', false, 'uimm')
family('vnclipu', 0x2e, 'wv wx wi', false, 'uimm'); family('vnclip', 0x2f, 'wv wx wi', false, 'uimm')
// ---- copies ----------------------------------------------------------------
for (const [end, first, f3] of [['v', 'vs1', '000'], ['x', 'rs1', '100'], ['i', 'imm', '011']]) add(`vmv.v.${end}`, define(TYPES[f3], `vd, ${first}`, calculation(0x17, 'vm=1', 'vs2=00000', first, f3)))
add('vmv.x.s', define('OPMVV', 'rd, vs2', calculation(0x10, 'vm=1', 'vs2', 'vs1=00000', '010', 'rd')))
add('vmv.s.x', define('OPMVX', 'vd, rs1', calculation(0x10, 'vm=1', 'vs2=00000', 'rs1', '110')))
for (const n of [1, 2, 4, 8]) add(`vmv${n}r.v`, define('OPIVI', 'vd, vs2', calculation(0x27, 'vm=1', 'vs2', `simm5=${bits(n - 1, 5)}`, '011')))

// ---- comparisons and masks -------------------------------------------------
family('vmseq', 0x18, 'vv vx vi'); family('vmsne', 0x19, 'vv vx vi'); family('vmsltu', 0x1a, 'vv vx'); family('vmslt', 0x1b, 'vv vx'); family('vmsleu', 0x1c, 'vv vx vi'); family('vmsle', 0x1d, 'vv vx vi'); family('vmsgtu', 0x1e, 'vx vi'); family('vmsgt', 0x1f, 'vx vi')
// With v0 as the last operand, the mask is a carry or a choice for each element. All elements take part.
for (const [name, f6, choices, alone] of [['vadc', 0x10, 'vv vx vi', ''], ['vmadc', 0x11, 'vv vx vi', 'vv vx vi'], ['vsbc', 0x12, 'vv vx', ''], ['vmsbc', 0x13, 'vv vx', 'vv vx'], ['vmerge', 0x17, 'vv vx vi', '']] as const) {
  for (const kind of choices.split(' ')) add(`${name}.${kind}m`, define(TYPES[KINDS[kind][1]], `vd, vs2, ${KINDS[kind][0]}, v0`, calculation(f6, 'vm=0', 'vs2', KINDS[kind][0], KINDS[kind][1])))
  for (const kind of alone.split(' ').filter(Boolean)) add(`${name}.${kind}`, define(TYPES[KINDS[kind][1]], `vd, vs2, ${KINDS[kind][0]}`, calculation(f6, 'vm=1', 'vs2', KINDS[kind][0], KINDS[kind][1])))
}
;['vmandn', 'vmand', 'vmor', 'vmxor', 'vmorn', 'vmnand', 'vmnor', 'vmxnor'].forEach((name, k) => add(`${name}.mm`, define('OPMVV', 'vd, vs2, vs1', calculation(0x18 + k, 'vm=1', 'vs2', 'vs1', '010'))))
;['vcpop.m', 'vfirst.m'].forEach((name, k) => add(name, define('OPMVV', 'rd, vs2, vm', calculation(0x10, 'vm', 'vs2', `vs1=${bits(16 + k, 5)}`, '010', 'rd'))))
for (const [name, k] of [['vmsbf.m', 1], ['vmsof.m', 2], ['vmsif.m', 3], ['viota.m', 16]] as const) add(name, define('OPMVV', 'vd, vs2, vm', calculation(0x14, 'vm', 'vs2', `vs1=${bits(k, 5)}`, '010')))
// ---- reductions, and moving elements ---------------------------------------
;['sum', 'and', 'or', 'xor', 'minu', 'min', 'maxu', 'max'].forEach((name, k) => add(`vred${name}.vs`, define('OPMVV', 'vd, vs2, vs1, vm', calculation(k, 'vm', 'vs2', 'vs1', '010'))))
family('vslideup', 0x0e, 'vx vi', false, 'uimm'); family('vslidedown', 0x0f, 'vx vi', false, 'uimm')
family('vslide1up', 0x0e, 'vx', true); family('vslide1down', 0x0f, 'vx', true)
family('vrgather', 0x0c, 'vv vx vi', false, 'uimm'); family('vrgatherei16', 0x0e, 'vv')
add('vcompress.vm', define('OPMVV', 'vd, vs2, vs1', calculation(0x17, 'vm=1', 'vs2', 'vs1', '010')))

// ---- floating point --------------------------------------------------------
/** With vf and wf, the last operand is a floating-point register. The third part of the list tells whether the factors are named first, as for vmacc. */
function real(name: string, f6: number, kinds = 'vv vf', first = false): void {
  for (const kind of kinds.split(' ')) {
    const operand = kind[1] === 'f' ? 'frs1' : 'vs1', f3 = kind[1] === 'f' ? '101' : '001'
    add(`${name}.${kind}`, define(TYPES[f3], first ? `vd, ${operand}, vs2, vm` : `vd, vs2, ${operand}, vm`, calculation(f6, 'vm', 'vs2', operand, f3)))
  }
}
real('vfadd', 0x00); real('vfsub', 0x02); real('vfrsub', 0x27, 'vf'); real('vfmul', 0x24); real('vfdiv', 0x20); real('vfrdiv', 0x21, 'vf')
real('vfmin', 0x04); real('vfmax', 0x06); real('vfsgnj', 0x08); real('vfsgnjn', 0x09); real('vfsgnjx', 0x0a)
;['vfmadd', 'vfnmadd', 'vfmsub', 'vfnmsub', 'vfmacc', 'vfnmacc', 'vfmsac', 'vfnmsac'].forEach((name, k) => real(name, 0x28 + k, 'vv vf', true))
real('vmfeq', 0x18); real('vmfle', 0x19); real('vmflt', 0x1b); real('vmfne', 0x1c); real('vmfgt', 0x1d, 'vf'); real('vmfge', 0x1f, 'vf')
real('vfwadd', 0x30); real('vfwsub', 0x32); real('vfwadd', 0x34, 'wv wf'); real('vfwsub', 0x36, 'wv wf'); real('vfwmul', 0x38)
;['vfwmacc', 'vfwnmacc', 'vfwmsac', 'vfwnmsac'].forEach((name, k) => real(name, 0x3c + k, 'vv vf', true))
for (const [name, f6] of [['vfredusum', 0x01], ['vfredosum', 0x03], ['vfredmin', 0x05], ['vfredmax', 0x07], ['vfwredusum', 0x31], ['vfwredosum', 0x33]] as const) add(`${name}.vs`, define('OPFVV', 'vd, vs2, vs1, vm', calculation(f6, 'vm', 'vs2', 'vs1', '001')))
for (const [name, k] of [['vfsqrt.v', 0], ['vfrsqrt7.v', 4], ['vfrec7.v', 5], ['vfclass.v', 16]] as const) add(name, define('OPFVV', 'vd, vs2, vm', calculation(0x13, 'vm', 'vs2', `vs1=${bits(k, 5)}`, '001')))
// The names tell what the result is, and then the source: xu and x are integers without and with a sign.
for (const [size, first, end] of [['', 0, 'v'], ['w', 8, 'v'], ['n', 16, 'w']] as const) for (const [k, what] of ['xu.f', 'x.f', 'f.xu', 'f.x', 'f.f', 'rod.f.f', 'rtz.xu.f', 'rtz.x.f'].entries()) {
  if ((what === 'f.f' && !size) || (what === 'rod.f.f' && size !== 'n')) continue
  add(`vf${size}cvt.${what}.${end}`, define('OPFVV', 'vd, vs2, vm', calculation(0x12, 'vm', 'vs2', `vs1=${bits(first + k, 5)}`, '001')))
}
add('vfmerge.vfm', define('OPFVF', 'vd, vs2, frs1, v0', calculation(0x17, 'vm=0', 'vs2', 'frs1', '101')))
add('vfmv.v.f', define('OPFVF', 'vd, frs1', calculation(0x17, 'vm=1', 'vs2=00000', 'frs1', '101')))
add('vfmv.f.s', define('OPFVV', 'frd, vs2', calculation(0x10, 'vm=1', 'vs2', 'vs1=00000', '001', 'frd')))
add('vfmv.s.f', define('OPFVF', 'vd, frs1', calculation(0x10, 'vm=1', 'vs2=00000', 'frs1', '101')))
real('vfslide1up', 0x0e, 'vf'); real('vfslide1down', 0x0f, 'vf')

export const VECTOR_ISA: ReadonlyMap<string, VectorDefinition> = new Map(LIST)

const byShape = new Map<number, [string, VectorDefinition][]>()
for (const x of LIST) { const k = x[1].opcode | (x[1].f3 << 7); byShape.set(k, [...(byShape.get(k) ?? []), x]) }
/** The instruction with this code. */
export const findVector = (raw: number): [string, VectorDefinition] | undefined => byShape.get((raw & 0x7f) | (((raw >>> 12) & 7) << 7))?.find(([, d]) => ((raw & d.mask) >>> 0) === d.value)

/** The field of an instruction in this simulator that holds an operand. */
export const slotOf = (name: string): 'rd' | 'rs1' | 'rs2' | 'imm' | 'vm' => (/^(vd|vs3|f?rd)$/.test(name) ? 'rd' : /^(f?rs1|vs1|avl)$/.test(name) ? 'rs1' : /^[rv]s2$/.test(name) ? 'rs2' : name === 'vm' ? 'vm' : 'imm')

export interface VectorFields { rd?: number; rs1?: number; rs2?: number; imm?: number; masked?: boolean }
export function encodeVector(d: VectorDefinition, f: VectorFields): number {
  let raw = 0
  for (const { name, width, value } of d.parts) {
    const slot = slotOf(name)
    raw = raw * 2 ** width + (value ?? (slot === 'vm' ? (f.masked ? 0 : 1) : (f[slot] ?? 0) & (2 ** width - 1)))
  }
  return raw
}
export function fieldsOfVector(d: VectorDefinition, raw: number): Required<VectorFields> {
  const f: Required<VectorFields> = { rd: 0, rs1: 0, rs2: 0, imm: 0, masked: false }
  let below = 32
  for (const { name, width, value } of d.parts) {
    below -= width
    if (value !== undefined) continue
    const v = (raw >>> below) & (2 ** width - 1), slot = slotOf(name)
    if (slot === 'vm') f.masked = !v; else f[slot] = name === 'imm' ? (v << 27) >> 27 : v
  }
  return f
}

// ---- the type --------------------------------------------------------------
const LMULS = ['m1', 'm2', 'm4', 'm8', '', 'mf8', 'mf4', 'mf2']
/** vtype as it is written, such as e32, m1, ta, ma. A value that means nothing stays a number. */
export function formatType(v: number): string {
  const lmul = LMULS[v & 7]
  return v > 255 || (v >> 3 & 7) > 3 || !lmul ? String(v) : `e${8 << (v >> 3 & 7)}, ${lmul}, ${v & 64 ? 'ta' : 'tu'}, ${v & 128 ? 'ma' : 'mu'}`
}
/** The number for words such as e32, m1, ta, ma; null if they are none. The width has to be there, and the others may be left out from the end. */
export function parseType(words: readonly string[]): number | null {
  const list = words.map((w) => w.trim().toLowerCase())
  const sew = ['e8', 'e16', 'e32', 'e64'].indexOf(list.shift() ?? '')
  if (sew < 0) return null
  let v = sew << 3
  if (list[0] && LMULS.includes(list[0])) v |= LMULS.indexOf(list.shift()!)
  if (list[0] === 'ta' || list[0] === 'tu') v |= list.shift() === 'ta' ? 64 : 0
  if (list[0] === 'ma' || list[0] === 'mu') v |= list.shift() === 'ma' ? 128 : 0
  return list.length ? null : v
}
