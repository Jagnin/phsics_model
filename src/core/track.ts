import type { Body, Segment } from './types'
export const radians = (deg: number) => (deg * Math.PI) / 180
type Point = { x: number; y: number; angle: number; curvature: number }
const nodes = [0.1834346424956498, 0.525532409916329, 0.7966664774136267, 0.9602898564975363]
const weights = [0.362683783378362, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763]

/** Integrate a unit tangent, so the parameter is always physical arc length.
 * An eased bend uses cubic heading θ(u)=θ0+β(3u²−2u³), 0≤u≤1.
 * Its curvature joins a straight track continuously at both ends. */
function travel(p: Point, ds: number, t?: Segment): Point {
  const bend = radians(t?.bend ?? 0)
  const k = t ? bend / t.length : 0
  if (t?.smooth && bend) {
    const u = ds / t.length
    const angle = (v: number) => p.angle + bend * v * v * (3 - 2 * v)
    let { x, y } = p
    const panels = Math.min(64, Math.max(1, Math.ceil(Math.abs(bend * u) * 2)))
    for (let j = 0; j < panels; j++)
      for (let i = 0; i < nodes.length; i++) {
        const a = angle((u * (j + 0.5 - nodes[i] / 2)) / panels)
        const b = angle((u * (j + 0.5 + nodes[i] / 2)) / panels)
        const h = (ds * weights[i]) / (2 * panels)
        x += h * (Math.cos(a) + Math.cos(b))
        y += h * (Math.sin(a) + Math.sin(b))
      }
    return { x, y, angle: angle(u), curvature: 6 * k * u * (1 - u) }
  }
  const h = (ds * k) / 2
  const chord = ds * (Math.abs(h) < 1e-7 ? 1 - (h * h) / 6 : Math.sin(h) / h)
  return {
    x: p.x + chord * Math.cos(p.angle + h),
    y: p.y + chord * Math.sin(p.angle + h),
    angle: p.angle + ds * k,
    curvature: k,
  }
}

/** Return the smooth extension of the current segment for integration trials.
 * The first joint crossed ends the step. Only the accepted prefix becomes visible. */
export function section(b: Body, s: number, side: number) {
  const p: Point = { x: b.x ?? 0, y: b.y ?? 0, angle: radians(b.angle ?? 0), curvature: 0 }
  const total = b.track?.reduce((a, t) => a + t.length, 0) ?? 0
  const probe = s + side * 1e-10
  let start = b.exit === 'repeat' && total > 0 ? Math.floor(probe / total) * total : 0
  let point = p
  if (probe < start)
    return { lo: -Infinity, hi: start, k: 0, smooth: false, at: (q: number) => travel(p, q - start) }
  for (const seg of b.track ?? []) {
    const end = start + seg.length
    if (probe < end) {
      return {
        lo: start,
        hi: end,
        k: radians(seg.bend ?? 0) / seg.length,
        smooth: !!seg.smooth,
        at: (q: number) => travel(point, q - start, seg),
      }
    }
    point = travel(point, seg.length, seg)
    start = end
  }
  return { lo: start, hi: Infinity, k: 0, smooth: false, at: (q: number) => travel(point, q - start) }
}
export function pointAt(b: Body, s: number, side = 1) {
  return section(b, s, side).at(s)
}
