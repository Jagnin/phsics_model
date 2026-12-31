import type { Scene, Metric } from './types'

/** Ranking labels never supply input values or change the physical solution. */
const vocabulary: Record<string, RegExp> = {
  v0: /初速/,
  avgSpeed: /平均速率/,
  avgVelocity: /平均速度/,
  distance: /路程|拉绳距离/,
  a: /加速度/,
  s: /(?<!水平|竖直)位移/,
  dx: /水平位移/,
  dy: /竖直位移/,
  Q: /摩擦生热|摩擦热|产生的热量/,
  event: /碰撞时刻|事件时刻/,
  slipDistance: /相对滑动距离/,
  v: /(?<![加初角])速度|速率/,
  x: /横坐标|位置|射程|落地?点.*距离|水平位移/,
  y: /(?<!最高点|最大)高度|纵坐标|位置/,
  peak: /最高|最大高度/,
  t: /时间|多久|几秒/,
  T: /周期/,
  R: /半径/,
  omega: /角速度/,
  v1: /速度/,
  time: /相遇|时间|时刻/,
  loss: /损失|损耗/,
  p: /动量/,
  dp: /动量变化|冲量/,
  T1: /张力|拉力/,
  Fs1: /弹力/,
  Us1: /弹性势能/,
  N: /支持力/,
  f: /摩擦力(?!做功)/,
  K: /动能/,
  dU: /重力势能/,
  W: /外力.*功|牵引.*功/,
  Wnet: /合力.*功/,
  Wf: /摩擦力.*功/,
  Wg: /重力[^。、，；;]*功(?!率)/,
  Pg: /重力(?:做功的|的)?(?:瞬时|瞬间)?功率/,
  PgAvg: /重力(?:做功的|的)?平均功率/,
  power: /(?:外力|拉力|牵引力|推力)?(?:的)?平均功率/,
  P: /(?:外力|拉力|牵引力|推力)(?:的)?(?:瞬时)?功率/,
  F: /向心力|引力|合力/,
  pressure: /压强|表压/,
  immersion: /吃水|浸入/,
  force: /拉力|压力/,
  mass: /质量|多重/,
  i: /各.*电流|支路电流/,
  energy: /电能|电功(?!率)/,
  current: /电流/,
  temperature: /温度/,
  heat: /吸收|放出|吸热|放热/,
  critical: /临界角|全反射/,
  radius: /半径/,
}
export function prioritized(scene: Scene, metrics: Metric[]) {
  if (scene.targets?.length) {
    const found = scene.targets.map((key) => metrics.find((m) => m.key === key))
    if (found.some((m) => !m)) throw Error('所求量不在当前模型的可计算范围内，请核对 targets 与题目条件。')
    return found as Metric[]
  }
  const requests = scene.question.split(/求|计算|问|试确定/)
  const q = requests.length > 1 ? requests.slice(1).join('、') : scene.question
  const selected = metrics.flatMap((m) => {
    const key = m.key.split('.').at(-1)!
    const base = key.replace(/\d+$/, '')
    if (key === 'x' && q.includes('水平位移') && metrics.some((n) => n.key === 'dx')) return []
    const rule = vocabulary[key] ?? vocabulary[base]
    if (
      (key === 'power' || key === 'P') &&
      /重力[^。、，；;]*功率/.test(q) &&
      !/(?:外力|拉力|牵引力|推力)[^。、，；;]*功率/.test(q)
    )
      return []
    const match = rule?.exec(q)
    const label = m.label.split(' ').at(-1)!
    const literal = rule || !/[一-龥]/.test(label) ? -1 : q.indexOf(label)
    if (!match && literal < 0) return []
    const at = literal >= 0 ? literal : match!.index
    return [{ at, m }]
  })
  return selected.sort((a, b) => a.at - b.at).map((o) => o.m)
}
