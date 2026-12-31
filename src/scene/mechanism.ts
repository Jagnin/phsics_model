import type { Vector3 } from 'three'
import type { Body, Frame, Scene, Solution, Strike, Metric } from '../core/types'
import { pointAt, section } from '../core/track'
import { strikeGap } from '../core/mechanismSchema'
import { axis, normal, plus, rot, V } from './basis'
import { cableRig } from './rig'

export type Section = { center: Vector3; edge: Vector3; n: Vector3; s: number }
export type Strip = {
  sections: Section[]
  owner: number
  width: number
  thickness: number
  material: 'guide' | 'wall' | 'surface'
  closed: boolean
}
export type Mechanism = ReturnType<typeof mechanismGeometry>
export const centerOf = (f: Frame, i: number) => V(f.bodies[i].x, f.bodies[i].y)
export function angleOf(body: Body, frame: Frame, i: number) {
  const state = frame.bodies[i]
  if (body.shape || body.inertia || body.motion === 'pin') return state.rotation ?? rot(body.rotation ?? 0)
  if (state.released && body.motion === 'path') {
    const s = frame.values[i ? 's' + (i + 1) : 's']
    if (Number.isFinite(s)) return pointAt(body, s).angle
  }
  return state.tangent ?? rot(body.angle ?? 0)
}
export function mechanismSummary(scene: Scene, metrics: Metric[]) {
  const main = scene.bodies[0]
  const relevant =
    main.motion === 'pin'
      ? ['omega', 'alpha', 'Kr']
      : scene.couplings?.length
        ? ['v', 'T1', 'v2', 'omega', 'a']
        : scene.strikes?.length
          ? ['vx', 'vy', 'loss', 'v2']
          : main.rolling
            ? ['v', 'omega', 'Kr']
            : main.motion === 'path'
              ? ['v', 'N', 'an']
              : ['v', 'vx', 'vy']
  const lookup = new Map(metrics.map((m) => [m.key, m]))
  const requested = (scene.targets ?? []).map((key) =>
    /^(before|after)\./.test(key) ? key.split('.').at(-1)! : key,
  )
  return [...new Set([...requested, ...relevant, ...lookup.keys()])]
    .flatMap((key) => (lookup.has(key) ? [lookup.get(key)!] : []))
    .slice(0, 3)
}
export const anchoredAt = (body: Body) => V(body.x ?? 0, body.y ?? 0)
export const atSite = (body: Body, frame: Frame, i: number, offset = 0) =>
  plus(centerOf(frame, i), axis(angleOf(body, frame, i)), offset)

/** Match sampled cable forces in the same term order as the machine. A pin and a
 * rolling contact have a different point of application from the centre of mass. */
export function applicationPoints(scene: Scene, frame: Frame, i: number) {
  const b = scene.bodies[i],
    state = frame.bodies[i]
  const center = centerOf(frame, i)
  const n = normal(state.tangent ?? rot(b.angle ?? 0))
  const pulls = (scene.couplings ?? []).flatMap((c, k) => {
    if (c.kind === 'spring' || !frame.values['T' + (k + 1)]) return []
    const linear = c.terms.find((t) => !t.angular && t.body === b.id)
    if (!linear) return []
    const coeff = linear.coefficient
    const arm = c.terms.find((t) => t.angular && t.body === b.id)?.coefficient ?? 0
    const index =
      (scene.couplings?.length ?? 0) > 1 ? String(k + 1).replace(/\d/g, (ch) => '₀₁₂₃₄₅₆₇₈₉'[+ch]) : ''
    const count = Math.abs(coeff) === 1 ? '' : String(Math.abs(coeff))
    return [
      {
        at: arm ? plus(center, n, -arm / coeff) : undefined,
        name: count + (c.kind === 'joint' ? 'F' : 'T') + index,
      },
    ]
  })
  let t = 0
  return state.forces.map(({ label }) => {
    if (label === 'T' && pulls[t]) return pulls[t++]
    if (label === '轴力') return { at: anchoredAt(b), name: label }
    if (b.rolling && (label === 'N' || label === 'f')) {
      return {
        at: plus(center, n, (b.support === 'right' ? 1 : -1) * b.radius!),
        name: label === 'N' ? 'Fₙ' : 'f',
      }
    }
    return undefined
  })
}

/** Sample the complete apparatus, including the unused side of a loop.
 * Only the centreline comes from the path equations. The motion is never interpolated here.
 */
function guide(body: Body, frames: Frame[], i: number) {
  const segments = body.track ?? []
  const last = segments.reduce((s, t) => s + t.length, 0)
  const key = i === 0 ? 's' : 's' + (i + 1)
  let left = 0,
    right = last
  if (body.exit !== 'repeat')
    for (const frame of frames) {
      if (frame.bodies[i].released) continue
      const s =
        frame.values[key] ??
        centerOf(frame, i)
          .sub(anchoredAt(body))
          .dot(axis(rot(body.angle ?? 0)))
      left = Math.min(left, s)
      if (body.exit !== 'fly') right = Math.max(right, s)
    }
  function profile(s: number, { x, y, angle }: ReturnType<typeof pointAt>) {
    const n = normal(angle).multiplyScalar(body.support === 'right' ? -1 : 1)
    return { s, center: V(x, y), n }
  }
  const samples: ReturnType<typeof profile>[] = []
  if (left < 0) samples.push(profile(left, pointAt(body, left)))
  let start = 0
  samples.push(profile(0, pointAt(body, 0)))
  for (const segment of segments) {
    // Cubic heading reaches 1.5 times the average curvature in mid-bend.
    // Cache each segment so prior quadratures are not repeated at every vertex.
    const count = Math.max(1, Math.ceil((Math.abs(segment.bend ?? 0) * (segment.smooth ? 1.5 : 1)) / 3))
    const segmentAt = section(body, start + segment.length * 0.5, 1).at
    for (let n = 1; n <= count; n++) {
      const s = start + segment.length * (n / count)
      samples.push(profile(s, segmentAt(s)))
    }
    start += segment.length
  }
  if (right > last) samples.push(profile(right, pointAt(body, right)))
  return samples
}

function wallFor(strike: Strike, scene: Scene, frames: Frame[], scale: number, radii: number[]) {
  const i = scene.bodies.findIndex((b) => b.id === strike.a)
  const wall = strike.wall!
  const n = axis(rot(wall.angle)),
    along = normal(rot(wall.angle))
  const foot = n.clone().multiplyScalar(wall.distance)
  let lo = Infinity,
    hi = -Infinity
  for (const f of frames) {
    const alongWall = atSite(scene.bodies[i], f, i, strike.offsetA).dot(along)
    lo = Math.min(lo, alongWall)
    hi = Math.max(hi, alongWall)
  }
  const pad = Math.max(scale * 0.14, radii[i] * 1.7)
  return [lo - pad, hi + pad].map((s) => ({ s, n, center: plus(foot, along, s), edge: plus(foot, along, s) }))
}

export function touching(scene: Scene, frame: Frame, scale: number, impact = false) {
  const sites: { a: number; b: number; point: Vector3; normal: Vector3; tangentImpulse: number }[] = []
  for (const [k, strike] of (scene.strikes ?? []).entries()) {
    const a = scene.bodies.findIndex((b) => b.id === strike.a)
    const b = scene.bodies.findIndex((b) => b.id === strike.b)
    const A = atSite(scene.bodies[a], frame, a, strike.offsetA)
    const B = b < 0 ? undefined : atSite(scene.bodies[b], frame, b, strike.offsetB)
    const radius = (i: number) =>
      i < 0 || scene.bodies[i].shape === 'rod' || (i === a ? strike.offsetA : strike.offsetB) !== undefined
        ? 0
        : (scene.bodies[i].radius ?? 0)
    const gap = strikeGap(strike, scene.bodies[a], scene.bodies[b])
    const n = B
      ? gap
        ? A.clone().sub(B).normalize()
        : axis(rot(scene.bodies[a].angle ?? 0)).negate()
      : axis(rot(strike.wall!.angle))
    const distance = B ? A.distanceTo(B) : A.dot(n) - strike.wall!.distance
    // The solver stores a separate epsilon-time sample just before each event.
    // Keep the event mark on its right limit; resting contacts still remain visible.
    const tolerance = impact || frame.values['contact' + (k + 1)] > 0 ? 4e-9 : Math.max(1, scale) * 1e-12
    if (Math.abs(distance - gap) > tolerance) continue
    // Only resolve the point on the shared normal, never speculate about an impulse.
    const share = B ? (radius(a) + radius(b) ? radius(a) / (radius(a) + radius(b)) : 0.5) : 1
    const tangentImpulse = impact && strike.friction ? (frame.values['Jt' + (k + 1)] ?? 0) : 0
    sites.push({ a, b, point: plus(A, n, -share * gap), normal: n, tangentImpulse })
  }
  return sites
}

export function mechanismGeometry(scene: Scene, solution: Solution) {
  const { frames } = solution
  const min = V(Infinity, Infinity, 0),
    max = V(-Infinity, -Infinity, 0)
  const include = (p: Vector3) => {
    min.min(p)
    max.max(p)
  }
  const centerlines = scene.bodies.map((b, i) => (b.motion === 'path' ? guide(b, frames, i) : []))
  const extents = scene.bodies.map((b, i) => {
    const a = V(Infinity, Infinity, 0),
      c = V(-Infinity, -Infinity, 0)
    for (const f of frames) {
      const p = centerOf(f, i)
      a.min(p)
      c.max(p)
    }
    const r = b.radius ?? 0
    include(a.clone().add(V(-r, -r)))
    include(c.clone().add(V(r, r)))
    if (b.motion === 'pin') include(anchoredAt(b))
    for (const sample of centerlines[i]) include(sample.center)
    return { min: a, max: c }
  })
  const scale = max.distanceTo(min) || 1
  const radii = scene.bodies.map((b) => {
    if (b.radius) return b.radius
    const bends = (b.track ?? []).map((t) =>
      t.bend ? t.length / Math.abs(rot(t.bend)) / (t.smooth ? 1.5 : 1) : Infinity,
    )
    return Math.min(scale * (scene.bodies.length === 1 ? 0.045 : 0.039), ...bends.map((r) => r * 0.26))
  })
  const bounds: Vector3[] = []
  for (const [i, extent] of extents.entries()) {
    const r = radii[i]
    const depth = scene.bodies[i].shape === 'sphere' ? r : r * 0.54
    for (const p of [extent.min, extent.max]) {
      for (const x of [-r, r])
        for (const y of [-r, r]) for (const z of [depth, -depth]) bounds.push(p.clone().add(V(x, y, z)))
    }
    if (scene.bodies[i].motion === 'pin') bounds.push(anchoredAt(scene.bodies[i]))
  }
  const strips: Strip[] = []
  for (const [i, source] of centerlines.entries()) {
    if (!source.length) continue
    const b = scene.bodies[i]
    const r = radii[i]
    const tethered = scene.couplings?.some(
      (c) => c.kind === 'cable' && c.terms.some((t) => !t.angular && t.body === b.id),
    )
    // A hanging mass does not imply a visible vertical ramp.
    if (!b.track?.length && !b.support && tethered && Math.abs(Math.cos(rot(b.angle ?? 0))) < 1e-8) continue
    const samples = [...source]
    if (!b.track?.length) {
      const pad = Math.max(r * 1.6, scale * 0.1)
      for (const side of [-1, 1]) {
        const p = side < 0 ? samples[0] : samples.at(-1)!
        const edge = {
          ...p,
          s: p.s + side * pad,
          center: plus(p.center, axis(rot(b.angle ?? 0)), side * pad),
        }
        if (side < 0) samples.unshift(edge)
        else samples.push(edge)
      }
    }
    const sections = samples.map((p) => ({ ...p, edge: plus(p.center, p.n, -r) }))
    const width = Math.max(0.055 * scale, Math.min(0.18 * scale, r * 2.1))
    const thickness = Math.min(scale * 0.022, r * 0.48)
    const prior = strips.find(
      (strip) =>
        strip.sections.length === sections.length &&
        strip.sections.every((p, j) => p.edge.distanceTo(sections[j].edge) < scale * 1e-9),
    )
    if (!prior)
      strips.push({
        sections,
        owner: i,
        width,
        thickness,
        material: b.support && b.support !== 'guide' ? 'surface' : 'guide',
        closed: b.exit === 'repeat',
      })
  }
  for (const strike of scene.strikes ?? [])
    if (strike.wall) {
      const sections = wallFor(strike, scene, frames, scale, radii)
      strips.push({
        sections,
        owner: -1,
        width: scale * 0.14,
        thickness: scale * 0.026,
        material: 'wall',
        closed: false,
      })
    }
  for (const strip of strips)
    for (const { edge, n } of strip.sections) {
      for (const side of [-1, 1]) {
        const p = edge.clone().add(V(0, 0, (side * strip.width) / 2))
        bounds.push(p, plus(p, n, -strip.thickness))
      }
    }
  const rig = cableRig(scene, solution, scale, radii)
  for (const point of rig.bounds) bounds.push(point)
  const atImpact = (f: Frame) => {
    const stage = solution.stages?.[f.phase ?? 0]
    return stage?.kind === 'impact' && f.t === stage.start
  }
  return { radii, bounds, strips, rig, scale, atImpact }
}
