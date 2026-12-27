<script setup lang="ts">
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, redoDepth, undo, undoDepth } from '@codemirror/commands'
import { lintGutter } from '@codemirror/lint'
import { RangeSet, StateEffect, StateField, type Text } from '@codemirror/state'
import { Decoration, EditorView, GutterMarker, drawSelection, gutter, keymap, lineNumbers, type DecorationSet } from '@codemirror/view'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { editorHelp } from '../editor-help'
import { diagnostics } from '../editor-language'
import { format, lineChanges } from '../format'
import { watchHex, watchSigned } from '../watch'
import ToolIcon from './ToolIcon.vue'

const sim = useSimulator()
const host = ref<HTMLElement>()
let view: EditorView | null = null
const canUndo = ref(false)
const canRedo = ref(false)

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

/** What a register holds now, or where a label is and what is there. */
function valueOf(name: string): string {
  const p = sim.program.value
  if (!p) return ''
  const show = (v: number | bigint, size: number) => `${watchHex(v, size)} (${watchSigned(v, size)})`
  const register = sim.arch.register(name)
  if (register?.format) return `= ${register.format(register.read())} (${watchHex(register.read(), register.size)})`
  if (register) return `= ${show(register.read(), register.size)}`
  const at = p.symbols.get(name)
  if (at === undefined) return ''
  const bytes = [0, 1, 2, 3].map((k) => sim.machine.peek(at + k))
  const word = at >= sim.arch.ramBase && !bytes.includes(null) ? `, holds ${show(bytes.reduce<number>((n, b, k) => n + b! * 2 ** (8 * k), 0), 4)}` : ''
  return `at 0x${hex(at)}${word}`
}

/** Lays out the program in columns, as one step that can be undone. */
function tidy(v: EditorView): boolean {
  const text = v.state.doc.toString()
  const changes = lineChanges(text, format(text, sim.arch.startsComment))
  if (changes.length) v.dispatch({ changes, userEvent: 'format' })
  return true
}
const run = (command: (v: EditorView) => boolean) => { if (view) command(view) }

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
      lineNumbers(), lintGutter(), history(), drawSelection(), current, sim.arch.language, editorHelp(sim.arch.help, './', valueOf),
      keymap.of([
        { key: 'Mod-b', run: (v) => { v.dispatch({ effects: toggle.of(v.state.doc.lineAt(v.state.selection.main.head).from) }); return true } },
        { key: 'Shift-Alt-f', run: tidy },
        ...defaultKeymap, ...historyKeymap, indentWithTab,
      ]),
      EditorView.contentAttributes.of({ 'aria-label': 'Assembly source' }),
      EditorView.updateListener.of((u) => {
        canUndo.value = undoDepth(u.state) > 0
        canRedo.value = redoDepth(u.state) > 0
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

<template>
  <section class="editor" aria-label="Program">
    <!-- Pressing a button leaves the cursor in the program. -->
    <div class="toolbar" role="toolbar" aria-label="Editor" @mousedown.prevent>
      <button type="button" class="tool" aria-label="Undo" title="Undo (Ctrl Z)" :disabled="!canUndo" @click="run(undo)"><ToolIcon path="M5.5 2.5 2 6l3.5 3.5M2 6h7.5a4 4 0 0 1 0 8H6" /></button>
      <button type="button" class="tool" aria-label="Redo" title="Redo (Ctrl Y)" :disabled="!canRedo" @click="run(redo)"><ToolIcon path="M10.5 2.5 14 6l-3.5 3.5M14 6H6.5a4 4 0 0 0 0 8H10" /></button>
      <button type="button" class="tool wide" title="Line up labels, instructions, operands and comments (Shift Alt F)" @click="run(tidy)"><ToolIcon path="M2 3h12M5 6.5h9M5 10h6M2 13.5h9" />Format</button>
      <slot />
    </div>
    <div ref="host" class="source" />
  </section>
</template>
