<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { limit } from '../panes'

/** Divides the element it is in. `share` is the part of the pane before it, or undefined for the usual size. */
const props = defineProps<{ label: string; /** Panes are side by side. */ columns?: boolean; share?: number; /** The least size of both panes, in pixels. */ least: [number, number]; /** The most that the pane before it needs, in pixels. */ most?: () => number }>()
const emit = defineEmits<{ move: [share: number | undefined]; done: [] }>()
const bar = ref<HTMLElement>()
const now = ref(50)
/** Where in the divider it was grabbed. */
let grip = 0

function sizes() {
  const own = bar.value!.getBoundingClientRect()
  const all = bar.value!.parentElement!.getBoundingClientRect()
  return props.columns ? { at: own.left - all.left, start: all.left, total: all.width - own.width } : { at: own.top - all.top, start: all.top, total: all.height - own.height }
}
function moveTo(at: number) {
  const { total } = sizes()
  const most = props.most?.() ?? Infinity
  const share = limit(at / total, total, ...props.least)
  // As large as its contents is the usual size, which then also follows them.
  emit('move', share * total >= most ? undefined : share)
}
const pointer = (e: PointerEvent) => (props.columns ? e.clientX : e.clientY)

function grab(e: PointerEvent) {
  if (e.button) return
  const { at, start } = sizes()
  grip = pointer(e) - start - at
  bar.value!.setPointerCapture(e.pointerId)
}
function drag(e: PointerEvent) {
  if (bar.value!.hasPointerCapture(e.pointerId)) moveTo(pointer(e) - sizes().start - grip)
}
function key(e: KeyboardEvent) {
  const step = (props.columns ? { ArrowLeft: -20, ArrowRight: 20 } : { ArrowUp: -20, ArrowDown: 20 } as Record<string, number>)[e.key as 'ArrowLeft']
  if (step) moveTo(sizes().at + step)
  else if (e.key === 'Home') moveTo(0)
  else if (e.key === 'End') moveTo(sizes().total)
  else if (e.key === 'Enter') emit('move', undefined)
  else return
  e.preventDefault()
  emit('done')
}
function usual() { emit('move', undefined); emit('done') }
function measure() { const { at, total } = sizes(); if (total > 0) now.value = Math.round((100 * at) / total) }
onMounted(measure)
watch(() => props.share, measure, { flush: 'post' })
</script>

<template>
  <div
    ref="bar" class="divider" :class="{ columns }" role="separator" tabindex="0" :aria-label="label" :aria-orientation="columns ? 'vertical' : 'horizontal'" :aria-valuenow="now" aria-valuemin="0" aria-valuemax="100"
    title="Drag to resize. Double-click for the usual size." @pointerdown="grab" @pointermove="drag" @lostpointercapture="emit('done')" @dblclick="usual" @keydown="key"
  />
</template>
