<script setup lang="ts">
import { computed, inject } from 'vue'
import { BOOK, topBits, type BitField } from './book'
/** Names too long for a one-bit cell; the full name is in the tooltip. */
const SHORT: Record<string, string> = { sign: '±', shift: 'sh' }
const props = defineProps<{ /** Two halfwords, or one row of 16 or 32 bits. */ rows: BitField[][] }>()
const book = inject(BOOK, undefined)
/** Each row with the numbers of its bits, and of the highest bit of each field. */
const numbered = computed(() => {
  const tops = topBits(props.rows, book?.arm)
  return props.rows.map((row, r) => {
    let next = tops[r] + 1
    const fields = row.map((f) => { const high = next - 1; next -= f.width; return { ...f, high } })
    return { fields, bits: Array.from({ length: tops[r] + 1 - next }, (_, k) => tops[r] - k) }
  })
})
const place = (f: BitField & { high: number }) => (f.width > 1 ? `bits ${f.high} to ${f.high - f.width + 1} (${f.width} bits)` : `bit ${f.high}`)
const kind = (f: BitField) => (f.fixed ? 'fixed' : /^(R|V|C|SP|list|[DNM]$|r[ds])/.test(f.name) ? 'reg' : /^(imm|n|n-1|lsb|msb|width-1|rot|shift|sign|J|words|option|shamt|imm\[.*|imm(\d+|lo|hi|[rs])|hw|b5|b40|nzcv|immh|immb|abc|defgh|scale)$/.test(f.name) ? 'imm' : 'ctl')
</script>

<template>
  <div class="diagram">
    <div v-for="(row, h) in numbered" :key="h" class="halfword" :class="{ word: row.bits.length > 16 }">
      <small v-for="n in row.bits" :key="`bit ${n}`" aria-hidden="true">{{ n }}</small>
      <span v-for="(f, k) in row.fields" :key="k" :class="kind(f)" :style="{ gridColumn: `span ${f.width}` }" :title="`${f.fixed ? (f.role ? `${f.role}, fixed` : 'Fixed') : f.name}, ${place(f)}`">
        <template v-if="f.fixed"><i v-for="(b, n) in f.text" :key="n">{{ b }}</i></template>
        <template v-else>{{ (f.width === 1 && SHORT[f.name]) || f.text }}</template>
      </span>
    </div>
  </div>
</template>
