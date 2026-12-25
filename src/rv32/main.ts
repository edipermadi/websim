import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import { createApp } from 'vue'
import App from '../App.vue'
import { useArch } from '../composables/useSimulator'
import '../style.css'
import { RV32 } from './arch'

useArch(RV32)
createApp(App).mount('#app')
