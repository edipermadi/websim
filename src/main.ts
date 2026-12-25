import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import { createApp } from 'vue'
import App from './App.vue'
import { ARM_V7 } from './arm-v7'
import { useArch } from './composables/useSimulator'
import './style.css'

useArch(ARM_V7)
createApp(App).mount('#app')
