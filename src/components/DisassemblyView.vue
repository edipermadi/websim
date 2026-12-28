<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'

const { machine, tick, rows, running } = useSimulator()
const pc = computed(() => { void tick.value; return machine.place ?? machine.pc })
const box = ref<HTMLElement>()

async function follow() {
  await nextTick()
  const row = box.value?.querySelector<HTMLElement>('.pc')
  if (!row || !box.value) return
  // Scroll only this pane; scrollIntoView would also move the page on small screens.
  const top = row.offsetTop
  const { scrollTop, clientHeight } = box.value
  if (top < scrollTop + 30 || top > scrollTop + clientHeight - 50) box.value.scrollTop = top - clientHeight / 3
}
watch([pc, rows, running], follow, { immediate: true })
</script>

<template>
  <div ref="box" class="scroll">
    <table class="listing">
      <thead><tr><th>Address</th><th>Code</th><th>Label</th><th>Instruction</th></tr></thead>
      <tbody>
        <tr v-for="r in rows" :key="r.address" v-memo="[r, r.address === pc]" :class="{ pc: r.address === pc, data: r.data }">
          <td>{{ hex(r.address) }}</td>
          <td class="code">{{ r.bytes }}</td>
          <td class="label">{{ r.label }}</td>
          <td><b>{{ r.mnemonic }}</b> {{ r.operands }}</td>
        </tr>
      </tbody>
    </table>
    <p v-if="!rows.length" class="empty">Fix the errors in the source to see the machine code.</p>
  </div>
</template>
