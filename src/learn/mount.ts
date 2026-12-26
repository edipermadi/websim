import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import { createApp, type Component } from 'vue'
import { COURSE, type Course } from './course'
import '../thumb2/thumb2.css'
import '../editor.css'
import './learn.css'

/** `page` is the course page with the texts of its front page filled in. */
export const mountCourse = (page: Component, course: Course) => createApp(page).provide(COURSE, course).mount('#app')
