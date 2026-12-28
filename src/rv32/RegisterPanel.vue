<script setup lang="ts">
import { computed, ref } from 'vue'
import RegisterCell from '../components/RegisterCell.vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { modeName } from './csr'
import FloatRegisters from './FloatRegisters.vue'
import { REGISTERS } from './isa'
import type { Machine } from './machine'
import SystemRegisters from './SystemRegisters.vue'
import VectorRegisters from './VectorRegisters.vue'

const emit = defineEmits<{ inspect: [address: number] }>()
const { machine, tick, previous } = useSimulator<Machine>()

const chosen = ref<'integer' | 'floats' | 'vectors' | 'system'>('integer')
// Only a program that uses machine or supervisor mode has something to see in the last one.
const view = computed(() => { void tick.value; return chosen.value === 'system' && !machine.privileged ? 'integer' : chosen.value })
const mode = computed(() => { void tick.value; return !machine.privileged ? '' : `, ${modeName(machine.system.mode)} mode` })
const regs = computed(() => {
  void tick.value
  return REGISTERS.map((name, i) => ({ name, x: `x${i}`, value: machine.r[i], changed: machine.r[i] !== previous.value[i] }))
})
const pc = computed(() => { void tick.value; return machine.pc })
</script>

<template>
  <section class="panel registers" aria-label="Registers">
    <div class="reg-switch">
      <button type="button" :aria-pressed="view === 'integer'" @click="chosen = 'integer'">Integer</button>
      <button type="button" :aria-pressed="view === 'floats'" @click="chosen = 'floats'">Floating point</button>
      <button type="button" :aria-pressed="view === 'vectors'" @click="chosen = 'vectors'">Vectors</button>
      <button v-if="mode" type="button" :aria-pressed="view === 'system'" @click="chosen = 'system'">System</button>
      <span class="state">RV32{{ mode }}</span>
    </div>
    <FloatRegisters v-if="view === 'floats'" />
    <VectorRegisters v-else-if="view === 'vectors'" />
    <SystemRegisters v-else-if="view === 'system'" @inspect="emit('inspect', $event)" />
    <template v-else>
    <div class="regs all32">
      <RegisterCell v-for="r in regs" :key="r.name" :name="r.name" :digits="hex(r.value)" :decimal="String(r.value | 0)" :title="`${r.name} is ${r.x} = ${r.value | 0}`" :changed="r.changed" :address="r.value" @inspect="emit('inspect', $event)" />
    </div>
    <div class="flags">
      <span class="flag" title="Program counter: the address of the next instruction">pc<b>{{ hex(pc) }}</b></span>
    </div>
    </template>
  </section>
</template>
