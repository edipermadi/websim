<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import type { Machine } from '../core/machine'
import { hex } from '../core/bits'
import { formatFloat } from '../core/vfp'

const { machine, tick, previousFp } = useSimulator<Machine>()
const VIEWS = { s: 'Single (s)', d: 'Double (d)', f32: 'Quad (q), f32', i32: 'Quad (q), 32-bit', i16: 'Quad (q), 16-bit', i8: 'Quad (q), 8-bit' }
const chosen = ref<keyof typeof VIEWS>('s')
const hasNeon = computed(() => { void tick.value; return machine.fpuKind === 'neon' })
const views = computed(() => Object.entries(VIEWS).filter(([k]) => hasNeon.value || k.length === 1))
/** Falls back to s registers when the program no longer targets NEON. */
const view = computed(() => (hasNeon.value || chosen.value.length === 1 ? chosen.value : 's'))
const quad = computed(() => view.value.length > 1)

const regs = computed(() => {
  void tick.value
  const { fpu } = machine
  const old = previousFp.value
  if (quad.value) {
    // Highest lane first, so that the text reads like the 128-bit value.
    const bits = Number(view.value.slice(1))
    const word = (w: number) => {
      if (view.value === 'f32') return [formatFloat(fpu.single(w), true)]
      const text = hex(fpu.words[w])
      return Array.from({ length: 32 / bits }, (_, k) => text.slice((k * bits) / 4, ((k + 1) * bits) / 4))
    }
    return Array.from({ length: 16 }, (_, n) => {
      const words = [3, 2, 1, 0].map((k) => 4 * n + k)
      return {
        name: `q${n}`, value: words.flatMap(word).join(' '), lanes: words.flatMap(word), raw: words.map((w) => hex(fpu.words[w])).join(''),
        changed: words.some((w) => fpu.words[w] !== old[w]),
      }
    })
  }
  if (view.value === 'd') {
    return Array.from({ length: machine.profile === 'a' ? 32 : 16 }, (_, n) => ({
      lanes: null as string[] | null, name: `d${n}`, value: formatFloat(fpu.double(n), false), raw: hex(fpu.words[2 * n + 1]) + hex(fpu.words[2 * n]),
      changed: fpu.words[2 * n] !== old[2 * n] || fpu.words[2 * n + 1] !== old[2 * n + 1],
    }))
  }
  return Array.from({ length: 32 }, (_, n) => ({ lanes: null as string[] | null, name: `s${n}`, value: formatFloat(fpu.single(n), true), raw: hex(fpu.words[n]), changed: fpu.words[n] !== old[n] }))
})

const ROUNDING = ['to nearest', 'up', 'down', 'toward zero']
const EXCEPTIONS = [['IOC', 0, 'Invalid operation'], ['DZC', 1, 'Division by zero'], ['OFC', 2, 'Overflow'], ['UFC', 3, 'Underflow'], ['IXC', 4, 'Inexact result'], ['IDC', 7, 'Denormal input flushed to zero'], ['QC', 27, 'A NEON result was saturated']] as const
const status = computed(() => {
  void tick.value
  const v = machine.fpu.fpscr
  return {
    flags: [...'NZCV'].map((name, k) => ({ name, title: `FPSCR ${name}, set by vcmp`, on: (v >>> (31 - k)) & 1 })),
    exceptions: EXCEPTIONS.filter(([name]) => name !== 'QC' || hasNeon.value).map(([name, bit, title]) => ({ name, title, on: (v >>> bit) & 1 })),
    rounding: ROUNDING[(v >>> 22) & 3],
  }
})
</script>

<template>
  <div v-if="quad" class="qregs">
    <div v-for="r in regs" :key="r.name" class="freg" :class="{ changed: r.changed }" :title="`0x${r.raw}`">
      <span class="reg-name">{{ r.name }}</span><span class="lanes" :style="{ gridTemplateColumns: `repeat(${r.lanes!.length}, minmax(0, 1fr))` }"><span v-for="(l, k) in r.lanes" :key="k" class="fval" :title="`Lane ${r.lanes!.length - 1 - k}: ${l}`">{{ l }}</span></span>
    </div>
  </div>
  <div v-else class="fregs">
    <div v-for="r in regs" :key="r.name" class="freg" :class="{ changed: r.changed }" :title="`${r.value} (0x${r.raw})`">
      <span class="reg-name">{{ r.name }}</span><span class="fval">{{ r.value }}</span>
    </div>
  </div>
  <div class="flags">
    <span v-for="f in status.flags" :key="f.name" class="flag" :class="{ on: f.on }" :title="f.title">{{ f.name }}<b>{{ f.on }}</b></span>
    <span v-for="e in status.exceptions" :key="e.name" class="exc" :class="{ on: e.on }" :title="e.title">{{ e.name }}</span>
    <span class="state" title="Rounding mode">Rounds {{ status.rounding }}</span>
    <select :value="view" class="mini" @change="chosen = ($event.target as HTMLSelectElement).value as typeof chosen" aria-label="Register view"><option v-for="[k, title] in views" :key="k" :value="k">{{ title }}</option></select>
  </div>
</template>
