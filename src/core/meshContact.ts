import { Box3, Vector3 as V } from 'three'
import { guard } from './modBase'
import type { PairSite, Phase3, Rigid } from './spatialGeometry'
import { nearby, outline, polygonDistance, panelDistance, type MeshShape, type Hull } from './meshShape'
import { pose, sat, manifold, type Geometry, type Pose } from './meshSat'
import { panelContacts, sweptPanels } from './meshPair'
import {
  compressing,
  intervalImpact,
  motionEnvelope,
  projected,
  type MotionSample,
  type SweepEstimate,
} from './meshSweep'

const touch = 2e-8
const cross = (a: V, b: V) => new V().crossVectors(a, b)

export type ContactGroup = {
  mesh?: MeshShape
  panels?: MeshShape
  hull?: Hull
  other?: Hull
  fixed?: Pose[]
  lanes?: number[]
  cache?: { state: Phase3; omega: V[]; contacts: Geometry[]; fallback: Geometry }
}
export function groupSites(
  site: PairSite,
  hull?: Hull,
  mesh?: MeshShape,
  other?: Hull,
  panels?: MeshShape,
): PairSite[] {
  const group: ContactGroup = {
    hull,
    panels,
    mesh,
    other,
    fixed: (hull || panels) && mesh && site.j < 0 ? mesh.parts.map((h) => pose(h)) : undefined,
  }
  // The dynamics kernel supports sixteen simultaneous points. One sphere
  // can touch several disjoint faces within the same mesh.
  const limit = hull || panels ? 16 : Math.min(16, mesh!.parts.length)
  if (mesh && !hull && !panels) {
    const planes = new Map<string, number>()
    group.lanes = mesh.parts.map((h) => {
      const n = h.faces[0].n.clone()
      if ((n.x || n.y || n.z) < 0) n.negate()
      const key = [n.x, n.y, n.z, n.dot(h.points[0])].map((x) => x.toFixed(10)).join(',')
      if (!planes.has(key)) planes.set(key, planes.size % limit)
      return planes.get(key)!
    })
  }
  return Array.from({ length: limit }, (_, slot) => ({ ...site, group, slot, ccd: slot === 0 }))
}
function localPoint(p: V, carrier?: Rigid) {
  return carrier ? p.clone().sub(carrier.p).applyQuaternion(carrier.q.clone().conjugate()) : p
}
function ball(site: PairSite, z: Phase3, w: V[], part: Hull) {
  const { pa, i, j, group } = site,
    b = z.b[i],
    carrier = z.b[j],
    arm = new V(...pa.local).applyQuaternion(b.q)
  const center = arm.clone().add(b.p),
    rate = cross(w[i], arm)
  const v = rate.clone().add(b.v),
    rb = new V()
  // Nearest feature queries stay in the mesh's frame. Its angular
  // velocity must be removed before differentiating the local normal.
  if (carrier) {
    rb.copy(center).sub(carrier.p)
    v.sub(carrier.v)
  }
  const rel = carrier ? v.clone().sub(cross(w[j], rb)).applyQuaternion(carrier.q.clone().conjugate()) : v
  const localCenter = localPoint(center, carrier)
  const { gap, n, nd, local } = part.planar
    ? polygonDistance(part, part.faces[0], localCenter, rel, group!.mesh)
    : panelDistance(group!.mesh!, part, localCenter, rel)
  const vn = n.dot(rel)
  if (carrier) {
    n.applyQuaternion(carrier.q)
    nd.applyQuaternion(carrier.q).add(cross(w[j], n))
    rb.addScaledVector(n, -gap)
  }
  const ra = arm.addScaledVector(n, -pa.radius)
  const bias = cross(w[i], rate.addScaledVector(nd, -pa.radius))
  if (carrier) {
    // This is the velocity of the closest locus relative to the COM.
    // A material point at that locus can have a different velocity.
    const rbRate = v.clone().addScaledVector(n, -vn).addScaledVector(nd, -gap)
    bias.sub(cross(w[j], rbRate))
    v.sub(cross(w[j], rb))
  }
  const u = v.sub(cross(w[i], n).multiplyScalar(pa.radius))
  return {
    point: b.p.clone().add(ra),
    ra,
    rb,
    u,
    vn,
    vt: u.clone().addScaledVector(n, -vn),
    bias,
    gap: gap - pa.radius,
    n,
    nd,
    local,
  }
}

// An interior point of a planar contact patch has a normal Jacobian
// which is a convex combination of the extreme points' rows. Do not
// weight a contact by how many triangles happen to tessellate the floor.
function outerContacts(contacts: Geometry[]) {
  const faces: Geometry[][] = []
  for (const c of contacts) {
    const face = faces.find(
      ([a]) => a.n.distanceToSquared(c.n) < 1e-18 && Math.abs(a.n.dot(a.point) - a.n.dot(c.point)) < touch,
    )
    if (face) face.push(c)
    else faces.push([c])
  }
  return faces.flatMap((f) =>
    f.length <= 3
      ? f
      : outline(
          f.map((_, i) => i),
          f.map((c) => c.point),
          f[0].n,
        ).map((i) => f[i]),
  )
}

function build(site: PairSite, z: Phase3, w: V[]) {
  const { hull, mesh, other, fixed, lanes, panels } = site.group!
  if (panels) return outerContacts(panelContacts(panels, mesh!, site.i, site.j, z, w, touch))
  const A = hull ? pose(hull, z.b[site.i], w[site.i]) : undefined
  if (other) {
    const B = pose(other, z.b[site.j], w[site.j])
    return manifold(A!, B, sat(A!, B))
  }
  const b = z.b[site.i],
    center = localPoint(hull ? b.p : new V(...site.pa.local).applyQuaternion(b.q).add(b.p), z.b[site.j])
  const radius = hull?.radius ?? site.pa.radius
  let closest: Geometry | undefined
  let nearestFeatures: Geometry[] = []
  let nearest = 0
  const candidates: { i: number; c: Geometry }[] = []
  const slots: Geometry[] = []
  const bound = (box: Box3) =>
    !closest || box.distanceToPoint(center) <= radius + Math.max(touch, closest.gap)
  for (const i of nearby(mesh!, bound, center)) {
    const part = mesh!.parts[i]
    let features: Geometry[]
    if (A) {
      const B = fixed ? fixed[i] : pose(part, z.b[site.j], w[site.j]),
        axis = sat(A, B)
      if (closest && axis.gap > Math.max(touch, closest.gap)) continue
      features = manifold(A, B, axis)
    } else {
      const c = ball(site, z, w, part)
      if (!c.local) continue
      features = [c]
    }
    for (const c of features) {
      if (!closest || closest.gap > c.gap) {
        closest = c
        nearest = i
        nearestFeatures = features
      }
      if (c.gap <= touch) candidates.push({ i, c })
    }
  }
  const contacts: Geometry[] = []
  // Use mesh order for deterministic contact slots across BVH boundaries.
  for (const { i, c } of candidates.sort((a, b) => a.i - b.i)) {
    if (contacts.some((p) => p.point.distanceToSquared(c.point) < 1e-16 && p.n.dot(c.n) > 1 - 1e-10)) continue
    contacts.push(c)
    if (lanes) {
      guard(contacts.length <= 16, '球与网格同时接触点超过 16 个。')
      let k = lanes[i]
      while (slots[k]) k = (k + 1) % Math.min(16, lanes.length)
      slots[k] = c
    }
  }
  guard(closest, '网格接触点无法可靠定位，请检查面片和接缝。')
  if (lanes) {
    if (!contacts.length) slots[lanes[nearest]] = closest
    return slots
  }
  return contacts.length ? outerContacts(contacts) : nearestFeatures
}
export function meshContact(site: PairSite, z: Phase3, w: V[]): Geometry {
  const g = site.group!
  if (site.slot === 0 || g.cache?.state !== z || g.cache.omega !== w) {
    const contacts = build(site, z, w)
    guard(contacts.length <= 16, '同一接触组有超过 16 个同时接触点，请简化接触几何。')
    g.cache = { state: z, omega: w, contacts, fallback: contacts.find(Boolean)! }
  }
  const c = g.cache.contacts[site.slot!]
  if (!c) return { ...g.cache.fallback, gap: 1e12 }
  // The material law may adjust a contact locus at finite compression.
  return site.pair.material
    ? {
        ...c,
        point: c.point.clone(),
        ra: c.ra.clone(),
        rb: c.rb.clone(),
        u: c.u.clone(),
        bias: c.bias.clone(),
      }
    : c
}

type Sample = { gap: number; vn: number; local?: boolean }
type SampleAt = (t: number) => Sample
/** Convex translation gives a convex gap along the swept line for both a
 * polygon's Euclidean distance and the maximal SAT support separation.
 * Isolate the minimum first when both step endpoints are disjoint. */
export function linearImpact(
  read: SampleAt,
  ta: number,
  tb: number,
  a: Sample,
  b: Sample,
  solid: boolean,
  band = touch,
) {
  const closing = 3e-7
  let low = ta,
    high = tb,
    target = 0
  if (a.gap <= band && a.vn <= closing) {
    if (!solid || b.gap >= Math.min(0, a.gap) - 1e-11) return
    // Pivoting on an existing edge, another corner may close before the
    // original support separates. Search for the first negative excursion.
    target = Math.min(0, a.gap) - 1e-11
  } else if (b.gap > 1e-11 || (b.gap >= -1e-11 && b.vn >= -closing)) {
    if (a.vn >= 0 || b.vn <= 0) return
    let l = ta,
      r = tb
    for (let j = 0; j < 44; j++) {
      const t = (l + r) / 2,
        h = read(t)
      if (h.gap < -1e-11) {
        r = t
        break
      }
      if (h.vn < 0) l = t
      else r = t
    }
    high = r
    if (read(high).gap >= -1e-11) return
  } else if (a.gap <= band && a.vn > closing) {
    if (b.vn >= 0) return
    let l = ta,
      r = tb
    for (let j = 0; j < 42; j++) {
      const t = (l + r) / 2
      if (read(t).vn > 0) l = t
      else r = t
    }
    low = l
    if (read(low).gap <= 0) return
  }
  for (let j = 0; j < 46; j++) {
    const mid = (low + high) / 2
    if (read(mid).gap > target) low = mid
    else high = mid
  }
  const report = read(high)
  if (high > 1e-13 && report.local !== false && report.vn < -closing) return high
}

export function geometryCCD(
  site: PairSite,
  start: Phase3,
  end: Phase3,
  at: (t: number) => Phase3,
  spin: (z: Phase3) => V[],
  dt: number,
  estimate?: SweepEstimate,
): number | undefined {
  const { hull, mesh, other, fixed, panels } = site.group!
  const i = site.i,
    j = site.j
  const startSpin = spin(start),
    endSpin = spin(end)
  const radius = hull?.radius ?? new V(...site.pa.local).length() + site.pa.radius
  const moving = mesh && j >= 0
  const p0 = localPoint(start.b[i].p, moving ? start.b[j] : undefined)
  const p1 = localPoint(end.b[i].p, moving ? end.b[j] : undefined)
  const sweep = new Box3().setFromPoints([p0, p1])
  const {
    rotation,
    shift: speedChange,
    bounds,
  } = motionEnvelope(i, j, start, end, startSpin, endSpin, dt, estimate)
  const carrierTurn = j >= 0 ? rotation(j) : 0
  // In the carrier frame even a straight relative translation can
  // sweep an arc. Include its angular excursion in the BVH query.
  const arc = moving ? carrierTurn * Math.max(p0.length(), p1.length()) : 0
  sweep.expandByScalar(radius + speedChange + arc + touch)
  const memo = new Map<number, { z: Phase3; w: V[]; A?: Pose }>()
  function state(t: number) {
    let frame = memo.get(t)
    if (!frame) {
      guard(memo.size < 4096, '单步扫掠候选过多，无法保证碰撞次序，请简化网格或降低转速。')
      const z = t === 0 ? start : t === dt ? end : at(t),
        w = t === 0 ? startSpin : t === dt ? endSpin : spin(z)
      frame = { z, w, A: hull ? pose(hull, z.b[i], w[i]) : undefined }
      memo.set(t, frame)
    }
    return frame
  }
  let next: number | undefined
  function* swept() {
    if (panels) yield* sweptPanels(panels, mesh!, i, j, start, end, rotation, speedChange, touch)
    else for (const k of mesh ? nearby(mesh, (b) => sweep.intersectsBox(b)) : [0]) yield [-1, k] as const
  }
  for (const [aIndex, k] of swept()) {
    const part = mesh?.parts[k]
    function read(t: number): MotionSample {
      const frame = state(t),
        { z, w } = frame
      if (!hull && !panels) {
        const c = ball(site, z, w, part!)
        const left = [c.point.clone().addScaledVector(c.n, site.pa.radius)]
        const right =
          j < 0 ? part!.points : part!.points.map((p) => p.clone().applyQuaternion(z.b[j].q).add(z.b[j].p))
        return { ...c, left, right, project: projected(left, right, site.pa.radius) }
      }
      const A = panels ? pose(panels.parts[aIndex], z.b[i], w[i]) : frame.A
      const B = fixed ? fixed[k] : pose(other ?? part!, z.b[j], w[j])
      const axis = sat(A!, B)
      const left = A!.points,
        right = B.points
      const base = { ...axis, left, right, project: projected(left, right) }
      if (Math.abs(axis.gap) <= touch) {
        const points = manifold(A!, B, axis)
        return { ...base, vn: Math.min(...points.map((p) => p.vn)) }
      }
      return base
    }
    const horizon = next ?? dt
    const limit = bounds(
      panels?.parts[aIndex].radius ?? hull?.radius ?? new V(...site.pa.local).length(),
      j < 0 ? 0 : (other ?? part!).radius,
    )
    const a = read(0)
    if (site.pair.material && compressing(a)) continue
    const band = site.pair.material ? 1e-10 : touch
    const time =
      limit.bend * horizon * horizon <= 1e-12
        ? linearImpact(read, 0, horizon, a, read(horizon), !!(hull || panels), band)
        : intervalImpact(read, horizon, limit, estimate?.held, band)
    if (time !== undefined) next = Math.min(next ?? dt, time)
  }
  return next
}
