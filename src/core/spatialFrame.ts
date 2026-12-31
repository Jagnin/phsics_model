import { globalMomentum, type Dynamics3, type Impact3, type Space } from './spatialForces'
import { xyz, vec, type Phase3 } from './spatialGeometry'
import type { Frame, SpatialContact } from './types'
import { guard } from './modBase'
import { suffix } from './stageSchema'
import { rigErrors } from './rig3'
import { checkDepth } from './compliance'

export function snapshot3(
  world: Space,
  z: Phase3,
  d: Dynamics3,
  t: number,
  phase: number,
  impact?: Impact3,
): Frame {
  const { p, L } = globalMomentum(z, world.m)
  const values: Record<string, number> = {
    t,
    Ktotal: d.K,
    energy: d.energy,
    Us: d.Us,
    Urope: d.Urope,
    loss: world.loss,
    W: z.work,
    Q: z.heat,
    Qr: z.qr ?? 0,
    Qd: z.qd ?? 0,
    Uc: d.Uc,
    impacts: world.impacts,
    px: p[0],
    py: p[1],
    pz: p[2],
    Hx: L[0],
    Hy: L[1],
    Hz: L[2],
  }
  const error =
    Math.abs(d.energy - world.reference - z.work + z.heat + (z.qr ?? 0) + (z.qd ?? 0) + world.loss) /
    (1 +
      Math.abs(world.reference) +
      Math.abs(z.work) +
      d.K +
      Math.abs(d.U) +
      d.Us +
      d.Urope +
      z.heat +
      world.loss)
  guard(
    Number.isFinite(error) && error < 1e-5 && z.heat >= -1e-6,
    '能量收支未通过校验，可能存在过快的接触切换，请调整条件或缩短观察时长。',
  )
  world.maxError = Math.max(error, world.maxError)
  world.maxRigError = Math.max(world.maxRigError, rigErrors(d.rig))
  guard(world.maxRigError < 2e-6, '关节或绳长约束超出允许误差。请检查几何与初态。')
  d.rig.ropes.forEach((l, i) => {
    const { path, k, wrap } = l.route!
    // Verify that the polyline + oriented circular arcs exposed to the
    // renderer close at their stated tangent points. Check power conjugacy
    // independently with forces/arms rather than center velocities.
    let length = 0,
      residual = 0
    path.segments.forEach((segment) => {
      length += vec(segment.a).distanceTo(vec(segment.b))
    })
    for (const arc of path.arcs) {
      const center = vec(arc.center)
      const arrived = vec(arc.start).sub(center).applyAxisAngle(vec(arc.axis), arc.angle).add(center)
      length += arc.radius * arc.angle
      residual = Math.max(residual, arrived.distanceTo(vec(arc.end)) / (1 + arc.radius))
    }
    let work = 0,
      scale = 1
    for (const p of l.row) {
      const rate = p.d.dot(z.b[p.index].v) + p.t.dot(d.w[p.index])
      work += rate
      scale += Math.abs(rate)
    }
    const force = d.ropeForce[i]
    const lawError = k
      ? Math.abs(force - k * Math.max(0, -l.gap)) / (1 + force)
      : Math.abs(force * l.gap) / (1 + force)
    world.maxRopeError = Math.max(
      world.maxRopeError,
      residual,
      Math.abs(length - path.length) / (1 + length),
      Math.abs(work - l.speed) / scale,
      lawError,
    )
    guard(world.maxRopeError < 2e-6 && force >= -1e-8, l.name + ' 的切点、绳力做功或单侧张力检查不通过。')
    values['path' + (i + 1)] = path.length
    values['wrap' + (i + 1)] = wrap
    values['stretch' + (i + 1)] = k ? Math.max(0, -l.gap) : 0
    values['ropeU' + (i + 1)] = k ? (k * values['stretch' + (i + 1)] ** 2) / 2 : 0
    values['tension' + (i + 1)] = d.ropeForce[i]
    values['slack' + (i + 1)] = Math.max(0, l.gap)
    values['ropeJ' + (i + 1)] = world.lastRopeImpulse.get(i) ?? 0
  })
  d.jointForce.forEach((f, i) => {
    values['jointF' + (i + 1)] = f.length()
    values['jointM' + (i + 1)] = d.jointMoment[i].length()
  })
  const bodies = z.b.map((b, i) => {
    const m = world.m[i],
      a = d.a[i],
      w = d.w[i],
      alpha = d.al[i],
      v = b.v
    const Kr = 0.5 * w.dot(b.L),
      q = b.q
    const delta = b.p.clone().sub(world.start.b[i].p)
    const readings = {
      x: b.p.x,
      y: b.p.y,
      z: b.p.z,
      dx: delta.x,
      dy: delta.y,
      dz: delta.z,
      v: v.length(),
      vx: v.x,
      vy: v.y,
      vz: v.z,
      a: a.length(),
      ax: a.x,
      ay: a.y,
      az: a.z,
      omega: w.length(),
      wx: w.x,
      wy: w.y,
      wz: w.z,
      alpha: alpha.length(),
      alphax: alpha.x,
      alphay: alpha.y,
      alphaz: alpha.z,
      L: b.L.length(),
      Lx: b.L.x,
      Ly: b.L.y,
      Lz: b.L.z,
      Kr,
      K: Kr + 0.5 * m * v.lengthSq(),
      U: m * world.g * b.p.y,
      qx: q.x,
      qy: q.y,
      qz: q.z,
      qw: q.w,
    }
    for (const [k, x] of Object.entries(readings)) values[k + suffix(i)] = x
    return {
      id: world.body[i].id,
      x: b.p.x,
      y: b.p.y,
      z: b.p.z,
      vx: v.x,
      vy: v.y,
      vz: v.z,
      ax: a.x,
      ay: a.y,
      az: a.z,
      quaternion: q.toArray() as [number, number, number, number],
      angular: xyz(w),
      forces: d.forces[i],
    }
  })
  const spatialContacts: SpatialContact[] = []
  world.scene.pairs?.forEach((pair, i) => {
    const k = i + 1
    const sites = d.contacts.filter((c) => c.index === i)
    const gap = Math.min(...sites.map((c) => c.gap))
    if (pair.material) {
      sites.forEach(checkDepth)
      values['compression' + k] = Math.max(0, -gap)
      world.maxCompression = Math.max(world.maxCompression, -gap)
    } else {
      world.penetration = Math.max(world.penetration, -gap)
      guard(gap >= -2e-6, '出现接触穿透，请检查初始位置、半径、角速度与曲面方向。')
    }
    const loads = d.support.filter((l) => l.c.index === i && l.normal > 1e-9)
    values['N' + k] = loads.reduce((s, l) => s + l.normal, 0)
    values['f' + k] = loads.reduce((s, l) => s + l.tangent, 0)
    values['gap' + k] = gap
    values['slip' + k] = Math.max(0, ...loads.map((l) => l.c.vt.length()))
    values['count' + k] = loads.length
    if (pair.rollingResistance !== undefined)
      values['rollingM' + k] = loads.reduce((total, l) => total + l.torque.length(), 0)
    const [jn, jt] = world.lastImpulse.get(i) ?? [0, 0]
    values['Jn' + k] = jn
    values['Jt' + k] = jt
    for (const l of pair.material
      ? d.support.filter((l) => l.c.index === i && (l.normal > 1e-9 || l.c.gap < -1e-10))
      : loads) {
      const slip = l.c.vt.length()
      spatialContacts.push({
        pair: i,
        point: xyz(l.c.point),
        normal: xyz(l.c.n),
        force: xyz(l.total),
        ...(pair.material ? { compression: Math.max(0, -l.c.gap) } : {}),
        ...(pair.rollingResistance ? { rollingTorque: xyz(l.torque) } : {}),
        mode: l.mode,
        slip,
        slipRate: slip > 1e-7 ? l.tangentRate.dot(l.c.vt) / slip : undefined,
      })
    }
  })
  d.springs.forEach(({ ext, T }, i) => {
    values['T' + (i + 1)] = T
    values['e' + (i + 1)] = ext
  })
  if (impact) spatialContacts.push(...impact.hits)
  return {
    t,
    phase,
    values,
    bodies,
    spatialContacts,
    constraintImpulses: impact?.constraints,
    ...(d.rig.ropes.length ? { ropePaths: d.rig.ropes.map((l) => l.route!.path) } : {}),
  }
}
