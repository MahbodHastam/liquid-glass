import type { SnapdomOptions, SnapdomPlugin } from '@zumer/snapdom'
import type { CaptureFn, LayerBox } from './core/backdrop/snapshot'
import { snapdom } from '@zumer/snapdom'
import { transformList } from './core/backdrop/matrix'

/** Capturing moving elements needs the clip window and geometry report of snapDOM 3. */
export const layers = Number.parseInt((snapdom as { version?: string }).version ?? '') >= 3

/**
 * snapDOM swaps an excluded node for a spacer in normal flow. That is right for nodes that take up
 * room, but it would push the page down for absolute and fixed ones, so those are dropped instead.
 */
function excluding(selector: string): Pick<SnapdomOptions, 'exclude' | 'excludeMode' | 'plugins'> {
  if (!layers) // snapDOM 2 only takes selectors
    return { exclude: selector, excludeMode: 'hide' }
  const outOfFlow = (el: Element) => /absolute|fixed/.test(getComputedStyle(el).position)
  return {
    exclude: el => el.matches(selector) && !outOfFlow(el),
    excludeMode: 'hide',
    plugins: [
      {
        name: 'liquid-glass-exclude',
        resolveNode: el => el instanceof Element && el.matches(selector)
          ? null
          : undefined,
      },
    ],
  }
}

/** Offset of the transformed box's corner from the untransformed one, leaving translation out. */
function transformedOrigin(cs: CSSStyleDeclaration, w: number, h: number): [number, number] {
  const list = transformList(cs)
  const m = list
    ? new DOMMatrix(list)
    : null
  if (!m?.is2D)
    return [0, 0]
  const [ox = 0, oy = 0] = cs.transformOrigin.split(' ').map(Number.parseFloat)
  const pts = [
    [-ox, -oy],
    [w - ox, -oy],
    [-ox, h - oy],
    [w - ox, h - oy],
  ] as const
  return [
    Math.min(...pts.map(([x, y]) => m.a * x + m.c * y)) + ox,
    Math.min(...pts.map(([x, y]) => m.b * x + m.d * y)) + oy,
  ]
}

/**
 * Captures an element as it looks at rest, whatever point of its animation it is at.
 *
 * snapDOM sizes a capture from the element's current, transformed box, which would crop anything
 * that is scaled down or turned, so this sets a clip window instead. It is set in a
 * hook because the element can move while snapDOM gets going.
 */
function atRest(el: HTMLElement, box: LayerBox): SnapdomPlugin {
  const cs = getComputedStyle(el)
  const w = el.offsetWidth
  const h = el.offsetHeight
  return {
    name: 'liquid-glass-at-rest',
    beforeClone(ctx) {
      const [zx, zy] = transformedOrigin(cs, w, h)
      // page coordinates, so undo the scale between layout size and bounding rect
      const r = el.getBoundingClientRect()
      const sx = r.width / w
      const sy = r.height / h
      ctx.clip = {
        x: r.left + scrollX + (box.x - zx) * sx,
        y: r.top + scrollY + (box.y - zy) * sy,
        width: box.width * sx,
        height: box.height * sy,
      }
    },
    afterClone({ clone }) {
      const s = clone?.style
      if (!s)
        return
      for (const p of [
        'transform',
        'translate',
        'rotate',
        'scale',
      ]) s.setProperty(p, 'none', 'important')
      s.setProperty('opacity', '1', 'important')
      s.setProperty('visibility', 'visible', 'important')
      s.setProperty('backface-visibility', 'visible', 'important')
      if (cs.filter.includes('blur(')) // blur-in reveals; other filters stay
        s.setProperty('filter', 'none', 'important')
    },
  }
}

/**
 * DOM capture backed by snapDOM. Import lazily so the library is only fetched when a
 * snapshot backdrop is actually used:
 *
 *   app.use(createLiquidGlass({ capture: () => import('@mahbodhastam/liquid-glass/snapdom') }))
 */
export const capture: CaptureFn = async (el, o) => {
  const base: SnapdomOptions = {
    scale: o.scale,
    dpr: 1,
    ...excluding(o.exclude),
    backgroundColor: o.backgroundColor,
    embedFonts: o.embedFonts,
    invalidate: true,
  }
  if (!o.layer)
    return snapdom.toCanvas(el, base)

  const shot = await snapdom(el, {
    ...base,
    outerShadows: true,
    plugins: [
      ...base.plugins ?? [],
      atRest(el, o.layer),
    ],
  })
  const canvas = await shot.toCanvas()
  const { meta } = shot
  if (!meta?.clip) // snapDOM 2 has no clip window: the canvas is the element's own box
    return canvas
  // where the window ended up, less the small margin snapDOM leaves around it
  return {
    canvas,
    box: {
      x: meta.clip.x - meta.contentX,
      y: meta.clip.y - meta.contentY,
      width: meta.vbW,
      height: meta.vbH,
    },
  }
}
