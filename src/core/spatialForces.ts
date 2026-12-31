import { Vector3 as V, Quaternion as Q } from 'three'
import type { Scene, Force, SpatialContact, Actuation, XYZ, ConstraintImpulse } from './types'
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
import { rigAt, rigDemand, checkInitial, type RigState } from './rig3'
import { contactSystem, type ContactInput } from './contactSystem'
import { pressureAt, deform, tangentialSpin } from './compliance'

export const touch3 = 2e-8
export const sleep3 = 3e-7
export interface ContactMode {
  site: number
  slip?: V
  roll?: V
}
export type Modes = ContactMode[] & { taut?: number[] }
export function bodyQdot(w: V, q: Q) {
  return new Q(w.x / 2, w.y / 2, w.z / 2, 0).multiply(q)
}
const axesOf = (x: V, c: Patch3) => c.axes.map((a) => a.dot(x))
export class Space {
  readonly I: V[]
  readonly sites: ReturnType<typeof makeSites>
  readonly body: Scene['bodies']
  readonly m: number[]
  readonly g: number
  readonly start: Phase3
  readonly frequency: number
  readonly ids: Map<string, number>
  maxRigError = 0
  maxRopeError = 0
  maxCompression = 0
  lastRopeImpulse = new Map<number, number>()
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
    checkInitial(this.rig(this.start))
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
    // Every incident segment contributes at most one unit of force. The
    // change of wrap cancels the torque of the two tangent forces at a wheel.
    for (const r of scene.ropes ?? [])
      if (r.k) {
        const extent = this.body.map(() => ({ force: 0, moment: 0 }))
        r.points.forEach((p, i) => {
          if (!p.body) return
          const e = extent[this.ids.get(p.body)!],
            count = i && i + 1 < r.points.length ? 2 : 1
          e.force += count
          e.moment += count * vec(p.local).length()
        })
        extent.forEach((e, i) => {
          k += r.k! * (e.force ** 2 / this.m[i] + e.moment ** 2 / Math.min(...xyz(this.I[i])))
        })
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
    return this.sites.map((s) => deform(geometry3(s, z, w), w))
  }
  rig(z: Phase3, w = this.spin(z)) {
    return rigAt(this.scene, this.ids, z, w)
  }
  closing(z: Phase3) {
    const rig = this.rig(z)
    return (
      rig.ropes.some((r) => !r.route?.k && r.gap <= touch3 && r.speed < -sleep3) ||
      rig.joints.some((r) => Math.abs(r.speed) > sleep3) ||
      this.contacts(z).some((c) => !c.pair.material && c.gap <= touch3 && c.vn < -sleep3)
    )
  }
  kinetic(z: Phase3) {
    return z.b.reduce((a, b, i) => a + (this.m[i] * b.v.lengthSq() + this.inverse(z, i, b.L).dot(b.L)) / 2, 0)
  }
  evaluate(z: Phase3, hold?: Modes) {
    const w = this.spin(z),
      contacts = this.contacts(z, w),
      rig = this.rig(z, w)
    const selected: RigState = {
      joints: rig.joints,
      ropes: hold?.taut
        ? hold.taut.map((i) => rig.ropes[i])
        : rig.ropes.filter((r) => !r.route?.k && r.gap <= touch3 && Math.abs(r.speed) <= sleep3),
    }
    const mode: Modes =
      hold ??
      contacts.flatMap((c, site): ContactMode[] => {
        const on = c.pair.material
          ? c.gap < -1e-11 || (c.gap <= 1e-10 && c.vn <= 1e-11)
          : c.gap <= touch3 && Math.abs(c.vn) <= sleep3
        if (!on) return []
        const omega = c.pair.rollingResistance ? tangentialSpin(c, w) : undefined
        return [
          {
            site,
            slip: c.vt.length() > sleep3 ? c.vt : undefined,
            roll: omega && omega.length() > sleep3 ? omega : undefined,
          },
        ]
      })
    if (!hold) mode.taut = selected.ropes.map((r) => r.index)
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
    let Urope = 0
    const ropeForce = rig.ropes.map((r) => {
      const k = r.route?.k
      if (!k || r.gap >= 0) return 0
      const T = -k * r.gap
      Urope -= 0.5 * T * r.gap
      for (const e of r.row) apply(e.index, e.d.clone().multiplyScalar(T), 'T', e.arm)
      return T
    })
    const alpha = () => tau.map((t, i) => this.inverse(z, i, t.clone().sub(cross(w[i], z.b[i].L))))
    const patches = mode.map((m) => contacts[m.site])
    let Uc = 0,
      materialRate = 0,
      rollingRate = 0
    const pressure = patches.map((c) => {
      if (!c.pair.material) return undefined
      const p = pressureAt(c)
      Uc += p.stored
      materialRate += p.dissipated
      const f = c.n.clone().multiplyScalar(p.force)
      apply(c.i, f, '接触力', c.ra)
      apply(c.j, f.clone().negate(), '接触力', c.rb)
      return p.force
    })
    const freeAlpha = alpha()
    const input: ContactInput[] = patches.map((c, i) => {
      const { i: A, j: B, pair } = c
      const r = c.bias
        .clone()
        .addScaledVector(a[A], 1 / this.m[A])
        .add(cross(freeAlpha[A], c.ra))
      if (B >= 0) r.addScaledVector(a[B], -1 / this.m[B]).sub(cross(freeAlpha[B], c.rb))
      const free = axesOf(r, c)
      free[0] += c.nd.dot(c.u)
      const branch = (before: V | undefined, current: V): [number, number] | undefined => {
        if (!before) return
        const dir = before.dot(current) > 0 && current.length() > 1e-10 ? current : before
        return [c.axes[1].dot(dir), c.axes[2].dot(dir)]
      }
      let roll: ContactInput['roll']
      if (pair.rollingResistance) {
        const rel = w[A].clone(),
          rate = freeAlpha[A].clone()
        if (B >= 0) {
          rel.sub(w[B])
          rate.sub(freeAlpha[B])
        }
        rate.addScaledVector(c.nd, -c.n.dot(rel))
        roll = { rate: axesOf(rate, c).slice(1), slide: branch(mode[i].roll, tangentialSpin(c, w)) }
      }
      return {
        c,
        free,
        roll,
        pressure: pressure[i],
        law: { mu: pair.mu, staticMu: pair.muStatic, slide: branch(mode[i].slip, c.vt) },
      }
    })
    const links = [...selected.joints, ...selected.ropes]
    const { loads, reactions } = contactSystem(
      this,
      z,
      input,
      selected,
      links.map((r) => rigDemand(r, a, this.m, freeAlpha)),
    )
    const jointForce = this.scene.joints?.map(() => new V()) ?? [],
      jointMoment = jointForce.map(() => new V())
    links.forEach((r, k) => {
      const h = reactions[k]
      if (r.kind === 'rope') ropeForce[r.index] = h
      if (r.kind === 'joint') jointForce[r.index].addScaledVector(r.row[0].d, h)
      if (r.kind === 'axis') jointMoment[r.index].addScaledVector(r.row[0].t, h)
      for (const e of r.row) {
        if (r.kind === 'axis') tau[e.index].addScaledVector(e.t, h)
        else if (r.kind === 'rope') apply(e.index, e.d.clone().multiplyScalar(h), 'T', e.arm)
      }
    })
    jointForce.forEach((f, index) => {
      const row = selected.joints.find((j) => j.index === index && j.kind === 'joint')!.row
      apply(row[0].index, f, 'R', row[0].arm)
      if (row[1]) apply(row[1].index, f.clone().negate(), 'R', row[1].arm)
    })
    loads.forEach(({ total, torque }, k) => {
      const c = patches[k]
      const f = pressure[k] === undefined ? total : total.clone().addScaledVector(c.n, -pressure[k]!)
      apply(c.i, f, '接触力', c.ra)
      apply(c.j, f.clone().negate(), '接触力', c.rb)
      tau[c.i].add(torque)
      if (c.j >= 0) tau[c.j].sub(torque)
      if (c.pair.rollingResistance) rollingRate -= torque.dot(tangentialSpin(c, w))
      heatRate -= total.dot(c.vt)
    })
    a.forEach((d, i) => d.divideScalar(this.m[i]))
    const al = loads.length || links.length ? alpha() : freeAlpha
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
      energy: K + U + Us + Uc + Urope,
      Urope,
      Uc,
      materialRate,
      rollingRate,
      rig,
      ropeForce,
      jointForce,
      jointMoment,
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
    const involved = this.contacts(z).filter((c) => !c.pair.material && c.gap <= touch3)
    const rig = this.rig(z)
    rig.ropes = rig.ropes.filter((r) => !r.route?.k && r.gap <= touch3)
    if (
      !involved.some((c) => c.vn < -sleep3) &&
      !rig.ropes.some((r) => r.speed < -sleep3) &&
      !rig.joints.some((r) => Math.abs(r.speed) > sleep3)
    )
      return
    const links = [...rig.joints, ...rig.ropes]
    const { loads, reactions } = contactSystem(
      this,
      z,
      involved.map((c) => ({
        c,
        free: [c.vn + c.pair.restitution * Math.min(0, c.vn), c.axes[1].dot(c.u), c.axes[2].dot(c.u)],
        law: { mu: c.pair.mu },
      })),
      rig,
      links.map((r) => r.speed),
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
    let closed = true,
      projected = 0
    const constraints: ConstraintImpulse[] = [],
      tight: number[] = []
    links.forEach((r, k) => {
      const h = reactions[k]
      if (!h) return
      if (r.fixed) closed = false
      if (r.kind === 'rope') {
        this.lastRopeImpulse.set(r.index, h)
        if (h > 1e-10) tight.push(r.index)
      } else projected -= 0.5 * h * r.speed
      for (const e of r.row) {
        if (r.kind === 'axis') {
          const M = e.t.clone().multiplyScalar(h)
          z.b[e.index].L.add(M)
          angular.add(M)
          lh += M.length()
        } else {
          const J = e.d.clone().multiplyScalar(h)
          kick(e.index, e.arm, J)
          constraints.push({
            id: r.name,
            body: this.body[e.index].id,
            point: xyz(z.b[e.index].p.clone().add(e.arm)),
            impulse: xyz(J),
          })
        }
      }
    })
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
    guard(hits.length || reactions.some((x) => Math.abs(x) > 0), '无法确定触碰瞬间的冲量，请核对接近速度。')
    if (closed) {
      const err = Math.max(linear.length() / lp, angular.length() / lh)
      guard(err < 1e-7, '自由碰撞的线动量或角动量校验失败。')
      this.momentChecks++
      this.momentError = Math.max(this.momentError, err)
    }
    // An ideal pin does no work. Correct work of a simultaneous imposed
    // kick for its component blocked by that pin.
    z.work -= projected
    const loss = before - this.kinetic(z) - projected
    guard(loss >= -1e-9 * (1 + before), '当前恢复条件与摩擦耦合造成净增能，无法可靠求解。')
    this.loss += Math.max(0, loss)
    if (hits.length) this.impacts++
    for (const [i, value] of sums) this.lastImpulse.set(i, value)
    return { hits, constraints, tight, loss: Math.max(0, loss), sums }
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
