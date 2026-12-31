import { ballisticAcceleration, type Bond, type Cluster, type Model, type Particle } from './dynModel'
import type { Frame, Force, State } from './types'

export type Phase = { q: number[]; v: number[] }
export function initialPhase(model: Model): Phase {
  return { q: model.groups.map(() => 0), v: model.groups.map((g) => g.root.v0 - g.root.belt) }
}
type Mode = { sign: number; stuck: boolean }

function drive(g: Cluster, q: number[]) {
  let force = g.drive
  for (let i = 0; i < q.length; i++) force -= g.K[i] * q[i]
  return force
}
const holds = (g: Cluster, f: number) => Math.abs(f) <= g.limit * (1 + 1e-12)
function mode(groups: Cluster[], state: Phase): Mode[] {
  return groups.map((g, i) => {
    const f = drive(g, state.q)
    const stuck = g.limit > 0 && state.v[i] === 0 && holds(g, f)
    return { stuck, sign: stuck ? 0 : Math.sign(state.v[i] || f) }
  })
}
function acceleration(groups: Cluster[], modes: Mode[], q: number[]) {
  return groups.map((g, i) => (modes[i].stuck ? 0 : (drive(g, q) - modes[i].sign * g.kinetic) / g.m))
}
// Constant acceleration is exact. Coupled elastic motion uses RK4 within
// one friction regime. Never let a kinetic-friction step straddle a stop.
function step(model: Model, state: Phase, modes: Mode[], dt: number): Phase {
  const { q, v } = state
  const accel = (position: number[]) => acceleration(model.groups, modes, position)
  const a = accel(q)
  if (!model.maxOmega)
    return {
      q: q.map((x, i) => x + (v[i] + (a[i] * dt) / 2) * dt),
      v: v.map((u, i) => u + a[i] * dt),
    }
  // When the spring matrix is diagonal the exact oscillator update avoids
  // a phase lag at dry-friction turning points. Express 1−cos as 2sin².
  if (model.independent) {
    const position: number[] = [],
      velocity: number[] = []
    for (const [i, g] of model.groups.entries()) {
      const omega = Math.sqrt(g.K[i] / g.m)
      const sinc = omega ? Math.sin(omega * dt) / omega : dt
      const cosc = omega ? 2 * (Math.sin((omega * dt) / 2) / omega) ** 2 : (dt * dt) / 2
      position.push(q[i] + v[i] * sinc + a[i] * cosc)
      velocity.push(sum(v[i] * Math.cos(omega * dt), a[i] * sinc))
    }
    return { q: position, v: velocity }
  }
  const b = accel(q.map((x, i) => x + (dt * v[i]) / 2))
  const c = accel(q.map((x, i) => x + (dt * (v[i] + (dt * a[i]) / 2)) / 2))
  const d = accel(q.map((x, i) => x + dt * (v[i] + (dt * b[i]) / 2)))
  return {
    q: q.map((x, i) => x + dt * (v[i] + (dt * (a[i] + b[i] + c[i])) / 6)),
    v: v.map((u, i) => u + (dt * (a[i] + 2 * b[i] + 2 * c[i] + d[i])) / 6),
  }
}

export function advance(model: Model, state: Phase, dt: number, travel: number[], stats: Stats, end: number) {
  const { groups } = model
  for (let event = 0; dt > 0; event++) {
    if (event > 64) throw new Error('摩擦状态切换过于频繁，无法可靠积分。请缩短时间。')
    const modes = mode(groups, state)
    const changed = (p: Phase, i: number) => {
      const g = groups[i]
      if (!g.limit) return false
      if (modes[i].stuck) return !holds(g, drive(g, p.q))
      return modes[i].sign * p.v[i] < 0
    }
    let next = step(model, state, modes, dt),
      interval = dt
    if (groups.some((_, i) => changed(next, i))) {
      let low = 0
      for (let it = 0; it < 46; it++) {
        const mid = (low + interval) / 2
        const test = step(model, state, modes, mid)
        if (groups.some((_, i) => changed(test, i))) {
          interval = mid
          next = test
        } else low = mid
      }
      for (let i = 0; i < groups.length; i++) {
        if (modes[i].stuck && changed(next, i)) {
          if (!stats.released.has(i)) stats.released.set(i, end - dt + interval)
        } else if (changed(next, i)) next.v[i] = 0
      }
    }
    groups.forEach((group, i) => {
      const belt = group.root.belt
      // A stop that lands exactly on a sample may round to a tiny positive
      // speed. Otherwise the last displayed frame would still show sliding.
      if (
        Math.abs(next.v[i]) < Math.abs(state.v[i]) &&
        Math.abs(next.v[i]) <= 1e-12 * Math.max(Math.abs(group.root.v0 - belt), Math.abs(state.v[i]))
      ) {
        next.v[i] = 0
        if (group.limit && !stats.stopped.has(i)) stats.stopped.set(i, end - dt + interval)
      }
      // With no dry friction, the turning point need not be a force event.
      // Split the path there so a velocity sign change cannot cancel distance.
      if (belt) {
        // Belt rails are independent. Relative speed cannot reverse within
        // a friction regime, but world velocity can change sign.
        stats.slip ??= groups.map(() => 0)
        stats.slip[i] += Math.abs(next.q[i] - state.q[i])
        const vi = state.v[i] + belt,
          vf = next.v[i] + belt
        travel[i] +=
          vi * vf < 0
            ? (interval * (vi * vi + vf * vf)) / (2 * Math.abs(vf - vi))
            : 0.5 * interval * Math.abs(vi + vf)
      } else if (state.v[i] * next.v[i] < 0) {
        const sign = Math.sign(state.v[i])
        const turn = peak(model, state, modes, interval, (p) => sign * p.v[i]).q[i]
        travel[i] += Math.abs(turn - state.q[i]) + Math.abs(next.q[i] - turn)
      } else travel[i] += Math.abs(next.q[i] - state.q[i])
    })
    if (!stats.trial && (model.ropes.length || model.springs.length)) {
      checkExtrema(model, state, next, modes, interval)
    }
    dt -= interval
    state = next
    if (!stats.trial && (model.ropes.length || model.springs.length)) forces(model, state, stats)
  }
  return state
}

type Bounds = { lo: number; hi: number }
const times = (x: Bounds, s: number): Bounds => (s === 1 ? x : { lo: -x.hi, hi: -x.lo })
class SlackError extends Error {}
function slack(): never {
  throw new SlackError('绳子需要承受推力，会发生松弛。请核对绳端方向、外力或缩短观察时间。')
}
/** Each static contact permits an interval of forces. Propagate admissible
 * tensions up the tree; a downward pass recovers them only if unique. */
function statics(
  root: Particle,
  local: number[],
  friction: number[],
  tensions: number[],
  tol: number,
  signed = false,
) {
  const ranges: Bounds[] = []
  const feasible = (p: Particle): Bounds => {
    let lo = local[p.i] - p.limit,
      hi = local[p.i] + p.limit
    for (const edge of p.children) {
      const allowed = times(feasible(edge.child), -edge.there)
      const bilateral = signed || edge.wire.weld
      if (!bilateral && allowed.hi < -tol) slack()
      const bound = (ranges[edge.wire.index] = bilateral
        ? allowed
        : { lo: Math.max(0, allowed.lo), hi: Math.max(0, allowed.hi) })
      const pull = times(bound, edge.here)
      lo += pull.lo
      hi += pull.hi
    }
    return { lo, hi }
  }
  const { lo, hi } = feasible(root)
  if (lo > tol || hi < -tol) slack()
  const select = (p: Particle, incoming: number) => {
    let total = local[p.i] + incoming
    let low = total - p.limit,
      high = total + p.limit
    for (const edge of p.children) {
      const b = times(ranges[edge.wire.index], edge.here)
      low += b.lo
      high += b.hi
    }
    for (const edge of p.children) {
      const b = times(ranges[edge.wire.index], edge.here)
      const small = Math.max(b.lo, b.hi - high),
        large = Math.min(b.hi, b.lo - low)
      if (small - large > tol) slack()
      if (large - small > tol) throw new Error('多个静摩擦力与绳张力不唯一，请补充一个力的大小或调整约束。')
      const pull = (small + large) / 2
      const raw = pull * edge.here
      const tension = (tensions[edge.wire.index] = signed || edge.wire.weld ? raw : Math.max(0, raw))
      total += pull
      select(edge.child, edge.there * tension)
    }
    friction[p.i] = -total
  }
  select(root, 0)
}

function projected(state: Phase, p: Particle) {
  return state.q[p.group] * p.c
}
function peak(model: Model, from: Phase, modes: Mode[], dt: number, rate: (p: Phase) => number) {
  let lo = 0,
    hi = dt
  for (let i = 0; i < 36; i++) {
    const mid = (lo + hi) / 2
    if (rate(step(model, from, modes, mid)) > 0) lo = mid
    else hi = mid
  }
  return step(model, from, modes, hi)
}
/** A coordinate can reach a guide, then reverse before the next sample.
 * Test local maxima of each shortening using the same continuous step. */
function checkExtrema(model: Model, from: Phase, to: Phase, modes: Mode[], dt: number) {
  const inspect = (s: Bond) => {
    const a = s.a,
      b = s.b
    const va = (p: Phase) => s.da * a.c * p.v[a.group]
    const vb = (p: Phase) => (b ? s.db * b.c * p.v[b.group] : 0)
    function atPeak(rate: (p: Phase) => number) {
      if (rate(from) <= 0 || rate(to) >= 0) return
      deformation(s, peak(model, from, modes, dt, rate))
    }
    if (s.lengthA !== undefined) atPeak(va)
    if (s.lengthB !== undefined) atPeak(vb)
    if (s.gap !== undefined) atPeak((p) => va(p) + vb(p))
  }
  model.ropes.forEach(inspect)
  model.springs.forEach(inspect)
}
function deformation(s: Bond, state: Phase, trial = false) {
  const da = s.da * projected(state, s.a),
    db = s.b ? s.db * projected(state, s.b) : 0
  if (
    !trial &&
    ((s.lengthA !== undefined && da >= s.lengthA * (1 - 1e-10)) ||
      (s.lengthB !== undefined && db >= s.lengthB * (1 - 1e-10)) ||
      (s.gap !== undefined && da + db >= s.gap * (1 - 1e-10)))
  ) {
    throw new Error('物体将越过连接点或与另一端相遇。请缩短观察时间，或核对初始坐标。')
  }
  return s.stretch - da - db
}
function forces(model: Model, state: Phase, stats: Stats) {
  const { parts, groups, ropes, springs } = model
  const modes = mode(groups, state),
    acc = acceleration(groups, modes, state.q)
  const local = parts.map((p) => p.drive)
  const stretches = springs.map((s) => {
    const e = deformation(s, state, stats.trial)
    local[s.a.i] += s.k * e * s.da
    if (s.b) local[s.b.i] += s.k * e * s.db
    return e
  })
  const friction = parts.map(() => 0),
    tensions = ropes.map(() => 0)
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i]
    // Scale tolerances to the actual component forces, never to one newton.
    const scale = g.members.reduce(
      (total, p) => total + Math.abs(local[p.i]),
      g.kinetic + g.m * Math.abs(acc[i]),
    )
    const tol = 1e-11 * (scale + (modes[i].stuck ? g.limit : 0))
    if (modes[i].stuck) {
      try {
        statics(g.root, local, friction, tensions, tol)
      } catch (error) {
        if (!stats.allowSlack || !(error instanceof SlackError)) throw error
        statics(g.root, local, friction, tensions, tol, true)
      }
    } else {
      // Force required from the parent rope, by subsystem balance.
      const visit = (p: Particle): number => {
        const f = (friction[p.i] = -p.kinetic * p.c * modes[i].sign)
        let missing = p.m * p.c * acc[i] - local[p.i] - f
        for (const edge of p.children) {
          const tension = visit(edge.child) * edge.there
          const signed = stats.allowSlack || edge.wire.weld
          if (!signed && tension < -tol) slack()
          tensions[edge.wire.index] = signed ? tension : Math.max(0, tension)
          missing -= edge.here * tension
        }
        return missing
      }
      visit(g.root)
    }
  }
  for (const r of ropes) stats.length = Math.max(stats.length, Math.abs(deformation(r, state, stats.trial)))
  return { acc, friction, tensions, stretches }
}

export function key(p: Particle, s: string) {
  return p.i ? s + (p.i + 1) : s
}
export interface Stats {
  trial?: boolean
  allowSlack?: boolean
  slip?: number[]
  length: number
  energy: number
  force: number
  stopped: Map<number, number>
  released: Map<number, number>
}
function sum(a: number, b: number) {
  return Math.abs(a + b) < Number.EPSILON * 16 * (Math.abs(a) + Math.abs(b)) ? 0 : a + b
}
export function sample(model: Model, state: Phase, travel: number[], t: number, stats: Stats): Frame {
  const { parts, springs, ropes, g } = model
  const { acc, friction, tensions, stretches } = forces(model, state, stats)
  const values: Record<string, number> = { t }
  const arrows: Force[][] = parts.map(() => [])
  let work = 0,
    delta = 0,
    scale = 0
  function along(p: Particle, label: string, f: number) {
    if (f !== 0 && p.hasMass) arrows[p.i].push({ label, fx: p.u * f, fy: p.w * f })
  }
  for (const wire of ropes) {
    const T = (values['T' + (wire.index + 1)] = tensions[wire.index])
    const label = wire.weld ? '结合力' : 'T'
    along(wire.a, label, wire.da * T)
    along(wire.b!, label, wire.db * T)
  }
  for (const s of springs) {
    const e = (values['e' + (s.index + 1)] = stretches[s.index])
    const f = (values['Fs' + (s.index + 1)] = s.k * e)
    const now = (values['Us' + (s.index + 1)] = (s.k * e * e) / 2),
      start = (s.k * s.stretch ** 2) / 2
    delta += now - start
    scale += now + start
    along(s.a, 'Fₛ', s.da * f)
    if (s.b) along(s.b, 'Fₛ', s.db * f)
  }
  const bodies = parts.map((p): State => {
    const store = (name: string, val: number) => {
      values[key(p, name)] = val
    }
    const { id, m, u, w, v0, normal, Fx, Fy, belt } = p
    const list = arrows[p.i]
    if (p.hasMass) {
      list.push({ label: 'G', fx: 0, fy: -m * g })
      if (Fx !== 0 || Fy !== 0) list.push({ label: 'F', fx: Fx, fy: Fy })
    }
    let ax: number, ay: number, vx: number, vy: number, dx: number, dy: number
    let displacement: number, v: number
    if (p.free) {
      ;({ ax, ay } = ballisticAcceleration(p, g))
      vx = sum(v0 * u, ax * t)
      vy = sum(v0 * w, ay * t)
      dx = (sum(v0 * u, vx) * t) / 2
      dy = (sum(v0 * w, vy) * t) / 2
      v = Math.hypot(vx, vy)
      displacement = u * dx + w * dy
      const peakTime = ay < 0 ? Math.max(0, Math.min(t, (-v0 * w) / ay)) : dy > 0 ? t : 0
      store('peak', p.y + peakTime * (v0 * w + (ay * peakTime) / 2))
      store('a', Math.hypot(ax, ay))
    } else {
      const a = p.c * acc[p.group]
      displacement = sum(projected(state, p), belt * t)
      v = sum(p.c * state.v[p.group], belt)
      dx = u * displacement
      dy = w * displacement
      vx = u * v
      vy = w * v
      ax = u * a
      ay = w * a
      store('a', a)
      store('s', displacement)
      store('distance', travel[p.group])
      store('avgVelocity', t ? displacement / t : v0)
      store('avgSpeed', t ? travel[p.group] / t : Math.abs(v0))
      if (p.hasMass) {
        const slip = belt ? (stats.slip?.[p.group] ?? 0) : travel[p.group]
        store('relativeSpeed', p.c * state.v[p.group])
        store('slipDistance', slip)
        store('Q', p.kinetic * slip)
      }
      if (p.hasMass) {
        if (normal > 0) list.push({ label: 'N', fx: -normal * w, fy: normal * u })
        along(p, 'f', friction[p.i])
        store('N', normal)
        store('f', friction[p.i])
      }
    }
    const x = sum(p.x, dx),
      y = sum(p.y, dy)
    for (const [k, val] of Object.entries({ x, y, dx, dy, v, vx, vy, ax, ay })) store(k, val)
    const kinetic = (m * v * v) / 2,
      start = (m * v0 * v0) / 2,
      potential = m * g * dy
    // Wf = ∫f(v−b)dt + b∫f dt. The first term is dissipation
    // and the impulse in the second also includes static friction.
    const wf = p.free
      ? 0
      : belt
        ? -p.kinetic * (stats.slip?.[p.group] ?? 0) + belt * (m * (v - v0) - p.drive * t)
        : -p.kinetic * travel[p.group]
    const applied = Fx * dx + Fy * dy
    delta += kinetic - start + potential
    work += wf + applied
    scale += kinetic + start + Math.abs(potential) + Math.abs(wf) + Math.abs(applied)
    if (p.hasMass) {
      for (const [k, val] of Object.entries({
        K: kinetic,
        U: m * g * y,
        dU: potential,
        W: applied,
        Wg: -potential,
        Wf: wf,
        Wnet: kinetic - start,
        p: m * v,
        px: m * vx,
        py: m * vy,
        dp: m * (v - v0),
        dpx: m * (vx - v0 * u),
        dpy: m * (vy - v0 * w),
        P: Fx * vx + Fy * vy,
        Pg: -m * g * vy,
        PgAvg: t ? -potential / t : -m * g * vy,
        power: t ? applied / t : p.load * v0,
        G: m * g,
      }))
        store(k, val)
      const rx = list.reduce((r, f) => r + f.fx, -m * ax),
        ry = list.reduce((r, f) => r + f.fy, -m * ay)
      stats.force = Math.max(
        stats.force,
        Math.hypot(rx, ry) / (1 + list.reduce((s, f) => s + Math.hypot(f.fx, f.fy), 0)),
      )
    }
    return { id, x, y, vx, vy, ax, ay, forces: list }
  })
  stats.energy = Math.max(stats.energy, Math.abs(delta - work) / (1 + scale))
  if (!Object.values(values).every(Number.isFinite)) throw new Error('计算溢出，请减小参数量级。')
  return { t, bodies, values }
}

export function integrate(model: Model) {
  const stats: Stats = { force: 0, length: 0, energy: 0, stopped: new Map(), released: new Map() }
  let state = initialPhase(model)
  const travel = model.groups.map(() => 0)
  // At least 32 samples per shortest possible period, then substep for accuracy.
  const count = Math.max(
    120,
    Math.min(600, Math.ceil(model.duration * 60)),
    Math.ceil(5.1 * model.maxOmega * model.duration),
  )
  const n = Math.max(1, Math.ceil((model.duration * model.maxOmega) / (count * 0.023)))
  const dt = model.duration / (count * n)
  const frames: Frame[] = [sample(model, state, travel, 0, stats)]
  for (let i = 1; i <= count; i++) {
    for (let j = 0; j < n; j++) state = advance(model, state, dt, travel, stats, ((i - 1) * n + j + 1) * dt)
    frames.push(sample(model, state, travel, model.duration * (i / count), stats))
  }
  if (!(stats.force < 1e-7 && stats.length < 1e-6 && stats.energy < 1e-6)) {
    throw new Error('力的平衡、绳长或能量误差超限。请缩短计算时间或检查输入量级。')
  }
  return { frames, stats }
}
