export const colorPresets = {
  sage: { primary: '#789575', dark: '#4f6b4e', darker: '#2f4230', light: '#E5E8CE', text: '#4f6b4e', label: 'Akshara Sage' },
}

export function applyTheme(colorKey) {
  const theme = colorPresets[colorKey] || colorPresets.sage
  const root = document.documentElement
  root.style.setProperty('--primary',        theme.primary)
  root.style.setProperty('--primary-dark',   theme.dark)
  root.style.setProperty('--primary-darker', theme.darker)
  root.style.setProperty('--primary-light',  theme.light)
  root.style.setProperty('--primary-text',   theme.text)
}
