// Regenerates tests/fixtures/encodings-a64-simd.json with GNU as and objdump.
// Usage: node tests/generate-encodings-a64-simd.mjs   (needs aarch64-linux-gnu binutils)
// `texts` holds [source, machine code or error]. `words` holds [machine code, disassembly], or null
// in place of the disassembly for words that are no instruction of ARMv8.0-A, its atomics (ARMv8.1), AES and SHA, or half precision and dot products (ARMv8.2).
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'simd-'))
const [S, O, B] = ['a.s', 'a.o', 'a.bin'].map((f) => join(dir, f))

/** Assembles one instruction per line, and gives the word or the error of each. */
function assemble(lines) {
  const args = ['-march=armv8-a+crc+lse+crypto+fp16+dotprod', '-o', O, S]
  const word = (list) => {
    writeFileSync(S, list.join('\n') + '\n')
    return spawnSync('aarch64-linux-gnu-as', args, { encoding: 'utf8', maxBuffer: 1e9 })
  }
  const errors = new Map()
  for (const m of word(lines).stderr.matchAll(/a\.s:(\d+): (Error: .*|Warning: .*unpredictable.*)/g)) if (!errors.has(+m[1])) errors.set(+m[1], m[2])
  const second = word(lines.map((l, k) => (errors.has(k + 1) ? 'nop' : l)))
  if (second.status) throw new Error(second.stderr.slice(0, 500))
  execFileSync('aarch64-linux-gnu-objcopy', ['-O', 'binary', '-j', '.text', O, B])
  const code = readFileSync(B)
  return lines.map((_, k) => errors.get(k + 1) ?? code.readUInt32LE(4 * k))
}

// ---- random words from every class ----
let seed = 12345
const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (t ^ (t >>> 14)) >>> 0 }
const source = readFileSync(new URL('../src/arm-v8/simd.ts', import.meta.url), 'utf8')
const memory = ['size:2 111 1 opc:8 x:19', 'opc:2 101 1 0 x:25', 'opc:2 0111 00 x:24']
const classes = [...source.slice(source.indexOf('export const LAYOUTS'), source.indexOf('export type Layout')).matchAll(/^ {2}\w+: '(.*)'/gm)].map((m) => m[1]).concat(memory, ['x:3 01111 x:24', 'x:3 11111 x:24', 'x:3 01110 x:24', 'x:3 11110 x:24', '0 x:1 00110 x:25'])
const words = new Set()
// Lists of registers move the address on by a constant when Rm is 31, so that value gets a class of its own.
classes.push(...classes.filter((c) => /00110[01]/.test(c) && c.includes('Rm:5')).map((c) => c.replace('Rm:5', '11111')))
for (const c of classes) for (let n = 0; n < (/00110[01]|11110 immh/.test(c) ? 80000 : 12000); n++) words.add(parseInt(c.split(' ').map((t) => (t.includes(':') ? (random() >>> (32 - Math.min(31, +t.split(':')[1]))).toString(2).padStart(+t.split(':')[1], '0') : t)).join(''), 2))
const list = [...words]
writeFileSync(B, Buffer.from(Uint32Array.from(list).buffer))
const texts = [...execFileSync('aarch64-linux-gnu-objdump', ['-D', '-z', '-b', 'binary', '-m', 'aarch64', B], { encoding: 'utf8', maxBuffer: 1e9 }).matchAll(/^ +[\da-f]+:\t\S+ \t(.*)$/gm)].map((m) => m[1].replace(/\s*(\/\/|;).*/, '').replace('\t', ' ').replace(/ ([\da-f]+) <.*>$|, (0x[\da-f]+) <.*$/, (all) => all).trim())
if (texts.length !== list.length) throw new Error(`${texts.length} lines for ${list.length} words`)
// Literal loads show an absolute address; make it relative again.
const again = assemble(texts.map((t, k) => (/^ldr.*, 0x[\da-f]+( <.*)?$/.test(t) ? t.replace(/0x[\da-f]+( <.*)?$/, (a) => `. + ${parseInt(a, 16) - 4 * k}`) : t)))
/** At most three of each combination of name and operand types. */
const seen = new Map()
const kept = []
list.forEach((w, k) => {
  if (/unpredictable/.test(String(again[k]))) return
  const known = again[k] === w && texts[k][0] !== '.'
  // Fields that do not matter: neither is wrong.
  if (!known && typeof again[k] === 'number' && texts[k][0] !== '.') return
  const literal = /^ldr.*, 0x[\da-f]+( <.*)?$/.test(texts[k])
  const key = known ? texts[k].replace(/v(\d+)(\.\w+)-v(\d+)/, (_, a, t, b) => `${((b - a) & 31) + 1} of ${t}`).replace(/(?<=\b[bhsdqvxw])\d+|0x[\da-f]+|(?<=#)-?[\d.e+-]+|(?<=\[)\d+(?=\])|\b(eq|ne|cs|cc|mi|pl|vs|vc|hi|ls|ge|lt|gt|le|al|nv)\b/g, '?').replace(/xzr|wzr/g, (r) => r[0] + '?') : `no ${(w >>> 21).toString(2)} ${(w >>> 10) & 63}`
  const n = seen.get(key) ?? 0
  seen.set(key, n + 1)
  if (n < (known ? 3 : 1)) kept.push([w.toString(16).padStart(8, '0'), known ? (literal ? texts[k].replace(/0x[\da-f]+( <.*)?$/, (a) => `. + ${parseInt(a, 16) - 4 * k}`) : texts[k]) : null])
})
const none = kept.filter((x) => !x[1])
const some = [...kept.filter((x) => x[1]), ...none.filter((_, k) => k % Math.ceil(none.length / 3000) === 0)]

// ---- texts ----
const all = (...lists) => lists.reduce((done, l) => done.flatMap((d) => l.map((x) => d + x)), [''])
const T = ['8b', '16b', '4h', '8h', '2s', '4s', '1d', '2d']
const cases = []
const add = (...c) => cases.push(...c)
const three = ['add', 'sub', 'mul', 'mla', 'shadd', 'sqadd', 'cmgt', 'cmhi', 'cmeq', 'cmtst', 'sshl', 'sqrshl', 'smax', 'umaxp', 'addp', 'sabd', 'uaba', 'pmul', 'sqdmulh', 'and', 'eor', 'bsl', 'orn', 'fadd', 'fmul', 'fmla', 'fcmge', 'facgt', 'fmaxnmp', 'frecps', 'fabd', 'zip1', 'uzp2', 'trn1', 'fmulx']
for (const op of three) { add(...T.map((t) => `${op} v0.${t}, v1.${t}, v2.${t}`), ...[...'bhsdq'].map((r) => `${op} ${r}3, ${r}4, ${r}5`), `${op} v0.4s, v1.4s, v2.8h`, `${op} v0.4s, v1.4s`, `${op} v0.4s, v1.4s, v2.4s, v3.4s`) }
for (const op of ['saddl', 'uaddw', 'subhn', 'raddhn', 'smlal', 'sqdmull', 'pmull', 'umull', 'uabal']) for (const s of ['', '2']) add(...all([`${op}${s} v0.`], ['8h', '4s', '2d', '8b', '16b', '4h', '8h', '2s', '4s', '1q'], [', v1.'], ['8b', '16b', '4h', '8h', '2s', '4s', '1d'], [', v2.'], ['8b', '16b', '4h', '8h', '4s', '2s']).filter((_, k) => k % 7 === 3))
for (const op of ['abs', 'neg', 'cnt', 'clz', 'cls', 'not', 'mvn', 'rbit', 'rev64', 'rev32', 'rev16', 'sqabs', 'suqadd', 'fabs', 'fneg', 'fsqrt', 'frinta', 'frinti', 'fcvtzs', 'fcvtau', 'scvtf', 'frecpe', 'frecpx', 'urecpe', 'xtn', 'saddlp', 'addv', 'saddlv', 'fmaxv', 'fcvtl', 'fcvtn', 'fcvtxn', 'sqxtn', 'sqxtun2', 'uxtl', 'sxtl2']) add(...T.map((t) => `${op} v0.${t}, v1.${t}`), ...all([op], [' b0', ' h0', ' s0', ' d0', ' v0.8b', ' v0.4h', ' v0.2s', ' v0.4s', ' v0.2d', ' v0.8h', ' v0.1d', ' w0', ' x0'], [', b1', ', h1', ', s1', ', d1', ', v1.8b', ', v1.8h', ', v1.4s', ', v1.2d', ', x1']).filter((_, k) => k % 2))
for (const op of ['cmgt', 'cmge', 'cmeq', 'cmlt', 'cmle', 'fcmgt', 'fcmeq', 'fcmle', 'fcmlt']) add(...all([op], [' v0.4s, v1.4s', ' v0.2d, v1.2d', ' d0, d1', ' s0, s1', ' v0.16b, v1.16b'], [', #0', ', #0.0', ', #1', ', 0', '']))
for (const op of ['sshr', 'ushr', 'srsra', 'sri', 'shl', 'sli', 'sqshl', 'uqshl', 'sqshlu']) add(...all([op], [' v0.8b, v1.8b', ' v0.8h, v1.8h', ' v0.2s, v1.2s', ' v0.2d, v1.2d', ' d0, d1', ' s0, s1', ' b0, b1'], [', #0', ', #1', ', #7', ', #8', ', #16', ', #32', ', #63', ', #64', ', #-1']))
for (const op of ['shrn', 'rshrn2', 'sqshrn', 'uqrshrn', 'sqshrun', 'sshll', 'ushll2', 'shll']) add(...all([op], [' v0.8b, v1.8h', ' v0.4s, v1.2d', ' v0.8h, v1.8b', ' v0.2d, v1.4s', ' b0, h1', ' s0, d1'], [', #0', ', #1', ', #8', ', #9', ', #32']))
for (const op of ['scvtf', 'fcvtzu']) add(...all([op], [' v0.4s, v1.4s', ' v0.2d, v1.2d', ' s0, s1', ' d0, d1', ' d0, x1', ' s0, w1', ' x0, d1', ' w0, s1', ' w0, d1', ' x0, x1'], [', #0', ', #1', ', #32', ', #33', ', #64', ', #65']))
for (const op of ['mul', 'mla', 'smull', 'umlsl2', 'sqdmulh', 'sqdmlal', 'fmul', 'fmla', 'fmulx']) add(...all([op], [' v0.4h, v1.4h', ' v0.4s, v1.4s', ' v0.2d, v1.2d', ' v0.4s, v1.4h', ' v0.4s, v1.8h', ' v0.2d, v1.4s', ' s0, s1', ' d0, d1', ' h0, h1', ' s0, h1'], [', v2.h[0]', ', v15.h[7]', ', v16.h[1]', ', v2.h[8]', ', v31.s[3]', ', v2.s[4]', ', v2.d[1]', ', v2.b[1]']))
add(...all(['mov', 'ins', 'dup', 'umov', 'smov', 'fmov'], [' v0.b[15]', ' v0.h[3]', ' v0.s[2]', ' v0.d[1]', ' v0.d[2]', ' b0', ' s0', ' d0', ' w0', ' x0', ' v0.4s', ' v0.2d', ' v0.16b', ' v0.8b', ' v0.1d'], [', w1', ', x1', ', wzr', ', sp', ', v1.b[15]', ', v1.h[7]', ', v1.s[3]', ', v1.d[1]', ', v1.d[0]', ', v1.16b', ', v1.4s', ', s1', ', d1', ', #1', ', #0']))
for (const v of ['1', '1.0', '2.5', '-0.125', '31', '32', '0.1', '0', '0.0', '-0.0', '1e1', '0.13', '0x3fc00000', '0x3ff8000000000000', '+1', '.5', '1.', '0x1', '1.9375', '-1e0']) add(...all(['fmov '], ['s0', 'd0', 'v0.2s', 'v0.4s', 'v0.2d', 'v0.8h'], [`, #${v}`]))
for (const op of ['movi', 'mvni', 'orr', 'bic']) add(...all([op], [' v0.8b', ' v0.16b', ' v0.4h', ' v0.8h', ' v0.2s', ' v0.4s', ' v0.2d', ' v0.1d', ' d0'], [', #0', ', #255', ', #256', ', #-1', ', #-128', ', #-129', ', #1, lsl #0', ', #1, lsl #8', ', #1, lsl #16', ', #1, lsl #24', ', #1, lsl #4', ', #1, msl #8', ', #1, msl #16', ', #1, msl #0', ', #0xff00ff00ff00ff00', ', #1, lsl', ', 5']))
add(...all(['tbl', 'tbx'], [' v0.8b', ' v0.16b', ' v0.4s'], [', {v1.16b}', ', {v1.16b, v2.16b}', ', {v31.16b-v2.16b}', ', {v1.16b, v3.16b}', ', {v1.8b}', ', v1.16b', ', {v1.16b-v5.16b}'], [', v3.8b', ', v3.16b']), ...all(['ext'], [' v0.8b, v1.8b, v2.8b', ' v0.16b, v1.16b, v2.16b', ' v0.4s, v1.4s, v2.4s'], [', #0', ', #7', ', #8', ', #15', ', #16']))
for (const op of ['ld1', 'st1', 'ld2', 'st3', 'ld4']) add(...all([op], [' {v0.4s}', ' {v0.4s, v1.4s}', ' {v0.8b-v2.8b}', ' {v30.2d, v31.2d, v0.2d, v1.2d}', ' {v0.1d}', ' {v0.1d-v3.1d}', ' {v0.4s, v1.2d}', ' {v0.4s, v2.4s}', ' {v0.b}[15]', ' {v0.h, v1.h}[7]', ' {v0.s, v1.s, v2.s}[3]', ' {v0.d-v3.d}[1]', ' {v0.s}[4]', ' v0.4s', ' {v0.4s}[1]', ' {s0}'], [', [x0]', ', [sp]', ', [x0], x1', ', [x0], #16', ', [x0], #32', ', [x0], #24', ', [x0], #64', ', [x0], #1', ', [x0], #4', ', [x0], #12', ', [x0, #16]', ', [x0], xzr', ', [x0], w1', ', [w0]', ', [x0]!', ', [x0, #0]', ', [xzr]']))
add(...all(['ld1r', 'ld2r', 'ld3r', 'ld4r', 'st1r'], [' {v0.4s}', ' {v0.4s, v1.4s}', ' {v0.8b-v2.8b}', ' {v0.1d-v3.1d}', ' {v0.b}[1]'], [', [x0]', ', [sp], x3', ', [x0], #4', ', [x0], #8', ', [x0], #3', ', [x0], #32']))
for (const op of ['ldr', 'str', 'ldur', 'stur']) add(...all([op], [' b0', ' h1', ' s2', ' d3', ' q31', ' v0.4s'], [', [x1]', ', [sp, #16]', ', [x1, #1]', ', [x1, #4095]', ', [x1, #8190]', ', [x1, #16380]', ', [x1, #32760]', ', [x1, #65520]', ', [x1, #65536]', ', [x1, #-256]', ', [x1, #-257]', ', [x1, #16]!', ', [x1], #-16', ', [x1], #256', ', [x1, x2]', ', [x1, x2, lsl #0]', ', [x1, x2, lsl #1]', ', [x1, x2, lsl #2]', ', [x1, w2, sxtw #3]', ', [x1, w2, uxtw #4]', ', [x1, x2, sxtx]', ', [x1, w2, uxtw]', ', [x1, w2]', ', .', ', . + 8']))
for (const op of ['ldp', 'stp', 'ldnp', 'stnp', 'ldpsw']) add(...all([op], [' b0, b1', ' s0, s1', ' d0, d1', ' q0, q1', ' s0, d1', ' d0, d0', ' d0, x1', ' x0, d1'], [', [x2]', ', [sp, #-32]!', ', [sp], #32', ', [x2, #252]', ', [x2, #504]', ', [x2, #1008]', ', [x2, #-1024]', ', [x2, #1024]', ', [x2, #8]', ', [x2, x3]']))
add(...all(['fmadd', 'fnmsub'], [' d0, d1, d2, d3', ' s0, s1, s2, s3', ' s0, s1, s2, d3', ' h0, h1, h2, h3', ' d0, d1, d2']), ...all(['fcmp', 'fcmpe'], [' s0, s1', ' d0, d1', ' s0, d1', ' s0, #0.0', ' d0, #0', ' d0, 0.0', ' d0, #1.0', ' h0, h1', ' v0.4s, v1.4s', ' s0']), ...all(['fccmp', 'fccmpe'], [' s0, s1, #0, eq', ' d0, d1, #15, hs', ' d0, d1, #16, lt', ' d0, d1, 3, al']), ...all(['fcsel'], [' s0, s1, s2, eq', ' d0, d1, d2, lo', ' d0, d1, s2, ne', ' d0, d1, d2']))
add(...all(['fcvt'], [' b0', ' h0', ' s0', ' d0', ' q0'], [', h1', ', s1', ', d1']), ...all(['fcvtzs', 'fcvtns', 'fcvtpu', 'scvtf', 'ucvtf', 'fmov', 'fcvtmu', 'fcvtas'], [' w0', ' x0', ' s0', ' d0', ' h0', ' sp', ' xzr'], [', w1', ', x1', ', s1', ', d1', ', wzr', ', xzr', ', sp']))
add('mrs x0, fpcr', 'mrs x0, fpsr', 'msr fpcr, x1', 'msr fpsr, xzr', 'msr fpcr, #0', 'FADD V0.4S, V1.4S, V2.4S', 'Mov V3.16B, V4.16b', 'add v32.4s, v1.4s, v2.4s', 'add v0.3s, v1.4s, v2.4s', 'fadd d32, d1, d2', 'aese v0.16b, v1.16b', 'sha1h s0, s1', 'sdot v0.4s, v1.16b, v2.16b', 'fadd v0.4h, v1.4h, v2.4h', 'sqrdmlah v0.4s, v1.4s, v2.4s', 'fcmla v0.4s, v1.4s, v2.4s, #90', 'bfdot v0.4s, v1.8h, v2.8h', 'faddp h0, v1.2h', 'faddp d0, v1.2d', 'faddp s0, v1.2s', 'addp d0, v1.2d', 'addp d0, v1.4s', 'fmaxp s0, v1.2s', 'mov v0.8b, v1.8b', 'add d0, d1, d2', 'add x0, x1, d2', 'and v0.16b, v1.16b, #1', 'ldrb b0, [x1]', 'prfm pldl1keep, [x0]')
add(...all(['aese', 'aesd', 'aesmc', 'aesimc'], [' v0.16b', ' v31.16b', ' v0.8b', ' v0.4s', ' q0'], [', v1.16b', ', v31.16b', ', v1.8b', ', v1.16b, v2.16b', '']))
add(...all(['sha1c', 'sha1p', 'sha1m', 'sha1su0', 'sha256h', 'sha256h2', 'sha256su1'], [' q0', ' q31', ' s0', ' v0.4s', ' v31.4s'], [', s1', ', q1', ', v1.4s', ', q31'], [', v2.4s', ', v31.4s', ', v2.16b', ', q2', '']))
add(...all(['sha1h', 'sha1su1', 'sha256su0'], [' s0', ' s31', ' v0.4s', ' v31.4s', ' q0'], [', s1', ', v1.4s', ', v31.4s', ', q1', ', v1.16b', ', v1.4s, v2.4s']))
add(...all(['pmull', 'pmull2'], [' v0.1q', ' v31.1q', ' v0.2d', ' v0.8h'], [', v1.1d', ', v1.2d', ', v1.8b', ', v1.16b'], [', v2.1d', ', v31.2d', ', v2.8b', ', v2.16b']))
for (const op of [...three.slice(24), 'fdiv', 'fsub', 'fminnm', 'fmls', 'facge']) add(...all([`${op} `], ['v0.4h, v1.4h', 'v0.8h, v1.8h', 'v31.8h, v1.4h', 'h0, h1', 'h31, s1'], [', v2.4h', ', v2.8h', ', v31.8h', ', h2', ', v2.h[7]', ', v15.h[1]', ', v16.h[0]']))
for (const op of ['fabs', 'fneg', 'fsqrt', 'frinta', 'frintx', 'fcvtzs', 'fcvtau', 'fcvtms', 'scvtf', 'ucvtf', 'frecpe', 'frsqrte', 'frecpx', 'fcmgt', 'fcmle', 'fmov']) add(...all([op], [' v0.4h, v1.4h', ' v0.8h, v1.8h', ' h0, h1', ' h0, w1', ' h0, x1', ' w0, h1', ' x0, h1', ' h0, s1'], ['', ', #0.0', ', #1', ', #16', ', #17', ', #32', ', #64']))
for (const op of ['fmaxv', 'fminnmv', 'fmaxp', 'fminnmp', 'faddp', 'fmaxnmv']) add(...all([op], [' h0', ' s0'], [', v1.4h', ', v1.8h', ', v1.2h', ', v1.4s', ', v1.2s']))
add(...all(['fmov'], [' h0', ' v0.4h', ' v0.8h', ' v0.2h'], [', #1.0', ', #-0.125', ', #31', ', #0.1', ', #0', ', wzr', ', xzr', ', #32']), ...all(['fmadd', 'fnmsub', 'fmsub'], [' h0, h1, h2, h3', ' h0, h1, h2, s3']), ...all(['fcmp', 'fcmpe'], [' h0, h1', ' h0, #0.0', ' h0, s1']), ...all(['fccmp', 'fccmpe'], [' h0, h1, #3, ne', ' h0, h1, #16, ne']), 'fcsel h0, h1, h2, gt', 'fcsel h0, h1, s2, gt', 'fcvtxn h0, s1', 'urecpe v0.4h, v1.4h')
add(...all(['sdot', 'udot'], [' v0.2s, v1.8b', ' v0.4s, v1.16b', ' v31.4s, v31.16b', ' v0.4s, v1.8b', ' v0.4h, v1.8b', ' s0, b1'], [', v2.8b', ', v2.16b', ', v2.4b[0]', ', v31.4b[3]', ', v2.4b[4]', ', v2.s[1]', ', v2.b[1]', ', v2.4b', '']))
add('fmlal v0.4s, v1.4h, v2.4h', 'usdot v0.4s, v1.16b, v2.16b', 'sqrdmlah v0.4h, v1.4h, v2.4h', 'fcmla v0.4h, v1.4h, v2.4h, #90')
add('sha512h q0, q1, v2.2d', 'eor3 v0.16b, v1.16b, v2.16b, v3.16b', 'sm4e v0.4s, v1.4s')
const todo = [...new Set(cases)]
const codes = assemble(todo)
const result = {
  // Most combinations are errors, of which a third is enough.
  texts: todo.map((t, k) => [t, typeof codes[k] === 'number' ? codes[k].toString(16).padStart(8, '0') : /unpredictable/.test(codes[k]) ? null : `error: ${codes[k].replace(/^Error: /, '').replace(/ -- .*/, '').slice(0, 80)}`]).filter((x, k) => x[1] && (!/^error/.test(x[1]) || k % 3 === 0)),
  words: some,
}
writeFileSync(new URL('./fixtures/encodings-a64-simd.json', import.meta.url), `{"texts": [\n${result.texts.map((x) => JSON.stringify(x)).join(',\n')}\n], "words": [\n${result.words.map((x) => JSON.stringify(x)).join(',\n')}\n]}\n`)
console.log(`${result.texts.length} texts, ${result.texts.filter((x) => /^error/.test(x[1])).length} rejected; ${some.filter((x) => x[1]).length} words with a meaning, ${some.filter((x) => !x[1]).length} without`)
rmSync(dir, { recursive: true })
