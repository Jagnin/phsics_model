import { Quaternion, type Vector3 } from 'three'
import type { Body, Frame, Metric, Scene, Solution, State, Surface, XYZ, SpatialContact } from '../core/types'
import { V, plus } from './basis'
import { plateBuffer, triangleBuffer, type Facet, type TriangleBuffer } from './triangles'
import { drape } from './drape'

const TAU = Math.PI * 2
const xyz = (v?: XYZ) => (v ? V(...v) : V())
export function orientation(state: State) {
  return new Quaternion(...(state.quaternion ?? [0, 0, 0, 1])).normalize()
}
export const center3 = (state: State) => V(state.x, state.y, state.z)
export const worldAt = (state: State, local?: XYZ) =>
  xyz(local).applyQuaternion(orientation(state)).add(center3(state))

/** Orthonormal basis (u,v,n), with a stable tangent even when n lies on a world axis. */
export function tangentBasis(axis: Vector3) {
  const n = axis.clone().normalize()
  if (n.lengthSq() === 0) n.y = 1
  const u = (Math.abs(n.x) < 0.9 ? V(1) : V(0, 0, 1)).projectOnPlane(n).normalize()
  return { u, v: n.clone().cross(u), n }
}
export function springSites(scene: Scene, frame: Frame) {
  const find = (id: string) => frame.bodies[scene.bodies.findIndex((b) => b.id === id)]
  return (scene.springs ?? []).map((s) => ({
    from: worldAt(find(s.a), s.localA),
    to: s.b ? worldAt(find(s.b), s.localB) : xyz(s.anchor),
    fixed: !s.b,
    id: s.id,
  }))
}
export function jointSites(scene: Scene, frame: Frame) {
  const find = (id: string) => frame.bodies.find((b) => b.id === id)!
  return (scene.joints ?? []).map((j, k) => {
    const a = find(j.a),
      b = j.b ? find(j.b) : undefined
    const from = worldAt(a, j.localA),
      to = b ? worldAt(b, j.localB) : xyz(j.anchor)
    const axisA = j.axisA ? xyz(j.axisA).applyQuaternion(orientation(a)).normalize() : undefined
    const axisB = j.axisB
      ? xyz(j.axisB)
          .applyQuaternion(b ? orientation(b) : new Quaternion())
          .normalize()
      : undefined
    return {
      from,
      to,
      axisA,
      axisB,
      fixed: !b,
      id: j.id,
      kind: j.kind,
      force: frame.values['jointF' + (k + 1)],
      moment: frame.values['jointM' + (k + 1)],
    }
  })
}
type Wrap = NonNullable<Frame['ropePaths']>[number]['arcs'][number]
/** Follow the solver's oriented centreline. Chords are used only to
 * tessellate the visible arc, never to measure the length of a rope. */
export function arcPoints(a: Wrap) {
  const n = xyz(a.axis),
    c = xyz(a.center),
    start = xyz(a.start).sub(c)
  const count = Math.max(4, Math.ceil((40 * a.angle) / Math.PI))
  return Array.from({ length: count + 1 }, (_, i) =>
    i === count
      ? xyz(a.end)
      : start
          .clone()
          .applyAxisAngle(n, (i * a.angle) / count)
          .add(c),
  )
}
export function ropeSites(scene: Scene, frame: Frame) {
  return (scene.ropes ?? []).map((rope, k) => {
    const points = rope.points.map((node) =>
      node.body
        ? worldAt(
            frame.bodies.find((b) => b.id === node.body)!,
            node.local,
          )
        : xyz(node.anchor),
    )
    const chord = points.slice(1).reduce((sum, p, i) => sum + p.distanceTo(points[i]), 0)
    const path = frame.ropePaths?.find((p) => p.id === rope.id)
    const slack = Math.max(0, frame.values['slack' + (k + 1)] ?? rope.length - (path?.length ?? chord))
    return {
      id: rope.id,
      path,
      elastic: rope.k !== undefined,
      points,
      slack,
      tension: frame.values['tension' + (k + 1)] ?? 0,
      loose: slack > Math.max(1e-9, rope.length * 1e-9),
      fixed: rope.points.map((node) => !node.body),
    }
  })
}

/** A surface attached to a moving carrier transmits both force and torque. */
function reactionBody(scene: Scene, id: string) {
  const carrier = scene.surfaces?.find((s) => s.id === id)?.body
  return scene.bodies.findIndex((b) => b.id === (carrier ?? id))
}

/** Normal overlap of the two undeformed surfaces. For two moving bodies the
 * contact point is the midpoint. For a static support it lies on that support. */
export function compressedSites(scene: Scene, frame: Frame) {
  return (frame.spatialContacts ?? []).flatMap((hit) => {
    const delta = hit.compression ?? 0
    if (!(delta > 0)) return []
    const pair = scene.pairs![hit.pair]
    const a = reactionBody(scene, pair.a),
      b = reactionBody(scene, pair.b)
    const normal = xyz(hit.normal).normalize(),
      point = xyz(hit.point)
    const to = plus(point, normal, b < 0 ? 0 : delta * 0.5)
    return [{ point, normal, a, b, delta, from: plus(to, normal, -delta), to }]
  })
}
export function coil(from: Vector3, to: Vector3, r: number) {
  const { u, v } = tangentBasis(to.clone().sub(from))
  const radius = Math.min(r, from.distanceTo(to) * 0.075)
  const path = [from]
  for (let j = 0; j <= 144; j++) {
    const t = j / 144,
      theta = TAU * 9 * t
    const at = from.clone().lerp(to, 0.09 + 0.82 * t)
    path.push(at.addScaledVector(u, radius * Math.cos(theta)).addScaledVector(v, radius * Math.sin(theta)))
  }
  path.push(to)
  return path
}

export function pose(body: Body, state: State) {
  const q = orientation(state),
    c = center3(state)
  const u = V(1).applyQuaternion(q),
    v = V(0, 1).applyQuaternion(q),
    w = V(0, 0, 1).applyQuaternion(q)
  const radius = body.radius ?? 0
  const vertices = (body.vertices ?? []).map((local) => xyz(local).applyQuaternion(q).add(c))
  const span =
    body.solid === 'box'
      ? xyz(body.size).multiplyScalar(0.5)
      : body.solid === 'cylinder'
        ? V(radius, (body.height ?? 0) / 2, radius)
        : V(radius, radius, radius)
  const point = (x: number, y: number, z: number) =>
    c
      .clone()
      .addScaledVector(u, x * span.x)
      .addScaledVector(v, y * span.y)
      .addScaledVector(w, z * span.z)
  const probes = (body.probes ?? []).map((p) => ({
    at: xyz(p.local).applyQuaternion(q).add(c),
    radius: p.radius,
  }))
  // Exact support extents along the world axes, including a tilted cylinder's circular caps.
  const extent = (d: 'x' | 'y' | 'z') =>
    body.solid === 'box'
      ? Math.abs(u[d]) * span.x + Math.abs(v[d]) * span.y + Math.abs(w[d]) * span.z
      : body.solid === 'cylinder'
        ? radius * Math.sqrt(Math.max(0, 1 - v[d] * v[d])) + Math.abs(v[d]) * span.y
        : radius
  const half = V(extent('x'), extent('y'), extent('z'))
  const min = c.clone().sub(half),
    max = c.clone().add(half)
  if (body.solid === 'polyhedron') {
    for (const [i, p] of vertices.entries()) {
      const local = body.vertices![i]
      span.max(V(Math.abs(local[0]), Math.abs(local[1]), Math.abs(local[2])))
      min.min(p)
      max.max(p)
    }
  }
  for (const p of probes) {
    min.min(p.at.clone().addScalar(-p.radius))
    max.max(p.at.clone().addScalar(p.radius))
  }
  return { center: c, u, v, w, point, span, probes, min, max, vertices }
}
export type Pose = ReturnType<typeof pose>

export interface SurfacePatch {
  source: Surface
  axis: Vector3
  rows: Vector3[][]
  columns: Vector3[][]
  origin: Vector3
  closed: boolean
  facets?: Facet[]
  mesh?: TriangleBuffer
}
/** Move only the reusable world-space buffer. Returning to a previous
 * frame always starts with the original local coordinates. */
export function updateMesh(patch: SurfacePatch, frame: Frame) {
  const mesh = patch.mesh
  if (!mesh || !patch.source.body) return
  const carrier = frame.bodies.find((b) => b.id === patch.source.body)!
  const q = orientation(carrier),
    c = center3(carrier)
  patch.origin
    .set(...patch.source.origin)
    .applyQuaternion(q)
    .add(c)
  for (let j = 0; j < mesh.world.length; j++) mesh.world[j].copy(mesh.local[j]).applyQuaternion(q).add(c)
  for (let j = 0; j < mesh.panels.length; j++) {
    const face = mesh.panels[j]
    face.normal.copy(mesh.normals[j]).applyQuaternion(q)
    face.center
      .copy(face.corners[0])
      .add(face.corners[1])
      .add(face.corners[2])
      .multiplyScalar(1 / 3)
  }
}

/** Sweep actual mesh vertices once when fitting the overview camera.
 * Avoid keeping a copy of an entire triangulation for each sampled time. */
function carrierBounds(patch: SurfacePatch, frames: Frame[]) {
  const min = V(Infinity, Infinity, Infinity),
    max = V(-Infinity, -Infinity, -Infinity)
  const vertex = V()
  for (const f of frames) {
    const carrier = f.bodies.find((b) => b.id === patch.source.body)!
    const q = orientation(carrier),
      c = center3(carrier)
    for (const p of patch.mesh!.local) {
      vertex.copy(p).applyQuaternion(q).add(c)
      min.min(vertex)
      max.max(vertex)
    }
  }
  const corners: Vector3[] = []
  for (const x of [min.x, max.x])
    for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) corners.push(V(x, y, z))
  return corners
}
function range(n: number) {
  return Array.from({ length: n + 1 }, (_, i) => i / n)
}

/** Infinite surfaces are cropped for display only. Every mesh vertex still lies on the exact surface. */
export function surfacePatch(source: Surface, samples: Vector3[], scale: number): SurfacePatch {
  const origin = xyz(source.origin)
  if (source.kind === 'mesh') {
    const mesh =
      source.thickness === undefined
        ? triangleBuffer(
            source.vertices!.map((p) => xyz(p).add(origin)),
            source.triangles!,
            !!source.body,
          )
        : plateBuffer(source)
    const panels = mesh.panels
    return {
      source,
      origin,
      axis: V(),
      rows: panels.map((panel) => panel.corners),
      columns: [],
      closed: source.thickness !== undefined,
      facets: panels,
      mesh,
    }
  }
  const { n, u, v } = tangentBasis(xyz(source.axis ?? [0, 1, 0]))
  const r = source.radius ?? 0
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity,
    h0 = Infinity,
    h1 = -Infinity,
    maxR = 0
  for (const p of samples) {
    const d = p.clone().sub(origin)
    const x = u.dot(d),
      y = v.dot(d),
      h = n.dot(d)
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
    h0 = Math.min(h0, h)
    h1 = Math.max(h1, h)
    maxR = Math.max(maxR, Math.hypot(x, y))
  }
  const arc = (angle: number, radius: number, height: number) =>
    plus(origin, n, height)
      .addScaledVector(u, radius * Math.cos(angle))
      .addScaledVector(v, radius * Math.sin(angle))
  if (source.kind === 'torus') {
    // Sweep a circular cross-section around the major circle. Both angles wrap.
    const rows = range(24).map((section) => {
      const rho = source.majorRadius! + r * Math.cos(section * TAU)
      const height = r * Math.sin(section * TAU)
      return range(96).map((t) => arc(t * TAU, rho, height))
    })
    const columns = Array.from({ length: 24 }, (_, i) => rows.map((row) => row[4 * i]))
    return { source, axis: n, rows, columns, origin, closed: true }
  }
  const closed = source.kind !== 'plane'
  const pad = scale * 0.18
  const width = x1 - x0 + 2 * pad,
    depth = y1 - y0 + 2 * pad
  const opening = Math.min(maxR + pad, Math.sqrt(Math.max(scale * 0.35, h1 + pad) * 2 * r))
  const at = (row: number, col: number) => {
    if (source.kind === 'plane')
      return plus(origin, u, x0 - pad + width * col).addScaledVector(v, y0 - pad + depth * row)
    if (source.kind === 'sphere')
      return arc(col * TAU, r * Math.sin(row * Math.PI), -r * Math.cos(row * Math.PI))
    if (source.kind === 'cylinder') return arc(col * TAU, r, h0 - pad + (h1 - h0 + 2 * pad) * row)
    const rho = opening * row
    return arc(col * TAU, rho, (rho * rho) / (2 * r))
  }
  const ny = closed
    ? source.kind === 'cylinder'
      ? 8
      : source.kind === 'sphere'
        ? 16
        : 10
    : Math.max(4, Math.round((12 * depth) / scale))
  const nx = closed ? 64 : Math.max(4, Math.round((12 * width) / scale))
  const rows = range(ny).map((row) => range(nx).map((col) => at(row, col)))
  const columns = range(closed ? 15 : nx).map((_, i) => rows.map((row) => row[closed ? 4 * i : i]))
  return { source, axis: n, rows, columns, origin, closed }
}

export function spatialGeometry(scene: Scene, solution: Solution) {
  const { frames } = solution
  const bounds: Vector3[] = []
  const sizes = scene.bodies.map((body, i) => {
    const min = V(Infinity, Infinity, Infinity),
      max = V(-Infinity, -Infinity, -Infinity)
    let r = 0
    for (const frame of frames) {
      const p = pose(body, frame.bodies[i])
      min.min(p.min)
      max.max(p.max)
      r = Math.max(r, p.span.x, p.span.y, p.span.z)
    }
    for (const x of [min.x, max.x])
      for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) bounds.push(V(x, y, z))
    return 2 * r
  })
  const moving = new Map<Surface, SurfacePatch>()
  for (const source of scene.surfaces ?? [])
    if (source.kind === 'mesh' && source.body) {
      const patch = surfacePatch(source, [], 1)
      moving.set(source, patch)
      bounds.push(...carrierBounds(patch, frames))
      updateMesh(patch, frames[0])
    }
  const min = V(Infinity, Infinity, Infinity),
    max = V(-Infinity, -Infinity, -Infinity)
  for (const p of bounds) {
    min.min(p)
    max.max(p)
  }
  const scale = max.distanceTo(min) || 1
  const surfaces = (scene.surfaces ?? []).map(
    (surface) => moving.get(surface) ?? surfacePatch(surface, bounds, scale),
  )
  if (scene.springs?.length || scene.ropes?.length || scene.joints?.length) {
    for (const frame of frames) {
      for (const s of [...springSites(scene, frame), ...jointSites(scene, frame)]) {
        min.min(s.from).min(s.to)
        max.max(s.from).max(s.to)
      }
      for (const rope of ropeSites(scene, frame)) {
        const { points, slack } = rope
        for (const p of points) {
          min.min(p)
          max.max(p)
        }
        for (const a of rope.path?.arcs ?? []) {
          for (const k of ['x', 'y', 'z'] as const) {
            const extent = a.radius * Math.sqrt(Math.max(0, 1 - xyz(a.axis)[k] ** 2))
            min[k] = Math.min(min[k], xyz(a.center)[k] - extent)
            max[k] = Math.max(max[k], xyz(a.center)[k] + extent)
          }
        }
        if (rope.loose && !rope.path?.arcs.length)
          for (const { p, q, down, depth } of drape(points, slack)) {
            // Extrema at maximal sag bound all interpolated slack curves.
            for (const key of ['x', 'y', 'z'] as const) {
              const bulge = 4 * depth * down[key]
              if (!bulge) continue
              const t = 0.5 + (q[key] - p[key]) / (2 * bulge)
              if (t > 0 && t < 1) {
                const value = p[key] + (q[key] - p[key]) * t + bulge * t * (1 - t)
                min[key] = Math.min(min[key], value)
                max[key] = Math.max(max[key], value)
              }
            }
          }
      }
    }
    for (const x of [min.x, max.x])
      for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) bounds.push(V(x, y, z))
  }
  for (const mesh of surfaces) {
    if (mesh.source.body) continue
    if (mesh.mesh) bounds.push(...mesh.mesh.world)
    else for (const row of mesh.rows) bounds.push(...row)
  }
  return { bounds, surfaces, sizes, scale }
}
export type SpatialGeometry = ReturnType<typeof spatialGeometry>

export function spatialSummary(scene: Scene, metrics: Metric[]) {
  const byKey = new Map(metrics.map((m) => [m.key, m]))
  const targetKeys = (scene.targets ?? []).map((k) =>
    /^(before|after)\./.test(k) ? k.split('.').at(-1)! : k,
  )
  const candidates = new Set([...targetKeys, 'speed', 'v', 'omega', 'Ktotal', ...byKey.keys()])
  return Array.from(candidates)
    .flatMap((key) => (byKey.has(key) ? [byKey.get(key)!] : []))
    .slice(0, 3)
}

/** Choose the side of the default camera that opens up a diagonal path.
 * For a release from rest use the initial spring directions instead. */
export function initialYaw(scene: Scene, first: Frame) {
  let diagonal = 0
  for (const b of first.bodies) diagonal += b.vx * (b.vz ?? 0)
  if (Math.abs(diagonal) < 1e-10 && scene.ropes?.length) {
    // Separate suspended bodies in the horizontal image plane when a
    // guide redirects a span in depth.
    const points = first.bodies.map(center3)
    for (const [i, p] of points.entries())
      for (const q of points.slice(i + 1)) diagonal += (q.x - p.x) * (q.z - p.z)
  }
  if (Math.abs(diagonal) < 1e-10) {
    for (const { from, to } of springSites(scene, first)) {
      const d = to.sub(from)
      diagonal += d.x * d.z
    }
  }
  return diagonal > 0 ? -0.68 : 0.68
}

export type SpatialArrow = {
  at: Vector3
  direction: Vector3
  label: string
  color: string
  category: 'force' | 'moment' | 'impulse' | 'spin' | 'velocity' | 'acceleration'
}
export function contactIndex(all: SpatialContact[], hit: SpatialContact) {
  const group = all.filter((c) => !!c.impulse === !!hit.impulse)
  return group.length < 2 ? '' : String(group.indexOf(hit) + 1).replace(/\d/g, (k) => '₀₁₂₃₄₅₆₇₈₉'[+k])
}
export function spatialArrows(scene: Scene, frame: Frame) {
  const arrows: SpatialArrow[] = []
  const emit = (
    at: Vector3,
    direction: Vector3,
    label: string,
    color: string,
    category: SpatialArrow['category'],
  ) => {
    if (direction.length() > 1e-11) arrows.push({ at, direction, label, color, category })
  }
  const contacts = frame.spatialContacts ?? []
  const law: Record<string, [string, string]> = {
    G: ['mg', '#e34352'],
    F: ['F', '#ce3282'],
    Fₛ: ['Fₛ', '#9156cc'],
    T: ['T', '#7a4bce'],
    R: ['R', '#008b9d'],
  }
  for (const [i, state] of frame.bodies.entries()) {
    const c = center3(state)
    emit(c, V(state.vx, state.vy, state.vz), 'v', '#174ef6', 'velocity')
    emit(c, V(state.ax, state.ay, state.az), 'a', '#ca5c1e', 'acceleration')
    emit(c, xyz(state.angular), 'ω', '#733fd9', 'spin')
    emit(c, xyz(scene.bodies[i].moment), 'M', '#ba4074', 'moment')
    for (const force of state.forces) {
      if (force.label === '接触力' && contacts.length) continue
      const [symbol, color] = law[force.label] ?? [force.label, '#008975']
      emit(force.at ? xyz(force.at) : c, V(force.fx, force.fy, force.fz), symbol, color, 'force')
    }
  }
  // Contact records describe the impulse on a. A second moving body receives the opposite.
  for (const hit of contacts) {
    const pair = scene.pairs?.[hit.pair]
    const suffix = contactIndex(contacts, hit)
    const at = xyz(hit.point),
      n = xyz(hit.normal).normalize()
    if (hit.impulse) {
      emit(at, xyz(hit.impulse), 'J' + suffix, '#db6308', 'impulse')
      continue
    }
    const force = xyz(hit.force)
    const normal = n.multiplyScalar(n.dot(force)),
      friction = force.sub(normal)
    for (const sign of pair && reactionBody(scene, pair.b) >= 0 ? [1, -1] : [1]) {
      emit(at, normal.clone().multiplyScalar(sign), 'Fₙ' + suffix, '#07836c', 'force')
      if (hit.rollingTorque)
        emit(at, xyz(hit.rollingTorque).multiplyScalar(sign), 'Mᵣ' + suffix, '#bf3884', 'moment')
      if (friction.length() > normal.length() * 1e-10)
        emit(at, friction.clone().multiplyScalar(sign), 'f' + suffix, '#ed7719', 'force')
    }
  }
  for (const action of frame.constraintImpulses ?? [])
    emit(xyz(action.point), xyz(action.impulse), 'J', '#c36100', 'impulse')
  for (const action of scene.actuations ?? []) {
    if (action.time !== frame.t) continue
    const b = frame.bodies.find((s) => s.id === action.body)
    if (!b) continue
    if (action.impulse) emit(worldAt(b, action.local), xyz(action.impulse), 'J', '#db6308', 'impulse')
    if (action.angularImpulse) emit(center3(b), xyz(action.angularImpulse), 'Jω', '#7b41cf', 'impulse')
  }
  return arrows
}
