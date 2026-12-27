// Links newlib into the image that the ARM v8 simulator loads for programs that call the C library. The project for QEMU has the same image.
// Needs Arm's toolchain for aarch64-none-elf, which includes newlib: https://developer.arm.com/downloads/-/arm-gnu-toolchain-downloads
// Its folder "bin" has to be in the PATH. Writes src/arm-v8/libc/image.ts and src/arm-v8/qemu/newlib.txt.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const GROUPS = {
  Printing: 'printf puts putchar sprintf snprintf fflush',
  Reading: 'scanf getchar sscanf',
  Memory: 'memcpy memmove memset memcmp memchr malloc calloc realloc free',
  Strings: 'strlen strcpy strncpy strcat strncat strcmp strncmp strchr strrchr strstr strtol strtoul strtod atoi atof',
  Characters: 'toupper tolower isalpha isdigit isspace',
  Other: 'exit abs labs rand srand qsort',
}
/** For the start code in QEMU. */
const INTERNAL = ['__service', '__fault']
const functions = Object.values(GROUPS).join(' ').split(' ')
const dir = mkdtempSync(join(tmpdir(), 'websim-libc-'))
const elf = join(dir, 'libc.elf')
const run = (tool, ...args) => execFileSync(`aarch64-none-elf-${tool}`, args, { encoding: 'utf8' })
run('gcc', '-mcpu=cortex-a53', '-Os', '-Wall', '-nostartfiles', '-Wl,--gc-sections,--no-warn-rwx-segments,-e,printf', ...[...functions, ...INTERNAL].flatMap((f) => ['-u', f]), '-T', 'src/arm-v8/libc/link.ld', 'src/arm-v8/qemu/system.c', '-o', elf)
const section = (name) => { const file = join(dir, name); run('objcopy', '-O', 'binary', '-j', `.${name}`, elf, file); return readFileSync(file) }
const symbols = new Map(run('nm', elf).trim().split('\n').map((l) => { const [address, , name] = l.split(' '); return [name, parseInt(address, 16)] }))
const missing = [...functions, ...INTERNAL].filter((f) => !symbols.has(f))
if (missing.length) throw new Error(`Not in the library: ${missing.join(' ')}`)
const version = /_NEWLIB_VERSION "(.*)"/.exec(execFileSync('aarch64-none-elf-gcc', ['-dM', '-E', '-include', '_newlib_version.h', '-'], { input: '', encoding: 'utf8' }))[1]
const base64 = (bytes) => bytes.toString('base64').replace(/.{1,160}/g, "  '$&' +\n").trimEnd().slice(0, -2)
const addresses = (names) => names.map((f) => `  ${f}: 0x${symbols.get(f).toString(16)},`).join('\n')
writeFileSync('src/arm-v8/libc/image.ts', `// Made by tests/generate-libc-a64.mjs from newlib ${version} and libgcc. Do not edit.
// Copyright notices of newlib: src/arm-v8/qemu/newlib.txt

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
/** Loaded at 0x420000. */
export const CODE =
${base64(section('text'))}
/** Loaded at 0x20010000. */
export const DATA =
${base64(section('data'))}
`)
if (process.env.KEEP_ELF) writeFileSync(process.env.KEEP_ELF, readFileSync(elf))
rmSync(dir, { recursive: true })
const gcc = execFileSync('sh', ['-c', 'command -v aarch64-none-elf-gcc'], { encoding: 'utf8' }).trim()
const notices = readFileSync(join(dirname(gcc), '../license.txt'), 'utf8')
const from = notices.search(/^newlib:/m)
writeFileSync('src/arm-v8/qemu/newlib.txt', notices.slice(from, notices.search(/^libgloss:/m)).replace(/[ \t\r]+$/gm, ''))
