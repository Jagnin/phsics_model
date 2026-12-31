import type { Frame, Scene, Stage, Actuation } from './types'
import { Space, type Dynamics3, type Impact3 } from './spatialForces'
import { snapshot3 } from './spatialFrame'
import { integrate3 } from './spatialStep'
import { guard, tex, val } from './modBase'
import { spatialReport } from './spatialReport'

const active = (d: Dynamics3) => d.support.filter((l) => l.normal > 1e-9)
const signature = (d: Dynamics3) =>
  active(d)
    .map((l) => l.site + l.mode)
    .join(',')
const tags = { roll: '无滑动滚动', slide: '滑动', stick: '静止接触', smooth: '光滑接触', impact: '碰撞' }
const distinct = (list: string[]) => Array.from(new Set(list))
export function solveSpatial(scene: Scene) {
  const world = new Space(scene)
  let z = structuredCloneSafe(world),
    t = 0
  const horizon = scene.duration!,
    frames: Frame[] = [],
    stages: Stage[] = []
  const changes = [...(scene.actuations ?? [])].sort((a, b) => a.time - b.time)
  let rolls = 0,
    slides = 0
  function open(d: Dynamics3, hit: Impact3, actions: Actuation[], previous?: Dynamics3, before?: Frame) {
    guard(stages.length < 128, '接触状态切换过于频繁，当前不支持无限次弹跳或持续颤振，请缩短观察时间。')
    const prior = stages.at(-1)
    if (prior) prior.end = t
    const ids = actions.map((a) => a.id),
      titles: string[] = [],
      details: string[] = []
    let equation: string | undefined
    if (actions.length) {
      titles.push(...ids)
      details.push(
        ...actions.map(
          (a) =>
            a.body +
            '：' +
            [
              a.impulse && '施加冲量 (' + a.impulse.join(', ') + ') N·s',
              a.angularImpulse && '施加角冲量 (' + a.angularImpulse.join(', ') + ') N·m·s',
              a.push && '外力改为 (' + a.push.join(', ') + ') N',
              a.moment && '外力矩改为 (' + a.moment.join(', ') + ') N·m',
            ]
              .filter(Boolean)
              .join('，') +
            '。',
        ),
      )
    }
    if (hit) {
      ids.push('impact' + world.impacts)
      titles.push(hit.hits.length > 1 ? hit.hits.length + ' 点同时碰撞' : '发生碰撞')
      for (const [i, [jn, jt]] of hit.sums) {
        const p = scene.pairs![i]
        details.push(
          p.a +
            ' 与 ' +
            p.b +
            ' 各接触点法向冲量大小之和 ' +
            Number(jn.toPrecision(6)) +
            ' N·s，切向为 ' +
            Number(jt.toPrecision(6)) +
            ' N·s。',
        )
      }
      details.push('按接触点相对速度同时求各处冲量。切向冲量受摩擦上限约束，偏心作用会改变自转。')
      equation = tex`\|J_t\|\leq\mu J_n,\quad K^- - K^+\approx ${val(hit.loss)}\,\mathrm J`
    }
    const current = active(d),
      old = previous ? active(previous) : []
    const entered = current.filter((l) => !old.some((p) => p.site === l.site && p.mode === l.mode))
    const exited = old.filter((l) => !current.some((p) => p.site === l.site))
    if (entered.some((l) => l.mode === 'roll')) ids.push('roll' + ++rolls)
    if (entered.some((l) => l.mode === 'slide')) ids.push('slide' + ++slides)
    for (const label of distinct(
      entered.map((l) => l.c.pair.a + (l.c.j >= 0 ? '–' + l.c.pair.b : '') + ' ' + tags[l.mode]),
    ))
      titles.push(label)
    if (exited.length && !hit) titles.push('脱离接触')
    if (entered.some((l) => l.mode === 'roll')) {
      details.push('接触处的切向相对速度为零，所需静摩擦在上限内，接下来按无滑动条件求解。')
      equation ??= tex`\mathbf v_P=\mathbf v_C+\boldsymbol\omega\times\mathbf r_{CP},\quad \mathbf u_t=0`
    }
    if (entered.some((l) => l.mode === 'slide')) {
      details.push('接触点有相对滑动，或维持静止所需的摩擦超过上限。动摩擦方向与相对滑速相反。')
      equation ??= tex`\mathbf f=-\mu N\,\frac{\mathbf u_t}{\|\mathbf u_t\|}`
    }
    if (exited.length && !hit) details.push('卸载接触点不再提供法向或切向力。')
    if (!details.length)
      details.push('取世界坐标系，沿 +y 方向为上。联立质心运动与绕质心的转动方程，使用各接触点当前的法线。')
    stages.push({
      scene: { ...scene, bodies: structuredClone(world.body) },
      start: t,
      end: t,
      slack: [],
      label: titles.join(' · ') || '空间运动',
      ruleIds: ids,
      kind: hit ? 'impact' : prior ? 'rule' : 'initial',
      before,
      detail: details.join(''),
      equation,
      loss: hit?.loss,
    })
  }
  guard(
    world.contacts(z).every((c) => c.gap >= -1e-8),
    '初始接触重叠，请检查坐标、几何尺寸和法向。',
  )
  let d = world.evaluate(z)
  world.reference = d.energy
  const initial = d.contacts.some((c) => c.gap <= 2e-8 && c.vn < -3e-7)
    ? snapshot3(world, z, d, 0, 0)
    : undefined
  const first = world.impact(z)
  if (first) d = world.evaluate(z)
  open(d, first, [], undefined, initial)
  frames.push(snapshot3(world, z, d, 0, 0, first))
  for (let n = 0; t < horizon; n++) {
    guard(n < 25000 && frames.length < 5000, '空间运动变化过快或时间过长，请缩短观察时间。')
    const limit = Math.min(horizon, changes[0]?.time ?? Infinity)
    const r = integrate3(world, z, d, limit - t)
    const prev = d,
      last = frames.at(-1)!,
      phase = stages.length - 1
    t = limit - t - r.dt < 1e-12 ? limit : t + r.dt
    z = r.state
    const actions: Actuation[] = []
    while (changes.length && changes[0].time <= t) actions.push(changes.shift()!)
    const potential = actions.length || world.contacts(z).some((c) => c.gap <= 2e-8 && c.vn < -3e-7)
    let before = potential ? snapshot3(world, z, world.evaluate(z, prev.mode), t, phase) : undefined
    const eps = Math.min(r.dt * 0.25, 1e-8 * Math.max(1, t))
    function leftSide() {
      if (t - eps > last.t && t - eps < t) {
        const a = r.at(r.dt - eps)
        frames.push(snapshot3(world, a, world.evaluate(a, prev.mode), t - eps, phase))
      }
    }
    if (potential) leftSide()
    for (const action of actions) world.actuate(z, action)
    const hit = world.impact(z)
    d = world.evaluate(z)
    const changed = !!(actions.length || hit || signature(d) !== signature(prev))
    if (changed) {
      before ??= snapshot3(world, z, r.staticLimit ? prev : world.evaluate(z, prev.mode), t, phase)
      if (!potential) leftSide()
      open(d, hit, actions, prev, before)
    }
    if (changed || t - last.t >= 1 / 90 || t === horizon)
      frames.push(snapshot3(world, z, d, t, stages.length - 1, hit))
  }
  stages.at(-1)!.end = t
  return spatialReport(world, frames, stages, changes)
}
function structuredCloneSafe(world: Space) {
  const s = world.start
  return { ...s, b: s.b.map((b) => ({ p: b.p.clone(), v: b.v.clone(), q: b.q.clone(), L: b.L.clone() })) }
}
