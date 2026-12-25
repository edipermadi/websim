<script setup lang="ts">
import { provide } from 'vue'
import { ARM } from '../arm/book'
import { BOOK, BOOK_URL } from '../thumb2/book'
import { THUMB } from '../thumb2/names'
import { RichText } from '../thumb2/RichText'
import TextBlocks from '../thumb2/TextBlocks.vue'
import ExerciseCard from './ExerciseCard.vue'
import type { Lesson } from './types'

/** The page makes a new one for every lesson, so the reference that links lead to is fixed. */
const { lesson } = defineProps<{ lesson: Lesson }>()
const book = lesson.arm ? ARM : THUMB
provide(BOOK, book)
provide(BOOK_URL, `../${book.path}/`)
</script>

<template>
  <TextBlocks :blocks="lesson.blocks" />

  <template v-if="lesson.uses">
    <h2>Use case</h2>
    <TextBlocks :blocks="lesson.uses" />
  </template>

  <template v-if="lesson.quiz.length">
    <h2>Check yourself</h2>
    <p>Answer each question in your head before you open it.</p>
    <details v-for="[q, a] in lesson.quiz" :key="q"><summary><RichText :text="q" /></summary><p><RichText :text="a" /></p></details>
  </template>

  <template v-if="lesson.exercises.length">
    <h2>Exercises</h2>
    <ExerciseCard v-for="(x, k) in lesson.exercises" :key="x.id" :exercise="x" :number="k + 1" />
  </template>
</template>
