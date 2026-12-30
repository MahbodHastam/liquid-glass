export default defineNuxtConfig({
  extends: ['docus'],
  modules: ['@mahbodhastam/liquid-glass/nuxt'],
  compatibilityDate: '2026-11-01',
  docus: {
    assistant: { enabled: false },
  },
  hooks: {
    'pages:resolved': (pages) => {
      const home = pages.find((p) => p.path === '/')
      if (home) home.meta = { ...home.meta, header: false, footer: false }
    },
  },
  site: {
    name: 'liquid-glass',
    url: 'https://liquid-glass.bodbod.ir',
  },
})
