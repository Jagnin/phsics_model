import type { Frame, Scene, Stage, Actuation } from './types'
import { Space, type Dynamics3, type Impact3 } from './spatialForces'
import { snapshot3 } from './spatialFrame'
import { integrate3 } from './spatialStep'
import { guard, tex, val } from './modBase'
import { spatialReport } from './spatialReport'

const active = (d: Dynamics3) => d.support.filter((l) => !l.c.pair.material && l.normal > 1e-9)
const soft = (d: Dynamics3) => d.support.filter((l) => l.c.pair.material)
const pressed = (d: Dynamics3) => soft(d).filter((l) => l.c.vn < -1e-9)
const taut = (d: Dynamics3) =>
  d.ropeForce.flatMap((x, i) => {
    const row = d.rig.ropes[i]
    if (!row.route?.k) return x > 1e-8 ? [i] : []
    if (Math.abs(row.gap) > 1e-11) return row.gap < 0 ? [i] : []
    if (Math.abs(row.speed) > 1e-9) return row.speed < 0 ? [i] : []
    const rate = row.row.reduce((a, t) => a + t.d.dot(d.a[t.index]) + t.t.dot(d.al[t.index]), row.bias)
    return rate < -1e-8 ? [i] : []
  })
// Clipping a moving face can renumber every point on the same support
// edge. A permutation alone must not generate a take-off or landing.
const signature = (d: Dynamics3) =>
  [
    active(d)
      .map((l) => (l.c.group?.hull || l.c.group?.panels ? 'face' + l.c.index : l.site) + l.mode)
      .sort(),
    soft(d).map((l) => l.site),
    pressed(d).map((l) => l.site),
    taut(d),
  ]
    .map((x) => x.join(','))
    .join('|')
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
  let starts = 0,
    peaks = 0,
    ends = 0,
    tauten = 0,
    loosen = 0,
    stops = 0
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
    if (hit?.constraints.length) {
      const ids = [...new Set(hit.constraints.map((p) => p.id))]
      details.push(
        ids.join('、') +
          ' 传递冲量。' +
          (hit.tight.length ? '绳索绷紧时消除使绳路继续伸长的速度分量。' : '') +
          (scene.joints?.length ? '关节按允许的运动方向限制速度变化。' : ''),
      )
    }
    const onset = taut(d).filter((i) => !previous || !taut(previous).includes(i))
    const snapped = hit?.tight.filter((i) => !previous || !taut(previous).includes(i)) ?? []
    if (onset.length || snapped.length) {
      const names = [...new Set([...onset, ...snapped])].map((i) => scene.ropes![i].id)
      ids.push('tight' + ++tauten)
      titles.push(names.join('、') + ' 绷紧')
      details.push('对各直线段与轮上圆弧的长度求和，计入每个移动导向点对两侧绳段的影响。')
      if (onset.some((i) => scene.ropes![i].k))
        details.push('弹性绳开始受拉后，张力随伸长量增加，不产生瞬间的绷紧冲量。')
      for (const i of snapped)
        details.push(
          scene.ropes![i].id +
            ' 的张力冲量约 ' +
            Number(world.lastRopeImpulse.get(i)!.toPrecision(6)) +
            ' N·s。',
        )
    }
    if (previous && taut(previous).some((i) => !taut(d).includes(i))) {
      ids.push('loose' + ++loosen)
      titles.push('绳索卸载')
      details.push('张力降为零，绳索不能提供推力。')
    }
    const material = soft(d),
      priorMat = previous ? soft(previous) : []
    const fresh = material.filter((l) => !priorMat.some((v) => v.site === l.site))
    const maximum = material.filter(
      (l) => l.c.vn >= -1e-9 && priorMat.some((v) => v.site === l.site && v.c.vn < -1e-9),
    )
    if (fresh.length) {
      ids.push('compress' + ++starts)
      titles.push('材料压缩')
      details.push('法向力随压缩量和压缩速度变化。接触期间逐步计算力、弹性势能和阻尼耗散。')
    }
    if (material.some((l) => l.c.vn < -1e-9 && priorMat.some((v) => v.site === l.site && v.c.vn >= -1e-9))) {
      titles.push('继续压缩')
      details.push('相对运动再次转向压缩，弹性力将随压缩量变化。')
    }
    if (maximum.length) {
      ids.push('peak' + ++peaks)
      titles.push('压缩极值')
      details.push(
        '法向相对速度降至零。' +
          maximum
            .map(
              (l) =>
                l.c.pair.a +
                ' 与 ' +
                l.c.pair.b +
                ' 压缩 ' +
                Number((-l.c.gap * 1000).toPrecision(5)) +
                ' mm',
            )
            .join('，') +
          '。',
      )
    }
    if (priorMat.some((l) => !material.some((v) => v.site === l.site))) {
      ids.push('recover' + ++ends)
      titles.push('材料接触结束')
      details.push('压缩量回到零，比较入射和分离速度可估计回弹程度。')
    }
    if (hit?.hits.length) {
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
    if (
      entered.some(
        (l) =>
          l.mode === 'stick' &&
          l.c.pair.rollingResistance &&
          old.some((o) => o.site === l.site && o.mode === 'roll'),
      )
    ) {
      ids.push('stop' + ++stops)
      titles.push('滚动停止')
      details.push('滚阻使相对滚动减慢。到零后重新检查静止所需的力与力矩。')
    }
    if (entered.some((l) => l.mode === 'roll')) ids.push('roll' + ++rolls)
    if (entered.some((l) => l.mode === 'slide')) ids.push('slide' + ++slides)
    for (const label of distinct(
      entered.map((l) => l.c.pair.a + (l.c.j >= 0 ? '–' + l.c.pair.b : '') + ' ' + tags[l.mode]),
    ))
      titles.push(label)
    if (exited.length && !hit)
      titles.push(
        exited.every((l) => current.some((p) => p.c.index === l.c.index)) ? '支撑点变化' : '脱离接触',
      )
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
      kind: hit?.hits.length ? 'impact' : prior ? 'rule' : 'initial',
      before,
      detail: details.join(''),
      equation,
      loss: hit?.loss,
    })
  }
  guard(
    world.contacts(z).every((c) => c.pair.material || c.gap >= -1e-8),
    '初始接触重叠，请检查坐标、几何尺寸和法向。',
  )
  guard(
    world.contacts(z).every((c) => !c.pair.material || c.gap >= -c.pair.material.maxCompression - 1e-10),
    '初始压缩超过材料允许范围，请核对坐标和接触半径。',
  )
  let d = world.evaluate(z)
  world.reference = d.energy
  const initial = world.closing(z) ? snapshot3(world, z, d, 0, 0) : undefined
  const first = world.impact(z)
  if (first) d = world.evaluate(z)
  open(d, first, [], undefined, initial)
  frames.push(snapshot3(world, z, d, 0, 0, first))
  for (let n = 0; t < horizon; n++) {
    guard(n < 25000 && frames.length < 5000, '空间运动变化过快或时间过长，请缩短观察时间。')
    const limit = Math.min(horizon, changes[0]?.time ?? Infinity)
    // Preserve fast experiments on the playback timeline. Collision
    // times remain localized by the solver inside each integration step.
    const cadence = Math.min(1 / 90, horizon / 96)
    const r = integrate3(world, z, d, Math.min(limit - t, 2 * cadence))
    const prev = d,
      last = frames.at(-1)!,
      phase = stages.length - 1
    t = limit - t - r.dt < 1e-12 ? limit : t + r.dt
    z = r.state
    const actions: Actuation[] = []
    while (changes.length && changes[0].time <= t) actions.push(changes.shift()!)
    const potential = actions.length || world.closing(z)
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
    const sampleGap = soft(d).length || scene.ropes?.some((r) => r.k) ? Math.min(1 / 90, r.dt * 5) : 1 / 90
    if (changed || t - last.t >= Math.min(cadence, sampleGap) || t === horizon)
      frames.push(snapshot3(world, z, d, t, stages.length - 1, hit))
  }
  stages.at(-1)!.end = t
  return spatialReport(world, frames, stages, changes)
}
function structuredCloneSafe(world: Space) {
  const s = world.start
  return { ...s, b: s.b.map((b) => ({ p: b.p.clone(), v: b.v.clone(), q: b.q.clone(), L: b.L.clone() })) }
}
