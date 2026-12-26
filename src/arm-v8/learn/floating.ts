import type { Unit } from '../../learn/types'
import { demo, lesson, task } from './frame'

const PRINT_D = 'svc #6                  // print d0'

export const FLOATING: Unit = { title: 'Floating point', level: 'Intermediate', lessons: [
  lesson('floats', 'Calculating with fractions', 'Use the registers for floating-point numbers, and convert from and to integers.', [
    'For numbers with a fraction, ARMv8 has 32 more registers. As `d0` to `d31`, each holds a **double**: 64 bits, with about 15 correct digits. As `s0` to `s31`, the same registers hold a **single** of 32 bits, with about 7 digits. In C these are `double` and `float`.',
    demo('fmov d1, #2.0\nfmov d2, #0.5\nfadd d0, d1, d2         // d0 = 2.5\nfsub d3, d1, d2         // d3 = 1.5\nfmul d4, d0, d0         // d4 = 6.25\nfdiv d5, d1, d0         // d5 = 0.8\nfsqrt d6, d4            // d6 = 2.5\nsvc #6                  // print 2.5'),
    'The names are those you know with an `f` in front: [[fadd]], `fsub`, [[fmul]], [[fdiv]] and [[fsqrt]]. `svc #6` prints the double in `d0`, and `svc #5` the single in `s0`.',
    '**Constants.** [[fmov]] can hold only simple values, such as 0.5, 1.0, 10.0 or -3.25. Put others in memory, with `.double` or `.float`, and load them. `ldr d0, label` reads from the code nearby. All loads and stores you know work with these registers too.',
    demo('ldr d0, pi\nldr x1, =radius\nldr d1, [x1]\nfmul d1, d1, d1\nfmul d0, d0, d1         // d0 = 28.274333882308138', '.balign 8\npi: .double 3.141592653589793\n.data\nradius: .double 3.0'),
    '**Conversion.** An integer must be converted before you calculate with it. [[scvtf]] turns a signed integer into a floating-point number, and `ucvtf` an unsigned one. [[fcvtzs]] goes back and drops the fraction:',
    demo('mov x1, #7\nscvtf d1, x1            // d1 = 7.0\nfmov d2, #2.0\nfdiv d0, d1, d2         // d0 = 3.5\nfcvtzs x0, d0           // x0 = 3'),
    'Between a single and a double, [[fcvt]] converts. Never mix them in one instruction.',
    '**Functions** take floating-point arguments in `d0` to `d7`, counted separately from `x0` to `x7`, and return a result in `d0`. They must keep `d8` to `d15`, and may change the others.',
  ], [
    '**Temperatures.** From Fahrenheit to Celsius: subtract 32, then multiply by 5 / 9. Compilers calculate 5 / 9 in advance, because a multiplication is much faster than a division:',
    demo('fmov d1, #20.0\nfadd d0, d1, d1\nfadd d0, d0, d1\nfmov d2, #8.0\nfadd d0, d0, d2         // d0 = 68.0\nfmov d2, #31.0\nfsub d0, d0, d2\nfmov d2, #1.0\nfsub d0, d0, d2         // d0 = 36.0\nldr d2, factor\nfmul d0, d0, d2\nsvc #6                  // print 20', '.balign 8\nfactor: .double 0.5555555555555556'),
  ], [
    ['Why does `fadd d0, d0, x1` not work?', '`x1` holds an integer, whose bits mean something else. Convert it with `scvtf` first.'],
    ['What is in `x0` after `fcvtzs x0, d0` if `d0` is -2.7?', '-2. The `z` stands for zero: it rounds toward 0.'],
  ], [
    task({ id: 'hypotenuse', title: 'Pythagoras', task: 'Return the square root of d0² + d1² in `d0`.', hint: 'Two `fmul`, one `fadd` and `fsqrt`.', call: 'hypotenuse', doc: 'd0 = square root of d0 * d0 + d1 * d1', sample: 'fmov d0, #3.0\nfmov d1, #4.0', then: PRINT_D, body: 'fmul d0, d0, d0\nfmul d1, d1, d1\nfadd d0, d0, d1\nfsqrt d0, d0\nret', cases: [{ args: [], doubles: [3, 4], double: 5 }, { args: [], doubles: [0, 0], double: 0 }, { args: [], doubles: [1, 1], double: Math.SQRT2 }] }),
    task({ id: 'mean', title: 'Average as a double', task: 'Return the average of the `x1` signed doublewords at `x0` as a double in `d0`. There is at least one.', hint: 'Add them as integers. Convert the sum and the count with `scvtf`, then divide.', call: 'mean', doc: 'd0 = average of the x1 doublewords at x0', sample: 'ldr x0, =values\nmov x1, #4', then: PRINT_D, body: 'mov x2, #0\nmov x3, x1\n1:\nldr x4, [x0], #8\nadd x2, x2, x4\nsubs x3, x3, #1\nb.ne 1b\nscvtf d0, x2\nscvtf d1, x1\nfdiv d0, d0, d1\nret', extra: '.data\nvalues: .xword 1, 2, 3, 4', cases: [{ args: [[1, 2, 3, 4], 4], double: 2.5 }, { args: [[-7], 1], double: -7 }, { args: [[1, 0, 0], 3], double: 1 / 3 }] }),
  ]),
  lesson('float-choices', 'Comparing floating-point numbers', 'Compare, choose, and know infinity and NaN.', [
    '[[fcmp]] compares two floating-point numbers and sets the same flags as `cmp`. The branches and `csel` work afterwards as usual. [[fcsel]] chooses between two floating-point registers:',
    demo('fmov d1, #2.5\nfmov d2, #-1.0\nfcmp d1, d2\nfcsel d0, d1, d2, gt    // d0 = 2.5\ncset x0, mi             // x0 = 0\nfcmp d2, #0.0\ncset x1, mi             // x1 = 1'),
    '**Smaller and larger** have instructions of their own, [[fmax]] and `fmin`. [[fabs]] drops the sign, `fneg` changes it, and [[fabd]] gives the distance of two numbers:',
    demo('fmov d1, #2.5\nfmov d2, #-4.0\nfmax d0, d1, d2         // d0 = 2.5\nfabs d3, d2             // d3 = 4.0\nfneg d4, d1             // d4 = -2.5\nfabd d5, d1, d2         // d5 = 6.5'),
    '**Rounding errors.** Most fractions have no exact form in binary, just as 1/3 has none in decimal. So 0.1 + 0.2 is not quite 0.3. Do not test for equality. Test whether the distance is small:',
    demo('ldr d1, tenth\nfadd d2, d1, d1\nfadd d0, d2, d1         // d0 = 0.30000000000000004\nldr d3, three\nfcmp d0, d3\ncset x0, eq             // x0 = 0\nfabd d4, d0, d3\nldr d5, small\nfcmp d4, d5\ncset x1, mi             // x1 = 1', '.balign 8\ntenth: .double 0.1\nthree: .double 0.3\nsmall: .double 1e-9'),
    '**Special values.** A division by 0 gives **infinity**, `inf`. 0 / 0 and the square root of a negative number give **NaN**, not a number. A NaN makes every further result NaN. It is not equal to anything, even itself:',
    demo('fmov d1, #1.0\nfmov d2, xzr            // d2 = 0.0\nfdiv d0, d1, d2         // d0 = inf\nfdiv d3, d2, d2\nfcmp d3, d3\ncset x0, vs             // x0 = 1'),
    '`vs` is true if one operand was a NaN. This is also why you should use `mi` for "less" and `ls` for "less or equal" after `fcmp`: they are false for a NaN, while `lt` and `le` are true. `gt` and `ge` are fine.',
    '`fcmpe` is a variant that also notes an error for any NaN, and [[fccmp]] compares only if a condition holds, as [[ccmp]] does.',
  ], [
    '**Is it time to stop?** Many calculations get closer to the answer step by step. The loop ends when a step changes almost nothing. This finds the square root of 2 as people did 4000 years ago: take the average of x and 2 / x.',
    demo('fmov d1, #2.0\nfmov d0, d1             // first guess\nldr d3, small\nfmov d4, #0.5\n1:\nfmov d2, d0\nfdiv d0, d1, d2\nfadd d0, d0, d2\nfmul d0, d0, d4         // the average\nfabd d2, d0, d2         // how much it changed\nfcmp d2, d3\nb.gt 1b\nsvc #6                  // print 1.414213562373095', '.balign 8\nsmall: .double 1e-12'),
  ], [
    ['How do you test whether `d0` is a NaN?', 'Compare it with itself: `fcmp d0, d0`. Then `vs` holds.'],
    ['Why not test 0.1 + 0.2 for equality with 0.3?', 'Each of the three is rounded, and the errors do not cancel out.'],
  ], [
    task({ id: 'clamp-double', title: 'Keep it in range', task: 'Return `d0`, but at least `d1` and at most `d2`.', hint: 'One `fmax` and one `fmin`.', call: 'clamp', doc: 'd0 = d0, limited to the range from d1 to d2', sample: 'fmov d0, #12.0\nfmov d1, #0.5\nfmov d2, #10.0', then: PRINT_D, body: 'fmax d0, d0, d1\nfmin d0, d0, d2\nret', cases: [{ args: [], doubles: [12, 0.5, 10], double: 10 }, { args: [], doubles: [-3, 0.5, 10], double: 0.5 }, { args: [], doubles: [7.25, 0.5, 10], double: 7.25 }] }),
    task({ id: 'largest-double', title: 'The largest double', task: 'Return the largest of the `x1` doubles at `x0` in `d0`. There is at least one, and none is a NaN.', hint: 'Load with `ldr d1, [x0], #8`, and keep the larger one with `fmax`.', call: 'largest', doc: 'd0 = largest of the x1 doubles at x0', sample: 'ldr x0, =values\nmov x1, #3', then: PRINT_D, body: 'ldr d0, [x0]\n1:\nldr d1, [x0], #8\nfmax d0, d0, d1\nsubs x1, x1, #1\nb.ne 1b\nret', extra: '.data\nvalues: .double 1.5, 8.25, -3.0', cases: [{ args: [{ doubles: [1.5, 8.25, -3] }, 3], double: 8.25 }, { args: [{ doubles: [-0.5, -0.25] }, 2], double: -0.25 }, { args: [{ doubles: [-9] }, 1], double: -9 }] }),
  ]),
  lesson('float-details', 'Rounding and precision', 'Round as you need, calculate polynomials, and look inside a number.', [
    '**Which way to round?** Converting to an integer means choosing. Each direction has its letter:',
    { table: [['Letter', 'Direction', '2.5 becomes', '-2.5 becomes', 'To integer', 'Stays floating point'], ['`z`', 'toward 0', '2', '-2', '[[fcvtzs]]', '[[frintz]]'], ['`m`', 'down', '2', '-3', '`fcvtms`', '`frintm`'], ['`p`', 'up', '3', '-2', '`fcvtps`', '`frintp`'], ['`a`', 'nearest; halves away from 0', '3', '-3', '`fcvtas`', '`frinta`'], ['`n`', 'nearest; halves to the even number', '2', '-2', '[[fcvtns]]', '`frintn`']] },
    demo('ldr d1, x\nfcvtzs x0, d1           // x0 = -2\nfcvtms x1, d1           // x1 = -3\nfcvtas x2, d1           // x2 = -3\nfrintm d0, d1           // d0 = -3.0\nfrinta d2, d1           // d2 = -3.0\nfcvtns x3, d1           // x3 = -2', '.balign 8\nx: .double -2.5'),
    'The last letter of the integer forms is `s` for signed or `u` for unsigned. A number that does not fit gives the nearest limit, and a NaN gives 0.',
    '**Multiply and add in one.** [[fmadd]] calculates a × b + c and rounds only once. That is faster and more exact. Its relatives change signs: `fmsub` is c - a × b, and `fnmsub` is a × b - c. [[fmul|fnmul]] gives -(a × b).',
    demo('fmov d1, #3.0\nfmov d2, #4.0\nfmov d3, #0.5\nfmadd d0, d1, d2, d3    // d0 = 12.5\nfmsub d4, d1, d2, d3    // d4 = -11.5\nfnmul d5, d1, d2        // d5 = -12.0'),
    '**Polynomials.** Libraries calculate sine or logarithm with formulas such as ax² + bx + c. Written as (ax + b)x + c, each step is one `fmadd`. This is called Horner\'s method.',
    demo('fmov d0, #2.0           // x\nfmov d1, #3.0           // a\nfmov d2, #-1.0          // b\nfmov d3, #0.5           // c\nfmadd d4, d1, d0, d2    // d4 = 5.0\nfmadd d0, d4, d0, d3    // d0 = 10.5'),
    '**Inside a number.** [[fmov]] between `x0` and `d0` copies the bits without converting. A double has a sign bit, 11 bits of exponent and 52 bits of fraction. With [[ubfx]], you can take it apart:',
    demo('fmov d0, #8.0\nfmov x0, d0             // x0 = 0x4020000000000000\nubfx x1, x0, #52, #11   // the exponent, plus 1023\nsub x1, x1, #1023       // x1 = 3'),
    'So 8.0 is 1.0 × 2³. The register `fpsr` collects events such as rounding and division by 0; [[mrs]] reads it. [[fp-status|This chapter]] has the details.',
  ], [
    '**Money.** A program must round 2.675 to cents. Multiply by 100, round, and look at the result. It gives 267 and not 268, because 2.675 in binary is slightly less than it looks. This is why banks calculate in whole cents:',
    demo('ldr d0, price\nfmov d1, #10.0\nfmul d0, d0, d1\nfmul d0, d0, d1\nfcvtzs x0, d0\nsvc #2                  // print 267', '.balign 8\nprice: .double 2.675'),
  ], [
    ['What is the difference between `fmov x0, d0` and `fcvtzs x0, d0`?', 'The first copies the 64 bits as they are. The second gives the integer that the number stands for.'],
    ['Why does `fmadd` give a more exact result than `fmul` and `fadd`?', 'It rounds once at the end. The two instructions round twice.'],
  ], [
    task({ id: 'polynomial', title: 'Any polynomial', task: 'The coefficients of a polynomial are `x1` doubles at `x0`, the one with the highest power first. Return its value for x = `d0`, in `d0`. For 2, 3, 4 that is 2x² + 3x + 4. There is at least one.', hint: 'Start with the result 0. For each coefficient: result = result × x + coefficient.', call: 'polynomial', doc: 'd0 = polynomial with x1 coefficients at x0, for x = d0', sample: 'ldr x0, =values\nmov x1, #3\nfmov d0, #2.0', then: PRINT_D, body: 'fmov d1, xzr            // result\n1:\nldr d2, [x0], #8\nfmadd d1, d1, d0, d2\nsubs x1, x1, #1\nb.ne 1b\nfmov d0, d1\nret', extra: '.data\nvalues: .double 2.0, 3.0, 4.0', needs: ['fmadd'], cases: [{ args: [{ doubles: [2, 3, 4] }, 3], doubles: [2], double: 18 }, { args: [{ doubles: [5] }, 1], doubles: [100], double: 5 }, { args: [{ doubles: [1, 0, 0, -1] }, 4], doubles: [0.5], double: -0.875 }] }),
    task({ id: 'round-nearest', title: 'Round to an integer', task: 'Return `s0`, a single, rounded to the nearest integer in `x0`. Halves go away from 0: 2.5 becomes 3 and -2.5 becomes -3.', hint: 'One instruction does all of it. Look for the letter `a`.', call: 'round', doc: 'x0 = s0, rounded to the nearest integer', sample: 'fmov s0, #2.5', body: 'fcvtas x0, s0\nret', cases: [{ args: [], singles: [2.5], result: 3 }, { args: [], singles: [-2.5], result: -3 }, { args: [], singles: [7.25], result: 7 }, { args: [], singles: [-0.25], result: 0 }] }),
  ]),
] }
