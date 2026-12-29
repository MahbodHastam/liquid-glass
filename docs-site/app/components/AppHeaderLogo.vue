<script setup lang="ts">
const appConfig = useAppConfig()
const { hasLogo, headerLightUrl, headerDarkUrl, contextMenuItems } = useLogoAssets()
</script>

<template>
  <UContextMenu v-if="hasLogo" :items="contextMenuItems">
    <span class="inline-flex items-center gap-2.5">
      <UColorModeImage
        :light="headerLightUrl"
        :dark="headerDarkUrl"
        :alt="appConfig.header?.logo?.alt || appConfig.header?.title"
        :class="['h-6 w-6 shrink-0 rounded-md', appConfig.header?.logo?.class]"
      />
      <span v-if="appConfig.header?.title" class="font-medium tracking-tight">
        {{ appConfig.header.title }}
      </span>
    </span>
  </UContextMenu>
  <span v-else>
    {{ appConfig.header?.title || '{appConfig.header.title}' }}
  </span>
</template>
