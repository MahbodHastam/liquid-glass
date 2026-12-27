import type { PropType, SlotsType, VNode } from 'vue'
import type { CaptureLoader, SnapshotSource } from '../core/backdrop/snapshot'
import type { BackdropSource } from '../core/backdrop/types'
import type { WithExposed } from './exposed'
import {
  defineComponent,
  h,
  inject,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { peekRenderer } from '../core/renderer'
import { BACKDROP_KEY, CONFIG_KEY } from './context'
import { useLiquidGlassPreferences } from './usePreferences'

export interface LiquidGlassBackdropExposed {
  /** Capture everything again, moving parts included. Resolves when the new snapshot is ready. */
  refresh: () => Promise<void>
}

const Backdrop = defineComponent({
  name: 'LiquidGlassBackdrop',
  props: {
    as: { type: String, default: 'div' },
    /** Override the capture loader from the plugin config. */
    capture: { type: Function as PropType<CaptureLoader> },
    /**
     * Capture resolution multiplier (× min(dpr, maxDpr)). Default 0.5, which blur hides. Raise it
     * (up to 1) when lenses magnify (`zoom`) or refract text. The whole backdrop is one texture, so
     * the result is also capped by the GPU's max texture size and a 16 MP canvas limit: a tall page
     * is captured at less than the requested scale.
     */
    captureScale: { type: Number },
    /** Re-capture on DOM mutations inside the backdrop (debounced). */
    observe: { type: Boolean, default: false },
    /**
     * Follow elements that move inside the backdrop (scroll reveals, CSS transitions and
     * animations, GSAP and similar). They are found automatically. False keeps one still snapshot.
     */
    live: { type: Boolean, default: true },
    /** Selector for elements to treat as moving, for motion that isn't found before it starts. */
    layers: { type: String },
    /** Embed web fonts in the capture (slower, esp. Safari). */
    embedFonts: { type: Boolean, default: false },
    /** Capture even when the user has Save-Data on. */
    ignoreSaveData: { type: Boolean, default: false },
  },
  slots: Object as SlotsType<{ default?: () => VNode[] }>,
  setup(props, { slots, expose }) {
    const el = ref<HTMLElement | null>(null)
    const config = inject(CONFIG_KEY, {})
    const source = shallowRef<BackdropSource | null>(null)
    const { saveData } = useLiquidGlassPreferences()
    provide(BACKDROP_KEY, { source })

    let snap: SnapshotSource | null = null
    let run = 0

    async function start(): Promise<void> {
      stop()
      // snapDOM, in a chunk that is only fetched here
      const loader = props.capture ?? config.capture ?? (() => import('../snapdom'))
      if (!el.value || !loader) return
      if (saveData.value && !props.ignoreSaveData) return
      // its own chunk: pages with only media backdrops never fetch it
      const mine = ++run
      const { SnapshotSource } = await import('../core/backdrop/snapshot')
      if (mine !== run || !el.value) return
      snap = new SnapshotSource(el.value, {
        loader,
        scale: props.captureScale,
        maxDpr: config.maxDpr,
        // 0x0D33 = MAX_TEXTURE_SIZE
        maxEdge: () => peekRenderer()?.gl?.getParameter(0x0d33) as number | undefined,
        observeMutations: props.observe,
        embedFonts: props.embedFonts,
        live: props.live,
        layers: props.layers,
      })
      source.value = snap
    }

    function stop(): void {
      run++
      source.value = null
      snap?.dispose()
      snap = null
    }

    onMounted(start)
    onBeforeUnmount(stop)
    watch(
      () => [
        props.capture,
        props.captureScale,
        props.observe,
        props.embedFonts,
        props.live,
        props.layers,
        props.ignoreSaveData,
        saveData.value,
      ],
      start,
    )

    const exposed: LiquidGlassBackdropExposed = {
      refresh: () => snap?.invalidate() ?? Promise.resolve(),
    }
    expose(exposed)

    return () => h(props.as, { ref: el, 'data-lg-backdrop': '' }, slots.default?.())
  },
})

/**
 * Marks a DOM subtree as the backdrop for the <LiquidGlass> elements inside it. The subtree
 * is rasterised once (and on resize / font load / image load / refresh()), not per frame;
 * scrolling only moves each lens within the captured texture. Elements that animate are captured
 * on their own and composited live, so scroll reveals, transitions and tweens show in the glass.
 */
export const LiquidGlassBackdrop = Backdrop as WithExposed<
  typeof Backdrop,
  LiquidGlassBackdropExposed
>
