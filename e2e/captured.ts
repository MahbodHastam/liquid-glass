import type { Page } from '@playwright/test'

/**
 * Wait until every backdrop capture has finished and its last frame has been drawn. The glass shows
 * up after the first capture, but another one may be queued behind it. A capture requests frames, in
 * snapDOM as well, and on a slow machine it can take longer than any fixed wait.
 */
export async function captured(page: Page) {
  await page.waitForTimeout(500) // captures are debounced, so let them get queued
  await page.evaluate(async () => {
    const r = (window as any).__lg.peekRenderer()
    // resolves once nothing is queued any more
    await Promise.all([...r.sources.keys()].map((s: any) => s.invalidate()))
  })
  await page.waitForTimeout(300)
}
