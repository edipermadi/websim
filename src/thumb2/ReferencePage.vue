<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { programHash } from '../share'
import ThemeSelect from '../components/ThemeSelect.vue'
import BitDiagram from './BitDiagram.vue'
import { AVAILABILITY, encodingOf, exampleSource, runExample } from './index'
import { BOOK, nameOf } from './book'
import { Code, RichText } from './RichText'

const book = inject(BOOK)!
const { anchor, lookup, search } = book
const other = book.arm ? { name: 'Thumb-2', path: 'thumb-2' } : { name: 'ARM', path: 'arm' }
const query = ref('')
const current = ref('')
const heading = ref<HTMLElement>()
const searchBox = ref<HTMLInputElement>()
const found = computed(() => search(query.value))
const page = computed(() => (current.value ? lookup(current.value) : undefined))
const article = computed(() => (page.value && 'forms' in page.value ? page.value : null))
const chapter = computed(() => (page.value && 'blocks' in page.value ? page.value : null))
const encodings = computed(() => article.value?.forms.map((f) => ({ syntax: f[0], limits: f[2], ...encodingOf(article.value!, f, book.arm) })) ?? [])
const syntax = computed(() => [...new Set(encodings.value.map((e) => e.syntax))].join('\n'))
const example = computed(() => {
  if (!article.value?.example) return null
  const source = exampleSource(article.value, book.arm)
  return { source, ...runExample(source, article.value.show) }
})
const link = ref('')
watch(example, async (e) => {
  link.value = ''
  if (!e) return
  const hash = await programHash(e.source)
  if (example.value === e) link.value = `../${hash}`
}, { immediate: true })
/** Simulator links for the programs in a chapter, by block number. */
const programs = ref<Record<number, string>>({})
watch(chapter, async (c) => {
  programs.value = {}
  const links: Record<number, string> = {}
  for (const [k, b] of c?.blocks.entries() ?? []) if (typeof b === 'object' && 'code' in b && b.run) links[k] = `../${await programHash(`${b.code}\n`)}`
  if (chapter.value === c) programs.value = links
}, { immediate: true })
/** Neighbours in reading order. */
const order = [...book.chapters.map((c) => c.id), ...book.articles.map((x) => x.id)]
const beside = computed(() => {
  const at = page.value ? order.indexOf(page.value.id) : -1
  const entry = (id: string | undefined) => { const p = id && lookup(id); return p ? { id: p.id, label: 'names' in p ? nameOf(p) : p.title } : null }
  return at < 0 ? null : { before: entry(order[at - 1]), after: entry(order[at + 1]) }
})

function route() {
  current.value = decodeURIComponent(location.hash.slice(1))
  document.title = `${article.value ? `${nameOf(article.value)}: ${article.value.title}` : chapter.value ? chapter.value.title : `${book.name} instruction reference`}${page.value ? ` | ${book.name} reference` : ''}`
}
function navigate() {
  query.value = ''
  route()
  void nextTick(() => { scrollTo(0, 0); heading.value?.focus({ preventScroll: true }) })
}
function openFirst() {
  const q = query.value.trim().toLowerCase()
  const hit = lookup(q)?.id ? q : (found.value.sections[0]?.articles[0]?.id ?? found.value.chapters[0]?.id)
  if (!q || !hit) return
  query.value = ''
  location.hash = hit
}
function keys(e: KeyboardEvent) {
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); searchBox.value?.focus(); searchBox.value?.select() }
}
route()
onMounted(() => { addEventListener('hashchange', navigate); addEventListener('keydown', keys) })
onBeforeUnmount(() => { removeEventListener('hashchange', navigate); removeEventListener('keydown', keys) })
</script>

<template>
  <header>
    <a class="home" href="#">{{ book.name }} reference</a>
    <input ref="searchBox" v-model="query" type="search" aria-label="Search the reference" placeholder="Search (press /)" @keydown.enter="openFirst" />
    <a class="sim" href="../">ARM v7 simulator</a>
    <ThemeSelect />
  </header>
  <div class="layout" :class="{ searching: query.trim() }">
    <nav aria-label="Contents">
      <section v-if="found.chapters.length">
        <h2>Concepts</h2>
        <a v-for="c in found.chapters" :key="c.id" class="chapter" :href="`#${c.id}`" :aria-current="page === c ? 'page' : undefined" @click="query = ''">{{ c.title }}</a>
      </section>
      <section v-for="s in found.sections" :key="s.title">
        <h2>{{ s.title }}</h2>
        <div class="names"><template v-for="x in s.articles" :key="x.id"><a v-for="n in x.names" :key="n" :href="`#${anchor(x, n)}`" :title="x.title" :aria-current="page === x ? 'page' : undefined" @click="query = ''">{{ n }}</a></template></div>
      </section>
      <p v-if="!found.chapters.length && !found.sections.length" class="none">Nothing matches “{{ query }}”.</p>
    </nav>

    <main>
      <article v-if="article" :key="article.id">
        <h1 ref="heading" tabindex="-1"><code v-for="n in article.names" :key="n" :class="{ chosen: article.names.length > 1 && n === current.toLowerCase() }">{{ n }}</code></h1>
        <p class="title">{{ article.title }}<span>{{ article.since ?? AVAILABILITY[article.on] }}</span></p>
        <p class="about"><RichText :text="article.about" /></p>

        <h2>Syntax</h2>
        <pre class="code" tabindex="0">{{ syntax }}</pre>

        <h2>Operation</h2>
        <pre class="code" tabindex="0">{{ article.operation }}</pre>

        <h2>Flags</h2>
        <p><RichText :text="article.flags" /></p>

        <template v-if="article.notes.length">
          <h2>Notes</h2>
          <ul><li v-for="n in article.notes" :key="n"><RichText :text="n" /></li></ul>
        </template>

        <template v-if="example">
          <h2>Example</h2>
          <Code :source="example.source" />
          <div class="result">
            <h3>Result</h3>
            <dl v-if="example.registers.length"><div v-for="[n, v] in example.registers" :key="n"><dt>{{ n }}</dt><dd>{{ v }}</dd></div></dl>
            <p><code>{{ example.flags }}</code></p>
            <p v-if="example.output">Prints <code>{{ example.output }}</code></p>
            <p v-if="!example.ok">Stops with: {{ example.message }}</p>
          </div>
          <p><a v-if="link" class="button" :href="link">Open in the simulator</a></p>
        </template>

        <h2>Encodings</h2>
        <section v-for="(e, k) in encodings" :key="k" class="encoding">
          <p class="syntax"><code>{{ e.syntax }}</code><span>{{ !book.arm ? `${e.size * 8}-bit` : e.conditional ? 'Can be conditional' : 'Always runs' }}</span></p>
          <p v-if="e.limits" class="limits"><RichText :text="e.limits" /></p>
          <BitDiagram :halves="e.halves" />
        </section>

        <template v-if="article.see.length">
          <h2>See also</h2>
          <p class="see"><RichText v-for="s in article.see" :key="s" :text="`[[${s}]]`" /></p>
        </template>
      </article>

      <article v-else-if="chapter" :key="chapter.id">
        <h1 ref="heading" tabindex="-1">{{ chapter.title }}</h1>
        <template v-for="(b, k) in chapter.blocks" :key="k">
          <p v-if="typeof b === 'string'"><RichText :text="b" /></p>
          <ul v-else-if="'list' in b"><li v-for="t in b.list" :key="t"><RichText :text="t" /></li></ul>
          <template v-else-if="'code' in b">
            <Code :source="b.code" />
            <p v-if="programs[k]"><a class="button" :href="programs[k]">Open in the simulator</a></p>
          </template>
          <div v-else class="table"><table>
            <thead><tr><th v-for="(c, n) in b.table[0]" :key="n"><RichText :text="c" /></th></tr></thead>
            <tbody><tr v-for="(r, n) in b.table.slice(1)" :key="n"><td v-for="(c, m) in r" :key="m"><RichText :text="c" /></td></tr></tbody>
          </table></div>
        </template>
      </article>

      <article v-else>
        <h1 ref="heading" tabindex="-1">{{ book.name }} instruction reference</h1>
        <p v-if="current" class="none">There is no article called “{{ current }}”.</p>
        <p>{{ book.about }}</p>
        <p>For the other instruction set, see the <a :href="`../${other.path}/`">{{ other.name }} reference</a>.</p>
        <h2>Concepts</h2>
        <ul class="index"><li v-for="c in book.chapters" :key="c.id"><a :href="`#${c.id}`">{{ c.title }}</a></li></ul>
        <template v-for="s in book.sections" :key="s.title">
          <h2>{{ s.title }}</h2>
          <dl class="listing"><template v-for="x in s.articles" :key="x.id"><dt><a v-for="n in x.names" :key="n" :href="`#${anchor(x, n)}`"><code>{{ n }}</code></a></dt><dd>{{ x.title }}</dd></template></dl>
        </template>
      </article>

      <footer v-if="beside">
        <a v-if="beside.before" :href="`#${beside.before.id}`" rel="prev">Previous: {{ beside.before.label }}</a>
        <a v-if="beside.after" :href="`#${beside.after.id}`" rel="next">Next: {{ beside.after.label }}</a>
      </footer>
    </main>
  </div>
</template>
