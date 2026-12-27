<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import InstructionBits from '../components/InstructionBits.vue'
import { BOOK, KIT } from './book'
import { codeText, parseCode, swapped } from './machine-code'

const props = defineProps<{ /** From the address of the page. */ code: string }>()
const { name } = inject(BOOK)!
const kit = inject(KIT)!
const { unit, samples, decode, other, note } = kit.decoder
const LIMIT = 64

const text = ref(props.code)
watch(() => props.code, (code) => { if (code !== address(text.value)) text.value = code })
const parsed = computed(() => (text.value.trim() ? parseCode(text.value, unit) : []))
const units = computed(() => (typeof parsed.value === 'string' ? [] : parsed.value))
const problem = computed(() => (typeof parsed.value === 'string' ? parsed.value : ''))
const all = computed(() => decode(units.value))
const found = computed(() => all.value.slice(0, LIMIT))
const turned = computed(() => { const o = swapped(units.value, kit); return o && codeText(o, unit) })
/** The code as it goes into the address: always as values, so that a link says the same as the page. */
const address = (t: string) => { const p = parseCode(t, unit); return typeof p === 'string' ? '' : codeText(p, unit) }
const link = (code: string) => `#decode${code ? `=${code.replaceAll(' ', '+')}` : ''}`
// Without a new entry in the history for every key.
watch(text, (t) => { if (!problem.value) history.replaceState(null, '', link(address(t))) })
const number = (v: number) => (v > 9 ? `${v} (0x${v.toString(16)})` : String(v))
</script>

<template>
  <p>Enter {{ name }} machine code in hex to see which instructions it is, and what each bit is for.</p>
  <textarea v-model="text" rows="3" aria-label="Machine code in hex" :aria-invalid="problem !== ''" :placeholder="samples[0].code" spellcheck="false" autocapitalize="off" autocomplete="off" />
  <p class="hint">{{ unit === 2 ? 'Numbers of 4 or 8 digits are halfwords, the first one first, as in a listing.' : unit === 'mixed' ? 'Numbers of 4 or 8 digits are instructions, as in a listing.' : 'Numbers of 8 digits are instructions, as in a listing.' }} Pairs of digits separated by spaces are bytes in the order they have in memory. <template v-if="note">{{ note }} </template><template v-if="other">For {{ other.name }} code, use <a :href="`${other.href}#decode`">its own decoder</a>.</template></p>
  <p>Examples: <template v-for="(s, k) in samples" :key="s.code"><template v-if="k">, </template><a :href="link(s.code)" @click.prevent="text = s.code">{{ s.label }}</a></template></p>
  <div role="status">
    <p v-if="problem" class="problem">{{ problem }}</p>
    <p v-else-if="turned">Are these bytes in memory order? As instructions they would be <a :href="link(turned)" @click.prevent="text = turned">{{ turned }}</a></p>
  </div>
  <section v-for="(d, k) in found" :key="`${k} ${d.code}`" class="encoding decoded">
    <h2><code>{{ d.text }}</code><span>{{ d.code }}<template v-if="d.form">, {{ d.form }}</template></span></h2>
    <p>{{ d.about }}. <a v-if="d.article" :href="`#${d.article}`">Read more</a></p>
    <InstructionBits :rows="d.rows" :tops="d.tops" unnamed="Fixed bits" />
    <div v-if="d.fields.length" class="table"><table>
      <thead><tr><th>Field</th><th>Bits</th><th>Value</th><th>Meaning</th></tr></thead>
      <tbody><tr v-for="(f, n) in d.fields" :key="n"><td>{{ f.name }}</td><td><code>{{ f.bits }}</code></td><td>{{ number(f.value) }}</td><td>{{ f.meaning }}</td></tr></tbody>
    </table></div>
  </section>
  <p v-if="all.length > LIMIT">Only the first {{ LIMIT }} of {{ all.length }} instructions are shown.</p>
  <p v-if="found.length" class="hint">Addresses are calculated as if the code started at address 0.</p>
</template>
