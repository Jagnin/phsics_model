import { solveDynamics } from './dynamics'
import { guard, metric, step, tex, val } from './modBase'
import type { Scene, Solution, Step } from './types'

const insufficient = '条件不足，无法唯一确定运动。请补充初速度、加速度、时间、末速度或位移。'
const inconsistent = '已知条件相互矛盾，请核对速度方向、位移符号和时间。'

/** Positive roots of A t² + B t + C = 0. Use the product of roots
 * to recover the smaller one without catastrophic cancellation. */
function positiveTime(A: number, B: number, C: number) {
  let roots: number[]
  if (A === 0) {
    guard(B !== 0, C === 0 ? insufficient : inconsistent)
    roots = [-C / B]
  } else {
    let d = B * B - 4 * A * C
    if (Math.abs(d) <= 16 * Number.EPSILON * (B * B + Math.abs(4 * A * C))) d = 0
    guard(d >= 0, '在给定加速度下无法到达所给位移，请核对条件。')
    const q = -0.5 * (B + (B < 0 ? -1 : 1) * Math.sqrt(d))
    roots = d === 0 ? [-B / (2 * A)] : [q / A, C / q]
  }
  const times = roots.filter((x) => x > 0 && Number.isFinite(x))
  guard(times.length > 0, '给定条件没有正的时间解，请核对运动方向和数值。')
  guard(times.length === 1, '同一位置对应两个正时间，可能发生了折返。请补充时间或另一端的速度。')
  return times[0]
}

export function solveInverse(scene: Scene): Solution {
  const body = scene.bodies[0]
  guard(
    scene.domain === 'dynamics' &&
      scene.bodies.length === 1 &&
      body.kind === 'rail' &&
      body.angle === 0 &&
      !scene.ground &&
      !scene.links?.length &&
      !scene.fields?.length &&
      body.mu === undefined &&
      body.muStatic === undefined &&
      body.force === undefined,
    '反求未知量仅支持单物体水平匀变速直线运动，不能同时指定外力、摩擦、落地或连接。',
  )
  const { speed: u, acceleration: a } = body
  const { finalSpeed: v, displacement: s, ...base } = scene
  const given = [u, a, v, s, scene.duration].filter((x) => x !== undefined)
  guard(given.length >= 3, insufficient)
  guard(given.every(Number.isFinite), '给定的运动量必须是有限数值。')
  const steps: Step[] = []
  let t = scene.duration
  if (t === undefined) {
    let formula: string
    if (u !== undefined && v !== undefined && a !== undefined && a !== 0) {
      t = positiveTime(0, a, u - v)
      formula = tex`v=u+at`
    } else if (u !== undefined && v !== undefined && s !== undefined) {
      if (a === 0) guard(u === v, inconsistent)
      t = positiveTime(0, (u + v) / 2, -s)
      formula = tex`s=\tfrac12(u+v)t`
    } else {
      if (a === 0 && u !== undefined && v !== undefined) guard(u === v, inconsistent)
      guard(a !== undefined && s !== undefined && (u !== undefined || v !== undefined), insufficient)
      t = positiveTime(u !== undefined ? a / 2 : -a / 2, u ?? v!, -s)
      formula = u !== undefined ? tex`s=ut+\tfrac12at^2` : tex`s=vt-\tfrac12at^2`
    }
    steps.push(
      step(
        '反求运动时间',
        '用 u 表示初速度，v 表示末速度，取满足条件的唯一正时间。',
        tex`${formula},\quad t\approx ${val(t)}\,\mathrm s`,
        t,
      ),
    )
  }
  guard(t > 0, '运动时间必须大于零。')
  // Linear rows in (u, a·t). Normalizing by t avoids tiny determinants.
  const rows: [number, number, number][] = []
  if (u !== undefined) rows.push([1, 0, u])
  if (a !== undefined) rows.push([0, 1, a * t])
  if (v !== undefined) rows.push([1, 1, v])
  if (s !== undefined) rows.push([1, 0.5, s / t])
  const [[x, y, z], [r, p, d]] = rows
  const det = x * p - r * y
  guard(det !== 0, insufficient)
  const initial = (z * p - d * y) / det,
    delta = (x * d - r * z) / det,
    acc = delta / t
  guard(Number.isFinite(initial) && Number.isFinite(acc), '反推结果超出可计算范围。')
  const near = (one: number, two: number, scale: number) =>
    Math.abs(one - two) <= 1e-8 * Math.max(Math.abs(one), Math.abs(two)) + 1e-12 * scale
  const scale = Math.abs(initial) + Math.abs(delta)
  for (const [i, j, b] of rows) guard(near(i * initial + j * delta, b, scale), inconsistent)
  if (u === undefined || a === undefined) {
    steps.push(
      step(
        '联立速度与位移方程',
        '用 u 表示初速度，v 表示末速度。沿水平向右取正，各速度和位移均保留正负号。',
        tex`v=u+at,\quad s=ut+\tfrac12at^2`,
        0,
      ),
    )
  }
  if (u === undefined) {
    const lhs = a === undefined ? tex`2s/t-v` : v === undefined ? tex`s/t-at/2` : tex`v-at`
    steps.push(
      step(
        '反求初速度',
        '代入已知条件，解出初始时刻的速度。',
        tex`u=${lhs}\approx ${val(initial)}\,\mathrm{m/s}`,
        0,
      ),
    )
  }
  if (a === undefined)
    steps.push(
      step(
        '反求加速度',
        '将速度变化量与时间相除，或由位移消去末速度。',
        tex`a=${v === undefined ? '2(s-ut)/t^2' : '(v-u)/t'}\approx ${val(acc)}\,\mathrm{m/s^2}`,
        0,
      ),
    )
  const result = solveDynamics({
    ...base,
    duration: t,
    bodies: [{ ...body, speed: initial, acceleration: acc }],
  })
  const end = result.frames.at(-1)!.values
  guard(
    (v === undefined || near(end.v, v, scale)) && (s === undefined || near(end.s, s, scale * t)),
    inconsistent,
  )
  if (u === undefined) {
    result.metrics.unshift(metric('v0', '初速度', 'v₀', 'm/s', initial))
    for (const frame of result.frames) frame.values.v0 = initial
  }
  if (scene.duration === undefined) result.metrics.unshift(metric('t', '运动时间', 't', 's', t))
  result.steps.unshift(...steps)
  result.checks.unshift({
    label: '反求与回代',
    detail: '核对全部已知运动量，使用反求的初始条件正向计算，并与给定末态比较。',
  })
  return result
}
