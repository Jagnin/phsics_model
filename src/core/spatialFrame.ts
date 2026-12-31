import { globalMomentum, type Dynamics3, type Impact3, type Space } from './spatialForces'
import { xyz, type Phase3 } from './spatialGeometry'
import type { Frame, SpatialContact } from './types'
import { guard } from './modBase'
import { suffix } from './stageSchema'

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
    loss: world.loss,
    W: z.work,
    Q: z.heat,
    impacts: world.impacts,
    px: p[0],
    py: p[1],
    pz: p[2],
    Hx: L[0],
    Hy: L[1],
    Hz: L[2],
  }
  const error =
    Math.abs(d.energy - world.reference - z.work + z.heat + world.loss) /
    (1 + Math.abs(world.reference) + Math.abs(z.work) + d.K + Math.abs(d.U) + d.Us + z.heat + world.loss)
  guard(
    Number.isFinite(error) && error < 1e-5 && z.heat >= -1e-6,
    '能量收支未通过校验，可能存在过快的接触切换，请调整条件或缩短观察时长。',
  )
  world.maxError = Math.max(error, world.maxError)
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
  world.scene.pairs?.forEach((_, i) => {
    const k = i + 1
    const sites = d.contacts.filter((c) => c.index === i)
    const gap = Math.min(...sites.map((c) => c.gap))
    world.penetration = Math.max(world.penetration, -gap)
    guard(gap >= -2e-6, '出现接触穿透，请检查初始位置、半径、角速度与曲面方向。')
    const loads = d.support.filter((l) => l.c.index === i && l.normal > 1e-9)
    values['N' + k] = loads.reduce((s, l) => s + l.normal, 0)
    values['f' + k] = loads.reduce((s, l) => s + l.tangent, 0)
    values['gap' + k] = gap
    values['slip' + k] = Math.max(0, ...loads.map((l) => l.c.vt.length()))
    values['count' + k] = loads.length
    const [jn, jt] = world.lastImpulse.get(i) ?? [0, 0]
    values['Jn' + k] = jn
    values['Jt' + k] = jt
    for (const l of loads) {
      const slip = l.c.vt.length()
      spatialContacts.push({
        pair: i,
        point: xyz(l.c.point),
        normal: xyz(l.c.n),
        force: xyz(l.total),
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
  return { t, phase, values, bodies, spatialContacts }
}
