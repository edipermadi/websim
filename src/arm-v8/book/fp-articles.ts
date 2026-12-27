import { article, type Article, type Extra, type Section } from '../../thumb2/types'
import { form as f, type Values } from './forms'
import { FP, INT_FP, example, vector as v } from './vector-article'

const ARITHMETIC = [
  v('fadd fsub', 'Floating-point add and subtract', 'Adds or subtracts two numbers, or each pair of lanes, and rounds the result once.', 'fadd: d = n + m\nfsub: d = n - m\nwith vectors: the same for each lane',
    example('fmov d1, #1.5\nfmov d2, #0.25\nfadd d0, d1, d2 // d0 = 1.75\nfsub d3, d2, d1 // d3 = -1.25\nldr q4, a\nfadd v5.4s, v4.4s, v4.4s // v5.4s = 2.0, 4.0, 6.0, 8.0', 'a: .float 1, 2, 3, 4'), {
      flags: FP, see: ['fmul', 'fmadd', 'faddp', 'fabd', 'floating-point'], notes: ['The order of additions matters, since each one rounds. `(a + b) + c` and `a + (b + c)` can differ in the last digits, so compilers do not change it on their own.', 'Subtracting nearly equal numbers leaves few correct digits: the result is exact, but it shows the errors of the operands.', 'To add up a whole vector, use [[faddp]].'],
    }),
  v('fmul fnmul', 'Floating-point multiply', 'Multiplies two numbers, or each pair of lanes. `fnmul` also changes the sign. The second factor of `fmul` can be one lane that is used for all.', 'fmul:  d = n * m\nfnmul: d = -(n * m)',
    example('fmov d1, #2.5\nfmov d2, #4.0\nfmul d0, d1, d2 // d0 = 10.0\nfnmul d3, d1, d2 // d3 = -10.0\nldr q4, a\nfmul v5.4s, v4.4s, v4.s[2] // v5.4s = 3.0, 6.0, 9.0, 12.0', 'a: .float 1, 2, 3, 4'), {
      flags: FP, see: ['fmadd', 'fmla', 'fmulx', 'fdiv'], notes: ['If you add to the product, [[fmadd]] does both in one step and rounds only once.', 'Multiplying by a power of two is exact, unless the result leaves the range.', '`fnmul` has no vector form. Use `fmul` and [[fneg]].'],
    }),
  v('fmulx', 'Floating-point multiply, extended', 'Multiplies like [[fmul]], but 0 times infinity gives 2 instead of a NaN.', 'd = n * m\n0 * infinity = 2, negative if the signs differ',
    example('fmov s1, wzr\nmov w0, #0x7f800000 // infinity\nfmov s2, w0\nfmulx s0, s1, s2 // s0 = 2.0\nfmul s3, s1, s2 // s3 = nan'), {
      flags: FP, see: ['fmul', 'frecpe', 'frsqrte'], notes: ['It is made for refining estimates with [[frecpe]] and [[frsqrte]], where 0 and infinity then come out right.'],
    }),
  v('fdiv', 'Floating-point divide', 'Divides two numbers, or each pair of lanes.', 'd = n / m',
    example('fmov d1, #1.0\nfmov d2, #8.0\nfdiv d0, d1, d2 // d0 = 0.125\nfdiv d3, d1, d4 // d3 = inf'), {
      flags: FP, see: ['fmul', 'frecpe', 'fsqrt', 'sdiv'], notes: ['Dividing by zero gives infinity and sets the bit DZC in `fpsr`. 0 / 0 gives a NaN. Neither stops the program.', 'It takes many times longer than [[fmul]]. If you divide often by the same number, multiply by its reciprocal, if a slightly different rounding is acceptable.', 'There is no instruction for the remainder. For numbers that are not too far apart, `fdiv`, [[frintz]] and [[fmsub]] calculate it.'],
    }),
  v('fsqrt', 'Square root', 'Takes the square root of a number, or of each lane.', 'd = sqrt(n)', example('fmov d1, #9.0\nfsqrt d0, d1 // d0 = 3.0\nfmov s2, #2.0\nfsqrt s3, s2 // s3 = 1.4142135\nfmov s4, #-1.0\nfsqrt s5, s4 // s5 = nan'), {
    flags: FP, see: ['frsqrte', 'fmul'], notes: ['The result is rounded correctly. It takes about as long as [[fdiv]].', 'The root of a negative number is a NaN, but that of -0 is -0.', 'For 1/sqrt(x), as for scaling a vector to length 1, [[frsqrte]] is faster and less exact.'],
  }),
  v('fmadd fmsub fnmadd fnmsub', 'Fused multiply-add', 'Multiplies two numbers and adds a third or subtracts from it. The product is exact, and only the final result is rounded.', 'fmadd:  d = a + n * m\nfmsub:  d = a - n * m\nfnmadd: d = -a - n * m\nfnmsub: d = -a + n * m',
    example('fmov d1, #3.0\nfmov d2, #4.0\nfmov d3, #0.5\nfmadd d0, d1, d2, d3 // d0 = 12.5\nfmsub d4, d1, d2, d3 // d4 = -11.5\nfnmadd d5, d1, d2, d3 // d5 = -12.5\nfnmsub d6, d1, d2, d3 // d6 = 11.5'), {
      flags: FP, see: ['fmla', 'fmul', 'fadd', 'madd'], notes: ['Look closely at the names: `fmsub` subtracts the product **from** `a`, as [[msub]] does. For n * m - a, use `fnmsub`.', 'Rounding once is more exact, but the result can differ from [[fmul]] and [[fadd]]. In C, `fma()` asks for it, and many compilers use it on their own.', 'It is the core of sums of products and of polynomials: `((a * x + b) * x + c)` takes two of them.'],
    }),
  v('fmla fmls', 'Multiply-add to the destination', 'Multiplies lanes and adds the products to the destination, or subtracts them from it. Each lane is rounded once.', 'fmla: d = d + n * m\nfmls: d = d - n * m',
    example('ldr q1, a\nldr q2, b\nmovi v0.4s, #0\nfmla v0.4s, v1.4s, v2.4s // v0.4s = 10.0, 40.0, 90.0, 160.0\nfmls v0.4s, v1.4s, v2.s[0] // v0.4s = 0.0, 20.0, 60.0, 120.0', 'a: .float 1, 2, 3, 4\nb: .float 10, 20, 30, 40'), {
      flags: FP, see: ['fmadd', 'fmul', 'faddp', 'mul-vector'], notes: ['With a lane as the last operand, it multiplies a matrix by a vector: one `fmla` for each column.', 'The scalar forms work only with a lane. For three scalars, there is [[fmadd]].', 'A result takes some cycles, and the next `fmla` on the same register waits for it. Fast loops therefore keep several sums in different registers and add them at the end.'],
    }),
  v('fabs fneg', 'Absolute value and negate', 'Clears or inverts the sign bit.', 'fabs: d = |n|\nfneg: d = -n', example('fmov d1, #-2.5\nfabs d0, d1 // d0 = 2.5\nfneg d2, d0 // d2 = -2.5\nmovi v3.4s, #0\nfneg v3.4s, v3.4s // v3.4s = 0x80000000, 0x80000000, 0x80000000, 0x80000000'), {
    see: ['fabd', 'fnmul', 'abs', 'neg'], notes: ['Only the sign bit changes, even for a NaN, so nothing is rounded and no exception occurs.', '`fneg` of 0 is -0. `0 - x` with [[fsub]] gives +0 there.'],
  }),
  v('fabd', 'Absolute difference', 'Subtracts and takes the absolute value of the result.', 'd = |n - m|', example('fmov s1, #1.0\nfmov s2, #3.5\nfabd s0, s1, s2 // s0 = 2.5'), { flags: FP, see: ['fsub', 'fabs', 'facgt', 'sabd'], notes: ['To check whether two numbers are close, compare the result with a limit.'] }),
  v('fmax fmin fmaxnm fminnm', 'Maximum and minimum', 'Gives the larger or the smaller of two numbers. The forms differ if one of them is a NaN.', 'fmax, fmaxnm: d = larger of n and m\nfmin, fminnm: d = smaller of n and m\none is a NaN:\n    fmax, fmin:     d = NaN\n    fmaxnm, fminnm: d = the other one',
    example('fmov d1, #3.0\nfmov d2, #-7.0\nfmax d0, d1, d2 // d0 = 3.0\nfmin d3, d1, d2 // d3 = -7.0\nfdiv d4, d5, d5 // d4 = nan\nfmax d6, d1, d4 // d6 = nan\nfmaxnm d7, d1, d4 // d7 = 3.0'), {
      flags: FP, see: ['fmaxp', 'fmaxv', 'fcsel', 'smax'], notes: ['`fmaxnm` and `fminnm` do what `fmax()` and `fmin()` do in C. JavaScript\'s `Math.max` is `fmax`.', '+0 counts as larger than -0.', 'Two of them limit a number to a range, without a branch.', 'With a signaling NaN, `fmaxnm` and `fminnm` give a NaN too. See [[floating-point]].'],
    }),
  v('faddp', 'Add neighbouring lanes', 'Joins two registers and adds each pair of neighbours. The scalar form adds the two lanes of one register.', 'faddp Vd, Vn, Vm: d = {n[0] + n[1], ..., m[0] + m[1], ...}\nfaddp Sd, Vn.2s:  d = n[0] + n[1]',
    example('ldr q1, a\nfaddp v0.4s, v1.4s, v1.4s // v0.4s = 3.0, 7.0, 3.0, 7.0\nfaddp s0, v0.2s // s0 = 10.0', 'a: .float 1, 2, 3, 4'), { flags: FP, see: ['fadd', 'fmaxp', 'addp', 'addv'], notes: ['There is no `faddv`. The two steps of the example add up four singles.', 'The order of the additions differs from that of a simple loop, and so may the last digits.'] }),
  v('fmaxp fminp fmaxnmp fminnmp', 'Maximum and minimum of neighbours', 'Joins two registers and keeps the larger or smaller of each pair of neighbours. The scalar form compares the two lanes of one register.', 'fmaxp Vd, Vn, Vm: d = {larger of n[0] and n[1], ..., larger of m[0] and m[1], ...}\nfmaxp Sd, Vn.2s:  d = larger of n[0] and n[1]',
    example('ldr q1, a\nldr q2, b\nfmaxp v0.4s, v1.4s, v2.4s // v0.4s = 5.0, 3.0, 9.0, 6.0\nfminp s3, v1.2s // s3 = 1.0', 'a: .float 1, 5, 3, 2\nb: .float 9, 8, -4, 6'), { flags: FP, see: ['fmax', 'fmaxv', 'faddp', 'smaxp'], notes: ['The forms with `nm` ignore a quiet NaN, as [[fmaxnm]] does.', 'For all lanes of four singles, [[fmaxv]] is shorter. For two doubles, use `fmaxp d0, v1.2d`.'] }),
  v('fmaxv fminv fmaxnmv fminnmv', 'Maximum and minimum of all lanes', 'Finds the largest or smallest of the four singles or of the halves in a register.', 'd = largest or smallest of all lanes of n', example('ldr q1, a\nfmaxv s0, v1.4s // s0 = 5.0\nfminv s2, v1.4s // s2 = -4.0', 'a: .float 1, 5, -4, 2'), { flags: FP, see: ['fmax', 'fmaxp', 'smaxv'], notes: ['The forms with `nm` ignore a quiet NaN, as [[fmaxnm]] does.', 'There is no form for doubles, which have [[fmaxp]]. In a loop over an array, keep four maxima with [[fmax]], and use this once at the end.'] }),
  v('frecpe frecps frecpx', 'Reciprocal estimate', '`frecpe` estimates 1/x to about 8 bits. `frecps` calculates a factor that makes an estimate better. `frecpx` gives a power of two near 1/x, for scaling.', 'frecpe: d = about 1 / n\nfrecps: d = 2 - n * m, rounded once\nfrecpx: d = the sign of n, the inverted exponent of n, fraction 0',
    example('fmov s1, #4.0\nfrecpe s0, s1 // s0 = 0.24951172\nfrecps s2, s0, s1 // s2 = 1.0019531\nfmul s0, s0, s2 // s0 = 0.24999905\nfrecps s2, s0, s1\nfmul s0, s0, s2 // s0 = 0.25'), {
      flags: FP, see: ['fdiv', 'frsqrte', 'fmulx', 'urecpe'], notes: ['Each round of `frecps` and [[fmul]] doubles the number of correct bits. Singles need two rounds, doubles three.', 'This can be faster than [[fdiv]] in a loop with many divisions, but the last bit may be wrong.', 'An estimate from 0 is infinity, and from infinity it is 0. `frecps` takes 0 times infinity as 0 and gives 2, so that these stay as they are with [[fmulx]].'],
    }),
  v('frsqrte frsqrts', 'Reciprocal square root estimate', '`frsqrte` estimates 1/sqrt(x) to about 8 bits, and `frsqrts` calculates a factor that makes an estimate better.', 'frsqrte: d = about 1 / sqrt(n)\nfrsqrts: d = (3 - n * m) / 2, rounded once',
    example('fmov s1, #4.0\nfrsqrte s0, s1 // s0 = 0.49902344\nfmul s2, s0, s0\nfrsqrts s2, s2, s1\nfmul s0, s0, s2 // s0 = 0.49999714\nfmul s2, s0, s0\nfrsqrts s2, s2, s1\nfmul s0, s0, s2 // s0 = 0.5'), {
      flags: FP, see: ['fsqrt', 'frecpe', 'ursqrte'], notes: ['Graphics programs use it to scale vectors to length 1.', 'Multiplied by x, the result is sqrt(x). Watch out for x = 0, where the estimate is infinity.', 'A negative number gives a NaN.'],
    }),
]

const round = '`n`: to nearest, ties to even. `a`: to nearest, ties away from zero. `p`: up. `m`: down. `z`: toward zero.'
const CONVERSIONS = [
  v('fmov', 'Floating-point move', 'Copies a floating-point register, puts a constant in one, or moves bits between a general and a floating-point register without converting them.', 'd = n\nd = constant, in every lane\nd = the bits of n',
    example('fmov d1, #1.0\nfmov d0, d1 // d0 = 1.0\nfmov x0, d1 // x0 = 0x3ff0000000000000\nfmov v2.4s, #-0.5 // v2.4s = -0.5, -0.5, -0.5, -0.5\nmov w1, #7\nfmov s3, w1 // v3.4s = 7, 0, 0, 0'), {
      see: ['scvtf', 'fcvtzs', 'movi', 'mov-vector', 'ldr-vector'], notes: ['`fmov d0, x0` copies bits. To turn the number 7 into 7.0, use [[scvtf]].', 'The constants are ±n/16 * 2^r: 0.125 to 31, for example 0.5, 1, 1.5 and 10, but not 0 or 0.1. The assembler tells you when one does not fit. For others, `ldr d0, =value` takes the bits, and `ldr d0, label` a `.double`.', 'For 0, use `fmov d0, xzr` or `movi d0, #0`. See [[movi]].', 'Writing a scalar register clears the rest of the vector. Only `fmov v0.d[1], x0` keeps the other half.'],
    }),
  v('fcvt', 'Convert precision', 'Converts between half, single and double precision.', 'd = n, rounded to the format of d', example('fmov d1, #1.5\nfcvt s0, d1 // s0 = 1.5\nfcvt h2, d1 // h2 = 0x3e00\nldr d3, x\nfcvt s4, d3 // s4 = 0.1', 'x: .double 0.1'), {
    flags: FP, see: ['fcvtl', 'fcvtxn', 'scvtf', 'floating-point'], notes: ['To a larger format, it is always exact. To a smaller one, it rounds, and a number that is too large becomes infinity.', 'All CPUs can load a half with `ldr h0`, convert it, and calculate in single precision. Calculating with halves directly needs ARMv8.2. See [[small-numbers]].'],
  }),
  v('fcvtl fcvtl2 fcvtn fcvtn2', 'Convert precision of lanes', '`fcvtl` converts lanes to the next larger format, and `fcvtn` to the next smaller one.', 'fcvtl:  d[i] = n[i], from the lower half of n\nfcvtl2: d[i] = n[i + lanes of d], from the upper half of n\nfcvtn:  lower half of d = all lanes of n; the upper half becomes 0\nfcvtn2: upper half of d = all lanes of n; the lower half stays',
    example('ldr q1, a\nfcvtl v0.2d, v1.2s // v0.2d = 1.0, 2.5\nfcvtl2 v2.2d, v1.4s // v2.2d = 3.0, -4.0\nfcvtn v3.2s, v0.2d // v3.4s = 1.0, 2.5, 0.0, 0.0\nfcvtn2 v3.4s, v2.2d // v3.4s = 1.0, 2.5, 3.0, -4.0', 'a: .float 1, 2.5, 3, -4'), { flags: FP, see: ['fcvt', 'fcvtxn', 'sshll', 'xtn'], notes: ['The names end in `l` for long and `n` for narrow. The `2` is explained in [[vectors]].'] }),
  v('fcvtxn fcvtxn2', 'Convert to single, rounding to odd', 'Converts doubles to singles so that a later rounding to an even smaller format is still correct.', 'd = n, rounded toward zero; if that is not exact, the last bit of d becomes 1', example('ldr d1, x\nfcvtxn s0, d1 // s0 = 0x3dcccccd\nldr d2, y\nfcvtxn s3, d2 // s3 = 0x3f800001\nfcvt s4, d2 // s4 = 0x3f800000', 'x: .double 0.1\ny: .double 1.00000001'), {
    flags: FP, see: ['fcvt', 'fcvtl'], notes: ['Rounding twice, from double to single and then to half, can give another result than rounding once. An odd last bit marks that something was cut off, so the second step cannot mistake it for a tie.', 'It never gives infinity from a finite number, but the largest single instead.'],
  }),
  v('scvtf ucvtf', 'Convert from integer', 'Converts a signed (`scvtf`) or unsigned (`ucvtf`) integer to floating point. With `#fbits`, the integer is a fixed-point number with that many bits after the point.', 'd = n\nwith #fbits: d = n / 2^fbits',
    example('mov w0, #-3\nscvtf d0, w0 // d0 = -3.0\nucvtf d1, w0 // d1 = 4294967293.0\nmov w1, #384\nscvtf s2, w1, #8 // s2 = 1.5\nmovi v3.4s, #5\nscvtf v3.4s, v3.4s // v3.4s = 5.0, 5.0, 5.0, 5.0'), {
      flags: INT_FP, see: ['fcvtzs', 'fmov', 'fcvt'], notes: ['A double holds every 32-bit integer exactly. A single holds them up to 2^24, and a double up to 2^53. Beyond that, the result is rounded, in the direction set in `fpcr`.', 'The size of the integer is that of the general register, and may differ from that of the result. In the vector forms, both have the same size.', 'If the integer is in memory, load it straight into a floating-point register with `ldr s0` and use `scvtf s0, s0`. That saves the way through a general register.'],
    }),
  v('fcvtzs fcvtzu', 'Convert to integer, toward zero', 'Converts to a signed (`fcvtzs`) or unsigned (`fcvtzu`) integer and drops the fraction, as a cast in C does. With `#fbits`, the result is a fixed-point number with that many bits after the point.', 'd = n, rounded toward zero and limited to the range of d\nwith #fbits: d = n * 2^fbits, rounded and limited likewise',
    example('ldr d1, x\nfcvtzs w0, d1 // w0 = -2\nfcvtzu w1, d1 // w1 = 0\nfcvtzs w2, d1, #4 // w2 = -44\nfmov v2.4s, #3.5\nfcvtzs v3.4s, v2.4s // v3.4s = 3, 3, 3, 3', 'x: .double -2.75'), {
      flags: INT_FP, see: ['fcvtns', 'frintz', 'scvtf'], notes: ['A number outside the range gives the nearest end of it, and a NaN gives 0. Both set the bit IOC in `fpsr`. On x86, such a cast gives a different value.', 'To round in another way, use [[fcvtns]] and its relatives. To stay in floating point, use [[frintz]].'],
    }),
  v('fcvtns fcvtnu fcvtas fcvtau fcvtps fcvtpu fcvtms fcvtmu', 'Convert to integer, with a chosen rounding', 'Converts to an integer. The letter after `fcvt` tells how to round, and the last one whether the result is signed or unsigned.', `d = n, rounded and limited to the range of d\n${round.replaceAll('`', '').replace(' z: toward zero.', '').replaceAll('. ', '\n').replace(/\.$/, '')}`,
    example('fmov d1, #2.5\nfcvtns w0, d1 // w0 = 2\nfcvtas w1, d1 // w1 = 3\nfcvtps w2, d1 // w2 = 3\nfcvtms w3, d1 // w3 = 2\nfmov d2, #-2.5\nfcvtms w4, d2 // w4 = -3\nfcvtnu w5, d2 // w5 = 0'), {
      flags: INT_FP, see: ['fcvtzs', 'frintn', 'scvtf'], notes: ['The letters stand for nearest, away, plus infinity and minus infinity.', '`fcvtms` is `floor()` and `fcvtps` is `ceil()`, with an integer as the result. `fcvtas` is `lround()`.', 'The rounding does not depend on `fpcr`.', 'A number outside the range gives the nearest end of it, and a NaN gives 0.'],
    }),
  v('frintn frinta frintp frintm frintz frinti frintx', 'Round to a whole number', 'Rounds to a whole number, which stays in floating point. The last letter tells how.', `d = n, rounded to a whole number\n${round.replaceAll('`', '').replaceAll('. ', '\n').replace(/\.$/, '')}\ni, x: as set in fpcr`,
    example('fmov d1, #-2.5\nfrintn d0, d1 // d0 = -2.0\nfrinta d2, d1 // d2 = -3.0\nfrintp d3, d1 // d3 = -2.0\nfrintm d4, d1 // d4 = -3.0\nfrintz d5, d1 // d5 = -2.0'), {
      flags: 'Unchanged. A signaling NaN sets the bit IOC in `fpsr`, and `frintx` sets IXC if the number was not whole. See [[fp-status]].', see: ['fcvtns', 'fcvtzs'], notes: ['In C, `frintm` is `floor()`, `frintp` is `ceil()`, `frintz` is `trunc()`, `frinta` is `round()`, `frintx` is `rint()` and `frinti` is `nearbyint()`.', 'The sign is kept: -0.3 rounds to -0.', '`frintn` rounds ties to the even neighbour, so that many of them do not add up to an error.'],
    }),
]

const COMPARE_FLAGS = 'Sets all four. Equal: `0110`. Less: `1000`. Greater: `0010`. Unordered, which means that one is a NaN: `0011`.'
const COMPARISONS = [
  v('fcmp fcmpe', 'Floating-point compare', 'Compares two numbers, or one with 0, and sets the flags for a branch or selection.', 'NZCV = n compared with m', example('fmov d1, #1.5\nfmov d2, #2.0\nfcmp d1, d2 // NZCV = 1000\ncset w0, mi // w0 = 1\nfcmp d1, #0.0 // NZCV = 0010\nfdiv d3, d4, d4 // d3 = nan\nfcmp d1, d3 // NZCV = 0011'), {
    flags: `${COMPARE_FLAGS} An unordered comparison can also set the bit IOC in \`fpsr\`.`, see: ['fccmp', 'fcsel', 'fcmeq', 'b.eq', 'cmp'],
    notes: ['Afterwards, use `eq`, `ne`, `mi` for less, `ls` for less or equal, `gt` and `ge`. With a NaN, all of these are false except `ne`, as C asks for.', '`lt` and `le` are also true if the numbers are unordered. `vs` tests for just that: `fcmp d0, d0` and `b.vs` finds a NaN.', '`fcmpe` treats every NaN as an invalid operation, and `fcmp` only a signaling one. C uses `fcmpe` for `<` and `>`, and `fcmp` for `==`.', '+0 and -0 are equal.'],
  }),
  v('fccmp fccmpe', 'Floating-point conditional compare', 'Compares only if a condition holds, and otherwise sets the flags to a constant. This joins several conditions without branches.', 'if cond: NZCV = n compared with m\nelse:    NZCV = nzcv', example('// is 1 <= d0 and d0 <= 2 ?\nfmov d0, #1.5\nfmov d1, #1.0\nfmov d2, #2.0\nfcmp d0, d1 // NZCV = 0010\nfccmp d0, d2, #2, ge // NZCV = 1000\ncset w0, ls // w0 = 1'), {
    flags: `If the condition holds: ${COMPARE_FLAGS[0].toLowerCase()}${COMPARE_FLAGS.slice(1)} Otherwise the flags are the constant. An unordered comparison can also set the bit IOC in \`fpsr\`.`, see: ['fcmp', 'fcsel', 'ccmp'],
    notes: ['Choose the constant so that the last condition is false. In the example, 2 means greater.', 'The bits of the constant are N, Z, C and V, with N as 8.', '`fccmpe` treats every NaN as an invalid operation, as [[fcmpe]] does.'],
  }),
  v('fcsel', 'Floating-point conditional select', 'Copies one of two registers, depending on a condition.', 'd = cond ? n : m', example('fmov d1, #1.5\nfmov d2, #4.0\nfcmp d1, d2\nfcsel d0, d1, d2, mi // d0 = 1.5\nfcsel d3, d1, d2, gt // d3 = 4.0'), { see: ['fcmp', 'csel', 'fmax', 'bsl'], notes: ['Both values are calculated beforehand, and there is no branch to predict.', 'The flags may also come from [[cmp]].', 'With vectors, make a mask with [[fcmgt]] and choose with [[bsl]].'] }),
  v('fcmeq fcmgt fcmge fcmlt fcmle', 'Compare lanes', 'Compares each pair of lanes, or each lane with 0. A lane becomes all ones if the comparison is true, and 0 if not.', 'd = (n compared with m or 0) ? all ones : 0', example('ldr q1, a\nldr q2, b\nfcmgt v0.4s, v1.4s, v2.4s // v0.4s = 0, -1, 0, 0\nfcmge v3.4s, v1.4s, v2.4s // v3.4s = 0, -1, -1, 0\nfcmlt v4.4s, v1.4s, #0.0 // v4.4s = 0, 0, 0, -1', 'a: .float 1, 5, 3, -2\nb: .float 2, 4, 3, 0'), {
    flags: 'Unchanged. A NaN can set the bit IOC in `fpsr`; see [[fp-status]].', see: ['bsl', 'facgt', 'fcmp', 'cmeq'], notes: ['`fcmlt` and `fcmle` exist only with 0. To compare two registers, exchange them and use `fcmgt` or `fcmge`.', 'With a NaN, every comparison is false. `fcmeq v0.4s, v1.4s, v1.4s` finds the lanes that are **not** a NaN.', 'The mask goes to [[bsl]] to choose between two results, or to [[and-vector]] to keep some lanes and clear others.'],
  }),
  v('facgt facge', 'Compare absolute values', 'Compares the absolute values of lanes. A lane becomes all ones if the comparison is true, and 0 if not.', 'facgt: d = |n| > |m| ? all ones : 0\nfacge: d = |n| >= |m| ? all ones : 0', example('ldr q1, a\nldr q2, b\nfacgt v0.4s, v1.4s, v2.4s // v0.4s = -1, 0, 0, 0\nfacge v3.4s, v1.4s, v2.4s // v3.4s = -1, 0, -1, 0', 'a: .float -3, 1, -2, 0\nb: .float 2, -5, 2, 1'), { flags: 'Unchanged. A NaN can set the bit IOC in `fpsr`; see [[fp-status]].', see: ['fcmeq', 'fabs', 'fabd'], notes: ['For less, exchange the two operands.'] }),
]

/** Loads and stores of floating-point registers, whose forms are not in the table of vector instructions. */
const memory = (names: string, title: string, about: string, forms: Article['forms'], operation: string, code: string, extra: Extra): Article =>
  article(names, title, about, forms, operation, code, { on: 'neon', id: `${names.split(' ')[0]}-vector`, ...extra })
const SIZES = 'also `Bt`, `Ht`, `St` and `Qt`'
const SCALED = '`amount` is 0, or the one that fits the size: 1 for `Ht`, 2 for `St`, 3 for `Dt`, 4 for `Qt`'
const others = (op: string, rest: string) => 'bhsq'.split('').map((c) => `${op} ${c}4, ${rest}`)
const single = (op: string) => {
  const S: Values = { imm: ['8', '32760'] }
  const I: Values = { imm: ['7', '-256'] }
  const A: Values = { amount: ['3', '3'], extend: ['uxtw', 'sxtw'] }
  return [
    f(`${op} Dt, [Xn|SP {, #imm}]`, `${SIZES}; \`imm\` goes from 0 to 4095 times the size, in steps of the size`, { values: S, more: others(op, '[x1]') }),
    f(`${op} Dt, [Xn|SP, #imm]!`, `${SIZES}; \`imm\` goes from -256 to 255; \`Xn\` becomes the new address`, { values: I, more: others(op, '[x1, #7]!') }),
    f(`${op} Dt, [Xn|SP], #imm`, `${SIZES}; \`imm\` goes from -256 to 255; it is added to \`Xn\` afterwards`, { values: I, more: others(op, '[x1], #7') }),
    f(`${op} Dt, [Xn|SP, Xm {, lsl #amount}]`, `${SIZES}; ${SCALED}`, { values: A, more: others(op, '[x1, x2]') }),
    f(`${op} Dt, [Xn|SP, Wm, extend {#amount}]`, `${SIZES}; \`extend\` is \`uxtw\` or \`sxtw\`; ${SCALED}`, { values: A, more: others(op, '[x1, w2, uxtw]') }),
  ]
}
const near = (op: string) => f(`${op} Dt, [Xn|SP {, #imm}]`, `${SIZES}; \`imm\` goes from -256 to 255`, { values: { imm: ['7', '-256'] }, more: others(op, '[x1]') })
const pair = (op: string) => {
  const values: Values = { imm: ['8', '-512'] }
  const limits = 'also `St` and `Qt`; `imm` goes from -64 to 63 times the size, in steps of the size'
  const more = (rest: string) => ['s', 'q'].map((c) => `${op} ${c}4, ${c}5, ${rest}`)
  return [f(`${op} Dt, Dt2, [Xn|SP {, #imm}]`, limits, { values, more: more('[x1]') }), ...(op.includes('n') ? [] : [f(`${op} Dt, Dt2, [Xn|SP, #imm]!`, `${limits}; \`Xn\` becomes the new address`, { values, more: more('[x1, #16]!') }), f(`${op} Dt, Dt2, [Xn|SP], #imm`, `${limits}; it is added to \`Xn\` afterwards`, { values, more: more('[x1], #16') })])]
}
const LOADS = [
  memory('ldr ldur', 'Load a floating-point or vector register', 'Loads 1, 2, 4, 8 or 16 bytes, depending on the letter of the register, and clears the rest of the vector.', [
    ...single('ldr'), f('ldr Dt, label', 'also `St` and `Qt`; label within 1 MB before or after, at a multiple of 4', { more: ['ldr s4, .', 'ldr q4, .'] }), f('ldr Dt, =value', 'also `St` and `Qt`; the bits of the register as a number', { values: { value: ['1', '2'] }, more: ['ldr s4, =1', 'ldr q4, =1'] }), near('ldur'),
  ], 'Vt = 0\nBt = mem8[address]\nHt = mem16[address]\nSt = mem32[address]\nDt = mem64[address]\nQt = mem128[address]', example('ldr d0, x // d0 = 2.5\nadr x1, y\nldr q1, [x1], #16 // v1.4s = 1.0, 2.0, 3.0, 4.0\nldur s2, [x1, #-4] // s2 = 4.0\nldr b3, [x1] // v3.16b = 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0', 'x: .double 2.5\ny: .float 1, 2, 3, 4\nz: .byte 9, 8'), {
    see: ['str-vector', 'ldp-vector', 'ld1', 'fmov'], notes: ['The bits are copied as they are. A `.float` belongs in an `s` register and a `.double` in a `d` register. [[fcvt]] converts between them.', '`ldr d0, =value` takes the bits, not the number: for 2.5, write `ldr d0, =0x4004000000000000`, or put `.double 2.5` at a label.', 'The assembler picks `ldur` by itself when an offset is negative or no multiple of the size.', 'The addressing modes are those of the general registers. See [[memory]].'],
  }),
  memory('str stur', 'Store a floating-point or vector register', 'Stores the low 1, 2, 4, 8 or 16 bytes of a vector register, depending on the letter of its name.', [...single('str'), near('stur')], 'mem8[address] = Bt\nmem16[address] = Ht\nmem32[address] = St\nmem64[address] = Dt\nmem128[address] = Qt',
    example('ldr x1, =x\nfmov d0, #2.0\nstr d0, [x1], #8\nldr x2, [x1, #-8] // x2 = 0x4000000000000000\nmovi v1.16b, #7\nstr q1, [x1]\nldr w3, [x1, #12] // w3 = 0x07070707\nret\n.bss\n.balign 16\nx: .space 32'), { see: ['ldr-vector', 'stp-vector', 'ld1'], notes: ['Nothing is converted. The memory holds what the register holds.', 'To store a lane other than the first, use [[st1]].', 'The addressing modes are those of the general registers. See [[memory]].'] }),
  memory('ldp ldnp', 'Load a pair of vector registers', 'Loads two registers from neighbouring places in memory. `ldnp` also tells the CPU that the data will not be needed again soon.', [...pair('ldp'), pair('ldnp')[0]], 'Dt = mem64[address]\nDt2 = mem64[address + 8]\nwith St and Qt: 4 or 16 bytes each', example('adr x1, x\nldp d0, d1, [x1] // d1 = -2.0\nldp s2, s3, [x1, #16] // s3 = 4.0', 'x: .double 1, -2\ny: .float 3, 4'), { see: ['stp-vector', 'ldr-vector', 'ld1', 'calls'], notes: ['`ldp q0, q1, [x1], #32` loads 32 bytes at once and is a good choice for copying.', 'The two registers must be different.', 'It has no form for `Bt` and `Ht`.'] }),
  memory('stp stnp', 'Store a pair of vector registers', 'Stores two registers at neighbouring places in memory. `stnp` also tells the CPU that the data will not be needed again soon.', [...pair('stp'), pair('stnp')[0]], 'mem64[address] = Dt\nmem64[address + 8] = Dt2\nwith St and Qt: 4 or 16 bytes each', example('fmov d8, #1.0\nfmov d9, #2.0\nstp d8, d9, [sp, #-16]!\nldp d0, d1, [sp], #16 // d1 = 2.0'), { see: ['ldp-vector', 'str-vector', 'calls'], notes: ['A function that uses `v8` to `v15` must save their low halves first: `stp d8, d9, [sp, #-16]!`. See [[calls]].', '`stp q0, q0, [x0]` fills 32 bytes, for example with 0 from [[movi]].'] }),
]

export const FP_SECTIONS: Section[] = [
  { title: 'Floating-point arithmetic', articles: ARITHMETIC }, { title: 'Floating-point moves and conversions', articles: CONVERSIONS }, { title: 'Floating-point comparisons', articles: COMPARISONS }, { title: 'Loads and stores of vector registers', articles: LOADS },
]
