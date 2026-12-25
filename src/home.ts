import { THEMES, onThemeChange, saveTheme, savedTheme, type Theme } from './theme'

const select = document.querySelector<HTMLSelectElement>('#theme')!
select.append(...THEMES.map(([id, label]) => new Option(label, id)))
select.value = savedTheme()
select.hidden = false
select.addEventListener('change', () => saveTheme(select.value as Theme))
onThemeChange((theme) => { select.value = theme })
