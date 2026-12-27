<script setup lang="ts">
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { lintGutter } from '@codemirror/lint'
import { EditorView, drawSelection, keymap, lineNumbers } from '@codemirror/view'
import { computed, inject, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { editorHelp } from '../editor-help'
import { diagnostics } from '../editor-language'
import { programHash, withExercise } from '../share'
import { Code, RichText } from '../thumb2/RichText'
import { COURSE } from './course'
import type { Exercise, Report } from './types'

const props = defineProps<{ exercise: Exercise; number: number }>()
const x = props.exercise
const { check, help, keepCode, language, markDone, progress, received } = inject(COURSE)!
const host = ref<HTMLElement>()
const code = ref(progress.code[x.id] ?? x.starter)
const report = shallowRef<Report | null>(null)
const link = ref('')
/** Links that open failed checks in the simulator, by result. */
const caseLinks = ref<string[]>([])
const done = computed(() => progress.done.includes(x.id))
const passed = computed(() => report.value?.results.filter((r) => r.ok).length ?? 0)
let view: EditorView | null = null

onMounted(() => {
  view = new EditorView({
    parent: host.value!,
    doc: code.value,
    extensions: [
      lineNumbers(), lintGutter(), history(), drawSelection(), language, editorHelp(help, '../'),
      // Tab moves on to the buttons, so that the keyboard is not caught in the editor.
      keymap.of([{ key: 'Mod-Enter', run: () => { void run(); return true } }, ...defaultKeymap, ...historyKeymap]),
      EditorView.contentAttributes.of({ 'aria-label': `Solution to ${x.title}` }),
      EditorView.updateListener.of((u) => { if (u.docChanged) { code.value = u.state.doc.toString(); report.value = null } }),
    ],
  })
})
onBeforeUnmount(() => view?.destroy())
watch(code, (text) => keepCode(x.id, text, x.starter))
watch(code, async (text) => { const hash = await programHash(text); if (code.value === text) link.value = `../${withExercise(hash, x.id)}` }, { immediate: true })
// Code can also come from the simulator. Undo brings the old text back.
watch(() => progress.code[x.id] ?? x.starter, (text) => { if (text !== code.value) replace(text) })

async function run() {
  if (received.value === x.id) received.value = ''
  const r = check(x, code.value)
  view?.dispatch(diagnostics(view.state, r.errors))
  report.value = r
  caseLinks.value = []
  if (r.ok) markDone(x.id)
  const links = await Promise.all(r.results.map(async (c) => (c.program ? `../${withExercise(await programHash(c.program), x.id)}` : '')))
  if (report.value === r) caseLinks.value = links
}
function replace(text: string) { view?.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }) }
/** Undo brings the old text back. */
const reset = () => replace(x.starter)
</script>

<template>
  <section class="exercise" :aria-labelledby="`ex-${x.id}`">
    <h3 :id="`ex-${x.id}`">{{ number }}. {{ x.title }}<span v-if="done" class="solved">Solved</span></h3>
    <p><RichText :text="x.task" /></p>
    <div ref="host" class="box" />
    <p class="actions">
      <button type="button" class="button" @click="run">Check</button>
      <a v-if="link" :href="link" target="_blank">Open in the simulator</a>
      <button v-if="code !== x.starter" type="button" class="plain" @click="reset">Start over</button>
    </p>
    <div role="status">
      <p v-if="received === x.id">This is your code from the simulator. Press Check to test it.</p>
      <template v-if="report">
        <div v-if="report.errors.length" class="report bad">
          <h4>It does not assemble yet</h4>
          <ul><li v-for="(e, k) in report.errors" :key="k">Line {{ e.line }}: {{ e.message }}</li></ul>
        </div>
        <div v-else class="report" :class="report.ok ? 'good' : 'bad'">
          <h4>{{ report.ok ? 'Solved. Every check passes.' : `Not yet: ${passed} of ${report.results.length} checks pass` }}</h4>
          <ul><li v-for="(r, k) in report.results" :key="k" :class="{ wrong: !r.ok }"><b>{{ r.ok ? 'Pass' : 'Fail' }}</b> {{ r.text }} <a v-if="caseLinks[k]" :href="caseLinks[k]" target="_blank" :aria-label="`Step through this case: ${r.text}`">Step through this case</a></li></ul>
        </div>
      </template>
    </div>
    <details><summary>Hint</summary><p><RichText :text="x.hint" /></p></details>
    <details><summary>Solution</summary><Code :source="x.solution" /></details>
  </section>
</template>
