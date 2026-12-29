import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_INTERACTIVE,
  Jelly,
  type ResolvedInteractive,
  resolveInteractive,
  rubber,
} from '../src/core/jelly'

describe('resolveInteractive', () => {
  it('is null when off and the defaults when on', () => {
    expect(resolveInteractive(false)).toBeNull()
    expect(resolveInteractive(undefined)).toBeNull()
    expect(resolveInteractive(true)).toEqual(DEFAULT_INTERACTIVE)
    expect(DEFAULT_INTERACTIVE).toEqual({ stretch: 0.2, bounce: 0.15, press: 0.35, glow: 0.3 })
  })

  it('fills in and clamps an object', () => {
    expect(resolveInteractive({ stretch: 9, bounce: -1, press: Number.NaN })).toEqual({
      ...DEFAULT_INTERACTIVE,
      stretch: 2,
      bounce: 0,
    })
  })
})

describe('rubber', () => {
  it('gives in less and less, and never past the maximum', () => {
    expect(rubber(0, 0, 10)).toEqual([0, 0])
    expect(rubber(5, 5, 0)).toEqual([0, 0])
    const [near] = rubber(10, 0, 10)
    const [far] = rubber(1000, 0, 10)
    expect(near).toBeGreaterThan(0)
    expect(far).toBeGreaterThan(near)
    expect(far).toBeLessThan(10)
  })
})

describe('Jelly', () => {
  let now = 0
  let frames: Array<{ translate: number[]; scale: number[] }> = []
  let made: Jelly[] = []

  beforeEach(() => {
    now = 0
    frames = []
    made = []
    vi.spyOn(performance, 'now').mockImplementation(() => now)
  })
  afterEach(() => {
    for (const j of made) j.destroy()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  /** An element of any size, that an app can move by changing `pos`. */
  function setup(w = 200, h = 60, options: Partial<ResolvedInteractive> = {}, parent?: Element) {
    const el = document.createElement('div')
    ;(parent ?? document.body).append(el)
    const pos = { x: 0, y: 0 }
    Object.defineProperties(el, { offsetWidth: { value: w }, offsetHeight: { value: h } })
    // what the browser reports includes what the jelly adds
    el.getBoundingClientRect = () => {
      const f = frames.at(-1)
      const [tx = 0, ty = 0] = jelly.active && f ? f.translate : []
      return { left: pos.x + tx, top: pos.y + ty, width: w, height: h } as DOMRect
    }
    const cancel = vi.fn()
    el.animate = vi.fn(() => ({
      pause() {},
      cancel,
      effect: {
        setKeyframes: (k: { translate: string[]; scale: string[] }) =>
          frames.push({
            translate: k.translate[0]!.split(' ').map(Number.parseFloat),
            scale: k.scale[0]!.split(' ').map(Number.parseFloat),
          }),
      },
    })) as never
    const allow = { value: true }
    const jelly = new Jelly(
      el,
      { ...DEFAULT_INTERACTIVE, ...options },
      () => allow.value,
      () => {},
    )
    made.push(jelly)
    return { el, jelly, pos, allow, cancel }
  }

  const fire = (target: EventTarget, type: string, x: number, y: number, buttons = 1) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        clientX: x,
        clientY: y,
        buttons,
        pointerId: 1,
        isPrimary: true,
        bubbles: true,
      }),
    )

  function run(jelly: Jelly, ms: number, bend = true) {
    for (const end = now + ms; now < end;) {
      now += 16
      if (!jelly.step(now, bend)) return
    }
  }

  it('grows while pressed, then comes to rest and lets go of the element', () => {
    const { el, jelly, cancel } = setup()
    fire(el, 'pointerdown', 100, 30)
    run(jelly, 600)
    expect(frames.at(-1)!.scale[0]).toBeGreaterThan(1)
    expect(jelly.glow).toBeCloseTo(DEFAULT_INTERACTIVE.glow, 1)
    fire(window, 'pointerup', 100, 30, 0)
    run(jelly, 3000)
    expect(jelly.active).toBe(false)
    expect(cancel).toHaveBeenCalledOnce()
    expect(el.getAttribute('style')).toBeNull()
  })

  it('stretches toward the finger', () => {
    const { el, jelly } = setup()
    fire(el, 'pointerdown', 100, 30)
    fire(window, 'pointermove', 300, 30)
    run(jelly, 600)
    expect(jelly.pull[0]).toBeGreaterThan(2)
    expect(jelly.pull[1]).toBeCloseTo(0)
    expect(jelly.pull[0]).toBeLessThan(jelly.bleed)
  })

  it('trails an element the app drags, and is not pulled once it stops', () => {
    const { el, jelly, pos } = setup(120, 120)
    fire(el, 'pointerdown', 60, 60)
    for (let i = 1; i <= 12; i++) {
      pos.x = i * 15
      fire(window, 'pointermove', 60 + pos.x, 60)
      run(jelly, 16)
    }
    expect(jelly.pull[0]).toBeLessThan(-1)
    run(jelly, 1500)
    expect(jelly.pull[0]).toBeCloseTo(0, 1)
  })

  it('stretches the element itself when the shader does not', () => {
    const { el, jelly } = setup(200, 60, { press: 0 })
    fire(el, 'pointerdown', 100, 30)
    fire(window, 'pointermove', 400, 30)
    run(jelly, 600, false)
    const [sx, sy] = frames.at(-1)!.scale
    expect(sx).toBeGreaterThan(1)
    expect(sy).toBeLessThan(1)
  })

  it.each([
    [24, 24],
    [320, 44],
    [900, 600],
  ])('stays within a few pixels at %i×%i', (w, h) => {
    const { el, jelly } = setup(w, h)
    fire(el, 'pointerdown', 5, 5)
    fire(window, 'pointermove', 2000, 2000)
    run(jelly, 1000)
    for (const f of frames) {
      expect(Math.abs(f.scale[0]! - 1) * w).toBeLessThan(12)
      expect(Math.abs(f.scale[1]! - 1) * h).toBeLessThan(12)
    }
  })

  it('answers a click from the keyboard, but not the one after a press', () => {
    const { el, jelly } = setup()
    el.dispatchEvent(new MouseEvent('click', { detail: 1 }))
    expect(jelly.active).toBe(false)
    el.dispatchEvent(new MouseEvent('click', { detail: 0 }))
    expect(jelly.active).toBe(true)
    run(jelly, 3000)
    expect(jelly.active).toBe(false)
  })

  it('lets go when the pointerup got lost', () => {
    const { el, jelly } = setup()
    fire(el, 'pointerdown', 100, 30)
    run(jelly, 200)
    fire(window, 'pointermove', 120, 30, 0)
    run(jelly, 3000)
    expect(jelly.active).toBe(false)
  })

  it('only moves the innermost of nested glass', () => {
    const outer = setup()
    const inner = setup(40, 40, {}, outer.el)
    fire(inner.el, 'pointerdown', 10, 10)
    expect(inner.jelly.active).toBe(true)
    expect(outer.jelly.active).toBe(false)
  })

  it('does nothing under reduced motion, also when that is turned on halfway', () => {
    const { el, jelly, allow } = setup()
    allow.value = false
    fire(el, 'pointerdown', 100, 30)
    expect(jelly.active).toBe(false)
    allow.value = true
    fire(el, 'pointerdown', 100, 30)
    run(jelly, 100)
    allow.value = false
    run(jelly, 16)
    expect(jelly.active).toBe(false)
  })
})
