// Moving backdrops, on the playground's /?motion page. With `?plain` the lenses are clear panes, so
// what they draw must equal the page behind them: hide the lens canvases, take the same picture
// again, and compare. `?still` stops the page's own loops so that motion can be frozen part way.
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

// at 1x both pictures have the same resolution, so text can be compared too
test.use({ deviceScaleFactor: 1 })

function stats(page: Page) {
  return page.evaluate(() => ({
    ...(window as any).__lg.peekRenderer().stats,
  }))
}

async function open(page: Page, query: string) {
  await page.goto(`/?motion${query}`)
  if (!(await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))))
    test.skip(true, 'no WebGL2 in this environment')
  await expect(page.getByTestId('bar')).toHaveAttribute('data-lg-state', 'webgl', {
    timeout: 15_000,
  })
  await page.waitForTimeout(600) // rasters are made in idle time
}

/** Share of pixels, in percent, where the lens shows something else than the page behind it. */
async function mismatch(page: Page, lens = 'bar') {
  await page.waitForTimeout(250)
  const clip = (await page.getByTestId(lens).boundingBox())!
  const glass = await page.screenshot({ clip })
  const style = await page.addStyleTag({
    content: 'canvas[data-lg-canvas] { opacity: 0 !important }',
  })
  const behind = await page.screenshot({ clip })
  await style.evaluate((e) => (e as Element).remove())
  return page.evaluate(
    async (shots) => {
      const [a, b] = await Promise.all(
        shots.map(async (s) => {
          const img = new Image()
          img.src = `data:image/png;base64,${s}`
          await img.decode()
          const c = document.createElement('canvas')
          c.width = img.width
          c.height = img.height
          const ctx = c.getContext('2d')!
          ctx.drawImage(img, 0, 0)
          return ctx.getImageData(0, 0, c.width, c.height).data
        }),
      )
      let off = 0
      for (let i = 0; i < a!.length; i += 4) {
        if ([0, 1, 2].some((n) => Math.abs(a![i + n]! - b![i + n]!) > 48)) off++
      }
      return (off / (a!.length / 4)) * 100
    },
    [glass.toString('base64'), behind.toString('base64')],
  )
}

/** Antialiasing differs along edges. Anything missing or misplaced is well above this. */
const EDGES = 1.5

/** Bring a tile under the bar, replay its reveal and stop it part way. */
async function freezeReveal(page: Page, id: string, lens = 'bar') {
  await page.evaluate(
    ([id, lens]) => {
      const row = document
        .querySelector(`[data-testid="${id}"]`)!
        .closest('.row')!
        .getBoundingClientRect()
      const bar = document.querySelector(`[data-testid="${lens}"]`)!.getBoundingClientRect()
      window.scrollBy(0, row.top + row.height / 2 - (bar.top + bar.height / 2))
    },
    [id, lens] as const,
  )
  await page.waitForTimeout(1300)
  await page.evaluate(async (id) => {
    const el = document.querySelector(`[data-testid="${id}"]`)!.closest('[data-aos]') as HTMLElement
    el.style.transition = 'none'
    el.classList.remove('aos-animate')
    void el.offsetWidth
    el.style.transition = ''
    await new Promise((r) => setTimeout(r, 60))
    el.classList.add('aos-animate')
    void el.offsetWidth
    for (const a of el.getAnimations()) {
      a.pause()
      a.currentTime = 250
    }
  }, id)
}

const EFFECTS = [
  'fade-up',
  'zoom-in',
  'fade-right',
  'slide-left',
  'zoom-out-up',
  'flip-left',
  'flip-up',
]

test('glass shows AOS reveals half way through', async ({ page, browserName }) => {
  await open(page, '&plain&still')
  const { uploads } = await stats(page)
  for (const fx of EFFECTS) {
    // WebKit screenshots flatten CSS perspective, so there is nothing right to compare with
    if (browserName === 'webkit' && fx.startsWith('flip')) continue
    await freezeReveal(page, `aos-${fx}`)
    expect(await mismatch(page), fx).toBeLessThan(EDGES)
  }
  // the page itself was captured once, and never again for any of this
  expect((await stats(page)).uploads).toBe(uploads)
})

test('moving elements keep their place in the stack and their clipping', async ({ page }) => {
  await open(page, '&plain&still')
  for (const t of [0, 1700, 4200]) {
    await page.evaluate((t) => document.getAnimations().forEach((a) => (a.currentTime = t)), t)
    await page.evaluate(() => window.dispatchEvent(new Event('resize')))
    expect(await mismatch(page), `at ${t} ms`).toBeLessThan(EDGES)
  }
})

test('picks up elements that only start moving later', async ({ page }) => {
  await open(page, '&plain&still')
  // per-frame style writes, as tween libraries do
  await page.getByTestId('tween').evaluate((el) => {
    el.style.transform = 'translate(-120px, -40px) rotate(30deg)'
  })
  await page.waitForTimeout(1200)
  expect(await mismatch(page), 'found').toBeLessThan(EDGES)
  const { uploads } = await stats(page)
  await page.getByTestId('tween').evaluate((el) => {
    el.style.transform = 'translate(90px, -30px) rotate(70deg) scale(1.4)'
  })
  expect(await mismatch(page), 'moved again').toBeLessThan(EDGES)
  // from now on it is a layer, so moving it costs no capture
  expect((await stats(page)).uploads).toBe(uploads)
})

test('a layer is captured again when parts inside it start or stop moving', async ({ page }) => {
  await open(page, '&plain&still')
  // an intro: the wrapper is a layer for good, its content only until it has been revealed
  await page.evaluate(async () => {
    const bar = document.querySelector('[data-testid=bar]')!.getBoundingClientRect()
    const wrap = document.createElement('div')
    wrap.dataset.testid = 'intro'
    wrap.style.cssText = `position:absolute;z-index:3;left:${bar.left + 40}px;top:${bar.top + 20}px;width:240px;height:140px;will-change:transform`
    wrap.innerHTML =
      '<div style="width:100px;height:100px;background:#16a34a;opacity:0;transform:translateY(20px)"></div>'
    document.querySelector('.stage')!.append(wrap)
    const r = (window as any).__lg.peekRenderer()
    await [...r.sources.keys()].find((s) => s.live).invalidate()
  })
  await page.waitForTimeout(600)
  const part = page.getByTestId('intro').locator('div')
  await part.evaluate((el) => {
    el.style.opacity = el.style.transform = ''
  })
  expect(await mismatch(page), 'revealed').toBeLessThan(EDGES)

  // something else starts to move, which takes a new snapshot
  await page.getByTestId('waapi').evaluate((el) => {
    el.style.transform = 'translateX(10px)'
  })
  await page.waitForTimeout(1200)
  await expect(part).not.toHaveAttribute('data-lg-layer')
  expect(await mismatch(page), 'part of the wrapper').toBeLessThan(EDGES)

  await part.evaluate((el) => {
    el.style.transform = 'translateX(120px)'
  })
  await page.waitForTimeout(1200)
  await expect(part).toHaveAttribute('data-lg-layer')
  expect(await mismatch(page), 'on its own again').toBeLessThan(EDGES)
})

test('follows element.animate(), which has no DOM event of its own', async ({ page }) => {
  await open(page, '&plain&still')
  await page.evaluate(() =>
    document.addEventListener(
      'click',
      () => {
        const el = document.querySelector('[data-testid=tween]')!
        const a = el.animate(
          [{ transform: 'none' }, { transform: 'translate(-200px, -60px) scale(1.5)' }],
          { duration: 60_000, fill: 'both' },
        )
        a.currentTime = 30_000
        ;(window as any).__tween = a
      },
      { once: true },
    ),
  )
  await page.mouse.click(5, 700)
  await page.waitForTimeout(1200)
  await page.evaluate(() => (window as any).__tween.pause())
  expect(await mismatch(page)).toBeLessThan(EDGES)
})

test('an element first captured in the middle of fast motion is not shifted', async ({ page }) => {
  await open(page, '&plain&still')
  await page.getByTestId('tween').evaluate((el) => {
    el.innerHTML =
      '<i style="position:absolute;left:30px;top:20px;width:12px;height:12px;background:#0f0"></i>'
    ;(window as any).__spin = el.animate(
      [
        { transform: 'translate(-250px, -60px) scale(.5)' },
        { transform: 'translate(150px, -20px) scale(1.5) rotate(200deg)' },
      ],
      { duration: 500, iterations: Infinity, direction: 'alternate' },
    )
  })
  await page.mouse.click(5, 700)
  await page.waitForTimeout(1200)
  await page.evaluate(() => {
    const a = (window as any).__spin
    a.pause()
    a.currentTime = 300
  })
  await page.mouse.click(5, 700)
  expect(await mismatch(page)).toBeLessThan(EDGES)
})

test('a lens inside a moving element stays on its backdrop', async ({ page }) => {
  await open(page, '&plain&still')
  await page.getByTestId('bar').evaluate((e) => (e.style.display = 'none'))
  await page.evaluate(() => window.scrollTo(0, 1e6))
  await page.waitForTimeout(1500)
  await freezeReveal(page, 'moving-lens', 'moving-lens')
  // This tile is all stripes, and Safari draws them without antialiasing part way through a pixel.
  // That alone gives 3%; stripes that are 1 px off give more than 4%.
  expect(await mismatch(page, 'moving-lens')).toBeLessThan(3.5)
})

test('goes back to zero frames when motion ends', async ({ page }) => {
  await open(page, '&still')
  await page.evaluate(() => window.scrollBy(0, 900))
  await page.waitForTimeout(400)
  const during = await stats(page)
  await page.waitForTimeout(2200)
  const before = await stats(page)
  expect(before.draws).toBeGreaterThan(during.draws - 1)
  await page.waitForTimeout(1200)
  const after = await stats(page)
  expect(after.frames).toBe(before.frames)
  expect(after.draws).toBe(before.draws)
})

/** Scroll by `px` in each of `n` frames. Returns the texture taps per pixel of each: 4 is a smear. */
function scroll(page: Page, n: number, px: number) {
  return page.evaluate(
    async ([n, px]) => {
      const taps: number[] = []
      for (let i = 0; i < n!; i++) {
        window.scrollBy(0, px!)
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
        taps.push((window as any).__lg.peekRenderer().stats.tapsPerPixel)
      }
      return taps
    },
    [n, px],
  )
}

test('the backdrop is smeared while it scrolls past, and sharp again after', async ({ page }) => {
  await open(page, '&plain&still')
  const taps = await scroll(page, 20, 30)
  expect(taps.filter((t) => t === 4).length).toBeGreaterThan(15)
  await page.waitForTimeout(1500) // reveals end
  expect((await stats(page)).tapsPerPixel).toBeLessThan(4)
  const before = await stats(page)
  await page.waitForTimeout(500)
  expect((await stats(page)).draws).toBe(before.draws)
  expect(await mismatch(page)).toBeLessThan(EDGES)
})

test('no smear with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, '&plain&still')
  expect(await scroll(page, 20, 30)).not.toContain(4)
})

test('parts are captured in time during one long scroll', async ({ page }) => {
  await open(page, '&still')
  const missing = await page.evaluate(async () => {
    const r = (window as any).__lg.peekRenderer()
    const { live } = [...r.sources.keys()].find((s) => s.live)
    let missing = 0
    let seen = 0
    while (scrollY < document.documentElement.scrollHeight - innerHeight - 2) {
      window.scrollBy(0, 30)
      await new Promise(requestAnimationFrame)
      for (const l of live.layers) {
        const box = l.el.getBoundingClientRect()
        if (
          [...r.lenses].some(
            (x) => x.visible && box.bottom > x.rect?.top && box.top < x.rect?.bottom,
          )
        ) {
          seen++
          missing += +!(l.tex || l.canvas)
        }
      }
    }
    return missing / seen
  })
  expect(missing).toBeLessThan(0.05)
})

test('motion away from every lens is only checked now and then', async ({ page }) => {
  await open(page, '') // the page's loops are running
  const busy = await stats(page)
  await page.waitForTimeout(1000)
  const busyAfter = await stats(page)
  expect(busyAfter.draws - busy.draws).toBeGreaterThan(15)
  expect(busyAfter.uploads).toBe(busy.uploads)

  await page.evaluate(() => window.scrollTo(0, 2600)) // loops are now two screens up
  await page.waitForTimeout(2500)
  const before = await stats(page)
  await page.waitForTimeout(1000)
  const after = await stats(page)
  expect(after.frames - before.frames).toBeLessThan(14)
  expect(after.draws).toBe(before.draws)
})

test('moving parts come back after a lost context', async ({ page }) => {
  await open(page, '&plain&still')
  await page.evaluate(() => {
    const gl = (window as any).__lg.peekRenderer().gl
    ;(window as any).__ext = gl.getExtension('WEBGL_lose_context')
    ;(window as any).__ext.loseContext()
  })
  await expect(page.getByTestId('bar')).toHaveAttribute('data-lg-state', 'fallback')
  await page.evaluate(() => (window as any).__ext.restoreContext())
  await expect(page.getByTestId('bar')).toHaveAttribute('data-lg-state', 'webgl')
  await page.waitForTimeout(1000)
  expect(await mismatch(page)).toBeLessThan(EDGES)
})
