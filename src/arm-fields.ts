import type { Instr } from './core/decoder'
import { COND_NAMES, REG_NAMES } from './core/bits'
import { regList } from './core/disasm'
import { fieldsOf } from './core/fields'

/** Whether the article about an instruction is the NEON one, where a mnemonic has two. */
export const isNeon = (i: Instr) => !!i.neon || i.op === 'vmovlane' || i.op === 'vdupcore'

/** Bits without fields, by halfword. */
const plain = (raw: number, size: 2 | 4) => raw.toString(2).padStart(size * 8, '0').match(/.{16}/g)!.map((bits, k) => ({ name: '', bits, high: size * 8 - 1 - 16 * k }))

/** The bits of an ARM or Thumb instruction, by field and by halfword. */
export function armBits(raw: number, size: 2 | 4, arm: boolean, known = true) {
  const fields = ((known && fieldsOf(raw, size, arm)) || plain(raw, size)).map((f) => ({
    ...f,
    value: parseInt(f.bits, 2),
    kind: !f.name ? 'fixed' : /^(R|V|[DNM]$)/.test(f.name) ? 'reg' : /imm|rot|shift|width|lsb|msb|sat|rot|list|sign|J/.test(f.name) ? 'imm' : 'ctl',
  }))
  return {
    rows: size === 4 ? [fields.filter((f) => f.high >= 16), fields.filter((f) => f.high < 16)] : [fields],
    // Thumb numbers each halfword from 15; ARM numbers the whole word from 31.
    tops: size === 4 ? [arm ? 31 : 15, 15] : [15],
  }
}

/** What the value of a field stands for, or ''. */
export function armMeaning(name: string, value: number, bits: number): string {
  if (/^R[dnmatsD]/.test(name) && (bits === 4 || bits === 3)) return REG_NAMES[value]
  if (name === 'cond') return value === 14 ? 'always' : (COND_NAMES[value] ?? '')
  return name === 'list' && bits >= 8 ? regList(value) : ''
}
