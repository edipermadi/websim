<script setup lang="ts">
import type { BitField } from './book'
/** Names too long for a one-bit cell; the full name is in the tooltip. */
const SHORT: Record<string, string> = { sign: '±', shift: 'sh' }
defineProps<{ /** Two halfwords, or one row of 16 or 32 bits. */ rows: BitField[][] }>()
const wide = (row: BitField[]) => row.reduce((n, f) => n + f.width, 0) > 16
const kind = (f: BitField) => (f.fixed ? 'fixed' : /^(R|V|C|SP|list|[DNM]$|r[ds])/.test(f.name) ? 'reg' : /^(imm|n|n-1|lsb|msb|width-1|rot|shift|sign|J|words|option|shamt|imm\[.*|imm(\d+|lo|hi|[rs])|hw|b5|b40|nzcv|immh|immb|abc|defgh|scale)$/.test(f.name) ? 'imm' : 'ctl')
</script>

<template>
  <div class="diagram">
    <div v-for="(row, h) in rows" :key="h" class="halfword" :class="{ word: wide(row) }">
      <span v-for="(f, k) in row" :key="k" :class="kind(f)" :style="{ gridColumn: `span ${f.width}` }" :title="f.fixed ? (f.role ? `${f.role}, fixed` : 'Fixed bits') : `${f.name}, ${f.width} bit${f.width > 1 ? 's' : ''}`">
        <template v-if="f.fixed"><i v-for="(b, n) in f.text" :key="n">{{ b }}</i></template>
        <template v-else>{{ (f.width === 1 && SHORT[f.name]) || f.text }}</template>
      </span>
    </div>
  </div>
</template>
