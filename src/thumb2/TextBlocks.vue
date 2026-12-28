<script setup lang="ts">
import { ref, watch } from 'vue'
import { programHash } from '../share'
import { Code, RichText } from './RichText'
import type { Block } from './types'

const props = defineProps<{ blocks: Block[] }>()
/** Simulator links for the programs, by block number. */
const programs = ref<Record<number, string>>({})
watch(() => props.blocks, async (blocks) => {
  programs.value = {}
  const links: Record<number, string> = {}
  for (const [k, b] of blocks.entries()) if (typeof b === 'object' && 'code' in b && b.run) links[k] = `../${await programHash(`${b.code}\n`)}`
  if (props.blocks === blocks) programs.value = links
}, { immediate: true })
</script>

<template>
  <template v-for="(b, k) in blocks" :key="k">
    <p v-if="typeof b === 'string'"><RichText :text="b" /></p>
    <ul v-else-if="'list' in b"><li v-for="t in b.list" :key="t"><RichText :text="t" /></li></ul>
    <template v-else-if="'code' in b">
      <p v-if="b.file" class="file"><code>{{ b.file }}</code> <a :href="`data:application/octet-stream,${encodeURIComponent(b.code)}`" :download="b.file">Download</a></p>
      <pre v-if="b.plain" class="code" tabindex="0">{{ b.code.trimEnd() }}</pre>
      <Code v-else :source="b.code" />
      <p v-if="programs[k]"><a class="button" :href="programs[k]">Open in the simulator</a><span v-if="b.input" class="typed">Below its output, type <template v-for="(t, n) in b.input.trimEnd().split('\n')" :key="n">{{ n ? ', then ' : '' }}<code>{{ t }}</code></template> and press Enter.</span></p>
    </template>
    <div v-else class="table"><table>
      <thead><tr><th v-for="(c, n) in b.table[0]" :key="n"><RichText :text="c" /></th></tr></thead>
      <tbody><tr v-for="(r, n) in b.table.slice(1)" :key="n"><td v-for="(c, m) in r" :key="m"><RichText :text="c" /></td></tr></tbody>
    </table></div>
  </template>
</template>
