<script setup lang="ts">
import { onMounted, ref } from 'vue'

/** Edits one value in place. Enter saves; Escape or leaving the field does not. */
const props = defineProps<{ value: string; label: string; /** Returns what is wrong, or ''. */ save: (text: string) => string; /** How to write it. */ format?: string }>()
const emit = defineEmits<{ close: [] }>()
const text = ref(props.value)
const problem = ref('')
const box = ref<HTMLInputElement>()
onMounted(() => { box.value?.focus(); box.value?.select() })
function enter() {
  problem.value = props.save(text.value)
  if (!problem.value) emit('close')
}
</script>

<template>
  <input ref="box" v-model="text" class="value-input" :aria-label="label" :aria-invalid="problem !== ''" :title="problem || `Enter saves, Escape cancels. ${format ?? 'Decimal, or hex with 0x'}`" spellcheck="false" autocomplete="off" autocapitalize="off" @input="problem = ''" @keydown.enter.prevent="enter" @keydown.esc="emit('close')" @blur="emit('close')" />
</template>
