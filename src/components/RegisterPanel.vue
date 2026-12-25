<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import type { Machine } from '../core/machine'
import FloatRegisters from './FloatRegisters.vue'
import { COND_NAMES, REG_NAMES, hex } from '../core/bits'

const emit = defineEmits<{ inspect: [address: number] }>()
const { machine, tick, previous, program } = useSimulator<Machine>()
const float = ref(false)
const hasFpu = computed(() => { void tick.value; return machine.fpuKind !== 'none' })
watch(program, () => { if (!hasFpu.value) float.value = false }, { flush: 'post' })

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
const ge = computed(() => {
  void tick.value
  if (!machine.dsp) return null
  return { text: machine.ge.toString(2).padStart(4, '0'), on: machine.ge !== 0, changed: ((machine.apsr ^ previous.value[16]) & 0xf0000) !== 0 }
})
const state = computed(() => {
  void tick.value
  if (machine.profile === 'm') return `ARMv7-M, ${machine.mode}`
  return `ARMv7-A, ${machine.thumb ? 'Thumb' : 'ARM'} state${machine.bigEndian ? ', big-endian data' : ''}`
})
const it = computed(() => {
  void tick.value
  return machine.it ? `IT block: ${COND_NAMES[machine.it >> 4]}` : ''
})
</script>

<template>
  <section class="panel registers" aria-label="Registers">
    <div v-if="hasFpu" class="reg-switch">
      <button type="button" :aria-pressed="!float" @click="float = false">Core</button>
      <button type="button" :aria-pressed="float" @click="float = true">Floating point</button>
      <span class="state">{{ state }}</span>
    </div>
    <FloatRegisters v-if="float" />
    <template v-else>
    <div class="regs">
      <button v-for="r in regs" :key="r.name" type="button" class="reg" :class="{ changed: r.changed }" :title="`Show memory at ${r.name}`" @click="emit('inspect', r.value)">
        <span class="reg-name">{{ r.name }}</span>
        <span class="reg-hex">{{ hex(r.value) }}</span>
        <span class="reg-dec">{{ r.value | 0 }}</span>
      </button>
    </div>
    <div class="flags">
      <span v-for="f in flags" :key="f.name" class="flag" :class="{ on: f.on, changed: f.changed }" :title="f.title">{{ f.name }}<b>{{ f.on }}</b></span>
      <span v-if="ge" class="flag" :class="{ on: ge.on, changed: ge.changed }" title="One flag per byte, highest first. Set by packed instructions such as uadd8, read by sel">GE<b>{{ ge.text }}</b></span>
      <span class="it">{{ it }}</span>
      <span v-if="!hasFpu" class="state">{{ state }}</span>
    </div>
    </template>
  </section>
</template>
