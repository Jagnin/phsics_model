import { Vector3 as V } from 'three'
import { outline, triple, type Hull } from './meshShape'
import type { Rigid } from './spatialGeometry'

const sub = (a: V, b: V) => a.clone().sub(b)
const cross = (a: V, b: V) => new V().crossVectors(a, b)
const zero = new V()
export function pose(h: Hull, b?: Rigid, spin = zero) {
  const points = b ? h.points.map((p) => p.clone().applyQuaternion(b.q).add(b.p)) : h.points
  const normals = h.faces.map((f) => (b ? f.n.clone().applyQuaternion(b.q) : f.n))
  const edges = h.edges.map((e) => ({
    a: e.a,
    d: sub(points[e.b], points[e.a]).normalize(),
    inward: e.other.map((k) => sub(points[k], points[e.a]).normalize()),
  }))
  return { h, points, normals, edges, spin, v: b?.v ?? zero, p: b?.p ?? zero }
}
export type Pose = ReturnType<typeof pose>
const velocity = (shape: Pose, point: V) => cross(shape.spin, sub(point, shape.p)).add(shape.v)
export type Geometry = { point: V; ra: V; rb: V; n: V; nd: V; u: V; vn: number; vt: V; bias: V; gap: number }

/** SAT on the Minkowski difference. Test every face and every potentially
 * supporting edge pair. The two adjacent faces form an edge's normal cone,
 * so non-supporting directions do not need two whole-vertex projections. */
export function sat(A: Pose, B: Pose) {
  const n = new V(),
    nd = new V()
  let gap = -Infinity,
    ia = 0,
    ib = 0
  function face(axis: V, spin: V) {
    let lo = Infinity,
      hi = -Infinity,
      a = 0,
      b = 0
    for (let i = 0; i < A.points.length; i++) {
      const d = axis.dot(A.points[i])
      if (d < lo) {
        a = i
        lo = d
      }
    }
    for (let i = 0; i < B.points.length; i++) {
      const d = axis.dot(B.points[i])
      if (d > hi) {
        b = i
        hi = d
      }
    }
    if (lo - hi > gap + 1e-12) {
      ia = a
      ib = b
      gap = lo - hi
      n.copy(axis)
      nd.crossVectors(spin, n)
    }
  }
  for (const axis of B.normals) {
    face(axis, B.spin)
    if (B.h.planar) face(axis.clone().negate(), B.spin)
  }
  for (const axis of A.normals) face(axis.clone().negate(), A.spin)
  const axis = new V()
  for (const a of A.edges)
    for (const b of B.edges) {
      axis.crossVectors(a.d, b.d)
      const norm = axis.length()
      if (norm < 1e-10) continue
      axis.divideScalar(norm)
      if (a.inward[0].dot(axis) < 0) axis.negate()
      if (a.inward.some((v) => v.dot(axis) < -1e-10) || b.inward.some((v) => v.dot(axis) > 1e-10)) continue
      const g = axis.dot(A.points[a.a]) - axis.dot(B.points[b.a])
      if (g <= gap + 1e-12) continue
      gap = g
      ia = a.a
      ib = b.a
      n.copy(axis)
      const sign = cross(a.d, b.d).dot(n) < 0 ? -1 : 1
      nd.crossVectors(cross(A.spin, a.d), b.d).add(cross(a.d, cross(B.spin, b.d)))
      nd.addScaledVector(n, -n.dot(nd)).multiplyScalar(sign / norm)
    }
  const pa = A.points[ia],
    pb = B.points[ib]
  const vn = n.dot(velocity(A, pa).sub(velocity(B, pb))) + nd.dot(sub(pa, pb))
  return { gap, n, nd, ia, ib, vn }
}
type Axis = ReturnType<typeof sat>
const tolerance = 2e-8
function support(P: Pose, normal: V, at: number) {
  const q = P.points[at],
    level = normal.dot(q)
  const indices = P.points.flatMap((p, i) => (Math.abs(normal.dot(p) - level) <= tolerance ? [i] : []))
  const ids = outline(indices, P.points, normal)
  const edges = ids.slice(0, ids.length < 3 ? ids.length - 1 : ids.length).map((i, k) => {
    const a = P.points[i],
      d = sub(P.points[ids[(k + 1) % ids.length]], a)
    return { a, d }
  })
  function contains(p: V) {
    if (ids.length === 1) return cross(sub(p, q), normal).length() <= tolerance
    if (ids.length === 2) {
      const { a, d } = edges[0],
        u = sub(p, a)
      const t = Math.max(0, Math.min(1, d.dot(u) / d.lengthSq()))
      return cross(u.addScaledVector(d, -t), normal).length() <= tolerance
    }
    return edges.every(({ a, d }) => triple(normal, d, sub(p, a)) >= -tolerance * d.length())
  }
  return { ids, edges, contains }
}

/** Intersection of the projected support features. Includes lateral
 * edge intersections even when no original vertex lies inside the other
 * face. The contact locus may move along both edges. */
export function manifold(A: Pose, B: Pose, axis: Axis): Geometry[] {
  const { gap, n, nd } = axis
  const out: Geometry[] = []
  function add(a: V, b: V, owner: 'A' | 'B' | 'both', ea?: V, eb?: V) {
    if (out.some((p) => p.point.distanceToSquared(a) < 1e-16)) return
    const ra = sub(a, A.p),
      rb = sub(b, B.p)
    const va = velocity(A, a),
      vb = velocity(B, b),
      u = sub(va, vb),
      vn = u.dot(n)
    const shift = nd.clone().multiplyScalar(gap).addScaledVector(n, vn)
    if (owner === 'A') vb.copy(va).sub(shift)
    else if (owner === 'B') va.copy(vb).add(shift)
    else if (ea && eb) {
      const diff = shift.sub(u),
        denom = triple(n, ea, eb)
      va.addScaledVector(ea, triple(n, diff, eb) / denom)
      vb.addScaledVector(eb, triple(n, diff, ea) / denom)
    }
    const bias = cross(A.spin, va.sub(A.v)).sub(cross(B.spin, vb.sub(B.v)))
    out.push({ point: a, ra, rb, n, nd, bias, gap, u, vn, vt: u.clone().addScaledVector(n, -vn) })
  }
  // A held RK stage can lie off the exact support surface by O(dt²).
  // Retain the entire near manifold there, including both ends of a pivot.
  if (gap <= Math.max(1e-6, 0.01 * A.h.radius)) {
    const P = support(A, n, axis.ia),
      Q = support(B, n, axis.ib)
    for (const i of P.ids) {
      const a = A.points[i]
      if (Q.contains(a)) add(a, a.clone().addScaledVector(n, -gap), 'A')
    }
    for (const j of Q.ids) {
      const b = B.points[j]
      if (P.contains(b)) add(b.clone().addScaledVector(n, gap), b, 'B')
    }
    for (const p of P.edges)
      for (const q of Q.edges) {
        const den = triple(n, p.d, q.d)
        if (Math.abs(den) < 1e-12 * p.d.length() * q.d.length()) continue
        const d = sub(q.a, p.a)
        const s = triple(n, d, q.d) / den,
          t = triple(n, d, p.d) / den
        if (s >= 0 && s <= 1 && t >= 0 && t <= 1)
          add(p.a.clone().addScaledVector(p.d, s), q.a.clone().addScaledVector(q.d, t), 'both', p.d, q.d)
      }
  }
  if (!out.length) {
    add(A.points[axis.ia], B.points[axis.ib], 'both')
    out[0].vn = axis.vn
  }
  return out
}
