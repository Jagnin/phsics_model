import { collide } from './constraintKernel'
import { solveCone } from './frictionCone'
import { dot, type Constraint, type Machine, type Motion } from './machine'
import { inertia, strikeGap } from './mechanismSchema'
import { guard } from './modBase'

/** Include every touching pair in the connected group of a rough impact.
 * A smooth neighbour can still transmit an impulse through its normal. */
function groups(w: Machine, rows: Constraint[]) {
  const strikes = w.scene.strikes ?? []
  const ends = rows.map((r) => {
    if (r.strike === undefined) return []
    const { a, b } = strikes[r.strike]
    return b ? [a, b] : [a]
  })
  const visited = new Set<number>()
  const out: { indices: number[]; ids: Set<string> }[] = []
  rows.forEach((r, k) => {
    if (visited.has(k) || r.strike === undefined || !strikes[r.strike].friction) return
    const indices = [k],
      ids = new Set(ends[k])
    visited.add(k)
    for (const i of indices)
      for (const [j, body] of ends.entries()) {
        if (visited.has(j) || !body.some((id) => ends[i].includes(id))) continue
        visited.add(j)
        indices.push(j)
        for (const id of body) ids.add(id)
      }
    if (indices.length > 1) out.push({ indices, ids })
  })
  return out
}

export function planarRough(w: Machine, z: Motion, rows: Constraint[]) {
  const coupled = groups(w, rows),
    tangents = new Map<number, number>()
  if (!coupled.length) return { out: collide(w.m, z.v, rows), tangents }

  // Preserve the established normal/bilateral solver for unrelated contacts.
  const selected = new Set(coupled.flatMap((g) => g.indices))
  const other = collide(
    w.m,
    z.v,
    rows.filter((_, i) => !selected.has(i)),
  )
  let k = 0
  const out = { ...other, lambda: rows.map((_, i) => (selected.has(i) ? 0 : other.lambda[k++])) }
  for (const { indices, ids } of coupled) {
    const bodies = Array.from(ids, (id) => w.bodies[w.index(id)])
    guard(
      bodies.every(
        (b) => b.motion === 'plane' && b.radius && inertia(b) > 0 && b.shape !== 'rod' && !b.rolling,
      ),
      '同时多点粗糙冲击仅支持平面圆形刚体与固定挡板，不能与轨道、纯滚动、定轴或杆件同时耦合。',
    )
    guard(
      !w.scene.couplings?.some((l) => !w.cut.has(l.id) && l.terms.some((t) => ids.has(t.body))),
      '同时多点粗糙冲击组不能与绳、传动或弹簧同时耦合。',
    )
    const free: number[] = [],
      J: number[][] = []
    let closed = true
    const laws = indices.map((index) => {
      const r = rows[index],
        c = w.scene.strikes![r.strike!]
      const i = w.index(c.a),
        a = w.bodies[i],
        j = c.b ? w.index(c.b) : -1,
        b = w.bodies[j]
      if (c.wall) closed = false
      guard(
        c.offsetA === undefined &&
          c.offsetB === undefined &&
          Math.abs(strikeGap(c, a, b) - a.radius! - (b?.radius ?? 0)) < 1e-9,
        '同时多点粗糙冲击要求按真实半径接触，不能带自定义接触点偏移。',
      )
      const [nx, ny] = r.normal!,
        t = w.zero()
      // t = (−ny,nx). Both spins have a negative coefficient because the
      // second surface velocity is subtracted and its lever arm is reversed.
      t[3 * i] = -ny
      t[3 * i + 1] = nx
      t[3 * i + 2] = -a.radius!
      if (b) {
        t[3 * j] = ny
        t[3 * j + 1] = -nx
        t[3 * j + 2] = -b.radius!
      }
      const u = dot(r.j, z.v)
      // Embed a planar contact with an identically zero out-of-plane row.
      J.push(r.j, t, w.zero())
      free.push(u + c.restitution * Math.min(0, u), dot(t, z.v), 0)
      return { mu: c.friction ?? 0 }
    })
    const W = J.map((row) => J.map((col) => row.reduce((s, x, i) => s + (x * col[i]) / w.m[i], 0)))
    const { lambda, residual } = solveCone(W, free, laws)
    out.residual = Math.max(out.residual, residual)
    let decrease = 0,
      scale = 0
    const momentum = [0, 0, 0],
      magnitudes = [1, 1, 1]
    for (const id of ids) {
      const j = 3 * w.index(id)
      for (let d = j; d < j + 3; d++) {
        const impulse = lambda.reduce((s, p, i) => s + p * J[i][d], 0)
        out.v[d] = z.v[d] + impulse / w.m[d]
        const loss = -0.5 * impulse * (z.v[d] + out.v[d])
        decrease += loss
        scale += Math.abs(loss)
        if (closed) {
          momentum[d - j] += impulse
          magnitudes[d - j] += Math.abs(impulse)
          if (d !== j + 2) {
            const orbital = (d === j ? -z.q[j + 1] : z.q[j]) * impulse
            momentum[2] += orbital
            magnitudes[2] += Math.abs(orbital)
          }
        }
      }
    }
    if (closed) {
      const error = Math.max(...momentum.map((v, i) => Math.abs(v) / magnitudes[i]))
      guard(error < 1e-8, '多点碰撞未通过线动量和角动量守恒校验。')
      w.momentumError = Math.max(w.momentumError ?? 0, error)
    }
    // Each impulse acts through the average of pre/post relative velocity.
    // Verify work against the independently reconstructed body velocities.
    let work = 0,
      workScale = 0
    indices.forEach((index, i) => {
      const j = 3 * i,
        n = lambda[j],
        t = lambda[j + 1]
      const incoming = dot(J[j], z.v),
        vn = dot(J[j], out.v),
        vt = dot(J[j + 1], out.v),
        cap = laws[i].mu * n
      const balance = vn + free[j] - incoming
      const velocityTol = 2e-8 * (1 + Math.abs(free[j]) + Math.abs(free[j + 1]) + Math.abs(vn) + Math.abs(vt))
      const impulseTol = 2e-8 * (1 + n + cap)
      guard(
        n >= 0 &&
          balance >= -velocityTol &&
          (n <= impulseTol || Math.abs(balance) <= velocityTol) &&
          Math.abs(t) <= cap + impulseTol &&
          (Math.abs(vt) <= velocityTol || Math.abs(t + Math.sign(vt) * cap) <= impulseTol),
        '联立冲量未满足恢复系数和切向摩擦条件。',
      )
      const normalWork = 0.5 * n * (incoming + vn)
      const tangentWork = 0.5 * t * (free[j + 1] + vt)
      work += normalWork + tangentWork
      workScale += Math.abs(normalWork) + Math.abs(tangentWork)
      out.lambda[index] = n
      tangents.set(index, t)
    })
    guard(Math.abs(work + decrease) <= 1e-8 * (1 + scale), '多点冲量做功与动能变化不一致。')
    guard(
      decrease >= -1e-9 * (1 + scale) && work <= 1e-9 * (1 + workScale),
      '同时多点碰撞导致动能增加，请检查恢复系数和几何条件。',
    )
    out.loss += Math.max(0, decrease)
  }
  return { out, tangents }
}
