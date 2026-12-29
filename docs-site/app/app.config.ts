export default defineAppConfig({
  docus: {
    locale: 'en',
    // like the home page, which only comes in dark
    colorMode: 'dark',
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
  // the look is that of the home page: see app.css
  ui: {
    colors: {
      primary: 'cobalt',
      neutral: 'zinc',
    },
    container: {
      base: 'px-3 sm:px-3 lg:px-4 xl:px-8',
    },
    header: {
      slots: {
        root: 'bg-(--sky) backdrop-blur-none border-0 px-3 pt-3 lg:px-4 lg:pt-4 xl:px-8',
        container:
          'max-w-[calc(var(--ui-container)-4rem)] px-4 sm:px-4 lg:px-5 border border-(--line) bg-default',
        left: '[&>a]:flex',
        header: 'px-7 pt-3 sm:px-7',
      },
    },
    page: {
      slots: {
        root: 'lg:flex lg:flex-row lg:gap-4',
        left: 'lg:w-50 xl:w-60 shrink-0',
        center: 'docs-center flex-1 min-w-0',
        right: 'docs-right lg:w-50 xl:w-60 shrink-0',
      },
    },
    pageAside: {
      slots: {
        root: 'docs-rail lg:max-h-none py-5 lg:py-5 lg:ps-5 lg:ms-0 lg:pe-5',
      },
    },
    pageHeader: {
      slots: {
        root: 'pt-10 pb-8 lg:pt-14',
        headline: 'font-normal text-base text-muted',
        title:
          'docs-title font-normal text-4xl sm:text-5xl xl:text-6xl tracking-[-0.03em] leading-[1.04] sm:leading-[1.04] xl:leading-[1.04]',
        description: 'text-default max-w-[52ch]',
      },
    },
    contentNavigation: {
      slots: {
        itemWithChildren: 'docs-group',
        trigger: 'font-normal',
        link: 'docs-link',
        listWithChildren: 'ms-2.5',
      },
      compoundVariants: [
        { variant: 'link', active: true, class: { link: 'text-highlighted font-normal' } },
        { disabled: true, class: { link: 'text-muted data-[state=open]:text-muted' } },
      ],
    },
    contentToc: {
      slots: {
        root: 'docs-rail mx-0 sm:mx-0 px-4 sm:px-4 lg:px-5 max-lg:border max-lg:border-t-0 max-lg:border-(--line) bg-default/90 lg:max-h-none',
        container: 'pt-3 pb-3 sm:pt-3 sm:pb-3 border-0 lg:py-5',
        trigger: 'font-normal text-muted mt-0 lg:-mt-1.5',
      },
    },
    footer: {
      slots: {
        container: 'py-5 lg:py-3',
      },
    },
    button: {
      slots: {
        base: 'font-normal',
      },
    },
    prose: {
      h2: { slots: { base: 'font-normal tracking-[-0.015em] text-[28px]' } },
      h3: { slots: { base: 'font-normal' } },
      h4: { slots: { base: 'font-normal' } },
      a: { base: 'font-normal' },
      th: { base: 'font-normal text-muted' },
    },
  },
})
