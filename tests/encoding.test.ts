import { describe, expect, it } from 'vitest'
import { assemble } from '../src/core/assembler'
import { decode, isWide } from '../src/core/decoder'
import { decodeArm } from '../src/core/decoder-arm'
import { disassemble } from '../src/core/disasm'
import { fieldsOf } from '../src/core/fields'
import { CODE_BASE } from '../src/core/machine'
import armFixtures from './fixtures/encodings-arm.json'
import dspArmFixtures from './fixtures/encodings-dsp-arm.json'
import dspThumbFixtures from './fixtures/encodings-dsp-thumb.json'
import fpArmFixtures from './fixtures/encodings-fp-arm.json'
import fpThumbFixtures from './fixtures/encodings-fp-thumb.json'
import neonArmFixtures from './fixtures/encodings-neon-arm.json'
import neonThumbFixtures from './fixtures/encodings-neon-thumb.json'
import otherArmFixtures from './fixtures/encodings-other-arm.json'
import otherThumbFixtures from './fixtures/encodings-other-thumb.json'
import thumbFixtures from './fixtures/encodings.json'

const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/(00){64,}/g, (z) => `<${z.length / 2}>`)
const build = (src: string, header: string) => {
  const { program, errors } = assemble(header + src.replaceAll('; ', '\n'))
  return program ? toHex(program.code) : `error: ${errors[0].message}`
}
const half = (bytes: string, k: number) => parseInt(bytes.slice(k + 2, k + 4) + bytes.slice(k, k + 2), 16)

describe.each([
  ['Thumb', '', thumbFixtures],
  ['ARM', '.cpu cortex-a15\n', armFixtures],
  ['ARM other', '.cpu cortex-a15\n', otherArmFixtures],
  ['Thumb other', '.cpu cortex-a15\n.thumb\n', otherThumbFixtures],
  ['ARM DSP', '.cpu cortex-a15\n', dspArmFixtures],
  ['Thumb DSP', '.cpu cortex-m7\n', dspThumbFixtures],
  ['Thumb floating point', '.cpu cortex-m7\n', fpThumbFixtures],
  ['ARM floating point', '.cpu cortex-a15\n', fpArmFixtures],
  ['ARM NEON', '.cpu cortex-a15\n', neonArmFixtures],
  ['Thumb NEON', '.cpu cortex-a15\n.thumb\n', neonThumbFixtures],
])('%s', (state, header, cases) => {
  const arm = state.startsWith('ARM')
  const accepted = cases.filter(([, h]) => !h.startsWith('error'))
  const single = accepted.filter(([s, h]) => !/^\.|;|=/.test(s) && h.length <= 8)

  it.each(accepted)('assembles like GNU as: %s', (src, expected) => {
    // GNU as also pads the end of an aligned section with a nop, which has no effect on the program.
    const want = /align/.test(src) && !arm ? expected.replace(/(00bf)00bf$/, '$1') : expected
    expect(build(src, header)).toBe(want)
  })

  it.each(single)('disassembly reassembles to the same bytes: %s', (_src, bytes) => {
    const h1 = half(bytes, 0)
    const h2 = half(bytes, 4)
    const i = arm ? decodeArm(h1 + h2 * 65536) : decode(h1, isWide(h1) ? h2 : 0)
    const d = disassemble(i, { address: CODE_BASE })
    expect(build(`${d.mnemonic} ${d.operands}`, header)).toBe(bytes)
  })

  it.each(single)('has a complete field layout: %s', (_src, bytes) => {
    const raw = arm ? half(bytes, 0) + half(bytes, 4) * 65536 : bytes.length === 8 ? half(bytes, 0) * 65536 + half(bytes, 4) : half(bytes, 0)
    const layout = fieldsOf(raw, bytes.length === 8 ? 4 : 2, arm)
    expect(layout).not.toBeNull()
    expect(layout!.reduce((n, f) => n + f.bits.length, 0)).toBe(bytes.length * 4)
  })
})
