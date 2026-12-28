<script setup lang="ts">
import { computed, ref } from 'vue'
import { GROUPS as FUNCTIONS } from './libc'
import { ABI, GROUPS, SERVICES } from './reference'

const LIBRARY = Object.values(FUNCTIONS).flat().join(', ')
const filter = ref('')
const groups = computed(() => {
  const q = filter.value.trim().toLowerCase()
  return GROUPS.map((g) => ({ title: g.title, entries: Object.entries(g.entries).filter(([n, d]) => !q || n.includes(q) || d.toLowerCase().includes(q)) })).filter((g) => g.entries.length)
})
</script>

<template>
  <div class="mem">
    <div class="mem-bar"><input v-model="filter" type="search" aria-label="Search instructions" placeholder="Search instructions" /><a href="./learn/" target="_blank">Course</a><a href="./reference/" target="_blank">RV32 reference</a></div>
    <div class="scroll reference">
      <template v-if="!filter.trim()">
        <h3>Simulator services</h3>
        <p>Put the number in <code>a7</code> and use <code>ecall</code>. The numbers are those of the RARS simulator.</p>
        <dl><template v-for="[n, d] in SERVICES" :key="n"><dt>{{ n }}</dt><dd>{{ d }}</dd></template></dl>
        <h3>C library</h3>
        <p>Call functions of picolibc with <code>call</code>: {{ LIBRARY }}. See <a href="./reference/#library" target="_blank">C library and QEMU</a>.</p>
        <h3>Registers</h3>
        <dl><template v-for="[n, d] in ABI" :key="n"><dt>{{ n }}</dt><dd>{{ d }}</dd></template></dl>
        <h3>Memory map</h3>
        <dl>
          <dt>00010000</dt><dd>Code and .rodata, 128 KB, read-only</dd>
          <dt>00030000</dt><dd>The C library, if the program calls it</dd>
          <dt>02000000</dt><dd>Timer and software interrupts</dd>
          <dt>0c000000</dt><dd>Interrupt controller for devices: a PLIC</dd>
          <dt>10000000</dt><dd>Serial port: a 16550. See <a href="./reference/#serial-port" target="_blank">Serial port and its interrupt</a></dd>
          <dt>20000000</dt><dd>.data, then .bss, 64 KB of RAM</dd>
          <dt>20010000</dt><dd>Initial sp; the stack grows down from here</dd>
          <dt>20010000</dt><dd>Data and heap of the C library, 64 KB, if the program calls it</dd>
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
