<script setup lang="ts">
import { computed } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { COND_NAMES, REG_NAMES, hex } from '../core/bits'

const emit = defineEmits<{ inspect: [address: number] }>()
const { machine, tick, previous } = useSimulator()

const regs = computed(() => {
  void tick.value
  return REG_NAMES.map((name, i) => ({ name, value: machine.r[i], changed: machine.r[i] !== previous.value[i] }))
})
const FLAGS = [['N', 31, 'Negative'], ['Z', 30, 'Zero'], ['C', 29, 'Carry, or no borrow'], ['V', 28, 'Signed overflow'], ['Q', 27, 'Saturation occurred']] as const
const flags = computed(() => {
  void tick.value
  const apsr = machine.apsr
  return FLAGS.map(([name, bit, title]) => ({ name, title, on: (apsr >>> bit) & 1, changed: ((apsr ^ previous.value[16]) >>> bit) & 1 }))
})
const state = computed(() => {
  void tick.value
  return `${machine.profile === 'a' ? 'ARMv7-A' : 'ARMv7-M'}, ${machine.thumb ? 'Thumb' : 'ARM'} state`
})
const it = computed(() => {
  void tick.value
  return machine.it ? `IT block: ${COND_NAMES[machine.it >> 4]}` : ''
})
</script>

<template>
  <section class="panel registers" aria-label="Registers">
    <div class="regs">
      <button v-for="r in regs" :key="r.name" type="button" class="reg" :class="{ changed: r.changed }" :title="`Show memory at ${r.name}`" @click="emit('inspect', r.value)">
        <span class="reg-name">{{ r.name }}</span>
        <span class="reg-hex">{{ hex(r.value) }}</span>
        <span class="reg-dec">{{ r.value | 0 }}</span>
      </button>
    </div>
    <div class="flags">
      <span v-for="f in flags" :key="f.name" class="flag" :class="{ on: f.on, changed: f.changed }" :title="f.title">{{ f.name }}<b>{{ f.on }}</b></span>
      <span class="it">{{ it }}</span>
      <span class="state">{{ state }}</span>
    </div>
  </section>
</template>
