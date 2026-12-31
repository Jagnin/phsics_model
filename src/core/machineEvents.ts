import { planarRough } from './planarRough'
import { Machine, dot, sumLength, touch, type Motion } from './machine'
import { section } from './track'
import { guard, tex, val } from './modBase'
import type { Change } from './machineStep'
import type { Rule, Stage } from './types'

export type Boundary = Pick<Stage, 'label' | 'detail' | 'kind' | 'ruleIds' | 'impulse' | 'loss' | 'equation'>
const n = (v: number) => Number(v.toPrecision(6))
function launch(w: Machine, z: Motion, i: number) {
  const b = w.bodies[i],
    j = 3 * i
  guard(b.motion === 'path', '只有轨道上的物体可以离开轨道。')
  guard(
    !w.scene.couplings?.some(
      (l) => !w.cut.has(l.id) && l.terms.some((term) => term.body === b.id && !term.angular),
    ),
    '离轨物体仍连接沿轨绳段或弹簧，请先切断或重新给定绳路。',
  )
  const p = w.pos(z, i)
  w.released.set(i, z.q[j])
  z.q[j] = p.x
  z.q[j + 1] = p.y
  z.v[j] = p.vx
  z.v[j + 1] = p.vy
  b.motion = 'plane'
  b.rolling = false
  delete b.force
  delete b.mu
  delete b.muStatic
  w.zones[i] = undefined
}
function resolveImpact(w: Machine, z: Motion, external = false) {
  const rows = w.rows(z).filter((r) => r.bilateral || r.gap <= touch * 2)
  const { out, tangents } = planarRough(w, z, rows)
  // For round, unconnected bodies the tangent is mass-orthogonal to
  // the centre-line normal. Friction may kill slip but never reverse it.
  rows.forEach((r, k) => {
    if (r.strike === undefined || out.lambda[k] <= 0) return
    const c = w.scene.strikes![r.strike]
    const normal = out.lambda[k]
    let tangent = tangents.get(k) ?? 0
    if (c.friction && !tangents.has(k)) {
      const ids = [c.a, c.b].filter(Boolean) as string[]
      const j = w.zero(),
        [nx, ny] = r.normal!
      ids.forEach((id, h) => {
        const i = w.index(id),
          sign = h ? -1 : 1
        j[i * 3] = -ny * sign
        j[i * 3 + 1] = nx * sign
        j[i * 3 + 2] = -w.bodies[i].radius!
      })
      const inverse = j.reduce((s, x, i) => s + (x * x) / w.m[i], 0)
      const u = dot(j, out.v)
      tangent = -Math.sign(u) * Math.min(Math.abs(u) / inverse, c.friction * normal)
      out.v = out.v.map((v, i) => v + (tangent * j[i]) / w.m[i])
      const after = dot(j, out.v)
      guard(
        Math.abs(after) <= Math.abs(u) + 1e-8 && after * u >= -1e-8 * Math.max(1, u * u),
        '接触点滑动状态校验失败。',
      )
      out.loss -= (tangent * (u + after)) / 2
    }
    w.impulses.set(r.strike, { normal, tangent })
  })
  // A free plane system has no external impulse. Audit both components
  // of momentum and angular momentum about the origin, including spin.
  if (
    w.bodies.every((b) => b.motion === 'plane') &&
    rows.every((r) => r.strike !== undefined && !w.scene.strikes![r.strike].wall)
  ) {
    const balances = [0, 0, 0],
      scales = [1, 1, 1]
    for (const [i, b] of w.bodies.entries()) {
      const j = i * 3
      for (const [a, sign] of [
        [z.v, 1],
        [out.v, -1],
      ] as const) {
        const px = b.mass! * a[j],
          py = b.mass! * a[j + 1],
          spin = w.m[j + 2] * a[j + 2]
        const terms = [px, py, z.q[j] * py, -z.q[j + 1] * px, spin]
        terms.forEach((x, k) => {
          const m = Math.min(2, k)
          balances[m] += sign * x
          scales[m] += Math.abs(x)
        })
      }
    }
    const error = Math.max(...balances.map((x, i) => Math.abs(x) / scales[i]))
    guard(error < 1e-8, '碰撞未通过系统动量与角动量守恒校验。')
    w.momentumError = Math.max(w.momentumError ?? 0, error)
  }
  w.forceError = Math.max(w.forceError, out.residual)
  if (!external) w.loss += out.loss
  z.v = out.v
  return { rows, ...out, tangents }
}
export function applyChanges(w: Machine, z: Motion, t: number, hits: Change[], done: Map<string, number>) {
  const labels: string[] = [],
    details: string[] = [],
    rules: Rule[] = hits.flatMap((h) => (h.kind === 'rule' ? [h.rule] : []))
  const out: Boundary = { label: '', detail: '', kind: 'rule', ruleIds: [] }
  let end = false
  const departures = new Set<number>()
  if (hits.some((h) => h.kind === 'collision')) {
    const incoming = z.v
    const { rows, lambda, loss, tangents } = resolveImpact(w, z)
    out.loss = loss
    out.impulse = 0
    const contacts: string[] = []
    rows.forEach((r, i) => {
      if (r.bilateral || lambda[i] <= 1e-12) return
      out.impulse! += lambda[i]
      if (r.strike !== undefined) {
        const c = w.scene.strikes![r.strike]
        contacts.push(c.a + '–' + (c.b ?? '挡板'))
        for (const rule of w.scene.events ?? []) {
          const g = rule.when
          if (
            !done.has(rule.id) &&
            (!rule.after || done.has(rule.after)) &&
            g.kind === 'impact' &&
            g.a === c.a &&
            g.b === c.b &&
            !rules.includes(rule)
          )
            rules.push(rule)
        }
        const u = dot(r.j, incoming),
          v = dot(r.j, z.v)
        details.push(
          c.a +
            ' 与 ' +
            (c.b ?? '挡板') +
            ' 的接触点相对法向速度由 ' +
            n(u) +
            ' 变为 ' +
            n(v) +
            ' m/s，法向冲量为 ' +
            n(lambda[i]) +
            ' N·s。',
        )
        if (c.friction)
          details.push(
            '切向冲量为 ' +
              n(w.impulses.get(r.strike)!.tangent) +
              (tangents.has(i) ? ' N·s。' : ' N·s，大小取消除相对滑动所需值和摩擦上限中的较小者。'),
          )
      } else if (r.coupling !== undefined) {
        const id = w.scene.couplings![r.coupling].id
        labels.push(id + ' 绷紧')
        details.push(id + ' 传递冲量 ' + n(lambda[i]) + ' N·s。')
      }
    })
    guard(out.impulse! > 0, '接触瞬间无法确定有效冲量，检查几何与初始速度。')
    if (contacts.length) {
      w.impacts++
      labels.unshift(contacts.length === 1 ? contacts[0] + ' 碰撞' : contacts.length + ' 点同时碰撞')
      out.kind = 'impact'
    } else out.kind = 'taut'
    if (contacts.length)
      details.push('法向分离为正，接近为负。正冲量接触满足恢复系数条件，所有接触与传动约束同时求解。')
    else details.push('由各端冲量和绳长约束确定绳绷紧后的共同运动。')
    if (tangents.size)
      details.push(
        '取法线逆时针转 90° 为切向正方向。联立各接触点的冲量，若碰后仍滑动，切向冲量与相对滑动方向相反。',
      )
    details.push('本次动能损失 ' + n(loss) + ' J。')
    out.equation = tangents.size
      ? tex`M(v^+-v^-)=J_n^T p_n+J_t^T p_t,\quad |p_{t,i}|\le\mu_i p_{n,i}`
      : rows.some((r) => r.strike !== undefined && w.scene.strikes![r.strike].friction)
        ? tex`|p_t|=\min(\mu p_n, m_{\rm eff}|u_t|)`
        : tex`M(v^+-v^-)=J^T p,\quad \Delta K=-${val(loss)}\,\mathrm{J}`
  }
  for (const h of hits) {
    if (h.kind === 'release') {
      departures.add(h.i)
      labels.push(w.bodies[h.i].id + ' 脱轨')
      details.push('单侧支持力降到零，继续沿轨道运动将需要拉力。保留切向速度与自转角速度，转入自由飞行。')
      out.equation ??= tex`N=0,\quad a_n=\kappa v^2`
    }
    if (h.kind === 'join') {
      const b = w.bodies[h.i],
        j = h.i * 3,
        side = Math.abs(z.v[j]) > 1e-9 ? Math.sign(z.v[j]) : h.side
      z.q[j] = h.edge
      if (b.exit === 'fly' && side > 0 && Math.abs(h.edge - sumLength(b)) < 1e-8) {
        departures.add(h.i)
        labels.push(b.id + ' 飞出末端')
      } else {
        const next = section(b, h.edge, side)
        w.zones[h.i] = next
        labels.push(b.id + (next.smooth ? ' 进入缓和曲线' : next.k ? ' 进入圆弧' : ' 进入直线'))
        details.push(
          '切向连续，接缝处沿轨速度不跳变。' +
            (next.smooth ? '曲率沿弧长平滑变化。' : '新曲率为 ' + n(next.k) + ' m⁻¹。') +
            '重新计算法向加速度。',
        )
      }
    }
    if (h.kind === 'land') {
      end = true
      labels.push(w.bodies[h.i].id + ' 落地')
      out.kind = 'landing'
      details.push('质心到达 y = 0，观察结束。')
    }
    if (h.kind === 'stop') {
      labels.push(w.bodies[h.i].id + ' 速度归零')
      details.push('检查静摩擦上限并重新判定运动方向。')
    }
  }
  const changes = rules.flatMap((r) => r.actions)
  const writes = new Set<string>()
  for (const r of rules) {
    done.set(r.id, t)
    out.ruleIds!.push(r.id)
  }
  for (const a of changes)
    if (a.kind === 'cut') {
      const i = w.scene.couplings!.findIndex((l) => l.id === a.link),
        l = w.scene.couplings![i]
      guard(!w.cut.has(a.link), '连接已失效。')
      if (l.kind === 'spring') w.removed += (l.k! * w.cords(z).find((c) => c.coupling === i)!.gap ** 2) / 2
      w.cut.add(a.link)
      labels.push('切断 ' + a.link)
      details.push('解除连接，不施加额外冲量。')
    }
  const before = z.v.slice()
  let impulse = false
  for (const a of changes) {
    if (a.kind === 'cut') continue
    if (a.kind === 'end') {
      end = true
      labels.push('结束观察')
      continue
    }
    const i = w.index(a.body),
      b = w.bodies[i]
    if (a.kind === 'launch') {
      departures.add(i)
      labels.push(b.id + ' 离轨')
    }
    if (a.kind === 'set') {
      guard(!('force' in a) || b.motion === 'path', '沿轨力只能施加于轨道物体。')
      for (const k of ['force', 'fx', 'fy'] as const)
        if (a[k] !== undefined) {
          guard(!writes.has(i + k), '同一时刻重复更改受力。')
          writes.add(i + k)
          b[k] = a[k]
          details.push(
            b.id + ' 的 ' + { force: '沿轨力', fx: '水平力', fy: '竖直力' }[k] + '改为 ' + a[k] + ' N。',
          )
        }
      labels.push(b.id + ' 受力变化')
    }
    if (a.kind === 'impulse') {
      guard(b.motion === 'path', '有向冲量需要指定轨道物体。')
      z.v[i * 3] += a.impulse / b.mass!
      impulse = true
      labels.push(b.id + ' 受到冲量')
      details.push('沿轨施加 ' + a.impulse + ' N·s 的冲量，同时满足绳与滚动的速度关系。')
    }
  }
  if (impulse) {
    resolveImpact(w, z, true)
    w.impulseWork += w.m.reduce((s, m, j) => s + (m * (z.v[j] ** 2 - before[j] ** 2)) / 2, 0)
  }
  for (const i of departures) launch(w, z, i)
  out.label = labels.join(' · ')
  out.detail = details.join('') || '在指定时刻保留各物体的位置和速度，按新的约束继续求解。'
  return { end, out }
}
