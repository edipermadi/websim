// Links newlib-nano into the image that the ARM v7 simulator loads for programs that call the C library.
// Needs gcc-arm-none-eabi and libnewlib-arm-none-eabi. Writes src/core/libc/image.ts.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const GROUPS = {
  Printing: 'printf puts putchar sprintf snprintf fflush',
  Reading: 'scanf getchar sscanf',
  Memory: 'memcpy memmove memset memcmp memchr malloc calloc realloc free',
  Strings: 'strlen strcpy strncpy strcat strncat strcmp strncmp strchr strrchr strstr strtol strtoul atoi',
  Characters: 'toupper tolower isalpha isdigit isspace',
  Other: 'exit abs rand srand qsort',
  // What compilers call for arithmetic that the CPU lacks.
  'Compiler support': '__aeabi_ldivmod __aeabi_uldivmod __aeabi_i2f __aeabi_f2iz __aeabi_fadd __aeabi_fsub __aeabi_fmul __aeabi_fdiv __aeabi_fcmplt __aeabi_fcmple __aeabi_fcmpeq __aeabi_fcmpge __aeabi_fcmpgt ' +
    '__aeabi_f2d __aeabi_d2f __aeabi_i2d __aeabi_ui2d __aeabi_d2iz __aeabi_dadd __aeabi_dsub __aeabi_dmul __aeabi_ddiv __aeabi_dcmplt __aeabi_dcmple __aeabi_dcmpeq __aeabi_dcmpge __aeabi_dcmpgt',
}
const functions = Object.values(GROUPS).join(' ').split(' ')
const dir = mkdtempSync(join(tmpdir(), 'websim-libc-'))
const elf = join(dir, 'libc.elf')
const run = (tool, ...args) => execFileSync(`arm-none-eabi-${tool}`, args, { encoding: 'utf8' })
// Code for the Cortex-M3 runs on all CPUs of the simulator.
run('gcc', '-mcpu=cortex-m3', '-mthumb', '-Os', '-DSIMULATOR', '--specs=nano.specs', '-nostartfiles', '-Wl,--gc-sections,--no-warn-rwx-segments,-e,printf', '-u', '_printf_float',
  ...functions.flatMap((f) => ['-u', f]), '-T', 'src/core/libc/link.ld', 'src/qemu/syscalls.c', '-o', elf)
const section = (name) => { const file = join(dir, name); run('objcopy', '-O', 'binary', '-j', `.${name}`, elf, file); return readFileSync(file) }
const symbols = new Map(run('nm', elf).trim().split('\n').map((l) => { const [address, , name] = l.split(' '); return [name, parseInt(address, 16) & ~1] }))
const missing = functions.filter((f) => !symbols.has(f))
if (missing.length) throw new Error(`Not in the library: ${missing.join(' ')}`)
const version = /_NEWLIB_VERSION "(.*)"/.exec(execFileSync('arm-none-eabi-gcc', ['-dM', '-E', '-include', '_newlib_version.h', '-'], { input: '', encoding: 'utf8' }))[1]
const base64 = (bytes) => bytes.toString('base64').replace(/.{1,160}/g, "  '$&' +\n").trimEnd().slice(0, -2)
writeFileSync('src/core/libc/image.ts', `// Made by tests/generate-libc.mjs from newlib-nano ${version} and libgcc. Do not edit.
// Copyright notices of newlib: public/licenses/newlib.txt

export const GROUPS: Record<string, string[]> = {
${Object.entries(GROUPS).map(([title, names]) => `  '${title}': '${names}'.split(' '),`).join('\n')}
}
export const ADDRESSES: Record<string, number> = {
${functions.map((f) => `  ${f}: 0x${symbols.get(f).toString(16)},`).join('\n')}
}
/** A variable of the library that is not 0 on ARMv7-A. */
export const ON_CORTEX_A = 0x${symbols.get('on_cortex_a').toString(16)}
/** Loaded at 0x18000. */
export const CODE =
${base64(section('text'))}
/** Loaded at 0x20010000. */
export const DATA =
${base64(section('data'))}
`)
rmSync(dir, { recursive: true })
const notices = '/usr/share/doc/libnewlib-arm-none-eabi/copyright'
if (existsSync(notices)) copyFileSync(notices, 'public/licenses/newlib.txt')
