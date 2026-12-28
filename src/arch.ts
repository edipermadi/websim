import type { Extension } from '@codemirror/state'
import type { Component } from 'vue'
import type { Comparison } from './core/compare'
import type { Diagnostic, SourceListing } from './core/source'
import type { Help } from './editor-help'
import type { Example } from './examples'

export interface StopReason {
  kind: 'exit' | 'fault' | 'breakpoint' | 'loop' | 'input'
  message: string
}
export interface MemWrite { address: number; old: Uint8Array }

/** What the shared views need from a CPU. */
export interface CoreMachine {
  readonly r: Uint32Array
  readonly pc: number
  /** Where the next instruction is in memory, if page tables can make that differ from pc. */
  readonly place?: number
  readonly sp: number
  readonly canUndo: boolean
  readonly executed: number
  readonly output: string
  stopped: StopReason | null
  readonly ram: Uint8Array
  readonly lastWrites: MemWrite[]
  /** Executes one instruction. Returns false once the machine has stopped. */
  step(): boolean
  undo(): boolean
  /** Gives the program input. Missing if it cannot read any. */
  type?(text: string): void
  /** Reads one byte without faulting; null when unmapped. */
  peek(address: number): number | null
}

/** Files of a project, by name. */
export type Files = Record<string, string | Uint8Array>

/** A register or a piece of memory. */
export interface Place {
  read(): number | bigint
  /** Missing if it cannot be changed. The value is not negative. */
  write?(value: bigint): void
  /** In bytes. */
  size: number
  /** The value as text, if it is not an integer. */
  format?(value: number | bigint): string
}

export interface CoreProgram {
  code: Uint8Array
  data: Uint8Array
  symbols: Map<string, number>
  listing: SourceListing[]
  /** 1-based source line for each instruction address. */
  lineOf: Map<number, number>
}

/** A line of the machine code view. */
export interface Row {
  address: number
  line: number
  bytes: string
  mnemonic: string
  operands: string
  label?: string
  data: boolean
}

/** Everything that differs between the simulators. The rest of the page is shared. */
export interface Arch<M extends CoreMachine = CoreMachine, P extends CoreProgram = CoreProgram> {
  title: string
  subtitle: string
  storageKey: string
  /** The name under which the browser keeps the work in its course; ARM's if not given. */
  course?: string
  examples: Example[]
  language: Extension
  /** Whether a comment to the end of the line starts at a position. */
  startsComment(line: string, at: number): boolean
  /** For suggestions and explanations in the editor. */
  help: Help
  codeBase: number
  ramBase: number
  stackTop: number
  /** Bytes in a word of the stack view; 4 if not given. */
  stackWord?: 8
  /** What the return address register holds at the start. */
  returnAddress: number
  machine: M
  assemble(source: string): { program: P | null; errors: Diagnostic[] }
  load(program: P): void
  /** Register values to compare with, to show what changed: the core registers and more, then the floating-point ones. */
  snapshot(): [Uint32Array, Uint32Array]
  rows(program: P): Row[]
  /** If the next instruction is a call, the address it returns to. */
  callReturn(): number | null
  /** Whether an address is in library code, which steps run through because there is no source for it. */
  inLibrary?(address: number): boolean
  /** The instruction that called the library. */
  libraryCaller?(): number
  /** Compares the program in two instruction sets. */
  compare?: Comparison<P>
  /** The program as a project that runs outside this page. */
  project?: { label: string; title: string; name: string; files(source: string, program: P): Files | Promise<Files> }
  /** A register to watch or edit, by any of its names; null if there is none. */
  register(name: string): Place | null
  /** Names special values on the stack. */
  hint?(value: number): string
  emptyStack: string
  registers: Component
  inspector: Component
  reference: Component
}
