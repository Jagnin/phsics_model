import { Quaternion, Vector3 as V } from 'three'
import type { Frame, Rope3, Scene, XYZ } from './types'
import { guard } from './modBase'
import { cross, vec, xyz } from './spatialGeometry'

export type RopePath = NonNullable<Frame['ropePaths']>[number]
export type RoutePoint = {
  x: V
  v: V
  axis?: V
  omega?: V
}
type Rim = { x: V; n: V; r: number; i: number }
type Span = { a: V; b: V; da: V; db: V; t: V; rate: V }
const eps = 1e-8
const zero = new V()
const sub = (a: V, b: V) => a.clone().sub(b)

// For two disks in different planes, their common points, if any, lie
// along the line of intersection of the two planes. Test the two chords.
function overlap(a: Rim, b: Rim) {
  const d = sub(b.x, a.x)
  if (d.length() > a.r + b.r + eps) return false
  const u = cross(a.n, b.n)
  if (u.length() < eps) return Math.abs(a.n.dot(d)) < eps
  u.normalize()
  const m = cross(u, a.n)
  const x = b.n.dot(d) / b.n.dot(m)
  if (Math.abs(x) > a.r + eps) return false
  const h2 = sub(d, m.multiplyScalar(x)).cross(u).lengthSq()
  if (h2 > (b.r + eps) ** 2) return false
  return (
    Math.abs(d.dot(u)) <=
    Math.sqrt(Math.max(0, a.r * a.r - x * x)) + Math.sqrt(Math.max(0, b.r * b.r - h2)) + eps
  )
}
function obstructs(rim: Rim, span: Span) {
  const D = sub(span.b, span.a),
    rel = sub(rim.x, span.a)
  const h = rel.dot(rim.n),
    normal = D.dot(rim.n)
  let t: number
  if (Math.abs(normal) < eps) {
    if (Math.abs(h) > eps) return false
    t = Math.max(0, Math.min(1, rel.dot(D) / D.lengthSq()))
  } else {
    t = h / normal
    if (t < 0 || t > 1) return false
  }
  return rel.addScaledVector(D, -t).length() <= rim.r + eps
}

/**
 * n is the signed wheel axis, h=R n. For an oriented tangent t the
 * radius to the contact point is t × h. Thus D = L t + t × (hA - hB).
 * This also covers oblique wheels with a common tangent in both grooves.
 * A point guide has h=0. The derivative is analytic, including moving axes.
 */
export function ropeGeometry(r: Rope3, points: RoutePoint[]) {
  const rims: Rim[] = []
  const h = points.map((p, i) => {
    const node = r.points[i]
    if (node.radius === undefined && node.axis === undefined && node.sense === undefined) return zero
    guard(i > 0 && i + 1 < points.length, r.id + ' 的滑轮须放在两端之间。')
    guard(
      node.radius !== undefined && node.radius >= 1e-5 && node.radius <= 1e5,
      r.id + ' 的轮槽半径必须为正。',
    )
    guard(
      p.axis && p.axis.length() > eps && (node.sense === 1 || node.sense === -1),
      r.id + ' 需要非零滑轮轴向与明确绕向。',
    )
    const n = p.axis.clone().normalize().multiplyScalar(node.sense)
    const wheel = { x: p.x, n, r: node.radius, i }
    guard(!rims.some((other) => overlap(other, wheel)), r.id + ' 的滑轮相交或相切，请调整轮心、轴向或半径。')
    rims.push(wheel)
    return n.clone().multiplyScalar(node.radius)
  })
  const dh = points.map((p, i) => (p.omega && h[i] !== zero ? cross(p.omega, h[i]) : zero))
  const spans: Span[] = []
  let length = 0,
    turnRate = 0
  for (let j = 1; j < points.length; j++) {
    const i = j - 1,
      A = points[i],
      B = points[j]
    const D = sub(B.x, A.x),
      d2 = D.lengthSq()
    const H = sub(h[i], h[j]),
      L2 = d2 - H.lengthSq()
    guard(d2 > eps * eps, '绳段或连杆两端重合，方向不确定，请调整绳路点或观察时长。')
    guard(
      L2 > Math.max(eps * eps, 1e-14 * d2),
      r.id + ' 第 ' + j + ' 段无法作出有效切线。请检查端点是否位于轮内或过近。',
    )
    const L = Math.sqrt(L2)
    const t = cross(H, D).addScaledVector(D, L).divideScalar(d2)
    const label = r.id + ' 第 ' + j + ' 段偏离轮槽平面，请核对轴向、轮心和各端点的空间运动。'
    for (const k of [i, j]) if (h[k] !== zero) guard(Math.abs(t.dot(h[k])) <= eps * h[k].length(), label)
    guard(Math.abs(t.lengthSq() - 1) < 1e-9, label)
    const dD = sub(B.v, A.v),
      dH = sub(dh[i], dh[j]),
      q = D.dot(dD)
    const dL = (q - H.dot(dH)) / L
    const rate = cross(dH, D)
      .add(cross(H, dD))
      .addScaledVector(dD, L)
      .addScaledVector(D, dL)
      .addScaledVector(t, -2 * q)
      .divideScalar(d2)
    turnRate = Math.max(turnRate, rate.length(), Math.abs(dL) / L)
    const da = cross(t, h[i]),
      db = cross(t, h[j])
    const a = A.x.clone().add(da),
      b = B.x.clone().add(db)
    guard(Math.abs(a.distanceTo(b) - L) < 1e-8 * (1 + L), r.id + ' 的切线长度不可靠，请核对模型尺度。')
    spans.push({ a, b, da, db, t, rate })
    length += L
  }
  let wrap = 0
  const arcs = rims.map((wheel) => {
    const { x, n, r: radius, i } = wheel
    const entry = spans[i - 1],
      exit = spans[i]
    const u = entry.db,
      v = exit.da
    const theta = Math.atan2(n.dot(cross(u, v)), u.dot(v))
    guard(
      Math.abs(theta) > 1e-7,
      r.id + ' 第 ' + (i + 1) + ' 个绳路点的包角接近零或一整圈，绕向分支不确定。请调整导向点。',
    )
    const angle = theta > 0 ? theta : theta + 2 * Math.PI
    for (let j = 0; j < spans.length; j++) {
      if (j === i - 1 || j === i) continue
      guard(
        !obstructs(wheel, spans[j]),
        r.id + ' 第 ' + (j + 1) + ' 绳段穿过其他滑轮，请补充或调整绕绳路径。',
      )
    }
    length += angle * radius
    wrap += angle
    return { point: i, axis: xyz(n), radius, center: xyz(x), angle, start: xyz(entry.b), end: xyz(exit.a) }
  })
  guard(Number.isFinite(length) && Number.isFinite(turnRate), '绳路长度或方向变化率异常，请检查单位和位置。')
  const path: RopePath = {
    id: r.id,
    length,
    arcs,
    segments: spans.map((g) => ({ a: xyz(g.a), b: xyz(g.b) })),
  }
  return { path, spans, wrap, turnRate }
}

/** Initial world geometry for a draft. No simulation or precomputed animation. */
export function initialRopePath(s: Scene, r: Rope3): RopePath {
  guard(r.points.length >= 2 && r.points.length <= 24, '请给出 2 至 24 个有序绳路点。')
  function position(
    id: string | undefined,
    local: XYZ | undefined,
    anchor: XYZ | undefined,
    axis: XYZ | undefined,
  ) {
    if (!id) {
      guard(anchor, '固定绳路点须给出世界坐标。')
      return { x: vec(anchor), v: zero, axis: axis ? vec(axis) : undefined }
    }
    const b = s.bodies.find((k) => k.id === id)
    guard(b?.center, '绳路点找不到物体 ' + id + ' 或质心位置缺失。')
    const q = new Quaternion(...(b.quaternion ?? [0, 0, 0, 1])).normalize()
    return {
      x: vec(local).applyQuaternion(q).add(vec(b.center)),
      v: zero,
      axis: axis ? vec(axis).applyQuaternion(q) : undefined,
    }
  }
  return ropeGeometry(
    r,
    r.points.map((p) => position(p.body, p.local, p.anchor, p.axis)),
  ).path
}
