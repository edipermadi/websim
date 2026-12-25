import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import { createApp } from 'vue'
import { BOOK, BOOK_URL } from '../thumb2/book'
import { THUMB } from '../thumb2/names'
import LearnPage from './LearnPage.vue'
import '../thumb2/thumb2.css'
import '../editor.css'
import './learn.css'

createApp(LearnPage).provide(BOOK, THUMB).provide(BOOK_URL, '../thumb-2/').mount('#app')
