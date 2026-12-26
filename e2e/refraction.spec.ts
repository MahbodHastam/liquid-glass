// Where does light go through the glass? The backdrop's colours are its coordinates (red = x,
// green = y), so every pixel of a lens tells which point of the backdrop is seen through it.
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

/** A lens of w × h px over the coordinates. Returns the point seen at each px of its middle row or column. */
async function trace(
  page: Page,
  w: number,
  h: number,
  radius: number,
  along: 'x' | 'y',
  refraction: number,
) {
  await page.goto('/')
  if (!(await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))))
    test.skip(true, 'no WebGL2 in this environment')
  return page.evaluate(
    async ({ w, h, radius, along, refraction }) => {
      const lg = (window as any).__lg
      const map = document.createElement('canvas')
      map.width = map.height = 256
      const px = new ImageData(256, 256)
      for (let i = 0; i < 65536; i++) px.data.set([i % 256, i >> 8, 0, 255], i * 4)
      map.getContext('2d')!.putImageData(px, 0, 0)
      map.style.cssText = 'position:fixed;left:0;top:0;width:256px;height:256px;z-index:99'
      const host = document.createElement('div')
      const [x, y] = [(256 - w) / 2, (256 - h) / 2]
      host.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:${w}px;height:${h}px;z-index:100`
      const canvas = document.createElement('canvas')
      canvas.style.cssText = 'width:100%;height:100%;display:block'
      host.append(canvas)
      document.body.append(map, host)
      const lens = lg.getRenderer().addLens({
        canvas,
        host,
        source: lg.acquireMediaSource(map),
        quality: 'high',
        params: lg.resolveParams({
          radius,
          refraction,
          blur: 0,
          zoom: 1,
          aberration: 0,
          frost: 0,
          light: 0,
          edgeGlow: 0,
        }),
      })
      while (!lens.ready) await new Promise(requestAnimationFrame)
      const copy = document.createElement('canvas')
      copy.width = canvas.width
      copy.height = canvas.height
      const ctx = copy.getContext('2d')!
      ctx.drawImage(canvas, 0, 0)
      const k = canvas.width / w
      const seen: number[] = []
      for (let i = 0; i < (along === 'x' ? w : h); i++) {
        const at = along === 'x' ? [i + 0.5, h / 2] : [w / 2, i + 0.5]
        const c = ctx.getImageData(Math.floor(at[0]! * k), Math.floor(at[1]! * k), 1, 1).data
        seen.push(along === 'x' ? c[0]! - x : c[1]! - y)
      }
      return seen
    },
    { w, h, radius, along, refraction },
  )
}

/** Distance a ray is bent, by Snell's law, `x` px from the outline of glass with half width R. */
function snell(x: number, R: number, refraction: number) {
  const depth = refraction * Math.min(R, 80)
  const height = (d: number) => depth * (1 + (1 - (1 - d / R) ** 2.5) ** (1 / 2.5))
  const slope = (height(x + 1e-4) - height(x - 1e-4)) / 2e-4
  const angle = Math.atan(slope)
  return Math.tan(angle - Math.asin(Math.sin(angle) / 1.5)) * height(x)
}

for (const [name, w, h, radius, along] of [
  ['a round lens', 200, 200, 100, 'x'],
  ['a wide bar, across', 240, 80, 14, 'y'],
  ['a wide bar, along', 240, 80, 14, 'x'],
] as const) {
  test(`light bends by Snell's law through ${name}`, async ({ page }) => {
    const seen = await trace(page, w, h, radius, along, 0.75)
    const R = Math.min(w, h) / 2
    const n = seen.length
    // the last few px at the rim change by more than a px per px
    for (let i = 4; i < n - 4; i++) {
      const p = i + 0.5
      const inward = p < n / 2 ? 1 : -1
      const x = Math.min(p, n - p)
      const bent = x < R ? snell(x, R, 0.75) : 0
      expect(Math.abs(seen[i]! - (p + inward * bent)), `at ${i} px`).toBeLessThan(2.5)
    }
  })
}

test('the whole lens bends light, and mirrors what is inside at the rim', async ({ page }) => {
  const seen = await trace(page, 200, 200, 100, 'x', 0.75)
  const bent = (i: number) => seen[i]! - i - 0.5
  expect(bent(50)).toBeGreaterThan(3) // half way to the middle
  expect(bent(150)).toBeLessThan(-3)
  expect(seen[3]!).toBeGreaterThan(seen[12]!) // reversed order: a mirror image
  expect(Math.min(...seen)).toBeGreaterThanOrEqual(0) // nothing from outside the lens
  expect(Math.max(...seen)).toBeLessThanOrEqual(200)
})

test('no refraction leaves the backdrop in place', async ({ page }) => {
  const seen = await trace(page, 200, 200, 40, 'x', 0)
  for (let i = 2; i < 198; i++) expect(Math.abs(seen[i]! - i - 0.5)).toBeLessThan(1.5)
})
