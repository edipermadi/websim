import type { CoreProgram } from '../arch'
import { assemble, type Program } from './assembler'

/** A program for one instruction set. */
export interface Version<P extends CoreProgram = CoreProgram> {
  /** Null if not even part of the program can be assembled. */
  program: P | null
  /** Whether the program is like this already. */
  written: boolean
  /** Lines that were left out, with the reason. */
  missing: Map<number, string>
}

/** Two instruction sets to compare a program in. */
export interface Comparison<P extends CoreProgram = CoreProgram> {
  names: [string, string]
  versions(source: string, program: P): [Version<P>, Version<P>]
}

/** Assembles a program for ARM or Thumb state, whatever it was written for. Lines that cannot be are left out. */
export function versionOf(source: string, written: Program, arm: boolean): Version<Program> {
  const missing = new Map<number, string>()
  const code = written.listing.filter((e) => e.kind === 'code')
  if (code.every((e) => e.arm === arm)) return { program: written, written: true, missing }
  // Without some lines, others may fail, for example because a branch is now too far away.
  for (let round = 0; round < 20; round++) {
    const { program, errors } = assemble(source, true, { arm, without: new Set(missing.keys()) })
    if (program) return { program, written: false, missing }
    const more = errors.filter((e) => !missing.has(e.line))
    if (!more.length) break
    for (const e of more) if (!missing.has(e.line)) missing.set(e.line, e.message)
  }
  return { program: null, written: false, missing }
}

/** Instructions and bytes of a version, without data that the source places in the code. */
export function sizeOf({ listing }: CoreProgram): { instructions: number; bytes: number; constants: number } {
  const total = { instructions: 0, bytes: 0, constants: 0 }
  for (const e of listing) {
    if (e.kind === 'code' && e.line) { total.instructions++; total.bytes += e.size }
    else if (e.kind === 'data' && !e.line && e.size === 4) total.constants += e.size
  }
  return total
}

/** Puts the instructions of a line next to each other. An IT instruction has nothing beside it in ARM code. */
export function pair<T extends { mnemonic: string }>(arm: T[], thumb: T[]): [T | null, T | null][] {
  const out: [T | null, T | null][] = []
  let k = 0
  for (const t of thumb) out.push([/^it[te]{0,3}$/.test(t.mnemonic) ? null : arm[k++] ?? null, t])
  for (; k < arm.length; k++) out.push([arm[k], null])
  return out
}

export const ARM_AND_THUMB: Comparison<Program> = { names: ['ARM', 'Thumb-2'], versions: (source, p) => [versionOf(source, p, true), versionOf(source, p, false)] }
