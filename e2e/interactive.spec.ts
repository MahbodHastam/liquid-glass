import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { captured } from './captured'

/** Computed, so with what the jelly adds. */
const placed = (page: Page) =>
  page.getByTestId('drag-lens').evaluate((el) => {
    const cs = getComputedStyle(el)
    return {
      translate: Number.parseFloat(cs.translate) || 0,
      scale: Number.parseFloat(cs.scale) || 1,
      style: el.getAttribute('style'),
      animations: el.getAnimations().filter((a) => a.playState === 'paused').length,
      canvas: el.querySelector('canvas')!.offsetWidth - el.clientWidth,
    }
  })

async function open(page: Page) {
  await page.goto('/')
  const lens = page.getByTestId('drag-lens')
  const webgl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))
  if (webgl) await expect(lens).toHaveAttribute('data-lg-state', 'webgl', { timeout: 15_000 })
  const box = (await lens.boundingBox())!
  return { webgl, x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

test('a press swells the glass, and it goes back to rest without a trace', async ({ page }) => {
  const { webgl, x, y } = await open(page)
  const before = await placed(page)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await expect.poll(async () => (await placed(page)).scale).toBeGreaterThan(1.005)
  // room for the outline to bulge into, only while it moves
  expect((await placed(page)).canvas > 0).toBe(webgl)
  await page.mouse.up()
  await expect.poll(() => placed(page)).toEqual(before)
  expect(before.canvas).toBe(0)

  const raf = () => page.evaluate(() => (window as any).__lg.peekRenderer().stats.rafRequests)
  if (webgl) await captured(page)
  const idle = await raf()
  await page.waitForTimeout(500)
  expect(await raf()).toBe(idle)
})

test("adds to the element's own translate, scale and transition", async ({ page }) => {
  const { x, y } = await open(page)
  await page.getByTestId('drag-lens').evaluate((el) => {
    el.style.translate = '20px 0px'
    el.style.scale = '1.2'
  })
  await page.getByTestId('drag-lens').evaluate((el) => {
    el.style.transition = 'all 2s'
  })
  const before = await placed(page)
  expect(before).toMatchObject({ translate: 20, scale: 1.2 })
  await page.mouse.move(x, y)
  await page.mouse.down()
  // well before a 2s transition would get anywhere
  await expect
    .poll(async () => (await placed(page)).scale, { timeout: 1000 })
    .toBeGreaterThan(1.206)
  expect((await placed(page)).style).toBe(before.style)
  await page.mouse.up()
  await expect.poll(() => placed(page)).toEqual(before)
})

test('glass that clips its overflow is stretched as a whole', async ({ page }) => {
  const { x, y } = await open(page)
  await page.getByTestId('drag-lens').evaluate((el) => (el.style.overflow = 'hidden'))
  await page.mouse.move(x, y)
  await page.mouse.down()
  await expect.poll(async () => (await placed(page)).scale).toBeGreaterThan(1.005)
  expect((await placed(page)).canvas).toBe(0)
})

test('reduced motion: a press moves nothing', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { x, y } = await open(page)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.waitForTimeout(200)
  expect(await placed(page)).toMatchObject({ scale: 1, animations: 0, canvas: 0 })
})
