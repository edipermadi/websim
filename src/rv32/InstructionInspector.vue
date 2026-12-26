<script setup lang="ts">
import { computed } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { disassemble, fieldsOf } from './isa'
import type { Machine } from './machine'
import { describeOp } from './reference'

const { machine, tick, program } = useSimulator<Machine>()
const FORMATS: Record<string, string> = { load: 'I-type', shift: 'I-type', fence: 'I-type', system: 'I-type', illegal: 'unknown' }

const info = computed(() => {
  void tick.value
  const p = program.value
  if (!p) return null
  const { pc } = machine
  const i = machine.instructionAt(pc)
  if (!i) return null
  return {
    pc, text: disassemble(i, pc, (a) => [...p.symbols].find(([, v]) => v === a)?.[0]), form: FORMATS[i.format] ?? `${i.format}-type`, about: describeOp(i.op), article: i.format === 'illegal' ? '' : `./reference/#${i.op}`,
    fields: fieldsOf(i).map((f) => ({ ...f, value: parseInt(f.bits, 2) })),
    branch: i.format === 'B' ? { taken: machine.taken(i) } : null,
  }
})
</script>

<template>
  <section class="panel inspector" aria-label="Next instruction">
    <template v-if="info">
      <div class="ins-head">
        <code class="ins-text"><b>{{ info.text.mnemonic }}</b> {{ info.text.operands }}</code>
        <span class="ins-addr">{{ hex(info.pc) }}, {{ info.form }}</span>
      </div>
      <p class="ins-about">
        {{ info.about }}.
        <a v-if="info.article" :href="info.article" target="_blank">Read more</a>
        <span v-if="info.branch" :class="info.branch.taken ? 'pass' : 'skip'">{{ info.branch.taken ? 'The condition is true, so it jumps.' : 'The condition is false, so it goes on.' }}</span>
      </p>
      <div class="bits whole">
        <div class="half">
          <div v-for="(f, k) in info.fields" :key="k" class="field" :class="f.kind" :style="{ gridColumn: `span ${f.bits.length}` }" :title="f.name ? `${f.name} = ${f.value}` : 'Not an instruction'">
            <span class="cells"><i v-for="(b, n) in f.bits" :key="n">{{ b }}</i></span>
            <span class="field-name">{{ f.name }}</span>
          </div>
        </div>
      </div>
    </template>
    <p v-else class="empty">No instruction at the program counter.</p>
  </section>
</template>
