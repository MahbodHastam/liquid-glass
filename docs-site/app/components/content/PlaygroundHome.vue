<script setup lang="ts">
import Playground from '../../../../playground/src/App.vue'

useSeoMeta({
  ogImageWidth: 1280,
  ogImageHeight: 640,
  ogImageType: 'image/png',
  ogImageAlt: "Liquid Glass: Snell's law in WebGL2 for Vue 3 and Nuxt",
})
</script>

<template>
  <Playground docs="/docs/getting-started/introduction" />
</template>
