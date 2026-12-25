import { computed, ref, shallowRef } from 'vue'
import { assemble, type Diagnostic, type Program } from '../core/assembler'
import { hex } from '../core/bits'
import { disassemble } from '../core/disasm'
import { CODE_BASE, Machine, RAM_BASE } from '../core/machine'
import { decode } from '../core/decoder'
import { decodeArm } from '../core/decoder-arm'
import { examples } from '../examples'

const STORAGE_KEY = 'websim.source'
const OUTPUT_LIMIT = 200_000
/** Time spent simulating per frame, leaving the rest for rendering. */
const FRAME_BUDGET_MS = 10

export const SPEEDS = [
  { label: '2 per second', hz: 2 },
  { label: '10 per second', hz: 10 },
  { label: '100 per second', hz: 100 },
  { label: 'Full speed', hz: Infinity },
]

export interface Row {
  address: number
  line: number
  bytes: string
  mnemonic: string
  operands: string
  label?: string
  data: boolean
}

// The machine is mutable and large, so it stays outside Vue's reactivity.
// `tick` is bumped after each batch of work to refresh the views.
const machine = new Machine()
const tick = ref(0)
const source = ref('')
const errors = ref<Diagnostic[]>([])
const program = shallowRef<Program | null>(null)
const running = ref(false)
const speed = ref(Infinity)
const notice = ref('')
const breakpointLines = ref<number[]>([])
const previous = shallowRef(new Uint32Array(17))
const previousFp = shallowRef<Uint32Array>(new Uint32Array(65))
const memoryAddress = ref(RAM_BASE)

let frame = 0
let debounce = 0
let breakAddresses = new Set<number>()

const refresh = () => { tick.value++ }
const snapshot = () => {
  const s = new Uint32Array(17)
  s.set(machine.r)
  s[16] = machine.apsr
  previous.value = s
  previousFp.value = machine.fpu.save()
}

function build(): void {
  pause()
  const result = assemble(source.value)
  errors.value = result.errors
  program.value = result.program
  if (result.program) reset()
}

function setSource(text: string, immediate = false): void {
  source.value = text
  try { localStorage.setItem(STORAGE_KEY, text) } catch { /* storage may be blocked */ }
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
  machine.load(program.value)
  notice.value = ''
  syncBreakpoints()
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
  const code = [...program.value.lineOf].sort((a, b) => a[1] - b[1] || a[0] - b[0])
  for (const line of breakpointLines.value) {
    const hit = code.find(([, l]) => l >= line)
    if (hit) breakAddresses.add(hit[0])
  }
}

const finished = () => machine.stopped !== null && machine.stopped.kind !== 'breakpoint'

function step(): void {
  if (running.value || !flush() || finished()) return
  snapshot()
  notice.value = ''
  machine.step()
  refresh()
}

function back(): void {
  if (running.value) return
  snapshot()
  notice.value = ''
  machine.undo()
  refresh()
}

function stepOver(): void {
  if (running.value || !flush() || finished()) return
  const pc = machine.r[15]
  const i = machine.instructionAt(pc)
  if (!i || (i.op !== 'bl' && i.op !== 'blx')) return step()
  const sp = machine.r[13]
  start(() => machine.r[15] === pc + i.size && machine.r[13] >= sp, Infinity)
}

function run(): void {
  if (running.value) return pause()
  if (!flush()) return
  if (finished()) reset()
  start(() => false, null)
}

function start(until: () => boolean, fixedRate: number | null): void {
  snapshot()
  notice.value = ''
  running.value = true
  let last = performance.now()
  let owed = 1
  let first = true

  const one = (): boolean => {
    if (!first && breakAddresses.has(machine.r[15])) {
      notice.value = `Paused at breakpoint, 0x${hex(machine.r[15])}.`
      return false
    }
    first = false
    if (!machine.step() || until()) return false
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
      for (; owed >= 1 && alive; owed--) alive = one()
    }
    last = now
    refresh()
    if (alive) frame = requestAnimationFrame(loop)
    else running.value = false
  }
  frame = requestAnimationFrame(loop)
}

function pause(): void {
  cancelAnimationFrame(frame)
  running.value = false
}

const rows = computed<Row[]>(() => {
  const p = program.value
  if (!p) return []
  const names = new Map<number, string>()
  for (const [name, address] of p.symbols) if (!names.has(address)) names.set(address, name)
  const half = (a: number) => p.code[a - CODE_BASE] | (p.code[a - CODE_BASE + 1] << 8)
  let it = 0
  return p.listing.map((e) => {
    const label = names.get(e.address)
    if (e.kind === 'data') {
      it = 0
      const shown = Math.min(e.size, 8)
      const bytes = [...p.code.subarray(e.address - CODE_BASE, e.address - CODE_BASE + shown)]
      const word = e.size === 4 && e.address % 4 === 0
      return {
        address: e.address, line: e.line, label, data: true,
        bytes: bytes.slice(0, 4).map((b) => hex(b, 2)).join(' ') + (e.size > 4 ? ' …' : ''),
        mnemonic: word ? '.word' : '.byte',
        operands: word ? `0x${hex(half(e.address) + half(e.address + 2) * 65536)}` : e.size > 8 ? `${e.size} bytes` : bytes.map((b) => `0x${hex(b, 2)}`).join(', '),
      }
    }
    const h1 = half(e.address)
    const h2 = e.size === 4 ? half(e.address + 2) : 0
    const i = e.arm ? decodeArm(h1 + h2 * 65536) : decode(h1, h2)
    const d = disassemble(i, { address: e.address, inIT: it !== 0, itCond: it >> 4, symbol: (a) => names.get(a) })
    it = i.op === 'it' ? i.imm : it & 7 ? (it & 0xe0) | ((it << 1) & 0x1f) : 0
    return { address: e.address, line: e.line, label, data: false, bytes: e.arm ? hex(h1 + h2 * 65536) : hex(h1, 4) + (i.size === 4 ? ` ${hex(h2, 4)}` : ''), ...d }
  })
})

/** Source line of the next instruction; 0 when there is none to show. */
const currentLine = computed(() => {
  void tick.value
  return program.value?.lineOf.get(machine.r[15]) ?? 0
})

const status = computed<{ kind: string; text: string }>(() => {
  void tick.value
  if (errors.value.length) return { kind: 'fault', text: `${errors.value.length} error${errors.value.length > 1 ? 's' : ''}. Line ${errors.value[0].line}: ${errors.value[0].message}` }
  if (running.value) return { kind: 'running', text: 'Running' }
  if (machine.stopped) return { kind: machine.stopped.kind, text: machine.stopped.message }
  if (notice.value) return { kind: 'breakpoint', text: notice.value }
  return machine.executed ? { kind: 'paused', text: 'Paused' } : { kind: 'ready', text: 'Ready' }
})

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const body = new Blob([bytes as BlobPart]).stream().pipeThrough(stream as ReadableWritablePair<Uint8Array, Uint8Array<ArrayBuffer>>)
  return new Uint8Array(await new Response(body).arrayBuffer())
}

/** A link that carries the whole program in its fragment, which is never sent to a server. */
async function shareUrl(): Promise<string> {
  const packed = await pipe(new TextEncoder().encode(source.value), new CompressionStream('deflate-raw'))
  let s = ''
  for (const b of packed) s += String.fromCharCode(b)
  const code = btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  return `${location.origin}${location.pathname}#code=${code}`
}

async function sourceFromUrl(): Promise<string | null> {
  const m = /^#code=([\w-]+)$/.exec(location.hash)
  if (!m) return null
  try {
    const packed = Uint8Array.from(atob(m[1].replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
    return new TextDecoder().decode(await pipe(packed, new DecompressionStream('deflate-raw')))
  } catch {
    return null
  }
}

async function init(): Promise<void> {
  let text = await sourceFromUrl()
  // Drop the fragment so that later edits are not lost to it on reload.
  if (text !== null) history.replaceState(null, '', location.pathname + location.search)
  if (text === null) try { text = localStorage.getItem(STORAGE_KEY) } catch { /* storage may be blocked */ }
  setSource(text ?? examples[0].source, true)
}

export const useSimulator = () => ({
  machine, tick, source, errors, program, running, speed, breakpointLines, previous, previousFp, memoryAddress, rows, currentLine, status,
  init, setSource, reset, setBreakpoints, step, back, stepOver, run, shareUrl,
})
