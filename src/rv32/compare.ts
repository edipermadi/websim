import type { Comparison, Version } from '../core/compare'
import { assemble, type Program } from './assembler'

/** The program with and without the C extension, whatever it was written for. */
function versionOf(source: string, written: Program, short: boolean): Version<Program> {
  const { program, errors } = assemble(source, short)
  return { program, written: program !== null && String(program.code) === String(written.code), missing: new Map(errors.map((e) => [e.line, e.message])) }
}

export const IM_AND_IMC: Comparison<Program> = { names: ['RV32IM', 'RV32IMC'], versions: (source, p) => [versionOf(source, p, false), versionOf(source, p, true)] }
