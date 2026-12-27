<script setup lang="ts">
import ToolIcon from './ToolIcon.vue'

defineProps<{ /** What it makes larger. */ name: string; on: boolean }>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <button type="button" class="tool maximize" :aria-label="on ? 'Restore all panes' : `Maximize ${name}`" :title="on ? 'Restore all panes (Esc)' : `Maximize ${name}`" @click="$emit('toggle')">
    <ToolIcon :path="on ? 'M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4' : 'M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4'" />
  </button>
</template>
