<script setup lang="ts">
import { computed } from 'vue'
import InstructionBits from './InstructionBits.vue'
import { useSimulator } from '../composables/useSimulator'
import type { Machine } from '../core/machine'
import { COND_NAMES, hex } from '../core/bits'
import { disassemble } from '../core/disasm'
import { armBits, isNeon } from '../arm-fields'
import { describeOp } from '../reference'
import { ARM } from '../arm/book'
import { THUMB } from '../thumb2/names'

const { machine, tick, program } = useSimulator<Machine>()

const info = computed(() => {
  void tick.value
  const p = program.value
  if (!p) return null
  const pc = machine.r[15]
  const i = machine.instructionAt(pc)
  if (!i) return null
  const half = (a: number) => machine.peek(a)! | (machine.peek(a + 1)! << 8)
  const raw = i.arm ? half(pc) + half(pc + 2) * 65536 : i.size === 4 ? half(pc) * 65536 + half(pc + 2) : half(pc)
  const inIT = machine.it !== 0
  const symbol = (a: number) => { for (const [n, v] of p.symbols) if (v === a) return n }
  const text = disassemble(i, { address: pc, inIT, itCond: machine.it >> 4, symbol })
  const cond = inIT ? machine.it >> 4 : i.cond
  const { rows, tops } = armBits(raw, i.size, i.arm)
  const book = i.arm ? ARM : THUMB
  const article = book.articleFor(text.mnemonic, isNeon(i))
  return {
    pc, text, rows, tops, form: i.arm ? 'ARM' : `Thumb, ${i.size * 8}-bit`, about: describeOp(i.op), article: article && `./${book.path}/#${article}`,
    cond: cond === 14 ? null : { name: COND_NAMES[cond], pass: machine.passed(cond) },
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
        <a v-if="info.article" :href="info.article" target="_blank">Read more</a>{{ ' ' }}
        <span v-if="info.cond" :class="info.cond.pass ? 'pass' : 'skip'">Condition {{ info.cond.name }} is {{ info.cond.pass ? 'true' : 'false, so it does nothing' }}.</span>
      </p>
      <InstructionBits :rows="info.rows" :tops="info.tops" unnamed="Fixed opcode bits" />
    </template>
    <p v-else class="empty">No instruction at the program counter.</p>
  </section>
</template>
