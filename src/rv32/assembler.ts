import type { CoreProgram } from '../arch'
import { AsmError, evaluate, splitOperands, type ExprEnv } from '../core/expr'
import { alignUp, emitData, errorAt, joinCode, parseSource, unknownInstruction, type Diagnostic, type Place, type SourceListing, type SourceStatement } from '../core/source'
import { SHORT } from './compressed'
import { CSRS } from './csr'
import { ROUNDING } from './float'
import { ISA, ORDERED, compress, decode, encode, floatNumber, isPrivileged, isSupervisor, pack, regNumber } from './isa'
import { libcAddress } from './libc'
import { CODE_BASE, CODE_SIZE, RAM_BASE, RAM_SIZE, type Image } from './machine'
import { VECTOR_ISA, parseType, slotOf, vectorNumber } from './vector-isa'

export interface Program extends Image, CoreProgram {}

type Section = 'text' | 'rodata' | 'data' | 'bss'
/** Where .rodata starts after the code: at a multiple of this. */
const ROM_ALIGN = 8
interface Statement extends SourceStatement {
  /** Size only grows between passes, which guarantees that layout converges. */
  size: number
}

const IGNORED = new Set('.global .globl .type .size .file .ident .local .weak .extern .p2alignl'.split(' '))

/** Pseudo-instructions that are one other instruction with its operands rearranged. `$0` is the first operand. */
const ALIASES: Record<string, string> = {
  nop: 'addi zero, zero, 0', mv: 'addi $0, $1, 0', move: 'addi $0, $1, 0', not: 'xori $0, $1, -1', neg: 'sub $0, zero, $1',
  seqz: 'sltiu $0, $1, 1', snez: 'sltu $0, zero, $1', sltz: 'slt $0, $1, zero', sgtz: 'slt $0, zero, $1', sgt: 'slt $0, $2, $1', sgtu: 'sltu $0, $2, $1',
  'zext.b': 'andi $0, $1, 255', ret: 'jalr zero, 0(ra)',
  beqz: 'beq $0, zero, $1', bnez: 'bne $0, zero, $1', blez: 'bge zero, $0, $1', bgez: 'bge $0, zero, $1', bltz: 'blt $0, zero, $1', bgtz: 'blt zero, $0, $1',
  bgt: 'blt $1, $0, $2', ble: 'bge $1, $0, $2', bgtu: 'bltu $1, $0, $2', bleu: 'bgeu $1, $0, $2',
  j: 'jal zero, $0', tail: 'jal zero, $0',
  'fmv.d': 'fsgnj.d $0, $1, $1', 'fneg.d': 'fsgnjn.d $0, $1, $1', 'fabs.d': 'fsgnjx.d $0, $1, $1', 'fgt.d': 'flt.d $0, $2, $1', 'fge.d': 'fle.d $0, $2, $1',
  'fmv.h': 'fsgnj.h $0, $1, $1', 'fneg.h': 'fsgnjn.h $0, $1, $1', 'fabs.h': 'fsgnjx.h $0, $1, $1', 'fgt.h': 'flt.h $0, $2, $1', 'fge.h': 'fle.h $0, $2, $1',
  'fmv.s': 'fsgnj.s $0, $1, $1', 'fneg.s': 'fsgnjn.s $0, $1, $1', 'fabs.s': 'fsgnjx.s $0, $1, $1', 'fgt.s': 'flt.s $0, $2, $1', 'fge.s': 'fle.s $0, $2, $1', 'fmv.x.s': 'fmv.x.w $0, $1', 'fmv.s.x': 'fmv.w.x $0, $1',
  csrr: 'csrrs $0, $1, zero', csrw: 'csrrw zero, $0, $1', csrs: 'csrrs zero, $0, $1', csrc: 'csrrc zero, $0, $1', csrwi: 'csrrwi zero, $0, $1', csrsi: 'csrrsi zero, $0, $1', csrci: 'csrrci zero, $0, $1',
  frcsr: 'csrrs $0, fcsr, zero', frrm: 'csrrs $0, frm, zero', frflags: 'csrrs $0, fflags, zero',
  rdcycle: 'csrrs $0, cycle, zero', rdcycleh: 'csrrs $0, cycleh, zero', rdtime: 'csrrs $0, time, zero', rdtimeh: 'csrrs $0, timeh, zero', rdinstret: 'csrrs $0, instret, zero', rdinstreth: 'csrrs $0, instreth, zero',
  'vneg.v': 'vrsub.vx $0, $1, zero', 'vnot.v': 'vxor.vi $0, $1, -1', 'vl1r.v': 'vl1re8.v $0, $1', 'vl2r.v': 'vl2re8.v $0, $1', 'vl4r.v': 'vl4re8.v $0, $1', 'vl8r.v': 'vl8re8.v $0, $1',
  'vwcvt.x.x.v': 'vwadd.vx $0, $1, zero', 'vwcvtu.x.x.v': 'vwaddu.vx $0, $1, zero', 'vncvt.x.x.w': 'vnsrl.wx $0, $1, zero',
  'vfneg.v': 'vfsgnjn.vv $0, $1, $1', 'vfabs.v': 'vfsgnjx.vv $0, $1, $1', 'vmfgt.vv': 'vmflt.vv $0, $2, $1', 'vmfge.vv': 'vmfle.vv $0, $2, $1',
  'vmmv.m': 'vmand.mm $0, $1, $1', 'vmnot.m': 'vmnand.mm $0, $1, $1', 'vmclr.m': 'vmxor.mm $0, $0, $0', 'vmset.m': 'vmxnor.mm $0, $0, $0',
  'vmsgt.vv': 'vmslt.vv $0, $2, $1', 'vmsgtu.vv': 'vmsltu.vv $0, $2, $1', 'vmsge.vv': 'vmsle.vv $0, $2, $1', 'vmsgeu.vv': 'vmsleu.vv $0, $2, $1',
}
/** Compressed instructions are their long form with a smaller encoding. */
for (const [name, { long }] of Object.entries(SHORT)) ALIASES[name] = long.includes(' ') ? long : `${long} `
/** Written with a constant, these mean their immediate form. */
const WITH_CONSTANT: Record<string, string> = { add: 'addi', and: 'andi', or: 'ori', xor: 'xori', slt: 'slti', sltu: 'sltiu', sll: 'slli', srl: 'srli', sra: 'srai', ror: 'rori', bset: 'bseti', bclr: 'bclri', binv: 'binvi', bext: 'bexti' }
/** Two shifts each, or one instruction if the program turns on Zbb. */
const EXTEND: Record<string, [string, number]> = { 'sext.b': ['srai', 24], 'sext.h': ['srai', 16], 'zext.h': ['srli', 16] }
/** These also give the old value if they have two operands. */
const SWAP: Record<string, [op: string, csr: string]> = { fscsr: ['csrrw', 'fcsr'], fsrm: ['csrrw', 'frm'], fsflags: ['csrrw', 'fflags'], fsrmi: ['csrrwi', 'frm'], fsflagsi: ['csrrwi', 'fflags'] }
/** Comparisons with a constant that are written with the constant before it, and what those without a sign become for 0. */
const BELOW: Record<string, [op: string, zero?: string]> = { 'vmslt.vi': ['vmsle.vi'], 'vmsltu.vi': ['vmsleu.vi', 'vmsne.vv'], 'vmsge.vi': ['vmsgt.vi'], 'vmsgeu.vi': ['vmsgtu.vi', 'vmseq.vv'] }
const OTHER = [...Object.keys(SWAP), ...Object.keys(BELOW), 'vmsge.vx', 'vmsgeu.vx', 'li', 'la', 'lla', 'call', 'jr', 'unimp']

/** Every name that can start an instruction. */
export const MNEMONICS = new Set([...ISA.keys(), ...ORDERED.keys(), ...Object.keys(ALIASES), ...Object.keys(EXTEND), ...OTHER])

const ALIAS_COUNT = new Map(Object.entries(ALIASES).map(([name, to]) => [name, Math.max(-1, ...[...to.matchAll(/\$(\d)/g)].map((m) => +m[1])) + 1]))
const hasZbb = (arch: string) => /zbb|_b(?![a-z])/i.test(arch)
/** The letter c among those of the base, or an extension of its own. */
const hasC = (arch: string) => /^"?rv32[^_]*c|_c(\d|_|"|$)|_zc[ab]/i.test(arch)
const hasZcb = (arch: string) => /_zcb/i.test(arch)
const HI = (v: number) => (v + 0x800) & 0xfffff000
const LOW = (v: number) => (v << 20) >> 20
/** Constants up to 0xffffffff stand for the negative number with the same bits. */
const signed = (v: number) => (v > 0x7fffffff && v <= 0xffffffff ? v - 2 ** 32 : v)

export const startsComment = (line: string, at: number) => line[at] === '#'

/** `short` assembles the program for a CPU with or without the C extension, whatever it says itself. Without it, compressed instructions become their long forms. */
export function assemble(source: string, short?: boolean, library = true): { program: Program | null; errors: Diagnostic[] } {
  const errors: Diagnostic[] = []
  const statements: Statement[] = parseSource(source, errors, startsComment, {}).map((st) => ({ ...st, size: 0 }))
  const equs = new Map<string, { expr: string; st: Statement }>()
  const defined = new Map<string, number>()

  for (const st of statements) {
    for (const l of st.labels) {
      if (/^\d+$/.test(l)) continue
      if (defined.has(l)) errors.push(errorAt(st, `Label "${l}" is already defined on line ${defined.get(l)}`))
      else defined.set(l, st.line)
      if (regNumber(l) >= 0) errors.push(errorAt(st, `"${l}" is a register name and cannot be a label`))
    }
    if (st.op === '.equ' || st.op === '.set' || st.op === '.equiv') {
      const [name, ...expr] = splitOperands(st.args)
      if (!name || !expr.length) errors.push(errorAt(st, `${st.op} needs a name and a value`))
      else equs.set(name, { expr: expr.join(','), st })
    }
    if (st.op && st.op[0] !== '.' && !MNEMONICS.has(st.op)) errors.push(errorAt(st, st.op === '//' ? 'Comments start with #' : unknownInstruction(st.op, MNEMONICS)))
  }
  if (errors.length) return { program: null, errors }

  /** The functions of the C library that the program uses. */
  const imported = new Map<string, number>()
  const libraryFunction = (name: string): number | undefined => {
    const address = library && !defined.has(name) ? libcAddress(name) : undefined
    if (address !== undefined) imported.set(name, address)
    return address
  }

  let symbols = new Map<string, number>()
  let locals = new Map<string, number[]>()
  /** Where each constant is defined, since . and labels such as 1b in its expression mean that place. */
  let places = new Map<string, Place>()
  /** What each auipc with %pcrel_hi points to, for the %pcrel_lo that belongs to it. */
  let anchors = new Map<number, number>()

  const run = (final: boolean) => {
    let changed = false
    const newSymbols = new Map<string, number>()
    const newLocals = new Map<string, number[]>()
    const newPlaces = new Map<string, Place>()
    const newAnchors = new Map<number, number>()
    const bytes: Record<Section, number[]> = { text: [], rodata: [], data: [], bss: [] }
    // .rodata follows the code and .bss follows .data, so their bases come from the previous pass.
    const bases: Record<Section, number> = { text: CODE_BASE, rodata: symbols.get('\0rodata') ?? CODE_BASE, data: RAM_BASE, bss: symbols.get('\0bss') ?? RAM_BASE }
    const listing: SourceListing[] = []
    const lineOf = new Map<number, number>()
    let section: Section = 'text'
    let zbb = false
    let zcb = false
    let rvc = short === true
    /** Whether instructions may now be at any even address. */
    let halves = false
    let privileged = false
    let supervisor = false
    const archStack: [zbb: boolean, zcb: boolean, rvc: boolean][] = []

    const here = () => bases[section] + bytes[section].length
    const place = (): Place => ({ at: here(), before: newLocals })
    const resolve = (name: string, seen: Set<string>, from: Place): number | undefined => {
      const lm = /^(\d+)([bf])$/.exec(name)
      if (lm) {
        const k = (from.before.get(lm[1])?.length ?? 0) - (lm[2] === 'b' ? 1 : 0)
        const v = newLocals.get(lm[1])?.[k] ?? locals.get(lm[1])?.[k]
        // Unknown on early passes only: anything nearby will do until layout settles.
        return v ?? (final ? undefined : here() + 4)
      }
      const equ = equs.get(name)
      if (equ !== undefined) {
        if (seen.has(name)) throw new AsmError(`"${name}" is defined in terms of itself`)
        const inner = new Set(seen).add(name)
        const defined = newPlaces.get(name) ?? places.get(name) ?? from
        return evaluate(equ.expr, { here: defined.at, lookup: (n) => resolve(n, inner, defined) })
      }
      return symbols.get(name) ?? (!final && defined.has(name) ? here() + 4 : libraryFunction(name))
    }
    const env = (): ExprEnv => ({ here: here(), lookup: (n) => resolve(n, new Set(), place()) })
    const emit = (value: number, size: number) => { for (let k = 0; k < size; k++) bytes[section].push(Math.floor(value / 2 ** (8 * k)) & 0xff) }
    const align = (n: number, fill?: number) => {
      if (!Number.isInteger(n) || n < 1 || n > 4096 || n & (n - 1)) throw new AsmError('Alignment must be a power of two up to 4096')
      while (here() % n) {
        // Pad code with nops, as GNU as does, so that falling through is harmless.
        if (section === 'text' && fill === undefined && halves && here() % 4 === 2) {
          listing.push({ address: here(), size: 2, line: 0, kind: 'code' })
          emit(1, 2)
        } else if (section === 'text' && fill === undefined && here() % 4 === 0) {
          listing.push({ address: here(), size: 4, line: 0, kind: 'code' })
          emit(0x13, 4)
        } else emit(fill ?? 0, 1)
      }
    }

    const directive = (st: Statement): void => {
      const args = splitOperands(st.args)
      const num = (k: number, dflt: number) => (args[k] ? evaluate(args[k], env()) : dflt)
      if (emitData(st.op, st.args, emit, env, CODE_SIZE)) return
      switch (st.op) {
        case '.text': section = 'text'; return
        case '.rodata': section = 'rodata'; return
        case '.data': section = 'data'; return
        case '.bss': section = 'bss'; return
        case '.section': {
          const name = args[0]?.replace(/"/g, '') ?? ''
          if (/^\.(text|init)/.test(name)) section = 'text'
          else if (/^\.rodata/.test(name)) section = 'rodata'
          else if (/^\.s?data/.test(name)) section = 'data'
          else if (/^\.s?bss/.test(name)) section = 'bss'
          else throw new AsmError(`Unknown section "${name}" (use .text, .rodata, .data or .bss)`)
          return
        }
        case '.equ': case '.set': case '.equiv': if (equs.get(args[0])?.st === st) newPlaces.set(args[0], { at: here(), before: new Map(newLocals) }); return
        case '.align': case '.p2align': align(2 ** num(0, 2), args[1] ? num(1, 0) : undefined); return
        case '.balign': align(num(0, 1), args[1] ? num(1, 0) : undefined); return
        // Every extension is always there. This only decides about names that have another meaning without Zbb, as in GNU as.
        case '.option':
          if (args[0] === 'push') archStack.push([zbb, zcb, rvc])
          else if (args[0] === 'pop') {
            if (!archStack.length) throw new AsmError('.option pop has no .option push before it')
            ;[zbb, zcb, rvc] = archStack.pop()!
          } else if (args[0] === 'rvc' || args[0] === 'norvc') rvc = args[0] === 'rvc'
          else if (args[0] === 'arch') for (const a of args.slice(1)) {
            zbb = /^\+(zbb|b)$/i.test(a) || (/^rv/i.test(a) ? hasZbb(a) : !/^-(zbb|b)$/i.test(a) && zbb)
            zcb = /^\+zcb$/i.test(a) || (/^rv/i.test(a) ? hasZcb(a) : !/^-zcb$/i.test(a) && zcb)
            // Zcb needs the others, so they stay as long as it does.
            rvc = /^\+(c|zc[ab])$/i.test(a) || (/^rv/i.test(a) ? hasC(a) : (zcb || !/^-(c|zca)$/i.test(a)) && rvc)
          }
          return
        case '.attribute': if (/^(arch|5)$/i.test(args[0] ?? '')) { zbb = hasZbb(args[1] ?? ''); zcb = hasZcb(args[1] ?? ''); rvc = hasC(args[1] ?? '') } return
        default: if (!IGNORED.has(st.op)) throw new AsmError(`Unknown directive "${st.op}"`)
      }
    }

    /** Whether the instruction now being assembled may be compressed. Addresses cannot be: the linker fills them in later. */
    let shrink = false
    /** The machine code of a statement. Values with lowest bits other than 11 have 16 bits. */
    const encoded = (op: string, args: string[], size: number): number[] => {
      const explicit = SHORT[op]
      shrink = short !== false && (rvc || explicit !== undefined)
      if (op === 'c.nop' && args.length === 1) {
        const v = evaluate(args[0], env())
        if (!v || v < -32 || v > 31) throw new AsmError('c.nop takes no operand, or -32 to 31 but not 0')
        const word = encode('addi', { imm: v })
        return [short === false ? word : pack(op, word)!]
      }
      // c.sext.b and so on are one instruction, whatever sext.b is.
      const outside = zbb
      zbb ||= explicit !== undefined
      let long: number[]
      try { long = instruction(op, args, size) } finally { zbb = outside }
      if (explicit) {
        const refuse = () => new AsmError(`${op} cannot do this. It takes: ${`${op} ${explicit.syntax}`.trim()}${explicit.limits ? `, with ${explicit.limits.replaceAll('`', '')}` : ''}`)
        // Jumps that are too far away become longer.
        if (explicit.syntax.includes('label')) { if (args.length === 2 && !/^x?\d*$/.test(args[0]) && (regNumber(args[0]) < 8 || regNumber(args[0]) > 15)) throw refuse() }
        else {
          const fits = long.length === 1 ? pack(op, long[0]) : null
          if (fits === null || (explicit.syntax.includes('shamt') && /^0+$/.test(String(evaluate(args[1], env()))))) throw refuse()
          return [short === false ? long[0] : fits]
        }
      }
      if (!shrink) return long
      // GNU as compresses these only in the way they are usually written.
      if (op === 'li' && regNumber(args[0]) === 0) return long
      if ((op === 'mv' || op === 'move') && regNumber(args[1]) === 0) return long
      if (op === 'jal' && args.length > 1) return long
      if ((op === 'jalr' || op === 'jr') && (args.length > 1 || regNumber(args[0]) < 0)) return long
      if (['beq', 'bne'].includes(op) && regNumber(args[1]) !== 0) return long
      if (zcb && op === 'not') { const w = pack('c.not', long[0]); if (w !== null) return [w] }
      const words = long.map((w) => (w & 3) === 3 ? compress(w, zcb) ?? w : w)
      return bytesOf(words) < size ? long : words
    }
    const bytesOf = (words: number[]) => words.reduce((n, w) => n + ((w & 3) === 3 ? 4 : 2), 0)
    const instruction = (op: string, args: string[], size: number): number[] => {
      const pc = here()
      const count = (n: number, form: string) => { if (args.length !== n || args.some((a) => !a)) throw new AsmError(`${op} needs ${n ? `${n} operand${n > 1 ? 's' : ''}` : 'no operands'}: ${`${op} ${form}`.trim()}`) }
      const reg = (k: number): number => {
        const n = regNumber(args[k])
        if (n < 0 && floatNumber(args[k]) >= 0) throw new AsmError(`${op} needs an integer register such as a0 here, not the floating-point register ${args[k]}`)
        if (n < 0) throw new AsmError(/^\(?-?\d/.test(args[k]) ? `${op} needs a register here, not the constant ${args[k]}` : `"${args[k]}" is not a register`)
        return n
      }
      const floatReg = (k: number): number => {
        const n = floatNumber(args[k])
        if (n < 0) throw new AsmError(`${op} needs a floating-point register such as fa0 here, not ${args[k]}`)
        return n
      }
      /** The register of an operand, for a field of the instruction: d, 1 or 2. */
      const either = (k: number, field: string) => (ISA.get(op)?.floats?.includes(field) ? floatReg(k) : reg(k))
      const value = (text: string) => evaluate(text, env())
      /** A 12-bit constant, or a %lo part of an address. */
      const imm12 = (text: string): number => {
        const part = /^%(lo|pcrel_lo)\s*\((.*)\)$/.exec(text)
        if (part) shrink = false
        if (part?.[1] === 'lo') return LOW(value(part[2]))
        if (part) {
          const at = value(part[2])
          const target = newAnchors.get(at) ?? anchors.get(at)
          if (target === undefined && final) throw new AsmError('%pcrel_lo needs the label of an auipc with %pcrel_hi')
          return LOW((target ?? at) - at)
        }
        const v = signed(value(text))
        if (v < -2048 || v > 2047) throw new AsmError(`${v} does not fit: ${op} takes -2048 to 2047. Put larger constants in a register with li`)
        return v
      }
      const upper = (text: string): number => {
        const part = /^%(hi|pcrel_hi)\s*\((.*)\)$/.exec(text)
        if (part?.[1] === 'hi') return HI(value(part[2]))
        if (part) {
          const target = value(part[2])
          newAnchors.set(pc, target)
          return HI(target - pc)
        }
        const v = value(text)
        if (v < 0 || v > 0xfffff) throw new AsmError(`${op} takes 0 to 0xfffff, the upper 20 bits`)
        return v << 12
      }
      /** `offset(register)`; null when the operand has another form. */
      const memory = (text: string): { rs1: number; imm: number } | null => {
        const m = /^(.*)\(\s*([\w]+)\s*\)$/s.exec(text)
        if (!m || regNumber(m[2]) < 0) return null
        return { rs1: regNumber(m[2]), imm: m[1].trim() ? imm12(m[1].trim()) : 0 }
      }
      const target = (text: string, reach: number): number => {
        if (regNumber(text) >= 0) throw new AsmError(`${op} needs a label, not a register${op === 'j' || op === 'jal' || op === 'call' ? '. To jump to an address in a register, use jr or jalr' : ''}`)
        const offset = value(text) - pc
        if (offset & (halves || shrink ? 1 : 3) && final) throw new AsmError(`The target 0x${(pc + offset).toString(16)} is not a multiple of ${halves || shrink ? 2 : 4}`)
        if (Math.abs(offset) >= reach && final) throw new AsmError('The target is too far away')
        return offset
      }
      const vector = (op: string, args: string[]): number => {
        const { operands } = VECTOR_ISA.get(op)!, f: Parameters<typeof encode>[1] = {}
        const masks = operands.at(-1) === 'vm', typed = operands.includes('vtypei'), n = operands.length - (masks ? 1 : 0)
        const form = operands.join(', ').replace(', vm', '[, v0.t]').replace('vtypei', 'e32, m1, ta, ma').replace(/u?imm/, 'constant').replace('avl', 'count')
        const last = args[n]?.trim().toLowerCase()
        if (masks && args.length === n + 1 && last !== 'v0.t') throw new AsmError(`"${args[n]}" is not a mask. The only one is v0.t: ${op} ${form}`)
        if (!(typed ? args.length >= n && args.every((a) => a) : masks && args.length === n + 1)) count(n, form)
        f.masked = masks && args.length === n + 1
        operands.slice(0, n).forEach((name, k) => {
          if (name === 'v0') { if (vectorNumber(args[k]) !== 0) throw new AsmError(`${op} takes its mask from v0 only: ${op} ${form}`); return }
          const text = args[k], slot = slotOf(name.replace(/[()]/g, '')) as 'rd' | 'rs1' | 'rs2' | 'imm'
          if (name[0] === 'v' && name !== 'vtypei') {
            f[slot] = vectorNumber(text)
            const other = operands.length > 2 && regNumber(text) >= 0 && op.endsWith('.vv') && VECTOR_ISA.has(op.replace('.vv', '.vx')) && k === n - 1 ? `. To use an integer register, write ${op.replace('.vv', '.vx')}` : ''
            if (f[slot]! < 0) throw new AsmError(`${op} needs a vector register, v0 to v31, here and not ${text}${other}`)
          } else if (name === '(rs1)') {
            const m = /^(.*)\(\s*(\w+)\s*\)$/s.exec(text)
            if (regNumber(text) >= 0) throw new AsmError(`Put the address register in parentheses: ${op} ${args.map((a, j) => (j === k ? `(${a})` : a)).join(', ')}`)
            if (!m || regNumber(m[2]) < 0) throw new AsmError(`${op} needs an address in a register, such as (a1). To use a label, load its address with la first`)
            if (m[1].trim() && value(m[1].trim())) throw new AsmError(`${op} takes no offset. Add it to the register first`)
            f.rs1 = regNumber(m[2])
          } else if (name[0] === 'f') {
            if (vectorNumber(text) >= 0 || regNumber(text) >= 0) throw new AsmError(`${op} needs a floating-point register such as fa0 here, not ${text}`)
            f[slot] = floatReg(k)
          } else if (name[0] === 'r') {
            if (vectorNumber(text) >= 0) throw new AsmError(`${op} needs an integer register such as a0 here, not ${text}${op.endsWith('.vx') && n === 3 && VECTOR_ISA.has(op.replace('.vx', '.vv')) ? `. For vectors only, write ${op.replace('.vx', '.vv')}` : ''}`)
            f[slot] = reg(k)
          } else if (name === 'vtypei') {
            const words = args.slice(k), most = op === 'vsetvli' ? 2047 : 1023
            const v = parseType(words) ?? (words.length === 1 && !/^e\d+$/i.test(words[0]) ? value(words[0]) : -1)
            if (v < 0 || v > most) throw new AsmError(`"${words.join(', ')}" is not a type of vectors. It has a width e8, e16, e32 or e64, then a group m1, m2, m4, m8, mf2, mf4 or mf8, then ta or tu, then ma or mu, such as e32, m1, ta, ma`)
            f.imm = v
          } else {
            if (regNumber(text) >= 0 || vectorNumber(text) >= 0) throw new AsmError(`${op} takes a constant here, not the register ${text}`)
            const v = signed(value(text)), [low, high] = name === 'imm' ? [-16, 15] : [0, 31]
            if (v < low || v > high) throw new AsmError(`${v} does not fit: ${op} takes ${low} to ${high}. Put ${name === 'imm' ? 'larger constants' : 'it'} in a register`)
            f[slot] = v
          }
        })
        return encode(op, f)
      }
      const jal = (rd: number, text: string) => [encode('jal', { rd, imm: target(text, 2 ** 20) })]

      if (op in BELOW) {
        const [name, zero] = BELOW[op]
        if (args.length !== 4) count(3, 'vd, vs2, constant[, v0.t]')
        if (regNumber(args[2]) >= 0 || vectorNumber(args[2]) >= 0) throw new AsmError(`${op} takes a constant here, not the register ${args[2]}`)
        const v = signed(value(args[2])), rest = args.slice(3)
        if (v < -15 || v > 16) throw new AsmError(`${v} does not fit: ${op} takes -15 to 16. Put larger constants in a register`)
        return zero && !v ? instruction(zero, [args[0], args[1], args[1], ...rest], size) : instruction(name, [args[0], args[1], String(v - 1), ...rest], size)
      }
      if (op === 'vmsge.vx' || op === 'vmsgeu.vx') {
        // There is no such instruction: compare the other way, and invert.
        const one = (name: string, list: string[]) => instruction(name, list, size)[0]
        const less = op.replace('ge', 'lt'), [vd, vs, rs, masked, spare] = args
        if (args.length < 4 || args.length > 5) count(3, 'vd, vs2, rs1[, v0.t[, spare]]')
        if (masked === undefined) return [one(less, [vd, vs, rs]), one('vmnand.mm', [vd, vd, vd])]
        if (spare === undefined) {
          if (vectorNumber(vd) === 0) throw new AsmError(`${op} needs a spare register if the result goes to v0: ${op} v0, ${vs}, ${rs}, v0.t, v1`)
          return [one(less, args), one('vmxor.mm', [vd, vd, 'v0'])]
        }
        if (vectorNumber(spare) === 0) throw new AsmError(`The spare register of ${op} cannot be v0, which holds the mask`)
        if (masked.toLowerCase() !== 'v0.t') throw new AsmError(`"${masked}" is not a mask. The only one is v0.t`)
        const first = [one(less, [spare, vs, rs]), one('vmandn.mm', vectorNumber(vd) ? [spare, 'v0', spare] : [vd, vd, spare])]
        return vectorNumber(vd) ? [...first, one('vmandn.mm', [vd, vd, 'v0']), one('vmor.mm', [vd, spare, vd])] : first
      }
      if (op in ALIASES) {
        const n = ALIAS_COUNT.get(op)!
        // These may also have a mask at the end.
        const mask = /^v(neg|not)\.v$|^vf(neg|abs)\.v$|^v[wn]cvt|^vm[sf]g.*\.vv$/.test(op) && args.length === n + 1 ? args.slice(n) : []
        if (!mask.length) count(n, (op.startsWith('vl') ? 'vd, (rs1)' : op.startsWith('v') ? ['', 'vd', 'vd, vs', 'vd, vs2, vs1[, v0.t]'][n] : SHORT[op]?.syntax) ?? ['', 'label', 'rd, rs', 'rd, rs1, rs2'][n].replace(/^rd, rs$/, op[0] === 'b' ? 'rs, label' : 'rd, rs').replace(/^rd, rs1, rs2$/, op[0] === 'b' ? 'rs1, rs2, label' : 'rd, rs1, rs2'))
        const [, name, operands] = /^(\S+) (.*)$/.exec(ALIASES[op])!
        return instruction(name, !operands ? [] : [...operands.split(', ').map((a) => a.replace(/\$(\d)/, (_, k) => args[+k])), ...mask], size)
      }
      if (op in EXTEND && !zbb) {
        count(2, 'rd, rs')
        const [right, imm] = EXTEND[op]
        return [encode('slli', { rd: reg(0), rs1: reg(1), imm }), encode(right, { rd: reg(0), rs1: reg(0), imm })]
      }
      if (op in SWAP) {
        if (args.length !== 2) count(1, `rd, ${op.endsWith('i') ? 'constant' : 'rs'}`)
        const [to, csr] = SWAP[op]
        if (!op.endsWith('i')) reg(args.length - 1)
        return instruction(to, [args.length === 2 ? args[0] : 'zero', csr, args.at(-1)!], size)
      }
      switch (op) {
        case 'li': {
          count(2, 'rd, constant')
          if (defined.has(args[1])) throw new AsmError(`"${args[1]}" is a label. Use la to get its address`)
          const v = value(args[1])
          if (v < -0x80000000 || v > 0xffffffff) throw new AsmError(`${v} does not fit in 32 bits`)
          const rd = reg(0)
          const low = LOW(v)
          if (size <= 4 && low === (v | 0)) return [encode('addi', { rd, imm: low })]
          const lui = encode('lui', { rd, imm: HI(v) })
          return low || size > 4 ? [lui, encode('addi', { rd, rs1: rd, imm: low })] : [lui]
        }
        case 'la': case 'lla': {
          count(2, 'rd, label')
          shrink = false
          const rd = reg(0)
          const offset = value(args[1]) - pc
          return [encode('auipc', { rd, imm: HI(offset) }), encode('addi', { rd, rs1: rd, imm: LOW(offset) })]
        }
        case 'call': count(1, 'label'); return jal(1, args[0])
        case 'jal':
          if (args.length === 1) return jal(1, args[0])
          count(2, 'rd, label')
          return jal(reg(0), args[1])
        case 'jr': case 'jalr': {
          const all = op === 'jr' ? ['zero', ...args] : args.length === 1 ? ['ra', ...args] : args
          const form = op === 'jr' ? 'rs' : 'rd, offset(rs)'
          if (all.length < 2 || all.length > 3 || all.some((a) => !a)) throw new AsmError(`${op} needs a register that holds the address: ${op} ${form}`)
          const rd = regNumber(all[0])
          if (rd < 0) throw new AsmError(`"${all[0]}" is not a register`)
          const m = all.length === 2 ? memory(all[1]) : null
          if (m) return [encode('jalr', { rd, ...m })]
          const rs1 = regNumber(all[1])
          if (rs1 < 0) throw new AsmError(`"${all[1]}" is not a register${defined.has(all[1]) ? `. To go to a label, use ${op === 'jr' ? 'j' : 'jal or call'}` : ''}`)
          return [encode('jalr', { rd, rs1, imm: all[2] ? imm12(all[2]) : 0 })]
        }
        case 'unimp': count(0, ''); return [shrink ? 0 : 0xc0001073]
        case 'ecall': case 'ebreak': case 'mret': case 'sret': case 'wfi': case 'fence.i': count(0, ''); return [encode(op, {})]
        case 'sfence.vma':
          if (args.length > 1) count(2, 'address, number of the address space')
          return [encode(op, { rs1: args.length ? reg(0) : 0, rs2: args.length > 1 ? reg(1) : 0 })]
        case 'fence': {
          if (!args.length) return [encode(op, { imm: 0xff })]
          count(2, 'before, after')
          const set = (a: string) => {
            if (!/^i?o?r?w?$/.test(a)) throw new AsmError(`"${a}" is not a set for fence: use the letters i, o, r and w in this order`)
            return [...'iorw'].reduce((n, c, k) => n | (a.includes(c) ? 8 >> k : 0), 0)
          }
          return [encode(op, { imm: (set(args[0]) << 4) | set(args[1]) })]
        }
      }

      const [base, order] = ORDERED.get(op) ?? [op, 0]
      const { format, floats } = ISA.get(base)!
      switch (format) {
        case 'vector': return [vector(op, args)]
        case 'round': case 'roundUnary': case 'R4': {
          const n = { round: 3, roundUnary: 2, R4: 4 }[format]
          let rm = 7
          if (args.length === n + 1) {
            const mode = args[n].toLowerCase()
            rm = mode === 'dyn' ? 7 : ROUNDING.indexOf(mode)
            if (rm < 0) throw new AsmError(`"${args[n]}" is not a rounding mode. They are ${ROUNDING.join(', ')} and dyn`)
          } else count(n, `${floats!.includes('d') ? 'frd' : 'rd'}, ${n === 2 ? (floats!.includes('1') ? 'frs1' : 'rs1') : n === 3 ? 'frs1, frs2' : 'frs1, frs2, frs3'}`)
          return [encode(op, { rd: either(0, 'd'), rs1: either(1, '1'), rs2: n > 2 ? floatReg(2) : 0, rs3: n > 3 ? floatReg(3) : 0, rm })]
        }
        case 'amo': case 'reserve': {
          const n = format === 'amo' ? 3 : 2
          count(n, format === 'amo' ? 'rd, rs2, (rs1)' : 'rd, (rs1)')
          const last = args[n - 1]
          if (regNumber(last) >= 0) throw new AsmError(`Put the address register in parentheses: ${op} ${[...args.slice(0, -1), `(${last})`].join(', ')}`)
          const m = /^(.*)\(\s*(\w+)\s*\)$/s.exec(last)
          if (!m || regNumber(m[2]) < 0) throw new AsmError(`${op} needs an address in a register, such as (a1). To use a label, load its address with la first`)
          if (m[1].trim() && value(m[1].trim())) throw new AsmError(`${op} takes no offset. Add it to the register first`)
          return [encode(base, { rd: reg(0), rs1: regNumber(m[2]), rs2: n === 3 ? reg(1) : 0, order })]
        }
        case 'csr': case 'csrImm': {
          count(3, `rd, csr, ${format === 'csr' ? 'rs1' : 'constant'}`)
          if (format === 'csr' && regNumber(args[2]) < 0) return instruction(`${op}i`, args, size)
          const csr = CSRS[args[1].toLowerCase()] ?? (/^[a-z]\w*$/i.test(args[1]) && !equs.has(args[1]) ? -1 : value(args[1]))
          if (csr < 0 || csr > 4095) throw new AsmError(`"${args[1]}" is not a control and status register that the simulator has. It has ${Object.keys(CSRS).filter((n) => !/\d$/.test(n)).join(', ')}, pmpcfg0 to pmpcfg3 and pmpaddr0 to pmpaddr15`)
          const v = format === 'csr' ? reg(2) : value(args[2])
          if (v < 0 || v > 31) throw new AsmError(`${op} takes 0 to 31. Put larger constants in a register`)
          return [encode(op, { rd: reg(0), rs1: v, imm: csr })]
        }
        case 'R': {
          count(3, 'rd, rs1, rs2')
          if (!floats && regNumber(args[2]) < 0) {
            if (op in WITH_CONSTANT) return instruction(WITH_CONSTANT[op], args, size)
            if (/^\(?[-\d']/.test(args[2])) throw new AsmError(op === 'sub' ? 'sub takes registers only. To subtract a constant, add a negative one with addi' : `${op} takes registers only. Put the constant in a register with li`)
          }
          return [encode(op, { rd: either(0, 'd'), rs1: either(1, '1'), rs2: either(2, '2') })]
        }
        case 'I':
          count(3, 'rd, rs1, constant')
          if (regNumber(args[2]) >= 0) throw new AsmError(`${op} takes a constant. To use two registers, write ${op.replace('i', '')}`)
          return [encode(op, { rd: reg(0), rs1: reg(1), imm: imm12(args[2]) })]
        case 'unary': count(2, 'rd, rs'); return [encode(op, { rd: either(0, 'd'), rs1: either(1, '1') })]
        case 'shift': {
          const bit = /^b/.test(op)
          count(3, `rd, rs1, ${bit ? 'bit' : 'distance'}`)
          if (regNumber(args[2]) >= 0) throw new AsmError(`${op} takes a constant. To use two registers, write ${op.slice(0, -1)}`)
          const imm = value(args[2])
          if (imm < 0 || imm > 31) throw new AsmError(`${bit ? 'Bit numbers' : 'Shift distances'} go from 0 to 31`)
          return [encode(op, { rd: reg(0), rs1: reg(1), imm })]
        }
        case 'load': case 'S': {
          const load = format === 'load'
          if ((!load || floats) && args.length === 3) {
            // A store to a label needs a register to build the address in.
            const offset = value(args[1]) - pc
            const rs1 = reg(2)
            shrink = false
            return [encode('auipc', { rd: rs1, imm: HI(offset) }), encode(op, { rs1, [load ? 'rd' : 'rs2']: load ? either(0, 'd') : either(0, '2'), imm: LOW(offset) })]
          }
          count(2, load ? 'rd, offset(rs1)' : 'rs2, offset(rs1)')
          const m = memory(args[1])
          if (m) return [encode(op, load ? { rd: either(0, 'd'), ...m } : { rs2: either(0, '2'), ...m })]
          if (regNumber(args[1]) >= 0) throw new AsmError(`Put the address register in parentheses: ${op} ${args[0]}, 0(${args[1]})`)
          if (!load || floats) throw new AsmError(`${op} needs an address such as 0(a1). To ${load ? 'load from' : 'store to'} a label, add a spare register: ${op} ${args[0]}, ${args[1]}, t0`)
          const rd = reg(0)
          const offset = value(args[1]) - pc
          shrink = false
          return [encode('auipc', { rd, imm: HI(offset) }), encode(op, { rd, rs1: rd, imm: LOW(offset) })]
        }
        case 'B': {
          count(3, 'rs1, rs2, label')
          const offset = target(args[2], 2 ** 20)
          const f = { rs1: reg(0), rs2: reg(1) }
          if (size <= 4 && offset >= -4096 && offset < 4096) return [encode(op, { ...f, imm: offset })]
          // Out of reach: jump over a jal with the opposite condition, as GNU as does.
          const opposite: Record<string, string> = { beq: 'bne', bne: 'beq', blt: 'bge', bge: 'blt', bltu: 'bgeu', bgeu: 'bltu' }
          if (shrink) {
            const first = compress(encode(opposite[op], { ...f, imm: 6 }))
            // Not a short jump as well, which might make other branches change their minds.
            if (first !== null) { shrink = false; return [first, encode('jal', { imm: offset - 2 })] }
          }
          shrink = false
          return [encode(opposite[op], { ...f, imm: 8 }), encode('jal', { imm: offset - 4 })]
        }
        default: count(2, 'rd, constant'); return [encode(op, { rd: reg(0), imm: upper(args[1]) })]
      }
    }

    for (const st of statements) {
      if (st.op === '.end') break
      for (const l of st.labels) {
        if (/^\d+$/.test(l)) newLocals.set(l, [...(newLocals.get(l) ?? []), here()])
        else newSymbols.set(l, here())
      }
      if (!st.op) continue
      const isCode = st.op[0] !== '.'
      const start = here()
      const before = section as Section
      const listed = listing.length
      try {
        if (isCode) {
          if (section !== 'text') throw new AsmError('Instructions must be in the .text section')
          if (start % 2 || (start % 4 && !halves && !rvc && !(st.op in SHORT))) throw new AsmError('Instruction is not word aligned; add .align 2 after the data above')
          if (short !== false && (rvc || st.op in SHORT)) halves = true
          const words = encoded(st.op, splitOperands(st.args), st.size)
          if (bytesOf(words) > st.size) { st.size = bytesOf(words); changed = true }
          for (const w of words) {
            if ((w & 0x7f) === 0x73) { const i = decode(w); privileged ||= isPrivileged(i); supervisor ||= isSupervisor(i) }
            const size = (w & 3) === 3 ? 4 : 2
            listing.push({ address: here(), size, line: st.line, kind: 'code' })
            lineOf.set(here(), st.line)
            emit(w, size)
          }
        } else directive(st)
      } catch (e) {
        if (!(e instanceof AsmError)) throw e
        if (final) errors.push(errorAt(st, e.message))
        // Keep later addresses sensible while layout is still settling.
        if (isCode && section === 'text') { st.size ||= 4; emit(0, st.size) }
      }
      if (!isCode && before === section && (section === 'text' || section === 'rodata') && listing.length === listed && here() > start) listing.push({ address: start, size: here() - start, line: st.line, kind: 'data' })
    }
    newSymbols.set('\0rodata', CODE_BASE + alignUp(bytes.text.length, ROM_ALIGN))
    newSymbols.set('\0bss', RAM_BASE + ((bytes.data.length + 7) & ~7))
    const same = (a: Map<unknown, unknown>, b: Map<unknown, unknown>) => a.size === b.size && [...a].every(([k, v]) => String(b.get(k)) === String(v))
    if (!same(symbols, newSymbols) || !same(locals, newLocals) || !same(anchors, newAnchors) || [...newPlaces].some(([k, p]) => places.get(k)?.at !== p.at)) changed = true
    symbols = newSymbols
    locals = newLocals
    places = newPlaces
    anchors = newAnchors
    return { changed, sections: bytes, listing, lineOf, halves, privileged, supervisor }
  }

  for (let pass = 0; pass < 50 && run(false).changed; pass++);
  const { sections: { text, rodata, data, bss }, listing, lineOf, halves, privileged, supervisor } = run(true)
  if (!text.length && !errors.length) errors.push({ line: 1, message: 'The program has no instructions' })
  const code = joinCode(text, rodata, ROM_ALIGN)
  if (code.length > CODE_SIZE) errors.push({ line: 1, message: 'Code does not fit in 128 KB' })
  if (((data.length + 7) & ~7) + bss.length > RAM_SIZE) errors.push({ line: 1, message: 'Data does not fit in 64 KB of RAM' })
  if (errors.length) return { program: null, errors: errors.sort((a, b) => a.line - b.line) }

  symbols.delete('\0rodata')
  symbols.delete('\0bss')
  const entry = symbols.get('_start') ?? symbols.get('main') ?? CODE_BASE
  return { program: { compressed: halves, privileged, supervisor, libc: imported.size > 0, code: Uint8Array.from(code), data: Uint8Array.from(data), entry, symbols: new Map([...symbols, ...imported]), listing: listing.sort((a, b) => a.address - b.address), lineOf }, errors: [] }
}
