<script setup lang="ts">
import { computed } from 'vue'
import RegisterCell from '../components/RegisterCell.vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { explainCause, explainRules, explainStatus, explainTimer, explainWaiting } from './csr'
import type { Machine } from './machine'

const emit = defineEmits<{ inspect: [address: number] }>()
const { machine, tick, previous } = useSimulator<Machine>()

const TITLES = ['the state, and the one before the trap', 'the address of the trap handler', 'where mret goes', 'why the last trap came', 'the address or instruction that failed', 'free for the kernel', 'the interrupts that may come', 'the interrupts that wait']
const regs = computed(() => {
  void tick.value
  // The general registers come first.
  return machine.systemValues().map(([name, value], k) => ({ name, value, changed: value !== previous.value[32 + k], title: `${name}: ${TITLES[k]}` }))
})
const notes = computed(() => {
  void tick.value
  const s = machine.system
  return [
    ['Now', `${s.user ? 'user' : 'machine'} mode`],
    ['mstatus', explainStatus(s.mstatus)],
    ['mcause', s.trapped ? explainCause(s.mcause) : 'no trap yet'],
    ['Waiting', explainWaiting(machine.waiting)],
    ['Timer', explainTimer(machine.untilTimer)],
    ['Serial', machine.serialState],
    ['Memory', explainRules(machine.regions)],
  ]
})
</script>

<template>
  <div class="regs sys">
    <RegisterCell v-for="r in regs" :key="r.name" :name="r.name" :digits="hex(r.value)" :title="r.title" :changed="r.changed" :address="r.value" @inspect="emit('inspect', $event)" />
  </div>
  <dl class="sys-notes"><template v-for="[name, text] in notes" :key="name"><dt>{{ name }}</dt><dd>{{ text }}</dd></template></dl>
</template>
