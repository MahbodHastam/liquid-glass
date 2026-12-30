<script setup lang="ts">
// /?variants: every built-in variant at the sizes it is used at. A new one shows up by itself.
// &only=rain,water shows a few, &bg=light starts on another backdrop.
import type { GlassVariant } from '@mahbodhastam/liquid-glass'
import { LiquidGlass } from '@mahbodhastam/liquid-glass'
import { variants } from '@mahbodhastam/liquid-glass/variants'
import { nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, watch } from 'vue'

const query = new URLSearchParams(location.search)
const only = query.get('only')?.split(',')
const shown = (Object.values(variants) as GlassVariant[]).filter(
  (v) => !only || only.includes(v.name),
)

const backdrops = {
  colour: { fill: ['#14233c', '#c8553d', '#f2b25c', '#1f6f78'], text: '#fff', dots: '#f7e3c0' },
  light: { fill: ['#fff', '#f2f4f8', '#e8ecf5', '#fff'], text: '#14161c', dots: '#4a6cf7' },
  dark: { fill: ['#0a0a0c', '#13131a', '#101018', '#0a0a0c'], text: '#e8e8ee', dots: '#4a52ff' },
}
type Backdrop = keyof typeof backdrops
const backdrop = ref<Backdrop>((query.get('bg') as Backdrop) ?? 'colour')

const canvases = shallowReactive<Record<string, HTMLCanvasElement>>({})
function paint(el: HTMLCanvasElement) {
  const { fill, text, dots } = backdrops[backdrop.value]
  const w = el.clientWidth
  const h = el.clientHeight
  const dpr = Math.min(devicePixelRatio, 2)
  el.width = w * dpr
  el.height = h * dpr
  const c = el.getContext('2d')!
  c.scale(dpr, dpr)
  const g = c.createLinearGradient(0, 0, w, h)
  fill.forEach((f, i) => g.addColorStop(i / (fill.length - 1), f))
  c.fillStyle = g
  c.fillRect(0, 0, w, h)
  c.fillStyle = dots
  for (const [x, y, r] of [
    [0.12, 0.3, 46],
    [0.5, 0.2, 30],
    [0.72, 0.75, 64],
    [0.95, 0.25, 40],
  ] as const) {
    c.beginPath()
    c.arc(x * w, y * h, r, 0, 7)
    c.fill()
  }
  c.fillStyle = text
  c.font = '700 40px system-ui, sans-serif'
  for (let x = 24; x < w; x += 300) c.fillText('Liquid glass', x, h * 0.5)
  c.font = '15px system-ui, sans-serif'
  for (let y = h * 0.5 + 30; y < h; y += 22)
    c.fillText('The quick brown fox jumps over the lazy dog. '.repeat(6), 24, y)
}
const repaint = () => Object.values(canvases).forEach(paint)

onMounted(() => {
  repaint()
  addEventListener('resize', repaint)
})
onBeforeUnmount(() => removeEventListener('resize', repaint))

const lenses = ref<Array<{ refresh: () => Promise<void> }>>([])
watch(backdrop, async () => {
  repaint()
  await nextTick()
  for (const l of lenses.value) l.refresh()
})
</script>

<template>
  <main>
    <header>
      <h1>Variants</h1>
      <label v-for="(_, name) in backdrops" :key="name">
        <input v-model="backdrop" type="radio" :value="name" /> {{ name }}
      </label>
    </header>
    <section v-for="v in shown" :key="v.name">
      <h2>{{ v.name }}</h2>
      <div class="stage" :data-testid="`variant-${v.name}`">
        <canvas :ref="(el) => (canvases[v.name] = el as HTMLCanvasElement)" />
        <LiquidGlass
          v-for="size in ['pill', 'round', 'card', 'panel']"
          :key="size"
          ref="lenses"
          :variant="v"
          :source="canvases[v.name]"
          :class="size"
          quality="high"
          interactive
        />
      </div>
    </section>
  </main>
</template>

<style scoped>
main {
  max-width: 1240px;
  margin: 0 auto;
  padding: 24px;
  color: #e8e8ee;
  font-family: system-ui, sans-serif;
}
header {
  display: flex;
  align-items: baseline;
  gap: 16px;
}
h2 {
  margin: 20px 0 8px;
  font-size: 16px;
}
.stage {
  position: relative;
  display: grid;
  grid-template-columns: 130px 72px 240px minmax(0, 1fr);
  align-items: center;
  gap: 24px;
  height: 340px;
  padding: 0 24px;
  overflow: hidden;
  border-radius: 16px;
}
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.pill {
  height: 44px;
  border-radius: 22px;
}
.round {
  height: 72px;
  border-radius: 50%;
}
.card {
  height: 160px;
  border-radius: 28px;
}
.panel {
  height: 290px;
  border-radius: 32px;
}
@media (max-width: 800px) {
  .stage {
    grid-template-columns: 100px 64px minmax(0, 1fr);
  }
  .panel {
    display: none;
  }
}
</style>
