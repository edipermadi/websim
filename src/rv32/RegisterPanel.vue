<script setup lang="ts">
import { computed } from 'vue'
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
      <button v-for="r in regs" :key="r.name" type="button" class="reg" :class="{ changed: r.changed }" :title="`${r.name} is ${r.x} = ${r.value | 0}. Show memory at this address`" @click="emit('inspect', r.value)">
        <span class="reg-name">{{ r.name }}</span>
        <span class="reg-hex">{{ hex(r.value) }}</span>
        <span class="reg-dec">{{ r.value | 0 }}</span>
      </button>
    </div>
    <div class="flags">
      <span class="flag" title="Program counter: the address of the next instruction">pc<b>{{ hex(pc) }}</b></span>
      <span class="state">RV32IM</span>
    </div>
  </section>
</template>
