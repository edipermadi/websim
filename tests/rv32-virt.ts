import { execFile, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

export const hasVirt = [['qemu-system-riscv32', '--version'], ['riscv64-unknown-elf-as', '--version'], ['riscv64-unknown-elf-ld', '--version']].every(([tool, a]) => spawnSync(tool, [a]).status === 0)
/** Where the program is on QEMU's virt board, whose RAM begins at 0x80000000. */
export const VIRT_CODE = 0x80000000, VIRT_DATA = 0x80020000

/** Runs a program in machine mode on QEMU's virt board, with the CPU that the simulator has. `input` arrives there. Returns what it sends to the serial port. */
export async function runOnVirt(source: string, compressed: boolean, input = ''): Promise<string> {
  const run = promisify(execFile)
  const dir = mkdtempSync(join(tmpdir(), 'websim-virt-'))
  const [s, o, elf, out, typed] = ['main.s', 'main.o', 'main.elf', 'out', 'in'].map((n) => join(dir, n))
  try {
    writeFileSync(s, `${source}\n`)
    writeFileSync(typed, input)
    await run('riscv64-unknown-elf-as', [`-march=rv32imafd${compressed ? 'c' : ''}v_zicsr_zfh_zvfh_zba_zbc_zbs_zicond`, '-mabi=ilp32d', '-mno-relax', '-o', o, s])
    await run('riscv64-unknown-elf-ld', ['-m', 'elf32lriscv', '--no-relax', '--no-warn-rwx-segments', '-e', '_start', `-Ttext=0x${VIRT_CODE.toString(16)}`, `-Tdata=0x${VIRT_DATA.toString(16)}`, '-o', elf, o])
    // A and D of page tables have to be set, as here. QEMU exits cleanly on SIGTERM, which would make a timeout look like a short run.
    // The output goes to a file, since QEMU loses the end of it in a pipe when the program ends.
    await run('qemu-system-riscv32', ['-M', 'virt', '-cpu', `rv32,v=true,vlen=128,elen=64,a=true,s=true,h=false,sstc=false,svade=true,svadu=false,zawrs=false,c=${compressed},zcd=${compressed},zcf=${compressed},zba=true,zbb=true,zbc=true,zbs=true,zicond=true,zfh=true,zvfh=true,zcb=${compressed}`, '-bios', 'none', '-kernel', elf, '-display', 'none', '-monitor', 'none', '-chardev', `file,id=serial,path=${out},input-path=${typed}`, '-serial', 'chardev:serial'], { timeout: 15000, killSignal: 'SIGKILL' })
    return readFileSync(out, 'utf8')
  } finally { rmSync(dir, { recursive: true }) }
}
