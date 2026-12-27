<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { WATCH_SIZES, watchHex, watchSigned } from '../watch'

const { tick, program, watches, addWatch, removeWatch, watched, watchedBefore } = useSimulator()
const text = ref('')
const size = ref(4)
const problem = ref('')
const NAMES: Record<number, string> = { 1: '1 byte', 2: '2 bytes', 4: '4 bytes', 8: '8 bytes' }

function add() {
  problem.value = addWatch({ text: text.value.trim(), size: size.value })
  if (!problem.value) text.value = ''
}
const rows = computed(() => {
  void tick.value
  return watches.value.map((spec, k) => {
    const w = watched.value[k]
    if (!program.value || w === undefined) return { spec, size: '', value: '', signed: '', changed: false, error: 'The program does not assemble yet.' }
    if (typeof w === 'string') return { spec, size: '', value: '', signed: '', changed: false, error: w }
    const v = w.read()
    return { spec, size: NAMES[w.size], value: watchHex(v, w.size), signed: watchSigned(v, w.size), changed: v !== watchedBefore.value[k], error: '' }
  })
})
</script>

<template>
  <div class="mem">
    <form class="mem-bar" @submit.prevent="add">
      <input v-model="text" list="watch-symbols" aria-label="Register, label or address to watch" placeholder="Register, label or address" :aria-invalid="problem !== ''" spellcheck="false" autocapitalize="off" @input="problem = ''" />
      <datalist id="watch-symbols"><option v-for="name in program?.symbols.keys() ?? []" :key="name" :value="name" /></datalist>
      <select v-model="size" aria-label="Size in memory" title="Size in memory. Registers are watched whole"><option v-for="s in WATCH_SIZES" :key="s" :value="s">{{ NAMES[s] }}</option></select>
      <button :disabled="!text.trim()">Watch</button>
      <span class="skip" role="status">{{ problem }}</span>
    </form>
    <div class="scroll">
      <p v-if="!rows.length" class="empty">Running pauses when a watched value changes, and shows the instruction that did it. Storing the same value again does not count.</p>
      <table v-else class="listing">
        <thead><tr><th>Watching</th><th>Size</th><th>Value</th><th>Signed</th><th><span class="hidden">Remove</span></th></tr></thead>
        <tbody>
          <tr v-for="(r, k) in rows" :key="`${r.spec.text}/${r.spec.size}`" :class="{ pc: r.changed }">
            <td>{{ r.spec.text }}</td>
            <td v-if="r.error" colspan="3" class="skip">{{ r.error }}</td>
            <template v-else><td>{{ r.size }}</td><td>{{ r.value }}</td><td>{{ r.signed }}</td></template>
            <td><button type="button" class="mini" :aria-label="`Stop watching ${r.spec.text}`" @click="removeWatch(k)">Remove</button></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
