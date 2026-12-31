import type { Machine } from './machine'
import type { Stage, Frame, Metric, Solution, Step } from './types'
import { suffix } from './stageSchema'
import { guard, tex, val } from './modBase'
import { inertia } from './mechanismSchema'
import { equations, intervalStep } from './machineEquations'

const data: Record<string, [string, string, string]> = {
  v: ['速度', 'v', 'm/s'],
  a: ['加速度', 'a', 'm/s²'],
  s: ['沿轨位移', 's', 'm'],
  N: ['支持力', 'N', 'N'],
  an: ['法向加速度', 'aₙ', 'm/s²'],
  omega: ['角速度', 'ω', 'rad/s'],
  alpha: ['角加速度', 'α', 'rad/s²'],
  phi: ['方位角', 'φ', 'rad'],
  Kr: ['质心转动动能', 'Kᵣ', 'J'],
  K: ['动能', 'K', 'J'],
  I: ['转动惯量', 'I', 'kg·m²'],
  L: ['轴向角动量', 'L', 'kg·m²/s'],
  tau: ['合力矩', 'τ', 'N·m'],
  f: ['摩擦力', 'f', 'N'],
  speed: ['速率', '|v|', 'm/s'],
  x: ['横坐标', 'x', 'm'],
  y: ['纵坐标', 'y', 'm'],
  dx: ['水平位移', 'Δx', 'm'],
  dy: ['竖直位移', 'Δy', 'm'],
  vx: ['水平分速度', 'vₓ', 'm/s'],
  vy: ['竖直分速度', 'vᵧ', 'm/s'],
  ax: ['水平加速度', 'aₓ', 'm/s²'],
  ay: ['竖直加速度', 'aᵧ', 'm/s²'],
  U: ['重力势能', 'U', 'J'],
}
const n = (v: number) => Number(v.toPrecision(6))
export function explainMachine(
  w: Machine,
  stages: Stage[],
  frames: Frame[],
  done: Map<string, number>,
): Solution {
  const scene = w.scene,
    values = frames.at(-1)!.values,
    metrics: Metric[] = [],
    steps: Step[] = []
  function add(key: string, label: string, symbol: string, unit: string, value = values[key]) {
    if (value !== undefined) metrics.push({ key, label, symbol, unit, value })
  }
  for (const [name, [label, symbol, unit]] of Object.entries(data))
    w.bodies.forEach((b, i) => {
      const tag = b.motion === 'path' ? '沿轨' : '质心'
      const title =
        name === 'v'
          ? tag + (b.motion === 'path' ? '速度' : '速率')
          : name === 'a'
            ? tag + (b.motion === 'path' ? '加速度' : '加速度大小')
            : label
      add(name + suffix(i), b.id + ' ' + title, symbol, unit)
    })
  scene.couplings?.forEach((l, i) => {
    const k = i + 1
    add(
      'T' + k,
      l.id + ' ' + (l.kind === 'spring' ? '弹力' : l.kind === 'joint' ? '传动力' : '张力'),
      'T',
      'N',
    )
    add('Us' + k, l.id + ' 弹性势能', 'Uₛ', 'J')
    add('e' + k, l.id + ' 形变量', 'Δℓ', 'm')
    add('slack' + k, l.id + ' 余绳', 'δ', 'm')
  })
  scene.strikes?.forEach((c, i) =>
    add('contact' + (i + 1), c.a + '–' + (c.b ?? '挡板') + ' 接触压力', 'F', 'N'),
  )
  scene.strikes?.forEach((c, i) => {
    const label = c.a + '–' + (c.b ?? '挡板')
    add('Jn' + (i + 1), label + ' 最近法向冲量', 'Jₙ', 'N·s')
    if (c.friction !== undefined) add('Jt' + (i + 1), label + ' 最近切向冲量', 'Jₜ', 'N·s')
  })
  add('t', '观察时间', 't', 's')
  add('loss', '冲击损失', 'ΔE', 'J')
  add('Ktotal', '系统总动能', 'K', 'J')
  add('energy', '机械能', 'E', 'J')
  add('impacts', '碰撞次数', 'n', '次')
  add('W', '外力与力矩做功', 'W', 'J')
  add('Q', '滑动摩擦生热', 'Q', 'J')
  if (scene.events?.some((r) => r.actions.some((a) => a.kind === 'impulse')))
    add('Wimpulse', '施加冲量后的动能净增量', 'ΔK', 'J')
  if (scene.couplings?.some((l) => l.kind === 'spring') && w.removed)
    add('removed', '切断时移出的弹性势能', 'Eₛ', 'J')
  const named = new Map<string, number>()
  let impacts = 0
  for (const [i, s] of stages.entries()) {
    const first = frames.find((f) => f.phase === i)!,
      end = stages[i + 1]?.before ?? frames.at(-1)!
    for (const id of s.ruleIds ?? []) named.set(id, i)
    if (s.kind === 'impact') named.set('impact' + ++impacts, i)
    s.scene.bodies.forEach((b, j) => {
      const previous = (stages[i - 1]?.scene ?? scene).bodies[j]
      if (previous.motion === 'path' && b.motion === 'plane') named.set('release' + (j + 1), i)
    })
    if (i) add('event' + (i + 1), s.label + ' 时刻', 't', 's', s.start)
    if (s.impulse !== undefined) add('J' + (i + 1), s.label + ' 法向及绳冲量大小之和', 'J', 'N·s', s.impulse)
    steps.push({ title: s.label, text: s.detail, formula: s.equation, time: s.start })
    if (s.end === s.start) continue
    const system = equations(s.scene, first, scene)
    if (system.length) steps.push(...system)
    else if (!i)
      for (const [j, b] of scene.bodies.entries()) {
        const k = suffix(j),
          v = first.values
        if (inertia(b) && b.motion !== 'plane')
          steps.push({
            title: b.id + ' 的转动方程',
            time: 0,
            text:
              (b.motion === 'pin' ? '取固定轴为矩心。用平行轴定理将质心惯量换到转轴。' : '取质心为矩心。') +
              '逆时针为正，惯量 ' +
              n(v['I' + k]) +
              ' kg·m²。',
            formula: tex`\alpha=\frac{\tau}{I}=\frac{${val(v['tau' + k])}}{${val(v['I' + k])}}\approx ${val(v['alpha' + k])}\,\mathrm{rad/s^2}`,
          })
      }
    steps.push(intervalStep(s.scene, first, end, frames.findLast((f) => f.phase === i)!.t))
  }
  for (const target of scene.targets ?? []) {
    const [side, name, key, ...rest] = target.split('.')
    if (!name || !['before', 'after', 'at'].includes(side) || rest.length) continue
    const idx = named.get(name)
    guard(idx !== undefined, '未发生所问事件 ' + name + '，请核对条件和观察时长。')
    const s = stages[idx]
    if (side === 'at' && !key) {
      add(target, s.label + ' 时刻', 't', 's', s.start)
      continue
    }
    const m = metrics.find((item) => item.key === key)
    const f = side === 'before' ? s.before : frames.find((f) => f.phase === idx)
    guard(side !== 'at' && m && f && Object.hasOwn(f.values, key), '该事件的指定侧没有所求读数。')
    let label = m.label
    const parts = /^([va])(\d*)$/.exec(key)
    if (parts) {
      const j = Number(parts[2] || 1) - 1
      const body = (side === 'before' ? (stages[idx - 1]?.scene ?? scene) : s.scene).bodies[j]
      if (body.motion === 'path') label = body.id + (parts[1] === 'v' ? ' 沿轨速度' : ' 沿轨加速度')
    }
    add(target, s.label + (side === 'before' ? '前 · ' : '后 · ') + label, m.symbol, m.unit, f.values[key])
  }
  const notes = ['轨道长度和半径按质心轨迹定义，初始角度用度，方位角读数用弧度。物理运动在平面内计算。']
  if (scene.gravity === undefined) notes.push('未指定 g，取 9.8 m/s²。')
  if (scene.strikes?.length)
    notes.push('只检测声明的接触点和法线，碰撞为瞬时过程。未设碰撞摩擦时接触光滑。一次同时碰撞计为一组。')
  if (scene.couplings?.length)
    notes.push('绕线图表示传动关系，导向轮与绳路布局为示意，绳长约束按指定倍率计算。')
  if (scene.couplings?.some((l) => l.terms.some((t) => t.angular)))
    notes.push(
      '绕线角项按等效力矩计算。若只给力臂而未指定实际绳路，图中轴力仅平衡已建模的平动力，不能用它求真实轴承载荷。',
    )
  if (scene.bodies.some((b) => b.rolling))
    notes.push('采用理想纯滚动约束。仅在给出静摩擦因数时校验连续运动所需的静摩擦，瞬时冲击假定不打滑。')
  for (const r of scene.events ?? []) if (!done.has(r.id)) notes.push('本次观察未触发 ' + r.id + '。')
  return {
    steps,
    frames,
    metrics,
    stages,
    notes,
    checks: [
      ...(w.momentumError === undefined
        ? []
        : [
            {
              label: '碰撞守恒',
              detail:
                '自由物体的水平与竖直动量、含自转的总角动量，最大归一化偏差 ' +
                w.momentumError.toExponential(2) +
                '。',
            },
          ]),
      {
        label: '约束与冲量',
        detail: '逐步核对加速度、单侧反力与冲量，最大归一化回代误差 ' + w.forceError.toExponential(2) + '。',
      },
      { label: '接触与绳长', detail: '显示帧的最大间隙违反量 ' + w.closure.toExponential(2) + ' m。' },
      {
        label: '能量收支',
        detail:
          '含平动、转动、重力与弹性势能，计入外力、力矩、碰撞损失和摩擦热。最大归一化残差 ' +
          w.error.toExponential(2) +
          '。',
      },
    ],
  }
}
