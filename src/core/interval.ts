import type { Frame, Scene } from './types'
import { compile, type Model } from './dynModel'
import { advance, initialPhase, sample as renderState, type Phase, type Stats } from './dynIntegrate'

type Read = (frame: Frame) => number
type Direction = -1 | 0 | 1
interface Checkpoint {
  phase: Phase
  travel: number[]
  slip?: number[]
}
export interface Interval {
  model: Model
  duration: number
  dt: number
  stats: Stats
  sample(t: number): Frame
  accept(t: number): Frame
  firstRoot(read: Read, from?: number, to?: number, direction?: Direction, rate?: Read): number | undefined
  firstSlack(from?: number, to?: number): { time: number; index: number } | undefined
  firstSeparation(ropeIndex: number, from?: number, to?: number): number | undefined
}

function fresh(trial: boolean, allowSlack: boolean): Stats {
  return { force: 0, length: 0, energy: 0, stopped: new Map(), released: new Map(), trial, allowSlack }
}
function bisect(left: number, right: number, crossed: (t: number) => boolean) {
  for (let i = 0; i < 56; i++) {
    const mid = left + (right - left) * 0.5
    if (mid === left || mid === right) break
    if (crossed(mid)) right = mid
    else left = mid
  }
  return right
}

/**
 * One continuous phase, with times local to its initial condition. Trial
 * states are reusable but never advance the independently validated prefix.
 * A later geometry violation must not veto an earlier change of constraints.
 */
export function makeInterval(scene: Scene, allowSlack: boolean): Interval {
  const model = compile({ ...scene, ground: false }, true)
  const { duration, maxOmega, groups } = model
  const count = Math.max(32, Math.min(240, Math.ceil(duration * 60)), Math.ceil((maxOmega * duration) / 0.09))
  const dt = duration / count
  const at = (i: number) => (i === count ? duration : i * dt)
  const stats = fresh(false, allowSlack)
  const trial = fresh(true, true)
  const initial: Checkpoint = { phase: initialPhase(model), travel: groups.map(() => 0) }
  const grid: Checkpoint[] = [initial]
  const frames = new Map<number, Frame>()
  const valid = (t: number) => {
    if (!Number.isFinite(t) || t < 0 || t > duration + Number.EPSILON * 16 * duration)
      throw new Error('取样时间超出当前运动阶段。')
    return Math.min(t, duration)
  }
  const index = (t: number) => {
    const n = Math.min(count, Math.floor(t / dt))
    if (n < count && at(n + 1) <= t) return n + 1
    return n > 0 && at(n) > t ? n - 1 : n
  }
  function advanceTo(source: Checkpoint, start: number, end: number, audit: Stats): Checkpoint {
    if (start === end) return source
    let phase = source.phase
    const travel = source.travel.slice()
    audit.slip = source.slip?.slice()
    // Fixed substeps bound RK phase error for coupled springs. The
    // diagonal oscillator/constant-acceleration update is already exact.
    const n = model.independent ? 1 : Math.max(1, Math.ceil(((end - start) * maxOmega) / 0.005))
    const h = (end - start) / n
    for (let j = 1; j <= n; j++) phase = advance(model, phase, h, travel, audit, start + j * h)
    return { phase, travel, slip: audit.slip }
  }
  function frameAt(c: Checkpoint, t: number, audit: Stats) {
    audit.slip = c.slip
    return renderState(model, c.phase, c.travel, t, audit)
  }
  function checkpoint(i: number) {
    if (i > 12000) throw new Error('本阶段振动次数过多，请缩短观察时间或降低劲度系数。')
    while (grid.length <= i) {
      const j = grid.length
      grid.push(advanceTo(grid[j - 1], at(j - 1), at(j), trial))
    }
    return grid[i]
  }
  // Cache only shared grid frames, never arbitrary bisection probes. Public
  // sample() reconstructs a fresh Frame so the caller may relabel it.
  function probe(t: number, cache = true): Frame {
    const i = index(t),
      start = at(i)
    const midpoint = cache && count <= 1024 && i < count && t === (start + at(i + 1)) / 2
    if ((start === t || midpoint) && cache) {
      const key = midpoint ? i + 0.5 : i
      let frame = frames.get(key)
      if (!frame) {
        frame = frameAt(advanceTo(checkpoint(i), start, t, trial), t, trial)
        frames.set(key, frame)
      }
      return frame
    }
    return frameAt(advanceTo(checkpoint(i), start, t, trial), t, trial)
  }
  let lastTime = 0,
    validated = initial,
    validatedIndex = 0
  function accept(time: number) {
    const t = valid(time)
    if (t < lastTime) throw new Error('已接纳的运动时间不能倒退，请用 sample 回看。')
    const goal = index(t)
    if (goal > 12000) throw new Error('振动次数过多，请缩短阶段时长。')
    // Keep checkpoints on the same fixed grid as probe(), regardless of
    // the frame spacing requested by the presentation layer.
    while (validatedIndex < goal) {
      validated = advanceTo(validated, at(validatedIndex), at(validatedIndex + 1), stats)
      validatedIndex++
    }
    const state = advanceTo(validated, at(validatedIndex), t, stats)
    const frame = frameAt(state, t, stats)
    if (!(stats.force < 1e-7 && stats.length < 1e-6 && stats.energy < 1e-6))
      throw new Error('当前阶段的受力、绳长或能量校验失败，请核对模型和时间范围。')
    lastTime = t
    return frame
  }

  /** Search (from,to]. Entering a zero plateau counts; starting on one
   * does not. A known derivative splits intervals at sub-frame extrema.
   * For tensions without a supplied derivative, use a local quadratic
   * estimate then refine the extremum against the actual dynamics. */
  function firstRoot(read: Read, from = 0, to = duration, direction: Direction = 0, rate?: Read) {
    const start = valid(from),
      end = valid(to)
    if (start >= end) return
    const value = (t: number, fn = read) => {
      const v = fn(probe(t))
      if (!Number.isFinite(v)) throw new Error('事件条件引用了未知或无效的物理量。')
      return v
    }
    function crossing(a: number, b: number, fa: number, fb: number) {
      if (fa === 0 || b <= a) return
      const rising = fa < 0
      if (direction !== 0 && (rising ? 1 : -1) !== direction) return
      if (rising ? fb < 0 : fb > 0) return
      return bisect(a, b, (t) => (rising ? value(t) >= 0 : value(t) <= 0))
    }
    let a = start,
      fa = value(a),
      da = rate ? value(a, rate) : 0
    let scale = Math.abs(fa)
    for (let i = index(a) + 1; a < end; i++) {
      const b = Math.min(at(i), end),
        fb = value(b),
        db = rate ? value(b, rate) : 0
      scale = Math.max(scale, Math.abs(fb))
      const tolerance = 256 * Number.EPSILON * scale
      const splits: number[] = []
      if (rate) {
        // On release from a taut constraint both gap and gap rate start at
        // zero. With a spring the first nonzero term can even be cubic. The
        // next contact may already have occurred before the first grid node.
        if (fa === 0 && da === 0 && fb !== 0) {
          for (let k = 1; k <= 20; k++) {
            const inner = a + (b - a) * 2 ** -k
            const level = value(inner)
            if (level * fb < 0) {
              splits.push(inner)
              break
            }
            if (level === 0 && value(inner, rate) === 0) break
          }
        }
        if (da !== 0 && (db === 0 || da * db < 0)) {
          const stationary = bisect(a, b, (t) => (da > 0 ? value(t, rate) <= 0 : value(t, rate) >= 0))
          // At a grazing touch, tiny position roundoff can otherwise create
          // a spurious early collision with nonzero closing velocity.
          if (
            fa !== 0 &&
            Math.abs(value(stationary)) <= tolerance &&
            (!direction || Math.sign(da) === direction)
          )
            return stationary
          splits.push(stationary)
        }
      } else {
        const mid = (a + b) / 2,
          fm = value(mid)
        const curvature = fa + fb - 2 * fm
        const width = b - a
        if (
          curvature !== 0 &&
          Math.abs(curvature) > 1e-12 * Math.max(Math.abs(fa), Math.abs(fb), Math.abs(fm))
        ) {
          const vertex = Math.min(1, 0.5 + (fa - fb) / (4 * curvature))
          if (vertex > 0 && (vertex < 1 || Math.abs(fb) <= tolerance)) {
            const extremum = fm - 2 * curvature * (vertex - 0.5) ** 2
            if ((curvature > 0 ? extremum : -extremum) <= 0.1 * Math.abs(curvature)) {
              // Ternary refinement is local and invoked only when a
              // hidden crossing is plausible. Include the fitted vertex for
              // exact quadratic tangencies.
              const fitted = a + vertex * width
              if (
                fa !== 0 &&
                Math.abs(extremum) <= tolerance &&
                Math.abs(value(fitted)) <= tolerance &&
                (!direction || direction === -Math.sign(fa))
              )
                return fitted
              let lo = a,
                hi = b
              const sign = Math.sign(curvature)
              for (let j = 0; j < 40; j++) {
                const left = lo + (hi - lo) / 3,
                  right = hi - (hi - lo) / 3
                if (sign * value(left) < sign * value(right)) hi = right
                else lo = left
              }
              splits.push(a + vertex * width, (lo + hi) / 2)
            }
          }
        }
        splits.push(mid)
      }
      let left = a,
        level = fa
      for (const t of [...splits.sort((p, q) => p - q), b]) {
        if (t <= left) continue
        const ft = t === b ? fb : value(t)
        const root = crossing(left, t, level, ft)
        if (root !== undefined) return root
        left = t
        level = ft
      }
      if (b === end && fa !== 0 && Math.abs(fb) <= tolerance && (!direction || direction === -Math.sign(fa)))
        return b
      a = b
      fa = fb
      da = db
    }
  }

  // A rope only pulls (T >= 0), a unilateral rear contact only pushes
  // (T <= 0). In both cases detect loss of the permitted sign.
  function constraintLoss(ropeIndex: number, sign: 1 | -1, from: number, to: number) {
    const rope = model.ropes[ropeIndex]
    if (!rope) throw new Error('未找到指定的约束编号。')
    const k = 'T' + (rope.index + 1)
    const get = (f: Frame) => sign * f.values[k]
    const force = (t: number) => get(probe(t))
    const start = valid(from)
    const upper = valid(to)
    if (upper < start) return
    // A zero-tension touch without any negative continuation is not
    // slack. Bracket a true negative first, then solve for zero.
    const group = groups[rope.a.group]
    const roundoff = group.members.reduce(
      (s, p) => s + Math.abs(p.drive) + p.m * maxOmega * Math.abs(p.v0),
      0,
    )
    const tol =
      1e-11 * Math.max(Math.abs(force(start)), Math.abs(group.drive), group.kinetic, roundoff, 1e-12)
    let time: number | undefined
    if (force(start) < -tol) time = start
    else {
      const bad = firstRoot((f) => get(f) + tol, start, upper, -1)
      if (bad !== undefined && force(bad) < 0) {
        let lo = Math.max(start, bad - dt)
        while (lo > start && force(lo) < 0) lo = Math.max(start, lo - dt)
        time = force(lo) < 0 ? lo : bisect(lo, bad, (t) => force(t) < 0)
        if (time - start <= 1e-13 * Math.max(1, duration)) time = start
      }
    }
    return time
  }
  function firstSeparation(ropeIndex: number, from = 0, to = duration) {
    if (!model.ropes[ropeIndex]?.weld) throw new Error('分离判定需要临时结合的接触约束。')
    return constraintLoss(ropeIndex, -1, from, to)
  }
  function firstSlack(from = 0, to = duration) {
    if (!allowSlack) return
    let first: { time: number; index: number } | undefined
    for (const rope of model.ropes) {
      if (rope.weld) continue
      const time = constraintLoss(rope.index, 1, from, first?.time ?? to)
      if (time !== undefined && (!first || time < first.time)) first = { time, index: rope.index }
    }
    return first
  }
  return {
    model,
    duration,
    dt,
    stats,
    sample: (t) => probe(valid(t), false),
    accept,
    firstRoot,
    firstSlack,
    firstSeparation,
  }
}
