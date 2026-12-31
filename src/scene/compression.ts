import type { Vector3 } from 'three'
import { plus } from './basis'
import { tangentBasis, type compressedSites } from './spatial'

type P = { x: number; y: number }
/** Match a specific local sphere probe by its undeformed contact point.
 * An adjacent probe crossing the same plane need not touch this surface. */
export function sphereCuts(
  hits: ReturnType<typeof compressedSites>,
  i: number,
  center: Vector3,
  radius: number,
  view: Vector3,
) {
  return hits.flatMap((h) => {
    if (i !== h.a && i !== h.b) return []
    const n = h.normal.clone().multiplyScalar(i === h.a ? 1 : -1)
    const tip = plus(center, n, -radius)
    if (tip.distanceTo(i === h.a ? h.from : h.to) > 1e-8 * Math.max(1, radius)) return []
    const cut = cutSphere(center, radius, h.point, n, view)
    return cut ? [cut] : []
  })
}
/** Silhouette of a sphere truncated at the measured tangent plane. This is
 * an illustration of a scalar normal overlap, not a stress analysis. */
export function cutSphere(center: Vector3, radius: number, point: Vector3, normal: Vector3, view: Vector3) {
  const d = center.clone().sub(point).dot(normal)
  if (Math.abs(d) >= radius) return
  const footprint = plus(center, normal, -d)
  const contactRadius = Math.sqrt(Math.max(0, (radius - d) * (radius + d)))
  function ring(p: Vector3, r: number, n: Vector3) {
    const { u, v } = tangentBasis(n)
    return Array.from({ length: 96 }, (_, i) => {
      const a = (Math.PI * i) / 48
      return plus(p, u, r * Math.cos(a)).addScaledVector(v, r * Math.sin(a))
    })
  }
  const rim = ring(footprint, contactRadius, normal)
  const visible = ring(center, radius, view).filter((p) => p.clone().sub(point).dot(normal) >= 0)
  return { rim, outline: [...visible, ...rim], front: normal.dot(view) < 0 }
}

/** A clipped sphere is convex in 3D and remains convex under orthographic projection. */
export function outline2(points: P[]) {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  const turn = (a: P, b: P, c: P) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
  function side(input: P[]) {
    const part: P[] = []
    for (const p of input) {
      while (part.length >= 2 && turn(part.at(-2)!, part.at(-1)!, p) <= 0) part.pop()
      part.push(p)
    }
    part.pop()
    return part
  }
  return [...side(sorted), ...side(sorted.reverse())]
}
