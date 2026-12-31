import { Vector3 as V, Quaternion } from 'three'
import { guard } from './modBase'
import type { XYZ, Body, Scene, Surface, Probe, Pair3 } from './types'
import { moments, probes, solidTarget } from './spatialSchema'
import { convexShape, staticMesh, panelMesh, polyDistance, polygonDistance, type Hull } from './meshShape'
import {
  groupSites,
  meshContact,
  geometryCCD as meshCCD,
  linearImpact,
  type ContactGroup,
} from './meshContact'
import {
  compressing,
  highSupport,
  intervalImpact,
  motionEnvelope,
  type SweepEstimate,
  type MotionSample,
} from './meshSweep'

export const vec = (p?: XYZ) => (p ? new V(...p) : new V())
export const xyz = (v: V): XYZ => [v.x, v.y, v.z]
export const cross = (u: V, v: V) => new V().crossVectors(u, v)
export type Rigid = { p: V; v: V; q: Quaternion; L: V }
export type Phase3 = { b: Rigid[]; work: number; heat: number; qr?: number; qd?: number }
export function inertiaProduct(I: V, q: Quaternion, x: V, inverse = false) {
  const v = x.clone().applyQuaternion(q.clone().conjugate())
  return (inverse ? v.divide(I) : v.multiply(I)).applyQuaternion(q)
}
export function initial(b: Body): Rigid {
  const q = new Quaternion(...(b.quaternion ?? [0, 0, 0, 1])).normalize()
  return { p: vec(b.center), v: vec(b.linear), q, L: inertiaProduct(vec(moments(b)), q, vec(b.angular)) }
}
export type PairSite = {
  index: number
  pair: Pair3
  i: number
  j: number
  pa: Probe
  pb?: Probe
  surface?: Surface
  rim?: number
  target?: { body: Body; reverse: boolean; hull?: Hull }
  ccd?: boolean
  group?: ContactGroup
  slot?: number
}
export function makeSites(s: Scene) {
  const out: PairSite[] = []
  s.pairs?.forEach((pair, index) => {
    const panel = s.surfaces?.find((r) => r.id === pair.a && r.thickness !== undefined)
    const i = s.bodies.findIndex((b) => b.id === (panel?.body ?? pair.a)),
      j = s.bodies.findIndex((b) => b.id === pair.b)
    const A = s.bodies[i],
      B = s.bodies[j],
      surface = j < 0 ? s.surfaces!.find((r) => r.id === pair.b) : undefined
    if (surface?.kind === 'mesh' || (B && solidTarget(A) && solidTarget(B))) {
      const mesh = surface ? (surface.thickness ? panelMesh(surface) : staticMesh(surface)) : undefined
      const hull = !panel && solidTarget(A) ? convexShape(A) : undefined
      const other = B ? convexShape(B) : undefined
      const ends: Probe[] = hull || panel ? [{ local: [0, 0, 0], radius: 0 }] : probes(A)
      const carrier = surface?.body ? s.bodies.findIndex((b) => b.id === surface.body) : j
      if (surface?.body !== undefined)
        guard(carrier >= 0 && carrier !== i, '请给网格指定有效且不同于接触物体的载体。')
      for (const pa of ends)
        out.push(
          ...groupSites(
            { index, pair, i, j: carrier, pa, surface },
            hull,
            mesh,
            other,
            panel ? panelMesh(panel) : undefined,
          ),
        )
      return
    }
    if (j >= 0 && (solidTarget(s.bodies[i]) || solidTarget(s.bodies[j]))) {
      const reverse = solidTarget(s.bodies[i])
      const body = s.bodies[reverse ? i : j]
      const target = { body, reverse, hull: body.solid === 'polyhedron' ? convexShape(body) : undefined }
      for (const pa of probes(s.bodies[reverse ? j : i]))
        out.push({ index, pair, i, j, pa, target, ccd: true })
      return
    }
    for (const pa of probes(s.bodies[i])) {
      const data = { index, pair, i, j, pa }
      if (j < 0)
        out.push({
          ...data,
          surface: s.surfaces!.find((r) => r.id === pair.b),
          ccd:
            pa.local.some(Boolean) &&
            surface &&
            !surface.inside &&
            ['plane', 'sphere', 'cylinder'].includes(surface.kind)
              ? true
              : undefined,
          rim: s.bodies[i].solid === 'cylinder' && !s.bodies[i].probes ? s.bodies[i].radius : undefined,
        })
      else
        for (const pb of probes(s.bodies[j]))
          out.push({ ...data, pb, ccd: pa.local.some(Boolean) || pb.local.some(Boolean) ? true : undefined })
    }
  })
  return out
}
function radial(d: V, v: V, sign: number, R: number) {
  const l = d.length(),
    u = l ? d.multiplyScalar(1 / l) : new V(1, 0, 0)
  const nd = v
    .clone()
    .addScaledVector(u, -u.dot(v))
    .multiplyScalar(sign / Math.max(l, 1e-12))
  return { gap: sign * (l - R), n: u.multiplyScalar(sign), nd }
}
/** Signed distance and time derivative of its unit gradient. The surface normal
 * points into the allowed region. For a sphere probe the centre is offset by r.
 * For an attached mesh p and v are in the mesh carrier's coordinates. */
export function surfaceDistance(s: Surface, p: V, v: V) {
  if (s.kind === 'mesh') {
    if (s.thickness)
      return panelMesh(s)
        .parts.map((h) => polyDistance(h, p, v))
        .reduce((a, b) => (a.gap < b.gap ? a : b))
    const hits = staticMesh(s).parts.map((h) => polygonDistance(h, h.faces[0], p, v))
    return hits.reduce((a, b) => (a.gap < b.gap ? a : b))
  }
  const d = p.clone().sub(vec(s.origin)),
    a = vec(s.axis).normalize()
  const sign = s.inside ? -1 : 1,
    R = s.radius!
  if (s.kind === 'plane') return { gap: a.dot(d), n: a, nd: new V() }
  if (s.kind === 'sphere') return radial(d, v, sign, R)
  const h = d.dot(a),
    hd = v.dot(a),
    u = d.addScaledVector(a, -h),
    ud = v.clone().addScaledVector(a, -hd)
  if (s.kind === 'cylinder') return radial(u, ud, sign, R)
  if (s.kind === 'torus') {
    // Project onto the circular centreline. The foot moves around the
    // ring, so its velocity must be removed before differentiating n.
    const rho = u.length(),
      M = s.majorRadius!
    if (rho < 1e-12) return { gap: sign * (Math.hypot(M, h) - R), n: a, nd: new V() }
    const e = u.divideScalar(rho)
    const de = ud.addScaledVector(e, -ud.dot(e)).divideScalar(rho)
    const diff = e.multiplyScalar(rho - M).addScaledVector(a, h)
    return radial(diff, v.clone().addScaledVector(de, -M), sign, R)
  }
  // Minimize (t−ρ)²+(t²/(2R)−h)² over radial coordinate t≥0.
  // Above the focus the positive minimum lies beyond sqrt(2R(h−R)).
  const rho = u.length(),
    lower = Math.sqrt(Math.max(0, 2 * R * (h - R)))
  if (rho < 1e-12 && h >= R) {
    // The closest point is not unique on this remote axis. No admissible
    // probe touches there, but the gap is needed for a broad-phase trial.
    return { gap: Math.hypot(lower, R), n: a, nd: new V() }
  }
  let t = Math.max(rho, lower, Math.cbrt(2 * R * R * rho))
  for (let j = 0; j < 45; j++) {
    const c = (t * t) / (2 * R * R),
      f = t * (1 - h / R + c) - rho
    const next = Math.max(lower, t - f / (1 - h / R + 3 * c))
    if (Math.abs(t - next) <= 2e-14 * (R + t)) {
      t = next
      break
    }
    t = next
  }
  const scale = 1 - h / R + 1.5 * (t / R) ** 2,
    denom = 1 - h / R + 0.5 * (t / R) ** 2
  guard(
    scale > 0 && denom > 0 && Math.abs(t * denom - rho) < 1e-8 * (1 + rho),
    '抛物面最近点不唯一或精度不足。',
  )
  // X is displacement from the axis to the foot of the perpendicular.
  const X = rho > 0 ? u.multiplyScalar(t / rho) : u
  const xd = ud.addScaledVector(X, hd / R)
  xd.addScaledVector(X, -X.dot(xd) / (R * R * scale)).multiplyScalar(1 / denom)
  const n = a
    .clone()
    .addScaledVector(X, -1 / R)
    .normalize()
  const nd = xd.addScaledVector(n, -n.dot(xd)).multiplyScalar(-1 / Math.hypot(t, R))
  return { gap: (h - (t * t) / (2 * R)) * Math.hypot(1, t / R), n, nd }
}
export function tangentAxes(n: V): [V, V, V] {
  const k = Math.abs(n.y) < 0.75 ? new V(0, 1, 0) : new V(0, 0, 1)
  const e = cross(n, k).normalize()
  return [n, e, cross(n, e)]
}
// Euclidean distance to a *finite*, moving solid. For an exterior point,
// each exceeded bound contributes an orthogonal component to the offset.
// The projection therefore also covers rounded paths around edges/corners.
function finiteDistance(b: Body, p: V, v: V) {
  const diff = new V(),
    rate = new V()
  let nearest = -Infinity,
    nInside = new V()
  const add = (gap: number, n: V, nd: V) => {
    if (gap > nearest) {
      nearest = gap
      nInside = n
    }
    if (gap <= 0) return
    diff.addScaledVector(n, gap)
    rate.addScaledVector(n, v.dot(n)).addScaledVector(nd, gap)
  }
  const slab = (i: number, h: number) => {
    const x = p.getComponent(i)
    add(Math.abs(x) - h, new V().setComponent(i, x < 0 ? -1 : 1), new V())
  }
  if (b.solid === 'box') b.size!.forEach((l, i) => slab(i, l / 2))
  else {
    slab(1, b.height! / 2)
    const d = radial(new V(p.x, 0, p.z), new V(v.x, 0, v.z), 1, b.radius!)
    add(d.gap, d.n, d.nd)
  }
  return nearest > 0 ? radial(diff, rate, 1, 0) : { gap: nearest, n: nInside, nd: new V() }
}
function movingSolid(site: PairSite, z: Phase3, w: V[]) {
  const { body, reverse } = site.target!,
    { pa } = site
  const a = reverse ? site.j : site.i,
    b = reverse ? site.i : site.j,
    A = z.b[a],
    B = z.b[b]
  const ca = vec(pa.local).applyQuaternion(A.q),
    caRate = cross(w[a], ca)
  const p = A.p.clone().add(ca).sub(B.p),
    pd = A.v.clone().add(caRate).sub(B.v)
  const local = B.q.clone().conjugate(),
    rel = pd.clone().sub(cross(w[b], p))
  const lp = p.clone().applyQuaternion(local),
    lv = rel.clone().applyQuaternion(local)
  const {
    gap: distance,
    n,
    nd,
  } = site.target!.hull ? polyDistance(site.target!.hull, lp, lv) : finiteDistance(body, lp, lv)
  n.applyQuaternion(B.q)
  nd.applyQuaternion(B.q).add(cross(w[b], n))
  const ra = ca.addScaledVector(n, -pa.radius),
    rb = p.addScaledVector(n, -distance)
  const rbRate = pd.addScaledVector(nd, -distance).addScaledVector(n, -n.dot(rel))
  const u = A.v.clone().add(cross(w[a], ra)).sub(B.v).sub(cross(w[b], rb))
  const bias = cross(w[a], caRate.addScaledVector(nd, -pa.radius)).sub(cross(w[b], rbRate))
  const point = reverse ? B.p.clone().add(rb) : A.p.clone().add(ra)
  if (reverse) {
    n.negate()
    nd.negate()
    u.negate()
    bias.negate()
  }
  const vn = n.dot(u),
    vt = u.clone().addScaledVector(n, -vn)
  return {
    ...site,
    ra: reverse ? rb : ra,
    rb: reverse ? ra : rb,
    bias,
    point,
    gap: distance - pa.radius,
    n,
    nd,
    u,
    vn,
    vt,
    axes: tangentAxes(n),
  }
}
export function geometry3(site: PairSite, z: Phase3, w: V[]) {
  if (site.group) {
    const c = meshContact(site, z, w)
    return { ...site, ...c, axes: tangentAxes(c.n) }
  }
  if (site.target) return movingSolid(site, z, w)
  const { i, j, pa, pb, surface } = site
  const A = z.b[i],
    B = z.b[j],
    ca = vec(pa.local).applyQuaternion(A.q),
    cb = B ? vec(pb!.local).applyQuaternion(B.q) : new V()
  // At each end of a cylinder the lowest rim point follows the projected
  // plane normal. The material velocity and the motion of this locus differ.
  const caRate = cross(w[i], ca)
  if (site.rim) {
    const n = vec(surface!.axis).normalize(),
      axis = new V(0, 1, 0).applyQuaternion(A.q)
    const d = n.dot(axis),
      r = axis.clone().multiplyScalar(d).sub(n),
      l = r.length()
    if (l < 1e-7) {
      guard(
        n.dot(ca.clone().add(A.p).sub(vec(surface!.origin))) > 1e-6,
        '圆柱端面与平面平行接触时请给定端面探针。侧放圆柱可将局部 Y 轴绕 X 轴旋转 90°。',
      )
    } else {
      const da = cross(w[i], axis)
      const dr = axis.clone().multiplyScalar(da.dot(n)).addScaledVector(da, d)
      r.divideScalar(l)
      ca.addScaledVector(r, site.rim)
      caRate.addScaledVector(dr.addScaledVector(r, -dr.dot(r)), site.rim / l)
    }
  }
  const p = A.p.clone().add(ca),
    u = cross(w[i], ca).add(A.v)
  if (B) {
    p.sub(B.p).sub(cb)
    u.sub(B.v).sub(cross(w[j], cb))
  }
  const { gap, n, nd } = surface ? surfaceDistance(surface, p, u) : radial(p, u, 1, pb!.radius)
  const ra = ca.clone().addScaledVector(n, -pa.radius),
    rb = cb.clone().addScaledVector(n, pb?.radius ?? 0)
  const spin = w[i].clone().multiplyScalar(pa.radius)
  if (B) spin.addScaledVector(w[j], pb!.radius)
  const vn = n.dot(u)
  u.sub(cross(spin, n))
  const vt = u.clone().addScaledVector(n, -vn),
    point = A.p.clone().add(ra)
  // r = R(q)·local − radius·n, hence r' = ω×(R(q)·local) − radius·n'.
  const bias = cross(w[i], caRate).sub(cross(spin, nd))
  if (B) bias.sub(cross(w[j], cross(w[j], cb)))
  return { ...site, ra, rb, bias, point, gap: gap - pa.radius, n, nd, u, vn, vt, axes: tangentAxes(n) }
}
export type Patch3 = ReturnType<typeof geometry3>

// Use the same interval test for rotating probes and finite curved
// solids. The support of a sphere does not depend on its orientation,
// so only the distance of a probe's centre from its parent COM matters.
export function geometryCCD(
  site: PairSite,
  start: Phase3,
  end: Phase3,
  at: (t: number) => Phase3,
  spin: (s: Phase3) => V[],
  dt: number,
  estimate?: SweepEstimate,
) {
  if (site.group) return meshCCD(site, start, end, at, spin, dt, estimate)
  const { i, j, pa, pb, target, surface, rim } = site
  const ball = target?.reverse ? j : i,
    body = target?.reverse ? i : j
  const w0 = spin(start),
    w1 = spin(end)
  const probeRadius = vec(pa.local).length() + (rim ?? 0)
  const solidRadius = target
    ? (target.hull?.radius ??
      (target.body.size
        ? vec(target.body.size).length() / 2
        : Math.hypot(target.body.radius!, target.body.height! / 2)))
    : vec(pb?.local).length()
  const limit = motionEnvelope(ball, body, start, end, w0, w1, dt, estimate).bounds(probeRadius, solidRadius)
  function read(t: number): MotionSample {
    const z = t === 0 ? start : t === dt ? end : at(t)
    const w = t === 0 ? w0 : t === dt ? w1 : spin(z)
    const { gap, n, vn } = geometry3(site, z, w)
    const A = z.b[ball],
      B = z.b[body]
    const p = vec(pa.local).applyQuaternion(A.q).add(A.p)
    if (B) p.sub(B.p)
    else p.sub(vec(surface?.origin))
    if (B && pb) p.sub(vec(pb.local).applyQuaternion(B.q))
    function project(axis: V) {
      if (surface?.kind === 'plane') return gap
      if (!target) return p.dot(axis) - pa.radius - (pb?.radius ?? surface!.radius!)
      const direction = target.reverse ? axis.clone().negate() : axis
      const u = direction.clone().applyQuaternion(B.q.clone().conjugate())
      const { size, radius, height } = target.body
      const extent = target.hull
        ? highSupport(target.hull.points, u)
        : size?.length
          ? (Math.abs(u.x) * size[0] + Math.abs(u.y) * size[1] + Math.abs(u.z) * size[2]) / 2
          : Math.hypot(u.x, u.z) * radius! + (Math.abs(u.y) * height!) / 2
      return p.dot(direction) - pa.radius - extent
    }
    return { gap, n, vn, project, single: true }
  }
  const a = read(0)
  if (site.pair.material && compressing(a)) return
  const band = site.pair.material ? 1e-10 : 2e-8
  return limit.bend * dt * dt <= 1e-12
    ? linearImpact(read, 0, dt, a, read(dt), false, band)
    : intervalImpact(read, dt, limit, estimate?.held, band)
}
