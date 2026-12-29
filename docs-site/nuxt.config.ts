export default defineNuxtConfig({
  extends: ['docus'],
  modules: ['@mahbodhastam/liquid-glass/nuxt'],
  compatibilityDate: '2026-11-01',
  hooks: {
    // the home page is the playground, full size and without the docs header and footer
    'pages:resolved': (pages) => {
      const home = pages.find((p) => p.path === '/')
      if (home) home.meta = { ...home.meta, header: false, footer: false }
    },
  },
  site: {
    name: 'liquid-glass',
  },
})
