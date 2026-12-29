export default defineAppConfig({
  docus: {
    locale: 'en',
  },
  header: {
    title: 'Liquid Glass',
    logo: {
      light: '/logo.svg',
      dark: '/logo.svg',
      favicon: '/favicon.svg',
      alt: 'Liquid Glass',
    },
  },
  seo: {
    title: 'Liquid Glass',
    description:
      'WebGL2 liquid glass for Vue 3 and Nuxt: real shader refraction, on-demand rendering, accessible by default.',
  },
  github: {
    url: 'https://github.com/MahbodHastam/liquid-glass',
    branch: 'main',
    rootDir: 'docs-site',
  },
})
