import { fields, patch } from '../params'
import { solve } from './solve'
import { validate } from './validate'
import { guard } from './modBase'
import type { Scene, Solution } from './types'

export interface FitRequest {
  scene: Scene
  path: string
  metric: string
  target: number
  min: number
  max: number
}

interface Point {
  x: number
  y: number
}
const ambiguous = '采样发现观测量不单调或可能有多个解，请缩小参数区间。'
const plateau = '观测量不变或出现平台，不能唯一反推出参数。请更换观测量或缩小区间。'
const jump = '观测值可能跳变，或变化过于陡峭，无法可靠反求。请缩小区间。'
const precision = '参数间隔太小，或输入精度被截断。请检查区间与有效数字。'

/** A branch is determined by physical events and active constraints, not
 * timestamps or measured values, which must be free to vary with x. */
function branch(s: Scene, r: Solution, pathKey: string) {
  const path = r.stages?.map((stage, i) => [
    s.domain === 'spatial'
      ? r.frames.find((f) => f.phase === i)?.spatialContacts?.map((c) => [c.pair, c.mode])
      : undefined,
    stage.kind,
    stage.ruleIds,
    stage.kind === 'rule' && s.domain !== 'mechanism' ? '' : stage.label.split(' · ')[0],
    stage.slack,
    stage.scene.bodies.map((b) => b.motion ?? b.kind),
    stage.disabled,
    stage.scene.links?.map((l) => [l.kind, l.id, l.a, l.b]),
    stage.scene.contacts?.map((c) => [c.a, c.b, c.stick]),
  ])
  // A dry-friction transition can occur between events. Compare the
  // sequence of sliding directions and stationary plateaus per rail.
  const motion = s.bodies.map(() => [] as number[])
  const frictionFit = /\.mu(?:Static)?$/.test(pathKey)
  for (const f of r.frames) {
    const bodies = r.stages?.[f.phase ?? 0]?.scene.bodies ?? s.bodies
    bodies.forEach((b, i) => {
      if (
        (b.kind !== 'rail' && b.motion !== 'path') ||
        (!b.mu &&
          !b.muStatic &&
          !b.beltSpeed &&
          !(frictionFit && (b.mu !== undefined || b.muStatic !== undefined)))
      )
        return
      const suffix = i ? String(i + 1) : ''
      const relative = f.values['v' + suffix] - (b.beltSpeed ?? 0)
      const mode = Math.abs(relative) < 1e-10 ? 0 : Math.sign(relative)
      if (!mode && Math.abs(f.values['a' + suffix]) > 1e-10) return
      if (motion[i].at(-1) !== mode) motion[i].push(mode)
    })
  }
  const terminal = r.stages?.at(-1)?.scene ?? s
  const landing = s.ground
    ? r.frames
        .at(-1)
        ?.bodies.map(
          (p, i) =>
            (terminal.bodies[i].kind === 'free' || terminal.bodies[i].motion === 'plane') &&
            Math.abs(p.y) < 1e-9,
        )
    : undefined
  return JSON.stringify([path, motion, landing])
}

/** Return a forward-verified candidate inside a sampled monotone bracket.
 * Finite probes cannot certify uniqueness between samples or outside it. */
export function fit(req: FitRequest): { scene: Scene; value: number; measured: number; evaluations: number } {
  const { path, metric, target, min, max } = req
  const scene = validate(req.scene)
  guard(
    scene.domain === 'dynamics' ||
      scene.domain === 'collision' ||
      scene.domain === 'mechanism' ||
      scene.domain === 'spatial',
    '当前参数反求支持轨道、抛体、刚体与碰撞力学。',
  )
  guard(
    scene.displacement === undefined && scene.finalSpeed === undefined,
    '请先将已知末态反求模型改为正向运动模型。',
  )
  guard(
    [min, max, target].every(Number.isFinite) && min < max,
    '目标值和上下限必须为有限数，且下限应小于上限。',
  )
  guard(typeof metric === 'string' && !!metric.trim() && metric.length <= 64, '请选择可计算的观测量。')
  const field = fields(scene, scene).find((f) => f.path === path)
  guard(field, '参数路径不在当前模型可调范围内。')
  guard(
    min >= field.min && max <= field.max,
    `${field.label}区间超出参数范围，请在 ${field.min} 至 ${field.max} ${field.unit} 内选择。`,
  )
  const width = max - min
  guard(Number.isFinite(width) && width > 1e-10 * Math.max(Math.abs(min), Math.abs(max)), precision)
  let evaluations = 0,
    signature: string | undefined
  const boundary = /^(?:at|before|after)\./.test(metric)

  function evaluate(requested: number) {
    guard(requested >= min && requested <= max && evaluations < 55, precision)
    const candidate = patch(scene, field!, requested)
    const x = fields(candidate, scene).find((f) => f.path === path)?.value
    guard(
      x !== undefined &&
        Number.isFinite(x) &&
        x >= min &&
        x <= max &&
        Math.abs(x - requested) <=
          Math.min(width * 1e-5, 6e-12 * Math.max(Math.abs(requested), Number.MIN_VALUE)),
      precision,
    )
    // The solver materializes event-side observations only on request.
    // Do not silently drop any targets already specified by the student.
    if (boundary && !candidate.targets?.includes(metric))
      candidate.targets = [...(candidate.targets ?? []), metric]
    let r: Solution
    try {
      evaluations++
      r = solve(candidate)
    } catch (error) {
      const why = error instanceof Error ? error.message : '模型无法计算。'
      throw new Error(`${field!.label} = ${x} ${field!.unit} 时无法取得可靠观测。${why}`)
    }
    const obs = r.metrics.find((m) => m.key === metric)
    guard(obs && Number.isFinite(obs.value), '缺少有效观测量，请核对目标键、已知条件和事件时刻。')
    const current = branch(candidate, r, path)
    if (signature === undefined) signature = current
    guard(current === signature, '区间内的事件顺序、连接状态或摩擦分支发生变化，请缩小区间。')
    return { x, y: obs.value, scene: candidate }
  }

  // Two off-grid probes reduce aliasing with periodic trajectories.
  const fractions = [
    ...Array.from({ length: 17 }, (_, i) => i / 16),
    Math.SQRT2 / 5,
    1 - Math.SQRT2 / 5,
  ].sort((a, b) => a - b)
  const points: Point[] = fractions.map((f) => evaluate(f === 1 ? max : min + width * f))
  const first = points[0],
    last = points.at(-1)!
  const direction = Math.sign(last.y - first.y)
  const span = Math.abs(last.y - first.y)
  const scale = Math.max(...points.map((p) => Math.abs(p.y)))
  const noise = 2e-11 * scale
  guard(Number.isFinite(span), jump)
  if (span <= noise) {
    if (points.some((p) => Math.abs(first.y - p.y) > noise)) throw new Error(ambiguous)
    throw new Error(plateau)
  }
  const delta = (a: Point, b: Point) => direction * (b.y - a.y)
  let steepest = 1,
    largest = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    guard(b.x > a.x, precision)
    const rise = delta(a, b)
    guard(rise >= -noise, ambiguous)
    guard(rise > noise, plateau)
    if (rise > largest) {
      largest = rise
      steepest = i
    }
  }
  // A jump concentrates almost the full change in ever smaller subintervals.
  if (largest > 0.4 * span) {
    let a = points[steepest - 1],
      b = points[steepest]
    for (let i = 0; i < 2; i++) {
      const mid = evaluate((a.x + b.x) / 2)
      guard(delta(a, mid) > noise && delta(mid, b) > noise, jump)
      if (delta(a, mid) > delta(mid, b)) b = mid
      else a = mid
    }
    guard(delta(a, b) < 0.93 * largest, jump)
  }
  // A large output range must not make a zero endpoint acceptable for
  // a small but nonzero target. Bound both absolute and relative error.
  const tol = Math.min(
    1e-10 * (Math.min(1, span) + Math.abs(target)),
    target === 0 ? Infinity : 1e-7 * Math.abs(target),
  )
  const residual = (p: Point) => Math.abs(p.y - target)
  guard(
    direction * (target - first.y) >= -tol && direction * (last.y - target) >= -tol,
    '目标不在该参数区间对应的观测范围内，请核对目标值与单位。',
  )
  let best = points.reduce((a, b) => (residual(a) <= residual(b) ? a : b))
  if (residual(best) > tol) {
    const i = points.findIndex((p) => direction * (p.y - target) > 0)
    let low = points[i - 1],
      high = points[i]
    for (let n = 0; n < 33 && evaluations < 52; n++) {
      // Interpolate within the bracket. Alternate with bisection when
      // repeated one-sided interpolation would fail to reduce its width.
      const ratio = (target - low.y) / (high.y - low.y)
      const fraction = n % 2 && (ratio < 0.1 || ratio > 0.9) ? 0.5 : ratio
      const trial = evaluate(low.x + (high.x - low.x) * fraction)
      guard(trial.x > low.x && trial.x < high.x, jump)
      guard(delta(low, trial) >= -noise && delta(trial, high) >= -noise, ambiguous)
      if (residual(trial) < residual(best)) best = trial
      if (residual(best) <= tol) break
      if (direction * (trial.y - target) < 0) low = trial
      else high = trial
    }
  }
  guard(residual(best) <= tol, jump)
  // Check both available sides of the candidate, including exact grid hits.
  for (const side of [-1, 1]) {
    const x = best.x + side * width * 1e-5
    if (x < min || x > max) continue
    const neighbor = evaluate(x)
    const rise = side * delta(best, neighbor)
    guard(rise > noise, plateau)
    guard(rise < 0.01 * span, jump)
  }
  // Never return an interpolated value without an independent forward run.
  const checked = evaluate(best.x)
  guard(checked.x === best.x && residual(checked) <= tol, '候选值未通过正向回代，请检查目标和区间。')
  return { scene: checked.scene, value: checked.x, measured: checked.y, evaluations }
}
