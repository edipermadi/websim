<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import CodeEditor from './components/CodeEditor.vue'
import DisassemblyView from './components/DisassemblyView.vue'
import MemoryView from './components/MemoryView.vue'
import StackView from './components/StackView.vue'
import ThemeSelect from './components/ThemeSelect.vue'
import WatchView from './components/WatchView.vue'
import { SPEEDS, useSimulator } from './composables/useSimulator'
import { sendToExercise } from './learn/handoff'
import { zip } from './zip'

const sim = useSimulator()
const { arch, machine, tick, running, status, speed, program, source, exercise, canUndo } = sim

const { examples } = arch

const TABS = ['Machine code', 'Memory', 'Stack', 'Watch', 'Reference'] as const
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

function download() {
  const { project } = arch
  if (!project || !sim.assembled()) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([zip(project.name, project.files(source.value, program.value!))], { type: 'application/zip' }))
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
        <option v-for="e in examples" :key="e.id" :value="e.id">{{ e.title }}</option>
      </select>
      <button v-if="exercise" type="button" class="primary" title="Puts this code into the exercise and returns there" @click="useInExercise">{{ exerciseLabel }}</button>
      <button v-if="arch.project" type="button" :disabled="!program" :title="arch.project.title" @click="download">{{ arch.project.label }}</button>
      <button type="button" @click="share">{{ shareLabel }}</button>
      <ThemeSelect />
    </div>
  </header>

  <p class="status" :class="status.kind" role="status"><span>{{ status.text }}</span><span class="count">{{ executed }} executed</span></p>

  <main v-if="ready">
    <div class="left">
      <CodeEditor class="panel" />
      <section class="panel console" aria-label="Program output">
        <h2>Output</h2>
        <pre ref="consoleBox">{{ output }}</pre>
        <form v-if="machine.type" class="typing" :class="{ waiting }" @submit.prevent="send">
          <input ref="typing" v-model="typed" :disabled="!canType" aria-label="Input for the program" :placeholder="waiting ? 'The program waits for you to type here' : 'Input for the program'" autocomplete="off" autocapitalize="off" spellcheck="false" />
          <button type="submit" :disabled="!canType">Enter</button>
        </form>
      </section>
    </div>
    <div class="right">
      <component :is="arch.registers" @inspect="inspect" />
      <component :is="arch.inspector" />
      <section class="panel tabs">
        <div role="tablist" class="tablist">
          <button v-for="t in TABS" :key="t" type="button" role="tab" :aria-selected="tab === t" @click="tab = t">{{ t }}</button>
        </div>
        <div role="tabpanel" class="tabpanel">
          <DisassemblyView v-if="tab === 'Machine code'" />
          <MemoryView v-else-if="tab === 'Memory'" />
          <StackView v-else-if="tab === 'Stack'" />
          <WatchView v-else-if="tab === 'Watch'" />
          <component :is="arch.reference" v-else />
        </div>
      </section>
    </div>
  </main>
</template>
