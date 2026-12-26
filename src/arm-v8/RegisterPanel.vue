<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { hex64, type Machine } from './machine'
import VectorRegisters from './VectorRegisters.vue'

const emit = defineEmits<{ inspect: [address: number] }>()
const { machine, tick, previous } = useSimulator<Machine>()

const vectors = ref(false)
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
const state = computed(() => { void tick.value; return { pc: machine.pc, nzcv: machine.nzcv } })
</script>

<template>
  <section class="panel registers" aria-label="Registers">
    <div class="reg-switch">
      <button type="button" :aria-pressed="!vectors" @click="vectors = false">General</button>
      <button type="button" :aria-pressed="vectors" @click="vectors = true">Floating point and vectors</button>
      <span class="state">A64</span>
    </div>
    <VectorRegisters v-if="vectors" />
    <div v-else class="regs wide32">
      <button v-for="r in regs" :key="r.name" type="button" class="reg" :class="{ changed: r.changed }" :title="r.address === null ? r.title : `${r.title}. Show memory at this address`" @click="r.address !== null && emit('inspect', r.address)">
        <span class="reg-name">{{ r.name }}</span>
        <span class="reg-hex"><span class="zeros">{{ r.zeros }}</span>{{ r.digits }}</span>
      </button>
    </div>
    <div class="flags">
      <span v-for="([f, title], k) in FLAGS" :key="f" class="flag" :class="{ on: state.nzcv & (8 >> k) }" :title="title">{{ f }}<b>{{ state.nzcv & (8 >> k) ? 1 : 0 }}</b></span>
      <span class="flag" title="Program counter: the address of the next instruction">pc<b>{{ state.pc.toString(16).padStart(8, '0') }}</b></span>
    </div>
  </section>
</template>
