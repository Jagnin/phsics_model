import type { Vector3 } from 'three'
import type { Frame, Scene, Solution } from '../core/types'
import { V, axis, plus, rot } from './basis'

export interface CablePart {
  id: string
  kind: 'cable' | 'spring' | 'joint' | 'mount'
  from: Vector3
  to: Vector3
  extra: number
  leg?: number
}
export interface Sheave {
  id: string
  center: Vector3
  radius: number
  moving: boolean
  mount?: Vector3
}
export interface RigSample {
  parts: CablePart[]
  wheels: Sheave[]
  anchors: Vector3[]
  count: number
}

const center = (frame: Frame, i: number) => V(frame.bodies[i].x, frame.bodies[i].y)
const cross = (u: Vector3, v: Vector3) => u.x * v.y - u.y * v.x
const perpendicular = (v: Vector3) => V(v.y, -v.x)
// Linear and angular terms on the same body describe one tangential pull.
// Its signed moment arm is the torque coefficient divided by the force coefficient.
const tangentOffset = (d: Vector3, ratio: number, angular?: number) =>
  perpendicular(d).multiplyScalar((angular ?? 0) / Math.abs(ratio))

/** Generalized cable coefficients define a velocity ratio, not a unique rig.
 * Route integer pulls as parallel falls; guides are stationary over the whole run.
 * Only the solver's physical axle bodies have measured spin.
 */
export function cableRig(scene: Scene, result: Solution, scale: number, radii: number[]) {
  const { frames, stages } = result
  const plans = (scene.couplings ?? []).map((connection, cIndex) => {
    const terms = connection.terms.map((term) => {
      const i = scene.bodies.findIndex((b) => b.id === term.body)
      const d = axis(rot(scene.bodies[i].angle ?? 0)).multiplyScalar(Math.sign(term.coefficient) || 1)
      const n = Math.abs(term.coefficient)
      const strands =
        connection.kind === 'cable' && !term.angular && Number.isInteger(n) && n >= 1 && n <= 16 ? n : 1
      const angular = connection.terms.find((t) => t.body === term.body && t.angular)
      const offset = tangentOffset(d, term.coefficient, term.angular ? undefined : angular?.coefficient)
      const origin = center(frames[0], i).add(offset)
      let limit = origin.dot(d)
      for (const f of frames)
        if (!stages?.[f.phase ?? 0]?.disabled?.includes(connection.id))
          limit = Math.max(limit, center(f, i).dot(d))
      return { i, d, origin, strands, limit, term, offset }
    })
    const linear = terms.filter((t) => !t.term.angular)
    const angular = terms.filter((t) => t.term.angular && !linear.some((l) => l.i === t.i))
    const arms = linear.map((t, j) => {
      const neighbor = linear[j + 1] ?? linear[j - 1] ?? angular[0]
      const u = perpendicular(t.d)
      const gap = neighbor ? neighbor.origin.clone().sub(t.origin).dot(u) : 0
      if (gap < 0) u.multiplyScalar(-1)
      const r = Math.min(
        scale * 0.047,
        (scale * 0.22) / t.strands,
        Math.abs(gap) > scale * 0.05 ? Math.abs(gap) / (t.strands + 3) : Infinity,
      )
      const lift = t.strands > 1 ? r * 1.5 + radii[t.i] : 0
      const level = t.limit + lift + scale * 0.19
      return { ...t, u, level, r, lift }
    })
    for (const a of arms)
      for (const b of arms) if (a.d.dot(b.d) > 0.999999) a.level = Math.max(a.level, b.level)

    // A direct cable between two collinear bodies does not need a fictitious pair of guides.
    let direct = false
    let pivot: Vector3 | undefined
    if (arms.length === 2 && !angular.length && arms.every((t) => t.strands === 1)) {
      const [a, b] = arms,
        delta = b.origin.clone().sub(a.origin)
      const det = cross(a.d, b.d)
      direct =
        Math.abs(det) < 1e-8 &&
        a.d.dot(b.d) < 0 &&
        Math.abs(delta.dot(a.u)) < scale * 1e-8 &&
        a.d.dot(delta) > 0
      if (Math.abs(det) > 1e-8) {
        const p = plus(a.origin, a.d, cross(delta, b.d) / det)
        if (p.dot(a.d) >= a.limit && p.dot(b.d) >= b.limit && p.distanceTo(a.origin) < scale * 4) pivot = p
      }
    }
    return { arms, angular, connection, cIndex, pivot, direct }
  })
  function at(frame: Frame): RigSample {
    const parts: CablePart[] = [],
      wheels: Sheave[] = [],
      anchors: Vector3[] = []
    let count = 0
    for (const { arms, angular, connection, cIndex, pivot, direct } of plans) {
      const { kind, id } = connection
      if (stages?.[frame.phase ?? 0]?.disabled?.includes(id)) continue
      count++
      const start = parts.length
      const part = (from: Vector3, to: Vector3, material: CablePart['kind'] = kind, leg?: number) => {
        parts.push({ id, kind: material, from, to, extra: 0, leg })
      }
      const fixed = (c: Vector3, r: number) => {
        if (!wheels.some((w) => !w.moving && w.center.distanceTo(c) < scale * 1e-8))
          wheels.push({ id, center: c, radius: r, moving: false })
      }
      const axleSites = angular.map(({ i, term }, j) => {
        const d = arms[j]?.d ?? arms[0]?.d ?? axis(frame.bodies[i].rotation ?? 0)
        const body = scene.bodies[i]
        const axle = body.motion === 'pin' ? V(body.x ?? 0, body.y ?? 0) : center(frame, i)
        return plus(axle, perpendicular(d), -term.coefficient)
      })
      if (kind !== 'cable' || direct || pivot) {
        const points = [...arms.map((t) => center(frame, t.i).add(t.offset)), ...axleSites]
        if (pivot) {
          points.splice(1, 0, pivot)
          fixed(pivot, scale * 0.037)
        }
        if (points.length === 1) {
          const a = arms[0]
          const p = a
            ? plus(a.origin, a.d, a.level - a.origin.dot(a.d))
            : plus(points[0], V(0, 1), scale * 0.26)
          if (
            kind === 'spring' &&
            a &&
            scene.couplings?.some(
              (c) =>
                c.kind === 'cable' &&
                c.terms.some(
                  (t) =>
                    t.body === a.term.body &&
                    !t.angular &&
                    Math.sign(t.coefficient) === Math.sign(a.term.coefficient),
                ),
            )
          ) {
            const shifted = plus(points[0], a.u, scale * 0.064)
            part(points[0], shifted, 'mount')
            points[0] = shifted
            p.addScaledVector(a.u, scale * 0.064)
          }
          anchors.push(p)
          points.push(p)
        }
        for (let i = 1; i < points.length; i++) part(points[i - 1], points[i])
      } else {
        const outlets: Vector3[] = []
        for (const { i, d, u, origin, level, r, strands, lift, offset } of arms) {
          const P = center(frame, i).add(offset)
          if (strands === 1 && axleSites.length === 1 && arms.length === 1) {
            const tip = axleSites[0]
            const dist = tip.clone().sub(P)
            if (Math.abs(dist.dot(u)) < scale * 1e-6 && dist.dot(d) > 0) {
              outlets.push(P)
              continue
            }
          }
          const centerPod = plus(P, d, lift)
          const fixedAt = plus(origin, d, level - origin.dot(d))
          const low = (k: number) => plus(centerPod, u, (2 * k - strands + 1) * r)
          const high = (k: number) => plus(fixedAt, u, (2 * k - strands + 1) * r)
          if (strands > 1) {
            part(P, centerPod, 'mount')
            part(low(0), low(strands - 1), 'mount')
            part(high(0), high(strands - 1), 'mount')
            anchors.push(high(0))
          }
          for (let k = 0; k < strands; k++) {
            part(low(k), high(k), kind, k)
            if (k + 1 < strands) {
              if ((strands - k) % 2 === 0)
                wheels.push({ id, center: low(k + 0.5), radius: r, moving: true, mount: P })
              else fixed(high(k + 0.5), r)
            }
          }
          outlets.push(high(strands - 1))
        }
        const points = [...outlets, ...axleSites]
        if (points.length === 1) {
          if (arms.length) anchors.push(points[0])
          else {
            const p = plus(points[0], V(0, 1), scale * 0.24)
            anchors.push(p)
            points.push(p)
          }
        }
        for (let k = 1; k < points.length; k++) part(points[k - 1], points[k])
        if (points.length > 1)
          outlets.forEach((p, j) => {
            if (
              !axleSites.some((site) => site.distanceTo(p) < scale * 1e-8) &&
              !arms.some((arm) => center(frame, arm.i).distanceTo(p) < scale * 1e-8)
            )
              fixed(p, arms[j].r * 0.8)
          })
      }
      const slack = frame.values['slack' + (cIndex + 1)] ?? 0
      if (kind === 'cable' && slack > scale * 1e-11) {
        const falls = parts.slice(start).filter((p) => p.kind === 'cable')
        const total = falls.reduce((sum, p) => sum + p.from.distanceTo(p.to), 0)
        for (const p of falls)
          p.extra = total > 0 ? (slack * p.from.distanceTo(p.to)) / total : slack / falls.length
      }
    }
    return { parts, wheels, anchors, count }
  }
  const bounds: Vector3[] = []
  // Each moving sheave is a constant offset from the corresponding physical body.
  // Include all extrema so rotating the camera stays stable at a reversal or cut.
  if (plans.length) {
    const min = V(Infinity, Infinity, 0),
      max = V(-Infinity, -Infinity, 0)
    for (const frame of frames) {
      const { parts, wheels } = at(frame)
      for (const p of parts) {
        min.min(p.from).min(p.to)
        max.max(p.from).max(p.to)
        if (p.extra > 0)
          min.y = Math.min(min.y, (p.from.y + p.to.y - p.extra - Math.abs(p.from.x - p.to.x) * 0.25) / 2)
      }
      for (const w of wheels) {
        const size = V(w.radius, w.radius)
        min.min(w.center.clone().sub(size))
        max.max(w.center.clone().add(size))
      }
    }
    if (Number.isFinite(min.x)) bounds.push(min, max)
  }
  return { at, bounds }
}
