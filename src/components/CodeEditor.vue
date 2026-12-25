<script setup lang="ts">
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { lintGutter } from '@codemirror/lint'
import { RangeSet, StateEffect, StateField, type Text } from '@codemirror/state'
import { Decoration, EditorView, GutterMarker, drawSelection, gutter, keymap, lineNumbers, type DecorationSet } from '@codemirror/view'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { assembly, diagnostics } from '../assembly-language'

const sim = useSimulator()
const host = ref<HTMLElement>()
let view: EditorView | null = null

// Breakpoints live in the document so that they follow their line while editing.
const toggle = StateEffect.define<number>()
const marker = new (class extends GutterMarker {
  toDOM() {
    const el = document.createElement('span')
    el.className = 'bp-dot'
    return el
  }
})()
const breakpoints = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes)
    for (const e of tr.effects) {
      if (!e.is(toggle)) continue
      let on = false
      set.between(e.value, e.value, () => { on = true })
      set = on ? set.update({ filter: (from) => from !== e.value }) : set.update({ add: [marker.range(e.value)] })
    }
    return set
  },
})
const linesOf = (set: RangeSet<GutterMarker>, doc: Text) => {
  const lines = new Set<number>()
  for (const it = set.iter(); it.value; it.next()) lines.add(doc.lineAt(it.from).number)
  return [...lines]
}

const setCurrent = StateEffect.define<number>()
const currentMark = Decoration.line({ class: 'cm-pc' })
const current = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    set = set.map(tr.changes)
    for (const e of tr.effects) {
      if (e.is(setCurrent)) set = e.value > 0 && e.value <= tr.newDoc.lines ? Decoration.set([currentMark.range(tr.newDoc.line(e.value).from)]) : Decoration.none
    }
    return set
  },
  provide: (f) => EditorView.decorations.from(f),
})

onMounted(() => {
  view = new EditorView({
    parent: host.value!,
    doc: sim.source.value,
    extensions: [
      breakpoints,
      gutter({
        class: 'cm-breakpoints',
        markers: (v) => v.state.field(breakpoints),
        initialSpacer: () => marker,
        domEventHandlers: { mousedown(v, line) { v.dispatch({ effects: toggle.of(line.from) }); return true } },
      }),
      lineNumbers(), lintGutter(), history(), drawSelection(), current, assembly,
      keymap.of([
        { key: 'Mod-b', run: (v) => { v.dispatch({ effects: toggle.of(v.state.doc.lineAt(v.state.selection.main.head).from) }); return true } },
        ...defaultKeymap, ...historyKeymap, indentWithTab,
      ]),
      EditorView.contentAttributes.of({ 'aria-label': 'Assembly source' }),
      EditorView.updateListener.of((u) => {
        if (u.docChanged && u.state.doc.toString() !== sim.source.value) sim.setSource(u.state.doc.toString())
        const set = u.state.field(breakpoints)
        if (set !== u.startState.field(breakpoints)) sim.setBreakpoints(linesOf(set, u.state.doc))
      }),
    ],
  })
  showErrors()
  showCurrent()
})
onBeforeUnmount(() => view?.destroy())

function showErrors() {
  if (!view) return
  view.dispatch(diagnostics(view.state, sim.errors.value))
}

function showCurrent() {
  if (!view) return
  const n = sim.program.value ? sim.currentLine.value : 0
  const effects: StateEffect<unknown>[] = [setCurrent.of(n)]
  // Follow execution, but never scroll while someone is typing.
  if (n > 0 && n <= view.state.doc.lines && !view.hasFocus) effects.push(EditorView.scrollIntoView(view.state.doc.line(n).from, { y: 'nearest', yMargin: 60 }))
  view.dispatch({ effects })
}

watch(sim.source, (text) => {
  if (view && view.state.doc.toString() !== text) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
})
watch(sim.errors, showErrors, { flush: 'post' })
watch([sim.currentLine, sim.program], showCurrent, { flush: 'post' })
</script>

<template><div ref="host" class="editor" /></template>
