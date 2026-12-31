import { Vector3 as V, Quaternion as Q } from 'three'
import type { Scene, Force, SpatialContact, Actuation, XYZ } from './types'
import { guard } from './modBase'
import { moments } from './spatialSchema'
import {
  cross,
  geometry3,
  inertiaProduct,
  initial,
  makeSites,
  vec,
  xyz,
  type Phase3,
  type Patch3,
} from './spatialGeometry'
import { solveCone, type ConeContact } from './frictionCone'

export const touch3 = 2e-8
export const sleep3 = 3e-7
export interface ContactMode {
  site: number
  slip?: V
}
interface End {
  index: number
  d: V
  t: V
  response: V
}
export function bodyQdot(w: V, q: Q) {
  return new Q(w.x / 2, w.y / 2, w.z / 2, 0).multiply(q)
}
const axesOf = (x: V, c: Patch3) => c.axes.map((a) => a.dot(x))
const toWorld = (c: Patch3, d: number[]) => c.axes.reduce((v, a, j) => v.addScaledVector(a, d[j]), new V())
export class Space {
  readonly I: V[]
  readonly sites: ReturnType<typeof makeSites>
  readonly body: Scene['bodies']
  readonly m: number[]
  readonly g: number
  readonly start: Phase3
  readonly frequency: number
  readonly ids: Map<string, number>
  loss = 0
  impacts = 0
  maxError = 0
  penetration = 0
  residual = 0
  momentError = 0
  momentChecks = 0
  reference = 0
  lastImpulse: Map<number, [number, number]> = new Map()
  constructor(public scene: Scene) {
    this.body = structuredClone(scene.bodies)
    this.m = this.body.map((b) => b.mass!)
    this.g = scene.gravity ?? 9.8
    this.I = this.body.map((b) => vec(moments(b)))
    this.start = { b: this.body.map(initial), work: 0, heat: 0 }
    this.sites = makeSites(scene)
    this.ids = new Map(this.body.map((b, i) => [b.id, i]))
    let k = 0
    for (const l of scene.springs ?? []) {
      for (const [id, local] of [
        [l.a, l.localA],
        [l.b, l.localB],
      ] as const)
        if (id) {
          const i = this.ids.get(id)!
          k += l.k * (1 / this.m[i] + vec(local).lengthSq() / Math.min(...xyz(this.I[i])))
        }
    }
    this.frequency = Math.sqrt(k)
  }
  inverse(z: Phase3, i: number, x: V) {
    return inertiaProduct(this.I[i], z.b[i].q, x, true)
  }
  spin(z: Phase3) {
    return z.b.map((b, i) => this.inverse(z, i, b.L))
  }
  contacts(z: Phase3, w = this.spin(z)) {
    return this.sites.map((s) => geometry3(s, z, w))
  }
  kinetic(z: Phase3) {
    return z.b.reduce((a, b, i) => a + (this.m[i] * b.v.lengthSq() + this.inverse(z, i, b.L).dot(b.L)) / 2, 0)
  }
  /** The same Jacobian and inverse mass response act on velocities (impacts)
   * and on their time derivatives (sustained contacts), including off-axis sites. */
  coupled(z: Phase3, patches: Patch3[], free: number[], laws: ConeContact[]) {
    if (!patches.length) return []
    guard(patches.length <= 16, '同时接触点超过 16 个，请简化接触几何。')
    const rows = patches.flatMap((c) =>
      c.axes.map((d) => {
        const end = (i: number, r: V, D: V): End => {
          const t = cross(r, D)
          return { index: i, d: D, t, response: this.inverse(z, i, t) }
        }
        const row = [end(c.i, c.ra, d)]
        if (c.j >= 0) row.push(end(c.j, c.rb, d.clone().negate()))
        return row
      }),
    )
    const W = rows.map((row) =>
      rows.map((other) => {
        let x = 0
        for (const a of row)
          for (const b of other)
            if (a.index === b.index) x += a.d.dot(b.d) / this.m[a.index] + a.t.dot(b.response)
        return x
      }),
    )
    const { lambda, residual } = solveCone(W, free, laws)
    this.residual = Math.max(this.residual, residual)
    return patches.map((c, i) => {
      const l = lambda.slice(3 * i, 3 * i + 3)
      return { total: toWorld(c, l), normal: l[0], tangent: Math.hypot(l[1], l[2]) }
    })
  }
  evaluate(z: Phase3, hold?: ContactMode[]) {
    const w = this.spin(z),
      contacts = this.contacts(z, w)
    const mode =
      hold ??
      contacts.flatMap((c, site): ContactMode[] =>
        c.gap <= touch3 && Math.abs(c.vn) <= sleep3
          ? [{ site, slip: c.vt.length() > sleep3 ? c.vt : undefined }]
          : [],
      )
    const a = z.b.map(() => new V()),
      tau = z.b.map(() => new V()),
      forces: Force[][] = z.b.map(() => [])
    function apply(i: number, d: V, label: string, arm?: V) {
      if (i < 0 || !d.lengthSq()) return
      a[i].add(d)
      if (arm) tau[i].add(cross(arm, d))
      forces[i].push({
        label,
        fx: d.x,
        fy: d.y,
        fz: d.z,
        ...(arm ? { at: xyz(z.b[i].p.clone().add(arm)) } : {}),
      })
    }
    let power = 0,
      heatRate = 0,
      U = 0,
      Us = 0
    z.b.forEach((b, i) => {
      const f = vec(this.body[i].push),
        t = vec(this.body[i].moment)
      apply(i, new V(0, -this.m[i] * this.g, 0), 'G')
      apply(i, f, 'F')
      tau[i].add(t)
      power += f.dot(b.v) + t.dot(w[i])
      U += this.m[i] * this.g * b.p.y
    })
    const springs =
      this.scene.springs?.map((l) => {
        const i = this.ids.get(l.a)!,
          j = l.b ? this.ids.get(l.b)! : -1
        const ra = vec(l.localA).applyQuaternion(z.b[i].q),
          rb = j < 0 ? new V() : vec(l.localB).applyQuaternion(z.b[j].q)
        const A = z.b[i].p.clone().add(ra),
          B = j < 0 ? vec(l.anchor) : z.b[j].p.clone().add(rb)
        const d = B.sub(A),
          L = d.length(),
          ext = L - l.rest
        guard(L > 1e-10 || !l.rest, '弹簧两端重合，无法唯一确定受力方向。')
        const T = l.k * ext
        Us += (T * ext) / 2
        const f = d.multiplyScalar(T / (L || 1))
        apply(i, f, 'Fₛ', ra)
        apply(j, f.clone().negate(), 'Fₛ', rb)
        return { ext, T }
      }) ?? []
    const alpha = () => tau.map((t, i) => this.inverse(z, i, t.clone().sub(cross(w[i], z.b[i].L))))
    const freeAlpha = alpha()
    const patches = mode.map((m) => contacts[m.site])
    const free: number[] = [],
      laws: ConeContact[] = []
    patches.forEach((c, i) => {
      const { i: A, j: B, pair } = c
      const r = c.bias
        .clone()
        .addScaledVector(a[A], 1 / this.m[A])
        .add(cross(freeAlpha[A], c.ra))
      if (B >= 0) r.addScaledVector(a[B], -1 / this.m[B]).sub(cross(freeAlpha[B], c.rb))
      const u = axesOf(r, c)
      u[0] += c.nd.dot(c.u)
      free.push(...u)
      const before = mode[i].slip
      // Keep the incoming branch through integration trials crossing zero.
      // The accepted step will be shortened at the first slip reversal.
      const slip = before && (before.dot(c.vt) > 0 && c.vt.length() > 1e-10 ? c.vt : before)
      laws.push({
        mu: pair.mu,
        staticMu: pair.muStatic,
        slide: slip ? [c.axes[1].dot(slip), c.axes[2].dot(slip)] : undefined,
      })
    })
    const loads = this.coupled(z, patches, free, laws)
    loads.forEach(({ total }, k) => {
      const c = patches[k]
      apply(c.i, total, '接触力', c.ra)
      apply(c.j, total.clone().negate(), '接触力', c.rb)
      heatRate -= total.dot(c.vt)
    })
    a.forEach((d, i) => d.divideScalar(this.m[i]))
    const al = loads.length ? alpha() : freeAlpha
    const support = loads.map((l, k) => {
      const c = patches[k]
      const dv = c.bias.clone().add(a[c.i]).add(cross(al[c.i], c.ra))
      if (c.j >= 0) dv.sub(a[c.j]).sub(cross(al[c.j], c.rb))
      const tangent = dv.addScaledVector(c.n, -c.n.dot(dv))
      const rolls = (i: number) => cross(w[i], c.n).length() + cross(al[i], c.n).length() > 1e-7
      const rotating = rolls(c.i) || (c.j >= 0 && rolls(c.j))
      const type: SpatialContact['mode'] =
        !c.pair.mu && !c.pair.muStatic
          ? 'smooth'
          : mode[k].slip || tangent.length() > 1e-6
            ? 'slide'
            : rotating
              ? 'roll'
              : 'stick'
      return { ...l, c, mode: type, site: mode[k].site, tangentRate: tangent }
    })
    const K = this.kinetic(z)
    return {
      w,
      mode,
      contacts,
      a,
      al,
      tau,
      forces,
      K,
      U,
      Us,
      energy: K + U + Us,
      power,
      heatRate,
      springs,
      support,
    }
  }
  actuate(z: Phase3, a: Actuation) {
    const i = this.ids.get(a.body)!,
      b = z.b[i],
      load = this.body[i]
    if (a.push) load.push = a.push
    if (a.moment) load.moment = a.moment
    const K = this.kinetic(z),
      J = vec(a.impulse)
    b.v.addScaledVector(J, 1 / this.m[i])
    b.L.add(vec(a.angularImpulse)).add(cross(vec(a.local).applyQuaternion(b.q), J))
    z.work += this.kinetic(z) - K
  }
  impact(z: Phase3) {
    const involved = this.contacts(z).filter((c) => c.gap <= touch3)
    if (!involved.some((p) => p.vn < -sleep3)) return
    const free = involved.flatMap((c) => [
      c.vn + c.pair.restitution * Math.min(0, c.vn),
      c.axes[1].dot(c.u),
      c.axes[2].dot(c.u),
    ])
    const loads = this.coupled(
      z,
      involved,
      free,
      involved.map((c) => ({ mu: c.pair.mu })),
    )
    const before = this.kinetic(z)
    const linear = new V(),
      angular = new V()
    let lp = 1,
      lh = 1
    const kick = (i: number, r: V, J: V) => {
      if (i < 0) return
      const dL = cross(r, J),
        orbital = cross(z.b[i].p, J)
      z.b[i].v.addScaledVector(J, 1 / this.m[i])
      z.b[i].L.add(dL)
      linear.add(J)
      angular.add(orbital).add(dL)
      lp += J.length()
      lh += orbital.length() + dL.length()
    }
    const sums = new Map<number, [number, number]>()
    const hits: SpatialContact[] = []
    let closed = true
    loads.forEach(({ total, normal, tangent }, k) => {
      if (normal <= 0) return
      const c = involved[k],
        index = c.index
      kick(c.i, c.ra, total)
      kick(c.j, c.rb, total.clone().negate())
      if (c.j < 0) closed = false
      const [n, t] = sums.get(index) ?? [0, 0]
      sums.set(index, [n + normal, t + tangent])
      hits.push({
        pair: index,
        point: xyz(c.point),
        normal: xyz(c.n),
        force: [0, 0, 0],
        impulse: xyz(total),
        slip: c.vt.length(),
        mode: 'impact',
      })
    })
    guard(hits.length, '无法确定触碰瞬间的冲量，请核对接近速度。')
    if (closed) {
      const err = Math.max(linear.length() / lp, angular.length() / lh)
      guard(err < 1e-7, '自由碰撞的线动量或角动量校验失败。')
      this.momentChecks++
      this.momentError = Math.max(this.momentError, err)
    }
    const loss = before - this.kinetic(z)
    guard(loss >= -1e-9 * (1 + before), '当前恢复条件与摩擦耦合造成净增能，无法可靠求解。')
    this.loss += Math.max(0, loss)
    this.impacts++
    for (const [i, value] of sums) this.lastImpulse.set(i, value)
    return { hits, loss: Math.max(0, loss), sums }
  }
}
export type Dynamics3 = ReturnType<Space['evaluate']>
export type Impact3 = ReturnType<Space['impact']>
export const globalMomentum = (z: Phase3, mass: number[]) => {
  const p = new V(),
    L = new V()
  z.b.forEach((b, i) => {
    p.addScaledVector(b.v, mass[i])
    L.add(b.L).addScaledVector(cross(b.p, b.v), mass[i])
  })
  return { p: xyz(p) as XYZ, L: xyz(L) as XYZ }
}
