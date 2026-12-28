// Links picolibc into the image that the RV32 simulator loads for programs that call the C library. The project for QEMU has the same image.
// Needs the Debian packages gcc-riscv64-unknown-elf and picolibc-riscv64-unknown-elf. Writes src/rv32/libc/image.ts and src/rv32/qemu/picolibc.txt.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const GROUPS = {
  Printing: 'printf puts putchar sprintf snprintf fflush',
  Reading: 'scanf getchar sscanf',
  Memory: 'memcpy memmove memset memcmp memchr malloc calloc realloc free',
  Strings: 'strlen strcpy strncpy strcat strncat strcmp strncmp strchr strrchr strstr strtol strtoul strtod atoi atof',
  Characters: 'toupper tolower isalpha isdigit isspace',
  Other: 'exit abs rand srand qsort',
}
/** For the start code in QEMU. */
const INTERNAL = ['__service', '__fault']
const functions = Object.values(GROUPS).join(' ').split(' ')
const all = [...functions, ...INTERNAL]
const dir = mkdtempSync(join(tmpdir(), 'websim-libc-'))
const run = (tool, ...args) => execFileSync(`riscv64-unknown-elf-${tool}`, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
/** Links the library at a distance from its place in the simulator. It has no compressed instructions, so that programs without them can use it. */
function link(shift) {
  const elf = join(dir, `libc-${shift}.elf`)
  run('gcc', '--specs=picolibc.specs', '-march=rv32imfd', '-mabi=ilp32d', '-mcmodel=medany', '-mno-relax', '-Os', '-Wall', '-Wextra', '-nostartfiles',
    `-Wl,--no-relax,--gc-sections,--no-warn-rwx-segments,--defsym=SHIFT=${shift},-e,printf`, ...all.flatMap((f) => ['-u', f]), '-T', 'src/rv32/libc/link.ld', 'src/rv32/qemu/system.c', '-o', elf)
  const section = (...names) => { const file = join(dir, 'section'); run('objcopy', '-O', 'binary', ...names.flatMap((n) => ['-j', n]), elf, file); return readFileSync(file) }
  return { elf, code: section('.text'), data: section('.tdata', '.data') }
}
const here = link(0), there = link(0x80000000)
/** The offsets of the words that hold an address, or the upper part of one. They differ in the highest bit. */
const moved = (a, b) => {
  if (a.length !== b.length || a.length % 4) throw new Error('The two images have different sizes')
  const list = []
  for (let k = 0; k < a.length; k += 4) {
    const difference = (a.readUInt32LE(k) ^ b.readUInt32LE(k)) >>> 0
    if (difference === 0x80000000) list.push(k)
    else if (difference) throw new Error(`The word at ${k} differs in another way`)
  }
  return list
}
const symbols = new Map(run('nm', here.elf).trim().split('\n').map((l) => { const [address, , name] = l.split(' '); return [name, parseInt(address, 16)] }))
const missing = all.filter((f) => !symbols.has(f))
if (missing.length) throw new Error(`Not in the library: ${missing.join(' ')}`)
const [, version] = /__PICOLIBC_VERSION__ "([\d.]+)"/.exec(execFileSync('riscv64-unknown-elf-gcc', ['--specs=picolibc.specs', '-dM', '-E', '-include', 'picolibc.h', '-'], { input: '', encoding: 'utf8' })) ?? []
if (!version) throw new Error('No version of picolibc')
const base64 = (bytes) => bytes.toString('base64').replace(/.{1,160}/g, "  '$&' +\n").trimEnd().slice(0, -2)
const addresses = (names) => names.map((f) => `  ${f}: 0x${symbols.get(f).toString(16)},`).join('\n')
const numbers = (list) => list.join(', ').replace(/(.{1,150})(?:, |$)/g, '  $1,\n').trimEnd()
writeFileSync('src/rv32/libc/image.ts', `// Made by tests/generate-libc-rv32.mjs from picolibc ${version} and libgcc. Do not edit.
// Copyright notices of picolibc: src/rv32/qemu/picolibc.txt

export const GROUPS: Record<string, string[]> = {
${Object.entries(GROUPS).map(([title, names]) => `  '${title}': '${names}'.split(' '),`).join('\n')}
}
export const ADDRESSES: Record<string, number> = {
${addresses(functions)}
}
/** Functions for the start code in QEMU. */
export const INTERNAL: Record<string, number> = {
${addresses(INTERNAL)}
}
/** Offsets of the words in the code and in the data that contain an address. */
export const MOVED_CODE = [
${numbers(moved(here.code, there.code))}
]
export const MOVED_DATA = [
${numbers(moved(here.data, there.data))}
]
/** Loaded at 0x30000. */
export const CODE =
${base64(here.code)}
/** Loaded at 0x20010000. */
export const DATA =
${base64(here.data)}
`)
if (process.env.KEEP_ELF) writeFileSync(process.env.KEEP_ELF, readFileSync(here.elf))
rmSync(dir, { recursive: true })
writeFileSync('src/rv32/qemu/picolibc.txt', readFileSync('/usr/share/doc/picolibc-riscv64-unknown-elf/copyright', 'utf8').replace(/[ \t\r]+$/gm, ''))
