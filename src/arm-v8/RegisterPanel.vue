<script setup lang="ts">
import { computed, ref } from 'vue'
import RegisterCell from '../components/RegisterCell.vue'
import { useSimulator } from '../composables/useSimulator'
import { hex64, type Machine } from './machine'
import SystemRegisters from './SystemRegisters.vue'
import VectorRegisters from './VectorRegisters.vue'

const emit = defineEmits<{ inspect: [address: number] }>()
const { machine, tick, previous } = useSimulator<Machine>()

const chosen = ref<'general' | 'vectors' | 'system'>('general')
// Only a program that uses EL1 has something to see in the last one.
const view = computed(() => { void tick.value; return chosen.value === 'system' && !machine.privileged ? 'general' : chosen.value })
const FLAGS = [['N', 'Negative'], ['Z', 'Zero'], ['C', 'Carry, or no borrow'], ['V', 'Signed overflow']]
const ROLES: Record<number, string> = { 29: ', the frame pointer', 30: ', the link register', 31: ', the stack pointer' }

const regs = computed(() => {
  void tick.value
  return [...machine.x].map((value, i) => {
    const digits = hex64(value)
    // Leading zeros are dimmed, since most values are short.
    const zeros = /^0*(?=.)/.exec(digits)![0]
    const name = i === 31 ? 'sp' : `x${i}`
    const changed = machine.r[2 * i] !== previous.value[2 * i] || machine.r[2 * i + 1] !== previous.value[2 * i + 1]
    return { name, zeros, digits: digits.slice(zeros.length), changed, address: value < 0x100000000n ? Number(value) : null, title: `${name}${ROLES[i] ?? ''} = ${BigInt.asIntN(64, value)}` }
  })
})
const state = computed(() => { void tick.value; return { pc: machine.pc, nzcv: machine.nzcv, level: machine.privileged ? machine.system.el : null } })
</script>

<template>
  <section class="panel registers" aria-label="Registers">
    <div class="reg-switch">
      <button type="button" :aria-pressed="view === 'general'" @click="chosen = 'general'">General</button>
      <button type="button" :aria-pressed="view === 'vectors'" @click="chosen = 'vectors'">Floating point and vectors</button>
      <button v-if="state.level !== null" type="button" :aria-pressed="view === 'system'" @click="chosen = 'system'">System</button>
      <span class="state" :title="state.level === null ? undefined : `Exception level ${state.level}: ${state.level ? 'the kernel' : 'a program'}`">A64{{ state.level === null ? '' : `, EL${state.level}` }}</span>
    </div>
    <VectorRegisters v-if="view === 'vectors'" />
    <SystemRegisters v-else-if="view === 'system'" @inspect="emit('inspect', $event)" />
    <div v-else class="regs wide32">
      <RegisterCell v-for="r in regs" :key="r.name" :name="r.name" :digits="r.digits" :zeros="r.zeros" :title="r.title" :changed="r.changed" :address="r.address" @inspect="emit('inspect', $event)" />
    </div>
    <div class="flags">
      <span v-for="([f, title], k) in FLAGS" :key="f" class="flag" :class="{ on: state.nzcv & (8 >> k) }" :title="title">{{ f }}<b>{{ state.nzcv & (8 >> k) ? 1 : 0 }}</b></span>
      <span class="flag" title="Program counter: the address of the next instruction">pc<b>{{ state.pc.toString(16).padStart(8, '0') }}</b></span>
    </div>
  </section>
</template>
