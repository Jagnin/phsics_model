import type { Scene, Body, Force, Frame, State } from './types'
import { inertia, strikeGap } from './mechanismSchema'
import { constrained, type Row } from './constraintKernel'
import { guard } from './modBase'
import { radians, pointAt, section } from './track'
import { suffix } from './stageSchema'

export type Motion = { q: number[]; v: number[]; work: number; heat: number }
export type Mode = { active: Set<string>; slide: number[] }
export type Constraint = Row & {
  gap: number
  normal?: [number, number]
  strike?: number
  coupling?: number
  roll?: number
}
type Pos = {
  x: number
  y: number
  u: number
  w: number
  k: number
  vx: number
  vy: number
  bx: number
  by: number
  arm: number
  angle: number
}
export const dot = (a: number[], b: number[]) => a.reduce((s, x, j) => s + x * b[j], 0)
export const sigma = (b: Body) => (b.support === 'right' ? -1 : 1)
export const sumLength = (b: Body) => b.track?.reduce((s, t) => s + t.length, 0) ?? 0
export const unilateral = (b: Body) => (b.support ? b.support !== 'guide' : !!b.rolling)
export const touch = 2e-9

// A fixed three-slot block per body avoids changing indices during launch.
// A path uses s and φ, a free body x, y and φ, and a pin only φ.
export class Machine {
  bodies: Body[]
  m: number[] = []
  start: Motion
  g: number
  cut = new Set<string>()
  released = new Map<number, number>()
  sides: number[]
  zones: (ReturnType<typeof section> | undefined)[]
  lookup = new Map<string, number>()
  reference = 0
  loss = 0
  removed = 0
  impulseWork = 0
  impacts = 0
  impulses = new Map<number, { normal: number; tangent: number }>()
  error = 0
  closure = 0
  forceError = 0
  momentumError?: number
  omega = 0
  constructor(public scene: Scene) {
    this.bodies = structuredClone(scene.bodies)
    this.g = scene.gravity ?? 9.8
    const q: number[] = [],
      v: number[] = []
    this.sides = this.bodies.map((b) => (b.speed! < 0 ? -1 : 1))
    this.zones = this.bodies.map((b, i) => (b.track ? section(b, 0, this.sides[i]) : undefined))
    this.bodies.forEach((b, i) => {
      this.lookup.set(b.id, i)
      const m = b.mass!,
        I = inertia(b) + m * (b.offset ?? 0) ** 2
      this.m.push(m, m, I || 1)
      const heading = radians(b.angle ?? 0),
        plane = b.motion === 'plane'
      q.push(plane ? (b.x ?? 0) : 0, plane ? (b.y ?? 0) : 0, radians(b.rotation ?? 0))
      v.push(
        plane ? b.speed! * Math.cos(heading) : (b.speed ?? 0),
        plane ? b.speed! * Math.sin(heading) : 0,
        b.rolling ? (-sigma(b) * b.speed!) / b.radius! : (b.spin ?? 0),
      )
      if (b.offset)
        this.omega = Math.max(
          this.omega,
          Math.sqrt(((m * this.g + Math.hypot(b.fx ?? 0, b.fy ?? 0)) * Math.abs(b.offset)) / I),
        )
    })
    this.start = { q, v, work: 0, heat: 0 }
    let stiffness = 0
    for (const c of this.cords(this.start)) {
      const l = scene.couplings![c.coupling!]
      if (l.kind === 'spring') stiffness += l.k! * c.j.reduce((s, x, k) => s + (x * x) / this.m[k], 0)
      else if (l.kind === 'joint')
        guard(Math.abs(dot(c.j, v)) < 1e-8, '初速度不符合 ' + l.id + ' 的传动比约束。请核对倍率和方向。')
    }
    this.omega = Math.max(this.omega, Math.sqrt(stiffness))
  }
  zero() {
    return this.m.map(() => 0)
  }
  index(id: string) {
    return this.lookup.get(id)!
  }
  pos(z: Motion, i: number, d = 0): Pos {
    const b = this.bodies[i],
      j = 3 * i,
      s = z.q[j],
      v = z.v[j],
      phi = z.q[j + 2],
      w0 = z.v[j + 2]
    const arm = (b.offset ?? 0) + d
    const pt = b.motion === 'path' ? (this.zones[i]?.at(s) ?? pointAt(b, s, this.sides[i])) : null
    const angle = pt?.angle ?? 0,
      u = Math.cos(angle),
      w = Math.sin(angle),
      k = pt?.curvature ?? 0
    const a = arm * Math.cos(phi),
      h = arm * Math.sin(phi)
    const x = pt?.x ?? (b.motion === 'pin' ? (b.x ?? 0) : s)
    const y = pt?.y ?? (b.motion === 'pin' ? (b.y ?? 0) : z.q[j + 1])
    return {
      x: x + a,
      y: y + h,
      u,
      w,
      k,
      arm,
      angle,
      vx: v * u - h * w0,
      vy: v * w + z.v[j + 1] + a * w0,
      bx: -k * v * v * w - a * w0 * w0,
      by: k * v * v * u - h * w0 * w0,
    }
  }
  add(j: number[], i: number, p: Pos, phi: number, x: number, y: number) {
    const b = this.bodies[i],
      r = 3 * i
    if (b.motion === 'path') j[r] += p.u * x + p.w * y
    if (b.motion === 'plane') {
      j[r] += x
      j[r + 1] += y
    }
    j[r + 2] += p.arm * (y * Math.cos(phi) - x * Math.sin(phi))
  }
  cords(z: Motion) {
    const list: Constraint[] = []
    this.scene.couplings?.forEach((l, k) => {
      if (this.cut.has(l.id)) return
      const j = this.zero()
      for (const t of l.terms) j[3 * this.index(t.body) + (t.angular ? 2 : 0)] = t.coefficient
      const delta = dot(j, z.q) - dot(j, this.start.q)
      list.push({
        id: 'L' + k,
        j,
        bilateral: l.kind === 'joint',
        gap: l.kind === 'spring' ? l.extension! - delta : (l.slack ?? 0) + delta,
        coupling: k,
      })
    })
    return list
  }
  rows(z: Motion) {
    const rows = this.cords(z).filter((r) => this.scene.couplings![r.coupling!].kind !== 'spring')
    this.bodies.forEach((b, i) => {
      if (b.rolling) {
        const j = this.zero()
        j[3 * i] = sigma(b)
        j[3 * i + 2] = b.radius!
        rows.push({ id: 'R' + i, j, bilateral: true, gap: 0, roll: i })
      }
    })
    this.scene.strikes?.forEach((c, k) => {
      const i = this.index(c.a),
        a = this.bodies[i],
        p = this.pos(z, i, c.offsetA)
      const j = this.zero()
      let nx: number, ny: number, gap: number, bias: number
      if (c.wall) {
        nx = Math.cos(radians(c.wall.angle))
        ny = Math.sin(radians(c.wall.angle))
        gap = nx * p.x + ny * p.y - c.wall.distance - strikeGap(c, a)
        bias = nx * p.bx + ny * p.by
      } else {
        const h = this.index(c.b!),
          b = this.bodies[h],
          d = this.pos(z, h, c.offsetB)
        const x = p.x - d.x,
          y = p.y - d.y,
          D = Math.hypot(x, y),
          radius = strikeGap(c, a, b)
        if (!radius) {
          guard(a.motion === 'path' && b.motion === 'path', '零间距接触不能离开原直轨。')
          nx = -p.u
          ny = -p.w
          gap = nx * x + ny * y
          bias = 0
        } else {
          nx = D ? x / D : 1
          ny = D ? y / D : 0
          gap = D - radius
          const vt = (p.vx - d.vx) * ny - (p.vy - d.vy) * nx
          bias = (p.bx - d.bx) * nx + (p.by - d.by) * ny + (vt * vt) / Math.max(1e-12, D)
        }
        this.add(j, h, d, z.q[h * 3 + 2], -nx, -ny)
      }
      this.add(j, i, p, z.q[i * 3 + 2], nx, ny)
      rows.push({ id: 'C' + k, j, normal: [nx, ny], gap, bias, restitution: c.restitution, strike: k })
    })
    return rows
  }
  mode(z: Motion): Mode {
    return {
      active: new Set(
        this.rows(z)
          .filter((r) => r.bilateral || (r.gap <= touch && Math.abs(dot(r.j, z.v)) < 2e-7))
          .map((r) => r.id),
      ),
      slide: this.bodies.map((b, i) =>
        !b.rolling && (b.mu || b.muStatic) && Math.abs(z.v[3 * i]) > 1e-9 ? Math.sign(z.v[3 * i]) : 0,
      ),
    }
  }
  evaluate(z: Motion, mode: Mode) {
    const P = this.bodies.map((_, i) => this.pos(z, i))
    const drive = this.zero(),
      external = this.zero()
    const rows = this.rows(z).filter((r) => mode.active.has(r.id))
    const force: Force[][] = P.map(() => [])
    const push = (i: number, label: string, fx: number, fy: number) => {
      if (fx || fy) force[i].push({ label, fx, fy })
    }
    const thrust = (i: number, label: string, f: number) => push(i, label, f * P[i].u, f * P[i].w)
    let energy = 0
    this.bodies.forEach((b, i) => {
      const p = P[i],
        j = 3 * i,
        phi = z.q[j + 2],
        m = b.mass!
      const fx = (b.fx ?? 0) + p.u * (b.force ?? 0),
        fy = (b.fy ?? 0) + p.w * (b.force ?? 0)
      this.add(external, i, p, phi, fx, fy)
      external[j + 2] += b.torque ?? 0
      this.add(drive, i, p, phi, 0, -m * this.g)
      push(i, 'G', 0, -m * this.g)
      push(i, 'F', fx, fy)
      energy += m * this.g * p.y
    })
    for (let j = 0; j < drive.length; j++) drive[j] += external[j]
    const cords = this.cords(z)
    const tensions = this.scene.couplings?.map(() => 0) ?? []
    for (const c of cords) {
      const l = this.scene.couplings![c.coupling!]
      if (l.kind !== 'spring') continue
      const f = (tensions[c.coupling!] = l.k! * c.gap)
      energy += (f * c.gap) / 2
      c.j.forEach((coef, j) => (drive[j] += coef * f))
    }
    const normal = (i: number) =>
      this.bodies[i].mass! * P[i].k * z.v[3 * i] ** 2 -
      force[i].reduce((s, f) => s + f.fy * P[i].u - f.fx * P[i].w, 0)
    const friction = P.map(() => 0)
    // For an ordinary sliding track N is determined by the normal projection.
    // At rest first ask if an extra zero-velocity constraint is feasible.
    const statics: Constraint[] = []
    const slide = (i: number, sign: number) => {
      friction[i] = -this.bodies[i].mu! * Math.abs(normal(i)) * sign
      drive[3 * i] += friction[i]
    }
    this.bodies.forEach((b, i) => {
      if (b.rolling || !(b.mu || b.muStatic)) return
      if (mode.slide[i]) slide(i, mode.slide[i])
      else {
        const j = this.zero()
        j[3 * i] = 1
        statics.push({ j, id: 'F' + i, bilateral: true, gap: 0, roll: i })
      }
    })
    let result = constrained(this.m, drive, [...rows, ...statics])
    while (statics.length) {
      const k = statics.findIndex((r, j) => {
        const i = r.roll!,
          b = this.bodies[i]
        return Math.abs(result.lambda[rows.length + j]) > (b.muStatic ?? b.mu!) * Math.abs(normal(i)) + 1e-9
      })
      if (k < 0) break
      slide(statics[k].roll!, -Math.sign(result.lambda[rows.length + k]))
      statics.splice(k, 1)
      result = constrained(this.m, drive, [...rows, ...statics])
    }
    statics.forEach((r, k) => (friction[r.roll!] = result.lambda[rows.length + k]))
    const pressures = this.scene.strikes?.map(() => 0) ?? []
    rows.forEach((r, k) => {
      const f = result.lambda[k]
      if (r.coupling !== undefined) tensions[r.coupling] = f
      if (r.roll !== undefined) friction[r.roll] = f * sigma(this.bodies[r.roll])
      if (r.strike !== undefined) {
        const c = this.scene.strikes![r.strike],
          n = r.normal!
        guard(!c.friction || f <= 1e-7, '粗糙碰撞后出现持续接触，需另给滑动与静摩擦模型。')
        pressures[r.strike] = f
        push(this.index(c.a), '接触力', n[0] * f, n[1] * f)
        if (c.b) push(this.index(c.b), '接触力', -n[0] * f, -n[1] * f)
      }
    })
    this.scene.couplings?.forEach((l, k) => {
      for (const t of l.terms)
        if (!t.angular)
          thrust(this.index(t.body), l.kind === 'spring' ? 'Fₛ' : 'T', t.coefficient * tensions[k])
    })
    const N = P.map((_, i) => normal(i))
    let heatRate = 0
    const a = result.a
    const states = this.bodies.map((b, i): State => {
      const j = 3 * i,
        p = P[i],
        alpha = a[j + 2],
        phi = z.q[j + 2]
      const ax = p.u * a[j] + p.bx - alpha * p.arm * Math.sin(phi),
        ay = p.w * a[j] + a[j + 1] + p.by + alpha * p.arm * Math.cos(phi)
      if (b.motion === 'path') {
        thrust(i, 'f', friction[i])
        push(i, 'N', -N[i] * p.w, N[i] * p.u)
        if (!b.rolling && (b.mu || b.muStatic)) {
          const lateral = force[i].reduce(
            (s, f) => s + (f.label === '接触力' ? f.fy * p.u - f.fx * p.w : 0),
            0,
          )
          guard(Math.abs(lateral) < 1e-7, '持续接触改变了轨道压力，当前不支持联立该压力与滑动摩擦。')
          heatRate -= friction[i] * z.v[j]
        }
      } else if (b.motion === 'pin') {
        push(
          i,
          '轴力',
          b.mass! * ax - force[i].reduce((s, f) => s + f.fx, 0),
          b.mass! * ay - force[i].reduce((s, f) => s + f.fy, 0),
        )
      }
      return {
        id: b.id,
        x: p.x,
        y: p.y,
        vx: p.vx,
        vy: p.vy,
        ax,
        ay,
        forces: force[i],
        rotation: phi,
        spin: z.v[j + 2],
        tangent: p.angle,
        released: this.released.has(i),
      }
    })
    let K = 0
    for (let j = 0; j < this.m.length; j++) K += (this.m[j] * z.v[j] ** 2) / 2
    return {
      a,
      states,
      friction,
      N,
      P,
      K,
      energy: energy + K,
      heatRate,
      power: dot(external, z.v),
      tensions,
      pressures,
      cords,
      residual: result.residual,
    }
  }
  sample(z: Motion, time: number, phase: number, mode = this.mode(z)): Frame {
    const d = this.evaluate(z, mode)
    const values: Record<string, number> = {
      t: time,
      loss: this.loss,
      impacts: this.impacts,
      Ktotal: d.K,
      energy: d.energy,
      W: z.work,
      Q: z.heat,
      Wimpulse: this.impulseWork,
      removed: this.removed,
    }
    const eps =
      Math.abs(d.energy - this.reference + this.removed + this.loss + z.heat - z.work - this.impulseWork) /
      (1 +
        Math.abs(d.energy) +
        Math.abs(this.reference) +
        Math.abs(z.work) +
        Math.abs(this.impulseWork) +
        this.loss +
        Math.abs(z.heat) +
        this.removed)
    guard(eps < 2e-6, '机械能与外力、摩擦及冲击的收支不符，请缩短时长或检查约束。')
    this.error = Math.max(this.error, eps)
    this.forceError = Math.max(this.forceError, d.residual)
    values.residual = eps
    this.bodies.forEach((b, i) => {
      const p = d.states[i],
        j = 3 * i,
        k = suffix(i),
        m = b.mass!
      const speed = Math.hypot(p.vx, p.vy),
        path = b.motion === 'path',
        initial = this.scene.bodies[i]
      const Kr = (inertia(b) * p.spin! ** 2) / 2
      const first = this.start.q[j + 2],
        offset = initial.offset ?? 0
      const vals: Record<string, number> = {
        x: p.x,
        y: p.y,
        dx: p.x - (initial.x ?? 0) - offset * Math.cos(first),
        dy: p.y - (initial.y ?? 0) - offset * Math.sin(first),
        speed,
        v: path ? z.v[j] : speed,
        a: path ? d.a[j] : Math.hypot(p.ax, p.ay),
        vx: p.vx,
        vy: p.vy,
        ax: p.ax,
        ay: p.ay,
        K: (m * speed * speed) / 2 + Kr,
        U: m * this.g * p.y,
      }
      if (inertia(b))
        Object.assign(vals, {
          omega: p.spin,
          alpha: d.a[j + 2],
          phi: p.rotation,
          Kr,
          I: inertia(b) + m * offset ** 2,
          L: this.m[j + 2] * p.spin!,
          tau: this.m[j + 2] * d.a[j + 2],
        })
      if (initial.motion === 'path') {
        const n = d.N[i] * sigma(b)
        if (path && unilateral(b))
          guard(n >= -1e-6, '当前支承方向需要拉住物体，请改用双向导轨或检查脱离条件。')
        if (path && b.rolling && b.muStatic !== undefined)
          guard(
            Math.abs(d.friction[i]) <= b.muStatic * Math.abs(n) + 1e-7,
            '静摩擦不足以维持纯滚动，需要滑动与滚动并存的模型。',
          )
        Object.assign(vals, {
          s: this.released.get(i) ?? z.q[j],
          an: path ? d.P[i].k * z.v[j] ** 2 : 0,
          N: path ? Math.abs(n) : 0,
          f: path ? d.friction[i] : 0,
        })
      }
      for (const [name, x] of Object.entries(vals)) values[name + k] = x
    })
    d.tensions.forEach((f, i) => {
      const c = d.cords.find((r) => r.coupling === i),
        l = this.scene.couplings![i]
      values['T' + (i + 1)] = f
      if (l.kind === 'spring') {
        values['e' + (i + 1)] = c?.gap ?? 0
        values['Us' + (i + 1)] = (l.k! * (c?.gap ?? 0) ** 2) / 2
      }
      if (l.kind === 'cable') values['slack' + (i + 1)] = Math.max(0, c?.gap ?? 0)
    })
    d.pressures.forEach((f, i) => {
      values['contact' + (i + 1)] = f
      values['Jn' + (i + 1)] = this.impulses.get(i)?.normal ?? 0
      values['Jt' + (i + 1)] = this.impulses.get(i)?.tangent ?? 0
    })
    for (const r of this.rows(z)) {
      const err = r.bilateral ? Math.abs(r.gap) : Math.max(0, -r.gap)
      guard(err < 1e-6, '存在穿透或绳长超限，无法可靠处理当前约束。')
      this.closure = Math.max(this.closure, err)
    }
    return { t: time, phase, bodies: d.states, values }
  }
}
