<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import ThemeSelect from '../components/ThemeSelect.vue'
import LessonBody from './LessonBody.vue'
import { COURSE } from './course'
import { handoffKey } from './handoff'
import type { Lesson } from './types'

/** The texts that differ between courses are slots. */
const course = inject(COURSE)!
const { title, units: UNITS, lessons: LESSONS, exercises: EXERCISES, progress, receive } = course

const current = ref('')
const heading = ref<HTMLElement>()
/** On a small screen: whether the list of lessons is shown in place of the lesson. */
const listing = ref(false)
const menu = ref<HTMLElement>()
let place = 0
const lesson = computed(() => LESSONS.find((l) => l.id === current.value))
const index = computed(() => (lesson.value ? LESSONS.indexOf(lesson.value) : -1))
const before = computed(() => LESSONS[index.value - 1])
const after = computed(() => (index.value < 0 ? undefined : LESSONS[index.value + 1]))
const unit = computed(() => UNITS.find((u) => u.lessons.includes(lesson.value!)))
/** Where beginners go on: the first unit after theirs that is for everyone. */
const afterSkip = UNITS.find((u) => !u.level)!.lessons[0]
const solved = (l: Lesson) => l.exercises.filter((x) => progress.done.includes(x.id)).length
const finished = (l: Lesson) => l.exercises.length > 0 && solved(l) === l.exercises.length
const total = computed(() => EXERCISES.filter((x) => progress.done.includes(x.id)).length)
/** The first lesson with something left to do. */
const next = computed(() => LESSONS.find((l) => !finished(l))!)

/** The address names a lesson, or an exercise in one. */
function route() {
  const name = decodeURIComponent(location.hash.slice(1))
  current.value = LESSONS.find((l) => l.id === name || l.exercises.some((x) => x.id === name))?.id ?? name
  document.title = lesson.value ? `${lesson.value.title} | ${title}` : title
}
/** The list of lessons can be taller than the window. */
const showInList = () => document.querySelector('nav [aria-current]')?.scrollIntoView({ block: 'nearest' })
/** Returns whether the address names an exercise. */
function showExercise(): boolean {
  const title = document.getElementById(`ex-${decodeURIComponent(location.hash.slice(1))}`)
  title?.scrollIntoView({ block: 'start' })
  return !!title
}
function openList() {
  place = scrollY
  listing.value = true
  void nextTick(() => document.querySelector('nav [aria-current]')?.scrollIntoView({ block: 'center' }))
}
/** Goes back to where the reader was. If a link was followed, navigate() then moves on from there. */
function closeList() {
  if (!listing.value) return
  listing.value = false
  void nextTick(() => scrollTo(0, place))
}
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !listing.value) return
  closeList()
  menu.value?.focus({ preventScroll: true })
}
function navigate() {
  listing.value = false
  route()
  void nextTick(() => { showInList(); if (showExercise()) return; scrollTo(0, 0); heading.value?.focus({ preventScroll: true }) })
}
/** The simulator, in another tab, has left code for an exercise. */
function onStorage(e: StorageEvent) {
  if (e.key !== handoffKey(course.key) || !e.newValue) return
  const id = receive()
  if (id && !lesson.value?.exercises.some((x) => x.id === id)) location.hash = id
}
receive()
route()
onMounted(() => { addEventListener('hashchange', navigate); addEventListener('storage', onStorage); addEventListener('keydown', onKey); showInList(); showExercise() })
onBeforeUnmount(() => { removeEventListener('hashchange', navigate); removeEventListener('storage', onStorage); removeEventListener('keydown', onKey) })
</script>

<template>
  <header>
    <a class="home" href="#">{{ title }}</a>
    <button v-if="lesson" ref="menu" type="button" class="menu" :aria-expanded="listing" aria-controls="lessons" @click="listing ? closeList() : openList()">Lessons</button>
    <a class="sim" href="../">{{ course.simulator }}</a>
    <ThemeSelect />
  </header>
  <div class="layout" :class="{ searching: listing }">
    <nav id="lessons" aria-label="Lessons">
      <section v-for="u in UNITS" :key="u.title">
        <h2>{{ u.title }}<span v-if="u.level" class="level">{{ u.level }}</span></h2>
        <a v-for="l in u.lessons" :key="l.id" class="chapter" :href="`#${l.id}`" :aria-current="l === lesson ? 'page' : undefined" @click="closeList">{{ l.title }}<span v-if="finished(l)" class="tick" role="img" aria-label="solved">✓</span></a>
      </section>
    </nav>

    <main>
      <article v-if="lesson" :key="lesson.id">
        <p class="place">Lesson {{ index + 1 }} of {{ LESSONS.length }}<template v-if="unit?.level">, {{ unit.level.toLowerCase() }}</template></p>
        <h1 ref="heading" tabindex="-1">{{ lesson.title }}</h1>
        <p class="about">{{ lesson.goal }}</p>
        <p v-if="unit?.level && unit.level !== 'Beginner'" class="optional">Beginners can skip this unit, and go straight to <a :href="`#${afterSkip.id}`">{{ afterSkip.title }}</a>.</p>
        <LessonBody :lesson="lesson" />
      </article>

      <article v-else>
        <h1 ref="heading" tabindex="-1">{{ title }}</h1>
        <p v-if="current" class="none">There is no lesson called “{{ current }}”.</p>
        <slot name="about" />
        <p>Each lesson explains an idea, shows programs to run and step through, gives a use case from real programs, and ends with exercises. Write your solution in the page and press Check: it runs your code with different inputs and says what went wrong. If a check fails, “Step through this case” opens the simulator with exactly that input. Fix your code there, and “Use in the exercise” brings it back.</p>
        <p>{{ total ? `You have solved ${total} of ${EXERCISES.length} exercises.` : `There are ${LESSONS.length} lessons and ${EXERCISES.length} exercises.` }} Your progress and code are saved in this browser only.</p>
        <p><a class="button" :href="`#${next.id}`">{{ total ? `Continue with “${next.title}”` : 'Start with the first lesson' }}</a></p>
        <h2>Choose your level</h2>
        <ul>
          <slot name="levels" :after="afterSkip" />
        </ul>
        <template v-for="u in UNITS" :key="u.title">
          <h2>{{ u.title }}<span v-if="u.level" class="level">{{ u.level }}</span></h2>
          <ol class="lessons">
            <li v-for="l in u.lessons" :key="l.id" :value="LESSONS.indexOf(l) + 1">
              <a :href="`#${l.id}`">{{ l.title }}</a>
              <span v-if="l.exercises.length" class="count">{{ solved(l) }} of {{ l.exercises.length }} solved</span>
              <br />{{ l.goal }}
            </li>
          </ol>
        </template>
        <h2>While you learn</h2>
        <slot name="references" />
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
