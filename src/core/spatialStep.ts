import { bodyQdot, Space, sleep3, touch3, type Dynamics3 } from './spatialForces'
import { geometry3, type Phase3 } from './spatialGeometry'
import { guard } from './modBase'

export function integrate3(world: Space, z: Phase3, initial: Dynamics3, limit: number) {
  const mode = initial.mode
  const staticSites = initial.support.flatMap((s, i) => (s.mode === 'roll' || s.mode === 'stick' ? [i] : []))
  let brokeStatic = false
  function checkStatic(d: Dynamics3) {
    if (staticSites.some((i) => d.support[i].mode === 'slide' && d.support[i].normal > 1e-9))
      brokeStatic = true
  }
  function slope(s: Phase3, d = world.evaluate(s, mode)) {
    checkStatic(d)
    return {
      b: s.b.map((b, i) => ({ p: b.v, v: d.a[i], q: bodyQdot(d.w[i], b.q), L: d.tau[i] })),
      work: d.power,
      heat: d.heatRate,
    }
  }
  const d0 = slope(z, initial)
  function combine(h: number, ...ds: Phase3[]) {
    const v: Phase3 = {
      b: z.b.map((b) => ({ p: b.p.clone(), v: b.v.clone(), L: b.L.clone(), q: b.q.clone() })),
      heat: z.heat,
      work: z.work,
    }
    ds.forEach((d, k) => {
      const dt = h * (ds.length === 1 ? 1 : k === 0 || k === 3 ? 1 / 6 : 1 / 3)
      v.heat += d.heat * dt
      v.work += d.work * dt
      v.b.forEach((b, j) => {
        const a = d.b[j]
        b.p.addScaledVector(a.p, dt)
        b.v.addScaledVector(a.v, dt)
        b.L.addScaledVector(a.L, dt)
        b.q.set(b.q.x + a.q.x * dt, b.q.y + a.q.y * dt, b.q.z + a.q.z * dt, b.q.w + a.q.w * dt)
      })
    })
    for (const b of v.b) b.q.normalize()
    return v
  }
  function at(h: number): Phase3 {
    if (!h) return z
    const d1 = slope(combine(h / 2, d0)),
      d2 = slope(combine(h / 2, d1)),
      d3 = slope(combine(h, d2))
    return combine(h, d0, d1, d2, d3)
  }
  let dt = Math.min(limit, 1 / 96, 0.022 / Math.max(0.001, world.frequency))
  for (let i = 0; i < z.b.length; i++) {
    const spin = initial.w[i].length() + dt * initial.al[i].length()
    dt = Math.min(dt, 0.045 / Math.max(1, spin))
  }
  for (const load of initial.support)
    if (load.normal > 1e-8) {
      dt = Math.min(dt, 0.018 / Math.max(1, load.c.nd.length()))
      const { c, tangentRate } = load
      const speed = c.vt.length()
      if (load.mode === 'slide' && speed > sleep3 && tangentRate.dot(c.vt) < 0) {
        const turn = c.vt.clone().cross(tangentRate).length() / speed
        if (c.nd.length() > 1e-9 || turn > 1e-8)
          dt = Math.min(dt, (0.1 * speed) / Math.max(1e-9, tangentRate.length()), 1 / 220)
      }
    }
  guard(dt > 1e-11 || limit < 1e-10, '角速度、形变或曲率变化过快，请检查单位或缩短时间范围。')
  // Do not average a discontinuous drop from static to kinetic friction
  // across a full RK step. Keep the left limit and approach it by subdivision.
  let end: Phase3
  for (;;) {
    brokeStatic = false
    end = at(dt)
    if (staticSites.length) checkStatic(world.evaluate(end, mode))
    if (!brokeStatic || dt <= 2e-9) break
    dt *= 0.5
  }
  const last = world.contacts(end)
  let next = dt
  const root = (fn: (s: Phase3) => number, lo = 0, hi = dt) => {
    for (let i = 0; i < 42; i++) {
      const mid = (lo + hi) / 2
      if (fn(at(mid)) > 0) lo = mid
      else hi = mid
    }
    return hi
  }
  initial.contacts.forEach((c, k) => {
    const r = last[k]
    if (c.gap <= touch3 && c.vn <= sleep3) return
    const site = (s: Phase3) => geometry3(world.sites[k], s, world.spin(s))
    const gap = (s: Phase3) => site(s).gap
    let lo = 0,
      hi = dt
    if (r.gap > 1e-11) {
      if (c.vn >= 0 || r.vn <= 0) return
      // For two disjoint end samples, enclose the closest approach first.
      hi = root((s) => -site(s).vn)
      if (gap(at(hi)) >= -1e-11) return
    } else if (c.gap <= touch3 && c.vn > sleep3 && r.vn < 0) {
      lo = root((s) => site(s).vn)
    }
    const instant = root(gap, lo, hi)
    if (instant < next && site(at(instant)).vn < -sleep3) next = instant
  })
  let endHeld: Dynamics3 | undefined
  for (const [idx, entry] of mode.entries()) {
    const { site, slip } = entry
    if (
      slip &&
      initial.contacts[site].pair.mu &&
      initial.support[idx].normal > 1e-9 &&
      last[site].vt.dot(slip) <= 0
    ) {
      const time = root((s) => geometry3(world.sites[site], s, world.spin(s)).vt.dot(slip))
      const residual = geometry3(world.sites[site], at(time), world.spin(at(time))).vt.length()
      // A turning slip vector need not pass through zero. Reduce that step
      // instead of introducing an artificial sticking impulse.
      next = Math.min(next, residual < sleep3 ? time : time / 2)
    }
    if (initial.support[idx].normal > 1e-7) {
      endHeld ??= world.evaluate(end, mode)
      if (endHeld.support[idx].normal < 1e-10) {
        const t = root((s) => world.evaluate(s, mode).support[idx].normal - 1e-10)
        next = Math.min(next, t)
      }
    }
  }
  guard(next > 1e-13 || limit < 1e-12, '接触事件过于密集，当前精度无法可靠区分。')
  const state = next === dt ? end : at(next)
  // Remove accumulated integration drift only on continuing constraints.
  // Correct a tiny residual velocity by an equal/opposite contact impulse;
  // never turn a macroscopic closing or separating motion into support.
  for (let sweep = 0; sweep < 4; sweep++) {
    let adjusted = false
    for (const l of initial.support) {
      if (l.normal < 1e-7) continue
      const c = geometry3(world.sites[l.site], state, world.spin(state))
      if (Math.abs(c.gap) > 1e-7 || Math.abs(c.vn) > 1e-6) continue
      const stationary = !!(c.pair.muStatic || c.pair.mu) && c.vt.length() <= sleep3
      for (const dir of stationary ? c.axes : [c.n]) {
        const target = dir === c.n ? -15 * c.gap : 0
        const error = c.u.dot(dir) - target
        if (Math.abs(error) < 1e-11) continue
        const ends = c.j < 0 ? [c.i] : [c.i, c.j]
        const arms = [c.ra, c.rb].map((r) => r.clone().cross(dir))
        const inv = ends.reduce(
          (x, i, k) => x + 1 / world.m[i] + world.inverse(state, i, arms[k]).dot(arms[k]),
          0,
        )
        ends.forEach((i, k) => {
          const J = ((k ? 1 : -1) * error) / inv
          state.b[i].v.addScaledVector(dir, J / world.m[i])
          state.b[i].L.addScaledVector(arms[k], J)
        })
        adjusted = true
      }
    }
    if (!adjusted) break
  }
  return { dt: next, state, at, staticLimit: brokeStatic && next <= 2e-9 }
}
