import { computed, ref, shallowRef } from 'vue'
import type { Arch, CoreMachine, CoreProgram, Place, Row } from '../arch'
import { hex } from '../core/bits'
import type { Diagnostic } from '../core/source'
import { createEdits, parseValue } from '../edits'
import type { MemoryFormat } from '../memory-format'
import { changedWatch, resolveWatch, watchHex, type Watch, type WatchSpec } from '../watch'
import { exerciseFromHash, programFromHash, programHash } from '../share'

const OUTPUT_LIMIT = 200_000
/** Time spent simulating per frame, leaving the rest for rendering. */
const FRAME_BUDGET_MS = 10

export const SPEEDS = [
  { label: '2 per second', hz: 2 },
  { label: '10 per second', hz: 10 },
  { label: '100 per second', hz: 100 },
  { label: 'Full speed', hz: Infinity },
]

// The machine is mutable and large, so it stays outside Vue's reactivity.
// `tick` is bumped after each batch of work to refresh the views.
let arch: Arch
let machine: CoreMachine
const tick = ref(0)
const source = ref('')
/** The course exercise that this program came from, or ''. */
const exercise = ref('')
const errors = ref<Diagnostic[]>([])
const program = shallowRef<CoreProgram | null>(null)
const running = ref(false)
const speed = ref(Infinity)
const notice = ref('')
const breakpointLines = ref<number[]>([])
const previous = shallowRef<Uint32Array>(new Uint32Array())
const previousFp = shallowRef<Uint32Array>(new Uint32Array())
const memoryAddress = ref(0)
const memoryFormat = ref<MemoryFormat>({ size: 1, format: 'hex' })
const watches = ref<WatchSpec[]>([])
/** The watches in the loaded program, or what is wrong with them. */
const watched = shallowRef<(Watch | string)[]>([])
/** Their values before the last command, to show what changed. */
const watchedBefore = shallowRef<(number | bigint | null)[]>([])

const edits = createEdits(() => machine)

let frame = 0
let debounce = 0
let breakAddresses = new Set<number>()

const refresh = () => { tick.value++ }
const watchValues = () => watched.value.map((w) => (typeof w === 'string' ? null : w.read()))
const snapshot = () => {
  [previous.value, previousFp.value] = arch.snapshot()
  watchedBefore.value = watchValues()
}

function build(): void {
  pause()
  const result = arch.assemble(source.value)
  errors.value = result.errors
  program.value = result.program
  if (result.program) reset()
}

/** Shows a program and saves it for the next visit. */
function setSource(text: string, immediate = false): void {
  try { localStorage.setItem(arch.storageKey, text) } catch { /* storage may be blocked */ }
  // The address may still hold a linked program, which would win over the saved one on reload.
  const hash = exercise.value && `#exercise=${exercise.value}`
  if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash)
  show(text, immediate)
}

function show(text: string, immediate: boolean): void {
  source.value = text
  clearTimeout(debounce)
  debounce = 0
  if (immediate) build()
  else debounce = window.setTimeout(() => { debounce = 0; build() }, 250)
}

/** Assembles pending edits so that a command never acts on stale code. */
function flush(): boolean {
  if (debounce) { clearTimeout(debounce); debounce = 0; build() }
  return program.value !== null
}

function reset(): void {
  pause()
  if (!program.value) return
  arch.load(program.value)
  edits.clear()
  resume = null
  notice.value = ''
  syncBreakpoints()
  watched.value = watches.value.map(resolve)
  snapshot()
  refresh()
}

function setBreakpoints(lines: number[]): void {
  breakpointLines.value = lines
  syncBreakpoints()
}

/** A breakpoint on a line without code applies to the next line that has some. */
function syncBreakpoints(): void {
  breakAddresses = new Set()
  if (!program.value) return
  const order = [...program.value.lineOf].sort((a, b) => a[0] - b[0])
  const code = [...order].sort((a, b) => a[1] - b[1])
  for (const line of breakpointLines.value) {
    const hit = code.find(([, l]) => l >= line)
    // Lines in .rept are there several times. Pause where each copy begins, but not at every instruction of a macro.
    if (hit) order.forEach(([address, l], k) => { if (l === hit[1] && order[k - 1]?.[1] !== l) breakAddresses.add(address) })
  }
}

const resolve = (spec: WatchSpec): Watch | string => resolveWatch(spec, machine, program.value!, arch)

/** Adds a watch. Returns what is wrong with it, or ''. */
function addWatch(spec: WatchSpec): string {
  if (!flush()) return 'The program must assemble first.'
  if (watches.value.some((w) => w.text === spec.text && (w.size === spec.size || arch.register(w.text)))) return `${spec.text} is already watched.`
  const w = resolve(spec)
  if (typeof w === 'string') return w
  watches.value = [...watches.value, spec]
  watched.value = [...watched.value, w]
  watchedBefore.value = [...watchedBefore.value, w.last]
  return ''
}

function removeWatch(index: number): void {
  const others = <T>(list: T[]) => list.filter((_, k) => k !== index)
  watches.value = others(watches.value)
  watched.value = others(watched.value)
  watchedBefore.value = others(watchedBefore.value)
}

/** The next instruction, as the listing counts. */
const place = () => machine.place ?? machine.pc
const inLibrary = () => arch.inLibrary?.(place()) ?? false
const finished = () => machine.stopped !== null && machine.stopped.kind !== 'breakpoint' && machine.stopped.kind !== 'input'
/** Goes on with the command that stopped because the program waits for input. */
let resume: (() => void) | null = null

function step(): void {
  if (running.value || !flush() || finished()) return
  resume = null
  snapshot()
  notice.value = ''
  machine.step()
  refresh()
  if (machine.stopped?.kind === 'input') resume = () => start(() => !inLibrary(), Infinity, true)
  // There is no source to show in the library, so go on to where it returns, or calls back.
  if (inLibrary() && !finished()) start(() => !inLibrary(), Infinity, true)
}

function back(): void {
  if (running.value) return
  resume = null
  snapshot()
  notice.value = ''
  edits.undo()
  while (inLibrary() && edits.canUndo()) edits.undo()
  if (inLibrary()) notice.value = 'This is inside a library function. Its start is too long ago to step back to.'
  refresh()
}

/** Whether registers and memory can be changed now. */
const canEdit = computed(() => { void tick.value; return !running.value && program.value !== null && !finished() })
const canUndo = computed(() => { void tick.value; return !running.value && edits.canUndo() })

/** Changes a register or memory by hand. Returns what is wrong with the value, or ''. */
function edit(place: Place, text: string): string {
  if (!canEdit.value || !place.write) return 'This cannot be changed now.'
  const v = parseValue(text, place.size)
  if (v === null) return `Enter a number of at most ${place.size} byte${place.size > 1 ? 's' : ''}, in decimal or as 0x and hex digits.`
  snapshot()
  notice.value = ''
  if (v !== BigInt(place.read())) edits.write(place, v)
  refresh()
  return ''
}

function stepOver(): void {
  if (running.value || !flush() || finished()) return
  const back = arch.callReturn()
  if (back === null) return step()
  const { sp } = machine
  start(() => machine.pc === back && machine.sp >= sp, Infinity)
}

function run(): void {
  if (running.value) return pause()
  if (!flush()) return
  if (finished()) reset()
  start(() => false, null)
}

/** `continued`: goes on with a command that has begun, whose changes should all be shown. */
function start(until: () => boolean, fixedRate: number | null, continued = false): void {
  if (!continued) snapshot()
  resume = null
  notice.value = ''
  running.value = true
  // Changes from single steps, or from stepping back, are not news.
  changedWatch(watched.value)
  let last = performance.now()
  let owed = 1
  let first = true

  const one = (): boolean => {
    if (!first && breakAddresses.has(place())) {
      notice.value = `Paused at breakpoint, 0x${hex(machine.pc)}.`
      return false
    }
    first = false
    const at = place()
    const alive = machine.step()
    const change = watched.value.length ? changedWatch(watched.value) : null
    if (change) {
      const { size } = watched.value[change.index] as Watch
      const line = program.value?.lineOf.get(at)
      notice.value = `Paused: ${watches.value[change.index].text} changed from ${watchHex(change.from, size)} to ${watchHex(change.to, size)}${line ? ` in line ${line}` : ''}.`
      return false
    }
    if (!alive || until()) return false
    if (machine.output.length > OUTPUT_LIMIT) {
      notice.value = 'Paused: the program has printed more than 200,000 characters.'
      return false
    }
    return true
  }

  const loop = (now: number) => {
    const hz = fixedRate ?? speed.value
    let alive = true
    if (hz === Infinity) {
      const end = performance.now() + FRAME_BUDGET_MS
      while (alive && performance.now() < end) for (let k = 0; k < 2000 && alive; k++) alive = one()
    } else {
      owed = Math.min(owed + ((now - last) * hz) / 1000, hz)
      if (owed >= 1 && hz <= 10) snapshot()
      const end = performance.now() + FRAME_BUDGET_MS
      // Library code always runs at full speed.
      const library = () => { for (let k = 0; alive && inLibrary() && (k & 1023 || performance.now() < end); k++) alive = one() }
      library()
      for (; owed >= 1 && alive && !inLibrary(); owed--) { alive = one(); library() }
    }
    last = now
    refresh()
    if (alive) frame = requestAnimationFrame(loop)
    else {
      running.value = false
      if (machine.stopped?.kind === 'input') resume = () => start(until, fixedRate, true)
    }
  }
  frame = requestAnimationFrame(loop)
}

/** Gives the program a line of input. If it was waiting for that, it goes on. */
function type(line: string): void {
  if (!flush() || finished()) return
  machine.type!(`${line}\n`)
  const go = resume
  resume = null
  if (go) go()
  refresh()
}

function pause(): void {
  cancelAnimationFrame(frame)
  running.value = false
}

const rows = computed<Row[]>(() => (program.value ? arch.rows(program.value) : []))

/** Source line of the next instruction; 0 when there is none to show. */
const currentLine = computed(() => {
  void tick.value
  // A fault in a library function belongs to the line that called it.
  const at = inLibrary() && machine.stopped?.kind !== 'exit' ? arch.libraryCaller!() : place()
  return program.value?.lineOf.get(at) ?? 0
})

const status = computed<{ kind: string; text: string }>(() => {
  void tick.value
  if (errors.value.length) return { kind: 'fault', text: `${errors.value.length} error${errors.value.length > 1 ? 's' : ''}. Line ${errors.value[0].line}: ${errors.value[0].message}` }
  if (running.value) return { kind: 'running', text: 'Running' }
  if (machine.stopped) return { kind: machine.stopped.kind, text: machine.stopped.message }
  if (notice.value) return { kind: 'breakpoint', text: notice.value }
  return machine.executed ? { kind: 'paused', text: 'Paused' } : { kind: 'ready', text: 'Ready' }
})

const shareUrl = async (): Promise<string> => `${location.origin}${location.pathname}${await programHash(source.value)}`

async function init(): Promise<void> {
  exercise.value = exerciseFromHash(location.hash)
  const linked = await programFromHash(location.hash)
  if (linked !== null) {
    // Leave the visitor's own saved program alone until they edit this one.
    show(linked, true)
    return
  }
  let text: string | null = null
  try { text = localStorage.getItem(arch.storageKey) } catch { /* storage may be blocked */ }
  setSource(text ?? arch.examples[0].source, true)
}

/** Sets the CPU of this page. Must come before any view is created. */
export function useArch<M extends CoreMachine, P extends CoreProgram>(a: Arch<M, P>): void {
  arch = a as unknown as Arch
  machine = a.machine
  memoryAddress.value = a.ramBase
}

/** The one simulator of the page. Views for a single CPU name its machine type. */
export const useSimulator = <M extends CoreMachine = CoreMachine>() => ({
  arch, machine: machine as M, tick, source, exercise, errors, program, running, speed, breakpointLines, previous, previousFp, memoryAddress, memoryFormat, rows, currentLine, status,
  watches, watched, watchedBefore, addWatch, removeWatch, canEdit, canUndo, edit,
  type, assembled: flush, init, setSource, reset, setBreakpoints, step, back, stepOver, run, shareUrl,
})
