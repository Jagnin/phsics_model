import { Vector3 as V } from 'three'
import { guard } from './modBase'
import type { Phase3 } from './spatialGeometry'

export interface MotionSample {
  gap: number
  vn: number
  n: V
  local?: boolean
  // Separation on an arbitrary fixed world direction. Positive certifies
  // separation even if the instantaneous closest-feature normal changes.
  project: (n: V) => number
  left?: V[]
  right?: V[]
  single?: boolean
}
export interface AccelerationSample {
  a: V[]
  al: V[]
}
export interface SweepEstimate {
  stages: AccelerationSample[]
  held?: boolean
}
export type MotionBounds = { maxSpeed: number; bend: number; directional: (n: V) => number }
export const compressing = (s: { gap: number; vn: number }) => s.gap < -1e-11 || (s.gap <= 1e-10 && s.vn < 0)
export const lowSupport = (points: V[], n: V) => {
  let value = Infinity
  for (const p of points) value = Math.min(value, p.dot(n))
  return value
}
export const highSupport = (points: V[], n: V) => {
  let value = -Infinity
  for (const p of points) value = Math.max(value, p.dot(n))
  return value
}
export function projected(a: V[], b: V[], radius = 0) {
  return (n: V) => lowSupport(a, n) - highSupport(b, n) - radius
}

const zero = new V()
/** Speeds and accelerations are relative to the other COM. The additional
 * terms for a material point at distance r from the COM are rω and
 * r(|α|+ω²). Use the angular variation, observed speeds, and all RK stage
 * loads. Acceleration estimates are padded for variation over one RK step.
 * A ball's own radius is omitted: its support radius is orientation-free.
 */
export function motionEnvelope(
  i: number,
  j: number,
  start: Phase3,
  end: Phase3,
  w0: V[],
  w1: V[],
  dt: number,
  estimate?: SweepEstimate,
) {
  const velocity = (s: Phase3) => s.b[i].v.clone().sub(s.b[j]?.v ?? zero)
  const v0 = velocity(start),
    v1 = velocity(end)
  const stages = estimate?.stages ?? []
  let accel = v0.distanceTo(v1) / dt
  for (const step of stages) accel = Math.max(accel, step.a[i].distanceTo(step.a[j] ?? zero))
  accel *= 2
  const travel = end.b[i].p.clone().sub(start.b[i].p)
  if (j >= 0) travel.sub(end.b[j].p.clone().sub(start.b[j].p))
  guard(
    travel.addScaledVector(v0, -dt).length() <= 0.5 * accel * dt ** 2 + 1e-8,
    '扫掠位移与速度、加速度超出同一运动范围，无法可靠定位碰撞。',
  )
  const speed = Math.max(v0.length(), v1.length()) + dt * accel
  function angular(k: number) {
    if (k < 0) return { omega: 0, alpha: 0 }
    const from = start.b[k].q,
      to = end.b[k].q
    const change = to.clone().multiply(from.clone().conjugate())
    const angle = 2 * Math.atan2(Math.hypot(change.x, change.y, change.z), Math.abs(change.w))
    let alpha = w0[k].distanceTo(w1[k]) / dt
    for (const step of stages) alpha = Math.max(alpha, step.al[k].length())
    alpha *= 2
    const omega = Math.max(w0[k].length(), w1[k].length()) + alpha * dt
    guard(angle <= omega * dt + 1e-8, '扫掠姿态与转速不一致，无法可靠排除旋转切入。')
    return { omega, alpha }
  }
  const a = angular(i),
    b = angular(j)
  const rotation = (k: number) => (k === i ? a.omega : b.omega) * dt
  const shift = accel * dt * dt
  function bounds(rA: number, rB: number) {
    const maxSpeed = speed + rA * a.omega + rB * b.omega
    const bend = accel + rA * (a.alpha + a.omega ** 2) + rB * (b.alpha + b.omega ** 2)
    guard(Number.isFinite(maxSpeed + bend), '角速度或扫掠尺度过大，无法可靠定位碰撞。')
    // If a plate spins about its own normal, all point accelerations
    // perpendicular to the separating axis contribute exactly zero.
    function directional(n: V) {
      let linear = Math.abs(v0.dot(n) - v1.dot(n)) / dt
      for (const step of stages)
        linear = Math.max(linear, Math.abs(step.a[i].dot(n) - (step.a[j]?.dot(n) ?? 0)))
      const rotationTerm = (k: number, m: typeof a, r: number) => {
        if (!r || k < 0) return 0
        const transverse = w0[k].clone().cross(n).length() + m.alpha * dt
        return r * (m.alpha + m.omega * transverse)
      }
      return Math.min(bend, 2 * linear + rotationTerm(i, a, rA) + rotationTerm(j, b, rB))
    }
    return { maxSpeed, bend, directional }
  }
  return { rotation, shift, bounds }
}

const closing = 3e-7
const touch = 2e-8
const depthTolerance = 1e-11
type Read = (t: number) => MotionSample

// The chord of each projected material-point trajectory deviates from
// the actual path by at most M*t*(h-t)/2 given an acceleration bound M.
// Minimising over every pair of support vertices preserves the lower
// bound. Taking this minimum analytically handles either endpoint being
// close to a face without forcing a fixed number of temporal samples.
function lower(a: number, b: number, sag: number) {
  const small = Math.min(a, b)
  const delta = sag - Math.abs(a - b)
  return delta <= 0 ? small : small - (delta * delta) / (4 * sag)
}

// A held contact already has its force in the RK trajectory. The event
// sought here is a *new* support point closing (e.g. tipping to a face).
// Bound every vertex outside the initially loaded feature separately.
function sameSupport(a: MotionSample, b: MotionSample, sag: number) {
  if (a.single && b.single) return true
  if (!a.left || !a.right || !b.left || !b.right) return false
  const n = a.n
  const minA = lowSupport(a.left, n),
    maxB = highSupport(a.right, n)
  const radius = minA - maxB - a.gap
  const minEnd = lowSupport(b.left, n),
    maxEnd = highSupport(b.right, n)
  for (let i = 0; i < a.left.length; i++) {
    const d = a.left[i].dot(n) - minA
    if (d > touch && lower(d + a.gap, b.left[i].dot(n) - maxEnd - radius, sag) < 0) return false
  }
  for (let i = 0; i < a.right.length; i++) {
    const d = maxB - a.right[i].dot(n)
    if (d > touch && lower(d + a.gap, minEnd - b.right[i].dot(n) - radius, sag) < 0) return false
  }
  return true
}

export function intervalImpact(
  read: Read,
  end: number,
  bounds: MotionBounds,
  held = false,
  band = touch,
): number | undefined {
  const a = read(0),
    b = read(end)
  const { bend, maxSpeed } = bounds
  const initial = a.gap <= band && a.vn <= closing
  if (
    initial &&
    held &&
    Math.abs(b.gap) <= touch &&
    Math.abs(b.vn) <= closing &&
    sameSupport(a, b, 0.5 * bend * end ** 2)
  )
    return
  // Ignore the subnanometre numerical drift of a supported configuration.
  // A second feature penetrating below this level has to be isolated.
  const level = Math.min(0, a.gap) - (initial ? 5e-10 : 0)
  const threshold = level - depthTolerance
  let lastClear = 0,
    remaining = 4096
  function locate(high: number) {
    let low = lastClear
    for (let k = 0; k < 52; k++) {
      const t = (low + high) / 2
      if (t === low || t === high) break
      if (read(t).gap > level) low = t
      else high = t
    }
    const hit = read(high)
    // A concealed seam is covered by the adjacent primitive's earlier hit.
    if (hit.local === false) return Infinity
    if (hit.vn >= -closing) {
      guard(
        initial && held && Math.abs(hit.vn) <= 2e-6,
        '检测到接近擦切的穿入，无法可靠分辨接触顺序，请调整几何或降低速度。',
      )
      return Infinity
    }
    guard(
      high > 1e-13 && Math.abs(hit.gap - level) < 1e-8,
      '碰撞时刻或间隙小于可靠分辨率，请检查尺寸和速度。',
    )
    return high
  }
  function visit(l: number, r: number, x: MotionSample, y: MotionSample, depth: number): number | undefined {
    guard(--remaining >= 0 && depth < 57, '连续碰撞检测无法可靠排除转动切入，请简化紧邻面片或减小转速。')
    const h = r - l,
      sag = 0.5 * bend * h * h
    if (x.gap >= level) lastClear = l
    // A fixed separator at either endpoint is sufficient. In particular
    // this does not assume vn has a unique zero between endpoint poses.
    if (x.gap > threshold && y.gap > threshold) {
      if (
        lower(x.gap, y.project(x.n), 0.5 * bounds.directional(x.n) * h * h) > threshold ||
        lower(x.project(y.n), y.gap, 0.5 * bounds.directional(y.n) * h * h) > threshold
      )
        return
      // A common rotating plane can sweep both fixed separators while
      // remaining disjoint. Interpolate the two directions linearly:
      // |n(t)| ≤ 1, n'' = 0, and (n·d)'' = n·d'' + 2 n'·d'.
      // Subtracting the full ball radius also bounds nonunit directions.
      const distance = x.n.distanceTo(y.n)
      const minNorm = Math.sqrt(Math.max(0, 1 - 0.25 * distance ** 2))
      if (minNorm > 0.25 && lower(x.gap, y.gap, sag + h * maxSpeed * distance) > threshold * minNorm) return
      if (
        initial &&
        held &&
        Math.abs(x.gap) <= touch &&
        Math.abs(y.gap) <= touch &&
        Math.abs(x.vn) <= closing &&
        Math.abs(y.vn) <= closing &&
        sameSupport(x, y, sag)
      )
        return
    }
    if (h * maxSpeed <= depthTolerance) {
      if (y.gap <= threshold) return locate(r)
      return
    }
    const mid = (l + r) / 2
    guard(mid > l && mid < r, '轨迹时间分辨率不足，无法定位转动碰撞。')
    const m = read(mid)
    const projectedMid = m.project(x.n)
    const midpointBound = (x.gap + y.project(x.n)) * 0.5 - 0.25 * sag
    guard(projectedMid >= midpointBound - 1e-8, '运动变化超过扫掠包围范围，请降低转速或缩短时间。')
    return visit(l, mid, x, m, depth + 1) ?? visit(mid, r, m, y, depth + 1)
  }
  const time = visit(0, end, a, b, 0)
  if (time !== undefined) return Number.isFinite(time) ? time : undefined
  if (b.gap <= 0 && b.vn < -closing && b.local !== false && b.gap > threshold) return end
}
