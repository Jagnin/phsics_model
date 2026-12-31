import type { Vector3 } from 'three'
import { V } from './basis'

/** Route slack preferentially across horizontal spans. A small sideways bend
 * keeps the fold legible for nearly vertical spans. The sag is illustrative. */
export function drape(path: Vector3[], extra: number) {
  const spans = path.slice(1).map((q, i) => {
    const p = path[i],
      d = q.clone().sub(p),
      length = d.length()
    const tilt = length ? (d.y / length) ** 2 : 0
    const down = V(Math.sign(d.y) * 0.3 * tilt, -1, 0.2 * tilt).normalize()
    return { p, q, length, down, parallel: d.dot(down), weight: 0.15 * length + Math.hypot(d.x, d.z) }
  })
  const total = spans.reduce((a, b) => a + b.weight, 0)
  return spans.map((span) => {
    const add = total ? (extra * span.weight) / total : extra / spans.length
    // The halfway point belongs to the ellipsoid with the two ends as
    // foci and path length L. Its radius along gravity bounds the sag.
    const L = span.length + add
    const depth = L
      ? Math.sqrt((add * (2 * span.length + add)) / Math.max(1e-15, 1 - (span.parallel / L) ** 2)) / 2
      : 0
    return { ...span, add, depth }
  })
}
