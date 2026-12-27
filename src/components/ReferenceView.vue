<script setup lang="ts">
import { computed, ref } from 'vue'
import { GROUPS as FUNCTIONS } from '../core/libc'
import { GROUPS, SERVICES, TARGETS } from '../reference'

const LIBRARY = Object.entries(FUNCTIONS).flatMap(([title, names]) => (title === 'Compiler support' ? [] : names)).join(', ')
const filter = ref('')
const groups = computed(() => {
  const q = filter.value.trim().toLowerCase()
  return GROUPS.map((g) => ({ title: g.title, entries: Object.entries(g.entries).filter(([n, d]) => !q || n.includes(q) || d.toLowerCase().includes(q)) })).filter((g) => g.entries.length)
})
</script>

<template>
  <div class="mem">
    <div class="mem-bar"><input v-model="filter" type="search" aria-label="Search instructions" placeholder="Search instructions" /><a href="./learn/" target="_blank">Course</a><a href="./arm/" target="_blank">ARM reference</a><a href="./thumb-2/" target="_blank">Thumb-2 reference</a></div>
    <div class="scroll reference">
      <template v-if="!filter.trim()">
        <h3>Simulator services</h3>
        <dl><template v-for="[n, d] in SERVICES" :key="n"><dt>{{ n }}</dt><dd>{{ d }}</dd></template></dl>
        <h3>C library</h3>
        <p>Call functions of newlib with <code>bl</code>: {{ LIBRARY }}. See <a href="./thumb-2/#library" target="_blank">C library and serial port</a>.</p>
        <h3>Exceptions</h3>
        <p>On ARMv7-M, writing a vector table's address to VTOR turns on interrupts, SysTick and fault handlers. <code>svc</code> keeps these services while the SVCall vector is 0. See <a href="./thumb-2/#exceptions" target="_blank">Cortex-M exceptions</a>.</p>
        <h3>ARM and Thumb</h3>
        <dl><template v-for="[n, d] in TARGETS" :key="n"><dt>{{ n }}</dt><dd>{{ d }}</dd></template></dl>
        <h3>Memory map</h3>
        <dl>
          <dt>00008000</dt><dd>Code and .rodata, 128 KB, read-only</dd>
          <dt>00018000</dt><dd>The C library, if the program calls it</dd>
          <dt>20000000</dt><dd>.data, then .bss, 64 KB of RAM</dd>
          <dt>20010000</dt><dd>Initial sp; the stack grows down from here</dd>
          <dt>20010000</dt><dd>Data and heap of the C library, 32 KB, if the program calls it</dd>
          <dt>40004000</dt><dd>Serial port on ARMv7-M: a CMSDK UART</dd>
          <dt>1c090000</dt><dd>Serial port on ARMv7-A: a PL011</dd>
          <dt>e000e000</dt><dd>System registers on ARMv7-M: SysTick, NVIC and faults</dd>
        </dl>
        <h3>Keys</h3>
        <dl>
          <dt>F8</dt><dd>Run or pause</dd><dt>F9</dt><dd>Step</dd><dt>Shift F9</dt><dd>Step back</dd><dt>F10</dt><dd>Step over a call</dd><dt>Ctrl B</dt><dd>Toggle a breakpoint on the current line</dd><dt>Tab</dt><dd>Accept a suggestion in the editor</dd><dt>Ctrl Space</dt><dd>Show suggestions</dd><dt>Shift Alt F</dt><dd>Format the program</dd>
        </dl>
      </template>
      <section v-for="g in groups" :key="g.title">
        <h3>{{ g.title }}</h3>
        <dl><template v-for="[n, d] in g.entries" :key="n"><dt>{{ n }}</dt><dd>{{ d }}</dd></template></dl>
      </section>
      <p v-if="!groups.length" class="empty">No instruction matches “{{ filter }}”.</p>
    </div>
  </div>
</template>
