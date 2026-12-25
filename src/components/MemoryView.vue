<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { CODE_BASE, RAM_BASE } from '../core/machine'

const { machine, tick, program, memoryAddress } = useSimulator()
const query = ref('')
const invalid = ref(false)
const ROWS = 32

const symbols = computed(() => [...(program.value?.symbols ?? [])].map(([name, address]) => ({ name, address })))

function go() {
  const q = query.value.trim()
  const sym = program.value?.symbols.get(q)
  const n = sym ?? (/^(0x)?[0-9a-f]{1,8}$/i.test(q) ? parseInt(q, 16) : NaN)
  invalid.value = Number.isNaN(n)
  if (!invalid.value) memoryAddress.value = n
}
const jump = (a: number) => { memoryAddress.value = a; query.value = ''; invalid.value = false }
const move = (rows: number) => { memoryAddress.value = Math.min(0xffffff00, Math.max(0, memoryAddress.value + rows * 16)) }

const lines = computed(() => {
  void tick.value
  const written = new Set(machine.lastWrites.flatMap((w) => Array.from(w.old, (_, k) => w.address + k)))
  const start = memoryAddress.value - (memoryAddress.value % 16)
  return Array.from({ length: ROWS }, (_, r) => {
    const address = start + r * 16
    const cells = Array.from({ length: 16 }, (_, k) => ({ value: machine.peek(address + k), hot: written.has(address + k), target: address + k === memoryAddress.value }))
    return { address, cells, text: cells.map(({ value: v }) => (v === null ? ' ' : v >= 32 && v < 127 ? String.fromCharCode(v) : '·')).join('') }
  })
})
</script>

<template>
  <div class="mem">
    <form class="mem-bar" @submit.prevent="go">
      <input v-model="query" list="symbols" aria-label="Address or label" placeholder="Address or label" :aria-invalid="invalid" spellcheck="false" />
      <datalist id="symbols"><option v-for="s in symbols" :key="s.name" :value="s.name" /></datalist>
      <button>Go</button>
      <button type="button" @click="jump(RAM_BASE)">Data</button>
      <button type="button" @click="jump(machine.r[13])">Stack</button>
      <button type="button" @click="jump(CODE_BASE)">Code</button>
      <button type="button" aria-label="Earlier addresses" @click="move(-ROWS)">↑</button>
      <button type="button" aria-label="Later addresses" @click="move(ROWS)">↓</button>
      <span v-if="invalid" class="skip">No such label, and not a hex address.</span>
    </form>
    <div class="scroll">
      <div v-for="l in lines" :key="l.address" class="mem-row">
        <span class="mem-addr">{{ hex(l.address) }}</span>
        <span class="mem-bytes"><i v-for="(c, k) in l.cells" :key="k" :class="{ hot: c.hot, target: c.target, none: c.value === null }">{{ c.value === null ? '--' : hex(c.value, 2) }}</i></span>
        <span class="mem-text">{{ l.text }}</span>
      </div>
    </div>
  </div>
</template>
