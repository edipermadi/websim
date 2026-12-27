<script setup lang="ts">
import { computed } from 'vue'
import RegisterCell from '../components/RegisterCell.vue'
import { useSimulator } from '../composables/useSimulator'
import { hex64, type Machine } from './machine'
import { explainInterrupts, explainMasks, explainStatus, explainSyndrome, explainTimer } from './syndrome'

const emit = defineEmits<{ inspect: [address: number] }>()
const { machine, tick, previous } = useSimulator<Machine>()

const TITLES = ['the vector table', 'where eret goes', 'the state that eret restores', 'why the last exception came', 'the address of the last failed access', 'the stack pointer of EL0', 'the stack pointer of EL1', 'free for the kernel']
const regs = computed(() => {
  void tick.value
  const words = machine.systemWords()
  return machine.systemValues().map(([name, value], k) => {
    const digits = hex64(value)
    const zeros = /^0*(?=.)/.exec(digits)![0]
    // The words of the general registers come first.
    const changed = [2 * k, 2 * k + 1].some((w) => words[w] !== previous.value[64 + w])
    return { name, zeros, digits: digits.slice(zeros.length), changed, address: value < 0x100000000n ? Number(value) : null, title: `${name}: ${TITLES[k]}` }
  })
})
const notes = computed(() => {
  void tick.value
  const s = machine.system, left = machine.untilTimer, { waiting, active } = machine.interrupts
  const used = left !== null || machine.gic.on
  return [
    ['Now', `EL${s.el}${s.el && !s.spsel ? ' with sp_el0' : ''}, ${explainMasks(s.daif)}`],
    ['spsr_el1', explainStatus(s.spsr)],
    ['esr_el1', explainSyndrome(s.esr) || 'no exception yet'],
    ...(used ? [['Timer', explainTimer(left)], ['Interrupts', explainInterrupts(machine.gic.on, waiting, active)]] : []),
  ]
})
</script>

<template>
  <div class="regs sys">
    <RegisterCell v-for="r in regs" :key="r.name" :name="r.name" :digits="r.digits" :zeros="r.zeros" :title="r.title" :changed="r.changed" :address="r.address" @inspect="emit('inspect', $event)" />
  </div>
  <dl class="sys-notes"><template v-for="[name, text] in notes" :key="name"><dt>{{ name }}</dt><dd>{{ text }}</dd></template></dl>
</template>
