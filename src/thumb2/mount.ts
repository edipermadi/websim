import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import { createApp } from 'vue'
import { BOOK, type Book } from './book'
import ReferencePage from './ReferencePage.vue'
import './thumb2.css'

export const mountReference = (book: Book) => createApp(ReferencePage).provide(BOOK, book).mount('#app')
