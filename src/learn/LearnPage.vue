<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import ThemeSelect from '../components/ThemeSelect.vue'
import { RichText } from '../thumb2/RichText'
import TextBlocks from '../thumb2/TextBlocks.vue'
import ExerciseCard from './ExerciseCard.vue'
import { EXERCISES, LESSONS, UNITS } from './lessons'
import { progress } from './progress'
import type { Lesson } from './types'

const current = ref('')
const heading = ref<HTMLElement>()
const lesson = computed(() => LESSONS.find((l) => l.id === current.value))
const index = computed(() => (lesson.value ? LESSONS.indexOf(lesson.value) : -1))
const before = computed(() => LESSONS[index.value - 1])
const after = computed(() => (index.value < 0 ? undefined : LESSONS[index.value + 1]))
const solved = (l: Lesson) => l.exercises.filter((x) => progress.done.includes(x.id)).length
const finished = (l: Lesson) => l.exercises.length > 0 && solved(l) === l.exercises.length
const total = computed(() => EXERCISES.filter((x) => progress.done.includes(x.id)).length)
/** The first lesson with something left to do. */
const next = computed(() => LESSONS.find((l) => !finished(l))!)

function route() {
  current.value = decodeURIComponent(location.hash.slice(1))
  document.title = lesson.value ? `${lesson.value.title} | Learn ARM assembly` : 'Learn ARM assembly'
}
function navigate() {
  route()
  void nextTick(() => { scrollTo(0, 0); heading.value?.focus({ preventScroll: true }) })
}
route()
onMounted(() => addEventListener('hashchange', navigate))
onBeforeUnmount(() => removeEventListener('hashchange', navigate))
</script>

<template>
  <header>
    <a class="home" href="#">Learn ARM assembly</a>
    <a class="sim" href="../">ARM v7 simulator</a>
    <ThemeSelect />
  </header>
  <div class="layout">
    <nav aria-label="Lessons">
      <section v-for="u in UNITS" :key="u.title">
        <h2>{{ u.title }}</h2>
        <a v-for="l in u.lessons" :key="l.id" class="chapter" :href="`#${l.id}`" :aria-current="l === lesson ? 'page' : undefined">{{ l.title }}<span v-if="finished(l)" class="tick" role="img" aria-label="solved">✓</span></a>
      </section>
    </nav>

    <main>
      <article v-if="lesson" :key="lesson.id">
        <p class="place">Lesson {{ index + 1 }} of {{ LESSONS.length }}</p>
        <h1 ref="heading" tabindex="-1">{{ lesson.title }}</h1>
        <p class="about">{{ lesson.goal }}</p>
        <TextBlocks :blocks="lesson.blocks" />

        <template v-if="lesson.quiz.length">
          <h2>Check yourself</h2>
          <p>Answer each question in your head before you open it.</p>
          <details v-for="[q, a] in lesson.quiz" :key="q"><summary><RichText :text="q" /></summary><p><RichText :text="a" /></p></details>
        </template>

        <template v-if="lesson.exercises.length">
          <h2>Exercises</h2>
          <ExerciseCard v-for="(x, k) in lesson.exercises" :key="x.id" :exercise="x" :number="k + 1" />
        </template>
      </article>

      <article v-else>
        <h1 ref="heading" tabindex="-1">Learn ARM assembly</h1>
        <p v-if="current" class="none">There is no lesson called “{{ current }}”.</p>
        <p>A course for learning on your own, from the first instruction to interrupts. It teaches Thumb-2, the instruction set of Cortex-M microcontrollers, and everything runs in this browser. You need no experience with assembly. Having written a few small programs in any language helps.</p>
        <p>Take the lessons in order. Each one explains an idea, shows a program to run and step through, and ends with exercises. Write your solution in the page and press Check: it runs your code with different inputs and says what went wrong.</p>
        <p>{{ total ? `You have solved ${total} of ${EXERCISES.length} exercises.` : `There are ${LESSONS.length} lessons and ${EXERCISES.length} exercises.` }} Your progress and code are saved in this browser only.</p>
        <p><a class="button" :href="`#${next.id}`">{{ total ? `Continue with “${next.title}”` : 'Start with the first lesson' }}</a></p>
        <template v-for="u in UNITS" :key="u.title">
          <h2>{{ u.title }}</h2>
          <ol class="lessons">
            <li v-for="l in u.lessons" :key="l.id" :value="LESSONS.indexOf(l) + 1">
              <a :href="`#${l.id}`">{{ l.title }}</a>
              <span v-if="l.exercises.length" class="count">{{ solved(l) }} of {{ l.exercises.length }} solved</span>
              <br />{{ l.goal }}
            </li>
          </ol>
        </template>
        <h2>While you learn</h2>
        <p>Links in the lessons lead to the <a href="../thumb-2/">Thumb-2 reference</a>, which explains every instruction in detail. Use it as a dictionary, not as a book to read through.</p>
      </article>

      <footer v-if="lesson">
        <a v-if="before" :href="`#${before.id}`" rel="prev">Previous: {{ before.title }}</a>
        <a v-else href="#">All lessons</a>
        <a v-if="after" :href="`#${after.id}`" rel="next">Next: {{ after.title }}</a>
        <a v-else href="#" rel="next">All lessons</a>
      </footer>
    </main>
  </div>
</template>
