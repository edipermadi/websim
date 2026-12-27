<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSimulator } from '../composables/useSimulator'
import { hex } from '../core/bits'
import { FORMATS, FORMAT_NAMES, SIZES, SIZE_NAMES, howToWrite, readValue, showValue, widthOf, withFormat, withSize, type Format, type Size } from '../memory-format'
import { memoryPlace } from '../watch'
import ValueInput from './ValueInput.vue'

const { arch, machine, tick, program, memoryAddress, memoryFormat, canEdit, edit } = useSimulator()
const query = ref('')
const invalid = ref(false)
const ROWS = 32

const symbols = computed(() => [...(program.value?.symbols ?? [])].map(([name, address]) => ({ name, address })))

function go() {
  const q = query.value.trim()
  const sym = program.value?.symbols.get(q)
  const n = sym ?? (/^(0x)?[0-9a-f]{1,8}$/i.test(q) ? parseInt(q, 16) : NaN)
  invalid.value = Number.isNaN(n)
  if (!invalid.value) memoryAddress.value = n
}
const jump = (a: number) => { memoryAddress.value = a; query.value = ''; invalid.value = false }
const move = (rows: number) => { memoryAddress.value = Math.min(0xffffff00, Math.max(0, memoryAddress.value + rows * 16)) }

/** The address of the value being edited, or -1. */
const editing = ref(-1)
const chooseSize = (e: Event) => { editing.value = -1; memoryFormat.value = withSize(Number((e.target as HTMLSelectElement).value) as Size, memoryFormat.value) }
const chooseFormat = (e: Event) => { editing.value = -1; memoryFormat.value = withFormat((e.target as HTMLSelectElement).value as Format, memoryFormat.value) }
const placeOf = (a: number) => memoryPlace(a, memoryFormat.value.size, machine, arch.ramBase)
const canChange = (a: number) => canEdit.value && placeOf(a).write !== undefined
/** Values are entered as they are shown. After each one comes the next, to enter several. */
function save(text: string): string {
  const f = memoryFormat.value
  const place = placeOf(editing.value)
  // There are many values that show as nan. One that was left alone stays as it is.
  const v = text.trim() === showValue(place.read(), f) ? BigInt(place.read()) : readValue(text, f)
  if (v === null) return `${howToWrite(f)}.`
  const problem = edit(place, `0x${v.toString(16)}`)
  if (!problem) editing.value = canChange(editing.value + f.size) ? editing.value + f.size : -1
  return problem
}
/** Saving has already moved on to the next value, so only the field that is still current closes. */
const close = (address: number) => { if (editing.value === address) editing.value = -1 }
const pick = (address: number) => { if (canChange(address)) editing.value = address }

const lines = computed(() => {
  void tick.value
  const f = memoryFormat.value
  const { size } = f
  const written = new Set(machine.lastWrites.flatMap((w) => Array.from(w.old, (_, k) => w.address + k)))
  const start = memoryAddress.value - (memoryAddress.value % 16)
  return Array.from({ length: ROWS }, (_, r) => {
    const address = start + r * 16
    const bytes = Array.from({ length: 16 }, (_, k) => machine.peek(address + k))
    const cells = Array.from({ length: 16 / size }, (_, n) => {
      const at = address + n * size
      const mapped = !bytes.slice(n * size, (n + 1) * size).includes(null)
      return {
        address: at, mapped, text: mapped ? showValue(placeOf(at).read(), f) : '--', middle: 2 * (n + 1) * size === 16,
        hot: Array.from({ length: size }, (_, k) => written.has(at + k)).includes(true), target: memoryAddress.value >= at && memoryAddress.value < at + size,
      }
    })
    return { address, cells, text: bytes.map((v) => (v === null ? ' ' : v >= 32 && v < 127 ? String.fromCharCode(v) : '·')).join('') }
  })
})
</script>

<template>
  <div class="mem">
    <form class="mem-bar" @submit.prevent="go">
      <input v-model="query" list="symbols" aria-label="Address or label" placeholder="Address or label" :aria-invalid="invalid" spellcheck="false" />
      <datalist id="symbols"><option v-for="s in symbols" :key="s.name" :value="s.name" /></datalist>
      <button>Go</button>
      <button type="button" @click="jump(arch.ramBase)">Data</button>
      <button type="button" @click="jump(machine.sp)">Stack</button>
      <button type="button" @click="jump(arch.codeBase)">Code</button>
      <button type="button" aria-label="Earlier addresses" @click="move(-ROWS)">↑</button>
      <button type="button" aria-label="Later addresses" @click="move(ROWS)">↓</button>
      <select :value="memoryFormat.size" aria-label="Size of the values" @change="chooseSize"><option v-for="n in SIZES" :key="n" :value="n">{{ SIZE_NAMES[n] }}</option></select>
      <select :value="memoryFormat.format" aria-label="Format of the values" @change="chooseFormat"><option v-for="f in FORMATS" :key="f" :value="f">{{ FORMAT_NAMES[f] }}</option></select>
      <span v-if="invalid" class="skip">No such label, and not a hex address.</span>
    </form>
    <div class="scroll">
      <div v-for="l in lines" :key="l.address" class="mem-row">
        <span class="mem-addr">{{ hex(l.address) }}</span>
        <span class="mem-bytes" :class="{ large: memoryFormat.size > 1 }" :style="{ '--digits': `${widthOf(memoryFormat)}ch` }"><template v-for="c in l.cells" :key="c.address"><i v-if="c.address === editing && canEdit" :class="{ middle: c.middle }"><ValueInput :key="c.address" :value="c.text" :label="`Value at ${hex(c.address)}`" :format="howToWrite(memoryFormat)" :save="save" @close="close(c.address)" /></i><i v-else :class="{ hot: c.hot, target: c.target, none: !c.mapped, can: canChange(c.address), middle: c.middle }" @click="pick(c.address)">{{ c.text }}</i></template></span>
        <span class="mem-text">{{ l.text }}</span>
      </div>
    </div>
  </div>
</template>
