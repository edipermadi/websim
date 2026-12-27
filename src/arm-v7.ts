import type { Arch, Row } from './arch'
import { ARM_HELP } from './arm-help'
import { assembly } from './assembly-language'
import CompareView from './components/CompareView.vue'
import InstructionInspector from './components/InstructionInspector.vue'
import ReferenceView from './components/ReferenceView.vue'
import RegisterPanel from './components/RegisterPanel.vue'
import { assemble, startsComment, type Program } from './core/assembler'
import { hex } from './core/bits'
import { decode } from './core/decoder'
import { decodeArm } from './core/decoder-arm'
import { disassemble } from './core/disasm'
import { regNumber } from './core/operands'
import { CODE_BASE, Machine, RAM_BASE, RETURN_ADDRESS, STACK_TOP } from './core/machine'
import { examples } from './examples'
import { qemuProject } from './qemu'

const machine = new Machine()

function rows(p: Program): Row[] {
  const names = new Map<number, string>()
  for (const [name, address] of p.symbols) if (!names.has(address)) names.set(address, name)
  const half = (a: number) => p.code[a - CODE_BASE] | (p.code[a - CODE_BASE + 1] << 8)
  let it = 0
  return p.listing.map((e) => {
    const label = names.get(e.address)
    if (e.kind === 'data') {
      it = 0
      const shown = Math.min(e.size, 8)
      const bytes = [...p.code.subarray(e.address - CODE_BASE, e.address - CODE_BASE + shown)]
      const word = e.size === 4 && e.address % 4 === 0
      return {
        address: e.address, line: e.line, label, data: true,
        bytes: bytes.slice(0, 4).map((b) => hex(b, 2)).join(' ') + (e.size > 4 ? ' …' : ''),
        mnemonic: word ? '.word' : '.byte',
        operands: word ? `0x${hex(half(e.address) + half(e.address + 2) * 65536)}` : e.size > 8 ? `${e.size} bytes` : bytes.map((b) => `0x${hex(b, 2)}`).join(', '),
      }
    }
    const h1 = half(e.address)
    const h2 = e.size === 4 ? half(e.address + 2) : 0
    const i = e.arm ? decodeArm(h1 + h2 * 65536) : decode(h1, h2)
    const d = disassemble(i, { address: e.address, inIT: it !== 0, itCond: it >> 4, symbol: (a) => names.get(a) })
    it = i.op === 'it' ? i.imm : it & 7 ? (it & 0xe0) | ((it << 1) & 0x1f) : 0
    return { address: e.address, line: e.line, label, data: false, bytes: e.arm ? hex(h1 + h2 * 65536) : hex(h1, 4) + (i.size === 4 ? ` ${hex(h2, 4)}` : ''), ...d }
  })
}

export const ARM_V7: Arch<Machine, Program> = {
  title: 'ARM v7 simulator',
  subtitle: 'ARM and Thumb-2',
  storageKey: 'websim.source',
  examples,
  language: assembly,
  startsComment,
  help: ARM_HELP,
  codeBase: CODE_BASE,
  ramBase: RAM_BASE,
  stackTop: STACK_TOP,
  returnAddress: RETURN_ADDRESS,
  machine,
  assemble,
  load: (p) => machine.load(p),
  snapshot() {
    const s = new Uint32Array(17)
    s.set(machine.r)
    s[16] = machine.apsr
    return [s, machine.fpu.save()]
  },
  rows,
  callReturn() {
    const i = machine.instructionAt(machine.pc)
    return i && (i.op === 'bl' || i.op === 'blx') ? machine.pc + i.size : null
  },
  inLibrary: (address) => machine.inLibrary(address),
  project: { label: 'QEMU', title: 'Downloads your program as a project for QEMU: unpack it and type make run', name: 'qemu-program', files: qemuProject },
  compare: CompareView,
  libraryCaller: () => machine.libraryCall.from,
  register(name) {
    const n = regNumber(name)
    // The program counter changes all the time. The lowest two bits of sp are always 0.
    return n >= 0 && n < 15 ? { read: () => machine.r[n], write: (v) => { machine.r[n] = Number(n === 13 ? v & ~3n : v) }, size: 4 } : null
  },
  hint: (value) => (value === machine.returnAddress ? 'end of program' : value >= 0xffffffe0 && machine.profile === 'm' ? 'return from exception' : ''),
  emptyStack: 'The stack is empty. push stores registers here and moves sp down.',
  registers: RegisterPanel,
  inspector: InstructionInspector,
  reference: ReferenceView,
}
