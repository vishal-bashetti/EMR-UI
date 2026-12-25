import { create } from 'zustand'

export type Theme = 'light' | 'dark'
const KEY = 'emr-theme'

const initial = (): Theme => {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'light' || saved === 'dark') return saved
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch { return 'light' }
}
const apply = (theme: Theme) => { document.documentElement.dataset.theme = theme }

interface ThemeState { theme: Theme; toggle: () => void }

const useThemeStore = create<ThemeState>((set, get) => ({
  theme: initial(),
  toggle: () => {
    const theme = get().theme === 'dark' ? 'light' : 'dark'
    try { localStorage.setItem(KEY, theme) } catch { /* private window: the choice lasts until the tab closes */ }
    apply(theme)
    set({ theme })
  },
}))
apply(useThemeStore.getState().theme)

export default useThemeStore
