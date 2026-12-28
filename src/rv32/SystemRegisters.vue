<script setup lang="ts">
import { computed } from 'vue'
import RegisterCell from '../components/RegisterCell.vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { explainCause, explainRules, explainSstatus, explainStatus, explainTimer, explainWaiting, modeName } from './csr'
import type { Machine } from './machine'
import { explainRanges, explainSatp } from './paging'

const emit = defineEmits<{ inspect: [address: number] }>()
const { machine, tick, previous } = useSimulator<Machine>()

const TITLES = ['the state, and the one before the trap', 'the address of the trap handler', 'where mret goes', 'why the last trap came', 'the address or instruction that failed', 'free for the kernel', 'the interrupts that may come', 'the interrupts that wait',
  'the exceptions for supervisor mode', 'the interrupts for supervisor mode', 'the address of the trap handler of supervisor mode', 'where sret goes', 'why the last trap to supervisor mode came', 'the address or instruction that failed there', 'free for supervisor mode', 'the page tables']
/** Only programs that use supervisor mode have something to see in the others. */
const MACHINE = 8
const regs = computed(() => {
  void tick.value
  // The general registers come first.
  return machine.systemValues().slice(0, machine.supervisor ? undefined : MACHINE).map(([name, value], k) => ({ name, value, changed: value !== previous.value[32 + k], title: `${name}: ${TITLES[k]}` }))
})
const notes = computed(() => {
  void tick.value
  const s = machine.system, more = machine.supervisor, pages = machine.mapped
  return [
    ['Now', `${modeName(s.mode)} mode`],
    ['mstatus', explainStatus(s.mstatus)],
    ...(more ? [['sstatus', explainSstatus(s.mstatus)]] : []),
    ['mcause', s.seen & 2 ? explainCause(s.mcause) : 'no trap yet'],
    ...(more ? [['scause', s.seen & 1 ? explainCause(s.scause) : 'no trap yet'], ['Paging', explainSatp(s.satp)], ...(pages.length ? [['Pages', explainRanges(pages)]] : [])] : []),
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
