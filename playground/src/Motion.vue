<script setup lang="ts">
import AOS from 'aos'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import 'aos/dist/aos.css'
import './theme.css'

// ?plain: lenses become clear panes, so the e2e suite can compare them with the page behind them
const plain = new URLSearchParams(location.search).has('plain')
const glass = plain
  ? {
      blur: 0,
      refraction: 0,
      zoom: 1,
      aberration: 0,
      frost: 0,
      light: 0,
      edgeGlow: 0,
      radius: 0,
    }
  : {
      blur: 4,
      refraction: 0.7,
      zoom: 1.05,
      aberration: 0.25,
      frost: 0.04,
      light: 0.35,
      edgeGlow: 0.35,
      tint: 'rgb(8 8 14 / 0.5)',
    }
// the tests compare pixels, so ?plain keeps its own bright colours
const NIGHT = ['#1a1fe0', '#26262e', '#6d78ff', '#ff5a1f', '#0b0b6a']
const night = (i: number) => NIGHT[i % NIGHT.length]
const paused = new URLSearchParams(location.search).has('still')
const live = !new URLSearchParams(location.search).has('nolive')

const effects = [
  'fade-up',
  'zoom-in',
  'flip-left',
  'fade-right',
  'slide-left',
  'zoom-out-up',
  'flip-up',
  'fade-down',
]

// a tween library: writes style.transform every frame
const tween = ref<HTMLElement | null>(null)
let raf = 0
function step(t: number) {
  if (tween.value)
    tween.value.style.transform = `translate(${Math.sin(t / 900) * 160}px, ${Math.cos(t / 700) * 24}px) rotate(${t / 40}deg)`
  raf = requestAnimationFrame(step)
}

// element.animate(): what Motion uses
const waapi = ref<HTMLElement | null>(null)
function play() {
  waapi.value?.animate(
    [
      { transform: 'translateX(0)' },
      { transform: 'translateX(260px) scale(1.3)' },
      { transform: 'translateX(0)' },
    ],
    { duration: 1600, easing: 'ease-in-out' },
  )
}

onMounted(() => {
  AOS.init({ duration: 900, once: false, offset: 60 })
  if (!paused) raf = requestAnimationFrame(step)
})
onBeforeUnmount(() => cancelAnimationFrame(raf))
</script>

<template>
  <LiquidGlassBackdrop
    :live="live"
    class="playground motion"
    :class="{ still: paused, dark: !plain }"
    :capture-scale="1"
  >
    <LiquidGlass v-bind="glass" class="bar" data-testid="bar">
      <span v-if="!plain">Everything behind this bar is moving</span>
    </LiquidGlass>

    <section class="stage">
      <div class="blob" data-testid="blob" />
      <div class="stage-text" data-testid="cover">
        <h1>Text over a moving blob</h1>
      </div>
      <div ref="tween" class="tween" data-testid="tween" />
      <div class="marquee">
        <div class="track">
          <span
            v-for="i in 12"
            :key="i"
            :style="{ background: plain ? `hsl(${i * 60} 80% 55%)` : night(i) }"
            >{{ i }}</span
          >
        </div>
      </div>
      <button ref="waapi" class="waapi" data-testid="waapi" @click="play">Animate me</button>
    </section>

    <section v-for="(fx, i) in effects" :key="fx" class="row">
      <div
        class="tile"
        :data-aos="fx"
        :data-testid="`aos-${fx}`"
        :style="{ background: plain ? `hsl(${i * 45} 80% 55%)` : night(i) }"
      >
        <h2>{{ fx }}</h2>
        <p>Revealed on scroll by AOS</p>
      </div>
    </section>

    <section class="row">
      <div class="reveal" data-aos="fade-up">
        <LiquidGlass v-bind="glass" class="inner" data-testid="moving-lens">
          <span v-if="!plain">A lens that moves itself</span>
        </LiquidGlass>
      </div>
    </section>
  </LiquidGlassBackdrop>
</template>

<style>
.motion {
  position: relative;
  background: #f8fafc;
  color: #0f172a;
  overflow: clip;
}
.bar {
  position: fixed;
  z-index: 20;
  left: 50%;
  top: 40vh;
  width: min(640px, calc(100vw - 32px));
  height: 180px;
  margin-left: calc(min(640px, 100vw - 32px) / -2);
  border-radius: 36px;
  display: grid;
  place-items: center;
  font-weight: 600;
}
.stage {
  position: relative;
  height: 100vh;
  min-height: 640px;
  isolation: isolate;
}
.blob {
  position: absolute;
  left: 35%;
  top: 38%;
  width: 260px;
  height: 260px;
  border-radius: 50%;
  background: #f43f5e;
  animation: drift 5s ease-in-out infinite alternate;
}
.stage-text {
  position: relative;
  z-index: 1;
  padding-top: 44vh;
  text-align: center;
}
.stage-text h1 {
  margin: 0;
  font-size: 56px;
}
.tween {
  position: absolute;
  z-index: 2;
  left: calc(50% - 40px);
  top: 52vh;
  width: 80px;
  height: 80px;
  background: #6366f1;
}
.marquee {
  position: absolute;
  left: calc(50% - 280px);
  top: 42vh;
  width: 560px;
  height: 40px;
  overflow: hidden;
}
.track {
  display: flex;
  width: 1200px;
  animation: slide 6s linear infinite;
}
.track span {
  flex: 0 0 100px;
  height: 40px;
}
.waapi {
  position: absolute;
  left: 24px;
  top: 24px;
}
.row {
  display: grid;
  place-items: center;
  min-height: 420px;
}
.tile {
  width: 420px;
  height: 260px;
  border-radius: 24px;
  padding: 24px;
  color: #fff;
  box-shadow: 0 12px 32px rgb(0 0 0 / 0.3);
}
.tile h2 {
  margin: 0;
  font-size: 44px;
}
.reveal {
  width: 480px;
  height: 280px;
  background: repeating-linear-gradient(45deg, #0ea5e9 0 24px, #facc15 24px 48px);
  display: grid;
  place-items: center;
}
.inner {
  width: 300px;
  height: 140px;
  border-radius: 28px;
  display: grid;
  place-items: center;
  font-weight: 700;
}
.dark {
  background: #08080a;
  color: #f4f4f6;
}
.dark .stage-text h1 {
  font-size: clamp(44px, 6vw, 84px);
  font-weight: 400;
  letter-spacing: -0.03em;
}
.dark .blob {
  background: radial-gradient(circle at 35% 25%, #dfe2ff, #1a1fe0 45%, #06063a);
}
.dark .tween {
  background: #e9e9f1;
}
.dark .waapi {
  min-height: 44px;
  padding: 0 18px;
  border: 0;
  border-radius: 999px;
  background: #fff;
  color: #0a0a0c;
  font: inherit;
  cursor: pointer;
}
.dark .tile {
  max-width: calc(100vw - 32px);
  border: 1px solid rgb(255 255 255 / 0.2);
  border-radius: 0;
  box-shadow: none;
}
.dark .tile h2 {
  font-weight: 400;
  letter-spacing: -0.03em;
}
.dark .bar,
.dark .inner {
  color: #fff;
  font-weight: 400;
  text-shadow: 0 1px 8px rgb(0 0 0 / 0.7);
}
.dark .reveal {
  max-width: calc(100vw - 32px);
  background: repeating-linear-gradient(45deg, #1a1fe0 0 24px, #d9dbe8 24px 48px);
}
.still .blob,
.still .track {
  animation-play-state: paused;
}
@keyframes drift {
  from {
    transform: translate(-220px, -40px) scale(0.7);
  }
  to {
    transform: translate(220px, 40px) scale(1.2);
  }
}
@keyframes slide {
  to {
    transform: translateX(-600px);
  }
}
</style>
