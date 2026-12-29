<script setup lang="ts">
import type { InteractiveOptions } from '@mahbodhastam/liquid-glass'

type Feel = Required<InteractiveOptions>

const DEFAULTS: Feel = { stretch: 0.2, bounce: 0.15, press: 0.35, glow: 0.3 }
const PRESETS: Record<string, Feel> = {
  Default: DEFAULTS,
  Bouncy: { stretch: 0.7, bounce: 0.65, press: 0.7, glow: 0.4 },
  Extra: { stretch: 1.6, bounce: 0.9, press: 1.5, glow: 0.8 },
}
const SLIDERS: Array<{ key: keyof Feel; label: string; max: number }> = [
  { key: 'stretch', label: 'Stretch', max: 2 },
  { key: 'bounce', label: 'Bounce', max: 1 },
  { key: 'press', label: 'Press growth', max: 2 },
  { key: 'glow', label: 'Touch light', max: 1 },
]
const KEYS = SLIDERS.map((s) => s.key)

const feel = reactive<Feel>({ ...DEFAULTS })
const cssOnly = ref(false)
const ignoreMotion = ref(false)
const { reducedMotion } = useLiquidGlassPreferences()

const isPreset = (p: Feel) => KEYS.every((k) => p[k] === feel[k])
const code = computed(() => {
  const own = KEYS.filter((k) => feel[k] !== DEFAULTS[k]).map((k) => `${k}: ${feel[k]}`)
  return own.length
    ? `<LiquidGlass :interactive="{ ${own.join(', ')} }">`
    : '<LiquidGlass interactive>'
})

const glass = computed(() => ({
  interactive: feel,
  source: source.value,
  quality: cssOnly.value ? ('off' as const) : ('high' as const),
  reducedMotion: ignoreMotion.value ? ('ignore' as const) : ('auto' as const),
  blur: 1.5,
  refraction: 0.75,
  zoom: 1.08,
  aberration: 0.25,
  frost: 0.03,
  light: 0.45,
  edgeGlow: 0.35,
  edgeWidth: 0.2,
  tint: 'rgb(255 255 255 / 0.07)',
}))

// ---- backdrop: hard-edged waves, so that every bend of the glass shows
const stage = ref<HTMLElement | null>(null)
const art = ref<HTMLCanvasElement | null>(null)
const source = shallowRef<HTMLCanvasElement | null>(null)
const loose = ref<{ $el: HTMLElement; refresh: () => Promise<void> } | null>(null)

const BANDS = ['#c8174b', '#f0433f', '#ff7a45', '#ff9fb2', '#3b5bdb', '#2438a8']

function paint() {
  const el = art.value
  const box = stage.value
  const ctx = el?.getContext('2d')
  if (!el || !box || !ctx) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = box.clientWidth
  const h = box.clientHeight
  el.width = Math.round(w * dpr)
  el.height = Math.round(h * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = '#8f0d3a'
  ctx.fillRect(0, 0, w, h)
  BANDS.forEach((colour, i) => {
    const amp = h * 0.075
    ctx.fillStyle = colour
    ctx.beginPath()
    ctx.moveTo(0, h)
    for (let x = 0; x <= w + 6; x += 6) {
      const wave = Math.sin(x / (120 + i * 14) + i * 1.3) + Math.sin(x / 47 + i) * 0.16
      ctx.lineTo(x, h * (0.14 + i * 0.145) + wave * amp)
    }
    ctx.lineTo(w + 6, h)
    ctx.fill()
  })
  ctx.fillStyle = '#fff3ee'
  for (let y = 26; y < h; y += 44) {
    for (let x = 26; x < w; x += 44) {
      ctx.beginPath()
      ctx.arc(x, y, 2.4, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

// ---- the page moves this one itself, as an app would
const pos = reactive({ x: 0, y: 0 })
let from: { x: number; y: number } | null = null

function clampPos(x: number, y: number) {
  const el = loose.value?.$el
  const box = stage.value
  if (!el || !box) return
  pos.x = Math.min(box.clientWidth - el.offsetLeft - el.offsetWidth, Math.max(-el.offsetLeft, x))
  pos.y = Math.min(box.clientHeight - el.offsetTop - el.offsetHeight, Math.max(-el.offsetTop, y))
}
function onDown(e: PointerEvent) {
  from = { x: e.clientX - pos.x, y: e.clientY - pos.y }
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function onMove(e: PointerEvent) {
  if (from) clampPos(e.clientX - from.x, e.clientY - from.y)
}
function onUp() {
  from = null
}

let ro: ResizeObserver | undefined
onMounted(() => {
  paint()
  source.value = art.value
  ro = new ResizeObserver(() => {
    paint()
    clampPos(pos.x, pos.y)
    loose.value?.refresh()
  })
  ro.observe(stage.value!)
})
onBeforeUnmount(() => ro?.disconnect())
</script>

<template>
  <div class="demo not-prose">
    <div ref="stage" class="stage">
      <canvas ref="art" class="art" aria-hidden="true" />
      <LiquidGlass as="button" type="button" v-bind="glass" class="glass pill"
        >Press me</LiquidGlass
      >
      <div class="player">
        <LiquidGlass
          as="button"
          type="button"
          v-bind="glass"
          class="glass round"
          aria-label="Previous"
        >
          <svg viewBox="0 0 24 24"><path d="M12 5v14L2.500 12zM21.500 5v14L12 12z" /></svg>
        </LiquidGlass>
        <LiquidGlass
          as="button"
          type="button"
          v-bind="glass"
          class="glass round big"
          aria-label="Play"
        >
          <svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z" /></svg>
        </LiquidGlass>
        <LiquidGlass as="button" type="button" v-bind="glass" class="glass round" aria-label="Next">
          <svg viewBox="0 0 24 24"><path d="M12 5v14l9.500-7zM2.500 5v14L12 12z" /></svg>
        </LiquidGlass>
      </div>
      <LiquidGlass
        ref="loose"
        v-bind="glass"
        class="glass loose"
        :style="{ transform: `translate(${pos.x}px, ${pos.y}px)` }"
        @pointerdown="onDown"
        @pointermove="onMove"
        @pointerup="onUp"
        @pointercancel="onUp"
      >
        Drag me
      </LiquidGlass>
    </div>

    <div class="panel">
      <div class="row">
        <div class="presets" role="group" aria-label="Presets">
          <button
            v-for="(p, name) in PRESETS"
            :key="name"
            type="button"
            :aria-pressed="isPreset(p)"
            @click="Object.assign(feel, p)"
          >
            {{ name }}
          </button>
        </div>
        <label class="check"><input v-model="cssOnly" type="checkbox" /> CSS fallback</label>
      </div>
      <div class="sliders">
        <label v-for="s in SLIDERS" :key="s.key">
          <span>{{ s.label }} <output>{{ feel[s.key].toFixed(2) }}</output></span>
          <input v-model.number="feel[s.key]" type="range" min="0" :max="s.max" step="0.05" />
        </label>
      </div>
      <code>{{ code }}</code>
      <p v-if="reducedMotion && !ignoreMotion">
        Your system asks for reduced motion, so the glass stays still.
        <button type="button" class="link" @click="ignoreMotion = true">Play it here anyway</button>
      </p>
    </div>
  </div>
</template>

<style scoped>
.demo {
  container-type: inline-size;
  margin-block: 1.5rem;
  border: 1px solid var(--ui-border);
  border-radius: 1rem;
  overflow: hidden;
}
.stage {
  position: relative;
  height: 20rem;
  overflow: hidden;
  background: #8f0d3a;
  user-select: none;
  -webkit-user-select: none;
}
.art {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.glass {
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  font-weight: 600;
  text-shadow: 0 1px 6px rgb(90 6 32 / 0.6);
  cursor: pointer;
  touch-action: none;
  -webkit-tap-highlight-color: transparent;
}
.glass:focus-visible {
  outline: 3px solid white;
  outline-offset: 4px;
}
.glass svg {
  width: 45%;
  fill: currentColor;
}
.pill {
  position: absolute;
  left: 6%;
  top: 14%;
  padding: 1.1rem 3.2rem;
  border-radius: 999px;
}
.player {
  position: absolute;
  left: 6%;
  bottom: 14%;
  display: flex;
  align-items: center;
  gap: 1rem;
}
.round {
  width: 3.5rem;
  aspect-ratio: 1;
  border-radius: 50%;
}
.big {
  width: 5rem;
}
.loose {
  position: absolute;
  right: 8%;
  top: calc(50% - 5.5rem);
  width: 11rem;
  height: 11rem;
  border-radius: 3.25rem;
  cursor: grab;
}
.loose:active {
  cursor: grabbing;
}
.panel {
  display: grid;
  gap: 1rem;
  padding: 1rem;
  font-size: 0.9375rem;
}
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
.presets {
  display: flex;
  overflow: hidden;
  border: 1px solid var(--ui-border-accented);
  border-radius: 0.6rem;
}
.presets button {
  min-height: 2.5rem;
  padding-inline: 0.9rem;
  cursor: pointer;
}
.presets button[aria-pressed='true'] {
  background: var(--ui-text-highlighted);
  color: var(--ui-bg);
}
.check {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2.5rem;
}
input {
  accent-color: #e0245e;
}
.sliders {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.75rem 1.25rem;
}
.sliders span {
  display: flex;
  justify-content: space-between;
}
.sliders output {
  color: var(--ui-text-muted);
  font-variant-numeric: tabular-nums;
}
.sliders input {
  width: 100%;
  height: 2rem;
}
.panel code {
  color: var(--ui-text-muted);
  font-family: ui-monospace, monospace;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.link {
  text-decoration: underline;
  cursor: pointer;
}
@container (max-width: 34rem) {
  .sliders {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .loose {
    top: 5%;
    right: 5%;
    width: 7.5rem;
    height: 7.5rem;
    border-radius: 2.25rem;
  }
  .pill {
    padding-inline: 2rem;
  }
}
</style>
