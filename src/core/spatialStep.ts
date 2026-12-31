import { bodyQdot, Space, sleep3, touch3, type Dynamics3 } from './spatialForces'
import { geometry3, geometryCCD, type Phase3 } from './spatialGeometry'
import type { AccelerationSample } from './meshSweep'
import { guard } from './modBase'
import { checkDepth, compressionStep, tangentialSpin, deform } from './compliance'

export function integrate3(world: Space, z: Phase3, initial: Dynamics3, limit: number) {
  const mode = initial.mode
  const staticSites = initial.support.flatMap((s, i) => (s.mode === 'roll' || s.mode === 'stick' ? [i] : []))
  let brokeStatic = false
  // Acceleration samples bound the swept geometry over this RK trial.
  let recording: AccelerationSample[] | undefined
  let motionStages: AccelerationSample[] = []
  function checkStatic(d: Dynamics3) {
    if (staticSites.some((i) => d.support[i].mode === 'slide' && d.support[i].normal > 1e-9))
      brokeStatic = true
  }
  function slope(s: Phase3, d = world.evaluate(s, mode)) {
    checkStatic(d)
    recording?.push({ a: d.a, al: d.al })
    return {
      b: s.b.map((b, i) => ({ p: b.v, v: d.a[i], q: bodyQdot(d.w[i], b.q), L: d.tau[i] })),
      work: d.power,
      heat: d.heatRate,
      qr: d.rollingRate,
      qd: d.materialRate,
    }
  }
  const d0 = slope(z, initial)
  function combine(h: number, ...ds: Phase3[]) {
    const v: Phase3 = {
      b: z.b.map((b) => ({ p: b.p.clone(), v: b.v.clone(), L: b.L.clone(), q: b.q.clone() })),
      heat: z.heat,
      work: z.work,
      qr: z.qr ?? 0,
      qd: z.qd ?? 0,
    }
    ds.forEach((d, k) => {
      const dt = h * (ds.length === 1 ? 1 : k === 0 || k === 3 ? 1 / 6 : 1 / 3)
      v.heat += d.heat * dt
      v.work += d.work * dt
      v.qr! += (d.qr ?? 0) * dt
      v.qd! += (d.qd ?? 0) * dt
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
  for (const c of initial.support) if (c.c.pair.material) dt = Math.min(dt, compressionStep(world, z, c.c))
  const constrained = initial.rig.joints.length || initial.rig.ropes.length
  if (constrained) dt = Math.min(dt, 1 / 180)
  for (const r of initial.rig.ropes)
    if (r.route?.path.arcs.length) dt = Math.min(dt, 0.04 / Math.max(1, r.route.turnRate))
  function drifted(end: Phase3) {
    // On a held row the exact drift obeys (D+15)²g=0. Compare the
    // RK trial to that evolution instead of firing an artificial impulse.
    const final = world.rig(end),
      decay = Math.exp(-15 * dt)
    const bad = (a: (typeof final.joints)[number], b: typeof a) => {
      const rate = a.speed + 15 * a.gap
      return (
        Math.abs((a.speed - 15 * dt * rate) * decay - b.speed) > 3e-7 * dt + 2e-13 ||
        Math.abs((a.gap + dt * rate) * decay - b.gap) > 2e-8 * dt + 2e-13
      )
    }
    if (final.joints.some((b, i) => bad(initial.rig.joints[i], b))) return true
    return final.ropes.some(
      (b, i) =>
        !b.route?.k &&
        initial.ropeForce[i] > 1e-7 &&
        bad(initial.rig.ropes[i], b) &&
        world.evaluate(end, mode).ropeForce[i] > 1e-7,
    )
  }
  for (let i = 0; i < z.b.length; i++) {
    const spin = initial.w[i].length() + dt * initial.al[i].length()
    dt = Math.min(dt, 0.045 / Math.max(1, spin))
  }
  for (const load of initial.support)
    if (load.normal > 1e-8) {
      if (
        load.c.group?.hull ||
        load.c.group?.panels ||
        world.body[load.c.i].solid === 'box' ||
        world.body[load.c.i].solid === 'polyhedron'
      )
        dt = Math.min(dt, 1 / 300)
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
  const pivots = new Set(
    initial.support
      .filter(
        (l) =>
          (l.c.group?.hull || l.c.group?.panels) &&
          l.normal < 1e-7 &&
          initial.support.some((a) => a.c.group === l.c.group && a.normal >= 1e-7),
      )
      .map((l) => l.c.group),
  )
  for (;;) {
    brokeStatic = false
    recording = [{ a: initial.a, al: initial.al }]
    end = at(dt)
    motionStages = recording
    recording = undefined
    // At lift-off the support normal may switch from the platform to
    // the moving face within an RK stage. Resolve the onset of pivoting
    // until the new edge's normal speed is below the impact tolerance.
    if (
      pivots.size &&
      dt > 1e-5 &&
      world
        .contacts(end)
        .some((c) => pivots.has(c.group) && Math.abs(c.gap) < 1e-5 && Math.abs(c.vn) > sleep3 * 0.5)
    ) {
      dt *= 0.5
      continue
    }
    if (constrained && drifted(end)) {
      guard(dt > 1e-9, '绳段或关节变化过快，当前精度无法可靠维持约束。')
      dt *= 0.5
      continue
    }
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
  const sweepStates = new Map<number, Phase3>()
  const sweepAt = (t: number) => {
    const known = sweepStates.get(t)
    if (known) return known
    guard(sweepStates.size < 4096, '单步扫掠轨迹过于复杂，请降低转速或简化接触面。')
    const s = at(t)
    sweepStates.set(t, s)
    return s
  }
  initial.contacts.forEach((c, k) => {
    const r = last[k]
    const mesh = world.sites[k]
    if (mesh.ccd) {
      const held = initial.support.some(
        (l) => l.normal > 1e-8 && (mesh.group ? l.c.group === mesh.group : l.site === k),
      )
      const t = geometryCCD(mesh, z, end, sweepAt, (s) => world.spin(s), dt, { stages: motionStages, held })
      if (t !== undefined) next = Math.min(next, t)
    }
    if (c.pair.material && initial.mode.some((m) => m.site === k)) {
      const probe = (s: Phase3) => geometry3(world.sites[k], s, world.spin(s))
      if (c.vn < -1e-9 && r.vn >= 0)
        next = Math.min(
          next,
          root((s) => -probe(s).vn),
        )
      if (c.gap < -1e-11 && r.gap >= 0)
        next = Math.min(
          next,
          root((s) => -probe(s).gap),
        )
      return
    }
    if (mesh.ccd !== undefined || (c.gap <= touch3 && c.vn <= sleep3)) return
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
  if (initial.rig.ropes.length) {
    const final = world.rig(end)
    for (const rope of initial.rig.ropes) {
      const i = rope.index
      const finish = final.ropes[i]
      if (rope.route?.path.arcs.length) {
        const arcs = finish.route!.path.arcs
        guard(
          rope.route.path.arcs.every((a, k) => Math.abs(a.angle - arcs[k].angle) < Math.PI),
          rope.name + ' 的绕向改变或路径变化过快，当前不能可靠维持接触分支。',
        )
      }
      if (rope.route?.k) {
        // T is continuous but its slope changes at the rest length. Land
        // exactly on both loading and unloading, without any velocity jump.
        const sign = Math.sign(rope.gap)
        if (Math.abs(rope.gap) > 1e-11 && finish.gap * sign <= 0)
          next = Math.min(
            next,
            root((s) => sign * world.rig(s).ropes[i].gap),
          )
        continue
      }
      if (mode.taut?.includes(i)) {
        if (initial.ropeForce[i] > 1e-7) {
          endHeld ??= world.evaluate(end, mode)
          if (endHeld.ropeForce[i] < 1e-10)
            next = Math.min(
              next,
              root((s) => world.evaluate(s, mode).ropeForce[i] - 1e-10),
            )
        }
      } else if (final.ropes[i].gap <= 0 && final.ropes[i].speed < -sleep3) {
        next = Math.min(
          next,
          root((s) => world.rig(s).ropes[i].gap),
        )
      }
    }
  }
  for (const [idx, entry] of mode.entries()) {
    const { site, slip } = entry
    if (entry.roll && initial.support[idx].normal > 1e-9) {
      const dir = entry.roll
      const projected = (s: Phase3) => {
        const spin = world.spin(s)
        return tangentialSpin(geometry3(world.sites[site], s, spin), spin)
      }
      if (projected(end).dot(dir) <= 0) {
        const t = root((s) => projected(s).dot(dir))
        next = Math.min(next, projected(at(t)).length() < sleep3 ? t : t / 2)
      }
    }
    if (
      slip &&
      initial.contacts[site].pair.mu &&
      initial.support[idx].normal > 1e-9 &&
      last[site].vt.dot(slip) <= 0
    ) {
      const velocity = (s: Phase3) => {
        const w = world.spin(s)
        return deform(geometry3(world.sites[site], s, w), w).vt
      }
      const time = root((s) => velocity(s).dot(slip))
      const residual = velocity(at(time)).length()
      // A turning slip vector need not pass through zero. Reduce that step
      // instead of introducing an artificial sticking impulse.
      next = Math.min(next, residual < sleep3 ? time : time / 2)
    }
    if (!initial.contacts[site].pair.material && initial.support[idx].normal > 1e-7) {
      endHeld ??= world.evaluate(end, mode)
      if (endHeld.support[idx].normal < 1e-10) {
        const t = root((s) => world.evaluate(s, mode).support[idx].normal - 1e-10)
        next = Math.min(next, t)
      }
    }
  }
  guard(next > 1e-13 || limit < 1e-12, '接触事件过于密集，当前精度无法可靠区分。')
  const state = next === dt ? end : at(next)
  if (world.scene.pairs?.some((p) => p.material)) world.contacts(state).forEach(checkDepth)
  // A support polygon can shrink to an edge. Its remaining points may
  // now occupy different slots. Match them geometrically before removing
  // drift, never to a vacant slot or to an unrelated incoming face.
  const held = initial.support.filter((l) => l.normal >= 1e-7 && !l.c.pair.material)
  const correcting = held.filter((l) => !l.c.group?.hull && !l.c.group?.panels).map((l) => l.site)
  const faces = held.filter((l) => l.c.group?.hull || l.c.group?.panels)
  if (faces.length) {
    const after = world.contacts(state)
    const matches: { from: number; to: number; distance: number }[] = []
    for (const l of faces) {
      const p = l.c
      const moved = p.point
        .clone()
        .sub(z.b[p.i].p)
        .applyQuaternion(z.b[p.i].q.clone().conjugate())
        .applyQuaternion(state.b[p.i].q)
        .add(state.b[p.i].p)
      const radius = 1e-6 + 2 * next * (p.u.length() + next * (1 + initial.a[p.i].length()))
      after.forEach((c, k) => {
        if (c.group !== p.group || Math.abs(c.gap) > 1e-7 || c.n.dot(p.n) < 0.99) return
        const distance = moved.distanceTo(c.point)
        if (distance < radius) matches.push({ from: l.site, to: k, distance })
      })
    }
    const used = new Set<number>()
    for (const m of matches.sort((a, b) => a.distance - b.distance)) {
      if (used.has(m.from) || correcting.includes(m.to)) continue
      used.add(m.from)
      correcting.push(m.to)
    }
  }
  // Remove accumulated integration drift only on continuing constraints.
  // Correct a tiny residual velocity by an equal/opposite contact impulse;
  // never turn a macroscopic closing or separating motion into support.
  for (let sweep = 0; sweep < 4; sweep++) {
    let adjusted = false
    for (const site of correcting) {
      const c = geometry3(world.sites[site], state, world.spin(state))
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
