<script setup lang="ts">
import LearnPage from './LearnPage.vue'
</script>

<template>
  <LearnPage>
    <template #about>
        <p>A course for learning on your own, from the first instruction to the last. It teaches Thumb-2, the instruction set of Cortex-M microcontrollers, with its DSP and floating-point extensions, and then the ARM instruction set of larger processors with NEON. Everything runs in this browser. You need no experience with assembly. Having written a few small programs in any language helps.</p>
    </template>
    <template #levels="{ after: afterSkip }">
          <li><strong>Beginner:</strong> the first five units, in order. They teach you to write programs. Then skip to <a :href="`#${afterSkip.id}`">{{ afterSkip.title }}</a>. You need nothing from the other units.</li>
          <li><strong>Intermediate:</strong> well-known algorithms, the rest of the instructions, interrupts and floating point. If you already know the basics of ARM, start here.</li>
          <li><strong>Advanced:</strong> vectors with NEON, fast code, and the parts of an operating system: memory, tasks, system calls and crash reports.</li>
    </template>
    <template #references>
        <p>Links in the lessons lead to the <a href="../thumb-2/">Thumb-2 reference</a> and the <a href="../arm/">ARM reference</a>, which explain every instruction in detail. Use them as dictionaries, not as books to read through.</p>
    </template>
  </LearnPage>
</template>
