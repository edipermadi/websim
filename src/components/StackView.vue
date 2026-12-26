<script setup lang="ts">
import { computed } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'

const { arch, machine, tick, program } = useSimulator()
const { codeBase: CODE_BASE, ramBase: RAM_BASE, stackTop: STACK_TOP } = arch
const WORD = arch.stackWord ?? 4
const MAX = 64
/** All digits of an address or word, even beyond 32 bits. */
const digits = (v: bigint | number, n = 8) => v.toString(16).padStart(n, '0')

/** Names a word that points into the program, such as a saved return address. */
function hint(value: number): string {
  const p = program.value
  if (value === arch.returnAddress) return 'end of program'
  const special = arch.hint?.(value)
  if (!p || special) return special ?? ''
  if (value > 0xffffffff) return ''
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
  const sp = machine.sp
  if (sp < RAM_BASE || sp > STACK_TOP) return { sp, words: [], more: 0, bad: true }
  const total = Math.floor((STACK_TOP - sp) / WORD)
  const words = Array.from({ length: Math.min(total, MAX) }, (_, k) => {
    const address = sp + WORD * k
    let value = 0n
    for (let b = WORD - 1; b >= 0; b--) value = value * 256n + BigInt(machine.peek(address + b) ?? 0)
    return { address, value: digits(value, 2 * WORD), signed: String(BigInt.asIntN(8 * WORD, value)), hint: hint(Number(value)) }
  })
  return { sp, words, more: total - words.length, bad: false }
})
</script>

<template>
  <div class="scroll">
    <p v-if="view.bad" class="empty">sp is {{ digits(view.sp) }}, which is outside RAM.</p>
    <p v-else-if="!view.words.length" class="empty">{{ arch.emptyStack }}</p>
    <table v-else class="listing">
      <thead><tr><th>Address</th><th>Offset</th><th>Value</th><th>Signed</th><th>Points to</th></tr></thead>
      <tbody>
        <tr v-for="(w, k) in view.words" :key="w.address" :class="{ pc: k === 0 }">
          <td>{{ hex(w.address) }}</td><td>sp + {{ k * WORD }}</td><td>{{ w.value }}</td><td>{{ w.signed }}</td><td>{{ w.hint }}</td>
        </tr>
      </tbody>
    </table>
    <p v-if="view.more" class="empty">{{ view.more }} more words above.</p>
  </div>
</template>
