import type { LiquidGlassConfig } from '../vue/context'
import { addComponent, addImports, addPluginTemplate, defineNuxtModule } from '@nuxt/kit'

const PKG = '@mahbodhastam/liquid-glass'

export interface ModuleOptions extends Omit<LiquidGlassConfig, 'capture' | 'components'> {
  /** Component name prefix, e.g. 'U' → <ULiquidGlass>. Default ''. */
  prefix?: string
  /**
   * Snapshots for <LiquidGlassBackdrop>. Default true; the capture library is only fetched by pages
   * that use one. 'auto' is the same as true, from when that library was installed separately.
   */
  snapshot?: boolean | 'auto'
}

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: PKG,
    configKey: 'liquidGlass',
    compatibility: { nuxt: '>=3.13.0' },
  },
  defaults: {
    prefix: '',
    snapshot: true,
  },
  setup(options, nuxt) {
    const { prefix = '', snapshot, ...config } = options

    for (const name of ['LiquidGlass', 'LiquidGlassBackdrop']) {
      addComponent({ name: `${prefix}${name}`, export: name, filePath: PKG })
    }
    addImports([
      { name: 'useLiquidGlass', from: PKG },
      { name: 'useLiquidGlassPreferences', from: PKG },
      { name: 'defineGlassVariant', from: PKG },
    ])

    // Generated inside the app build so '#app' resolves; config is serialised, never shared mutable state.
    addPluginTemplate({
      filename: 'liquid-glass.plugin.mjs',
      getContents: () =>
        [
          `import { defineNuxtPlugin } from '#app'`,
          `import { createLiquidGlass } from '${PKG}'`,
          `export default defineNuxtPlugin({`,
          `  name: 'liquid-glass',`,
          `  setup(nuxtApp) {`,
          `    nuxtApp.vueApp.use(createLiquidGlass({`,
          `      ...${JSON.stringify(config)},`,
          `      components: false,`,
          snapshot ? '' : `      capture: false,`,
          `    }))`,
          `  },`,
          `})`,
        ].join('\n'),
    })

    // ship as ESM source through the app bundler (keeps tree-shaking + SSR externals sane)
    nuxt.options.build.transpile.push(PKG)
  },
})

declare module '@nuxt/schema' {
  interface NuxtConfig {
    liquidGlass?: ModuleOptions
  }
  interface NuxtOptions {
    liquidGlass?: ModuleOptions
  }
}
