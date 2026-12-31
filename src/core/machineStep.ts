import { Machine, dot, unilateral, sigma, touch, type Motion } from './machine'
import { guard } from './modBase'
import type { Rule } from './types'

export type Change =
  | { kind: 'join'; i: number; edge: number; side: number }
  | { kind: 'release' | 'stop' | 'land'; i: number }
  | { kind: 'collision'; id: string }
  | { kind: 'rule'; rule: Rule }

type Slope = { q: number[]; v: number[]; work: number; heat: number }
const shift = (z: Motion, d: Slope, h: number): Motion => ({
  q: z.q.map((q, i) => q + d.q[i] * h),
  v: z.v.map((v, i) => v + d.v[i] * h),
  work: z.work + d.work * h,
  heat: z.heat + d.heat * h,
})
const plus = (a: Slope, b: Slope, c: Slope, d: Slope) => ({
  q: a.q.map((q, j) => q + 2 * b.q[j] + 2 * c.q[j] + d.q[j]),
  v: a.v.map((v, j) => v + 2 * b.v[j] + 2 * c.v[j] + d.v[j]),
  work: a.work + 2 * b.work + 2 * c.work + d.work,
  heat: a.heat + 2 * b.heat + 2 * c.heat + d.heat,
})
type Read = (z: Motion) => number

/** Use a frozen smooth track piece for every trial. The accepted prefix
 * ends at the earliest contact, loss of support, join, or student rule. */
export function step(w: Machine, z: Motion, t: number, remaining: number, done: Map<string, number>) {
  const mode = w.mode(z),
    first = w.evaluate(z, mode)
  const delta = first.a
  let h = Math.min(remaining, 1 / 100, 0.022 / Math.max(w.omega, 1e-8))
  for (let i = 0; i < w.bodies.length; i++) {
    const j = i * 3,
      b = w.bodies[i]
    const zone = w.zones[i]
    const turn = zone?.smooth
      ? Math.max(1.5 * Math.abs(zone.k), 1 / (zone.hi - zone.lo))
      : Math.abs(first.P[i].k)
    h = Math.min(h, 0.024 / (turn * (Math.abs(z.v[j]) + Math.abs(delta[j]) * h) || 1))
    if (b.offset || w.scene.strikes?.length)
      h = Math.min(h, 0.035 / (Math.abs(z.v[j + 2]) + Math.abs(delta[j + 2]) * h || 1))
    if (!b.rolling && (b.mu || b.muStatic) && !mode.slide[i] && Math.abs(delta[j]) > 1e-9)
      mode.slide[i] = Math.sign(delta[j])
  }
  guard(h > 1e-11 || remaining < 1e-10, '速度或角频率过大，请检查轨道半径和时间范围。')
  const d0 = { q: z.v, v: delta, work: first.power, heat: first.heatRate }
  const evolve = (s: Motion): Slope => {
    const v = w.evaluate(s, mode)
    return { q: s.v, v: v.a, work: v.power, heat: v.heatRate }
  }
  function advance(dt: number) {
    if (!dt) return z
    const b = evolve(shift(z, d0, dt / 2)),
      c = evolve(shift(z, b, dt / 2)),
      d = evolve(shift(z, c, dt))
    return shift(z, plus(d0, b, c, d), dt / 6)
  }
  const finish = advance(h)
  let next = h
  const hits: Change[] = []
  const tolerance = 5e-11
  function hit(time: number, e: Change) {
    if (time < -tolerance || time > next + tolerance) return
    if (time < next - tolerance) hits.length = 0
    next = Math.max(0, Math.min(next, time))
    hits.push(e)
  }
  function bisect(read: Read, lo: number, hi: number) {
    for (let n = 0; n < 46; n++) {
      const mid = (lo + hi) / 2
      if (read(advance(mid)) > 0) lo = mid
      else hi = mid
    }
    return hi
  }
  // Descending zero. Check an interior minimum to avoid tunnelling.
  function root(read: Read, rate?: Read, eps = 1e-11) {
    const a = read(z),
      b = read(finish)
    if (a > eps && b <= 0) return bisect(read, 0, h)
    if (a > eps && b <= eps && (!rate || rate(finish) < 0)) return h
    if (rate) {
      const da = rate(z),
        db = rate(finish)
      if (da < 0 && db > 0) {
        const x = bisect((s) => -rate(s), 0, h)
        if (read(advance(x)) < -eps) return bisect(read, 0, x)
      } else if (da > 0 && db < 0 && b < 0 && a <= eps) {
        const x = bisect(rate, 0, h)
        if (read(advance(x)) > 0) return bisect(read, x, h)
      }
    }
  }
  function cross(read: Read, rate: Read | undefined, direction: number, event: Change) {
    const m = direction === 1 ? -1 : direction === -1 ? 1 : read(z) < 0 ? -1 : 1
    const time = root((s) => m * read(s), rate ? (s) => m * rate(s) : undefined)
    if (time !== undefined) hit(time, event)
  }
  const left = w.rows(z),
    right = w.rows(finish)
  left.forEach((r, k) => {
    if (r.bilateral) return
    guard(r.gap >= -1e-6, '接触初始重叠或越过绳长上限，请核对几何。')
    const u = dot(r.j, z.v),
      end = right[k],
      v = dot(end.j, finish.v)
    const e: Change = { kind: 'collision', id: r.id }
    if (r.gap <= touch && u < -1e-7) {
      hit(0, e)
      return
    }
    if (mode.active.has(r.id) || (r.gap > touch && end.gap > touch && !(u < 0 && v > 0))) return
    const row = (s: Motion) => (s === z ? r : s === finish ? end : w.rows(s)[k])
    const read: Read = (s) => row(s).gap,
      rate: Read = (s) => dot(row(s).j, s.v)
    const time = root(read, rate)
    if (time !== undefined && rate(advance(time)) < -1e-8) hit(time, e)
  })
  let endForces: ReturnType<Machine['evaluate']> | undefined
  const data = (s: Motion) =>
    s === z ? first : s === finish ? (endForces ??= w.evaluate(finish, mode)) : w.evaluate(s, mode)
  for (const [i, b] of w.bodies.entries()) {
    const j = 3 * i,
      p = w.zones[i]
    if (p && b.motion === 'path') {
      for (const [edge, side] of [
        [p.lo, -1],
        [p.hi, 1],
      ]) {
        if (!Number.isFinite(edge)) continue
        const e: Change = { kind: 'join', i, edge, side }
        if (Math.abs(edge - z.q[j]) < 1e-10 && side * (Math.abs(z.v[j]) > 1e-9 ? z.v[j] : delta[j]) > 1e-8)
          hit(0, e)
        else
          cross(
            (s) => s.q[j] - edge,
            (s) => s.v[j],
            side,
            e,
          )
      }
    }
    if (b.motion === 'path' && unilateral(b)) {
      const pressure: Read = (s) => sigma(b) * data(s).N[i]
      const n0 = pressure(z),
        n1 = pressure(finish)
      if (n0 < -1e-8 || (n0 <= 1e-10 && n1 < -1e-9)) hit(0, { kind: 'release', i })
      else if (n1 < -1e-9) hit(bisect(pressure, 0, h), { kind: 'release', i })
    }
    if (!b.rolling && (b.mu || b.muStatic) && Math.abs(z.v[j]) > 1e-9)
      cross((s) => s.v[j], undefined, 0, { kind: 'stop', i })
    if (b.motion === 'plane' && w.scene.ground) {
      guard(z.q[j + 1] >= -1e-7, '飞行物体已在地面以下。')
      if (z.q[j + 1] <= 1e-10 && z.v[j + 1] <= 0) throw Error('请提供有效的离地高度或向上初速度。')
      cross(
        (s) => s.q[j + 1],
        (s) => s.v[j + 1],
        -1,
        { kind: 'land', i },
      )
    }
  }
  for (const rule of w.scene.events ?? []) {
    if (done.has(rule.id) || (rule.after && !done.has(rule.after))) continue
    const g = rule.when,
      e: Change = { kind: 'rule', rule }
    if (g.kind === 'impact') continue
    if (g.kind === 'time') {
      hit(g.value + (rule.after ? done.get(rule.after)! : 0) - t, e)
      continue
    }
    const i = w.index(g.body),
      j = 3 * i
    if (g.kind === 'x' || g.kind === 'y') {
      const key = g.kind
      cross(
        (s) => w.pos(s, i)[key] - g.value,
        (s) => w.pos(s, i)[key === 'x' ? 'vx' : 'vy'],
        g.direction ?? 0,
        e,
      )
    } else {
      guard(w.bodies[i].motion === 'path', '速度、停车及沿轨位移触发需要轨道运动。')
      if (g.kind === 'displacement')
        cross(
          (s) => s.q[j] - g.value,
          (s) => s.v[j],
          g.direction ?? 0,
          e,
        )
      else
        cross(
          (s) => s.v[j] - (g.kind === 'stop' ? 0 : g.value),
          (s) => data(s).a[j],
          g.kind === 'stop' ? 0 : (g.direction ?? 0),
          e,
        )
    }
  }
  const state = next === h ? finish : advance(next)
  return { state, hits, dt: next, mode, advance }
}
