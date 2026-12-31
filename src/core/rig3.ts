import { Vector3 as V } from 'three'
import type { Scene, XYZ } from './types'
import { guard } from './modBase'
import { cross, vec, tangentAxes, type Phase3 } from './spatialGeometry'
import { ropeGeometry, type RopePath } from './ropePath'

export type Term3 = { index: number; d: V; t: V; arm: V }
export type Row3 = Term3[]
export const term = (index: number, arm: V, d: V): Term3 => ({ index, arm, d, t: cross(arm, d) })
export const couple = (index: number, t: V): Term3 => ({ index, arm: new V(), d: new V(), t })
const axes = [new V(1, 0, 0), new V(0, 1, 0), new V(0, 0, 1)]
const zero = new V()
export interface RigRow {
  name: string
  index: number
  kind: 'rope' | 'joint' | 'axis'
  row: Row3
  gap: number
  speed: number
  bias: number
  fixed: boolean
  route?: { path: RopePath; wrap: number; turnRate: number; k?: number }
}
export type RigState = { joints: RigRow[]; ropes: RigRow[] }
export function rigAt(s: Scene, ids: Map<string, number>, z: Phase3, w: V[]): RigState {
  const joints: RigRow[] = [],
    ropes: RigRow[] = []
  function end(id?: string, local?: XYZ, anchor?: XYZ) {
    if (!id) return { i: -1, x: vec(anchor), r: zero, v: zero, bias: zero }
    const i = ids.get(id)!,
      b = z.b[i],
      r = vec(local).applyQuaternion(b.q),
      spin = cross(w[i], r)
    return { i, r, x: b.p.clone().add(r), v: b.v.clone().add(spin), bias: cross(w[i], spin) }
  }
  type End = ReturnType<typeof end>
  function segment(a: End, b: End) {
    const n = b.x.clone().sub(a.x),
      len = n.length()
    guard(len > 1e-8, '绳段或连杆两端重合，方向不确定，请调整绳路点或观察时长。')
    n.divideScalar(len)
    const dv = a.v.clone().sub(b.v),
      speed = dv.dot(n)
    const bias = n.dot(a.bias) - n.dot(b.bias) - dv.addScaledVector(n, -speed).lengthSq() / len
    const row: Row3 = []
    if (a.i >= 0) row.push(term(a.i, a.r, n))
    if (b.i >= 0) row.push(term(b.i, b.r, n.clone().negate()))
    return { len, speed, bias, row }
  }
  s.ropes?.forEach((r, index) => {
    const points = r.points.map((p) => {
      const node = end(p.body, p.local, p.anchor)
      const axis = p.axis ? vec(p.axis) : undefined
      if (axis && node.i >= 0) axis.applyQuaternion(z.b[node.i].q)
      return { ...node, axis, omega: w[node.i] }
    })
    const { spans, path, wrap, turnRate } = ropeGeometry(r, points)
    const rec: RigRow = {
      name: r.id,
      index,
      kind: 'rope',
      gap: r.length - path.length,
      route: { path, wrap, turnRate, k: r.k },
      speed: 0,
      bias: 0,
      row: [],
      fixed: points.some((p) => p.i < 0),
    }
    for (const [k, g] of spans.entries()) {
      const a = points[k],
        b = points[k + 1]
      // Contact migration on each rim changes tangent length and arc length
      // by opposite amounts. The two rim torques about the wheel axis also
      // cancel. Keep both true contact arms for forces, impulses and display.
      rec.speed += g.t.dot(a.v) - g.t.dot(b.v)
      rec.bias += g.t.dot(a.bias) - g.t.dot(b.bias) + g.rate.dot(a.v) - g.rate.dot(b.v)
      if (a.i >= 0) rec.row.push(term(a.i, a.r.clone().add(g.da), g.t))
      if (b.i >= 0) rec.row.push(term(b.i, b.r.clone().add(g.db), g.t.clone().negate()))
    }
    ropes.push(rec)
  })
  s.joints?.forEach((j, index) => {
    const a = end(j.a, j.localA),
      b = end(j.b, j.localB, j.anchor)
    const info = { name: j.id, index, fixed: b.i < 0 }
    if (j.kind === 'rod') {
      const g = segment(a, b)
      joints.push({ ...info, ...g, kind: 'joint', gap: j.length! - g.len })
      return
    }
    for (const u of axes) {
      const row = [term(a.i, a.r, u)]
      if (b.i >= 0) row.push(term(b.i, b.r, u.clone().negate()))
      joints.push({
        ...info,
        kind: 'joint',
        row,
        gap: u.dot(a.x) - u.dot(b.x),
        speed: u.dot(a.v) - u.dot(b.v),
        bias: u.dot(a.bias) - u.dot(b.bias),
      })
    }
    if (j.kind !== 'hinge') return
    const n = vec(j.axisA).normalize().applyQuaternion(z.b[a.i].q),
      m = vec(j.axisB).normalize()
    if (b.i >= 0) m.applyQuaternion(z.b[b.i].q)
    guard(n.dot(m) > 0.99, j.id + ' 的两端铰链轴在世界坐标中必须同向。')
    const rel = w[a.i].clone().sub(w[b.i] ?? zero),
      nd = cross(w[a.i], n),
      err = cross(m, n)
    for (const u of tangentAxes(n).slice(1)) {
      const row = [couple(a.i, u)]
      if (b.i >= 0) row.push(couple(b.i, u.clone().negate()))
      joints.push({
        ...info,
        kind: 'axis',
        row,
        gap: u.dot(err),
        speed: u.dot(rel),
        bias: -rel.dot(n) * nd.dot(u),
      })
    }
  })
  return { joints, ropes }
}
export function checkInitial(r: RigState) {
  for (const j of r.joints) {
    guard(Math.abs(j.gap) < 1e-8, j.name + ' 初始两端不重合、连杆长度不符或铰链轴不一致。请核对世界坐标。')
    guard(Math.abs(j.speed) < 1e-7, j.name + ' 初始速度违反关节约束。请按刚体运动指定速度或用定时冲量。')
  }
  for (const l of r.ropes) if (!l.route?.k) guard(l.gap >= -1e-8, l.name + ' 初始绳路超过给定绳长。')
}
export function rigDemand(j: RigRow, force: V[], mass: number[], alpha: V[]) {
  let a = j.bias
  for (const p of j.row) a += p.d.dot(force[p.index]) / mass[p.index] + p.t.dot(alpha[p.index])
  // Critically damp only accumulated constraint drift, never pull a slack cable.
  return a + 30 * j.speed + 225 * j.gap
}
export function rigErrors(r: RigState) {
  let error = 0
  for (const j of r.joints) error = Math.max(error, Math.abs(j.gap), Math.abs(j.speed))
  for (const l of r.ropes) if (!l.route?.k) error = Math.max(error, -l.gap)
  return error
}
