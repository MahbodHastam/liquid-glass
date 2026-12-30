import { clamp, num } from './params'

/** How interactive glass gives in to a finger. All optional; see DEFAULT_INTERACTIVE. */
export interface InteractiveOptions {
  /** How far it stretches toward a pull, and trails behind while it is dragged, 0–2. */
  stretch?: number
  /** How long it wobbles after letting go, 0–1. */
  bounce?: number
  /** How much it grows while pressed, 0–2. */
  press?: number
  /** Light under the finger, 0–1. WebGL only. */
  glow?: number
}

export type ResolvedInteractive = Required<InteractiveOptions>

export const DEFAULT_INTERACTIVE: Readonly<ResolvedInteractive> = Object.freeze({
  stretch: 0.2,
  bounce: 0.15,
  press: 0.35,
  glow: 0.3,
})

/** Fill in and clamp the options. Null when the glass is not interactive. */
export function resolveInteractive(
  v: boolean | InteractiveOptions | null | undefined,
): ResolvedInteractive | null {
  if (!v) return null
  const o = v === true ? {} : v
  const get = (k: keyof InteractiveOptions, max: number) =>
    clamp(num(o[k], DEFAULT_INTERACTIVE[k]), 0, max)
  return {
    stretch: get('stretch', 2),
    bounce: get('bounce', 1),
    press: get('press', 2),
    glow: get('glow', 1),
  }
}

type Vec = [number, number]

/** The longest pull at stretch 1, CSS px. */
const PULL_MAX = 38
/** A quick tap still gets this long to grow before it lets go, ms. */
const TAP_MS = 110
/** How far the content goes along with a pull. The far side stays, the near side goes all the way. */
const SHARE = 0.35

class Spring {
  x = 0
  v = 0

  step(target: number, omega: number, zeta: number, dt: number): void {
    this.v += (omega * omega * (target - this.x) - 2 * zeta * omega * this.v) * dt
    this.x += this.v * dt
  }
}

/** The resistance of an iOS scroll view past its end: it never goes further than `max`. */
export function rubber(x: number, y: number, max: number): Vec {
  const d = Math.hypot(x, y)
  const k = d && max ? (max * (1 - 1 / ((d * 0.55) / max + 1))) / d : 0
  return [x * k, y * k]
}

/** A press belongs to the innermost interactive glass. */
let taken: Event | undefined

/**
 * Makes one element behave like jelly: it swells when pressed, stretches toward a pull, trails when
 * it is dragged, and springs back.
 *
 * It works from the element's own size, whatever that is, and moves it with an additive animation of
 * `translate` and `scale`. So it adds to the element's own transforms and transitions, and never
 * writes to its style.
 */
export class Jelly {
  active = false
  /** The element clips what is outside it, so its outline can't bulge. */
  clipped = false
  /** Where the finger is, from the centre of the element, CSS px. */
  touch: Vec = [0, 0]

  private kx = new Spring()
  private ky = new Spring()
  private press = new Spring()
  /** Wider and flatter, or the opposite, CSS px. */
  private squish = new Spring()
  private light = new Spring()

  private down = false
  private downAt = 0
  private releaseAt = 0
  private finger: Vec = [0, 0]
  private grab: Vec = [0, 0]
  private base: Vec = [0, 0]
  private vel: Vec = [0, 0]
  /** What we add to the position of the element's centre. */
  private added: Vec = [0, 0]
  /** From the transform origin to the centre. */
  private origin: Vec = [0, 0]
  private last = 0
  private animation: Animation | undefined
  private listeners = new AbortController()
  private held: AbortController | undefined

  constructor(
    private readonly host: HTMLElement,
    public options: ResolvedInteractive,
    private readonly allowed: () => boolean,
    private readonly request: () => void,
  ) {
    const opts = { signal: this.listeners.signal, passive: true }
    host.addEventListener(
      'pointerdown',
      (e) => {
        if (e.isPrimary && !e.button) this.start(e, e.clientX, e.clientY, e.pointerId)
      },
      opts,
    )
    // Enter or Space on a button comes without a pointer, so it gives in its middle
    host.addEventListener(
      'click',
      (e) => {
        if (e.detail || this.down) return
        if (this.start(e, ...this.centre())) this.release()
      },
      opts,
    )
  }

  /** Stretch, CSS px. */
  get pull(): Vec {
    return [this.kx.x, this.ky.x]
  }

  get glow(): number {
    return this.light.x * this.options.glow
  }

  /** Room the outline needs around the element, CSS px. */
  get bleed(): number {
    return Math.ceil(this.options.stretch * 30 + 2)
  }

  private start(e: Event, x: number, y: number, id?: number): boolean {
    if (taken === e || !this.allowed()) return false
    taken = e
    const cs = getComputedStyle(this.host)
    const [ox, oy] = (cs.transformOrigin || '').split(' ').map(Number.parseFloat)
    const w = this.host.offsetWidth / 2
    const h = this.host.offsetHeight / 2
    this.origin = [w - num(ox, w), h - num(oy, h)]
    this.clipped = !/^(visible)?$/.test(cs.overflowX || '')
    this.finger = this.grab = [x, y]
    this.base = this.centre()
    this.vel = [0, 0]
    this.down = true
    this.releaseAt = 0
    this.downAt = performance.now()
    this.squish.v += 110 * this.options.press
    if (!this.active) this.last = 0
    this.active = true
    if (id !== undefined) this.hold(id)
    this.request()
    return true
  }

  /** Where the app has put the element, without what we add. */
  private centre(): Vec {
    const r = this.host.getBoundingClientRect()
    return [r.left + r.width / 2 - this.added[0], r.top + r.height / 2 - this.added[1]]
  }

  /** Follow the pointer, also outside the element. Not captured, that would redirect clicks. */
  private hold(id: number): void {
    this.held?.abort()
    this.held = new AbortController()
    for (const type of ['pointermove', 'pointerup', 'pointercancel'] as const) {
      window.addEventListener(
        type,
        (e) => {
          if (e.pointerId !== id) return
          // a context menu can swallow the pointerup
          if (type === 'pointermove' && e.buttons) {
            this.finger = [e.clientX, e.clientY]
            this.request()
          } else {
            this.release()
          }
        },
        { signal: this.held.signal, passive: true, capture: true },
      )
    }
  }

  private release(): void {
    this.held?.abort()
    this.releaseAt = Math.max(performance.now(), this.downAt + TAP_MS)
    this.request()
  }

  /**
   * Advance to `now` and move the element. With `bend` the shader draws the stretch, otherwise the
   * element itself is stretched. True while it is still moving.
   */
  step(now: number, bend: boolean): boolean {
    if (!this.active) return false
    if (!this.allowed()) return this.rest()
    const { host, options: o } = this
    const w = host.offsetWidth || 1
    const h = host.offsetHeight || 1
    const side = Math.min(w, h)
    const dt = clamp(this.last ? (now - this.last) / 1000 : 1 / 60, 0.001, 0.05)
    this.last = now

    if (this.releaseAt && performance.now() >= this.releaseAt) {
      this.down = false
      this.releaseAt = 0
      this.squish.v -= 130 * o.press
    }

    let pull: Vec = [0, 0]
    let moved: Vec = [0, 0]
    if (this.down) {
      const at = this.centre()
      moved = [at[0] - this.base[0], at[1] - this.base[1]]
      this.base = at
      // carried along by a drag, the grabbed point stays under the finger, so nothing is pulled
      this.grab = [this.grab[0] + moved[0], this.grab[1] + moved[1]]
      pull = [this.finger[0] - this.grab[0], this.finger[1] - this.grab[1]]
      this.touch = [this.finger[0] - at[0], this.finger[1] - at[1]]
    }
    const ease = 1 - Math.exp(-dt * 22)
    this.vel = this.vel.map((v, i) => v + (moved[i]! / dt - v) * ease) as Vec

    // jelly that is carried trails behind
    const [tx, ty] = rubber(
      pull[0] - this.vel[0] * 0.075,
      pull[1] - this.vel[1] * 0.075,
      o.stretch * clamp(side * 0.5, 16, PULL_MAX),
    )
    const target = this.down ? 1 : 0
    const loose = 1 - 0.86 * o.bounce
    const steps = Math.ceil(dt / 0.004)
    for (let i = 0; i < steps; i++) {
      const s = dt / steps
      const zeta = this.down ? Math.max(loose, 0.55) : loose
      this.kx.step(tx, this.down ? 27 : 21, zeta, s)
      this.ky.step(ty, this.down ? 27 : 21, zeta, s)
      this.press.step(target, this.down ? 24 : 20, loose, s)
      this.squish.step(0, 26, loose * 0.8, s)
      this.light.step(target, this.down ? 26 : 9, 1, s)
    }

    const px = [this.kx, this.ky, this.squish]
    if (
      !this.down &&
      Math.hypot(...this.vel) < 2 &&
      px.every((s) => Math.abs(s.x) < 0.08 && Math.abs(s.v) < 1.6) &&
      [this.press, this.light].every((s) => Math.abs(s.x) < 0.004 && Math.abs(s.v) < 0.08)
    )
      return this.rest()

    const [kx, ky] = this.pull
    const grow = this.press.x * o.press * clamp(side * 0.15, 6, 14)
    let gx = grow + this.squish.x
    let gy = grow - this.squish.x
    if (!bend) {
      gx += Math.abs(kx) - Math.abs(ky) * 0.3
      gy += Math.abs(ky) - Math.abs(kx) * 0.3
    }
    const share = bend ? SHARE : 0.5
    const move: Vec = [kx * share, ky * share]
    this.added = [move[0] + (this.origin[0] * gx) / w, move[1] + (this.origin[1] * gy) / h]
    if (!this.animation) {
      this.animation = host.animate?.(null, { duration: 1, fill: 'both', composite: 'add' })
      this.animation?.pause()
    }
    const translate = `${move[0]}px ${move[1]}px`
    const scale = `${1 + gx / w} ${1 + gy / h}`
    ;(this.animation?.effect as KeyframeEffect | undefined)?.setKeyframes({
      translate: [translate, translate],
      scale: [scale, scale],
    })
    return true
  }

  private rest(): false {
    for (const s of [this.kx, this.ky, this.press, this.squish, this.light]) s.x = s.v = 0
    this.held?.abort()
    this.active = this.down = false
    this.added = [0, 0]
    this.animation?.cancel()
    this.animation = undefined
    return false
  }

  destroy(): void {
    this.listeners.abort()
    this.rest()
  }
}
