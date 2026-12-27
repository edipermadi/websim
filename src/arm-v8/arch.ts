import type { Arch, Row } from '../arch'
import { hex } from '../core/bits'
import { assemble, startsComment, register, type Program } from './assembler'
import { examples } from './examples'
import { A64_HELP } from './help'
import InstructionInspector from './InstructionInspector.vue'
import { decode, disassemble } from './isa'
import { a64 } from './language'
import { CODE_BASE, Machine, RAM_BASE, RETURN_ADDRESS, STACK_TOP } from './machine'
import { A64_KEY } from './learn/key'
import { qemuProject } from './qemu'
import ReferenceView from './ReferenceView.vue'
import RegisterPanel from './RegisterPanel.vue'

const machine = new Machine()

function rows(p: Program): Row[] {
  const names = new Map<number, string>()
  for (const [name, address] of p.symbols) if (!names.has(address)) names.set(address, name)
  return p.listing.map((e) => {
    const bytes = p.code.subarray(e.address - CODE_BASE, e.address - CODE_BASE + e.size)
    const row = { address: e.address, line: e.line, label: names.get(e.address), data: e.kind === 'data' }
    const word = e.size === 4 ? (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0 : 0
    if (e.kind === 'code') return { ...row, bytes: hex(word), ...disassemble(decode(word), e.address, (a) => names.get(a)) }
    const shown = [...bytes.subarray(0, 8)].map((b) => hex(b, 2))
    return {
      ...row, bytes: shown.slice(0, 4).join(' ') + (e.size > 4 ? ' …' : ''), mnemonic: e.size === 4 ? '.word' : '.byte',
      operands: e.size === 4 ? `0x${hex(word)}` : e.size > 8 ? `${e.size} bytes` : shown.map((b) => `0x${b}`).join(', '),
    }
  })
}

export const A64: Arch<Machine, Program> = {
  title: 'ARM v8 simulator',
  subtitle: 'A64, the 64-bit instruction set',
  storageKey: 'websim.arm-v8.source',
  course: A64_KEY,
  examples,
  language: a64,
  startsComment,
  help: A64_HELP,
  codeBase: CODE_BASE,
  ramBase: RAM_BASE,
  stackTop: STACK_TOP,
  stackWord: 8,
  returnAddress: RETURN_ADDRESS,
  machine,
  assemble,
  load: (p) => machine.load(p),
  snapshot: () => [Uint32Array.from([...machine.r, ...machine.systemWords()]), machine.vectors.words.slice()],
  rows,
  callReturn() {
    const i = machine.instructionAt(machine.pc)
    return i && (i.op === 'bl' || i.op === 'blr') ? machine.pc + 4 : null
  },
  inLibrary: (address) => machine.inLibrary(address),
  libraryCaller: () => machine.libraryCall.from,
  hint: (value) => (value === machine.returnAddress ? 'end of program' : ''),
  project: { label: 'QEMU', title: 'Downloads your program as a project for QEMU: unpack it and type make run', name: 'qemu-program', files: qemuProject },
  register(name) {
    const r = register(name)
    if (!r || r.zero) return null
    // Writing w0 clears the upper half of x0, as instructions do.
    const write = (v: bigint) => { machine.x[r.n] = v }
    return r.sf ? { read: () => machine.x[r.n], write, size: 8 } : { read: () => machine.r[2 * r.n], write, size: 4 }
  },
  emptyStack: 'The stack is empty. A function makes room by subtracting from sp, then stores registers with stp.',
  registers: RegisterPanel,
  inspector: InstructionInspector,
  reference: ReferenceView,
}
