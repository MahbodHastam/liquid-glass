// Every built-in variant has to compile and to show. New ones are covered without a change here.
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { variants } from '../src/variants'

const patterned = Object.values(variants)
  .filter((v) => 'surface' in v)
  .map((v) => v.name)

async function open(page: Page) {
  await page.goto('/')
  if (!(await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))))
    test.skip(true, 'no WebGL2 in this environment')
  await page.evaluate(() => {
    const lg = (window as any).__lg
    const map = document.createElement('canvas')
    map.width = map.height = 256
    const px = new ImageData(256, 256)
    for (let i = 0; i < 65536; i++) px.data.set([i % 256, i >> 8, 0, 255], i * 4)
    map.getContext('2d')!.putImageData(px, 0, 0)
    map.style.cssText = 'position:fixed;left:0;top:0;z-index:99'
    document.body.append(map)
    /** Pixels of a 200 px lens over the coordinates, optionally smeared as while scrolling. */
    ;(window as any).shoot = async (variant: any, smear?: [number, number]) => {
      const host = document.createElement('div')
      host.style.cssText = 'position:fixed;left:28px;top:28px;width:200px;height:200px;z-index:100'
      const canvas = document.createElement('canvas')
      canvas.style.cssText = 'width:100%;height:100%;display:block'
      host.append(canvas)
      document.body.append(host)
      const v = await lg.loadVariant(variant)
      const lens = lg.getRenderer().addLens({
        canvas,
        host,
        variant: v,
        source: lg.acquireMediaSource(map),
        quality: 'high',
        params: lg.resolveParams(v.defaults, { radius: 30, blur: 0, frost: 0, aberration: 0 }),
      })
      while (!lens.ready) await new Promise(requestAnimationFrame)
      const { stats } = lg.getRenderer()
      if (smear) {
        const { draws } = stats
        while (stats.draws === draws || stats.tapsPerPixel !== 4) {
          lens.smear = smear
          lens.invalidate()
          await new Promise(requestAnimationFrame)
        }
      }
      const copy = document.createElement('canvas')
      copy.width = copy.height = 100
      const ctx = copy.getContext('2d')!
      ctx.drawImage(canvas, 0, 0, 100, 100)
      const used = lens.variant.name
      lens.destroy()
      host.remove()
      return { used, px: [...ctx.getImageData(0, 0, 100, 100).data] }
    }
  })
}
const shoot = (page: Page, variant: unknown, smear?: [number, number]) =>
  page.evaluate(([v, s]) => (window as any).shoot(v, s), [variant, smear] as const) as Promise<{
    used: string
    px: number[]
  }>
const difference = (a: number[], b: number[]) =>
  a.reduce((sum, v, i) => sum + Math.abs(v - b[i]!), 0) / a.length

test('every pattern compiles and bends the backdrop, also while it scrolls', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await open(page)
  const clear = await shoot(page, 'clear')
  const clearSmeared = await shoot(page, 'clear', [12, 0])
  expect(difference(clear.px, (await shoot(page, 'clear')).px)).toBe(0)
  for (const name of patterned) {
    const still = await shoot(page, name)
    expect(still.used, name).toBe(name)
    expect(difference(still.px, clear.px), name).toBeGreaterThan(0.5)
    const smeared = await shoot(page, name, [12, 0])
    expect(difference(smeared.px, clearSmeared.px), `${name}, scrolling`).toBeGreaterThan(0.5)
  }
  expect(errors).toEqual([])
})

test('a variant that does not compile becomes clear glass and leaves the others alone', async ({
  page,
}) => {
  await open(page)
  await expect.poll(() => page.locator('[data-lg-state="webgl"]').count()).toBe(2)
  const { used } = await shoot(page, { name: 'broken', surface: 'vec3 surface(vec2 p) { oops }' })
  expect(used).toBe('clear')
  expect(await page.locator('[data-lg-state="webgl"]').count()).toBe(2)
})

test('a new variant shows up in the gallery', async ({ page }) => {
  await page.goto('/?variants')
  await expect(page.locator('.stage')).toHaveCount(Object.keys(variants).length)
})
