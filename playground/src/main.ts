import { createLiquidGlass } from '@mahbodhastam/liquid-glass'
import {
  acquireMediaSource,
  configureRenderer,
  getRenderer,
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
  peekRenderer,
  resolveParams,
}

// /?motion: a page full of motion. Loaded on its own so the main demo stays as it is.
const root = new URLSearchParams(location.search).has('motion')
  ? defineAsyncComponent(() => import('./Motion.vue'))
  : App

createApp(root)
  .use(
    createLiquidGlass({
      capture: new URLSearchParams(location.search).has('nosnap') ? false : undefined,
    }),
  )
  .mount('#app')
