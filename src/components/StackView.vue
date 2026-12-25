<script setup lang="ts">
import { computed } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { CODE_BASE, RAM_BASE, STACK_TOP } from '../core/machine'

const { machine, tick, program } = useSimulator()
const MAX = 64

/** Names a word that points into the program, such as a saved return address. */
function hint(value: number): string {
  const p = program.value
  if (!p || value === 0xffffffff) return value === 0xffffffff ? 'end of program' : ''
  if (value >= 0xffffffe0 && machine.profile === 'm') return 'return from exception'
  const a = value & ~1
  const inCode = a >= CODE_BASE && a < CODE_BASE + p.code.length
  if (!inCode && !(a >= RAM_BASE && a < RAM_BASE + p.data.length)) return ''
  let best = ''
  let at = -1
  for (const [name, addr] of p.symbols) if (addr <= a && addr > at) { best = name; at = addr }
  return best ? (a === at ? best : `${best} + ${a - at}`) : ''
}

const view = computed(() => {
  void tick.value
  const sp = machine.r[13]
  if (sp < RAM_BASE || sp > STACK_TOP) return { sp, words: [], more: 0, bad: true }
  const total = (STACK_TOP - sp) / 4
  const words = Array.from({ length: Math.min(total, MAX) }, (_, k) => {
    const address = sp + 4 * k
    let value = 0
    for (let b = 3; b >= 0; b--) value = value * 256 + (machine.peek(address + b) ?? 0)
    return { address, value, hint: hint(value) }
  })
  return { sp, words, more: total - words.length, bad: false }
})
</script>

<template>
  <div class="scroll">
    <p v-if="view.bad" class="empty">sp is {{ hex(view.sp) }}, which is outside RAM.</p>
    <p v-else-if="!view.words.length" class="empty">The stack is empty. push stores registers here and moves sp down.</p>
    <table v-else class="listing">
      <thead><tr><th>Address</th><th>Offset</th><th>Value</th><th>Signed</th><th>Points to</th></tr></thead>
      <tbody>
        <tr v-for="(w, k) in view.words" :key="w.address" :class="{ pc: k === 0 }">
          <td>{{ hex(w.address) }}</td><td>sp + {{ k * 4 }}</td><td>{{ hex(w.value) }}</td><td>{{ w.value | 0 }}</td><td>{{ w.hint }}</td>
        </tr>
      </tbody>
    </table>
    <p v-if="view.more" class="empty">{{ view.more }} more words above.</p>
  </div>
</template>
