<script setup lang="ts">
import { computed } from 'vue'
import InstructionBits from '../components/InstructionBits.vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { disassemble, fieldsOf, nameOf, typeOf } from './isa'
import type { Machine } from './machine'
import { describeOp } from './reference'

const { machine, tick, program } = useSimulator<Machine>()

const info = computed(() => {
  void tick.value
  const p = program.value
  if (!p) return null
  // Labels belong to places in memory.
  const { pc, place } = machine
  const i = machine.instructionAt(place)
  if (!i) return null
  return {
    pc, place, text: disassemble(i, place, (a) => [...p.symbols].find(([, v]) => v === a)?.[0]), form: typeOf(i), about: describeOp(nameOf(i)), top: 8 * i.size - 1, article: i.format === 'illegal' ? '' : `./reference/#${nameOf(i)}`,
    fields: fieldsOf(i).map((f) => ({ ...f, value: parseInt(f.bits, 2) })),
    reserved: i.op === 'sc.w' ? { holds: machine.holds(machine.r[i.rs1]) } : null,
    branch: i.format === 'B' ? { taken: machine.taken(i) } : null,
  }
})
</script>

<template>
  <section class="panel inspector" aria-label="Next instruction">
    <template v-if="info">
      <div class="ins-head">
        <code class="ins-text"><b>{{ info.text.mnemonic }}</b> {{ info.text.operands }}</code>
        <span class="ins-addr">{{ hex(info.pc) }}<template v-if="info.place !== info.pc"> at {{ hex(info.place) }}</template>, {{ info.form }}</span>
      </div>
      <p class="ins-about">
        {{ info.about }}.
        <a v-if="info.article" :href="info.article" target="_blank">Read more</a>{{ ' ' }}
        <span v-if="info.branch" :class="info.branch.taken ? 'pass' : 'skip'">{{ info.branch.taken ? 'The condition is true, so it jumps.' : 'The condition is false, so it goes on.' }}</span>
        <span v-if="info.reserved" :class="info.reserved.holds ? 'pass' : 'skip'">{{ info.reserved.holds ? 'The word is still reserved, so it stores.' : 'The word is not reserved, so it stores nothing.' }}</span>
      </p>
      <InstructionBits :rows="[info.fields]" :tops="[info.top]" unnamed="Not an instruction" />
    </template>
    <p v-else class="empty">No instruction at the program counter.</p>
  </section>
</template>
