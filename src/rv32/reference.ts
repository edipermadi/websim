export const SERVICES: [string, string][] = [
  ['1', 'Print a0 as a signed integer'], ['2', 'Print the single-precision number in fa0'], ['3', 'Print the double-precision number in fa0'], ['4', 'Print the zero-terminated string at a0'], ['5', 'Read a line with an integer into a0'], ['6', 'Read a line with a single-precision number into fa0'], ['7', 'Read a line with a double-precision number into fa0'],
  ['8', 'Read a line to the address in a0, at most a1 bytes with the zero at the end'], ['10', 'Exit'], ['11', 'Print the character in a0'], ['12', 'Read a character into a0'],
  ['34', 'Print a0 in hexadecimal'], ['35', 'Print a0 in binary'], ['36', 'Print a0 as an unsigned integer'],
  ['64', 'Print a2 bytes from the address in a1, with a0 = 1, as on Linux'], ['93', 'Exit with the code in a0, as on Linux'],
]

/** Register names, their numbers, their use and who must preserve them. */
export const ABI: [string, string][] = [
  ['zero', 'x0. Always 0; writing to it has no effect'], ['ra', 'x1. Return address, set by call and jal'], ['sp', 'x2. Stack pointer; a function must preserve it'],
  ['gp, tp', 'x3, x4. Used by compilers and operating systems'], ['t0-t6', 'x5-x7, x28-x31. Temporary; a function may change them'],
  ['s0-s11', 'x8, x9, x18-x27. Saved; a function must preserve them. s0 is also called fp'], ['a0-a7', 'x10-x17. Arguments; a0 and a1 also hold the result. A function may change them'],
  ['ft0-ft11', 'f0-f7, f28-f31. Floating point, temporary'], ['fs0-fs11', 'f8, f9, f18-f27. Floating point, saved'], ['fa0-fa7', 'f10-f17. Floating-point arguments; fa0 and fa1 also hold the result'],
]

/** One-line descriptions, shown in the inspector and the reference tab. */
export const GROUPS: { title: string; entries: Record<string, string> }[] = [
  { title: 'Arithmetic', entries: {
    add: 'Add two registers', addi: 'Add a constant, -2048 to 2047', sub: 'Subtract rs2 from rs1',
    lui: 'Put a constant in the upper 20 bits and clear the lower 12', auipc: 'Add a constant for the upper 20 bits to the pc',
    slt: 'Set rd to 1 if rs1 < rs2, signed, otherwise to 0', slti: 'Set rd to 1 if rs1 is less than a constant, signed, otherwise to 0',
    sltu: 'Set rd to 1 if rs1 < rs2, unsigned, otherwise to 0', sltiu: 'Set rd to 1 if rs1 is less than a constant, unsigned, otherwise to 0',
  } },
  { title: 'Logic and shifts', entries: {
    and: 'Bitwise AND', andi: 'Bitwise AND with a constant', or: 'Bitwise OR', ori: 'Bitwise OR with a constant', xor: 'Bitwise exclusive OR', xori: 'Bitwise exclusive OR with a constant',
    sll: 'Shift left by the low 5 bits of rs2', slli: 'Shift left by a constant', srl: 'Shift right by the low 5 bits of rs2, filling with zeros', srli: 'Shift right by a constant, filling with zeros',
    sra: 'Shift right by the low 5 bits of rs2, copying the sign', srai: 'Shift right by a constant, copying the sign',
  } },
  { title: 'Loads and stores', entries: {
    lw: 'Load a word', lh: 'Load a halfword and extend its sign', lhu: 'Load a halfword and clear the upper bits', lb: 'Load a byte and extend its sign', lbu: 'Load a byte and clear the upper bits',
    sw: 'Store a word', sh: 'Store the low halfword of rs2', sb: 'Store the low byte of rs2',
  } },
  { title: 'Branches and jumps', entries: {
    beq: 'Branch if equal', bne: 'Branch if not equal', blt: 'Branch if rs1 < rs2, signed', bge: 'Branch if rs1 ≥ rs2, signed', bltu: 'Branch if rs1 < rs2, unsigned', bgeu: 'Branch if rs1 ≥ rs2, unsigned',
    jal: 'Jump, and put the address of the next instruction in rd', jalr: 'Jump to an address in a register, and put the address of the next instruction in rd',
  } },
  { title: 'Multiply and divide (M)', entries: {
    mul: 'Multiply, keeping the low 32 bits', mulh: 'High 32 bits of a signed product', mulhu: 'High 32 bits of an unsigned product', mulhsu: 'High 32 bits of signed rs1 times unsigned rs2',
    div: 'Signed division, rounding toward zero; by zero gives -1', divu: 'Unsigned division; by zero gives 0xffffffff', rem: 'Signed remainder; by zero gives rs1', remu: 'Unsigned remainder; by zero gives rs1',
  } },
  { title: 'Atomic (A)', entries: {
    'lr.w': 'Load a word and reserve it for sc.w', 'sc.w': 'Store a word if it is still reserved; rd becomes 0 if it did, otherwise 1',
    'amoswap.w': 'Load a word and store rs2 in its place', 'amoadd.w': 'Load a word and add rs2 to it in memory',
    'amoand.w': 'Load a word and store its AND with rs2', 'amoor.w': 'Load a word and store its OR with rs2', 'amoxor.w': 'Load a word and store its exclusive OR with rs2',
    'amomin.w': 'Load a word and store the smaller of it and rs2, signed', 'amomax.w': 'Load a word and store the larger of it and rs2, signed',
    'amominu.w': 'Load a word and store the smaller of it and rs2, unsigned', 'amomaxu.w': 'Load a word and store the larger of it and rs2, unsigned',
  } },
  { title: 'Address calculation (Zba)', entries: { sh1add: 'Add rs1 * 2 to rs2', sh2add: 'Add rs1 * 4 to rs2', sh3add: 'Add rs1 * 8 to rs2' } },
  { title: 'Bit manipulation (Zbb)', entries: {
    andn: 'AND with the inverse of rs2', orn: 'OR with the inverse of rs2', xnor: 'Inverse of exclusive OR',
    clz: 'Count the zeros above the highest 1 bit', ctz: 'Count the zeros below the lowest 1 bit', cpop: 'Count the bits that are 1',
    min: 'Smaller of two signed numbers', minu: 'Smaller of two unsigned numbers', max: 'Larger of two signed numbers', maxu: 'Larger of two unsigned numbers',
    rol: 'Rotate left by the low 5 bits of rs2', ror: 'Rotate right by the low 5 bits of rs2', rori: 'Rotate right by a constant',
    rev8: 'Reverse the order of the bytes', 'orc.b': 'Set each byte that is not 0 to 0xff',
    'sext.b': 'Extend the sign of the low byte', 'sext.h': 'Extend the sign of the low halfword', 'zext.h': 'Keep the low halfword and clear the upper bits',
  } },
  { title: 'Carry-less multiplication (Zbc)', entries: { clmul: 'Multiply without carries, and keep the lower 32 bits', clmulh: 'Multiply without carries, and keep the upper bits', clmulr: 'Multiply without carries, and keep bits 31 to 62' } },
  { title: 'Single bits (Zbs)', entries: {
    bset: 'Set the bit that rs2 gives', bseti: 'Set one bit', bclr: 'Clear the bit that rs2 gives', bclri: 'Clear one bit', binv: 'Invert the bit that rs2 gives', binvi: 'Invert one bit', bext: 'Get the bit that rs2 gives, as 0 or 1', bexti: 'Get one bit, as 0 or 1',
  } },
  { title: 'Conditional zero (Zicond)', entries: { 'czero.eqz': 'Set rd to 0 if rs2 is 0, otherwise to rs1', 'czero.nez': 'Set rd to 0 if rs2 is not 0, otherwise to rs1' } },
  { title: 'Floating point (F)', entries: {
    flw: 'Load a floating-point number', fsw: 'Store a floating-point number',
    'fadd.s': 'Add', 'fsub.s': 'Subtract', 'fmul.s': 'Multiply', 'fdiv.s': 'Divide', 'fsqrt.s': 'Square root',
    'fmadd.s': 'rs1 * rs2 + rs3, rounded once', 'fmsub.s': 'rs1 * rs2 - rs3, rounded once', 'fnmsub.s': '-(rs1 * rs2) + rs3, rounded once', 'fnmadd.s': '-(rs1 * rs2) - rs3, rounded once',
    'fmin.s': 'Smaller of two numbers', 'fmax.s': 'Larger of two numbers', 'fsgnj.s': 'Copy rs1 with the sign of rs2', 'fsgnjn.s': 'Copy rs1 with the opposite of the sign of rs2', 'fsgnjx.s': 'Copy rs1, and change its sign if rs2 is negative',
    'feq.s': 'Set rd to 1 if equal, otherwise to 0', 'flt.s': 'Set rd to 1 if rs1 < rs2, otherwise to 0', 'fle.s': 'Set rd to 1 if rs1 ≤ rs2, otherwise to 0', 'fclass.s': 'Tell what kind of number it is, as one of ten bits',
    'fcvt.w.s': 'Convert to a signed integer', 'fcvt.wu.s': 'Convert to an unsigned integer', 'fcvt.s.w': 'Convert from a signed integer', 'fcvt.s.wu': 'Convert from an unsigned integer',
    'fmv.x.w': 'Copy the bits to an integer register', 'fmv.w.x': 'Copy the bits from an integer register',
  } },
  { title: 'Double precision (D)', entries: {
    fld: 'Load a double', fsd: 'Store a double',
    'fadd.d': 'Add', 'fsub.d': 'Subtract', 'fmul.d': 'Multiply', 'fdiv.d': 'Divide', 'fsqrt.d': 'Square root',
    'fmadd.d': 'rs1 * rs2 + rs3, rounded once', 'fmsub.d': 'rs1 * rs2 - rs3, rounded once', 'fnmsub.d': '-(rs1 * rs2) + rs3, rounded once', 'fnmadd.d': '-(rs1 * rs2) - rs3, rounded once',
    'fmin.d': 'Smaller of two numbers', 'fmax.d': 'Larger of two numbers', 'fsgnj.d': 'Copy rs1 with the sign of rs2', 'fsgnjn.d': 'Copy rs1 with the opposite of the sign of rs2', 'fsgnjx.d': 'Copy rs1, and change its sign if rs2 is negative',
    'feq.d': 'Set rd to 1 if equal, otherwise to 0', 'flt.d': 'Set rd to 1 if rs1 < rs2, otherwise to 0', 'fle.d': 'Set rd to 1 if rs1 ≤ rs2, otherwise to 0', 'fclass.d': 'Tell what kind of number it is, as one of ten bits',
    'fcvt.s.d': 'Convert from double to single precision', 'fcvt.d.s': 'Convert from single to double precision',
    'fcvt.w.d': 'Convert to a signed integer', 'fcvt.wu.d': 'Convert to an unsigned integer', 'fcvt.d.w': 'Convert from a signed integer', 'fcvt.d.wu': 'Convert from an unsigned integer',
  } },
  { title: 'Half precision (Zfh)', entries: {
    flh: 'Load a half', fsh: 'Store a half',
    'fadd.h': 'Add', 'fsub.h': 'Subtract', 'fmul.h': 'Multiply', 'fdiv.h': 'Divide', 'fsqrt.h': 'Square root',
    'fmadd.h': 'rs1 * rs2 + rs3, rounded once', 'fmsub.h': 'rs1 * rs2 - rs3, rounded once', 'fnmsub.h': '-(rs1 * rs2) + rs3, rounded once', 'fnmadd.h': '-(rs1 * rs2) - rs3, rounded once',
    'fmin.h': 'Smaller of two numbers', 'fmax.h': 'Larger of two numbers', 'fsgnj.h': 'Copy rs1 with the sign of rs2', 'fsgnjn.h': 'Copy rs1 with the opposite of the sign of rs2', 'fsgnjx.h': 'Copy rs1, and change its sign if rs2 is negative',
    'feq.h': 'Set rd to 1 if equal, otherwise to 0', 'flt.h': 'Set rd to 1 if rs1 < rs2, otherwise to 0', 'fle.h': 'Set rd to 1 if rs1 ≤ rs2, otherwise to 0', 'fclass.h': 'Tell what kind of number it is, as one of ten bits',
    'fcvt.h.s': 'Convert from single to half precision', 'fcvt.s.h': 'Convert from half to single precision', 'fcvt.h.d': 'Convert from double to half precision', 'fcvt.d.h': 'Convert from half to double precision',
    'fcvt.w.h': 'Convert to a signed integer', 'fcvt.wu.h': 'Convert to an unsigned integer', 'fcvt.h.w': 'Convert from a signed integer', 'fcvt.h.wu': 'Convert from an unsigned integer',
    'fmv.x.h': 'Copy the bits to an integer register, and extend the sign', 'fmv.h.x': 'Copy the bits from an integer register',
  } },
  { title: 'Control and status registers (Zicsr)', entries: {
    csrrw: 'Read the register and write rs1 to it', csrrs: 'Read the register and set the bits that are 1 in rs1', csrrc: 'Read the register and clear the bits that are 1 in rs1',
    csrrwi: 'Read the register and write a constant to it', csrrsi: 'Read the register and set the bits of a constant', csrrci: 'Read the register and clear the bits of a constant',
  } },
  { title: 'Vectors (V): settings and memory', entries: {
    vsetvli: 'Choose the type of the elements, and how many the next instructions work on', vsetivli: 'The same, with a constant for the number of elements', vsetvl: 'The same, with the type in a register',
    'vle8.v, vle16.v, vle32.v, vle64.v': 'Load elements that follow each other', 'vse8.v, vse16.v, vse32.v, vse64.v': 'Store elements one after the other',
    'vlse8.v, vlse16.v, vlse32.v, vlse64.v': 'Load elements that are rs2 bytes apart', 'vsse8.v, vsse16.v, vsse32.v, vsse64.v': 'Store elements rs2 bytes apart',
    'vluxei8.v, vluxei16.v, vluxei32.v, vluxei64.v': 'Load elements from the offsets in a vector', 'vloxei8.v, vloxei16.v, vloxei32.v, vloxei64.v': 'Load elements from the offsets in a vector, in order',
    'vsuxei8.v, vsuxei16.v, vsuxei32.v, vsuxei64.v': 'Store elements to the offsets in a vector', 'vsoxei8.v, vsoxei16.v, vsoxei32.v, vsoxei64.v': 'Store elements to the offsets in a vector, in order',
    'vle8ff.v, vle16ff.v, vle32ff.v, vle64ff.v': 'Load elements up to the first that cannot be loaded, and set vl to their number', 'vlm.v': 'Load a mask', 'vsm.v': 'Store a mask',
    ...Object.fromEntries([1, 2, 4, 8].map((n) => [[8, 16, 32, 64].map((bits) => `vl${n}re${bits}.v`).join(', '), `Load ${n === 1 ? 'a whole register' : `${n} whole registers`}, whatever vl is`])),
    ...Object.fromEntries([1, 2, 4, 8].map((n) => [`vs${n}r.v`, `Store ${n === 1 ? 'a whole register' : `${n} whole registers`}, whatever vl is`])),
  } },
  { title: 'Vectors (V): integers', entries: {
    'vadd.vv, vadd.vx, vadd.vi': 'Add', 'vsub.vv, vsub.vx': 'Subtract', 'vrsub.vx, vrsub.vi': 'Subtract the vector from a number',
    'vand.vv, vand.vx, vand.vi': 'Bitwise AND', 'vor.vv, vor.vx, vor.vi': 'Bitwise OR', 'vxor.vv, vxor.vx, vxor.vi': 'Bitwise exclusive OR',
    'vsll.vv, vsll.vx, vsll.vi': 'Shift left', 'vsrl.vv, vsrl.vx, vsrl.vi': 'Shift right, filling with zeros', 'vsra.vv, vsra.vx, vsra.vi': 'Shift right, copying the sign',
    'vmin.vv, vmin.vx': 'Smaller of two signed numbers', 'vminu.vv, vminu.vx': 'Smaller of two unsigned numbers', 'vmax.vv, vmax.vx': 'Larger of two signed numbers', 'vmaxu.vv, vmaxu.vx': 'Larger of two unsigned numbers',
    'vmul.vv, vmul.vx': 'Multiply, and keep the lower half', 'vmulh.vv, vmulh.vx': 'Upper half of a signed product', 'vmulhu.vv, vmulhu.vx': 'Upper half of an unsigned product', 'vmulhsu.vv, vmulhsu.vx': 'Upper half of signed vs2 times unsigned',
    'vdiv.vv, vdiv.vx': 'Divide signed numbers', 'vdivu.vv, vdivu.vx': 'Divide unsigned numbers', 'vrem.vv, vrem.vx': 'Remainder of a signed division', 'vremu.vv, vremu.vx': 'Remainder of an unsigned division',
    'vmacc.vv, vmacc.vx': 'Multiply, and add to vd', 'vnmsac.vv, vnmsac.vx': 'Multiply, and subtract from vd', 'vmadd.vv, vmadd.vx': 'Multiply vd, and add vs2', 'vnmsub.vv, vnmsub.vx': 'Multiply vd, and subtract from vs2',
    'vzext.vf2, vzext.vf4, vzext.vf8': 'Widen elements, filling with zeros', 'vsext.vf2, vsext.vf4, vsext.vf8': 'Widen elements, copying the sign', 'vid.v': 'Give each element its number: 0, 1, 2 and so on',
    'vmv.v.v': 'Copy a vector', 'vmv.v.x, vmv.v.i': 'Put the same number into all elements', 'vmv.x.s': 'Copy element 0 to an integer register', 'vmv.s.x': 'Copy an integer register to element 0', 'vmv1r.v, vmv2r.v, vmv4r.v, vmv8r.v': 'Copy whole registers, whatever vl is',
  } },
  { title: 'Vectors (V): masks and moving elements', entries: {
    'vmseq.vv, vmseq.vx, vmseq.vi': 'Compare: a mask with 1 where equal', 'vmsne.vv, vmsne.vx, vmsne.vi': 'Compare: a mask with 1 where not equal', 'vmslt.vv, vmslt.vx': 'Compare signed numbers: less', 'vmsltu.vv, vmsltu.vx': 'Compare unsigned numbers: less',
    'vmsle.vv, vmsle.vx, vmsle.vi': 'Compare signed numbers: less or equal', 'vmsleu.vv, vmsleu.vx, vmsleu.vi': 'Compare unsigned numbers: less or equal', 'vmsgt.vx, vmsgt.vi': 'Compare signed numbers: greater', 'vmsgtu.vx, vmsgtu.vi': 'Compare unsigned numbers: greater',
    'vmerge.vvm, vmerge.vxm, vmerge.vim': 'Choose from two vectors by the mask in v0', 'vadc.vvm, vadc.vxm, vadc.vim': 'Add with the carries in v0', 'vsbc.vvm, vsbc.vxm': 'Subtract with the borrows in v0',
    'vmadc.vvm, vmadc.vxm, vmadc.vim, vmadc.vv, vmadc.vx, vmadc.vi': 'The carries of an addition, as a mask', 'vmsbc.vvm, vmsbc.vxm, vmsbc.vv, vmsbc.vx': 'The borrows of a subtraction, as a mask',
    'vmand.mm, vmnand.mm': 'AND of two masks, or its inverse', 'vmor.mm, vmnor.mm': 'OR of two masks, or its inverse', 'vmxor.mm, vmxnor.mm': 'Exclusive OR of two masks, or its inverse', 'vmandn.mm': 'AND with the inverse of the second mask', 'vmorn.mm': 'OR with the inverse of the second mask',
    'vcpop.m': 'Count the ones of a mask', 'vfirst.m': 'Find the first one of a mask, or -1', 'vmsbf.m': 'Mark all elements before the first one', 'vmsif.m': 'Mark all elements up to the first one', 'vmsof.m': 'Mark only the first one', 'viota.m': 'Count the ones before each element',
    'vredsum.vs': 'Add all elements', 'vredmax.vs, vredmaxu.vs': 'Find the largest element, signed or unsigned', 'vredmin.vs, vredminu.vs': 'Find the smallest element, signed or unsigned', 'vredand.vs, vredor.vs, vredxor.vs': 'Combine the bits of all elements',
    'vslideup.vx, vslideup.vi': 'Move elements to higher places', 'vslidedown.vx, vslidedown.vi': 'Move elements to lower places', 'vslide1up.vx': 'Move elements up by one, and insert a number at the start', 'vslide1down.vx': 'Move elements down by one, and insert a number at the end',
    'vrgather.vv, vrgather.vx, vrgather.vi, vrgatherei16.vv': 'Take elements from any place of a vector', 'vcompress.vm': 'Put the chosen elements next to each other',
  } },
  { title: 'Vectors (V): wide, rounded and packed numbers', entries: {
    'vwadd.vv, vwadd.vx, vwaddu.vv, vwaddu.vx': 'Add, with a result of twice the width', 'vwsub.vv, vwsub.vx, vwsubu.vv, vwsubu.vx': 'Subtract, with a result of twice the width',
    'vwadd.wv, vwadd.wx, vwaddu.wv, vwaddu.wx': 'Add narrow elements to wide ones', 'vwsub.wv, vwsub.wx, vwsubu.wv, vwsubu.wx': 'Subtract narrow elements from wide ones',
    'vwmul.vv, vwmul.vx, vwmulu.vv, vwmulu.vx, vwmulsu.vv, vwmulsu.vx': 'Multiply, with a result of twice the width', 'vwmacc.vv, vwmacc.vx, vwmaccu.vv, vwmaccu.vx, vwmaccsu.vv, vwmaccsu.vx, vwmaccus.vx': 'Multiply, and add to a wide sum', 'vwredsum.vs, vwredsumu.vs': 'Add all elements into a wide sum',
    'vnsrl.wv, vnsrl.wx, vnsrl.wi': 'Shift wide elements right and keep the lower half', 'vnsra.wv, vnsra.wx, vnsra.wi': 'The same, copying the sign', 'vnclip.wv, vnclip.wx, vnclip.wi': 'Shift wide elements right, round, and limit to what fits', 'vnclipu.wv, vnclipu.wx, vnclipu.wi': 'The same for unsigned numbers',
    'vsadd.vv, vsadd.vx, vsadd.vi, vsaddu.vv, vsaddu.vx, vsaddu.vi': 'Add, and stop at the largest and smallest number', 'vssub.vv, vssub.vx, vssubu.vv, vssubu.vx': 'Subtract, and stop at the largest and smallest number',
    'vaadd.vv, vaadd.vx, vaaddu.vv, vaaddu.vx': 'Average: add, halve and round', 'vasub.vv, vasub.vx, vasubu.vv, vasubu.vx': 'Subtract, halve and round', 'vsmul.vv, vsmul.vx': 'Multiply fractions, with rounding', 'vssrl.vv, vssrl.vx, vssrl.vi, vssra.vv, vssra.vx, vssra.vi': 'Shift right and round',
    'vlseg2e8.v to vlseg8e64.v': 'Load structures of 2 to 8 fields, each field into its own register', 'vlseg2e8ff.v to vlseg8e64ff.v': 'The same, ending early where memory ends', 'vsseg2e8.v to vsseg8e64.v': 'Store structures from one register per field',
    'vlsseg2e8.v to vlsseg8e64.v': 'Load structures that are rs2 bytes apart', 'vssseg2e8.v to vssseg8e64.v': 'Store structures rs2 bytes apart',
    'vluxseg2ei8.v to vluxseg8ei64.v': 'Load structures from the offsets in a vector', 'vloxseg2ei8.v to vloxseg8ei64.v': 'The same, in order', 'vsuxseg2ei8.v to vsuxseg8ei64.v': 'Store structures at the offsets in a vector', 'vsoxseg2ei8.v to vsoxseg8ei64.v': 'The same, in order',
  } },
  { title: 'Vectors (V): floating point', entries: {
    'vfadd.vv, vfadd.vf': 'Add', 'vfsub.vv, vfsub.vf': 'Subtract', 'vfrsub.vf': 'Subtract the vector from a number', 'vfmul.vv, vfmul.vf': 'Multiply', 'vfdiv.vv, vfdiv.vf': 'Divide', 'vfrdiv.vf': 'Divide a number by the vector',
    'vfmacc.vv, vfmacc.vf': 'Add a product to vd', 'vfnmacc.vv, vfnmacc.vf': 'Add a product to vd and change the sign', 'vfmsac.vv, vfmsac.vf': 'Subtract vd from a product', 'vfnmsac.vv, vfnmsac.vf': 'Subtract a product from vd',
    'vfmadd.vv, vfmadd.vf': 'Multiply vd and add', 'vfnmadd.vv, vfnmadd.vf': 'Multiply vd, add, and change the sign', 'vfmsub.vv, vfmsub.vf': 'Multiply vd and subtract', 'vfnmsub.vv, vfnmsub.vf': 'Subtract vd times a factor',
    'vfmin.vv, vfmin.vf': 'Smaller of two numbers', 'vfmax.vv, vfmax.vf': 'Larger of two numbers', 'vfsgnj.vv, vfsgnj.vf': 'Copy the sign', 'vfsgnjn.vv, vfsgnjn.vf': 'Copy the inverse of the sign', 'vfsgnjx.vv, vfsgnjx.vf': 'Combine both signs with XOR',
    'vfsqrt.v': 'Square root', 'vfrec7.v': 'Estimate the reciprocal', 'vfrsqrt7.v': 'Estimate the reciprocal of the square root', 'vfclass.v': 'Tell what kind of number each element is',
    'vmfeq.vv, vmfeq.vf': 'Compare: a mask with 1 where equal', 'vmfne.vv, vmfne.vf': 'Compare: a mask with 1 where not equal', 'vmflt.vv, vmflt.vf': 'Compare: less', 'vmfle.vv, vmfle.vf': 'Compare: less or equal', 'vmfgt.vf': 'Compare: greater', 'vmfge.vf': 'Compare: greater or equal',
    'vfmerge.vfm': 'Put a number where the mask in v0 is 1', 'vfmv.v.f': 'Put a number into all elements', 'vfmv.f.s': 'Copy element 0 to a floating-point register', 'vfmv.s.f': 'Copy a floating-point register to element 0', 'vfslide1up.vf': 'Move elements up by one, and insert a number at the start', 'vfslide1down.vf': 'Move elements down by one, and insert a number at the end',
    'vfcvt.x.f.v, vfcvt.xu.f.v': 'Convert to integers, signed or unsigned', 'vfcvt.rtz.x.f.v, vfcvt.rtz.xu.f.v': 'Convert to integers and cut off', 'vfcvt.f.x.v, vfcvt.f.xu.v': 'Convert from integers',
    'vfwcvt.f.f.v': 'Convert to twice the precision', 'vfwcvt.x.f.v, vfwcvt.xu.f.v': 'Convert to integers of twice the width', 'vfwcvt.rtz.x.f.v, vfwcvt.rtz.xu.f.v': 'The same, cutting off', 'vfwcvt.f.x.v, vfwcvt.f.xu.v': 'Convert from integers to twice the width',
    'vfncvt.f.f.w': 'Convert to half the precision', 'vfncvt.rod.f.f.w': 'The same, rounding to odd', 'vfncvt.x.f.w, vfncvt.xu.f.w': 'Convert to integers of half the width', 'vfncvt.rtz.x.f.w, vfncvt.rtz.xu.f.w': 'The same, cutting off', 'vfncvt.f.x.w, vfncvt.f.xu.w': 'Convert from integers to half the width',
    'vfwadd.vv, vfwadd.vf, vfwadd.wv, vfwadd.wf': 'Add with twice the precision', 'vfwsub.vv, vfwsub.vf, vfwsub.wv, vfwsub.wf': 'Subtract with twice the precision', 'vfwmul.vv, vfwmul.vf': 'Multiply with twice the precision',
    'vfwmacc.vv, vfwmacc.vf, vfwnmacc.vv, vfwnmacc.vf, vfwmsac.vv, vfwmsac.vf, vfwnmsac.vv, vfwnmsac.vf': 'Multiply and add with twice the precision',
    'vfredusum.vs, vfredosum.vs': 'Add all elements, in any order or one after the other', 'vfredmin.vs, vfredmax.vs': 'Find the smallest or largest element', 'vfwredusum.vs, vfwredosum.vs': 'Add all elements with twice the precision',
  } },
  { title: 'Compressed (C)', entries: {
    'c.li': 'Load a constant from -32 to 31', 'c.lui': 'Put a constant in bits 12 to 17 and extend its sign', 'c.mv': 'Copy a register',
    'c.addi': 'Add a constant, -32 to 31', 'c.nop': 'Do nothing', 'c.addi16sp': 'Move the stack pointer by a multiple of 16', 'c.addi4spn': 'Calculate an address on the stack',
    'c.add': 'Add rs2 to rd', 'c.sub': 'Subtract rs2 from rd', 'c.and': 'Bitwise AND of rd and rs2', 'c.or': 'Bitwise OR of rd and rs2', 'c.xor': 'Bitwise exclusive OR of rd and rs2',
    'c.andi': 'Bitwise AND with a constant, -32 to 31', 'c.slli': 'Shift rd left by a constant', 'c.srli': 'Shift rd right by a constant, filling with zeros', 'c.srai': 'Shift rd right by a constant, copying the sign',
    'c.lw': 'Load a word', 'c.sw': 'Store a word', 'c.lwsp': 'Load a word from the stack', 'c.swsp': 'Store a word on the stack',
    'c.flw': 'Load a floating-point number', 'c.fsw': 'Store a floating-point number', 'c.flwsp': 'Load a floating-point number from the stack', 'c.fswsp': 'Store a floating-point number on the stack',
    'c.fld': 'Load a double', 'c.fsd': 'Store a double', 'c.fldsp': 'Load a double from the stack', 'c.fsdsp': 'Store a double on the stack',
    'c.j': 'Jump', 'c.jal': 'Jump, and put the address of the next instruction in ra', 'c.jr': 'Jump to the address in a register', 'c.jalr': 'Jump to the address in a register, and put the address of the next instruction in ra',
    'c.beqz': 'Branch if a register is 0', 'c.bnez': 'Branch if a register is not 0', 'c.ebreak': 'Stop at a breakpoint',
  } },
  { title: 'Compressed (Zcb)', entries: {
    'c.lbu': 'Load a byte and clear the upper bits', 'c.lhu': 'Load a halfword and clear the upper bits', 'c.lh': 'Load a halfword and extend its sign', 'c.sb': 'Store the low byte', 'c.sh': 'Store the low halfword',
    'c.zext.b': 'Keep the low byte of rd and clear the upper bits', 'c.sext.b': 'Extend the sign of the low byte of rd', 'c.zext.h': 'Keep the low halfword of rd and clear the upper bits', 'c.sext.h': 'Extend the sign of the low halfword of rd',
    'c.not': 'Invert all bits of rd', 'c.mul': 'Multiply rd by rs2, and keep the lower 32 bits',
  } },
  { title: 'System', entries: {
    ecall: 'Ask the system for a service, chosen by a7', ebreak: 'Stop at a breakpoint', fence: 'Order memory accesses; no effect here', 'fence.i': 'Make new instructions in memory count; no effect here',
  } },
  { title: 'Machine mode', entries: {
    mret: 'Return from a trap: go to mepc, in the mode that mstatus tells', wfi: 'Sleep until an interrupt comes',
  } },
  { title: 'Supervisor mode', entries: {
    sret: 'Return from a trap in supervisor mode: go to sepc, in the mode that sstatus tells', 'sfence.vma': 'Make changes of the page tables count; no effect here',
  } },
  { title: 'Pseudo-instructions', entries: {
    'li rd, n': 'Load any 32-bit constant: addi, lui, or both', 'la rd, label': 'Load an address: auipc and addi', 'mv rd, rs': 'Copy a register: addi with 0', 'nop': 'Do nothing: addi zero, zero, 0',
    'not, neg': 'Invert all bits: xori with -1; negate: sub from zero', 'seqz, snez': 'Set rd to 1 if rs is zero, or not zero', 'sltz, sgtz': 'Set rd to 1 if rs is negative, or positive',
    'j label': 'Jump: jal zero', 'jr rs': 'Jump to an address: jalr zero', 'call label': 'Call a function: jal ra', 'ret': 'Return: jalr zero, 0(ra)', 'tail label': 'Jump to a function that returns to your caller',
    'beqz, bnez': 'Compare with zero and branch; also blez, bgez, bltz, bgtz', 'bgt, ble': 'blt and bge with the registers swapped; also bgtu, bleu', 'lw rd, label': 'Load from a label: auipc and lw', 'sw rs, label, t0': 'Store to a label, using t0 for the address',
    'fmv.s, fneg.s, fabs.s': 'Copy a floating-point number, change its sign, or remove it; also with .d and .h', 'fgt.s, fge.s': 'flt.s and fle.s with the registers swapped; also with .d and .h', 'csrr, csrw': 'Read or write a control and status register; also csrs, csrc', 'frflags, fsflags': 'Read or write the exception flags; also frrm, fsrm, frcsr, fscsr', 'rdcycle, rdtime': 'Read a counter; also rdinstret, and with h at the end the upper half',
    'vmmv.m, vmnot.m': 'Copy or invert a mask; also vmclr.m and vmset.m', 'vmsge.vx': 'Compare: vmslt.vx, then invert; also other comparisons that are missing, such as vmsgt.vv and vmslt.vi',
    'vfneg.v, vfabs.v': 'Change or remove the signs: vfsgnjn.vv and vfsgnjx.vv with itself', 'vmfgt.vv, vmfge.vv': 'Compare: vmflt.vv and vmfle.vv the other way round',
    'vwcvt.x.x.v, vwcvtu.x.x.v': 'Widen: vwadd.vx or vwaddu.vx with zero', 'vncvt.x.x.w': 'Make narrower: vnsrl.wx with zero',
    'vneg.v, vnot.v': 'Negate or invert all elements: vrsub.vx with zero, vxor.vi with -1', 'vl1r.v': 'Load a whole register: vl1re8.v; also vl2r.v, vl4r.v, vl8r.v',
    'sext.b, zext.b': 'Extend a byte to 32 bits, signed or unsigned; also sext.h, zext.h',
  } },
]
/** The instructions of an entry for vectors: a list, or the first and last of those for structures. */
export function vectorNames(names: string): string[] {
  const m = /^(\D+)2(ei?)8(ff)?\.v to /.exec(names)
  return m ? [2, 3, 4, 5, 6, 7, 8].flatMap((n) => [8, 16, 32, 64].map((bits) => `${m[1]}${n}${m[2]}${bits}${m[3] ?? ''}.v`)) : names.split(', ')
}
const ALL = new Map(GROUPS.flatMap((g) => Object.entries(g.entries)).flatMap(([names, text]) => [[names, text] as const, ...(names.startsWith('v') ? vectorNames(names).map((op) => [op, text] as const) : [])]))
export const describeOp = (op: string): string => ALL.get(op) ?? 'Not an instruction that the simulator knows'
