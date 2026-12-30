import type { CSSProperties, PropType, ShallowUnwrapRef, SlotsType, VNode } from 'vue'
import type { MediaElement } from '../core/backdrop/media'
import type { InteractiveOptions } from '../core/jelly'
import type { FallbackReason, ReducedMotionMode } from '../core/preferences'
import type { QualitySetting } from '../core/quality'
import type { GlassVariant, GlassVariantName } from '../core/variants'
import type { WithExposed } from './exposed'
import type { UseLiquidGlassReturn } from './useLiquidGlass'
import { computed, defineComponent, h, inject, ref, watch } from 'vue'
import { LENS_ATTR } from '../core/backdrop/attrs'
import { CONFIG_KEY, DEFAULT_REVEAL } from './context'
import { useLiquidGlass } from './useLiquidGlass'

const SOLID_REASONS = new Set<FallbackReason>(['reduced-transparency', 'contrast', 'forced-colors'])

export type LiquidGlassExposed = ShallowUnwrapRef<
  Pick<UseLiquidGlassReturn, 'refresh' | 'relayout' | 'isWebGL' | 'quality'>
>

const Glass = defineComponent({
  name: 'LiquidGlass',
  inheritAttrs: true,
  props: {
    /** Root tag. */
    as: { type: String, default: 'div' },
    /** Style of glass: the name of a built-in variant, or your own. */
    variant: { type: [String, Object] as PropType<GlassVariantName | GlassVariant> },
    /** Corner radius in px, or 'auto' to read computed border-radius (works with Tailwind rounded-*). */
    radius: {
      type: [Number, String] as PropType<number | 'auto'>,
    },
    /** Backdrop blur in px. */
    blur: { type: Number },
    /** Edge refraction, 0–1. */
    refraction: { type: Number },
    /** Magnification, >= 1. */
    zoom: { type: Number },
    /** Chromatic aberration, 0–1. 0 compiles out the extra texture taps. */
    aberration: { type: Number },
    /** Frost grain, 0–1. */
    frost: { type: Number },
    /** Specular highlight, 0–1. */
    light: { type: Number },
    /** Light direction in degrees. */
    lightAngle: { type: Number },
    /** Inner edge glow, 0–1. */
    edgeGlow: { type: Number },
    /** Edge glow width, 0–1. */
    edgeWidth: { type: Number },
    /** CSS colour mixed over the glass by its alpha. */
    tint: { type: String },
    /** 0–1. */
    opacity: { type: Number },
    /** Directional blur while the backdrop scrolls past, 0–1. */
    motionBlur: { type: Number },
    /** Size of one cell of the variant's pattern in px. */
    patternSize: { type: Number },
    /** Rotation of the pattern in degrees. */
    patternAngle: { type: Number },
    /** Depth of the pattern, 0–1. */
    patternDepth: { type: Number },
    /** Refract this <img>/<video>/<canvas> (template ref) instead of an enclosing <LiquidGlassBackdrop>. */
    source: { type: Object as PropType<MediaElement | null> },
    /**
     * Give in to presses and drags like jelly. Pass an object to tune it. Off under reduced motion.
     */
    interactive: {
      type: [Boolean, Object] as PropType<boolean | InteractiveOptions>,
      default: false,
    },
    /** How long the glass takes to fade in over the CSS fallback, ms. 0 turns it off. */
    reveal: { type: Number },
    quality: { type: String as PropType<QualitySetting> },
    reducedMotion: { type: String as PropType<ReducedMotionMode> },
    /** Force the CSS fallback. */
    disabled: { type: Boolean, default: false },
  },
  emits: {
    ready: () => true,
    fallback: (_reason: FallbackReason) => true,
    contextlost: () => true,
    contextrestored: () => true,
  },
  slots: Object as SlotsType<{ default?: () => VNode[] }>,
  setup(props, { emit, slots, expose }) {
    const el = ref<HTMLElement | null>(null)
    const options = computed(() => {
      const { as: _, ...rest } = props
      return rest
    })
    const { isWebGL, reason, quality, params, refresh, relayout } = useLiquidGlass(el, options)

    const config = inject(CONFIG_KEY, {})
    let wasReady = false
    watch(isWebGL, (v) => {
      // The CSS glass goes now. It is out of sight, unless one can see through the shader's.
      const { opacity } = params.value
      const { backdropFilter, background } = el.value?.style ?? {}
      if (v && opacity < 1)
        el.value?.animate?.(
          [{ backdropFilter, background }, {}],
          (props.reveal ?? config.reveal ?? DEFAULT_REVEAL) / 2,
        )
      if (v && !wasReady) {
        wasReady = true
        emit('ready')
      }
    })
    watch(reason, (r, prev) => {
      if (r === 'context-lost') emit('contextlost')
      else if (prev === 'context-lost') emit('contextrestored')
      if (r && r !== 'ssr') emit('fallback', r)
    })

    expose({ refresh, relayout, isWebGL, quality })

    const style = computed<CSSProperties>(() => {
      const p = params.value
      const s: CSSProperties = {}
      if (p.radius !== 'auto') s.borderRadius = `${p.radius}px`
      if (isWebGL.value) return s
      if (reason.value && SOLID_REASONS.has(reason.value)) {
        // opaque, high-contrast surface; never glass
        s.background = 'Canvas'
        s.color = 'CanvasText'
        s.border = '1px solid CanvasText'
        return s
      }
      const filter = `blur(${p.blur}px) saturate(1.4)`
      s.backdropFilter = filter
      s.WebkitBackdropFilter = filter
      s.background = p.tint !== 'transparent' ? p.tint : 'rgb(255 255 255 / 0.12)'
      return s
    })

    return () =>
      h(
        props.as,
        {
          ref: el,
          [LENS_ATTR]: '',
          'data-lg-state': isWebGL.value ? 'webgl' : 'fallback',
          style: style.value,
        },
        slots.default?.(),
      )
  },
})

/**
 * Liquid glass surface. Server-renders a CSS backdrop-filter fallback; after mount, upgrades
 * to WebGL refraction when supported and allowed by the user's preferences.
 */
export const LiquidGlass = Glass as WithExposed<typeof Glass, LiquidGlassExposed>
