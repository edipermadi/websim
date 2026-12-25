import { DSP_SECTIONS, FLOAT_SECTIONS } from '../thumb2/extensions'
import { CONTROL, DATA, MEMORY } from '../thumb2/integer'
import { NEON_SECTIONS } from '../thumb2/neon'
import { article as a, type Article, type Form, type Section } from '../thumb2/types'

/**
 * The ARM reference shares what an instruction does with the Thumb-2 one. This file holds what differs: the syntax
 * forms and limits of ARM state, and the instructions that only one of the two has.
 */

const CONST = 'a [[operand2|modified immediate]]'
const BY_REGISTER = 'amount from the low byte of `Rs`; `pc` is not allowed'
const NO_PC = '`pc` is not allowed.'
const WBACK = 'With writeback, `Rt` and `Rn` must differ.'
const UNALIGNED = 'Unaligned addresses are allowed, though slower on many CPUs.'
const WORDS = 'The address must be a multiple of 4, or the access faults.'
const LIST = 'For how the list is stored, see [[register-lists]].'
const data = '\nsvc  #0\n.data\ndata: '

/** The three kinds of operand 2, after the given registers. */
const operand2 = (name: string, registers: string, sample: string): Form[] => [
  [`${name} ${registers}, #const`, `${name.replace('{s}', '')} ${sample}, #0xff00`, CONST],
  [`${name} ${registers}, Rm {, shift #n}`, `${name.replace('{s}', '')} ${sample}, r2, lsl #3`],
  [`${name} ${registers}, Rm, shift Rs`, `${name.replace('{s}', '')} ${sample}, r2, lsl r3`, BY_REGISTER],
]
const three = (name: string) => operand2(`${name}{s}`, 'Rd, Rn', 'r0, r1')
const shift = (name: string, max: number): Form[] => [[`${name}{s} Rd, Rm, #n`, `${name} r0, r1, #31`, `1 to ${max}`], [`${name}{s} Rd, Rm, Rs`, `${name} r0, r1, r2`, BY_REGISTER]]
const long = (name: string): Form[] => [[`${name}{s} RdLo, RdHi, Rn, Rm`, `${name} r0, r1, r2, r3`, 'low word first']]
const LONG_FLAGS = 'With `s`: N is bit 63 of the result, Z is 1 if all 64 bits are zero, C and V unchanged. Without `s`: unchanged.'
const MUL_FLAGS = 'With `s`: N and Z from the result, C and V unchanged. Without `s`: unchanged.'

/** Loads and stores of a word or byte. */
const word = (name: string): Form[] => [
  [`${name} Rt, [Rn {, #±imm}]{!}`, `${name} r0, [r1, #-4095]`, '-4095 to 4095; pre-indexed with `!`'],
  [`${name} Rt, [Rn], #±imm`, `${name} r0, [r1], #4095`, 'post-indexed, -4095 to 4095'],
  [`${name} Rt, [Rn, ±Rm {, shift #n}]{!}`, `${name} r0, [r1, -r2, lsl #3]`, 'pre-indexed with `!`'],
  [`${name} Rt, [Rn], ±Rm {, shift #n}`, `${name} r0, [r1], r2, lsl #2`, 'post-indexed'],
  ...(name.startsWith('ldr') ? [[`${name} Rt, label`, `${name} r0, 1f\nnop\n1: .word 0`, 'within 4095 bytes either way'] as Form] : []),
]
/** Loads and stores of a halfword, signed value or doubleword. */
const half = (name: string, rt = 'Rt', sample = 'r0'): Form[] => [
  [`${name} ${rt}, [Rn {, #±imm}]{!}`, `${name} ${sample}, [r2, #-255]`, '-255 to 255; pre-indexed with `!`'],
  [`${name} ${rt}, [Rn], #±imm`, `${name} ${sample}, [r2], #255`, 'post-indexed, -255 to 255'],
  [`${name} ${rt}, [Rn, ±Rm]{!}`, `${name} ${sample}, [r2, -r3]`, 'pre-indexed with `!`'],
  [`${name} ${rt}, [Rn], ±Rm`, `${name} ${sample}, [r2], r3`, 'post-indexed'],
  ...(name.startsWith('ldr') ? [[`${name} ${rt}, label`, `${name} ${sample}, 1f\nnop\n1: .word 0, 0`, 'within 255 bytes either way'] as Form] : []),
]
const SPLIT = 'The offset is 8 bits, stored in two parts. The index register cannot be shifted.'
const PAIR = '`Rt` must be an even register up to `r12`, and `Rt2` is the one after it. Only `Rt` is in the encoding.'
const block = (name: string): Form[] => [[`${name} Rn{!}, {list}`, `${name} r0!, {r1-r12, lr}`, 'any registers; `Rn` cannot be `pc`']]
const BLOCK_NOTES = [LIST, WORDS]
const LOAD_BLOCK = 'The base cannot be in the list with writeback.'
const POP_PC = 'Loading `pc` branches, and bit 0 of the loaded value selects Thumb state.'
const preload = (name: string): Form[] => [
  [`${name} [Rn {, #±imm}]`, `${name} [r0, #-4095]`, '-4095 to 4095'], [`${name} [Rn, ±Rm {, shift #n}]`, `${name} [r0, r1, lsl #3]`],
  ...(name === 'pldw' ? [] : [[`${name} label`, `${name} 1f\nnop\n1: nop`, 'within 4095 bytes'] as Form]),
]

/** Replacements by article id. What is not listed here is the same as in Thumb state. */
const CHANGES: Record<string, Partial<Article>> = {
  mov: {
    forms: [['mov{s} Rd, #const', 'mov r0, #0xff00', CONST], ['mov{s} Rd, Rm', 'mov r0, r1'], ['movw Rd, #imm16', 'mov r0, #1234', '0 to 65535; see [[movw]]']],
    notes: ['The assembler picks [[movw]] when a constant fits 16 bits but not a modified immediate, and [[mvn]] when only the complement can be encoded.', 'For any other 32-bit constant, use `movw` with `movt`, or `ldr Rd, =value`.', '`mov Rd, Rm, lsl #n` is another way to write [[lsl]], and likewise for the other shifts, including those by a register.', 'In user code, `movs pc, lr` and similar are not available. They return from an exception.'],
    example: 'mov  r0, #42\nmov  r1, r0\nmov  r2, #0xff000000\nmov  r3, r0, lsl #4',
  },
  mvn: { forms: operand2('mvn{s}', 'Rd', 'r0'), notes: ['`mvn` inverts bits. To change the sign, use `neg`, described under [[rsb]].'] },
  adr: {
    forms: [['adr Rd, label', 'adr r0, 1f\nnop\n1: .word 0', 'label ahead'], ['adr Rd, label', '1: adr r0, 1b', 'label behind']], operation: 'Rd = PC ± offset',
    notes: ['`PC` reads as the instruction\'s address plus 8.', 'The assembler turns it into [[add]] or [[sub]] with `pc`, so the distance must be a [[operand2|modified immediate]]. Any multiple of 4 up to 1020 works.', 'The label must be in the same section. For data in RAM, use `ldr Rd, =label`.'],
  },
  add: { names: ['add'], about: 'Adds two values.', forms: three('add'), notes: ['`add r0, r1, r2, lsl #2` is the usual way to index an array of words.', '`add pc, pc, Rm, lsl #2` jumps into a table of branches. `pc` reads as the instruction\'s address plus 8.', 'A negative constant is encoded as [[sub]].', 'ARM state has no `addw`. Build larger constants with [[movw]].'] },
  adc: { forms: three('adc'), notes: [] },
  sub: { names: ['sub'], forms: three('sub') },
  sbc: { forms: three('sbc'), notes: ['`sbc r0, r0, r0` gives 0 if C is set and -1 if it is clear.'] },
  rsb: { forms: [...three('rsb'), ['neg{s} Rd, Rm', 'neg r0, r1', 'same as `rsb{s} Rd, Rm, #0`', { Rn: 'Rm', rot: '' }]], notes: ['Only operand 2 can be shifted, so `rsb` is the way to subtract from a shifted register or a constant.'], see: ['sub', 'rsc', 'mvn'] },
  and: { forms: three('and'), notes: [] },
  orr: { forms: three('orr'), notes: [] },
  eor: { forms: three('eor'), notes: [] },
  bic: { forms: three('bic'), notes: ['The operands are not interchangeable: only operand 2 is inverted.'] },
  lsl: { forms: shift('lsl', 31), notes: ['A register amount of 32 gives 0 with C from bit 0; more than 32 gives 0 with C = 0.', 'It is encoded as [[mov]] with a shifted operand. Most data instructions can shift their last operand themselves; see [[operand2]].'] },
  lsr: { forms: shift('lsr', 32), notes: ['A register amount of 32 gives 0 with C from bit 31; more than 32 gives 0 with C = 0.', 'It is encoded as [[mov]] with a shifted operand. A shift by 32 is stored as 0.'] },
  asr: { forms: shift('asr', 32), notes: ['A register amount of 32 or more fills the result and C with the sign bit.', 'It is encoded as [[mov]] with a shifted operand. A shift by 32 is stored as 0.'] },
  ror: { forms: shift('ror', 31), notes: ['Only the bottom 5 bits of a register amount affect the result. If the low byte is a nonzero multiple of 32, `Rd` is `Rm` and C is bit 31.', 'It is encoded as [[mov]] with a shifted operand. The code for a rotation by 0 means [[rrx]].'] },
  rrx: { notes: ['It is encoded as [[mov]] with a rotation by 0.'] },
  cmp: { about: 'Subtracts operand 2 from `Rn`, sets the flags and discards the result. [[conditional|Conditional]] instructions usually follow.', forms: operand2('cmp', 'Rn', 'r0') },
  cmn: { forms: operand2('cmn', 'Rn', 'r0') },
  tst: { forms: operand2('tst', 'Rn', 'r0'), notes: [] },
  teq: { forms: operand2('teq', 'Rn', 'r0'), notes: [] },
  mul: { forms: [['mul{s} Rd, Rn, Rm', 'mul r0, r1, r2']], flags: MUL_FLAGS },
  mla: { forms: [['mla{s} Rd, Rn, Rm, Ra', 'mla r0, r1, r2, r3']], flags: MUL_FLAGS, notes: [NO_PC] },
  umull: { forms: long('umull'), flags: LONG_FLAGS },
  smull: { forms: long('smull'), flags: LONG_FLAGS },
  umlal: { forms: long('umlal'), flags: LONG_FLAGS },
  smlal: { forms: long('smlal'), flags: LONG_FLAGS },
  udiv: { notes: ['Dividing by zero gives 0.', 'Older ARMv7-A CPUs, such as the Cortex-A8 and Cortex-A9, lack it. The Cortex-A7 and Cortex-A15 have it.', NO_PC], since: 'Optional in ARMv7-A' },
  sdiv: { notes: ['Dividing by zero gives 0.', '`0x80000000` divided by -1 overflows and gives `0x80000000`.', 'Older ARMv7-A CPUs, such as the Cortex-A8 and Cortex-A9, lack it. The Cortex-A7 and Cortex-A15 have it.', NO_PC], since: 'Optional in ARMv7-A' },
  ...Object.fromEntries(['sxtb', 'sxth', 'uxtb', 'uxth'].map((n) => [n, { forms: [[`${n} Rd, Rm {, ror #n}`, `${n} r0, r1, ror #24`, 'rotation of 0, 8, 16 or 24']] as Form[] }])),
  ...Object.fromEntries(['rev', 'rev16', 'revsh'].map((n) => [n, { forms: [[`${n} Rd, Rm`, `${n} r0, r1`]] as Form[] }])),

  ldr: { about: 'Loads a word from memory. `ldr Rt, =value` is a convenience: the assembler uses [[mov]] or [[mvn]] if it can, and otherwise loads the value from a [[literals|literal pool]].', forms: word('ldr'), notes: [WBACK, UNALIGNED, 'Loading `pc` branches to the loaded address. Bit 0 selects the instruction set, as in [[bx]].', '`ldr pc, [pc, Rm, lsl #2]` jumps through a table of addresses, for a `switch` statement.'] },
  ldrb: { forms: word('ldrb'), notes: [WBACK, '`pc` cannot be loaded.'] },
  str: { forms: word('str'), notes: [WBACK, UNALIGNED, 'Storing to a label directly is not possible; load its address first.', 'Avoid storing `pc`: ARM advises against it.'] },
  strb: { forms: word('strb'), notes: [WBACK, '`pc` cannot be stored.'] },
  ldrh: { forms: half('ldrh'), notes: [WBACK, UNALIGNED, SPLIT, '`pc` cannot be loaded.'] },
  ldrsb: { forms: half('ldrsb'), notes: [WBACK, SPLIT, '`pc` cannot be loaded.'] },
  ldrsh: { forms: half('ldrsh'), notes: [WBACK, UNALIGNED, SPLIT, '`pc` cannot be loaded.'] },
  strh: { forms: half('strh'), notes: [WBACK, UNALIGNED, SPLIT, '`pc` cannot be stored.'] },
  ldrd: { about: 'Loads two consecutive words into an even register and the one after it.', forms: half('ldrd', 'Rt, Rt2', 'r0, r1'), notes: [PAIR, WORDS, 'With writeback, neither may be `Rn`.', SPLIT] },
  strd: { forms: half('strd', 'Rt, Rt2', 'r0, r1'), notes: [PAIR, WORDS, 'With writeback, neither stored register may be `Rn`.', SPLIT] },
  ldrt: {
    forms: ['ldrt', 'ldrbt', 'strt', 'strbt'].flatMap((n): Form[] => [[`${n} Rt, [Rn] {, #±imm}`, `${n} r0, [r1], #4095`, '-4095 to 4095'], [`${n} Rt, [Rn], ±Rm {, shift #n}`, `${n} r0, [r1], r2, lsl #2`]])
      .concat(['ldrht', 'ldrsbt', 'ldrsht', 'strht'].flatMap((n): Form[] => [[`${n} Rt, [Rn] {, #±imm}`, `${n} r0, [r1], #255`, '-255 to 255'], [`${n} Rt, [Rn], ±Rm`, `${n} r0, [r1], r2`]])),
    operation: 'address = Rn\nas the instruction without t, checked as unprivileged\nRn = Rn ± offset', example: `ldr  r1, =data\nldrt  r0, [r1], #4\nldrbt r2, [r1]${data}.word 0x1234, 0x56`,
    notes: ['These are always post-indexed. In Thumb state they have a plain offset instead.', '`Rt` and `Rn` must differ.', '`ldrht`, `ldrsbt`, `ldrsht` and `strht` need ARMv6T2 or later.'], since: 'All ARM CPUs, with exceptions',
  },

  ldm: { forms: block('ldm'), notes: [...BLOCK_NOTES, '`ldmia` and `ldmfd` are the same instruction; see [[block-transfer]].', LOAD_BLOCK, POP_PC], see: ['stm', 'ldmdb', 'ldmib', 'ldmda', 'pop', 'ldrd'] },
  ldmdb: { forms: block('ldmdb'), notes: [...BLOCK_NOTES, '`ldmea` is the same instruction; see [[block-transfer]].', LOAD_BLOCK, POP_PC], see: ['ldm', 'stm', 'ldmda'] },
  stm: { forms: block('stm'), notes: [...BLOCK_NOTES, '`stmia` and `stmea` are the same instruction; see [[block-transfer]].'], see: ['ldm', 'stmdb', 'stmib', 'stmda', 'push'] },
  stmdb: { forms: block('stmdb'), notes: [...BLOCK_NOTES, '`stmfd` is the same instruction; see [[block-transfer]].'] },
  push: { forms: [['push {list}', 'push {r4-r11, lr}', 'two or more registers; same as `stmdb sp!, {list}`'], ['push {Rt}', 'push {r0}', 'same as `str Rt, [sp, #-4]!`']], notes: [LIST, 'Push an even number of registers to keep `sp` a multiple of 8, which the ARM procedure call standard requires at calls.', 'Do not push `sp` or `pc`.'] },
  pop: { forms: [['pop {list}', 'pop {r4-r11, pc}', 'two or more registers; same as `ldm sp!, {list}`'], ['pop {Rt}', 'pop {r0}', 'same as `ldr Rt, [sp], #4`']], notes: [LIST, POP_PC, 'Do not pop `sp`.'] },

  ldrex: { forms: [['ldrex Rt, [Rn]', 'ldrex r0, [r1]'], ['ldrexb Rt, [Rn]', 'ldrexb r0, [r1]'], ['ldrexh Rt, [Rn]', 'ldrexh r0, [r1]'], ['ldrexd Rt, Rt2, [Rn]', 'ldrexd r0, r1, [r2]', '`Rt` even, `Rt2` the register after it']], operation: 'Rt = Mem[Rn]\nmark the address for exclusive access', notes: ['The address must be aligned to the size of the access, or it faults.', 'There is no offset in ARM state.', '`ldrexb`, `ldrexh` and `ldrexd` need ARMv6K or later.', NO_PC] },
  strex: { forms: [['strex Rd, Rt, [Rn]', 'strex r0, r1, [r2]'], ['strexb Rd, Rt, [Rn]', 'strexb r0, r1, [r2]'], ['strexh Rd, Rt, [Rn]', 'strexh r0, r1, [r2]'], ['strexd Rd, Rt, Rt2, [Rn]', 'strexd r0, r2, r3, [r4]', '`Rt` even, `Rt2` the register after it']], operation: 'if access is still exclusive:\n    Mem[Rn] = Rt; Rd = 0\nelse:\n    Rd = 1\nend exclusive access', notes: ['`Rd` must differ from the other registers.', 'The address must be aligned to the size of the access, or it faults.', 'There is no offset in ARM state.', '`strexb`, `strexh` and `strexd` need ARMv6K or later.'] },
  pld: { forms: ['pld', 'pldw', 'pli'].flatMap(preload), notes: ['`pli` needs ARMv7. `pldw` needs the multiprocessing extensions of ARMv7-A, and has no label form.'] },

  b: { forms: [['b{cond} label', 'b 1f\nnop\n1: nop', 'about 32 MB either way']], see: ['flags', 'conditional', 'bl', 'bx'], notes: ['For the `imm` field, see [[branch-offsets]].', 'Distances count from the instruction\'s address plus 8.', 'To skip only a few instructions, make them [[conditional|conditional]] instead.'] },
  bl: { forms: [['bl{cond} label', 'bl 1f\nnop\n1: nop', 'about 32 MB either way']], operation: 'LR = address of the next instruction\nPC = label', notes: ['For the `imm` field, see [[branch-offsets]].', 'A function that calls another must save `lr` first; see [[push]].', 'It stays in ARM state. To call a Thumb function, use [[blx]]; see [[interworking]].'] },
  bx: { notes: ['See [[interworking]] for mixing the two instruction sets.', 'ARMv4 without Thumb does not have it. There, functions return with `mov pc, lr`.'] },
  blx: {
    about: 'Calls the function whose address is in a register, as for a function pointer. Bit 0 selects the instruction set, as in [[bx]]. The label form always switches to Thumb state.',
    forms: [['blx Rm', 'blx r3', 'any register except `pc`'], ['blx label', 'blx 1f\nnop\n.thumb\n1: nop', 'about 32 MB either way; the target is Thumb code']],
    operation: 'LR = address of the next instruction\nblx Rm:    state from Rm[0]; PC = Rm with the low bit clear\nblx label: Thumb state; PC = label', see: ['bl', 'bx', 'interworking'],
    example: 'mov  r0, #5\nldr  r3, =triple\nblx  r3                @ stays in ARM state\nblx  double            @ switches to Thumb state\nsvc  #0\ntriple: add r0, r0, r0, lsl #1\nbx   lr\n.thumb\ndouble: lsls r0, r0, #1\nbx   lr',
    notes: ['For the `imm` and `H` fields, see [[branch-offsets]].'],
  },

  svc: { forms: [['svc #imm24', 'svc #0xffffff', '0 to 16777215']], see: ['bkpt', 'udf'], notes: ['In this simulator the number selects a built-in service, such as `svc #0` to exit; the Reference tab lists them.', 'Older code calls it `swi`.', 'Linux ignores the number here and takes the service from `r7`.'] },
  bkpt: { forms: [['bkpt #imm16', 'bkpt #65535', '0 to 65535', { cond: '' }]], notes: ['Without a debugger it causes a fault on real hardware.'] },
  udf: { forms: [['udf #imm16', 'udf #65535', '0 to 65535']] },
  nop: { forms: [['nop', 'nop']], example: 'nop', notes: ['Before ARMv6K there was no such instruction, and assemblers wrote `mov r0, r0` instead.'] },
  yield: { see: ['nop', 'dmb', 'exclusive'], notes: ['They have no effect in this simulator.'] },
  dmb: { see: ['ldrex', 'exclusive'], notes: ['The option says which CPUs are involved, from `sy` (whole system, the default) to `nsh` (this CPU). A name ending in `st` covers stores only.', 'Before ARMv7, the same jobs were done with [[mcr]] to coprocessor 15.', 'They have no effect in this simulator, which runs one instruction at a time.'] },
  mrs: { forms: [['mrs Rd, spec', 'mrs r0, apsr', '`apsr` or `cpsr`']], see: ['msr', 'flags', 'special-registers'], notes: ['N, Z, C, V and Q are bits 31 to 27; the GE flags are bits 19 to 16. See [[special-registers]].', 'Operating systems also read `spsr` with it, which user code cannot do.', NO_PC] },
  msr: {
    about: 'Copies a core register or a constant to the flags.', forms: [['msr spec, Rn', 'msr apsr_nzcvq, r0', '`apsr_nzcvq`, `apsr_g` or `apsr_nzcvqg`', { Rm: 'Rn' }], ['msr spec, #const', 'msr apsr_nzcvq, #0xf0000000', CONST]],
    operation: 'special register = Rn or const', flags: '`apsr_nzcvq` writes N, Z, C, V and Q. `apsr_g` writes GE, and `apsr_nzcvqg` writes both.', see: ['mrs', 'dsp-state', 'special-registers'],
    example: 'msr  apsr_nzcvq, #0xf0000000\nmrs  r0, apsr', notes: ['This is the way to clear Q.', 'The older names `cpsr_f`, `cpsr_s` and `cpsr_fs` mean the same three.'],
  },
  setend: { notes: ['Instructions are always little-endian.', 'ARM advises against it since ARMv8.'] },
  bxj: { example: 'adr  r3, next\nbxj  r3\nnext: mov r0, #1' },
  mrc: { notes: ['`mrc2` and `mcr2` need ARMv5T or later.', 'In this simulator only the thread ID registers and the old barriers work. Everything else faults, as it does in user code on hardware.', 'Coprocessors 10 and 11 are the FPU, which has its own mnemonics.'] },
  mrrc: { notes: ['`mrrc2` and `mcrr2` need ARMv6 or later.', 'Always faults in this simulator.'] },
  cdp: { notes: ['`cdp2` needs ARMv5T or later.', 'Always faults in this simulator.'] },
}

/** Instructions that Thumb state lacks, by the article they follow. */
const EXTRA: Record<string, Article[]> = {
  sbc: [a('rsc', 'Reverse subtract with carry', 'Subtracts `Rn` and the borrow (the inverse of C) from operand 2. After [[rsb]] on the low word, it finishes the negation of a 64-bit value.', three('rsc'), 'Rd = operand2 - Rn - (1 - C)',
    '@ negate the 64-bit value r1:r0\nmov  r0, #5\nmov  r1, #0\nrsbs r0, r0, #0\nrsc  r1, r1, #0', { flags: 'With `s`: N, Z, C and V from the result. Without `s`: unchanged.', see: ['rsb', 'sbc'], notes: ['Thumb state has no equivalent.'] })],
  ldmdb: [
    a('ldmib ldmed', 'Load multiple, increment before', 'Loads several registers from consecutive words, starting at the word after `Rn`.', block('ldmib'), 'address = Rn + 4\nfor each register in the list, lowest first:\n    register = Mem32[address]; address = address + 4\nif writeback: Rn = Rn + 4 * count',
      `ldr   r1, =data\nldmib r1!, {r2, r3}${data}.word 1, 2, 3`, { see: ['ldm', 'stmda', 'block-transfer'], notes: [...BLOCK_NOTES, '`ldmed` is the same instruction; see [[block-transfer]].', LOAD_BLOCK, POP_PC, 'Thumb state has no equivalent.'] }),
    a('ldmda ldmfa', 'Load multiple, decrement after', 'Loads several registers from consecutive words, the last of which is at `Rn`.', block('ldmda'), 'address = Rn - 4 * count + 4\nfor each register in the list, lowest first:\n    register = Mem32[address]; address = address + 4\nif writeback: Rn = Rn - 4 * count',
      `ldr   r1, =data + 8\nldmda r1!, {r2, r3}${data}.word 1, 2, 3`, { see: ['ldmdb', 'stmib', 'block-transfer'], notes: [...BLOCK_NOTES, '`ldmfa` is the same instruction; see [[block-transfer]].', LOAD_BLOCK, POP_PC, 'Thumb state has no equivalent.'] }),
  ],
  stmdb: [
    a('stmib stmfa', 'Store multiple, increment before', 'Stores several registers to consecutive words, starting at the word after `Rn`.', block('stmib'), 'address = Rn + 4\nfor each register in the list, lowest first:\n    Mem32[address] = register; address = address + 4\nif writeback: Rn = Rn + 4 * count',
      `ldr   r1, =data\nmov   r2, #5\nmov   r3, #6\nstmib r1!, {r2, r3}\nldr   r0, [r1]${data}.word 0, 0, 0`, { see: ['stm', 'ldmda', 'block-transfer'], notes: [...BLOCK_NOTES, '`stmfa` is the same instruction; see [[block-transfer]].', 'Thumb state has no equivalent.'] }),
    a('stmda stmed', 'Store multiple, decrement after', 'Stores several registers to consecutive words, the last of which is at `Rn`.', block('stmda'), 'address = Rn - 4 * count + 4\nfor each register in the list, lowest first:\n    Mem32[address] = register; address = address + 4\nif writeback: Rn = Rn - 4 * count',
      `ldr   r1, =data + 8\nmov   r2, #5\nmov   r3, #6\nstmda r1!, {r2, r3}\nldr   r0, [r1, #4]${data}.word 0, 0, 0`, { see: ['stmdb', 'ldmib', 'block-transfer'], notes: [...BLOCK_NOTES, '`stmed` is the same instruction; see [[block-transfer]].', 'Thumb state has no equivalent.'] }),
  ],
  clrex: [a('swp swpb', 'Swap (deprecated)', 'Loads a word (`swp`) or byte (`swpb`) and stores another in its place, with no other access in between. Locks used it before [[ldrex]] existed.', [['swp Rt, Rt2, [Rn]', 'swp r0, r1, [r2]', '', { Rm: 'Rt2' }], ['swpb Rt, Rt2, [Rn]', 'swpb r0, r1, [r2]', '', { Rm: 'Rt2' }]],
    'temp = Mem[Rn]\nMem[Rn] = Rt2\nRt = temp', `ldr  r1, =data\nmov  r0, #9\nswp  r2, r0, [r1]\nldr  r3, [r1]${data}.word 41`, { see: ['ldrex', 'strex', 'exclusive'], since: 'Deprecated since ARMv6', notes: ['Use [[ldrex]] and [[strex]] in new code. Many ARMv7-A systems have `swp` turned off, and ARMv8 removed it.', '`Rn` must differ from the other two registers.', '`swp` needs an address that is a multiple of 4.', NO_PC, 'Thumb state has no equivalent.'] })],
}

/** The oldest architecture with the instructions of an article. Those not listed are in every ARM CPU since ARMv4. */
const SINCE: Record<string, string> = {
  'ARMv4T': 'bx', 'ARMv5T': 'blx bkpt clz', 'ARMv5TE': 'ldrd strd pld mrrc qadd smulbb smlabb smlalbb smulwb', 'ARMv5TEJ': 'bxj',
  'ARMv6': 'sxtb sxth uxtb uxth rev rev16 revsh ssat usat setend ldrex strex', 'ARMv6K': 'clrex nop yield', 'ARMv6T2': 'movw movt mls ubfx sbfx bfi bfc rbit', 'ARMv7': 'dmb dbg',
}
const since = new Map(Object.entries(SINCE).flatMap(([arch, ids]) => ids.split(' ').map((id) => [id, `${arch} and later`])))
const sinceOf = (x: Article) => (x.on === 'neon' ? 'CPUs with NEON' : x.on === 'fp' ? (x.id === 'vfma' ? 'CPUs with VFPv4' : x.id === 'vcvtb' ? 'CPUs with VFPv4, some with VFPv3' : 'CPUs with VFP') : since.get(x.id) ?? (x.on === 'dsp' ? 'ARMv6 and later' : 'All ARM CPUs'))

/** Notes to add to the shared ones. */
const MORE: Record<string, string> = { vmov: 'The constant forms need VFPv3 or later.', vcvt: 'The fixed-point forms need VFPv3 or later.' }

const THUMB_ONLY = ['orn', 'cbz', 'tbb', 'it', 'cpsid']
const inArm = (text: string) => text.replace('`sp` and `pc` are not allowed', '`pc` is not allowed').replace(' on a CPU with double precision, such as the Cortex-M7 or Cortex-A15', '')

function convert(x: Article): Article {
  const y = { ...x, ...CHANGES[x.id] }
  return {
    ...y, since: y.since ?? sinceOf(x), names: [...y.names], see: [...y.see],
    forms: y.forms.filter((f) => !f[2]?.includes('Cortex-M7')),
    notes: [...y.notes.filter((n) => !/^Not allowed in an \[\[it\]\]/.test(n)).map(inArm), ...(MORE[x.id] ? [MORE[x.id]] : [])],
    // A condition goes straight on the instructions, without IT.
    example: y.example.replace(/^it[te]* +\w+\n/gm, '').replace('.thumb\n', y.example.startsWith('.cpu') ? '' : '.thumb\n'),
  }
}
export const CHANGED = Object.keys(CHANGES)
export const SECTIONS: Section[] = [...DATA, ...MEMORY, ...CONTROL, ...DSP_SECTIONS, ...FLOAT_SECTIONS, ...NEON_SECTIONS]
  .map((s) => ({ title: s.title, articles: s.articles.filter((x) => x.on !== 'fpv5' && !THUMB_ONLY.includes(x.id)).flatMap((x) => [convert(x), ...(EXTRA[x.id] ?? []).map((y) => ({ since: 'All ARM CPUs', ...y }))]) }))
  .filter((s) => s.articles.length)
{
  const names = new Set(SECTIONS.flatMap((s) => s.articles.flatMap((x) => [x.id, ...x.names])))
  // Links in the text are checked by a test; lists of related articles just leave out what ARM state lacks.
  const gone = new Set([...THUMB_ONLY, 'cbnz', 'tbh', 'cpsie', 'it-blocks', 'width', 'exceptions', 'interrupts', 'vseleq', 'vmaxnm', 'vrinta', 'vcvta'].filter((n) => !names.has(n)))
  for (const s of SECTIONS) for (const x of s.articles) x.see = x.see.filter((n) => !gone.has(n))
}
