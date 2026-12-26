<script setup lang="ts">
import LearnPage from '../../learn/LearnPage.vue'
</script>

<template>
  <LearnPage>
    <template #about>
      <p>A course for learning on your own, from the first instruction to vectors and switching between tasks. It teaches A64, the instruction set of 64-bit ARM CPUs. These are in nearly every phone, in many laptops and servers, and in boards such as the Raspberry Pi. Everything runs in this browser. You need no experience with assembly. Having written a few small programs in any language helps.</p>
    </template>
    <template #levels="{ after }">
      <li><strong>Beginner:</strong> the first five units, in order. They teach you to write programs with loops, memory and functions. Then skip to <a :href="`#${after.id}`">{{ after.title }}</a>. You need nothing from the other units.</li>
      <li><strong>Intermediate:</strong> well-known algorithms, the rest of the integer instructions, and floating point. If you know assembly for another CPU, read the first two units quickly and start here.</li>
      <li><strong>Advanced:</strong> vectors with NEON, fast code, code whose time gives nothing away, machine code, and the parts of an operating system: memory, tasks, locks and system calls.</li>
    </template>
    <template #references>
      <p>Links in the lessons lead to the <a href="../reference/">A64 reference</a>, which explains every instruction in detail. Use it as a dictionary, not as a book to read through.</p>
    </template>
  </LearnPage>
</template>
