<script setup lang="ts">
import { computed } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { disassemble, fieldsOf } from './isa'
import type { Machine } from './machine'
import { describeOp, isInteger } from './reference'

const { machine, tick, program } = useSimulator<Machine>()

const info = computed(() => {
  void tick.value
  const p = program.value
  if (!p) return null
  const { pc } = machine
  const i = machine.instructionAt(pc)
  if (!i) return null
  const text = disassemble(i, pc, (a) => [...p.symbols].find(([, v]) => v === a)?.[0])
  const holds = machine.test(i)
  const vector = i.kind === 'vector' || /^f/.test(i.kind)
  const branch = ['bcond', 'cbz', 'tbz'].includes(i.kind)
  return {
    // What the alias stands for, when another name is shown.
    pc, text, article: i.kind === 'illegal' ? '' : `./reference/#${text.mnemonic}${vector && isInteger(text.mnemonic) ? '-vector' : ''}`, about: describeOp(text.mnemonic, vector), real: i.kind === 'illegal' || i.kind === 'bcond' || text.mnemonic === i.op ? '' : `encoded as ${i.op}`,
    fields: fieldsOf(i).map((f) => ({ ...f, value: parseInt(f.bits, 2) })),
    test: holds === null ? null : { holds, text: `The condition is ${holds ? 'true' : 'false'}${branch ? (holds ? ', so it branches' : ', so it goes on') : ''}.` },
  }
})
</script>

<template>
  <section class="panel inspector" aria-label="Next instruction">
    <template v-if="info">
      <div class="ins-head">
        <code class="ins-text"><b>{{ info.text.mnemonic }}</b> {{ info.text.operands }}</code>
        <span class="ins-addr">{{ hex(info.pc) }}<template v-if="info.real">, {{ info.real }}</template></span>
      </div>
      <p class="ins-about">
        {{ info.about }}.
        <a v-if="info.article" :href="info.article" target="_blank">Read more</a>{{ ' ' }}
        <span v-if="info.test" :class="info.test.holds ? 'pass' : 'skip'">{{ info.test.text }}</span>
      </p>
      <div class="bits whole">
        <div class="half">
          <div v-for="(f, k) in info.fields" :key="k" class="field" :class="f.kind" :style="{ gridColumn: `span ${f.bits.length}` }" :title="f.name ? `${f.name} = ${f.value}` : 'Fixed bits'">
            <span class="cells"><i v-for="(b, n) in f.bits" :key="n">{{ b }}</i></span>
            <span class="field-name">{{ f.name }}</span>
          </div>
        </div>
      </div>
    </template>
    <p v-else class="empty">No instruction at the program counter.</p>
  </section>
</template>
