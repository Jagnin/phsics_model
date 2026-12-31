import { guard, tex, val } from './modBase'
import { active, extra, fmtStage, rad, index, rigid, type World } from './transition'
import { suffix, linkId } from './stageSchema'
import type { Frame, Stage, Metric, Solution, Step } from './types'

/** Rebase interval-local work, path integrals and momenta to the original state. */
export function globalFrame(
  w: World,
  raw: Frame,
  start: number,
  phase: number,
  base: Record<string, number>,
): Frame {
  const t = start + raw.t
  const v: Record<string, number> = {
    ...raw.values,
    t,
    loss: w.loss,
    impacts: w.hits,
    impulseWork: w.impulseWork,
    removedEnergy: w.removedEnergy,
  }
  let balance = w.loss + w.removedEnergy - w.impulseWork
  let scale = 1 + w.loss + w.removedEnergy + Math.abs(w.impulseWork)
  for (const [i, b] of w.origin.bodies.entries()) {
    const k = suffix(i)
    for (const key of ['s', 'distance', 'slipDistance', 'Q', 'W', 'Wg', 'Wf', 'dU']) {
      const name = key + k
      if (v[name] !== undefined || base[name] !== undefined) v[name] = (v[name] ?? 0) + (base[name] ?? 0)
    }
    const p = raw.bodies[i]
    v['dx' + k] = p.x - (b.x ?? 0)
    v['dy' + k] = p.y - (b.y ?? 0)
    if (t && w.bodies[i].kind === 'rail') {
      v['avgVelocity' + k] = v['s' + k] / t
      v['avgSpeed' + k] = v['distance' + k] / t
    }
    if (v['peak' + k] !== undefined) v['peak' + k] = Math.max(v['peak' + k], base['peak' + k] ?? -Infinity)
    if (!b.mass) continue
    const K = (b.mass * b.speed! ** 2) / 2
    const momentum = b.mass * b.speed!
    v['dp' + k] = v['p' + k] - momentum
    v['dpx' + k] = v['px' + k] - momentum * Math.cos(rad(b.angle!))
    v['dpy' + k] = v['py' + k] - momentum * Math.sin(rad(b.angle!))
    v['Wnet' + k] = v['K' + k] - K
    if (t) v['power' + k] = v['W' + k] / t
    balance += v['Wnet' + k] + v['dU' + k] - v['W' + k] - v['Wf' + k]
    scale += v['K' + k] + K + Math.abs(v['dU' + k]) + Math.abs(v['W' + k]) + Math.abs(v['Wf' + k])
  }
  // A cut must not silently assign an old graph series to another link.
  for (const k of Object.keys(v)) if (/^(T|Fs|Us|e)\d+$/.test(k)) delete v[k]
  const current = active(w)
  let springs = 0,
    ropes = 0
  for (const [i, l] of (w.origin.links ?? []).entries()) {
    const id = linkId(l, i)
    const n = current.filter((x) => x.kind === l.kind).findIndex((x) => x.id === id) + 1
    if (l.kind === 'rope') {
      const T = n ? raw.values['T' + n] : 0
      guard(T >= -1e-7, '绳段出现负张力，请允许松弛或检查受力方向。')
      v['T' + ++ropes] = Math.max(0, T)
      if (w.loose.has(id)) {
        const loose = w.links.find((x) => x.id === id)!
        const slack = extra(raw, w, loose)
        guard(slack >= -1e-7, '余绳被拉过极限，无法可靠定位绷紧时刻。')
        v['slack.' + id] = Math.max(0, slack)
      }
    } else {
      springs++
      for (const k of ['e', 'Fs', 'Us']) v[k + springs] = n ? raw.values[k + n] : 0
      const initial = (l.k! * l.extension! ** 2) / 2
      balance += v['Us' + springs] - initial
      scale += v['Us' + springs] + initial
    }
  }
  for (const [i, c] of (w.origin.contacts ?? []).entries()) {
    if (!c.stick && !w.contacts.some((o) => o.a === c.a && o.b === c.b)) {
      v['contact' + (i + 1)] = 0
      continue
    }
    const a = index(w, c.a),
      b = index(w, c.b)
    const A = raw.bodies[a],
      B = raw.bodies[b],
      u = rad(w.bodies[a].angle!)
    const gap = (B.x - A.x) * Math.cos(u) + (B.y - A.y) * Math.sin(u) - (c.separation ?? 0)
    if (w.contacts.some((o) => o.a === c.a && o.b === c.b))
      guard(gap >= -1e-7, '碰撞物体出现穿透，请核对间距与同一时刻的接触关系。')
    const link = [...w.pressing].find(([, p]) => p.a === c.a && p.b === c.b)?.[0]
    const force = link ? -raw.values['T' + (rigid(w).indexOf(link) + 1)] : 0
    guard(force >= -1e-7, '接触出现拉力，请核对推挤与分离条件。')
    if (!c.stick) v['contact' + (i + 1)] = Math.max(0, force)
  }
  v.residual = Math.abs(balance) / scale
  guard(v.residual < 2e-6, '跨阶段能量无法闭合，请核对冲量、摩擦及连接条件。')
  return { t, phase, values: v, bodies: raw.bodies }
}

const labels: Record<string, [string, string, string]> = {
  v: ['末速度', 'v', 'm/s'],
  a: ['末加速度', 'a', 'm/s²'],
  s: ['沿轨累计位移', 's', 'm'],
  distance: ['沿轨路程', 'ℓ', 'm'],
  x: ['末横坐标', 'x', 'm'],
  y: ['末纵坐标', 'y', 'm'],
  dx: ['水平位移', 'Δx', 'm'],
  dy: ['竖直位移', 'Δy', 'm'],
  vx: ['水平分速度', 'vₓ', 'm/s'],
  vy: ['竖直分速度', 'vᵧ', 'm/s'],
  peak: ['飞行最高点', 'h', 'm'],
  avgVelocity: ['沿轨平均速度', 'v̄', 'm/s'],
  avgSpeed: ['沿轨平均速率', 'ū', 'm/s'],
  N: ['末支持力', 'N', 'N'],
  f: ['末摩擦力', 'f', 'N'],
  K: ['末动能', 'K', 'J'],
  W: ['外加力做功', 'W', 'J'],
  Wnet: ['合力做功', 'ΔK', 'J'],
  Wg: ['重力做功', 'Wɢ', 'J'],
  Wf: ['摩擦力做功', 'Wf', 'J'],
  dU: ['重力势能变化', 'ΔU', 'J'],
  p: ['末动量', 'p', 'kg·m/s'],
  dp: ['动量变化', 'Δp', 'N·s'],
  power: ['外加力平均功率', 'P̄', 'W'],
  P: ['外加力末功率', 'P', 'W'],
  Q: ['摩擦生热', 'Q', 'J'],
  slipDistance: ['相对滑动距离', 'ℓᵣ', 'm'],
  relativeSpeed: ['末相对速度', 'vᵣ', 'm/s'],
}
function requestedBoundaries(w: World, stages: Stage[], frames: Frame[], metrics: Metric[]) {
  const ids = new Map<string, number>()
  stages.forEach((s, i) => {
    for (const id of s.ruleIds ?? []) ids.set(id, i)
    if (s.kind === 'impact') {
      const n = frames.find((f) => f.phase === i)!.values.impacts
      if (n - (s.before?.values.impacts ?? 0) === 1) ids.set('impact' + n, i)
    }
  })
  for (const key of w.origin.targets ?? []) {
    const [side, name, what, ...rest] = key.split('.')
    if (!['at', 'before', 'after'].includes(side) || !name || rest.length) continue
    const phase = ids.get(name)
    guard(phase !== undefined, '所求量对应的事件 ' + name + ' 在观察范围内未发生，或碰撞先后无法区分。')
    const stage = stages[phase]
    const event = /^impact\d+$/.test(name) ? '第 ' + name.slice(6) + ' 次碰撞' : name
    if (side === 'at' && what === undefined) {
      metrics.push({ key, label: event + ' 时刻', value: stage.start, symbol: 't', unit: 's' })
      continue
    }
    guard(side !== 'at' && !!what, '事件目标格式应为 before.事件.物理量、after.事件.物理量或 at.事件。')
    const frame = side === 'before' ? stage.before : frames.find((f) => f.phase === phase)
    guard(
      frame && Object.hasOwn(frame.values, what),
      '该事件的指定侧没有 ' + what + ' 读数，请核对物体、时刻与物理量。',
    )
    let parent = metrics.find((m) => m.key === what)
    const bodyKey = /^([a-zA-Z]+)(\d*)$/.exec(what)
    if (bodyKey && Object.hasOwn(labels, bodyKey[1])) {
      const b = stages[frame.phase!].scene.bodies[+(bodyKey[2] || 1) - 1]
      guard(b, '请核对该时刻的物体编号。')
      const [label, symbol, unit] = labels[bodyKey[1]]
      const description = b.kind === 'free' && bodyKey[1] === 'v' ? '速率' : label.replace(/^末/, '')
      parent = { key: what, symbol, unit, label: b.id + ' ' + description, value: frame.values[what] }
    }
    guard(parent, '未支持此事件目标量 ' + what + '。')
    metrics.push({
      ...parent,
      key,
      label: event + (side === 'before' ? '前 · ' : '后 · ') + parent.label.replace(' 末', ' '),
      value: frame.values[what],
    })
  }
}
export function explainStages(w: World, stages: Stage[], frames: Frame[], notes: Set<string>): Solution {
  const values = frames.at(-1)!.values,
    metrics: Metric[] = [],
    steps: Step[] = []
  function add(key: string, label: string, symbol: string, unit: string, value = values[key]) {
    if (value !== undefined) metrics.push({ key, label, symbol, unit, value })
  }
  for (const [key, [label, symbol, unit]] of Object.entries(labels)) {
    w.bodies.forEach((b, i) => {
      const free = b.kind === 'free'
      if (free && ['dp', 'avgVelocity', 'avgSpeed', 'relativeSpeed'].includes(key)) return
      if (key === 'dp' && stages.some((s) => s.scene.bodies[i].angle !== b.angle)) return
      const name = free
        ? (({ v: '末速率', a: '加速度大小', p: '末动量大小' } as Record<string, string>)[key] ?? label)
        : label
      add(key + suffix(i), b.id + ' ' + name, symbol, unit)
    })
  }
  add('t', '总时间', 't', 's')
  if (w.origin.contacts?.length) add('impacts', '碰撞次数', 'n', '次')
  w.origin.contacts?.forEach((c, i) => add('contact' + (i + 1), c.a + '–' + c.b + ' 末接触压力', 'F', 'N'))
  if (w.loss || w.origin.contacts?.length || w.origin.allowSlack) add('loss', '冲击动能损失', 'ΔE', 'J')
  if (w.impulseWork) add('impulseWork', '外加冲量做功', 'Wⱼ', 'J')
  let rope = 0,
    spring = 0
  w.origin.links?.forEach((l, i) => {
    const name = linkId(l, i)
    if (l.kind === 'rope') add('T' + ++rope, name + ' 末张力', 'T', 'N')
    else {
      add('Fs' + ++spring, name + ' 末弹力（伸长为正）', 'kΔℓ', 'N')
      add('e' + spring, name + ' 末形变量', 'Δℓ', 'm')
      add('Us' + spring, name + ' 末弹性势能', 'U', 'J')
    }
  })
  for (const [i, s] of stages.entries()) {
    const first = frames.find((f) => f.phase === i)!
    const last = stages[i + 1]?.before ?? frames.at(-1)!
    const dt = s.end - s.start
    if (i) {
      add('event' + (i + 1), s.label + ' 时刻', 't' + (i + 1), 's', s.start)
      if (s.impulse !== undefined) add('J' + (i + 1), '本次冲击总量 · ' + s.label, 'J', 'N·s', s.impulse)
    }
    const balance = s.balance
    const combine = balance && !s.equation
    steps.push({
      title: s.label,
      time: s.start,
      text: s.detail + (combine ? balance.text : ''),
      formula: s.equation ?? balance?.formula,
    })
    if (balance && !combine)
      steps.push({ ...balance, time: frames.find((f) => f.phase === i && f.t > s.start)?.t ?? s.start })
    if (dt) {
      // Demonstrate a moving participant, even when an earlier cart has stopped.
      const distance = (j: number) =>
        Math.hypot(last.bodies[j].x - first.bodies[j].x, last.bodies[j].y - first.bodies[j].y)
      const focus = s.scene.bodies.reduce((best, _, j) => (distance(j) > distance(best) + 1e-9 ? j : best), 0)
      const sub = suffix(focus)
      const free = s.scene.bodies[focus].kind === 'free'
      const variable =
        s.scene.links?.some((l) => l.kind === 'spring') ||
        frames.some((f) => f.phase === i && f.values['a' + sub] !== first.values['a' + sub])
      const text = s.scene.bodies
        .map((b, j) => {
          const k = suffix(j)
          return (
            b.id +
            (b.kind === 'free' ? ' 速率 ' : ' 沿轨速度 ') +
            fmtStage(first.values['v' + k]) +
            ' → ' +
            fmtStage(last.values['v' + k]) +
            ' m/s'
          )
        })
        .join('，')
      const formula = free
        ? tex`\Delta y=v_{0y}\Delta t+\tfrac12 a_y\Delta t^2=${val(last.bodies[focus].y - first.bodies[focus].y)}\,\mathrm m`
        : variable
          ? tex`\Delta s=\int_0^{\Delta t}v\,dt=${val(last.values['s' + sub] - first.values['s' + sub])}\,\mathrm m`
          : tex`v=${val(first.values['v' + sub])}+(${val(first.values['a' + sub])})\times ${val(dt)}=${val(last.values['v' + sub])}\,\mathrm{m/s}`
      steps.push({
        title: '推进 ' + fmtStage(dt) + ' s',
        text: (s.condition ?? '') + text + '。下式以 ' + s.scene.bodies[focus].id + ' 为例。',
        formula,
        time: frames.findLast((f) => f.phase === i)!.t,
      })
    }
  }
  requestedBoundaries(w, stages, frames, metrics)
  const max = Math.max(...frames.map((f) => f.values.residual))
  return {
    stages,
    frames,
    metrics,
    steps,
    notes: [...notes],
    checks: [
      {
        label: '事件衔接',
        detail:
          stages.length + ' 段状态，共 ' + w.hits + ' 次物体碰撞。冲击按连接关系计算等效质量，分段重建约束。',
      },
      {
        label: '能量收支',
        detail:
          '计入已知质量物体的重力势能、弹性势能、外力和摩擦做功、移走的储能及冲击损失，最大归一化残差 ' +
          max.toExponential(2) +
          '。',
      },
    ],
  }
}
