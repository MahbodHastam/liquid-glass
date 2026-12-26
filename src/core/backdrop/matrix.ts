/** Computed `rotate` → a transform function: '45deg' | 'x 45deg' | '0 1 0 45deg'. */
function rotateFn(v: string): string {
  const p = v.split(' ')
  return p.length === 1
    ? `rotate(${v})`
    : p.length === 2
      ? `rotate${p[0]!.toUpperCase()}(${p[1]})`
      : `rotate3d(${p.join(',')})`
}

/**
 * The element's own transform as a CSS transform list: the individual `rotate`/`scale`
 * properties (Tailwind 4 uses them), then `transform`. `translate` is left out because callers
 * take position from getBoundingClientRect. Pure; '' when there is none.
 */
export function transformList(cs: Pick<CSSStyleDeclaration, 'rotate' | 'scale' | 'transform'>): string {
  const on = (v: string | undefined) => !!v && v !== 'none'
  return [
    on(cs.rotate) && rotateFn(cs.rotate),
    on(cs.scale) && `scale${cs.scale.split(' ').length > 2
      ? '3d'
      : ''}(${cs.scale.split(' ').join(',')})`,
    on(cs.transform) && cs.transform,
  ].filter(Boolean).join(' ')
}

/** The element's own transform about its transform-origin, or null when it has none. */
export function localMatrix(cs: CSSStyleDeclaration): DOMMatrix | null {
  const list = transformList(cs)
  if (!list)
    return null
  const [x = 0, y = 0] = cs.transformOrigin.split(' ').map(Number.parseFloat)
  return new DOMMatrix().translate(x, y).multiply(new DOMMatrix(list)).translate(-x, -y)
}

/** Homography as rows: X = m0·x + m1·y + m2, Y = m3·x + m4·y + m5, W = m6·x + m7·y + m8. */
export type Homography = [number, number, number, number, number, number, number, number, number]

export interface Placement {
  m: Homography
  /** The element is turned away from the viewer. */
  back: boolean
}

type MatrixLike = Pick<DOMMatrix, 'm11' | 'm12' | 'm14' | 'm21' | 'm22' | 'm24' | 'm41' | 'm42' | 'm44' | 'is2D'>

/**
 * Where a w×h box lands, given its transform and the bounding rect the browser reports for it.
 * The transform supplies the shape (rotation, skew, perspective); the rect supplies position and
 * size, which also covers every ancestor's translate and scale. Null when it can't be drawn.
 */
export function place(
  w: number,
  h: number,
  rect: { x: number, y: number, width: number, height: number },
  t: MatrixLike | null,
): Placement | null {
  if (!w || !h || !rect.width || !rect.height)
    return null
  if (!t || (t.is2D && Math.abs(t.m12) < 1e-6 && Math.abs(t.m21) < 1e-6 && t.m11 > 0 && t.m22 > 0)) {
    return {
      m: [
        rect.width / w,
        0,
        rect.x,
        0,
        rect.height / h,
        rect.y,
        0,
        0,
        1,
      ],
      back: false,
    }
  }
  const pts: Array<[number, number]> = []
  for (const [x, y] of [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ] as const) {
    const q = t.m14 * x + t.m24 * y + t.m44
    if (q <= 1e-6) // behind the camera
      return null
    pts.push([(t.m11 * x + t.m21 * y + t.m41) / q, (t.m12 * x + t.m22 * y + t.m42) / q])
  }
  const xs = pts.map(p => p[0])
  const ys = pts.map(p => p[1])
  const x0 = Math.min(...xs)
  const y0 = Math.min(...ys)
  const qw = Math.max(...xs) - x0
  const qh = Math.max(...ys) - y0
  if (qw < 1e-3 || qh < 1e-3) // edge-on
    return null
  const sx = rect.width / qw
  const sy = rect.height / qh
  const tx = rect.x - x0 * sx
  const ty = rect.y - y0 * sy
  const [a, b, , d] = pts as [[number, number], [number, number], [number, number], [number, number]]
  const cross = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])
  return {
    m: [
      sx * t.m11 + tx * t.m14,
      sx * t.m21 + tx * t.m24,
      sx * t.m41 + tx * t.m44,
      sy * t.m12 + ty * t.m14,
      sy * t.m22 + ty * t.m24,
      sy * t.m42 + ty * t.m44,
      t.m14,
      t.m24,
      t.m44,
    ],
    back: !t.is2D && cross < 0,
  }
}
