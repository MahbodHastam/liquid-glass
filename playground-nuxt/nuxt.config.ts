import { fileURLToPath } from 'node:url'

export default defineNuxtConfig({
  modules: ['@mahbodhastam/liquid-glass/nuxt'],
  // the look is shared with the Vue playground
  css: [fileURLToPath(new URL('../playground/src/theme.css', import.meta.url))],
  ssr: true,
  devtools: { enabled: false },
  compatibilityDate: '2026-11-01',
  liquidGlass: {
    maxDpr: 1.5,
    defaults: { blur: 8, refraction: 0.4 },
  },
})
