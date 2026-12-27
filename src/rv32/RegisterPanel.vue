<script setup lang="ts">
import { computed, ref } from 'vue'
import RegisterCell from '../components/RegisterCell.vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import FloatRegisters from './FloatRegisters.vue'
import { REGISTERS } from './isa'

const emit = defineEmits<{ inspect: [address: number] }>()
const { machine, tick, previous } = useSimulator()

const floats = ref(false)
const regs = computed(() => {
  void tick.value
  return REGISTERS.map((name, i) => ({ name, x: `x${i}`, value: machine.r[i], changed: machine.r[i] !== previous.value[i] }))
})
const pc = computed(() => { void tick.value; return machine.pc })
</script>

<template>
  <section class="panel registers" aria-label="Registers">
    <div class="reg-switch">
      <button type="button" :aria-pressed="!floats" @click="floats = false">Integer</button>
      <button type="button" :aria-pressed="floats" @click="floats = true">Floating point</button>
      <span class="state">RV32</span>
    </div>
    <FloatRegisters v-if="floats" />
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
