<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { formatFloat, formatHalf } from '../core/vfp'
import type { Machine } from './machine'

const { machine, tick, previousFp } = useSimulator<Machine>()
const VIEWS = { d: 'Double (d)', s: 'Single (s)', h: 'Half (h)', f64: 'Vector, 2 doubles', f32: 'Vector, 4 singles', f16: 'Vector, 8 halves', i64: 'Vector, 64-bit', i32: 'Vector, 32-bit', i16: 'Vector, 16-bit', i8: 'Vector, 8-bit' }
const view = ref<keyof typeof VIEWS>('d')
const whole = computed(() => view.value.length > 1)

const regs = computed(() => {
  void tick.value
  const { words, singles, doubles } = machine.vectors
  const old = previousFp.value
  return Array.from({ length: 32 }, (_, n) => {
    const parts = [3, 2, 1, 0].map((k) => 4 * n + k)
    const digits = parts.map((w) => hex(words[w])).join('')
    const changed = (list: number[]) => list.some((w) => words[w] !== old[w])
    if (view.value === 'd') return { name: `d${n}`, lanes: [formatFloat(doubles[2 * n], false)], raw: digits.slice(16), changed: changed(parts.slice(2)) }
    if (view.value === 's') return { name: `s${n}`, lanes: [formatFloat(singles[4 * n], true)], raw: digits.slice(24), changed: changed(parts.slice(3)) }
    if (view.value === 'h') return { name: `h${n}`, lanes: [formatHalf(words[4 * n] & 0xffff)], raw: digits.slice(28), changed: changed(parts.slice(3)) }
    // Highest lane first, so that the text reads like the 128-bit value.
    const size = Number(view.value.slice(1)) / 4
    const lanes = view.value === 'f64' ? [1, 0].map((k) => formatFloat(doubles[2 * n + k], false)) : view.value === 'f32' ? parts.map((w) => formatFloat(singles[w], true)) : view.value === 'f16' ? parts.flatMap((w) => [formatHalf(words[w] >>> 16), formatHalf(words[w] & 0xffff)]) : digits.match(new RegExp(`.{${size}}`, 'g'))!
    return { name: `v${n}`, lanes, raw: digits, changed: changed(parts) }
  })
})

const ROUNDING = ['to nearest', 'up', 'down', 'toward zero']
const EXCEPTIONS = [['IOC', 0, 'Invalid operation'], ['DZC', 1, 'Division by zero'], ['OFC', 2, 'Overflow'], ['UFC', 3, 'Underflow'], ['IXC', 4, 'Inexact result'], ['IDC', 7, 'Denormal input flushed to zero'], ['QC', 27, 'A result was saturated']] as const
const status = computed(() => {
  void tick.value
  const { fpsr, fpcr } = machine.vectors
  return { exceptions: EXCEPTIONS.map(([name, bit, title]) => ({ name, title: `fpsr ${name}: ${title}`, on: (fpsr >>> bit) & 1 })), rounding: ROUNDING[(fpcr >>> 22) & 3] }
})
</script>

<template>
  <div :class="whole ? 'qregs long' : 'fregs'">
    <div v-for="r in regs" :key="r.name" class="freg" :class="{ changed: r.changed }" :title="whole ? `0x${r.raw}` : `${r.lanes[0]} (0x${r.raw})`">
      <span class="reg-name">{{ r.name }}</span>
      <span v-if="whole" class="lanes" :style="{ gridTemplateColumns: `repeat(${r.lanes.length}, minmax(0, 1fr))` }"><span v-for="(l, k) in r.lanes" :key="k" class="fval" :title="`Lane ${r.lanes.length - 1 - k}: ${l}`">{{ l }}</span></span>
      <span v-else class="fval">{{ r.lanes[0] }}</span>
    </div>
  </div>
  <div class="flags">
    <span v-for="e in status.exceptions" :key="e.name" class="exc" :class="{ on: e.on }" :title="e.title">{{ e.name }}</span>
    <span class="state" title="Rounding mode, from fpcr">Rounds {{ status.rounding }}</span>
    <select v-model="view" class="mini" aria-label="Register view"><option v-for="(title, k) in VIEWS" :key="k" :value="k">{{ title }}</option></select>
  </div>
</template>
