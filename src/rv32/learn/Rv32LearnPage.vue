<script setup lang="ts">
import LearnPage from '../../learn/LearnPage.vue'
</script>

<template>
  <LearnPage>
    <template #about>
      <p>A course for learning on your own, from the first instruction to switching between tasks. It teaches RV32IM: the 32-bit base of RISC-V, with multiplication and division. This instruction set is small, so you will know all of it in the end. Units on floating point, bit manipulation and short instructions follow, which many CPUs have in addition. Everything runs in this browser. You need no experience with assembly. Having written a few small programs in any language helps.</p>
    </template>
    <template #levels="{ after }">
      <li><strong>Beginner:</strong> the first five units, in order. They teach you to write programs with loops, memory and functions. Then skip to <a :href="`#${after.id}`">{{ after.title }}</a>. You need nothing from the other units.</li>
      <li><strong>Intermediate:</strong> well-known algorithms, and the rest of the instruction set: addresses, jumps, large numbers and data structures. Then numbers with a point. If you know assembly for another CPU, read the first two units quickly and start here.</li>
      <li><strong>Advanced:</strong> fast code, code whose time gives nothing away, machine code, and the parts of an operating system: memory, tasks and system calls. The last unit uses extensions that make code faster and smaller.</li>
    </template>
    <template #references>
      <p>Links in the lessons lead to the <a href="../reference/">RV32 reference</a>, which explains every instruction in detail. Use it as a dictionary, not as a book to read through.</p>
    </template>
  </LearnPage>
</template>
