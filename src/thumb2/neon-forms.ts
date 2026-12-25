import type { Field } from '../core/fields'
import { ENTRIES, byName, type Entry } from '../core/neon-table'
import type { Form } from './types'

type Shape = Entry['form']
/** Operands by form. V stands for D or Q; the letter after it names the field. */
const OPERANDS: Record<Shape, string> = {
  3: 'Vd, Vn, Vm', '3r': 'Vd, Vm, Vn', L: 'Qd, Dn, Dm', W: 'Qd, Qn, Dm', N: 'Dd, Qn, Qm', S: 'Vd, Vn, Dm[x]', LS: 'Qd, Dn, Dm[x]',
  2: 'Vd, Vm', '2z': 'Vd, Vm, #0', '2n': 'Dd, Qm', '2l': 'Qd, Dm', '2li': 'Qd, Dm, #n', sr: 'Vd, Vm, #n', sl: 'Vd, Vm, #n', srn: 'Dd, Qm, #n', sll: 'Qd, Dm, #n',
  fx: 'Vd, Vm, #n', ext: 'Vd, Vn, Vm, #n', tbl: 'Dd, {list}, Dm', dup: 'Vd, Dm[x]',
}
const SCALAR = '`Dm` is `d0`-`d7` with 16-bit lanes, `d0`-`d15` with 32-bit lanes'
const LIMITS: Partial<Record<Shape, string>> = {
  S: SCALAR, LS: SCALAR, '2li': 'n is the lane size', sr: 'n is 1 to the lane size', sl: 'n is 0 to the lane size less 1', srn: 'n is 1 to half the lane size', sll: 'n is 1 to the lane size less 1',
  fx: 'n is 1 to 32 fraction bits', ext: 'n is 0 to 7, or 0 to 15 for Q', tbl: 'one to four consecutive D registers',
}
/** Integer, polynomial and float types have separate opcodes. */
const kind = (e: Entry) => (e.type.includes('f') ? 'f' : e.type[0] === 'p' ? 'p' : '')
export const sameForm = (a: Entry, b: Entry): boolean => a.name === b.name && a.form === b.form && kind(a) === kind(b)

/** One syntax form for each opcode of a mnemonic, with the types it takes. */
export function neonForms(name: string): Form[] {
  const all = byName.get(name) ?? []
  return all.filter((e, k) => all.findIndex((x) => sameForm(x, e)) === k).map((e): Form => {
    const types = all.filter((x) => sameForm(x, e)).map((x) => x.type)
    const syntax = e.dOnly ? OPERANDS[e.form].replaceAll('V', 'D') : OPERANDS[e.form]
    const numbers: Record<string, number> = { d: 0, n: 1, m: 2 }
    const sample = syntax.replace('{list}', '{d2-d5}').replace(/\b([VQD])([dnm])\b/g, (_, v: string, f: string) => (v === 'D' ? `d${numbers[f] * (f === 'd' ? 1 : 2)}` : `q${numbers[f]}`)).replace('[x]', '[1]').replace('#n', `#${e.form === '2li' ? e.bits : 1}`)
    const limits = [types.length > 1 ? `type ${types.map((t) => `\`${t}\``).join(', ')}` : '', LIMITS[e.form] ?? ''].filter(Boolean).join('; ')
    return [`${name}${types.length > 1 ? '.type' : e.type && `.${e.type}`} ${syntax}`, `${name}${e.type && `.${e.type}`} ${sample}`, limits]
  })
}

/** The fields of a NEON instruction. */
export function neonFields(raw: number, arm = false): Field[] | null {
  const top = raw >>> 24
  const memory = top === (arm ? 0xf4 : 0xf9)
  const core = top === 0xee
  if (!memory && !core && (arm ? (top & 0xfe) !== 0xf2 : (top & 0xef) !== 0xef)) return null
  // The table uses the ARM-state layout, which has U in bit 24 instead of 28.
  const word = memory || arm ? raw : (0xf2000000 | (raw & 0x10000000) >>> 4 | raw & 0xffffff) >>> 0
  const names: string[] = Array(32).fill('')
  const put = (name: string, high: number, low = high) => { for (let k = low; k <= high; k++) names[k] = name }
  if (core) {
    // Transfers between a core register and one lane, or every lane.
    const every = (raw & 0x900000) === 0x800000
    const read = (raw & 0x100000) !== 0
    if (arm) put('cond', 31, 28)
    put('Rt', 15, 12)
    put(read ? 'Vn' : 'Vd', 19, 16)
    put(read ? 'N' : 'D', 7)
    if (every) { put('B', 22); put('Q', 21); put('E', 5) }
    else {
      put('x', 21)
      if (raw & 0x400000) put('x', 6, 5)
      else if (raw & 0x20) put('x', 6)
      if (read && raw & 0x400020) put('U', 23)
    }
  } else { put('Vd', 15, 12); put('D', 22) }
  if (core) { /* done above */ } else if (memory) {
    put('Rn', 19, 16)
    put('Rm', 3, 0)
    if (!(word & 0x800000)) { put('size', 7, 6); put('align', 5, 4) }
    else if ((word & 0xc00) === 0xc00) { put('size', 7, 6); put('T', 5); put('a', 4) }
    else { put('size', 11, 10); put('index', 7, 4) }
  } else if (((word & 0xfeb80090) >>> 0) === 0xf2800010) {
    put('imm', 24); put('imm', 18, 16); put('imm', 3, 0); put('cmode', 11, 8); put('Q', 6)
  } else {
    const e = ENTRIES.find((x) => ((word & x.mask) >>> 0) === x.value)
    if (!e) return null
    const group = ENTRIES.filter((x) => sameForm(x, e))
    const varies = group.reduce((bits, x) => bits | (x.value ^ e.value), 0)
    const shift = ['sr', 'sl', 'srn', 'sll'].includes(e.form)
    if (!shift) for (let k = 0; k < 24; k++) if (varies & (1 << k)) names[k] = 'op'
    if (varies & 0x1000000) put('U', 24)
    if (shift) { put('imm', 21, 16); if (group.some((x) => x.bits === 64)) put('L', 7) }
    else if (['3', '3r', 'L', 'W', 'N', 'S', 'LS'].includes(e.form)) { if (varies & 0x300000) put('size', 21, 20) }
    else if (['2', '2z', '2n', '2li'].includes(e.form)) { if (varies & 0xc0000) put('size', 19, 18) }
    else if (e.form === '2l' && varies & 0x380000) put('size', 21, 19)
    else if (e.form === 'fx') put('imm', 20, 16)
    else if (e.form === 'dup') put('imm', 19, 16)
    else if (e.form === 'ext') put('imm', 11, 8)
    else if (e.form === 'tbl') put('len', 9, 8)
    put('Vm', 3, 0)
    put('M', 5)
    if (['3', '3r', 'L', 'W', 'N', 'S', 'LS', 'ext', 'tbl'].includes(e.form)) { put('Vn', 19, 16); put('N', 7) }
    if (e.form === 'S') put('Q', 24)
    else if (!e.dOnly && OPERANDS[e.form][0] === 'V') put('Q', 6)
  }
  if (!memory && !core && !arm) { names[28] = names[24]; names[24] = '' }
  const fields: Field[] = []
  for (let k = 31; k >= 0; k--) {
    const bit = String((raw >>> k) & 1)
    const last = fields.at(-1)
    if (last && last.name === names[k] && k !== 15) last.bits += bit
    else fields.push({ name: names[k], bits: bit, high: k })
  }
  return fields
}
