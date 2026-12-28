<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { formatFloat } from '../core/vfp'
import type { Machine } from './machine'
import { VILL, VLENB, elementsOf, explainSettings, maskOf } from './vector'
import { VECTORS, parseType } from './vector-isa'

const { machine, tick, previousFp } = useSimulator<Machine>()
const VIEWS = { type: 'As in vtype', e8: '8-bit', e16: '16-bit', e32: '32-bit', e64: '64-bit', mask: 'Mask', f32: 'Single precision', f64: 'Double precision' }
const view = ref<keyof typeof VIEWS>('type')
/** The words of the vector registers follow those of the 32 for floating point. */
const FIRST = 64

const regs = computed(() => {
  void tick.value
  const words = new Uint32Array(machine.v.buffer), old = previousFp.value
  return VECTORS.map((name, n) => {
    const w = n * (VLENB / 4), parts = [0, 1, 2, 3].map((k) => w + k)
    const values = view.value === 'f32' ? [...new Float32Array(machine.v.buffer, n * VLENB, 4)].map((x) => formatFloat(x, true))
      : view.value === 'mask' ? [maskOf(machine.v, n, machine.settings.vl)]
      : view.value === 'f64' ? [...new Float64Array(machine.v.buffer, n * VLENB, 2)].map((x) => formatFloat(x, false))
        : elementsOf(machine.v, n, view.value === 'type' ? machine.settings.vtype : parseType([view.value])!).map(String)
    return { name, values, raw: [...parts].reverse().map((k) => hex(words[k])).join(''), changed: parts.some((k) => words[k] !== old[FIRST + k]) }
  })
})
const state = computed(() => {
  void tick.value
  const { settings } = machine
  return { text: settings.vtype >= VILL ? 'No type yet: vsetvli sets it' : explainSettings(settings), vl: settings.vl, vstart: settings.vstart, saturated: (machine.vcsr & 1) === 1 }
})
</script>

<template>
  <div class="qregs long">
    <div v-for="r in regs" :key="r.name" class="freg" :class="{ changed: r.changed }" :title="`${r.name} = 0x${r.raw}, the first element last`">
      <span class="reg-name">{{ r.name }}</span>
      <span class="lanes" :style="{ gridTemplateColumns: `repeat(${r.values.length}, minmax(0, 1fr))` }"><span v-for="(x, k) in r.values" :key="k" class="fval" :title="view === 'mask' ? 'One bit for each element' : `Element ${k}: ${x}`">{{ x }}</span></span>
    </div>
  </div>
  <div class="flags">
    <span class="flag" title="How many elements the next instructions work on">vl<b>{{ state.vl }}</b></span>
    <span v-if="state.saturated" class="flag" title="A number did not fit and was cut off">vxsat<b>1</b></span>
    <span v-if="state.vstart" class="flag" title="The first element that the next instruction works on">vstart<b>{{ state.vstart }}</b></span>
    <span class="state" title="Element 0 is on the left">{{ state.text }}</span>
    <select v-model="view" class="mini" aria-label="Element type"><option v-for="(title, k) in VIEWS" :key="k" :value="k">{{ title }}</option></select>
  </div>
</template>
