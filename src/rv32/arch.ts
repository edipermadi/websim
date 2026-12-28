import type { Arch, Row } from '../arch'
import { hex } from '../core/bits'
import { assemble, startsComment, type Program } from './assembler'
import { IM_AND_IMC } from './compare'
import { formatRegister } from './float'
import { examples } from './examples'
import { RV32_HELP } from './help'
import InstructionInspector from './InstructionInspector.vue'
import { decode, disassemble, floatNumber, regNumber } from './isa'
import { riscv } from './language'
import { CODE_BASE, Machine, RAM_BASE, RETURN_ADDRESS, STACK_TOP } from './machine'
import { RV32_KEY } from './learn/key'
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
    const word = e.size === 4 || e.kind === 'code' ? (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0 : 0
    if (e.kind === 'code') return { ...row, bytes: hex(word, 2 * e.size), ...disassemble(decode(word), e.address, (a) => names.get(a)) }
    const shown = [...bytes.subarray(0, 8)].map((b) => hex(b, 2))
    return {
      ...row, bytes: shown.slice(0, 4).join(' ') + (e.size > 4 ? ' …' : ''), mnemonic: e.size === 4 ? '.word' : '.byte',
      operands: e.size === 4 ? `0x${hex(word)}` : e.size > 8 ? `${e.size} bytes` : shown.map((b) => `0x${b}`).join(', '),
    }
  })
}

export const RV32: Arch<Machine, Program> = {
  title: 'RV32 simulator',
  subtitle: 'RV32GC, V, Zfh, Zb, Zicond, supervisor mode',
  storageKey: 'websim.rv32.source',
  course: RV32_KEY,
  examples,
  compare: IM_AND_IMC,
  language: riscv,
  startsComment,
  help: RV32_HELP,
  codeBase: CODE_BASE,
  ramBase: RAM_BASE,
  stackTop: STACK_TOP,
  returnAddress: RETURN_ADDRESS,
  machine,
  assemble,
  load: (p) => machine.load(p),
  snapshot: () => [Uint32Array.from([...machine.r, ...machine.systemValues().map(([, v]) => v)]), Uint32Array.from([...new Uint32Array(machine.f.buffer), ...new Uint32Array(machine.v.buffer)])],
  rows,
  callReturn() {
    const i = machine.instructionAt(machine.place)
    // A jump that saves the return address in ra is a call.
    return i && (i.op === 'jal' || i.op === 'jalr') && i.rd === 1 ? machine.pc + i.size : null
  },
  register(name) {
    const n = regNumber(name)
    const f = floatNumber(name)
    if (f >= 0) return { read: () => machine.f[f], write: (v) => { machine.f[f] = BigInt(v) }, size: 8, format: (v) => formatRegister(BigInt(v)) }
    // x0 is always 0.
    return n > 0 ? { read: () => machine.r[n], write: (v) => { machine.r[n] = Number(v) }, size: 4 } : null
  },
  inLibrary: (address) => machine.inLibrary(address),
  libraryCaller: () => machine.libraryCall.from,
  hint: (value) => (value === machine.startReturn ? 'end of program' : ''),
  project: { label: 'QEMU', title: 'Downloads your program as a project for QEMU: unpack it and type make run', name: 'qemu-program', files: qemuProject },
  emptyStack: 'The stack is empty. A function makes room by subtracting from sp, then stores registers with sw.',
  registers: RegisterPanel,
  inspector: InstructionInspector,
  reference: ReferenceView,
}
