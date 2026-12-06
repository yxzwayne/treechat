export type ThemeMode = 'dark' | 'light' | 'auto'

export function applyResolvedTheme(resolved: 'dark' | 'light'): void {
  const root = document.documentElement
  root.classList.toggle('dark', resolved === 'dark')
  root.dataset.theme = resolved
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta instanceof HTMLMetaElement) {
    meta.content = resolved === 'dark' ? '#0a0a0a' : '#ffffff'
  }
}

export function applyInitialTheme(): void {
  try {
    const raw = localStorage.getItem('treechat-theme')
    if (raw === 'light') {
      applyResolvedTheme('light')
    } else if (raw === 'auto') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      applyResolvedTheme(prefersDark ? 'dark' : 'light')
    } else {
      applyResolvedTheme('dark')
    }
  } catch {
    applyResolvedTheme('dark')
  }
}
