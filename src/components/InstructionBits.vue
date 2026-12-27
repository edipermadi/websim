<script setup lang="ts">
import { computed } from 'vue'

interface Field { name: string; bits: string; value: number; kind: string }
const props = defineProps<{ /** One row of 32 bits, or halfwords. */ rows: Field[][]; /** The number of the first bit in each row. */ tops: number[]; /** What to call a field without a name. */ unnamed: string }>()

const numbered = computed(() => props.rows.map((row, r) => {
  let next = props.tops[r]
  const fields = row.map((f) => {
    const high = next
    next -= f.bits.length
    const place = high === next + 1 ? `bit ${high}` : `bits ${high} to ${next + 1}`
    return { ...f, high, title: `${f.name ? `${f.name} = ${f.value}` : props.unnamed}, ${place}` }
  })
  return { fields, numbers: Array.from({ length: props.tops[r] - next }, (_, k) => props.tops[r] - k) }
}))
</script>

<template>
  <div class="bits" :class="{ whole: numbered.some((r) => r.numbers.length > 16) }">
    <div v-for="(row, r) in numbered" :key="r" class="half">
      <small v-for="n in row.numbers" :key="`bit ${n}`" aria-hidden="true">{{ n }}</small>
      <div v-for="f in row.fields" :key="f.high" class="field" :class="f.kind" :style="{ gridColumn: `span ${f.bits.length}` }" :title="f.title">
        <span class="cells"><i v-for="(b, k) in f.bits" :key="k">{{ b }}</i></span>
        <span class="field-name">{{ f.name }}</span>
      </div>
    </div>
  </div>
</template>
