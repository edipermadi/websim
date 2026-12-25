<script setup lang="ts">
import type { BitField } from './index'
/** Names too long for a one-bit cell; the full name is in the tooltip. */
const SHORT: Record<string, string> = { sign: '±', shift: 'sh' }
defineProps<{ halves: BitField[][] }>()
const kind = (f: BitField) => (f.fixed ? 'fixed' : /^(R|V|C|SP|list|[DNM]$)/.test(f.name) ? 'reg' : /^(imm|n|n-1|lsb|msb|width-1|rot|shift|sign|J|words|option)$/.test(f.name) ? 'imm' : 'ctl')
</script>

<template>
  <div class="diagram">
    <div v-for="(half, h) in halves" :key="h" class="halfword">
      <span v-for="(f, k) in half" :key="k" :class="kind(f)" :style="{ gridColumn: `span ${f.width}` }" :title="f.fixed ? 'Fixed bits' : `${f.name}, ${f.width} bit${f.width > 1 ? 's' : ''}`">
        <template v-if="f.fixed"><i v-for="(b, n) in f.text" :key="n">{{ b }}</i></template>
        <template v-else>{{ (f.width === 1 && SHORT[f.name]) || f.text }}</template>
      </span>
    </div>
  </div>
</template>
