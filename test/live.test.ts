import { afterEach, describe, expect, it, vi } from 'vitest'
import { clipMatrix, movesTarget, paintOrder, shadowReach } from '../src/core/backdrop/live'
import { place, transformList } from '../src/core/backdrop/matrix'
import { trackMotion } from '../src/core/motion'

const flat = {
  m11: 1,
  m12: 0,
  m14: 0,
  m21: 0,
  m22: 1,
  m24: 0,
  m41: 0,
  m42: 0,
  m44: 1,
  is2D: true,
}

/** Where a point of the element lands on the page. */
function project(m: readonly number[], x: number, y: number) {
  const w = m[6]! * x + m[7]! * y + m[8]!
  return [(m[0]! * x + m[1]! * y + m[2]!) / w, (m[3]! * x + m[4]! * y + m[5]!) / w].map(
    (v) => Math.round(v * 100) / 100 + 0,
  )
}

describe('transformList', () => {
  it('joins the individual properties and transform in CSS order', () => {
    expect(
      transformList({ rotate: '45deg', scale: '0.5', transform: 'matrix(1, 0, 0, 1, 0, 9)' }),
    ).toBe('rotate(45deg) scale(0.5) matrix(1, 0, 0, 1, 0, 9)')
    expect(transformList({ rotate: 'y 30deg', scale: '1 2 3', transform: 'none' })).toBe(
      'rotateY(30deg) scale3d(1,2,3)',
    )
    expect(transformList({ rotate: '1 1 0 30deg', scale: 'none', transform: 'none' })).toBe(
      'rotate3d(1,1,0,30deg)',
    )
  })
  it('is empty without a transform, or without support for the properties', () => {
    expect(transformList({ rotate: 'none', scale: 'none', transform: 'none' })).toBe('')
    expect(transformList({ transform: 'none' } as any)).toBe('')
  })
})

describe('place', () => {
  it('takes translation and scale from the bounding rect alone', () => {
    const { m } = place(100, 50, { x: 10, y: 20, width: 200, height: 25 }, null)!
    expect(project(m, 0, 0)).toEqual([10, 20])
    expect(project(m, 100, 50)).toEqual([210, 45])
  })
  it('fits a rotated box into its bounding rect', () => {
    // 90° clockwise: the top-left corner ends up top-right
    const t = {
      ...flat,
      m11: 0,
      m12: 1,
      m21: -1,
      m22: 0,
    }
    const { m, back } = place(100, 50, { x: 0, y: 0, width: 50, height: 100 }, t)!
    expect(project(m, 0, 0)).toEqual([50, 0])
    expect(project(m, 100, 0)).toEqual([50, 100])
    expect(project(m, 0, 50)).toEqual([0, 0])
    expect(back).toBe(false)
  })
  it('keeps perspective, so the far side is shorter', () => {
    // w grows with x: the right edge is further away
    const t = { ...flat, m14: 0.005, is2D: false }
    const { m } = place(100, 100, { x: 0, y: 0, width: 66, height: 100 }, t)!
    const [, topRight] = project(m, 100, 0)
    const [, bottomRight] = project(m, 100, 100)
    expect(bottomRight! - topRight!).toBeCloseTo(66.67, 1)
    expect(project(m, 0, 100)).toEqual([0, 100])
  })
  it('tells a 3D flip (backface) from a 2D mirror', () => {
    const rect = { x: 0, y: 0, width: 100, height: 100 }
    expect(place(100, 100, rect, { ...flat, m11: -1, is2D: false })!.back).toBe(true)
    expect(place(100, 100, rect, { ...flat, m11: -1 })!.back).toBe(false)
  })
  it('refuses what cannot be drawn', () => {
    const rect = { x: 0, y: 0, width: 100, height: 100 }
    expect(place(100, 100, { ...rect, width: 0 }, null)).toBeNull()
    expect(place(100, 100, rect, { ...flat, m11: 0, is2D: false })).toBeNull() // edge-on
    expect(place(100, 100, rect, { ...flat, m44: -1, is2D: false })).toBeNull() // behind the camera
  })
})

describe('clipMatrix', () => {
  it('maps the unit quad over the raster box to clip space', () => {
    // raster reaches 10px past a 100x100 box; region is 200x200 at 1 texel per px
    const { m } = place(
      100,
      100,
      {
        x: 50,
        y: 50,
        width: 100,
        height: 100,
      },
      null,
    )!
    const c = clipMatrix(
      m,
      {
        x: -10,
        y: -10,
        width: 120,
        height: 120,
      },
      2 / 200,
      2 / 200,
      -1,
      -1,
    )
    const at = (x: number, y: number) =>
      [c[0]! * x + c[3]! * y + c[6]!, c[1]! * x + c[4]! * y + c[7]!].map((v) => +v.toFixed(3))
    expect(at(0, 0)).toEqual([-0.6, -0.6]) // 40px
    expect(at(1, 1)).toEqual([0.6, 0.6]) // 160px
  })
})

describe('shadowReach', () => {
  it('covers offset, blur and spread of the furthest shadow', () => {
    expect(shadowReach('none')).toBe(0)
    expect(shadowReach('rgba(0, 0, 0, 0.3) 0px 12px 32px 0px')).toBe(44)
    expect(shadowReach('rgb(0, 0, 0) 0px 1px 2px 0px, rgba(0, 0, 0, 0.2) -8px 4px 6px 3px')).toBe(
      17,
    )
    expect(shadowReach('rgb(0, 0, 0) 0px 0px 500px 0px')).toBe(80)
  })
})

describe('movesTarget', () => {
  it('tells motion from repainting', () => {
    const transition = (transitionProperty: string) =>
      ({ transitionProperty }) as unknown as Animation
    expect(movesTarget(transition('transform'))).toBe(true)
    expect(movesTarget(transition('opacity'))).toBe(true)
    expect(movesTarget(transition('background-color'))).toBe(false)
    const keyframes = (...frames: object[]) =>
      ({
        effect: {
          getKeyframes: () => frames,
        },
      }) as unknown as Animation
    // every keyframe has `offset` and `composite`, which are not CSS properties
    expect(movesTarget(keyframes({ offset: 0, composite: 'auto', color: 'red' }))).toBe(false)
    expect(movesTarget(keyframes({ offset: 0 }, { offset: 1, translate: '10px' }))).toBe(true)
  })
})

describe('paintOrder', () => {
  afterEach(() => (document.body.innerHTML = ''))
  const order = (html: string) => {
    document.body.innerHTML = html
    return [...document.querySelectorAll('[id]')]
      .sort(paintOrder)
      .map((e) => e.id)
      .join('')
  }
  it('uses DOM order between equals, and parents before children', () => {
    expect(order('<p id="a"><b id="b"></b></p><p id="c"></p>')).toBe('abc')
  })
  it('puts positioned elements over flow content, and negative z-index under it', () => {
    expect(order('<p id="a" style="position:absolute"></p><p id="b"></p>')).toBe('ba')
    expect(order('<p id="a"></p><p id="b" style="position:absolute;z-index:-1"></p>')).toBe('ba')
  })
  it('judges nested elements by the outermost ancestor that stacks', () => {
    expect(
      order(
        '<div style="position:relative;z-index:1"><p id="a" style="position:absolute;z-index:99"></p></div><p id="b" style="position:absolute;z-index:2"></p>',
      ),
    ).toBe('ab')
  })
})

describe('trackMotion', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    delete (document as any).getAnimations
  })
  const animate = (a: object) => {
    ;(document as any).getAnimations = () => [
      {
        playState: 'running',
        timeline: document.timeline,
        effect: { target: document.body },
        ...a,
      },
    ]
  }

  it('reports the highest level among running animations', () => {
    const t = trackMotion(
      () => 1,
      () => {},
    )
    expect(t.poll()).toBe(0)
    animate({})
    expect(t.poll()).toBe(1)
    t.dispose()
  })
  it('measures scroll-driven and paused animations without keeping frames going', () => {
    const touch = vi.fn(() => 2 as const)
    const t = trackMotion(touch, () => {})
    animate({ timeline: {} })
    expect(t.poll()).toBe(0)
    animate({ playState: 'paused' })
    expect(t.poll()).toBe(0)
    expect(touch).toHaveBeenCalledTimes(2)
    animate({ playState: 'finished' })
    t.poll()
    expect(touch).toHaveBeenCalledTimes(2)
    t.dispose()
  })
  it('wakes on style writes and transitions, and not after dispose', async () => {
    const el = document.body.appendChild(document.createElement('div'))
    const wake = vi.fn()
    const t = trackMotion((e) => (e === el ? 2 : 0), wake)
    el.style.transform = 'translateX(1px)'
    await new Promise((r) => setTimeout(r))
    expect(wake).toHaveBeenLastCalledWith(2)
    wake.mockClear()
    el.dispatchEvent(new Event('transitionrun', { bubbles: true }))
    expect(wake).toHaveBeenCalledWith(2)
    t.dispose()
    wake.mockClear()
    el.dispatchEvent(new Event('transitionrun', { bubbles: true }))
    el.style.transform = ''
    await new Promise((r) => setTimeout(r))
    expect(wake).not.toHaveBeenCalled()
    el.remove()
  })
})
