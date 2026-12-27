import type { MotionLevel } from './backdrop/types'

/** Told about every element that may have moved. `a` is its animation, when there is one. */
export type TouchFn = (el: Element, a?: Animation) => MotionLevel

export interface MotionTracker {
  /** Touch everything that has an animation. Returns the highest level that is moving by itself. */
  poll: () => MotionLevel
  dispose: () => void
}

/**
 * Finds out what is moving on the page, without a loop of its own. DOM signals wake the
 * renderer; `poll()` then says whether anything it cares about is still running.
 *
 * - CSS transitions and animations: `transitionrun` / `animationstart`.
 * - Style writes per frame (GSAP, scroll libraries, Vue bindings) and class toggles (AOS): a
 *   MutationObserver on `style` and `class`.
 * - `element.animate()` has no DOM event. It is found by `poll()` in any frame, and pointer and
 *   click events wake a few frames so that hover and tap animations are seen.
 */
export function trackMotion(touch: TouchFn, wake: (level: MotionLevel) => void): MotionTracker {
  const highest = (levels: MotionLevel[]) => Math.max(0, ...levels) as MotionLevel
  const events = new AbortController()
  for (const type of ['transitionrun', 'animationstart', 'pointerover', 'click'])
    document.addEventListener(type, () => wake(2), {
      capture: true,
      passive: true,
      signal: events.signal,
    })

  const mo = new MutationObserver((records) =>
    wake(highest([...new Set(records.map((r) => r.target as Element))].map((el) => touch(el)))),
  )
  mo.observe(document, {
    subtree: true,
    attributeFilter: ['style', 'class'],
  })

  return {
    poll: () =>
      highest(
        (document.getAnimations?.() ?? []).map((a) => {
          const e = a.effect as KeyframeEffect | null
          if (a.playState === 'finished' || !e?.target || e.pseudoElement) return 0
          const level = touch(e.target, a)
          // Scroll-driven animations, and paused ones that a script scrubs, only move when something
          // else happens, and that already asks for frames.
          return a.playState === 'running' && a.timeline === document.timeline ? level : 0
        }),
      ),
    dispose() {
      events.abort()
      mo.disconnect()
    },
  }
}
