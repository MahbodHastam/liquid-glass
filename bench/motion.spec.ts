// Moving-backdrop benchmark: `pnpm bench` (not part of the CI suite). Needs the playground preview
// on :4173. Reports the frame rate the page keeps, main-thread cost per frame, and long tasks, while
// (1) three loops run behind the glass and (2) the page scrolls through AOS reveals.
import { devices, expect, test } from '@playwright/test'

const setups = [
  {
    name: 'desktop',
    cpu: 1,
    use: {
      viewport: { width: 1280, height: 800 },
    },
  },
  { name: 'phone, 4x slower CPU', cpu: 4, use: devices['Pixel 7'] },
  { name: 'phone, 6x slower CPU', cpu: 6, use: devices['Pixel 7'] },
]

for (const { name, cpu, use } of setups) {
  test(`motion on ${name}`, async ({ browser, browserName }) => {
    test.skip(cpu > 1 && browserName !== 'chromium', 'CPU throttling is Chromium-only')
    // Firefox has no isMobile
    const { defaultBrowserType: _, ...options } = use as (typeof devices)[string]
    const context = await browser.newContext(options)
    const page = await context.newPage()
    if (cpu > 1)
      await (
        await context.newCDPSession(page)
      ).send('Emulation.setCPUThrottlingRate', { rate: cpu })
    await page.addInitScript(() => {
      ;(window as any).__long = []
      if (PerformanceObserver.supportedEntryTypes.includes('longtask'))
        new PerformanceObserver((l) =>
          (window as any).__long.push(...l.getEntries().map((e) => Math.round(e.duration))),
        ).observe({ type: 'longtask' })
    })
    await page.goto('http://localhost:4173/?motion')
    await expect(page.getByTestId('bar')).toHaveAttribute('data-lg-state', 'webgl', {
      timeout: 30_000,
    })
    await page.waitForTimeout(2500)

    const measure = (scroll: boolean) =>
      page.evaluate(async (scroll) => {
        const r = (window as any).__lg.peekRenderer()
        const long = (window as any).__long as number[]
        long.length = 0
        const s0 = { ...r.stats }
        const t0 = performance.now()
        let n = 0
        while (performance.now() - t0 < 4000) {
          await new Promise(requestAnimationFrame)
          n++
          if (scroll) window.scrollBy(0, 12)
        }
        const s = r.stats
        const secs = (performance.now() - t0) / 1000
        return [
          `${(n / secs).toFixed(0)} fps`,
          `${((s.draws - s0.draws) / secs).toFixed(0)} glass draws/s`,
          `${((s.cpuMs - s0.cpuMs) / (s.frames - s0.frames)).toFixed(2)} ms/frame`,
          `${s.uploads - s0.uploads} page captures`,
          `long tasks ${long.length ? long.join('/') : 'none'}`,
          `tier ${r.autoTier}`,
        ].join(' · ')
      }, scroll)

    const onLoad = await page.evaluate(() => (window as any).__long.join('/'))
    console.log(`${browserName} | ${name} | loops:  ${await measure(false)}`)
    console.log(`${browserName} | ${name} | scroll: ${await measure(true)}`)
    console.log(`${browserName} | ${name} | long tasks while loading: ${onLoad || 'none'}`)
    await context.close()
  })
}
