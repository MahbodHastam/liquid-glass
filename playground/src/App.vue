<script setup lang="ts">
import type { QualitySetting, ReducedMotionMode } from '@mahbodhastam/liquid-glass'
import { useLiquidGlassPreferences } from '@mahbodhastam/liquid-glass'
import { peekRenderer } from '@mahbodhastam/liquid-glass/core'
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import './theme.css'

const hero = ref<HTMLImageElement | null>(null)
const DEFAULTS = {
  blur: 0,
  refraction: 0.8,
  zoom: 1.15,
  aberration: 0.3,
  frost: 0.03,
  opacity: 1,
  light: 0.45,
  lightAngle: -55,
  edgeGlow: 0.35,
  edgeWidth: 0.2,
  tint: 'rgb(255 255 255 / 0.05)',
}
const params = reactive({ ...DEFAULTS })
const groups: Array<[string, Array<[keyof typeof params, number, number, number]>]> = [
  [
    'Glass',
    [
      ['blur', 0, 40, 1],
      ['refraction', 0, 1, 0.01],
      ['zoom', 1, 2, 0.01],
      ['aberration', 0, 1, 0.01],
      ['frost', 0, 1, 0.01],
      ['opacity', 0, 1, 0.01],
    ],
  ],
  [
    'Light',
    [
      ['light', 0, 1, 0.01],
      ['lightAngle', -180, 180, 1],
      ['edgeGlow', 0, 1, 0.01],
      ['edgeWidth', 0, 1, 0.01],
    ],
  ],
]
const quality = ref<QualitySetting>('high')
const reducedMotion = ref<ReducedMotionMode>('auto')
const interactive = ref(true)
const disabled = ref(false)
const prefs = useLiquidGlassPreferences()

const glass = computed(() => ({
  ...params,
  quality: quality.value,
  reducedMotion: reducedMotion.value,
  disabled: disabled.value,
}))

// draggable lens, kept inside the hero
const pos = reactive({ x: 0, y: 0 })
let drag: { dx: number; dy: number } | null = null
// `mousedown.prevent` in the template: on a fast move the pane lags behind the pointer, and the
// browser would start to drag the picture or link that is under it by then
function down(e: PointerEvent) {
  drag = { dx: e.clientX - pos.x, dy: e.clientY - pos.y }
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (!drag) return
  const el = e.currentTarget as HTMLElement
  const box = el.offsetParent as HTMLElement
  const keep = (v: number, at: number, size: number, room: number) =>
    Math.min(room - size - at, Math.max(-at, v))
  pos.x = keep(e.clientX - drag.dx, el.offsetLeft, el.offsetWidth, box.clientWidth)
  pos.y = keep(e.clientY - drag.dy, el.offsetTop, el.offsetHeight, box.clientHeight)
}
function up() {
  drag = null
}

// controls are docked beside the page where there is room, and open over it where there isn't
const open = ref(matchMedia('(min-width: 1200px)').matches)

const webgl = ref(false)
const stats = ref('')
let timer: ReturnType<typeof setInterval>
onMounted(() => {
  // setInterval, not rAF, so the overlay never adds frames of its own
  timer = setInterval(() => {
    const r = peekRenderer()
    webgl.value = !!document.querySelector('[data-lg-state="webgl"]')
    stats.value = r
      ? `raf ${r.stats.rafRequests} · frames ${r.stats.frames} · draws ${r.stats.draws} · uploads ${r.stats.uploads} · blur passes ${r.stats.blurPasses} · taps/px ${r.stats.tapsPerPixel} · auto tier ${r.autoTier}`
      : 'no renderer'
  }, 250)
})
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <div class="desk" :class="{ docked: open }">
    <main class="sheets">
      <LiquidGlassBackdrop class="sheet" :capture-scale="1">
        <section class="hero" data-testid="hero">
          <img ref="hero" src="/shell.webp" alt="" class="shell" />
          <div class="copy">
            <p class="badge">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#42b883" d="M1 3h5l6 10.5L18 3h5L12 22z" />
                <path fill="#35495e" d="M6 3h4l2 3.5L14 3h4l-6 10.5z" />
              </svg>
              <span>Built for <b>Vue and Nuxt</b></span>
            </p>
            <h1 class="headline">Glass that bends light</h1>
            <p class="lead">
              Drag the loose pane over the sculpture or across this text. Everything behind it is
              refracted by a shader, and everything inside it is still ordinary HTML.
            </p>
            <div class="cta">
              <button
                type="button"
                class="btn"
                :aria-expanded="open"
                aria-controls="controls"
                @click="open = !open"
              >
                {{ open ? 'Hide controls' : 'Show controls' }}
              </button>
              <a class="quiet" href="/?motion">Moving page</a>
            </div>
          </div>

          <LiquidGlass
            v-bind="glass"
            :interactive="interactive"
            class="lens drag"
            data-testid="drag-lens"
            :style="{ transform: `translate(${pos.x}px, ${pos.y}px)` }"
            @mousedown.prevent
            @pointerdown="down"
            @pointermove="move"
            @pointerup="up"
            @pointercancel="up"
          >
            Drag me
          </LiquidGlass>

          <footer class="foot">
            <a class="quiet" href="https://github.com/MahbodHastam/liquid-glass">GitHub</a>
            <div>
              <span>{{ webgl ? 'WebGL' : 'CSS fallback' }}</span>
              <i class="dot" :class="{ off: !webgl }" />
            </div>
          </footer>
        </section>
      </LiquidGlassBackdrop>

      <!-- These refract the picture itself. Inside the backdrop they would be captured as part of
           the page and followed as moving parts. -->
      <div class="hero over">
        <LiquidGlass
          v-bind="glass"
          :source="hero"
          :interactive="interactive"
          as="button"
          type="button"
          class="lens round"
          aria-label="Press me"
        >
          <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
        </LiquidGlass>
        <LiquidGlass v-bind="glass" :source="hero" class="lens card" :radius="28">
          <h2>Content stays real DOM</h2>
          <p>
            Select it, tab to
            <a href="https://github.com/MahbodHastam/liquid-glass#readme">this link</a>, read it
            aloud.
          </p>
        </LiquidGlass>
      </div>
    </main>

    <aside v-show="open" id="controls" class="rail" aria-label="Controls">
      <header>
        <h2>Controls</h2>
        <button type="button" class="quiet" @click="Object.assign(params, DEFAULTS)">Reset</button>
      </header>
      <fieldset v-for="[title, sliders] in groups" :key="title">
        <legend>{{ title }}</legend>
        <label v-for="[key, min, max, step] in sliders" :key="key">
          <span>{{ key }} <output>{{ params[key] }}</output></span>
          <input v-model.number="params[key]" type="range" :min="min" :max="max" :step="step" />
        </label>
        <label v-if="title === 'Light'"><span>tint</span><input v-model="params.tint" /></label>
      </fieldset>
      <fieldset>
        <legend>Behaviour</legend>
        <label class="line"
          ><span>quality</span>
          <select v-model="quality">
            <option v-for="q in ['auto', 'high', 'medium', 'low', 'off']" :key="q">{{ q }}</option>
          </select>
        </label>
        <label class="line"
          ><span>reducedMotion</span>
          <select v-model="reducedMotion">
            <option v-for="q in ['auto', 'static', 'fallback', 'ignore']" :key="q">{{ q }}</option>
          </select>
        </label>
        <label class="line"
          ><span>interactive</span><input v-model="interactive" type="checkbox"
        /></label>
        <label class="line"
          ><span>disabled (CSS fallback)</span><input v-model="disabled" type="checkbox"
        /></label>
      </fieldset>
      <p class="mono">
        OS prefs: reduce-motion {{ prefs.reducedMotion.value }} · reduce-transparency
        {{ prefs.reducedTransparency.value }} · contrast {{ prefs.moreContrast.value }} · save-data
        {{ prefs.saveData.value }}
      </p>
      <p class="mono" data-testid="stats">
        {{ stats }}
      </p>
    </aside>
  </div>
</template>

<style>
.desk {
  max-width: 1680px;
  margin: 0 auto;
  padding: 72px 32px 32px;
}
.lens {
  position: absolute;
  color: #fff;
}
.over {
  position: absolute;
  z-index: 1;
  inset: 1px 1px auto;
  overflow: visible;
  pointer-events: none;
}
.over .lens {
  pointer-events: auto;
}
.drag {
  z-index: 3;
  left: 47%;
  top: 23%;
  width: 210px;
  height: 132px;
  border-radius: 38px;
  display: grid;
  place-items: center;
  font-size: 18px;
  text-shadow: 0 1px 8px rgb(0 0 0 / 0.5);
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.drag:active {
  cursor: grabbing;
}
.round {
  right: 11%;
  top: 27%;
  width: 68px;
  height: 68px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: none;
  cursor: pointer;
}
.round svg {
  width: 26px;
  fill: none;
  stroke: #fff;
  stroke-width: 2;
}
.card {
  right: var(--edge);
  bottom: 88px;
  width: min(330px, 82%);
  padding: 20px 24px;
  text-shadow: 0 1px 8px rgb(0 0 0 / 0.6);
}
.card h2 {
  font-size: 20px;
}
.card p {
  margin-top: 4px;
  color: #dcdce6;
}
.card a {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.rail {
  position: fixed;
  z-index: 10;
  inset: auto 12px 12px;
  max-height: 46svh;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 18px 20px;
  border: 1px solid var(--line);
  background: #0a0a0c;
  font-size: 14px;
  scrollbar-width: thin;
  scrollbar-color: #3a3a46 transparent;
}
.rail header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}
.rail h2 {
  font-size: 20px;
}
.rail header button {
  padding: 6px 0 6px 12px;
  border: 0;
  background: none;
  font: inherit;
  cursor: pointer;
}
.rail fieldset {
  margin: 14px 0 0;
  padding: 12px 0 0;
  border: 0;
  border-top: 1px solid var(--hair);
}
.rail legend {
  float: left;
  width: 100%;
  margin-bottom: 6px;
  padding: 0;
  color: var(--muted);
}
.rail label {
  clear: both;
  display: block;
  padding: 3px 0;
}
.rail label span {
  display: flex;
  justify-content: space-between;
}
.rail output {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.rail .line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 36px;
}
.rail input:not([type]),
.rail select {
  padding: 6px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #121217;
  color: inherit;
  font: inherit;
}
.rail input:not([type]) {
  width: 100%;
  margin-top: 4px;
}
.rail [type='checkbox'] {
  width: 18px;
  height: 18px;
  accent-color: #4a52ff;
}
.rail [type='range'] {
  appearance: none;
  display: block;
  width: 100%;
  height: 22px;
  margin: 0;
  background: linear-gradient(#34343f 0 0) center / 100% 2px no-repeat;
  cursor: pointer;
}
.rail [type='range']::-webkit-slider-thumb {
  appearance: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 0 12px 1px rgb(40 48 255 / 0.7);
}
.rail [type='range']::-moz-range-thumb {
  width: 16px;
  height: 16px;
  border: 0;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 0 12px 1px rgb(40 48 255 / 0.7);
}
.mono {
  margin-top: 14px;
  color: var(--muted);
  font:
    12px/1.5 ui-monospace,
    monospace;
}
@media (min-width: 1200px) {
  .docked {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 280px;
    gap: 16px;
    align-items: start;
  }
  .rail {
    position: sticky;
    inset: 16px auto auto;
    max-height: calc(100svh - 104px);
  }
}
@media (max-width: 860px) {
  .desk {
    padding: 60px 12px 12px;
  }
  .drag {
    left: 8%;
    top: 510px;
    width: 170px;
    height: 110px;
  }
  .round {
    right: 10%;
    top: 560px;
  }
}
</style>
