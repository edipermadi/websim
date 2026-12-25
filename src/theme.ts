/** The colour theme, shared by every page of the site. `system` follows the browser. */
export type Theme = 'system' | 'light' | 'dark'
export const THEMES: [Theme, string][] = [['system', 'System theme'], ['light', 'Light theme'], ['dark', 'Dark theme']]
const KEY = 'websim-theme'

export function savedTheme(): Theme {
  let saved: string | null = null
  try { saved = localStorage.getItem(KEY) } catch { /* storage may be blocked */ }
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

/** theme.css picks the palette from this attribute, or from the browser when there is none. */
export function applyTheme(theme: Theme): void {
  if (theme === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
}

export function saveTheme(theme: Theme): void {
  applyTheme(theme)
  try { if (theme === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, theme) } catch { /* it still applies to this page */ }
}

/** Reports a change made in another tab, or on another page before coming back to this one. */
export function onThemeChange(changed: (theme: Theme) => void): () => void {
  const update = () => { const theme = savedTheme(); applyTheme(theme); changed(theme) }
  const stored = (e: StorageEvent) => { if (e.key === KEY || e.key === null) update() }
  const shown = (e: PageTransitionEvent) => { if (e.persisted) update() }
  addEventListener('storage', stored)
  addEventListener('pageshow', shown)
  return () => { removeEventListener('storage', stored); removeEventListener('pageshow', shown) }
}

/** Runs in the head of every page, before anything is painted; see vite.config.ts. */
export const EARLY_SCRIPT = `try{var t=localStorage.getItem('${KEY}');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`
