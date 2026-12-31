import type { Vector3 } from 'three'
import { resolvePulley } from '../core/dynModel'
import type { Scene, Solution, Frame, Link } from '../core/types'
import { stageRanges } from './timeline'
import { V, plus, axis, normal, rot } from './basis'
import { mechanismGeometry } from './mechanism'
import { spatialGeometry } from './spatial'
export { V, plus, axis, normal, rot } from './basis'
export interface Rail {
  left: Vector3
  right: Vector3
  a: number
  width: number
  owner: number
}
export interface Join {
  i: number
  j: number
  via: Vector3[]
  spring: boolean
  anchor: boolean
  link: Link
  slack: boolean
}
export type Geometry = ReturnType<typeof geometry>

export function ropeSlack(join: Join, frame: Frame) {
  if (join.spring || !join.slack) return 0
  return Math.max(0, frame.values['slack.' + join.link.id] ?? join.link.slack ?? 0)
}

/** Illustrative hanging rope, in metres. Match the sampled arc length, not a fixed sag or animation. */
export function hangingRope(path: Vector3[], extra: number) {
  if (!(extra > 0) || path.length < 2) return path
  const weights = path.slice(1).map((q, i) => {
    const d = q.clone().sub(path[i])
    return 0.15 * d.length() + Math.abs(d.x)
  })
  const total = weights.reduce((a, b) => a + b, 0)
  const points = [path[0]]
  path.slice(1).forEach((q, i) => {
    const p = path[i],
      d = q.clone().sub(p),
      length = d.length()
    const add = total ? (extra * weights[i]) / total : extra / (path.length - 1)
    if (add === 0) {
      points.push(q)
      return
    }
    // Offset steep spans slightly sideways so the fold remains legible from the front.
    const down = V(length ? Math.sign(d.y) * 0.3 * (d.y / length) ** 2 : 0, -1, 0.2).normalize()
    const n = 28
    const point = (j: number, h: number) => {
      const t = j / n
      return plus(p.clone().lerp(q, t), down, 4 * t * (1 - t) * h)
    }
    let lo = 0,
      hi = length + add
    for (let it = 0; it < 33; it++) {
      const h = (lo + hi) / 2
      let sum = 0,
        prior = p
      for (let j = 1; j <= n; j++) {
        const cur = point(j, h)
        sum += cur.distanceTo(prior)
        prior = cur
      }
      if (sum < length + add) lo = h
      else hi = h
    }
    for (let j = 1; j < n; j++) points.push(point(j, (hi + lo) / 2))
    points.push(q)
  })
  return points
}

/** Contacts are points by default. Offset just the drawn solids so they touch at the event.
 * Explicit separation instead fixes the maximum size of the solids. Solver positions stay untouched.
 */
function contactLayout(scene: Scene, sizes: number[], span: number) {
  const ids = scene.bodies.map((b) => b.id)
  const offsets = ids.map(() => V())
  const contacts = scene.contacts ?? []
  if (!contacts.length) return offsets
  const graph = ids.map(() => new Set<number>())
  for (const { a, b } of contacts) {
    const i = ids.indexOf(a),
      j = ids.indexOf(b)
    graph[i].add(j)
    graph[j].add(i)
  }
  const seen = new Set<number>()
  for (const [i, adj] of graph.entries()) {
    if (!adj.size || seen.has(i)) continue
    const component = new Set([i])
    for (const node of component) for (const j of graph[node]) component.add(j)
    const ax = axis(rot(scene.bodies[i].angle ?? 0))
    const group = Array.from(component).sort((a, b) => {
      const A = scene.bodies[a],
        B = scene.bodies[b]
      return V((A.x ?? 0) - (B.x ?? 0), (A.y ?? 0) - (B.y ?? 0)).dot(ax)
    })
    const links = contacts.filter((c) => component.has(ids.indexOf(c.a)))
    const explicit = links.flatMap((c) => (c.separation ? [c.separation / 1.1] : []))
    const common = Math.min(span * Math.min(0.085, 0.26 / group.length), ...explicit)
    let shift = 0
    group.forEach((j, k) => {
      seen.add(j)
      sizes[j] = common
      if (k && !links.some((c) => c.a === ids[group[k - 1]] && c.b === ids[j] && c.separation))
        shift += common * 1.1
      offsets[j] = ax.clone().multiplyScalar(shift)
    })
    for (const j of group) offsets[j].addScaledVector(ax, -shift / 2)
  }
  return offsets
}

// Coordinates stay in metres until projection. Dimensions of apparatus are schematic.
export function geometry(scene: Scene, solution: Solution) {
  const { frames } = solution
  const starts = frames[0].bodies
  const ranges = stageRanges(solution)
  const configs = ranges.length
    ? ranges.map(({ stage, first, last }) => ({
        scene: stage.scene,
        slack: stage.slack,
        first,
        last,
        start: stage.start,
        end: stage.end,
      }))
    : [{ scene, slack: [] as string[], first: 0, last: frames.length - 1, start: 0, end: frames.at(-1)!.t }]
  const spatial = scene.domain === 'spatial' ? spatialGeometry(scene, solution) : undefined
  const tracks = starts.map((_, i) => frames.map((f) => V(f.bodies[i].x, f.bodies[i].y, f.bodies[i].z)))
  const min = V(Infinity, Infinity, spatial ? Infinity : 0),
    max = V(-Infinity, -Infinity, spatial ? -Infinity : 0)
  const include = (p: Vector3) => {
    min.min(p)
    max.max(p)
  }
  tracks.forEach((track) => track.forEach(include))
  const apparatus = scene.domain === 'mechanism' ? mechanismGeometry(scene, solution) : undefined
  apparatus?.bounds.forEach(include)
  spatial?.bounds.forEach(include)
  const circular = scene.domain === 'circular',
    collision = scene.domain === 'collision'
  if (circular) include(V())
  for (const cfg of configs)
    for (const l of cfg.scene.links ?? []) {
      const p = l.kind === 'rope' ? resolvePulley(cfg.scene, l) : l
      if (p?.x !== undefined && p.y !== undefined) include(V(p.x, p.y))
    }
  const span = max.distanceTo(min) || 1
  const complex = ranges.length > 1
  const sizes = scene.bodies.map((b, i) => {
    if (spatial) return spatial.sizes[i]
    if (apparatus) return 2 * apparatus.radii[i]
    if (circular) return span * 0.048
    if (collision) return span * 0.085
    if (scene.domain === 'field' || b.kind === 'free') return span * 0.061
    const launched = configs.some((cfg) => cfg.scene.bodies[i].kind === 'free')
    const base = span * (launched ? 0.069 : tracks.length > 1 ? 0.094 : complex ? 0.109 : 0.175)
    return base * Math.min(1.25, Math.max(0.75, ((b.mass ?? 2) / 2) ** 0.14))
  })
  const contactOffsets = contactLayout(scene, sizes, span)
  const angles = scene.bodies.map((b) => rot(b.kind === 'rail' ? (b.angle ?? 0) : 0))
  // An unspecified layout may contain independent coincident origins. Offset their display lanes.
  const offsets = starts.map((b, i) =>
    starts.slice(0, i).some((s) => s.x === b.x && s.y === b.y) &&
    scene.bodies[i].kind === 'rail' &&
    !scene.contacts?.some((l) => l.a === b.id || l.b === b.id) &&
    !scene.links?.some((l) => (l.a === b.id || l.b === b.id) && (l.kind === 'spring' || l.x !== undefined))
      ? V(0, -i * span * 0.33, 0)
      : V(),
  )
  const locate = (f: Frame, i: number) => {
    const b = f.bodies[i],
      p = V(b.x, b.y, b.z).add(offsets[i])
    if (collision) p.x += (i === 0 ? -1 : 1) * sizes[i] * 0.55
    return p
  }
  const paths = spatial ? tracks : tracks.map((_, i) => frames.map((f) => locate(f, i)))
  const displayPaths = paths.map((path, i) =>
    contactOffsets[i].lengthSq() ? path.map((p) => p.clone().add(contactOffsets[i])) : path,
  )
  const rails: Rail[] = []
  const bounds = spatial ? [...spatial.bounds] : displayPaths.flat()
  if (apparatus) apparatus.bounds.forEach((p) => bounds.push(p))
  const margin = span * (tracks.length === 1 ? (complex ? 0.093 : 0.205) : 0.11)
  const phaseOf = frames.map((f) => f.phase ?? 0)
  const guideCache = new Map<string, Vector3[]>()
  const lastAngle = [...angles]
  const beltTravel = starts.map(() => 0)
  const phases = configs.map((cfg, phase) => {
    const { first, last, start, end } = cfg
    for (let k = first; k <= last; k++) phaseOf[k] = phase
    const orientations = cfg.scene.bodies.map((b, i) => {
      if (b.kind === 'rail') lastAngle[i] = rot(b.angle ?? 0)
      return lastAngle[i]
    })
    const belts = cfg.scene.bodies.map((b, i) => {
      const speed = b.beltSpeed ?? 0
      const offset = beltTravel[i]
      beltTravel[i] += speed * (end - start)
      return { speed, offset, present: b.beltSpeed !== undefined }
    })
    const joins = (cfg.scene.links ?? []).map((link, index): Join => {
      const i = starts.findIndex((b) => b.id === link.a),
        j = starts.findIndex((b) => b.id === link.b)
      const anchor = j < 0,
        spring = link.kind === 'spring'
      const key = link.id ?? [index, link.a, link.b, link.kind].join(':')
      const via = guideCache.get(key) ?? []
      if (!guideCache.has(key)) {
        const pulley = spring ? link : resolvePulley(cfg.scene, link)
        const guide = (idx: number, d: Vector3, extra: number) => {
          const origin = displayPaths[idx][first]
          const lastActive =
            configs.findLast((c) => c.scene.links?.some((l) => (link.id ? l.id === link.id : l === link)))
              ?.last ?? last
          const projection = displayPaths[idx]
            .slice(first, lastActive + 1)
            .reduce((max, p) => Math.max(max, p.clone().sub(origin).dot(d)), 0)
          via.push(plus(origin, d, projection + span * extra))
        }
        if (pulley?.x !== undefined && pulley.y !== undefined) via.push(V(pulley.x, pulley.y))
        else if (anchor) guide(i, axis(orientations[i]), 0.32)
        else if (!spring) {
          const dir = axis(orientations[i]),
            back = axis(orientations[j]).multiplyScalar(-(link.ratio ?? 1))
          const diff = displayPaths[j][first].clone().sub(displayPaths[i][first])
          if (
            Math.abs(diff.dot(normal(orientations[i]))) > span * 1e-6 ||
            diff.dot(dir) <= 0 ||
            dir.dot(back) > -0.999
          ) {
            guide(i, dir, 0.18)
            guide(j, back, 0.18)
          }
        }
        guideCache.set(key, via)
        bounds.push(...via)
      }
      const slack = !!link.id && cfg.slack.includes(link.id)
      if (slack) {
        let k = first
        for (let h = first + 1; h <= last; h++)
          if ((frames[h].values['slack.' + key] ?? 0) > (frames[k].values['slack.' + key] ?? 0)) k = h
        const extra = frames[k].values['slack.' + key] ?? link.slack ?? 0
        if (extra > 0) bounds.push(...hangingRope([displayPaths[i][k], ...via, displayPaths[j][k]], extra))
      }
      return { i, j, via, anchor, spring, link, slack }
    })
    return { ...cfg, angles: orientations, joins, belts }
  })
  function addRail(left: Vector3, right: Vector3, a: number, width: number, owner: number) {
    const u = axis(a)
    const existing = rails.find(
      (r) =>
        Math.abs(r.a - a) < 1e-7 &&
        Math.abs(left.clone().sub(r.left).dot(normal(a))) < span * 1e-6 &&
        left.dot(u) <= r.right.dot(u) + span * 1e-6 &&
        right.dot(u) >= r.left.dot(u) - span * 1e-6,
    )
    if (existing) {
      if (existing.left.dot(u) > left.dot(u)) existing.left = left
      if (existing.right.dot(u) < right.dot(u)) existing.right = right
    } else rails.push({ left, right, a, width, owner })
    const y = Math.min(left.y, right.y) - 0.022 * span
    for (const p of [left, right])
      bounds.push(
        V(p.x, y, width / 2),
        V(p.x, y, -width / 2),
        plus(p, V(0, 0, 1), width / 2),
        plus(p, V(0, 0, 1), -width / 2),
      )
  }
  displayPaths.forEach((path, i) => {
    if (collision || circular) return
    for (let p = 0; p < phases.length; p++) {
      const phase = phases[p],
        a = phase.angles[i],
        size = sizes[i]
      if (phase.scene.bodies[i].kind !== 'rail' || Math.abs(Math.cos(a)) < 0.0001) continue
      // Changes of force, tension or friction do not add fictitious rail segments.
      const sameRail = (q: typeof phase) =>
        q.scene.bodies[i].kind === 'rail' && Math.abs(q.angles[i] - a) < 1e-8
      const prev = phases[p - 1]
      const from = p
      while (p + 1 < phases.length && sameRail(phases[p + 1])) p++
      const next = phases[p + 1],
        first = phase.first,
        last = next?.first ?? phases[p].last
      const u = axis(a),
        n = normal(a),
        origin = plus(path[first], n, -size * 0.5)
      const along = (q: Vector3) => q.clone().sub(origin).dot(u)
      const on = path.slice(first, last + 1).map(along)
      const lo = Math.min(...on),
        hi = Math.max(...on)
      if ((prev || next) && hi - lo < span * 1e-12) continue
      let start = lo - margin,
        end = hi + margin
      for (const j of phases.slice(from, p + 1).flatMap((c) => c.joins)) {
        if ((j.i !== i && j.j !== i) || !j.via.length) continue
        const dist = along(j.via[j.i === i ? 0 : j.via.length - 1])
        const clear = j.anchor ? 0 : size * 1.32
        if (dist > hi) end = Math.max(hi + size * 0.48, dist - clear)
        if (dist < lo) start = Math.min(lo - size * 0.48, dist + clear)
      }
      // Intersect the two support surfaces, each half a body-height below its centreline.
      function trim(pos: Vector3, neighbor: typeof phase) {
        let d = along(pos)
        if (neighbor.scene.bodies[i].kind === 'rail') {
          const other = normal(neighbor.angles[i])
          const dot = 1 + other.dot(n)
          if (dot > 0.05) d = along(plus(pos, other.add(n), (-size * 0.5) / dot))
        }
        if (along(pos) <= (hi + lo) / 2) start = d
        else end = d
      }
      if (prev) trim(path[first], prev)
      if (next) trim(path[last], next)
      if (end > start) addRail(plus(origin, u, start), plus(origin, u, end), a, size * 2.15, i)
    }
  })
  if (collision)
    addRail(V(min.x - margin * 1.7, -sizes[0] / 2), V(max.x + margin * 1.7, -sizes[0] / 2), 0, span * 0.26, 0)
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
    Math.max(1e-12, ...frames.map((f) => Math.hypot(f.bodies[i].vx, f.bodies[i].vy, f.bodies[i].vz ?? 0))),
  )
  const amax = starts.map((_, i) =>
    Math.max(1e-12, ...frames.map((f) => Math.hypot(f.bodies[i].ax, f.bodies[i].ay, f.bodies[i].az ?? 0))),
  )
  return {
    apparatus,
    spatial,
    scene,
    frames,
    paths,
    displayPaths,
    offsets,
    vmax,
    amax,
    sizes,
    angles,
    rails,
    joins: phases[0].joins,
    phases,
    phaseOf,
    locate,
    span,
    center,
    floor,
    bounds,
    circular,
    collision,
  }
}
