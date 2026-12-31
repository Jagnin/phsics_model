import { Vector3 } from 'three'
import { resolvePulley } from '../core/dynModel'
import type { Scene, Solution, Frame } from '../core/types'

export const rot = (degrees: number) => (degrees * Math.PI) / 180
export const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)
export const plus = (p: Vector3, u: Vector3, k = 1) => p.clone().addScaledVector(u, k)
export const axis = (a: number) => V(Math.cos(a), Math.sin(a))
export const normal = (a: number) => V(-Math.sin(a), Math.cos(a))
export interface Rail {
  left: Vector3
  right: Vector3
  a: number
  width: number
}
export interface Join {
  i: number
  j: number
  via: Vector3[]
  spring: boolean
  anchor: boolean
}
export type Geometry = ReturnType<typeof geometry>

// Coordinates stay in metres until projection. Dimensions of apparatus are schematic.
export function geometry(scene: Scene, solution: Solution) {
  const { frames } = solution
  const starts = frames[0].bodies
  const tracks = starts.map((_, i) => frames.map((f) => V(f.bodies[i].x, f.bodies[i].y)))
  const raw = tracks.flat()
  const min = V(Infinity, Infinity, 0),
    max = V(-Infinity, -Infinity, 0)
  const include = (p: Vector3) => {
    min.min(p)
    max.max(p)
  }
  raw.forEach(include)
  const circular = scene.domain === 'circular',
    collision = scene.domain === 'collision'
  if (circular) include(V())
  for (const l of scene.links ?? []) {
    const p = l.kind === 'rope' ? resolvePulley(scene, l) : l
    if (p?.x !== undefined && p.y !== undefined) include(V(p.x, p.y))
  }
  const span = max.distanceTo(min) || 1
  const sizes = scene.bodies.map((b) => {
    if (circular) return span * 0.048
    if (collision) return span * 0.085
    if (scene.domain === 'field' || b.kind === 'free') return span * 0.061
    const base = span * (tracks.length > 1 ? 0.094 : 0.175)
    return base * Math.min(1.25, Math.max(0.75, ((b.mass ?? 2) / 2) ** 0.14))
  })
  const angles = scene.bodies.map((b) => rot(b.kind === 'rail' ? b.angle! : 0))
  // An unspecified layout may contain independent coincident origins. Offset their display lanes.
  const offsets = starts.map((b, i) =>
    starts.slice(0, i).some((s) => s.x === b.x && s.y === b.y) &&
    scene.bodies[i].kind === 'rail' &&
    !scene.links?.some((l) => (l.a === b.id || l.b === b.id) && (l.kind === 'spring' || l.x !== undefined))
      ? V(0, -i * span * 0.33, 0)
      : V(),
  )
  const locate = (f: Frame, i: number) => {
    const b = f.bodies[i]
    const p = V(b.x, b.y).add(offsets[i])
    if (collision) p.x += (i === 0 ? -1 : 1) * sizes[i] * 0.55
    return p
  }
  const paths = tracks.map((_, i) => frames.map((f) => locate(f, i)))
  const rails: Rail[] = []
  const joins: Join[] = []
  const bounds = paths.flat()
  const margin = span * (tracks.length === 1 ? 0.205 : 0.11)
  for (const l of scene.links ?? []) {
    const i = starts.findIndex((b) => b.id === l.a),
      j = starts.findIndex((b) => b.id === l.b)
    const via: Vector3[] = []
    const anchor = j < 0
    const pulley = l.kind === 'rope' ? resolvePulley(scene, l) : l
    if (pulley?.x !== undefined && pulley.y !== undefined) via.push(V(pulley.x, pulley.y))
    else if (anchor) {
      const u = axis(angles[i])
      via.push(
        plus(
          paths[i][0],
          u,
          Math.max(...paths[i].map((p) => p.clone().sub(paths[i][0]).dot(u))) + span * 0.32,
        ),
      )
    } else if (l.kind === 'rope') {
      const dir = axis(angles[i]),
        back = axis(angles[j]).multiplyScalar(-(l.ratio ?? 1))
      const a = paths[i][0],
        b = paths[j][0],
        diff = b.clone().sub(a)
      if (
        Math.abs(diff.dot(normal(angles[i]))) > span * 1e-6 ||
        diff.dot(dir) <= 0 ||
        dir.dot(back) > -0.999
      ) {
        for (const [index, d] of [
          [i, dir],
          [j, back],
        ] as const) {
          const origin = paths[index][0]
          via.push(
            plus(origin, d, Math.max(...paths[index].map((p) => p.clone().sub(origin).dot(d))) + span * 0.18),
          )
        }
      }
    }
    bounds.push(...via)
    joins.push({ i, j, via, anchor, spring: l.kind === 'spring' })
  }
  function addRail(left: Vector3, right: Vector3, a: number, width: number) {
    const existing = rails.find(
      (r) => Math.abs(r.a - a) < 1e-7 && Math.abs(left.clone().sub(r.left).dot(normal(a))) < span * 1e-6,
    )
    if (existing) {
      if (existing.left.x > left.x) existing.left = left
      if (existing.right.x < right.x) existing.right = right
    } else rails.push({ left, right, a, width })
    const y = Math.min(left.y, right.y) - 0.022 * span
    for (const p of [left, right]) bounds.push(V(p.x, y, width / 2), V(p.x, y, -width / 2))
    for (const p of [left, right]) {
      bounds.push(plus(p, V(0, 0, 1), width / 2), plus(p, V(0, 0, 1), -width / 2))
    }
  }
  paths.forEach((path, i) => {
    const b = scene.bodies[i],
      a = angles[i],
      size = sizes[i]
    if (collision || circular || b.kind !== 'rail' || Math.abs(Math.cos(a)) < 0.0001) return
    const u = axis(a),
      n = normal(a),
      origin = plus(path[0], n, -size * 0.5)
    const on = path.map((p) => p.clone().sub(origin).dot(u))
    const lo = Math.min(...on),
      hi = Math.max(...on)
    let start = lo - margin,
      end = hi + margin
    for (const j of joins.filter((j) => j.i === i || j.j === i)) {
      if (!j.via.length) continue
      const p = j.via[j.i === i ? 0 : j.via.length - 1].clone().sub(origin).dot(u)
      const clear = j.anchor ? 0 : size * 1.32
      if (p > hi) end = Math.max(hi + size * 0.48, p - clear)
      if (p < lo) start = Math.min(lo - size * 0.48, p + clear)
    }
    addRail(plus(origin, u, start), plus(origin, u, end), a, size * 2.15)
  })
  if (collision)
    addRail(V(min.x - margin * 1.7, -sizes[0] / 2), V(max.x + margin * 1.7, -sizes[0] / 2), 0, span * 0.26)
  if (circular) bounds.push(V())
  if (scene.ground) bounds.push(V(min.x, 0), V(max.x, 0))
  const lower = V(Infinity, Infinity, Infinity),
    upper = V(-Infinity, -Infinity, -Infinity)
  bounds.forEach((p) => {
    lower.min(p)
    upper.max(p)
  })
  const floor = scene.ground ? 0 : lower.y - (rails.length ? 0.021 : 0.135) * span
  const center = lower.clone().lerp(upper, 0.5)
  const vmax = starts.map((_, i) =>
    Math.max(1e-12, ...frames.map((f) => Math.hypot(f.bodies[i].vx, f.bodies[i].vy))),
  )
  const amax = starts.map((_, i) =>
    Math.max(1e-12, ...frames.map((f) => Math.hypot(f.bodies[i].ax, f.bodies[i].ay))),
  )
  return {
    scene,
    frames,
    paths,
    offsets,
    vmax,
    amax,
    sizes,
    angles,
    rails,
    joins,
    locate,
    span,
    center,
    floor,
    bounds,
    circular,
    collision,
  }
}
