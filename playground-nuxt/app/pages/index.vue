<script setup lang="ts">
// imported, not a template src: in dev that would be a path outside what Nuxt serves
import shell from '../../../playground/src/shell.webp'
// Module fixture: exercised by e2e/nuxt.spec.ts (SSR fallback, hydration, WebGL upgrade).
// auto-imported by the module
const { reducedMotion } = useLiquidGlassPreferences()
const img = ref<HTMLImageElement | null>(null)
const glass = ref<HTMLElement | null>(null)
const { isWebGL } = useLiquidGlass(glass, () => ({ source: img.value, radius: 24 }))

// the floating button: fixed to the window, and kept inside it
const floating = ref<{ $el: HTMLElement } | null>(null)
const pos = reactive({ x: 0, y: 0 })
let from: { x: number; y: number } | null = null
function place(x: number, y: number) {
  const el = floating.value?.$el
  if (!el) return
  const keep = (v: number, at: number, size: number, room: number) =>
    Math.max(-at, Math.min(room - size - at, v))
  const { clientWidth, clientHeight } = document.documentElement
  pos.x = keep(x, el.offsetLeft, el.offsetWidth, clientWidth)
  pos.y = keep(y, el.offsetTop, el.offsetHeight, clientHeight)
}
// `mousedown.prevent` in the template: on a fast move the button lags behind the pointer, and the
// browser would start to drag the picture or link that is under it by then
function down(e: PointerEvent) {
  from = { x: e.clientX - pos.x, y: e.clientY - pos.y }
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (from) place(e.clientX - from.x, e.clientY - from.y)
}
function up() {
  from = null
}
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-24, 0],
  ArrowRight: [24, 0],
  ArrowUp: [0, -24],
  ArrowDown: [0, 24],
}
function key(e: KeyboardEvent) {
  const by = ARROWS[e.key]
  if (!by) return
  e.preventDefault()
  place(pos.x + by[0], pos.y + by[1])
}
const onResize = () => place(pos.x, pos.y)
onMounted(() => window.addEventListener('resize', onResize))
onBeforeUnmount(() => window.removeEventListener('resize', onResize))

useHead({
  title: 'Liquid Glass Nuxt playground',
  htmlAttrs: { lang: 'en' },
  link: [{ rel: 'icon', href: 'data:,' }],
})
</script>

<template>
  <!-- the whole window is the backdrop, so the button has something to refract wherever it goes -->
  <LiquidGlassBackdrop as="main" class="playground night" :capture-scale="1">
    <div class="sheets">
      <div class="sheet">
        <section class="hero">
          <img ref="img" :src="shell" alt="" class="shell" draggable="false" />
          <LiquidGlass
            :source="img"
            :radius="40"
            :blur="8"
            :light="0.45"
            tint="rgb(8 8 14 / 0.3)"
            class="card"
            data-testid="card"
          >
            <h1>Nuxt SSR</h1>
            <p>
              This pane arrived from the server as CSS glass, and the shader took over once the page
              loaded. The text is the same HTML throughout.
            </p>
            <p class="fact">reduced motion: {{ reducedMotion }}</p>
          </LiquidGlass>
          <div ref="glass" class="headless" data-testid="headless">
            <!-- in its own element: Vue would replace the glass canvas along with bare text -->
            <span>headless composable · webgl {{ isWebGL }}</span>
          </div>
          <footer class="foot">
            <a class="quiet" href="https://github.com/MahbodHastam/liquid-glass">GitHub</a>
            <div>
              <span>{{ isWebGL ? 'WebGL' : 'CSS fallback' }}</span>
              <i class="dot" :class="{ off: !isWebGL }" />
            </div>
          </footer>
        </section>

        <section class="surface">
          <h2>Page content</h2>
          <p>The button floats over the page and refracts it, captured once in the browser.</p>
          <ol class="rows">
            <li v-for="i in 12" :key="i">Line {{ i }} passes behind the glass</li>
          </ol>
        </section>
        <section class="surface paper">
          <h2>Paper</h2>
          <p>On a light page only the rim and the highlight give the glass away.</p>
        </section>
      </div>
    </div>

    <LiquidGlass
      ref="floating"
      as="button"
      type="button"
      interactive
      :blur="0"
      :refraction="0.8"
      :zoom="1.15"
      :aberration="0.3"
      :light="0.45"
      tint="rgb(8 8 14 / 0.45)"
      class="floating"
      data-testid="floating"
      :style="{ transform: `translate(${pos.x}px, ${pos.y}px)` }"
      @mousedown.prevent
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="up"
      @keydown="key"
    >
      Drag me
    </LiquidGlass>
  </LiquidGlassBackdrop>
</template>

<style>
body {
  margin: 0;
  background: #020205;
}
.playground.night {
  position: relative;
  padding: 72px 32px 32px;
  background:
    radial-gradient(2.2px 2.2px at 21% 40px, #e4e7f5, transparent),
    radial-gradient(1.8px 1.8px at 84% 32px, #9aa0bd, transparent),
    radial-gradient(1.6px 1.6px at 55% 14px, #9aa0bd, transparent),
    linear-gradient(var(--sky) 55%, #03051a);
}
.night .sheets {
  max-width: 1616px;
  margin: 0 auto;
}
.floating {
  position: fixed;
  z-index: 5;
  right: 13%;
  top: 30%;
  width: 176px;
  height: 76px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  color: #fff;
  font: inherit;
  font-size: 18px;
  text-shadow: 0 1px 8px rgb(0 0 0 / 0.6);
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.floating:active {
  cursor: grabbing;
}
.card {
  position: absolute;
  left: var(--edge);
  top: 50%;
  width: min(54%, 700px);
  padding: 40px 44px 36px;
  color: #fff;
  transform: translateY(-50%);
}
.card h1 {
  font-size: clamp(48px, 6vw, 88px);
  line-height: 1;
  letter-spacing: -0.035em;
}
.card p {
  margin-top: 18px;
  text-wrap: pretty;
}
.card .fact {
  color: #c4c4d0;
}
.headless {
  position: absolute;
  right: var(--edge);
  bottom: 88px;
  padding: 16px 24px;
  color: #fff;
  border-radius: 24px;
}
.rows {
  margin: 40px 0 0;
  padding: 0;
  list-style: none;
  font-size: clamp(30px, 5vw, 76px);
  line-height: 1.1;
  letter-spacing: -0.035em;
}
.rows li {
  padding: 0.22em 0;
  border-top: 1px solid var(--hair);
}
.rows li:nth-child(3n + 2) {
  color: #6d78ff;
}
@media (max-width: 860px) {
  .playground.night {
    padding: 60px 12px 12px;
  }
  .floating {
    top: 62%;
  }
  .hero {
    min-height: 860px;
  }
  .card {
    top: 32px;
    width: auto;
    right: var(--edge);
    padding: 28px;
    transform: none;
  }
}
</style>
