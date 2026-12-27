<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import ValueInput from './ValueInput.vue'

/** One register: its name shows memory at that address, and its value can be edited. */
const props = defineProps<{ name: string; digits: string; /** Leading zeros to dim. */ zeros?: string; decimal?: string; title?: string; changed: boolean; /** Null if it cannot be an address. */ address: number | null }>()
const emit = defineEmits<{ inspect: [address: number] }>()
const { arch, canEdit, edit } = useSimulator()
const editing = ref(false)
const button = ref<HTMLElement>()
const fixed = !arch.register(props.name)?.write

function save(text: string): string {
  const place = arch.register(props.name)
  return place ? edit(place, text) : ''
}
function close() {
  if (!editing.value) return
  const back = document.activeElement?.classList.contains('value-input')
  editing.value = false
  if (back) void nextTick(() => button.value?.focus())
}
</script>

<template>
  <div class="reg" :class="{ changed }" :title="title">
    <button type="button" class="reg-name" :disabled="address === null" :title="address === null ? undefined : `Show memory at ${name}`" @click="address !== null && emit('inspect', address)">{{ name }}</button>
    <ValueInput v-if="editing && canEdit" :value="`0x${zeros ?? ''}${digits}`" :label="`New value of ${name}`" :save="save" @close="close" />
    <button v-else ref="button" type="button" class="reg-hex" :disabled="fixed || !canEdit" :aria-label="`${name} = ${zeros ?? ''}${digits}${fixed ? '' : ', edit'}`" :title="fixed || !canEdit ? undefined : `Edit ${name}${title ? `. ${title}` : ''}`" @click="editing = true"><span class="zeros">{{ zeros }}</span>{{ digits }}</button>
    <span v-if="decimal !== undefined" class="reg-dec">{{ decimal }}</span>
  </div>
</template>
