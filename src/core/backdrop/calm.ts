/** No scroll event for this long means the page has come to rest, in ms. Longer than between flings. */
const QUIET_MS = 300
/** Least time between urgent tasks during a scroll, in ms. */
const BREATHER_MS = 50

let scrolledAt = -Infinity
let listening = false

const scrolling = () => performance.now() - scrolledAt < QUIET_MS
export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Start watching for scrolling. Safe to call repeatedly; one passive listener serves the page. */
export function watchScroll(): void {
  if (listening) return
  listening = true
  addEventListener('scroll', () => (scrolledAt = performance.now()), {
    passive: true,
    capture: true,
  })
}

/** Resolves once the page is not being scrolled. */
export async function settled(): Promise<void> {
  while (scrolling()) await wait(QUIET_MS)
}

/**
 * Resolves when there is time for a task of about `cost` ms. At rest, any idle moment will do. While
 * the page scrolls, the task has to fit into what is left of a frame, so a slow device waits for the
 * scroll to end, unless the task is `urgent`. Those are spread out, so each costs one frame at most.
 */
export async function spareTime(cost: number, urgent: () => boolean): Promise<void> {
  for (;;) {
    const left =
      typeof requestIdleCallback === 'function'
        ? await new Promise<number>((r) =>
            requestIdleCallback((d) => r(d.timeRemaining()), { timeout: 200 }),
          )
        : await wait(16).then(() => 0)
    if (!scrolling() || left > cost) return
    await wait(BREATHER_MS)
    if (urgent()) return
  }
}
