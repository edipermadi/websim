<script setup lang="ts">
import { computed } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { formatFloat } from '../core/vfp'
import { EXCEPTIONS, ROUNDING, toNumber } from './float'
import { FLOATS } from './isa'
import type { Machine } from './machine'

const { machine, tick, previousFp } = useSimulator<Machine>()
const regs = computed(() => {
  void tick.value
  return FLOATS.map((name, n) => ({ name, value: formatFloat(toNumber(machine.f[n]), true), title: `${name} is f${n} = 0x${hex(machine.f[n])}`, changed: machine.f[n] !== previousFp.value[n] }))
})
const MODES = ['to nearest', 'toward zero', 'down', 'up', 'to nearest, ties away from zero']
const status = computed(() => {
  void tick.value
  const { fcsr } = machine
  return { exceptions: EXCEPTIONS.map(([name, title], k) => ({ name, title, on: (fcsr >> (4 - k)) & 1 })), rounding: MODES[fcsr >> 5] ?? 'in an invalid mode', mode: ROUNDING[fcsr >> 5] ?? '' }
})
</script>

<template>
  <div class="fregs abi">
    <div v-for="r in regs" :key="r.name" class="freg" :class="{ changed: r.changed }" :title="r.title">
      <span class="reg-name">{{ r.name }}</span><span class="fval">{{ r.value }}</span>
    </div>
  </div>
  <div class="flags">
    <span v-for="e in status.exceptions" :key="e.name" class="exc" :class="{ on: e.on }" :title="`${e.title}, in fflags`">{{ e.name }}</span>
    <span class="state" :title="`Rounding mode in frm: ${status.mode}`">Rounds {{ status.rounding }}</span>
  </div>
</template>
