<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import CodeEditor from './components/CodeEditor.vue'
import CompareView from './components/CompareView.vue'
import DisassemblyView from './components/DisassemblyView.vue'
import MaximizeButton from './components/MaximizeButton.vue'
import MemoryView from './components/MemoryView.vue'
import PaneDivider from './components/PaneDivider.vue'
import StackView from './components/StackView.vue'
import ThemeSelect from './components/ThemeSelect.vue'
import WatchView from './components/WatchView.vue'
import { SPEEDS, useSimulator } from './composables/useSimulator'
import { sendToExercise } from './learn/handoff'
import { loadPanes, savePanes } from './panes'
import { zip } from './zip'

const sim = useSimulator()
const { arch, machine, tick, running, status, speed, program, source, exercise, canUndo } = sim

const { examples } = arch
const groups = [...new Set(examples.flatMap((e) => e.group ?? []))]

const PANES = `${arch.storageKey}.panes`
const panes = ref(loadPanes(PANES))
const keepPanes = () => savePanes(PANES, panes.value)
const moved = computed(() => Object.values(panes.value).some((v) => v !== undefined))
function resetLayout() {
  panes.value = {}
  keepPanes()
}
/** The pane that has the page to itself. */
const maximized = ref<'editor' | 'tabs' | ''>('')
const toggleMax = (pane: 'editor' | 'tabs') => { maximized.value = maximized.value ? '' : pane }
/** Escape first closes a list of suggestions or a field. */
function escape(e: KeyboardEvent) {
  if (e.key === 'Escape' && !e.defaultPrevented && !(e.target instanceof HTMLInputElement)) maximized.value = ''
}
onMounted(() => window.addEventListener('keydown', escape))
onBeforeUnmount(() => window.removeEventListener('keydown', escape))
const topBox = ref<HTMLElement>()
const sizes = computed(() => {
  const { left, output, top } = panes.value
  return { '--left': left && `${left}fr`, '--right': left && `${1 - left}fr`, '--output': output && 1 - output, '--top': top }
})

const TABS = (['Machine code', 'Compare', 'Memory', 'Stack', 'Watch', 'Reference'] as const).filter((t) => t !== 'Compare' || arch.compare)
const tab = ref<(typeof TABS)[number]>('Machine code')
const ready = ref(false)
const shareLabel = ref('Share')
const exerciseLabel = ref('Use in the exercise')
const consoleBox = ref<HTMLElement>()

const output = computed(() => { void tick.value; return machine.output.slice(-20000) })
const typed = ref('')
const typing = ref<HTMLInputElement>()
const waiting = computed(() => status.value.kind === 'input')
const canType = computed(() => { void tick.value; return program.value !== null && (!machine.stopped || canStep.value) })
function send() {
  sim.type(typed.value)
  typed.value = ''
}

const executed = computed(() => { void tick.value; return machine.executed.toLocaleString('en') })
const canStep = computed(() => {
  void tick.value
  return !running.value && program.value !== null && (!machine.stopped || machine.stopped.kind === 'breakpoint' || machine.stopped.kind === 'input')
})
const example = computed(() => examples.find((e) => e.source === source.value)?.id ?? '')

function loadExample(event: Event) {
  const select = event.target as HTMLSelectElement
  const e = examples.find((x) => x.id === select.value)
  const edited = !examples.some((x) => x.source === source.value) && source.value.trim() !== ''
  if (e && (!edited || confirm('Replace your program with this example?'))) {
    exercise.value = ''
    sim.setSource(e.source, true)
  }
  else select.value = example.value
}

function inspect(address: number) {
  sim.memoryAddress.value = address
  tab.value = 'Memory'
}

async function share() {
  const url = await sim.shareUrl()
  try {
    await navigator.clipboard.writeText(url)
    shareLabel.value = 'Link copied'
  } catch {
    // Clipboard access can be denied; leave the link in the address bar instead.
    history.replaceState(null, '', url)
    shareLabel.value = 'Link is in the address bar'
  }
  setTimeout(() => { shareLabel.value = 'Share' }, 2500)
}

async function download() {
  const { project } = arch
  if (!project || !sim.assembled()) return
  const files = await project.files(source.value, program.value!)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([zip(project.name, files)], { type: 'application/zip' }))
  a.download = `${project.name}.zip`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

function useInExercise() {
  if (!sendToExercise(exercise.value, source.value, arch.course)) {
    exerciseLabel.value = 'The browser blocks saving'
    return
  }
  // The exercise is usually still open in the tab that this one came from. If this tab cannot be closed, go there instead.
  window.close()
  setTimeout(() => { location.href = `learn/#${exercise.value}` }, 300)
}

function onKey(e: KeyboardEvent) {
  const action = e.key === 'F8' ? sim.run : e.key === 'F9' ? (e.shiftKey ? sim.back : sim.step) : e.key === 'F10' ? sim.stepOver : null
  if (!action) return
  e.preventDefault()
  action()
}

watch(waiting, async (now) => { if (now) { await nextTick(); typing.value?.focus() } })
watch(output, async () => {
  await nextTick()
  if (consoleBox.value) consoleBox.value.scrollTop = consoleBox.value.scrollHeight
})
onMounted(async () => {
  window.addEventListener('keydown', onKey)
  await sim.init()
  ready.value = true
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <header>
    <h1>{{ arch.title }} <span>{{ arch.subtitle }}</span></h1>
    <div class="controls">
      <button type="button" class="primary" :disabled="!program" title="F8" @click="sim.run">{{ running ? 'Pause' : 'Run' }}</button>
      <button type="button" :disabled="!canStep" title="F9" @click="sim.step">Step</button>
      <button type="button" :disabled="!canStep" title="F10" @click="sim.stepOver">Step over</button>
      <button type="button" :disabled="!canUndo" title="Shift F9" @click="sim.back">Step back</button>
      <button type="button" :disabled="!program" @click="sim.reset">Reset</button>
      <select v-model="speed" aria-label="Speed"><option v-for="s in SPEEDS" :key="s.label" :value="s.hz">{{ s.label }}</option></select>
    </div>
    <div class="controls end">
      <select :value="example" aria-label="Example program" @change="loadExample">
        <option value="" disabled>Your program</option>
        <option v-for="e in examples.filter((x) => !x.group)" :key="e.id" :value="e.id">{{ e.title }}</option>
        <optgroup v-for="g in groups" :key="g" :label="g"><option v-for="e in examples.filter((x) => x.group === g)" :key="e.id" :value="e.id">{{ e.title }}</option></optgroup>
      </select>
      <button v-if="exercise" type="button" class="primary" title="Puts this code into the exercise and returns there" @click="useInExercise">{{ exerciseLabel }}</button>
      <button v-if="arch.project" type="button" :disabled="!program" :title="arch.project.title" @click="download">{{ arch.project.label }}</button>
      <button type="button" @click="share">{{ shareLabel }}</button>
      <ThemeSelect />
    </div>
  </header>

  <div class="status-line">
    <p class="status" :class="status.kind" role="status"><span>{{ status.text }}</span><span class="count">{{ executed }} executed</span></p>
    <button v-if="moved" type="button" class="reset-layout" title="Gives all panes their usual size" @click="resetLayout">Reset layout</button>
  </div>

  <main v-if="ready" :style="sizes" :class="maximized && `max max-${maximized}`">
    <div class="left">
      <CodeEditor class="panel">
        <MaximizeButton name="the editor" :on="maximized === 'editor'" @toggle="toggleMax('editor')" />
      </CodeEditor>
      <PaneDivider label="Height of the editor" :share="panes.output" :least="[100, 130]" @move="panes.output = $event" @done="keepPanes" />
      <section class="panel console" aria-label="Program output">
        <h2>Output</h2>
        <pre ref="consoleBox">{{ output }}</pre>
        <form v-if="machine.type" class="typing" :class="{ waiting }" @submit.prevent="send">
          <input ref="typing" v-model="typed" :disabled="!canType" aria-label="Input for the program" :placeholder="waiting ? 'The program waits for you to type here' : 'Input for the program'" autocomplete="off" autocapitalize="off" spellcheck="false" />
          <button type="submit" :disabled="!canType">Enter</button>
        </form>
      </section>
    </div>
    <PaneDivider label="Width of the editor" columns :share="panes.left" :least="[280, 320]" @move="panes.left = $event" @done="keepPanes" />
    <div class="right">
      <div ref="topBox" class="top" :class="{ sized: panes.top }">
        <component :is="arch.registers" @inspect="inspect" />
        <component :is="arch.inspector" />
      </div>
      <PaneDivider label="Height of the registers" :share="panes.top" :least="[80, 130]" :most="() => topBox!.scrollHeight" @move="panes.top = $event" @done="keepPanes" />
      <section class="panel tabs">
        <MaximizeButton name="this pane" :on="maximized === 'tabs'" @toggle="toggleMax('tabs')" />
        <div role="tablist" class="tablist">
          <button v-for="t in TABS" :key="t" type="button" role="tab" :aria-selected="tab === t" @click="tab = t">{{ t }}</button>
        </div>
        <div role="tabpanel" class="tabpanel">
          <DisassemblyView v-if="tab === 'Machine code'" />
          <CompareView v-else-if="tab === 'Compare'" />
          <MemoryView v-else-if="tab === 'Memory'" />
          <StackView v-else-if="tab === 'Stack'" />
          <WatchView v-else-if="tab === 'Watch'" />
          <component :is="arch.reference" v-else />
        </div>
      </section>
    </div>
  </main>
</template>
