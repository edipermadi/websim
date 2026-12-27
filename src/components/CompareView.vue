<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import type { Row } from '../arch'
import { useSimulator } from '../composables/useSimulator'
import { pair, sizeOf, versionOf, type Version } from '../core/compare'
import type { Program } from '../core/assembler'

const { arch, program, source, currentLine } = useSimulator()
const versions = shallowRef<[Version, Version] | null>(null)
// Not when the source changes: the program follows a moment later.
watch(program, (p) => { versions.value = p && [versionOf(source.value, p as Program, true), versionOf(source.value, p as Program, false)] }, { immediate: true })

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
const summary = computed(() => versions.value?.map((v, k) => {
  const s = v.program && sizeOf(v.program)
  return {
    name: k ? 'Thumb-2' : 'ARM', written: v.written, bytes: s ? s.bytes + s.constants : 0,
    text: s ? `${count(s.instructions, 'instruction')} in ${s.bytes} bytes${s.constants ? `, and ${s.constants} bytes of constants` : ''}` : 'This program cannot be assembled for it.',
    missing: v.missing.size && v.program ? `without ${count(v.missing.size, 'line')} that it cannot have` : '',
  }
}))
const verdict = computed(() => {
  const [a, t] = summary.value ?? []
  if (!a?.bytes || !t?.bytes || a.missing || t.missing) return ''
  const percent = Math.round(100 * (1 - t.bytes / a.bytes))
  return percent === 0 ? 'Both are about the same size.' : `Thumb-2 is ${Math.abs(percent)}% ${percent > 0 ? 'smaller' : 'larger'}.`
})

const rows = computed(() => {
  if (!versions.value) return []
  const perLine = versions.value.map((v) => {
    const lines = new Map<number, Row[]>()
    if (v.program) for (const r of arch.rows(v.program)) if (!r.data && r.line) lines.set(r.line, [...(lines.get(r.line) ?? []), r])
    return lines
  })
  const missing = versions.value.map((v) => v.missing)
  const all = [...new Set([...perLine, ...missing].flatMap((m) => [...m.keys()]))].sort((a, b) => a - b)
  return all.flatMap((line) => {
    const pairs = pair(perLine[0].get(line) ?? [], perLine[1].get(line) ?? [])
    return (pairs.length ? pairs : [[null, null] as [null, null]]).map((cells, k) => ({ line, first: k === 0, cells: cells.map((row, n) => ({ row, error: k === 0 && !row ? missing[n].get(line) ?? '' : '' })) }))
  })
})
</script>

<template>
  <div class="scroll">
    <template v-if="summary">
      <dl class="versions">
        <template v-for="s in summary" :key="s.name"><dt>{{ s.name }}</dt><dd>{{ s.text }}<template v-if="s.missing">, {{ s.missing }}</template><span v-if="s.written" class="as-written">as written</span></dd></template>
      </dl>
      <p v-if="verdict" class="verdict">{{ verdict }}</p>
      <table class="listing compare">
        <thead><tr><th>Line</th><th colspan="2">ARM</th><th colspan="2">Thumb-2</th></tr></thead>
        <tbody>
          <tr v-for="(r, k) in rows" :key="k" :class="{ pc: r.line === currentLine }">
            <td>{{ r.first ? r.line : '' }}</td>
            <template v-for="(c, n) in r.cells" :key="n">
              <td v-if="c.error" colspan="2" class="skip">{{ c.error }}</td>
              <template v-else><td class="code">{{ c.row?.bytes }}</td><td><template v-if="c.row"><b>{{ c.row.mnemonic }}</b> {{ c.row.operands }}</template></td></template>
            </template>
          </tr>
        </tbody>
      </table>
    </template>
    <p v-else class="empty">Fix the errors in the source to compare ARM and Thumb-2 code.</p>
  </div>
</template>
