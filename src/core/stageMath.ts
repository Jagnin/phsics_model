import type { Model } from './dynModel'
import { tex, val } from './modBase'
import { suffix } from './stageSchema'
import { fmtStage, type Hit } from './transition'
import type { Frame, Step } from './types'

/** Project real sampled forces into each independent coordinate. Internal
 * tensions and contact forces cancel when the constrained equations are added. */
export function forceBalance(model: Model, f: Frame, time: number): Step {
  const text: string[] = [],
    rows: string[] = []
  const labels: Record<string, string> = { G: '重力', F: '外力', Fₛ: '弹力', f: '摩擦力' }
  let num = 0
  for (const group of model.groups) {
    const { members, root, m } = group
    if (root.free) continue
    const k = suffix(root.i),
      a = f.values['a' + k]
    const n = ++num
    const ids = members.map((p) => (p.c < 0 ? '反向 ' : '') + p.id).join('、')
    if (!root.hasMass || root.prescribed) {
      text.push(root.prescribed ? ids + ' 的加速度由题目给定。' : ids + ' 可约去质量，按单位质量计算加速度。')
      rows.push(tex`a_{${n}}&=${val(a)}\,\mathrm{m/s^2}`)
      continue
    }
    const forces = new Map<string, number>()
    for (const p of members)
      for (const force of f.bodies[p.i].forces) {
        if (!Object.hasOwn(labels, force.label)) continue
        const load = p.c * (p.u * force.fx + p.w * force.fy)
        if (Math.abs(load) > 1e-12) forces.set(force.label, (forces.get(force.label) ?? 0) + load)
      }
    const parts = [...forces].map(([name, x]) => labels[name] + ' ' + fmtStage(x) + ' N')
    const terms = [...forces.values()].map((x, i) => (i && x >= 0 ? '+' : '') + val(x)).join('') || '0'
    text.push(
      ids +
        (members.length > 1 ? ' 共用一个运动坐标，消去内部约束力。' : ' 沿轨道正方向投影。') +
        (parts.length ? parts.join('，') + '。' : '合力为零。'),
    )
    rows.push(tex`a_{${n}}&=\frac{${terms}}{${val(m)}}\approx ${val(a)}\,\mathrm{m/s^2}`)
  }
  for (const p of model.parts)
    if (p.free) {
      const b = f.bodies[p.i]
      text.push(p.id + ' 分别沿水平、竖直方向计算，竖直向上为正。')
      rows.push(tex`(a_x,a_y)&=(${val(b.ax)},${val(b.ay)})\,\mathrm{m/s^2}`)
    }
  if (model.springs.length) text.push('弹力随形变量变化，以下为这段开始时的加速度。')
  return {
    title: '本段起点的受力方程',
    time,
    text: text.join(''),
    formula: tex`\begin{aligned}${rows.join(tex`\\`)}\end{aligned}`,
  }
}

/** State the actual event equation at the end of the interval. */
export function explainBoundary(hits: Hit[], first: Frame, last: Frame, constant: boolean) {
  const words: string[] = []
  for (const h of hits) {
    if (h.kind === 'impact') {
      const c = h.contact
      const i = first.bodies.findIndex((b) => b.id === c.a),
        j = first.bodies.findIndex((b) => b.id === c.b)
      const a = first.bodies[i],
        b = first.bodies[j]
      const gap = Math.hypot(b.x - a.x, b.y - a.y) - (c.separation ?? 0)
      const dv = first.values['v' + suffix(i)] - first.values['v' + suffix(j)]
      const da = first.values['a' + suffix(i)] - first.values['a' + suffix(j)]
      const equation =
        constant && dv > 0 && Math.abs(da) < 1e-10
          ? '用初始间隙 ' + fmtStage(gap) + ' m 除以接近速度 ' + fmtStage(dv) + ' m/s。'
          : '求两车间隙首次减至零的时刻。'
      words.push(c.a + ' 追上 ' + c.b + '，' + equation)
    } else if (h.kind === 'landing') words.push(h.id + ' 向下到达 y = 0。')
    else if (h.kind === 'taut') words.push('两端相对位移耗尽余绳。')
    else if (h.kind === 'sync') words.push(h.id + ' 达到带速，相对滑动距离决定摩擦生热。')
    else if (h.kind === 'rest') words.push(h.id + ' 沿轨速度降到零。')
    else if (h.kind === 'rule') {
      const g = h.rule.when
      if (g.kind === 'time')
        words.push(
          (h.rule.after ? '从 ' + h.rule.after + ' 再经过 ' : '到达 ') +
            fmtStage(g.value) +
            ' s，触发 ' +
            h.rule.id +
            '。',
        )
      else if (g.kind !== 'impact' && g.kind !== 'stop') {
        const name = {
          x: '横坐标',
          y: '高度',
          distance: '累计路程',
          displacement: '沿轨位移',
          speed: '沿轨速度',
        }[g.kind]
        words.push(
          g.body + ' 的' + name + '达到 ' + fmtStage(g.value) + (g.kind === 'speed' ? ' m/s' : ' m') + '。',
        )
      }
    }
  }
  if (!words.length) return ''
  return words.join('') + '此时 t = ' + fmtStage(last.t) + ' s。'
}
