import { expect, test } from '@playwright/test'

test('server HTML is the CSS fallback with real slot content', async ({ request }) => {
  const html = await (await request.get('/')).text()
  expect(html).toContain('data-lg-state="fallback"')
  expect(html).toContain('backdrop-filter:blur(8px)') // module `defaults.blur` reached SSR
  expect(html).toContain('<h1>Nuxt SSR</h1>')
  expect(html).not.toContain('<canvas')
})

test('hydrates with zero warnings and upgrades to WebGL', async ({ page }) => {
  const problems: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text())
  })
  page.on('pageerror', (e) => problems.push(e.message))
  await page.goto('/')
  await expect
    .poll(
      () =>
        page.$$eval('[data-lg-state]', (els) => els.map((e) => (e as HTMLElement).dataset.lgState)),
      { timeout: 15_000 },
    )
    .toEqual(['webgl', 'webgl'])
  await expect(page.getByTestId('headless')).toContainText('webgl true')
  await page.waitForTimeout(500)
  // Chrome's GPU-process perf notices come from the one-off DOM snapshot (see docs/perf.md),
  // not from Vue/Nuxt; everything else (hydration mismatches, errors) must be empty
  expect(problems.filter((p) => !/favicon|GL Driver Message/.test(p))).toEqual([])
})

test('the floating button can be dragged anywhere in the window and stays there', async ({
  page,
}) => {
  await page.goto('/')
  const button = page.getByTestId('floating')
  await expect(button).toHaveAttribute('data-lg-state', 'webgl', { timeout: 15_000 })
  const grab = async () => {
    const r = (await button.boundingBox())!
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
    await page.mouse.down()
  }
  const at = () => button.evaluate((el) => el.style.transform)
  const place = async () => {
    const r = (await button.boundingBox())!
    return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]
  }

  await grab()
  await page.mouse.move(300, 500, { steps: 5 })
  await page.mouse.up()
  await expect.poll(place).toEqual([300, 500])

  await page.mouse.wheel(0, 900)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(500)
  expect(await place()).toEqual([300, 500])

  // not out of the window
  await grab()
  await page.mouse.move(-400, -400, { steps: 5 })
  await page.mouse.up()
  await expect
    .poll(async () => {
      const r = (await button.boundingBox())!
      return Math.max(Math.abs(r.x), Math.abs(r.y))
    })
    .toBeLessThan(1)

  const before = await at()
  await button.press('ArrowRight')
  expect(await at()).not.toBe(before)
})
