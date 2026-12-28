import type { Unit } from '../../learn/types'
import { PRINT_DOUBLE, PRINT_FLOAT, demo, lesson, task, whole } from './frame'

/** Adds up squares. The function uses ft0, so the sum is not safe there. */
const squares = (sum: string) => `# 1 + 4 + 9 + 16
# should print 30
fmv.w.x ${sum}, zero       # the sum
li s0, 4
1:
fcvt.s.w fa0, s0
call square
fadd.s ${sum}, ${sum}, fa0
addi s0, s0, -1
bnez s0, 1b
fmv.s fa0, ${sum}
li a7, 2
ecall
li a7, 10
ecall

# fa0 = fa0 * fa0
square:
fmv.s ft0, fa0
fmul.s fa0, ft0, ft0
ret`

export const FLOATS: Unit = { title: 'Floating point', level: 'Intermediate', lessons: [
  lesson('floats', 'Numbers with a point', 'Load, calculate with and print numbers such as 2.5.', [
    'So far, all numbers were whole. For 2.5 or 0.001, the CPU has **floating-point** numbers. They belong to the extension F, which larger microcontrollers and all computers have. A number has 32 bits and about 7 decimal digits. In C, this is a `float`.',
    'They live in 32 registers of their own. The names tell their use, as you know it: `ft0` to `ft11` are temporary, `fs0` to `fs11` are saved, and `fa0` to `fa7` hold arguments. In the simulator, the button **Floating point** shows them.',
    '**Loading.** No instruction holds a floating-point constant, so put it in memory with `.float`. [[flw]] loads it. The address does not fit in a floating-point register, so with a label, `flw` needs a spare integer register as its last operand:',
    demo(`flw fa1, price, t0      # fa1 = 12.5\nflw fa2, count, t0      # fa2 = 3\nfmul.s fa0, fa1, fa2    # fa0 = 37.5\nli a7, 2\necall                   # print 37.5`, '.data\nprice: .float 12.5\ncount: .float 3'),
    'Service 2 prints `fa0`. The `.s` in the names stands for **single precision**, which is another name for this format.',
    { table: [['Instruction', 'Result'], ['[[fadd.s]], [[fsub.s]]', 'sum and difference'], ['[[fmul.s]], [[fdiv.s]]', 'product and quotient'], ['[[fsqrt.s]]', 'square root'], ['[[fmadd.s]]', 'first × second + third']] },
    'They take registers only. There is no `fadd.s` with a constant.',
    '**Multiply and add** in one step is so common that it has an instruction with four operands. [[fmsub.s]] subtracts the third number. [[fnmsub.s]] and [[fnmadd.s]] are the same two with the opposite sign.',
    '**Small whole numbers** need no memory. Put them in an integer register and convert them with [[fcvt.s.w]]. For 0, copy the bits of `zero` with [[fmv.w.x]]:',
    demo('li t0, 9\nfcvt.s.w fa1, t0        # fa1 = 9\nfsqrt.s fa2, fa1        # fa2 = 3\nfmv.w.x fa3, zero       # fa3 = 0\nfmadd.s fa0, fa1, fa2, fa1      # fa0 = 36\nfnmsub.s fa4, fa1, fa2, fa1     # fa4 = -18\nfnmadd.s fa5, fa1, fa2, fa1     # fa5 = -36'),
    'Always clear a register before you add things up in it. A register that was never set may hold anything.',
  ], [
    '**Discounts, taxes, scales.** Most everyday formulas are a factor and an offset. An electricity bill has a price for each kilowatt-hour and a fixed fee:',
    demo('li t0, 250              # kilowatt-hours\nfcvt.s.w fa0, t0\nflw fa1, price, t0\nflw fa2, fee, t0\nfmadd.s fa0, fa0, fa1, fa2\nli a7, 2\necall                   # print 72.5', '.data\nprice: .float 0.25\nfee: .float 10'),
  ], [
    ['Why does `flw fa0, x` need a third operand?', 'The assembler has to put the address of `x` somewhere first, and a floating-point register cannot hold an address.'],
    ['How do you get 10 into `fa0` without memory?', '`li t0, 10` and then `fcvt.s.w fa0, t0`.'],
  ], [
    task({ id: 'fahrenheit', title: 'Celsius to Fahrenheit', task: '`fa0` is a temperature in degrees Celsius. Return it in Fahrenheit, in `fa0`: multiply by 1.8 and add 32.', hint: 'Load both constants with `flw`, and use `fmadd.s`. They are already in memory.', call: 'fahrenheit', doc: 'fa0 = fa0 in degrees Fahrenheit', sample: 'li t0, 25\nfcvt.s.w fa0, t0', then: PRINT_FLOAT, body: 'flw ft0, factor, t0\nflw ft1, offset, t0\nfmadd.s fa0, fa0, ft0, ft1\nret', extra: '.data\nfactor: .float 1.8\noffset: .float 32', cases: [{ args: [], floats: [25], float: 77 }, { args: [], floats: [-40], float: -40 }, { args: [], floats: [0], float: 32 }, { args: [], floats: [36.6], float: 97.88 }] }),
    task({ id: 'point-distance', title: 'Distance', task: 'A point is `fa0` to the right and `fa1` up. Return its distance from the origin in `fa0`: the square root of the sum of both squares.', hint: '`fmul.s` for one square, `fmadd.s` to add the other, then `fsqrt.s`.', call: 'distance', doc: 'fa0 = distance of the point fa0, fa1', sample: 'li t0, 3\nfcvt.s.w fa0, t0\nli t0, 4\nfcvt.s.w fa1, t0', then: PRINT_FLOAT, body: 'fmul.s ft0, fa0, fa0\nfmadd.s ft0, fa1, fa1, ft0\nfsqrt.s fa0, ft0\nret', needs: ['fsqrt.s'], cases: [{ args: [], floats: [3, 4], float: 5 }, { args: [], floats: [-5, 12], float: 13 }, { args: [], floats: [0, -2.5], float: 2.5 }, { args: [], floats: [1, 1], float: Math.SQRT2 }] }),
  ]),
  lesson('float-compare', 'Comparing and converting', 'Branch on floating-point numbers, and go to integers and back.', [
    'No branch looks at a floating-point register. Compare first: [[feq.s]], [[flt.s]] and [[fle.s]] put 1 or 0 in an **integer** register. Then use [[bnez]] or [[beqz]]:',
    demo('flw fa0, speed, t0\nflw fa1, limit, t0\nfle.s t1, fa0, fa1      # t1 = 0\nbnez t1, 1f             # not too fast\nli a0, 1\nli a7, 1\necall                   # print 1\n1:', '.data\nspeed: .float 50.5\nlimit: .float 50'),
    'For the other direction there are [[fgt.s]] and [[fge.s]]. The assembler swaps the operands.',
    '**Smaller, larger, sign.** [[fmin.s]] and [[fmax.s]] choose one of two numbers, [[fabs.s]] removes the sign, and [[fneg.s]] changes it. None of them needs a branch. [[fsgnj.s]] takes the sign from another number, and [[fmv.s]] just copies:',
    demo('li t0, -7\nfcvt.s.w fa0, t0\nli t0, 2\nfcvt.s.w fa1, t0\nfmin.s ft0, fa0, fa1    # ft0 = -7\nfmax.s ft1, fa0, fa1    # ft1 = 2\nfabs.s ft2, fa0         # ft2 = 7\nfneg.s ft3, fa1         # ft3 = -2\nfsgnj.s ft4, fa1, fa0   # ft4 = -2'),
    '**Results are rounded, so do not test them for equality.** 0.1 has no exact form in binary, just as 1/3 has none in decimal. Ask whether two numbers are close: take the difference, remove its sign, and compare with a small limit.',
    '**Not a number.** 0 / 0 has no answer, so the result is a special value, **NaN**. Whatever you calculate with it is NaN again. Every comparison with it is false, even `feq.s` with itself, which is how you find it. [[fclass.s]] tells all kinds of numbers apart:',
    demo('fmv.w.x fa0, zero\nfdiv.s fa1, fa0, fa0    # 0 / 0\nfeq.s a0, fa1, fa1      # a0 = 0\nfeq.s a1, fa0, fa0      # a1 = 1\nfclass.s a2, fa1        # a2 = 512'),
    '**To an integer.** [[fcvt.w.s]] rounds to the nearest whole number. With `rtz` as a third operand, it cuts off the digits after the point, as C does. Numbers that do not fit give the closest integer that exists. [[fcvt.wu.s]] and [[fcvt.s.wu]] are for unsigned integers.',
    demo('flw fa0, x, t0\nfcvt.w.s a0, fa0        # a0 = 3\nfcvt.w.s a1, fa0, rtz   # a1 = 2\nfcvt.s.w fa1, a1        # fa1 = 2\nfsub.s fa2, fa0, fa1    # fa2 = 0.75\nfmv.x.w a2, fa0         # a2 = 0x40300000', '.data\nx: .float 2.75'),
    'Mind the last line. [[fmv.x.w]] **copies the bits** and does not convert anything. You need it to look inside a number, but not to calculate. Older programs call it `fmv.x.s`.',
  ], [
    '**From a sensor to a display.** A tank sends its level as a number from 0 to 1, but noise may push it a little outside. Limit it, scale it to percent, and convert it for the display:',
    demo('flw fa0, level, t0\nfmv.w.x ft0, zero\nli t0, 1\nfcvt.s.w ft1, t0\nfmax.s fa0, fa0, ft0    # at least 0\nfmin.s fa0, fa0, ft1    # fa0 = 1\nli t0, 100\nfcvt.s.w ft2, t0\nfmul.s fa0, fa0, ft2\nfcvt.w.s a0, fa0\nli a7, 1\necall                   # print 100', '.data\nlevel: .float 1.02'),
  ], [
    ['What does `fmv.x.w a0, fa0` give if `fa0` is 1?', '`0x3f800000`, the bits of the number. For the integer 1, use `fcvt.w.s`.'],
    ['How do you find out whether `fa0` is NaN?', 'Compare it with itself: `feq.s a0, fa0, fa0` gives 0 only for NaN.'],
  ], [
    task({ id: 'nearly-equal', title: 'Close enough', task: 'Return 1 in `a0` if `fa0` and `fa1` differ by at most `fa2`, otherwise 0. If one of them is NaN, return 0.', hint: 'Subtract, use `fabs.s`, and compare with `fle.s`. NaN then takes care of itself.', call: 'nearly', doc: 'a0 = 1 if fa0 and fa1 differ by at most fa2', sample: 'flw fa0, x, t0\nflw fa1, y, t0\nflw fa2, limit, t0', body: 'fsub.s ft0, fa0, fa1\nfabs.s ft0, ft0\nfle.s a0, ft0, fa2\nret', extra: '.data\nx: .float 0.3\ny: .float 0.30001\nlimit: .float 0.001', cases: [{ args: [], floats: [1, 1.25, 0.5], result: 1 }, { args: [], floats: [1.25, 1, 0.5], result: 1 }, { args: [], floats: [1, 2, 0.5], result: 0 }, { args: [], floats: [2, 1, 0.5], result: 0 }, { args: [], floats: [1, 1.5, 0.5], result: 1 }, { args: [], floats: [NaN, 1, 0.5], result: 0 }] }),
    task({ id: 'cents', title: 'Amounts in cents', task: '`fa0` is an amount such as 12.34. Return it in cents, as an integer in `a0`, rounded to the nearest cent.', hint: 'Multiply by 100 and convert. Without a third operand, `fcvt.w.s` rounds to the nearest.', call: 'cents', doc: 'a0 = fa0 in cents', sample: 'flw fa0, amount, t0', body: 'li t0, 100\nfcvt.s.w ft0, t0\nfmul.s fa0, fa0, ft0\nfcvt.w.s a0, fa0\nret', extra: '.data\namount: .float 12.34', cases: [{ args: [], floats: [12.34], result: 1234 }, { args: [], floats: [1.256], result: 126 }, { args: [], floats: [1.254], result: 125 }, { args: [], floats: [-1.256], result: -126 }, { args: [], floats: [0], result: 0 }] }),
    task({ id: 'larger-of-array', title: 'The largest reading', task: 'Return the largest of the `a1` numbers at `a0`, in `fa0`. `a1` is at least 1.', hint: 'Load the first number into `fa0`. Then load one after the other, and let `fmax.s` choose.', call: 'largest', doc: 'fa0 = largest of the a1 numbers at a0', sample: 'la a0, readings\nli a1, 3', then: PRINT_FLOAT, body: 'flw fa0, 0(a0)\n1:\nflw ft0, 0(a0)\nfmax.s fa0, fa0, ft0\naddi a0, a0, 4\naddi a1, a1, -1\nbnez a1, 1b\nret', extra: '.data\nreadings: .float 1.5, 3.25, -2', cases: [{ args: [{ floats: [1.5, 3.25, -2] }, 3], float: 3.25 }, { args: [{ floats: [-1.5, -3.25] }, 2], float: -1.5 }, { args: [{ floats: [7] }, 1], float: 7 }, { args: [{ floats: [0, 1e10, 2e10] }, 3], float: 2e10 }] }),
  ]),
  lesson('float-rounding', 'Rounding and its traces', 'Know what gets lost, choose how to round, and ask the CPU what happened.', [
    'A single-precision number keeps 24 bits, wherever the point is. The rest is rounded away, at every step. Usually you do not notice. Here you do:',
    demo('flw fa1, tenth, t0\nfmv.w.x fa0, zero\nli t0, 10\n1:\nfadd.s fa0, fa0, fa1    # ten times 0.1\naddi t0, t0, -1\nbnez t0, 1b\nli a7, 2\necall                   # print 1.0000001', '.data\ntenth: .float 0.1'),
    '**Large and small do not mix.** Above 16777216, which is 2²⁴, not even every whole number exists. Adding 1 then changes nothing:',
    demo('li t0, 16777216\nfcvt.s.w fa0, t0\nli t0, 1\nfcvt.s.w fa1, t0\nfadd.s fa2, fa0, fa1    # fa2 = 16777216\nfsub.s fa3, fa2, fa0    # fa3 = 0'),
    'So add small numbers first, and never count with a floating-point number in steps such as 0.1.',
    '**Choosing the direction.** Instructions that round take one more operand, the **rounding mode**:',
    { table: [['Mode', 'Rounds', '2.5', '-2.5'], ['`rne`', 'to the nearest; halfway to the even one', '2', '-2'], ['`rtz`', 'toward zero', '2', '-2'], ['`rdn`', 'down', '2', '-3'], ['`rup`', 'up', '3', '-2'], ['`rmm`', 'to the nearest; halfway away from zero', '3', '-3']] },
    'Without it, the mode in the control register `frm` counts, which is `rne` at first. [[fsrmi]] changes it for all that follows. A function that does this must put the old mode back.',
    demo('flw fa0, x, t0\nfcvt.w.s a0, fa0        # a0 = 2\nfcvt.w.s a1, fa0, rmm   # a1 = 3\nfsrmi t1, 3             # round up; t1 is the old mode\nfcvt.w.s a2, fa0        # a2 = 3\nfsrm t1\nfcvt.w.s a3, fa0        # a3 = 2', '.data\nx: .float 2.5'),
    '**The flags.** The CPU notes in `fflags` what happened, one bit for each kind of event. The bits stay set until you clear them, so you can check a whole calculation at its end:',
    { table: [['Value', 'Name', 'Meaning'], ['16', 'NV', 'invalid, such as 0 / 0'], ['8', 'DZ', 'divided by zero; the result is infinity'], ['4', 'OF', 'too large'], ['2', 'UF', 'too close to 0 for all digits'], ['1', 'NX', 'not exact: something was rounded']] },
    demo('li t0, 1\nfcvt.s.w fa1, t0\nli t0, 3\nfcvt.s.w fa2, t0\nfsflagsi 0              # clear the flags\nfadd.s fa0, fa1, fa2\nfrflags a0              # a0 = 0\nfdiv.s fa0, fa1, fa2\nfrflags a1              # a1 = 1'),
    '**Control registers.** `frm` and `fflags` are parts of the register `fcsr`. Such registers have instructions of their own: [[csrr]] reads one, [[csrw]] writes one, and [[csrrw]] does both at once. [[csrrs]] and [[csrrc]] set and clear bits, and [[csrrwi]] and its relatives take a small constant. `frflags` and `fsrmi` are short names for these.',
    demo('csrwi frm, 1            # toward zero\ncsrr a0, fcsr           # a0 = 0x20\ncsrrw a1, fcsr, zero    # a1 = 0x20\ncsrrsi a2, fflags, 5    # a2 = 0\ncsrrci a3, fflags, 1    # a3 = 5\ncsrr a4, fcsr           # a4 = 4'),
  ], [
    '**Money.** A shop that adds up prices as floating-point numbers is off by a cent sooner or later. Count cents in integers, and convert only to show the amount. Here one cent disappears in a large sum:',
    demo('flw fa0, total, t0\nflw fa1, cent, t0\nfadd.s fa2, fa0, fa1\nfeq.s a0, fa2, fa0      # a0 = 1\nli t0, 100000000        # the same in cents\naddi t0, t0, 1\nmv a0, t0\nli a7, 1\necall                   # print 100000001', '.data\ntotal: .float 1000000\ncent: .float 0.01'),
  ], [
    ['Does division by zero stop the program?', 'No. The result is infinity, or NaN for 0 / 0, and a flag is set. Integer division does not stop it either.'],
    ['Why do the flags stay set?', 'So that one check at the end covers many instructions. Clear them before you start.'],
  ], [
    task({ id: 'round-down', title: 'Round down', task: 'Return the largest integer that is not above `fa0`, in `a0`.', hint: 'One instruction with the right mode. `rtz` is wrong for negative numbers.', call: 'floor', doc: 'a0 = fa0, rounded down', sample: 'flw fa0, x, t0', body: 'fcvt.w.s a0, fa0, rdn\nret', extra: '.data\nx: .float -2.25', cases: [{ args: [], floats: [2.75], result: 2 }, { args: [], floats: [-2.25], result: -3 }, { args: [], floats: [5], result: 5 }, { args: [], floats: [-0.5], result: -1 }, { args: [], floats: [0.5], result: 0 }] }),
    task({ id: 'exact-product', title: 'Was it exact?', task: 'Return 1 in `a0` if the product of `fa0` and `fa1` is exact, and 0 if it had to be rounded. Flags from earlier calculations may still be set.', hint: 'Clear the flags, multiply, and read them. Bit 0 is set if the result was rounded.', call: 'is_exact', doc: 'a0 = 1 if fa0 * fa1 is exact, else 0', sample: 'flw fa0, x, t0\nflw fa1, y, t0', body: 'fsflagsi 0\nfmul.s fa0, fa0, fa1\nfrflags t0\nandi t0, t0, 1\nxori a0, t0, 1\nret', extra: '.data\nx: .float 0.5\ny: .float 3', cases: [{ args: [], floats: [0.5, 3], result: 1 }, { args: [], floats: [0.1, 3], result: 0 }, { args: [], floats: [0.1, 2], result: 1 }, { args: [], floats: [4097, 4097], result: 0 }, { args: [], floats: [4096, 4097], result: 1 }] }),
  ]),
  lesson('float-functions', 'Functions and arrays', 'Pass floating-point numbers to functions, and work through arrays of them.', [
    'The rules for calls are the ones you know, with registers of their own kind. Numbers go in `fa0` to `fa7`, and the result comes back in `fa0`. They are **counted separately**: for `f(int n, float x, float *p)`, `n` is in `a0`, `x` in `fa0`, and the address `p` in `a1`.',
    'A single-precision number takes 4 bytes in memory, so arrays work as with words. Only the load is another one. This adds up an array:',
    demo('la a0, values\nli a1, 4\ncall total\nli a7, 2\necall                   # print 7.5', '# fa0 = sum of the a1 numbers at a0\ntotal:\nfmv.w.x fa0, zero\n1:\nflw ft0, 0(a0)\nfadd.s fa0, fa0, ft0\naddi a0, a0, 4\naddi a1, a1, -1\nbnez a1, 1b\nret\n\n.data\nvalues: .float 1, 2.5, -1, 5'),
    '**What survives a call?** `ft0` to `ft11` and `fa0` to `fa7` may change. `fs0` to `fs11` stay as they are, so a function that uses one of them has to store it first and load it again, with [[fsw]] and [[flw]]:',
    demo('li t0, 3\nfcvt.s.w fa0, t0\ncall fourth_power\nli a7, 2\necall                   # print 81', '# fa0 = fa0 to the power 4\nfourth_power:\naddi sp, sp, -16\nsw ra, 12(sp)\nfsw fs0, 8(sp)\ncall square\nfmv.s fs0, fa0          # shown to survive the next call\ncall square\nfmv.s ft1, fs0\nfsw ft1, 4(sp)\nflw fs0, 8(sp)\nlw ra, 12(sp)\naddi sp, sp, 16\nret\n\nsquare:\nfmul.s fa0, fa0, fa0\nret'),
    'Storing 4 bytes is enough on a CPU with F alone. The next lesson has registers of 8 bytes.',
    '**Polynomials.** To calculate 2x³ + 3x² + 5, do not compute the powers. Rewrite it as ((2x + 3)x + 0)x + 5. Each step is a multiplication and an addition, so one [[fmadd.s]]. Sine, logarithm and the like are calculated in this way in every library:',
    demo('li t0, 2\nfcvt.s.w ft0, t0        # x\nla a0, factors\nli a1, 3\nflw fa0, 0(a0)\n1:\naddi a0, a0, 4\nflw ft1, 0(a0)\nfmadd.s fa0, fa0, ft0, ft1\naddi a1, a1, -1\nbnez a1, 1b\nli a7, 2\necall                   # print 33', '.data\nfactors: .float 2, 3, 0, 5'),
  ], [
    '**How loud is it?** Sound is a row of numbers around 0, so their average says nothing. Square them, take the average, and then the root. Level meters show this value:',
    demo('la a0, samples\nli a1, 4\nfcvt.s.w ft1, a1\nfmv.w.x fa0, zero\n1:\nflw ft0, 0(a0)\nfmadd.s fa0, ft0, ft0, fa0\naddi a0, a0, 4\naddi a1, a1, -1\nbnez a1, 1b\nfdiv.s fa0, fa0, ft1\nfsqrt.s fa0, fa0\nli a7, 2\necall                   # print 5', '.data\nsamples: .float 1, -7, 7, -1'),
  ], [
    ['Where are the arguments of `scale(float *p, int n, float factor)`?', '`p` in `a0`, `n` in `a1`, and `factor` in `fa0`.'],
    ['Which register do you take for a sum while you call other functions?', 'One of `fs0` to `fs11`, after storing its old value.'],
  ], [
    task({ id: 'dot-product', title: 'Dot product', task: 'Return the dot product of two arrays: multiply the numbers at `a0` with those at `a1`, pair by pair, and add up the products. There are `a2` pairs, possibly none. The result goes in `fa0`.', hint: 'Clear `fa0`. In each round, load one number from each array and use `fmadd.s`.', call: 'dot', doc: 'fa0 = dot product of the a2 numbers at a0 and a1', sample: 'la a0, one\nla a1, two\nli a2, 3', then: PRINT_FLOAT, body: 'fmv.w.x fa0, zero\nbeqz a2, 2f\n1:\nflw ft0, 0(a0)\nflw ft1, 0(a1)\nfmadd.s fa0, ft0, ft1, fa0\naddi a0, a0, 4\naddi a1, a1, 4\naddi a2, a2, -1\nbnez a2, 1b\n2:\nret', extra: '.data\none: .float 1, 2, 3\ntwo: .float 0.5, 1, 2', cases: [{ args: [{ floats: [1, 2, 3] }, { floats: [0.5, 1, 2] }, 3], float: 8.5 }, { args: [{ floats: [4] }, { floats: [-0.25] }, 1], float: -1 }, { args: [{ floats: [9] }, { floats: [9] }, 0], float: 0 }] }),
    task({ id: 'scale-array', title: 'Change the volume', task: 'Multiply each of the `a1` numbers at `a0` by `fa0`, and store it back. `a1` may be 0.', hint: '`flw`, `fmul.s`, `fsw`, and on to the next number.', call: 'scale', doc: 'multiply the a1 numbers at a0 by fa0', sample: 'la a0, samples\nli a1, 2\nli t0, 3\nfcvt.s.w fa0, t0', then: 'flw fa0, samples, t0\nli a7, 2\necall                   # should print 4.5', body: 'beqz a1, 2f\n1:\nflw ft0, 0(a0)\nfmul.s ft0, ft0, fa0\nfsw ft0, 0(a0)\naddi a0, a0, 4\naddi a1, a1, -1\nbnez a1, 1b\n2:\nret', extra: '.data\nsamples: .float 1.5, -2', cases: [{ args: [{ floats: [1.5, -2, 8] }, 3], floats: [0.5], after: { 0: { floats: [0.75, -1, 4] } } }, { args: [{ floats: [1, 2] }, 1], floats: [-3], after: { 0: { floats: [-3, 2] } } }, { args: [{ floats: [1, 2] }, 0], floats: [5], after: { 0: { floats: [1, 2] } } }] }),
    whole({ id: 'hunt-float-sum', title: 'Bug hunt: the lost sum', task: 'This program should print 30, the sum of the squares of 1 to 4, but it prints 2. The function `square` is correct. Repair the program.', hint: 'Which register holds the sum, and may a function change it?', begin: squares('ft0'), body: squares('fs0'), trials: [{ output: '30' }] }),
  ]),
  lesson('doubles', 'Double precision', 'Use 64 bits when 7 digits are not enough.', [
    'With the extension D, the same registers are 64 bits wide and can hold **double-precision** numbers, with about 16 digits. In C, this is a `double`. The instructions end in `.d`, and [[fld]] and [[fsd]] load and store 8 bytes:',
    demo(`flw fa0, single, t0\nfsqrt.s fa0, fa0\nli a7, 2\necall                   # print 1.4142135\nli a0, ' '\nli a7, 11\necall\nfld fa0, double, t0\nfsqrt.d fa0, fa0\nli a7, 3\necall                   # print 1.4142135623730951`, '.data\nsingle: .float 2\n.align 3                # a multiple of 8\ndouble: .double 2'),
    'Service 3 prints a double. The address must be a multiple of 8, which `.align 3` sees to, and arrays move on by 8 bytes.',
    'Everything has a counterpart: [[fadd.d]], [[fsub.d]], [[fmul.d]], [[fdiv.d]] and [[fmadd.d]] calculate, [[feq.d]], [[flt.d]] and [[fgt.d]] compare, [[fmin.d]], [[fabs.d]], [[fneg.d]], [[fsgnj.d]] and [[fclass.d]] do what you expect.',
    '**Never mix the two.** A register does not know what it holds. If you give a single to a `.d` instruction, it sees NaN. Convert first: [[fcvt.d.s]] makes a double from a single, and [[fcvt.s.d]] a single from a double. The new format comes first in the name.',
    demo('li t0, 3\nfcvt.s.w fa0, t0        # fa0 = 3\nfadd.d fa1, fa0, fa0    # wrong\nfclass.d a0, fa1        # a0 = 512\nfcvt.d.s fa0, fa0       # fa0 = 3\nfadd.d fa1, fa0, fa0    # fa1 = 6'),
    '512 means NaN. The CPU can tell because a single fills only half of the register, and the other half is set to ones. No sensible double looks like that.',
    '**Integers** convert directly, with [[fcvt.d.w]] and [[fcvt.w.d]]. A double holds every 32-bit integer exactly.',
    '**In functions**, doubles use the same registers `fa0` to `fa7`. To save `fs0`, store all 8 bytes with `fsd`. `fsw` would lose half of it.',
    '**Looking inside.** The integer registers have 32 bits, so the bits of a double go through memory in two halves, the lower one first:',
    demo('fld fa0, x, t0\naddi sp, sp, -16\nfsd fa0, 0(sp)\nlw a0, 0(sp)            # a0 = 0\nlw a1, 4(sp)            # a1 = 0x3ff80000\naddi sp, sp, 16', '.data\n.align 3\nx: .double 1.5'),
    'Bit 31 of the upper half is the sign, and bits 30 to 20 are the exponent plus 1023. In a single, the exponent is in bits 30 to 23, plus 127.',
    '**Which one?** Doubles take twice the memory, and dividing takes longer. Many microcontrollers have F but not D, and then every calculation with a double calls a slow function. On those, write `0.1f` in C, since a plain `0.1` is a double.',
  ], [
    '**Where on Earth?** Satellite receivers give positions in degrees. One degree is about 111 km. For a longitude beyond 128 degrees, the steps between two singles are 0.000015 degrees, or 1.7 m. That is a lane on a road. So maps use doubles, or integers:',
    demo("fld fa0, longitude, t0\nfcvt.s.d fa1, fa0\nfcvt.d.s fa1, fa1       # what is left of it\nfsub.d fa0, fa0, fa1\nfabs.d fa0, fa0\nfld fa2, metres, t0\nfmul.d fa0, fa0, fa2    # the error in metres\nfcvt.w.d a0, fa0, rup\nli a7, 1\necall                   # print 1", '.data\n.align 3\nlongitude: .double 151.209312\nmetres: .double 111000'),
  ], [
    ['What does `fcvt.s.d fa0, fa1` do?', 'It turns the double in `fa1` into a single in `fa0`, and rounds it.'],
    ['`fadd.d` gives NaN, though both numbers look fine. What is likely?', 'One of them is a single. It needs `fcvt.d.s` first.'],
  ], [
    task({ id: 'mean-double', title: 'A precise average', task: 'There are `a1` single-precision numbers at `a0`. Return their average as a double in `fa0`. Calculate with doubles. `a1` is at least 1.', hint: 'Load with `flw`, convert with `fcvt.d.s`, add with `fadd.d`. Convert the count with `fcvt.d.w` and divide.', call: 'mean', doc: 'fa0 = average of the a1 singles at a0, as a double', sample: 'la a0, values\nli a1, 3', then: PRINT_DOUBLE, body: 'fcvt.d.w fa0, zero\nfcvt.d.w ft1, a1\n1:\nflw ft0, 0(a0)\nfcvt.d.s ft0, ft0\nfadd.d fa0, fa0, ft0\naddi a0, a0, 4\naddi a1, a1, -1\nbnez a1, 1b\nfdiv.d fa0, fa0, ft1\nret', extra: '.data\nvalues: .float 1, 2, 4', cases: [{ args: [{ floats: [1, 2, 4] }, 3], double: 7 / 3 }, { args: [{ floats: [-1.5] }, 1], double: -1.5 }, { args: [{ floats: [16777216, 1, 1] }, 3], double: 16777218 / 3 }] }),
    task({ id: 'newton-root', title: 'A root by hand', task: 'Return the square root of the double `fa0`, without `fsqrt.d`. Start with the guess (`fa0` + 1) / 2, and improve it 30 times: the new guess is the average of the guess and `fa0` / guess. `fa0` is above 0.', hint: 'Keep the number and the guess in two registers. For the average, add, and multiply by 0.5. The constants are in memory.', call: 'root', doc: 'fa0 = square root of fa0', sample: 'li t0, 2\nfcvt.d.w fa0, t0', then: PRINT_DOUBLE, body: 'fld ft1, half, t0\nfld ft2, one, t0\nfadd.d ft0, fa0, ft2\nfmul.d ft0, ft0, ft1    # first guess\nli t0, 30\n1:\nfdiv.d ft2, fa0, ft0\nfadd.d ft0, ft0, ft2\nfmul.d ft0, ft0, ft1\naddi t0, t0, -1\nbnez t0, 1b\nfmv.d fa0, ft0\nret', extra: '.data\n.align 3\nhalf: .double 0.5\none: .double 1', avoid: ['fsqrt.d', 'fsqrt.s'], cases: [{ args: [], doubles: [2], double: Math.SQRT2 }, { args: [], doubles: [100], double: 10 }, { args: [], doubles: [0.25], double: 0.5 }, { args: [], doubles: [123456.789], double: Math.sqrt(123456.789) }] }),
    task({ id: 'exponent', title: 'The exponent', task: 'Return the exponent of the double `fa0`, in `a0`: 0 for 1, 1 for 2 and 3, -1 for 0.5. It is in bits 30 to 20 of the upper half, plus 1023. The sign may be set.', hint: 'Store `fa0` on the stack with `fsd`, and load the upper half from 4 bytes higher.', call: 'exponent', doc: 'a0 = exponent of the double fa0', sample: 'li t0, 1000\nfcvt.d.w fa0, t0', body: 'addi sp, sp, -16\nfsd fa0, 0(sp)\nlw t0, 4(sp)\naddi sp, sp, 16\nsrli t0, t0, 20\nandi t0, t0, 0x7ff\naddi a0, t0, -1023\nret', cases: [{ args: [], doubles: [1], result: 0 }, { args: [], doubles: [1000], result: 9 }, { args: [], doubles: [0.1], result: -4 }, { args: [], doubles: [-8], result: 3 }] }),
  ]),
  lesson('halves', 'Half precision', 'Store large arrays of numbers in half the memory.', [
    'A neural network can have millions of numbers, and a picture has thousands. Three digits are often enough for each. The extension **Zfh** adds numbers of 16 bits, called **half precision**. The instructions end in `.h`, and [[flh]] and [[fsh]] load and store 2 bytes:',
    demo('la t0, x\nflh fa0, 0(t0)          # fa0 = 1.5\nflh fa1, 2(t0)          # fa1 = 0.25\nfadd.h fa2, fa0, fa1    # fa2 = 1.75\nfmul.h fa3, fa0, fa1    # fa3 = 0.375\nfsh fa2, 0(t0)', '.data\n.align 1                # a multiple of 2\nx: .float16 1.5, 0.25'),
    'The names are those you know: [[fsub.h]], [[fdiv.h]], [[fsqrt.h]], [[fmadd.h]], [[fmin.h]], [[feq.h]], [[flt.h]], [[fgt.h]], [[fclass.h]], [[fmv.h]], [[fneg.h]], [[fabs.h]] and [[fsgnj.h]]. As before, never give an instruction a number of another precision.',
    '**The limits are close.** The largest number is 65504, and integers are exact only up to 2048:',
    demo('li t0, 2049\nfcvt.h.w fa0, t0        # fa0 = 2048\nli t0, 300\nfcvt.h.w fa1, t0        # fa1 = 300\nfmul.h fa1, fa1, fa1    # 90000 is too large\nfclass.h a0, fa1        # a0 = 128'),
    '128 means infinity. Conversions to and from integers are [[fcvt.h.w]] and [[fcvt.w.h]].',
    '**So calculate with singles.** Load a half, turn it into a single with [[fcvt.s.h]], and calculate as usual. Only at the end, go back with [[fcvt.h.s]]. For doubles, there are [[fcvt.d.h]] and [[fcvt.h.d]].',
    demo('la t0, x\nflh ft0, 0(t0)\nfcvt.s.h ft0, ft0\nfmul.s fa0, ft0, ft0\nli a7, 2\necall                   # print 90000', '.data\n.align 1\nx: .float16 300'),
    'Service 2 prints singles, so you need the conversion for printing, too.',
    '**The bits** fit into an integer register. [[fmv.x.h]] and [[fmv.h.x]] copy them. Bit 15 is the sign, bits 14 to 10 are the exponent plus 15, and 10 bits are left for the digits:',
    demo('li t0, 0x3c00\nfmv.h.x fa0, t0         # fa0 = 1\nfneg.h fa0, fa0\nfmv.x.h a0, fa0         # a0 = 0xffffbc00\n.option arch, +zbb\nzext.h a0, a0           # a0 = 0xbc00'),
  ], [
    '**A tiny neuron.** It multiplies each input by a weight, adds everything up, and replaces a negative sum by 0. A network is thousands of these. Its weights are halves, and the sum is a single:',
    demo('la a0, inputs\nla a1, weights\nli a2, 3\nfmv.w.x fa0, zero\n1:\nflh ft0, 0(a0)\nflh ft1, 0(a1)\nfcvt.s.h ft0, ft0\nfcvt.s.h ft1, ft1\nfmadd.s fa0, ft0, ft1, fa0\naddi a0, a0, 2\naddi a1, a1, 2\naddi a2, a2, -1\nbnez a2, 1b\nfmv.w.x ft0, zero\nfmax.s fa0, fa0, ft0\nli a7, 2\necall                   # print 1.75', '.data\n.align 1\ninputs: .float16 1, 0.5, 2\nweights: .float16 0.25, -1, 1'),
  ], [
    ['How much memory do 1000 halves take?', '2000 bytes, half of what singles need.'],
    ['Why not add up 10000 numbers with `fadd.h`?', 'Once the sum is large, small numbers get lost in rounding. Above 2048, not even 1 can be added. And 65504 is soon reached.'],
  ], [
    task({ id: 'half-sum', title: 'Add up halves', task: 'There are `a1` half-precision numbers at `a0`. Return their sum in `fa0`, in single precision. `a1` may be 0.', hint: 'Load with `flh`, convert with `fcvt.s.h`, add with `fadd.s`. The next number is 2 bytes further.', call: 'sum', doc: 'fa0 = sum of the a1 halves at a0, as a single', sample: 'la a0, values\nli a1, 3', then: PRINT_FLOAT, body: 'fmv.w.x fa0, zero\nbeqz a1, 2f\n1:\nflh ft0, 0(a0)\nfcvt.s.h ft0, ft0\nfadd.s fa0, fa0, ft0\naddi a0, a0, 2\naddi a1, a1, -1\nbnez a1, 1b\n2:\nret', extra: '.data\n.align 1\nvalues: .float16 1, 2.5, -8', cases: [{ args: [{ halves: [0x3c00, 0x4100, 0xc800] }, 3], float: -4.5 }, { args: [{ halves: [0x7800, 0x7800, 0x7800, 0x3800] }, 4], float: 98304.5 }, { args: [{ halves: [0x3c00] }, 0], float: 0 }] }),
    task({ id: 'to-halves', title: 'Shrink an array', task: 'Convert the `a2` single-precision numbers at `a0` to half precision, and store them at `a1`. `a2` is at least 1.', hint: 'The two addresses move on by different steps.', call: 'shrink', doc: 'store the a2 singles at a0 as halves at a1', sample: 'la a0, from\nla a1, to\nli a2, 2', then: 'flh fa0, to, t0\nfcvt.s.h fa0, fa0\nli a7, 2\necall                   # should print 0.5', body: '1:\nflw ft0, 0(a0)\nfcvt.h.s ft0, ft0\nfsh ft0, 0(a1)\naddi a0, a0, 4\naddi a1, a1, 2\naddi a2, a2, -1\nbnez a2, 1b\nret', extra: '.data\n.align 2\nfrom: .float 0.5, -3\nto: .float16 0, 0', cases: [{ args: [{ floats: [0.5, -3] }, { halves: [0, 0] }, 2], after: { 1: { halves: [0x3800, 0xc200] } } }, { args: [{ floats: [3.1415927, 100000, 1] }, { halves: [0, 0, 7] }, 2], after: { 1: { halves: [0x4248, 0x7c00, 7] } } }] }),
  ]),
] }
