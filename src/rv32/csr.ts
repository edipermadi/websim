/** Control and status registers by name. */
const list = (name: string, first: number, count: number) => Array.from({ length: count }, (_, k): [string, number] => [`${name}${k}`, first + k])
export const CSRS: Record<string, number> = {
  fflags: 0x001, frm: 0x002, fcsr: 0x003, vstart: 0x008, vxsat: 0x009, vxrm: 0x00a, vcsr: 0x00f,
  vl: 0xc20, vtype: 0xc21, vlenb: 0xc22,
  cycle: 0xc00, time: 0xc01, instret: 0xc02, cycleh: 0xc80, timeh: 0xc81, instreth: 0xc82,
  sstatus: 0x100, sie: 0x104, stvec: 0x105, scounteren: 0x106, sscratch: 0x140, sepc: 0x141, scause: 0x142, stval: 0x143, sip: 0x144, satp: 0x180,
  mstatus: 0x300, misa: 0x301, medeleg: 0x302, mideleg: 0x303, mie: 0x304, mtvec: 0x305, mcounteren: 0x306, mstatush: 0x310,
  mscratch: 0x340, mepc: 0x341, mcause: 0x342, mtval: 0x343, mip: 0x344,
  ...Object.fromEntries([...list('pmpcfg', 0x3a0, 4), ...list('pmpaddr', 0x3b0, 16)]),
  mcycle: 0xb00, minstret: 0xb02, mcycleh: 0xb80, minstreth: 0xb82,
  mvendorid: 0xf11, marchid: 0xf12, mimpid: 0xf13, mhartid: 0xf14,
}
/** The lowest mode that can use it: 0 user, 1 supervisor, 3 machine. The number tells. */
export const modeOf = (csr: number): number => (csr >> 8) & 3
export const isReadOnly = (csr: number): boolean => csr >> 10 === 3
/** Those of the V extension. They cannot be used while vectors are off. */
export const isVectorCsr = (n: number): boolean => (n >= CSRS.vstart && n <= CSRS.vcsr) || (n >= CSRS.vl && n <= CSRS.vlenb)
export const csrName = (n: number): string | undefined => Object.keys(CSRS).find((k) => CSRS[k] === n)

/** Bits of mstatus. */
export const SIE = 1 << 1, MIE = 1 << 3, SPIE = 1 << 5, MPIE = 1 << 7, SPP = 1 << 8, VS = 3 << 9, MPP = 3 << 11, FS = 3 << 13, MPRV = 1 << 17, SUM = 1 << 18, MXR = 1 << 19, TVM = 1 << 20, TW = 1 << 21, TSR = 1 << 22
/** Those that supervisor mode sees in sstatus. */
export const SSTATUS = SIE | SPIE | SPP | VS | FS | SUM | MXR
export type Mode = 0 | 1 | 3
export const modeName = (mode: number): string => (mode === 3 ? 'machine' : mode ? 'supervisor' : 'user')
/** Bits of mie and mip. The number of the bit is also the cause. */
export const SOFTWARE = 3, TIMER = 7, EXTERNAL = 11
/** The same for supervisor mode. */
export const S_SOFTWARE = 1, S_TIMER = 5, S_EXTERNAL = 9
export const S_INTERRUPTS = (1 << S_SOFTWARE) | (1 << S_TIMER) | (1 << S_EXTERNAL)
export const CAUSE = { jump: 0, fetch: 1, illegal: 2, breakpoint: 3, loadAlign: 4, load: 5, storeAlign: 6, store: 7, userCall: 8, supervisorCall: 9, machineCall: 11, fetchPage: 12, loadPage: 13, storePage: 15 }
/** The exceptions that machine mode can leave to supervisor mode: all but its own ecall. */
export const DELEGABLE = 0xb3ff

const CAUSES: Record<number, string> = {
  0: 'jump to a misaligned address', 1: 'no instruction can be fetched', 2: 'illegal instruction', 3: 'ebreak', 4: 'misaligned load', 5: 'failed load', 6: 'misaligned store', 7: 'failed store', 8: 'ecall from user mode', 9: 'ecall from supervisor mode', 11: 'ecall from machine mode', 12: 'page fault while fetching an instruction', 13: 'page fault of a load', 15: 'page fault of a store',
}
const INTERRUPTS: Record<number, string> = { [S_SOFTWARE]: 'software interrupt for supervisor mode', [S_TIMER]: 'timer interrupt for supervisor mode', [S_EXTERNAL]: 'external interrupt for supervisor mode', [SOFTWARE]: 'software interrupt', [TIMER]: 'timer interrupt', [EXTERNAL]: 'external interrupt' }
/** The causes for the reference. */
export const CAUSE_TABLE = [...Object.entries(CAUSES), ...Object.entries(INTERRUPTS).map(([k, text]) => [`0x${(2 ** 31 + Number(k)).toString(16)}`, text])] as [string, string][]
/** What mcause says, in words. */
export const explainCause = (v: number): string => (v >>> 31 ? INTERRUPTS[v & 0x7fffffff] : CAUSES[v]) ?? `cause 0x${v.toString(16)}`
export const explainStatus = (v: number): string => `interrupts ${v & MIE ? 'on' : 'off'}; mret goes to ${modeName((v & MPP) >> 11)} mode, interrupts ${v & MPIE ? 'on' : 'off'}`
/** The same for the part that belongs to supervisor mode. */
export const explainSstatus = (v: number): string => `interrupts ${v & SIE ? 'on' : 'off'}; sret goes to ${v & SPP ? 'supervisor' : 'user'} mode, interrupts ${v & SPIE ? 'on' : 'off'}${v & SUM ? '; may use pages of user mode' : ''}`
export const explainWaiting = (bits: number): string => Object.keys(INTERRUPTS).filter((k) => bits & (1 << Number(k))).map((k) => INTERRUPTS[Number(k)]).join(', ') || 'none'

// ---- physical memory protection --------------------------------------------

/** Rights, as in the configuration byte of an entry. */
export const READ = 1, WRITE = 2, EXECUTE = 4
const LOCKED = 0x80
export interface Rule { from: number; /** The first address after it. */ to: number; rights: number; locked: boolean }
/** The regions that the entries describe, in their order. Those that are off are left out. */
export function rulesOf(config: readonly number[], addresses: readonly number[]): Rule[] {
  return config.flatMap((c, k) => {
    const a = addresses[k], rule = (from: number, to: number) => (from < to ? [{ from, to, rights: c & 7, locked: (c & LOCKED) !== 0 }] : [])
    switch ((c >> 3) & 3) {
      // From the address of the entry before, up to its own.
      case 1: return rule(k ? addresses[k - 1] * 4 : 0, a * 4)
      case 2: return rule(a * 4, a * 4 + 4)
      // The ones at the end of the address tell the size.
      case 3: { const ones = a === 0xffffffff ? 32 : 31 - Math.clz32(~a & (a + 1)); const size = 2 ** (ones + 3), at = a * 4; return rule(at - (at % size), at - (at % size) + size) }
      default: return []
    }
  })
}
/** The first entry that has any of the bytes decides, and must have all of them. User and supervisor mode are bound by all entries, and machine mode by those that are locked. */
export function permits(rules: readonly Rule[], bound: boolean, address: number, size: number, right: number): boolean {
  for (const r of rules) {
    if (address + size <= r.from || address >= r.to) continue
    return address >= r.from && address + size <= r.to && ((!bound && !r.locked) || (r.rights & right) !== 0)
  }
  return !bound
}
/** Whether an entry can no longer change: it is locked, or the next one is and begins at its address. */
export const isLocked = (config: readonly number[], k: number): boolean => (config[k] & LOCKED) !== 0
export const isAddressLocked = (config: readonly number[], k: number): boolean => isLocked(config, k) || (k < 15 && isLocked(config, k + 1) && ((config[k + 1] >> 3) & 3) === 1)

export const explainTimer = (left: number | null): string => (left === null ? 'never' : left ? `in ${left} counts` : 'the time has come')
/** What user and supervisor mode may do, in words. */
export function explainRules(rules: readonly Rule[]): string {
  if (!rules.length) return 'only machine mode can use any'
  const at = (v: number) => `0x${v.toString(16)}`
  return rules.map((r) => `${r.rights & READ ? 'r' : '-'}${r.rights & WRITE ? 'w' : '-'}${r.rights & EXECUTE ? 'x' : '-'} ${r.from === 0 && r.to >= 2 ** 32 ? 'everywhere' : `${at(r.from)} to ${at(r.to - 1)}`}${r.locked ? ', locked' : ''}`).join('; ')
}
