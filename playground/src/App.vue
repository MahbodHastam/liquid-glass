<script setup lang="ts">
import type {
  GlassVariant,
  GlassVariantName,
  QualitySetting,
  ReducedMotionMode,
} from '@mahbodhastam/liquid-glass'
import {
  LiquidGlass,
  LiquidGlassBackdrop,
  useLiquidGlassPreferences,
} from '@mahbodhastam/liquid-glass'
import { DEFAULT_INTERACTIVE, SNAP_ATTR, peekRenderer } from '@mahbodhastam/liquid-glass/core'
import { variants } from '@mahbodhastam/liquid-glass/variants'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import './theme.css'

// also the home page of docs-site, where it is rendered on the server first
withDefaults(defineProps<{ docs?: string }>(), {
  docs: 'https://liquid-glass.bodbod.ir/docs/getting-started/introduction',
})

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
  patternSize: 28,
  patternAngle: 0,
  patternDepth: 0.6,
}
const params = reactive({ ...DEFAULTS })
const variant = ref<GlassVariantName>('clear')
const chosen = computed<GlassVariant>(() => variants[variant.value])
// the sliders are props, which win over what a variant sets, so they have to start from there
const restyle = () => Object.assign(params, DEFAULTS, chosen.value.defaults)
watch(variant, restyle)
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
    'Pattern',
    [
      ['patternSize', 4, 120, 1],
      ['patternAngle', -90, 90, 1],
      ['patternDepth', 0, 1, 0.01],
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
const feel = reactive({ ...DEFAULT_INTERACTIVE })
const feelSliders: Array<[keyof typeof feel, number]> = [
  ['stretch', 2],
  ['bounce', 1],
  ['press', 2],
  ['glow', 1],
]
const jelly = computed(() => interactive.value && { ...feel })
function reset() {
  restyle()
  Object.assign(feel, DEFAULT_INTERACTIVE)
}
const disabled = ref(false)
const prefs = useLiquidGlassPreferences()

const glass = computed(() => ({
  ...params,
  variant: variant.value,
  quality: quality.value,
  reducedMotion: reducedMotion.value,
  disabled: disabled.value,
}))

const pos = reactive({ x: 0, y: 0 })
const pane = ref<{ $el: HTMLElement } | null>(null)
let drag: { dx: number; dy: number } | null = null
// `mousedown.prevent` in the template: on a fast move the pane lags behind the pointer, and the
// browser would start to drag the picture or link that is under it by then
function down(e: PointerEvent) {
  drag = { dx: e.clientX - pos.x, dy: e.clientY - pos.y }
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function place(x: number, y: number) {
  const el = pane.value?.$el
  const box = el?.offsetParent as HTMLElement | null
  if (!el || !box) return
  const keep = (v: number, at: number, size: number, room: number) =>
    Math.min(room - size - at, Math.max(-at, v))
  pos.x = keep(x, el.offsetLeft, el.offsetWidth, box.clientWidth)
  pos.y = keep(y, el.offsetTop, el.offsetHeight, box.clientHeight)
}
function move(e: PointerEvent) {
  if (drag) place(e.clientX - drag.dx, e.clientY - drag.dy)
}
function up() {
  drag = null
}

// null until the browser has said how wide it is: CSS decides then
const open = ref<boolean | null>(null)

// The page changes width while the docked controls come and go. Its snapshot is of the old width until
// it has been taken again, so the pane refracts the picture itself in the meantime.
const rail = ref<HTMLElement | null>(null)
const button = ref<HTMLElement | null>(null)
const handle = ref<HTMLElement | null>(null)
const used = ref(false)

// On small screens they are a drawer at the bottom, which can be swiped away by its top.
const isDrawer = () => matchMedia('(max-width: 1199px)').matches
const pull = ref(0)
const pulling = ref(false)
let grab: { y: number; at: number; speed: number } | null = null
let pulled = false
// on the window: a fast swipe is off the header before the first move is reported
function follow(on: boolean) {
  const set = on ? addEventListener : removeEventListener
  set('pointermove', pullDrawer)
  set('pointerup', dropDrawer)
  set('pointercancel', dropDrawer)
}
function grabDrawer(e: PointerEvent) {
  if (!isDrawer() || (e.target as Element).closest('.quiet')) return
  grab = { y: e.clientY, at: e.timeStamp, speed: 0 }
  pulled = false
  follow(true)
}
function pullDrawer(e: PointerEvent) {
  if (!grab) return
  const y = Math.max(0, e.clientY - grab.y)
  if (!pulling.value) {
    if (y < 4) return // still a tap
    pulling.value = pulled = true
  }
  grab.speed = (y - pull.value) / Math.max(1, e.timeStamp - grab.at) // px per ms
  grab.at = e.timeStamp
  pull.value = y
}
function dropDrawer(e: PointerEvent) {
  if (!grab) return
  const flicked = grab.speed > 0.5 && e.timeStamp - grab.at < 100
  const away = e.type === 'pointerup' && (flicked || pull.value > rail.value!.offsetHeight / 3)
  grab = null
  follow(false)
  if (!pulling.value) return
  pulling.value = false
  pull.value = 0
  setTimeout(() => (pulled = false)) // after that click
  if (away) toggle()
}
function tapGrip() {
  // the handle stays under the pointer, so a swipe ends in a click on it too
  if (!pulled) toggle()
}
/** Bring the pane above the drawer, so that what the sliders do can be seen. */
async function showPane() {
  await nextTick()
  const r = pane.value!.$el.getBoundingClientRect()
  const room = innerHeight - rail.value!.offsetHeight
  if (r.top >= 0 && r.bottom <= room) return
  scrollBy({
    top: r.top - Math.max(16, (room - r.height) / 2),
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  })
}

const page = ref<{ refresh: () => Promise<void> } | null>(null)
const resizing = ref(false)
let run = 0
async function toggle() {
  const inside = rail.value?.contains(document.activeElement)
  used.value = true
  open.value = open.value === false
  if (!open.value && inside) (isDrawer() ? button : handle).value?.focus({ preventScroll: true })
  if (open.value && isDrawer()) showPane()
  if (!matchMedia('(min-width: 1200px) and (prefers-reduced-motion: no-preference)').matches) return
  const mine = ++run
  resizing.value = true
  await nextTick()
  // glass with a source of its own counts as page content: keep it out of the new snapshot
  pane.value?.$el.setAttribute(SNAP_ATTR, '')
  await new Promise((r) => setTimeout(r, 650)) // the transition below, and a little
  if (mine !== run) return
  await page.value?.refresh()
  if (mine === run) resizing.value = false
}

const webgl = ref(false)
const fps = ref(0)
const stats = ref('')
let timer: ReturnType<typeof setInterval>
let ro: ResizeObserver
onMounted(() => {
  ro = new ResizeObserver(() => place(pos.x, pos.y))
  ro.observe(hero.value!)
  open.value = matchMedia('(min-width: 1200px)').matches
  // setInterval, not rAF, so the overlay never adds frames of its own. That is also why the rate is
  // that of the glass: 0 while nothing changes. The better of two readings, as motion starts and ends
  // part way through one.
  let seen = 0
  let last = 0
  let at = performance.now()
  timer = setInterval(() => {
    const r = peekRenderer()
    const now = performance.now()
    const rate = Math.max(0, (((r?.stats.frames ?? 0) - seen) / (now - at)) * 1000)
    fps.value = rate && Math.round(Math.max(rate, last))
    last = rate
    seen = r?.stats.frames ?? 0
    at = now
    webgl.value = !!document.querySelector('[data-lg-state="webgl"]')
    stats.value = r
      ? `raf ${r.stats.rafRequests} · frames ${r.stats.frames} · draws ${r.stats.draws} · uploads ${r.stats.uploads} · blur passes ${r.stats.blurPasses} · taps/px ${r.stats.tapsPerPixel} · auto tier ${r.autoTier}`
      : 'no renderer'
  }, 250)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  ro.disconnect()
  follow(false)
})
</script>

<template>
  <div class="playground">
    <div class="desk" :class="{ closed: open === false, opened: open }">
      <div class="sheets">
        <LiquidGlassBackdrop ref="page" class="sheet" :capture-scale="1">
          <section class="hero" data-testid="hero">
            <img ref="hero" src="./shell.webp" alt="" class="shell" draggable="false" />
            <div class="copy">
              <p class="badge">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#42b883" d="M1 3h5l6 10.5L18 3h5L12 22z" />
                  <path fill="#35495e" d="M6 3h4l2 3.5L14 3h4l-6 10.5z" />
                </svg>
                <span>Built for <b>Vue and Nuxt</b></span>
              </p>
              <h1 class="headline">Liquid glass that really refracts</h1>
              <p class="lead">
                Vue and Nuxt components that bend whatever is behind them by Snell's law. One WebGL2
                shader, the same look in Chrome, Firefox and Safari, and no frames drawn while
                nothing moves.
              </p>
              <div class="cta">
                <button
                  type="button"
                  ref="button"
                  class="btn swap"
                  :class="{ used }"
                  :aria-expanded="open !== false"
                  aria-controls="controls"
                  @click="toggle"
                >
                  <span :class="{ off: open === false }"
                    ><svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M6 6l12 12M18 6 6 18" /></svg
                    >Hide controls</span
                  >
                  <span :class="{ off: open !== false }"
                    ><svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        d="M4 8h8m6 0h2M4 16h2m6 0h8M15 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6M9 13a3 3 0 1 0 0 6 3 3 0 0 0 0-6"
                      /></svg
                    >Show controls</span
                  >
                </button>
                <a class="btn ghost" :href="docs"
                  ><svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M12 7v13M12 7c-2-2-5-2.500-9-2.500V17.500c4 0 7 .5 9 2.500 2-2 5-2.500 9-2.500V4.500c-4 0-7 .5-9 2.500"
                    /></svg
                  >Documentation</a
                >
              </div>
            </div>

            <LiquidGlass
              ref="pane"
              v-bind="glass"
              :source="resizing ? hero : null"
              :interactive="jelly"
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
            </footer>
          </section>
        </LiquidGlassBackdrop>

        <!-- This one refracts the picture itself. Inside the backdrop it would be captured as part
             of the page and followed as a moving part. -->
        <div class="hero over">
          <button
            ref="handle"
            type="button"
            class="handle"
            :aria-expanded="open !== false"
            aria-controls="controls"
            :aria-label="open === false ? 'Show controls' : 'Hide controls'"
            :title="open === false ? 'Show controls' : 'Hide controls'"
            @click="toggle"
          >
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
          </button>
          <LiquidGlass
            v-bind="glass"
            :source="hero"
            :interactive="jelly"
            as="button"
            type="button"
            class="lens round"
            aria-label="Press me"
          >
            <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
          </LiquidGlass>
          <!-- Out here too: the backdrop captures the page again when text in it changes, so the
     counter would keep the glass busy just by counting. -->
          <div class="foot status">
            <div>
              <span>{{ webgl ? 'WebGL' : 'CSS fallback' }}</span>
              <i class="dot" :class="{ off: !webgl }" />
              <span
                v-if="webgl"
                class="fps"
                title="Frames of glass drawn per second. 0 while nothing changes."
                >{{ fps }} FPS</span
              >
            </div>
          </div>
        </div>
      </div>

      <aside
        :inert="open === false"
        id="controls"
        ref="rail"
        :style="{ translate: pull ? `0 ${pull}px` : undefined }"
        @keydown.esc="isDrawer() && toggle()"
        class="rail"
        :class="{ undecided: open === null, pulling }"
        aria-label="Controls"
      >
        <header @mousedown.prevent @pointerdown="grabDrawer">
          <button type="button" class="grip" aria-label="Close controls" @click="tapGrip" />
          <h2>Controls</h2>
          <button type="button" class="quiet" @click="reset">Reset</button>
        </header>
        <label class="line"
          ><span>variant</span>
          <select v-model="variant">
            <option v-for="(_, name) in variants" :key="name">{{ name }}</option>
          </select>
        </label>
        <fieldset
          v-for="[title, sliders] in groups"
          v-show="title !== 'Pattern' || chosen.surface"
          :key="title"
        >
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
              <option v-for="q in ['auto', 'high', 'medium', 'low', 'off']" :key="q">
                {{ q }}
              </option>
            </select>
          </label>
          <label class="line"
            ><span>reducedMotion</span>
            <select v-model="reducedMotion">
              <option v-for="q in ['auto', 'static', 'fallback', 'ignore']" :key="q">
                {{ q }}
              </option>
            </select>
          </label>
          <label class="line"
            ><span>interactive</span><input v-model="interactive" type="checkbox"
          /></label>
          <div class="feel" :class="{ off: !interactive }" :inert="!interactive">
            <div>
              <label v-for="[key, max] in feelSliders" :key="key">
                <span>{{ key }} <output>{{ feel[key] }}</output></span>
                <input v-model.number="feel[key]" type="range" min="0" :max="max" step="0.05" />
              </label>
            </div>
          </div>
          <label class="line"
            ><span>disabled (CSS fallback)</span><input v-model="disabled" type="checkbox"
          /></label>
        </fieldset>
        <p class="mono">
          OS prefs: reduce-motion {{ prefs.reducedMotion.value }} · reduce-transparency
          {{ prefs.reducedTransparency.value }} · contrast {{ prefs.moreContrast.value }} ·
          save-data
          {{ prefs.saveData.value }}
        </p>
        <p class="mono" data-testid="stats">
          {{ stats }}
        </p>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.desk {
  --ease: cubic-bezier(0.32, 0.72, 0, 1);
  max-width: 2000px;
  margin: 0 auto;
  padding: 32px;
}
.lens {
  position: absolute;
  color: #fff;
}
.over {
  position: absolute;
  z-index: 1;
  inset: 1px;
  height: auto;
  min-height: 0;
  padding: 0;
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
  width: clamp(170px, 14.6vw, 280px);
  aspect-ratio: 210 / 132;
  border-radius: clamp(32px, 2.6vw, 50px);
  display: grid;
  place-items: center;
  font-size: clamp(17px, 1.25vw, 23px);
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
  width: clamp(60px, 4.7vw, 90px);
  aspect-ratio: 1;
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
/* The labels leave and arrive on the side the controls do: the right, or the bottom on small screens.
   The new one sets off once the old one is nearly out. */
.swap {
  --away: translateX(calc(100% + 28px));
  display: inline-grid;
  overflow: hidden;
}
.swap span {
  grid-area: 1 / 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: inherit;
}
.swap .off {
  visibility: hidden;
  opacity: 0;
  transform: var(--away);
}
/* not before the first press, or it would play as the page loads */
.swap.used span {
  transition:
    transform 0.4s 0.16s var(--ease),
    opacity 0.25s 0.16s;
}
.swap.used .off {
  transition:
    transform 0.22s cubic-bezier(0.5, 0, 0.9, 0.5),
    opacity 0.1s 0.12s,
    visibility 0s 0.22s;
}
@media (max-width: 1199px) {
  .swap {
    --away: translateY(48px);
  }
}
.handle {
  display: none;
  position: absolute;
  top: -1px; /* level with the top of the controls */
  right: -17px; /* the gap, and the border of the sheet */
  width: 16px;
  height: 88px;
  padding: 0;
  place-items: center;
  border: 1px solid var(--line);
  border-left: 0;
  border-right-color: transparent; /* the controls have a border there */
  background: #0a0a0c;
  color: #c9c9d1;
  font-size: 14px;
  cursor: pointer;
  pointer-events: auto;
  transition:
    background-color 0.15s,
    border-color 0.3s,
    color 0.15s;
}
.closed .handle {
  border-right-color: var(--line);
}
/* easier to hit than the gap is wide */
.handle::after {
  content: '';
  position: absolute;
  inset: 0 -4px 0 -10px;
}
.handle:hover {
  background: #1c1c24;
  color: #fff;
}
.handle:focus-visible {
  outline-offset: -2px;
}
.handle .icon {
  transition: rotate 0.4s var(--ease);
}
.closed .handle .icon {
  rotate: 180deg;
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
.rail .feel {
  display: grid;
  grid-template-rows: 1fr;
  transition:
    grid-template-rows 0.4s var(--ease),
    opacity 0.3s,
    filter 0.4s;
}
.rail .feel.off {
  grid-template-rows: 0fr;
  opacity: 0;
  filter: blur(8px);
}
.rail .feel > div {
  min-height: 0;
  overflow: hidden;
  padding-left: 14px;
  border-left: 1px solid var(--line);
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
.rail {
  transition:
    background-color 0.3s,
    border-color 0.3s,
    backdrop-filter 0.3s,
    -webkit-backdrop-filter 0.3s,
    filter 0.55s var(--ease),
    opacity 0.45s 0.08s,
    transform 0.55s var(--ease),
    visibility 0.55s;
}
.closed .rail {
  visibility: hidden;
  opacity: 0;
  border-color: rgb(255 255 255 / 0.45);
  background-color: rgb(120 126 255 / 0.12);
  backdrop-filter: blur(18px) saturate(1.6);
  -webkit-backdrop-filter: blur(18px) saturate(1.6);
  filter: blur(14px);
  transform: translateY(40px) scale(0.97);
}
.grip {
  display: none;
}
@media (max-width: 1199px) {
  .desk .undecided {
    display: none;
  }
  .desk.closed {
    transition: padding-bottom 0.55s var(--ease);
  }
  .desk.opened {
    padding-bottom: calc(56svh + 12px);
  }
  .rail {
    --side: max(20px, env(safe-area-inset-left));
    inset: auto 0 0;
    max-width: 640px;
    max-height: 56svh;
    margin-inline: auto;
    padding: 0 var(--side) calc(20px + env(safe-area-inset-bottom));
    border-bottom: 0;
    border-radius: 24px 24px 0 0;
    box-shadow: 0 -16px 48px rgb(0 0 0 / 0.55);
    transition:
      background-color 0.3s,
      border-color 0.3s,
      backdrop-filter 0.3s,
      -webkit-backdrop-filter 0.3s,
      filter 0.45s,
      opacity 0.3s 0.2s,
      transform 0.5s var(--ease),
      translate 0.5s var(--ease),
      visibility 0.55s;
  }
  .closed .rail {
    transform: translateY(100%);
  }
  .rail.pulling {
    transition: none;
  }
  .rail header {
    position: sticky;
    z-index: 1;
    top: 0;
    margin-inline: calc(var(--side) * -1);
    padding: 26px var(--side) 8px;
    background: #0a0a0c;
    cursor: grab;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .closed .rail header {
    background: none;
  }
  .rail header .grip {
    display: block;
    position: absolute;
    top: 0;
    left: calc(50% - 44px);
    width: 88px;
    height: 28px;
    padding: 0;
  }
  .grip::before {
    content: '';
    position: absolute;
    inset: 10px 24px auto;
    height: 5px;
    border-radius: 9px;
    background: #55555f;
  }
  .rail label {
    padding-block: 6px;
  }
  .rail [type='range'] {
    height: 32px;
  }
}
@media (min-width: 1200px) {
  .desk {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 280px;
    column-gap: 16px;
    align-items: start;
    transition:
      grid-template-columns 0.55s var(--ease),
      column-gap 0.55s var(--ease);
  }
  .desk.closed {
    grid-template-columns: minmax(0, 1fr) 0px;
    column-gap: 0;
  }
  .handle {
    display: grid;
  }
  .cta .swap {
    display: none;
  }
  .cta .btn.ghost {
    border-color: transparent;
    background: #fff;
    color: #0a0a0c;
  }
  .cta .btn.ghost:hover {
    background: #d9dbe8;
  }
  /* always as wide, and held at the right: the page grows underneath it and nothing wraps */
  .rail {
    position: sticky;
    inset: 16px auto auto;
    justify-self: end;
    width: 280px;
    max-height: calc(100svh - 64px);
  }
  .closed .rail {
    transform: translateX(24px) scale(0.97);
  }
  /* not a share of the page, or the text would wrap differently on the way */
  .copy {
    width: min(28vw, 580px);
  }
}
@media (max-width: 860px) {
  .desk {
    padding: 12px;
  }
  .drag {
    top: auto;
    bottom: calc(var(--pic) * 0.56);
    left: max(16px, calc(73% - var(--pic) * 0.44));
  }
  .round {
    top: auto;
    bottom: calc(var(--pic) * 0.5);
    right: auto;
    left: min(calc(73% + var(--pic) * 0.13), calc(100% - 80px));
  }
}
@media (prefers-reduced-motion: reduce) {
  .desk,
  .rail,
  .rail .feel,
  .handle .icon,
  .swap.used span,
  .swap.used .off {
    transition: none;
  }
}
.status {
  left: auto;
}
.fps {
  justify-content: flex-end;
  min-width: 7ch;
  margin-left: -12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
</style>
