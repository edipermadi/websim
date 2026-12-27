<script setup lang="ts">
import { computed } from 'vue'
import RegisterCell from '../components/RegisterCell.vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { REGISTERS } from './isa'

const emit = defineEmits<{ inspect: [address: number] }>()
const { machine, tick, previous } = useSimulator()

const regs = computed(() => {
  void tick.value
  return REGISTERS.map((name, i) => ({ name, x: `x${i}`, value: machine.r[i], changed: machine.r[i] !== previous.value[i] }))
})
const pc = computed(() => { void tick.value; return machine.pc })
</script>

<template>
  <section class="panel registers" aria-label="Registers">
    <div class="regs all32">
      <RegisterCell v-for="r in regs" :key="r.name" :name="r.name" :digits="hex(r.value)" :decimal="String(r.value | 0)" :title="`${r.name} is ${r.x} = ${r.value | 0}`" :changed="r.changed" :address="r.value" @inspect="emit('inspect', $event)" />
    </div>
    <div class="flags">
      <span class="flag" title="Program counter: the address of the next instruction">pc<b>{{ hex(pc) }}</b></span>
      <span class="state">RV32IM</span>
    </div>
  </section>
</template>
