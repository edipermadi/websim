<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { THEMES, onThemeChange, saveTheme, savedTheme } from '../theme'

const theme = ref(savedTheme())
onBeforeUnmount(onThemeChange((t) => { theme.value = t }))
</script>

<template>
  <select v-model="theme" aria-label="Theme" @change="saveTheme(theme)"><option v-for="[id, label] in THEMES" :key="id" :value="id">{{ label }}</option></select>
</template>
