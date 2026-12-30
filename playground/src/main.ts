import { createLiquidGlass } from '@mahbodhastam/liquid-glass'
import {
  acquireMediaSource,
  configureRenderer,
  getRenderer,
  loadVariant,
  peekRenderer,
  resolveParams,
} from '@mahbodhastam/liquid-glass/core'
import { createApp, defineAsyncComponent } from 'vue'
import App from './App.vue'

// ?present=copy|bitmap for the presentation benchmark (docs/perf.md)
const present = new URLSearchParams(location.search).get('present')
if (present === 'copy' || present === 'bitmap') configureRenderer({ present })

// e2e + devtools hook

;(window as any).__lg = {
  acquireMediaSource,
  getRenderer,
  loadVariant,
  peekRenderer,
  resolveParams,
}

// /?motion: a page full of motion. /?variants: all variants side by side. Loaded on their own so the
// main demo stays as it is.
const query = new URLSearchParams(location.search)
const root = query.has('motion')
  ? defineAsyncComponent(() => import('./Motion.vue'))
  : query.has('variants')
    ? defineAsyncComponent(() => import('./Variants.vue'))
    : App

createApp(root)
  .use(
    createLiquidGlass({
      capture: new URLSearchParams(location.search).has('nosnap') ? false : undefined,
    }),
  )
  .mount('#app')
