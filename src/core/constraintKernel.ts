/** The caller provides touching/taut constraints and generalized coordinates.
 * Positive Jv separates. A unilateral row may push in direction +J only.
 * The acceleration bias includes the curvature term Jdot·v. */
export interface Row {
  id: string
  j: number[]
  bilateral?: boolean
  bias?: number
  restitution?: number
}

type Matrix = number[][]
const singular = '约束存在冗余、相互冲突或过于接近，无法可靠确定反力或冲量。'
const overflow = '质量、惯量或约束的数值量级超出可计算范围。'
const kktTolerance = 3e-12
function requireValid(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}
function numeric(value: number) {
  requireValid(Number.isFinite(value), overflow)
  return value
}
function vector(v: number[], n: number) {
  requireValid(Array.isArray(v) && v.length === n, '广义坐标、质量和约束行的维数必须一致。')
  for (const x of v) numeric(x)
}

/** Compensated dot product, particularly for nearly co-moving bodies. */
function dot(x: number[], y: number[]) {
  let s = 0,
    c = 0
  for (let i = 0; i < x.length; i++) {
    const p = x[i] * y[i],
      t = s + p
    c += Math.abs(s) >= Math.abs(p) ? s - t + p : p - t + s
    s = t
  }
  return numeric(s + c)
}
function magnitude(x: number[], y: number[]) {
  let scale = 0
  for (let i = 0; i < x.length; i++) scale += Math.abs(x[i] * y[i])
  return numeric(scale)
}
function relative(error: number, scale: number) {
  return error === 0 ? 0 : Math.abs(error) / scale
}

/** Principal Cholesky factor of the normalized Delassus matrix.
 * Never regularize a dependent constraint into a fictitious reaction. */
function factor(A: Matrix, active: number[]) {
  const L: Matrix = []
  for (let i = 0; i < active.length; i++) {
    const row: number[] = []
    for (let j = 0; j <= i; j++) {
      let a = A[active[i]][active[j]]
      for (let k = 0; k < j; k++) a -= row[k] * (j === i ? row[k] : L[j][k])
      if (j < i) row.push(a / L[j][j])
      else {
        requireValid(a > 1e-12, singular)
        row.push(Math.sqrt(a))
      }
    }
    L.push(row)
  }
  return L
}
function substitute(L: Matrix, rhs: number[]) {
  const x = rhs.slice()
  for (let i = 0; i < L.length; i++) {
    for (let j = 0; j < i; j++) x[i] -= L[i][j] * x[j]
    x[i] /= L[i][i]
  }
  for (let i = L.length - 1; i >= 0; i--) {
    for (let j = i + 1; j < L.length; j++) x[i] -= L[j][i] * x[j]
    x[i] = numeric(x[i] / L[i][i])
  }
  return x
}
function checkRank(A: Matrix, tight: number[]) {
  if (tight.length < 2) return
  const L = factor(A, tight)
  let norm = 0,
    inverseNorm = 0
  // Symmetry lets us use column sums for the infinity norm of A⁻¹.
  for (let j = 0; j < tight.length; j++) {
    const column = substitute(
      L,
      tight.map((_, i) => (i === j ? 1 : 0)),
    )
    inverseNorm = Math.max(
      inverseNorm,
      column.reduce((s, x) => s + Math.abs(x), 0),
    )
    norm = Math.max(
      norm,
      tight.reduce((s, i) => s + Math.abs(A[i][tight[j]]), 0),
    )
  }
  requireValid(norm * inverseNorm < 1e10, singular)
}

/** Minimize ½ μᵀ A μ + bᵀ μ, μ≥0 on one-sided rows. Bilateral
 * variables stay free. Each line search stops at the first binding lower
 * bound, so a row that would have to pull is released before re-solving. */
function activeSet(rows: Row[], U: Matrix, A: Matrix, b: number[], scale: number[]) {
  const n = rows.length
  const active: number[] = [],
    mu = rows.map(() => 0),
    present = rows.map((r) => !!r.bilateral)
  for (let i = 0; i < n; i++) if (present[i]) active.push(i)
  let L = factor(A, active)
  const initial = substitute(
    L,
    active.map((i) => -b[i]),
  )
  active.forEach((i, k) => {
    mu[i] = initial[k]
  })
  const drop = (k: number) => {
    const i = active[k]
    present[i] = false
    mu[i] = 0
    active.splice(k, 1)
  }
  let budget = 16 + 8 * n * n
  while (budget-- > 0) {
    let add = -1,
      violation = 0
    const tight = active.slice()
    for (let i = 0; i < n; i++)
      if (!present[i]) {
        const w = b[i] + dot(A[i], mu)
        const tol = kktTolerance * (scale[i] + magnitude(A[i], mu))
        if (w < -tol && w < violation) {
          violation = w
          add = i
        }
        if (Math.abs(w) <= tol) tight.push(i)
      }
    if (add < 0) {
      checkRank(A, tight)
      return mu
    }

    // A tighter unilateral condition can supersede an existing one even
    // when its normal lies exactly in the active span. Move in the null
    // direction until an old reaction vanishes. If no row can leave, the
    // new condition and the current equalities are incompatible.
    if (active.length) {
      const c = substitute(
        L,
        active.map((i) => A[i][add]),
      )
      const gap = U[add].slice()
      for (let k = 0; k < active.length; k++) {
        const u = U[active[k]]
        for (let j = 0; j < gap.length; j++) gap[j] -= c[k] * u[j]
      }
      const separation = Math.hypot(...gap)
      if (separation < 1e-12) {
        let leave = -1,
          alpha = Infinity
        const tolerance = 1e-12 * Math.max(1, ...c.map(Math.abs))
        active.forEach((i, k) => {
          if (!rows[i].bilateral && c[k] > tolerance && mu[i] / c[k] < alpha) {
            alpha = mu[i] / c[k]
            leave = k
          }
        })
        requireValid(leave >= 0, singular)
        active.forEach((i, k) => {
          const next = mu[i] - alpha * c[k]
          mu[i] = rows[i].bilateral ? next : Math.max(0, next)
        })
        mu[add] = alpha
        drop(leave)
      } else requireValid(separation > 1e-6, singular)
    }
    present[add] = true
    active.push(add)
    while (true) {
      requireValid(budget-- > 0, '约束状态反复切换，未可靠收敛。请检查连接和接触条件。')
      L = factor(A, active)
      const trial = substitute(
        L,
        active.map((i) => -b[i]),
      )
      let alpha = 1,
        leave = -1
      for (let k = 0; k < active.length; k++) {
        const i = active[k]
        if (rows[i].bilateral || trial[k] >= 0) continue
        const step = mu[i] / (mu[i] - trial[k])
        if (step <= alpha) {
          alpha = step
          leave = k
        }
      }
      if (leave < 0) {
        active.forEach((i, k) => {
          mu[i] = trial[k]
        })
        break
      }
      active.forEach((i, k) => {
        const next = (1 - alpha) * mu[i] + alpha * trial[k]
        mu[i] = rows[i].bilateral ? next : Math.max(0, next)
      })
      drop(leave)
    }
  }
  throw new Error('约束求解未收敛，请检查约束方向与接触关系。')
}

function solveKernel(mass: number[], input: number[], rows: Row[], impact: boolean) {
  requireValid(Array.isArray(mass) && mass.length > 0 && Array.isArray(rows), '请提供广义质量和约束列表。')
  const n = mass.length
  vector(input, n)
  for (const m of mass) requireValid(Number.isFinite(m) && m > 0, '每个质量或转动惯量都必须为有限正数。')
  const motion = impact ? input.slice() : input.map((x, i) => numeric(x / mass[i]))
  if (!rows.length) return { result: motion, lambda: [], loss: 0, residual: 0 }
  const sqrt = mass.map(Math.sqrt)
  const base = motion.map((x, i) => numeric(x * sqrt[i]))
  // Mass weighting gives a dimensionless unit normal in each row.
  // Changing a row's positive coordinate scale changes only its multiplier.
  const lengths: number[] = [],
    offset: number[] = [],
    free: number[] = [],
    scale: number[] = []
  const ids = new Set<string>()
  const U = rows.map((r) => {
    requireValid(
      r && typeof r.id === 'string' && r.id.trim() && !ids.has(r.id),
      '每个约束需要唯一的非空编号。',
    )
    ids.add(r.id)
    requireValid(r.bilateral === undefined || typeof r.bilateral === 'boolean', '约束类型必须为布尔值。')
    vector(r.j, n)
    const bias = r.bias === undefined ? 0 : numeric(r.bias)
    const e = r.restitution === undefined ? 0 : numeric(r.restitution)
    requireValid(e >= 0 && e <= 1, '恢复系数必须在 0 与 1 之间。')
    const g = r.j.map((x, i) => numeric(x / sqrt[i]))
    const length = numeric(Math.hypot(...g))
    requireValid(length > 0, '约束行不能为零，请检查几何条件与方向。')
    const u = g.map((x) => x / length)
    // Evaluate Jv before normalization to preserve a small relative speed
    // on top of a large, common translation of unequal masses.
    const raw = numeric(dot(r.j, motion) / length),
      magnitude0 = numeric(magnitude(r.j, motion) / length)
    const q = Math.abs(raw) <= 8 * Number.EPSILON * magnitude0 ? 0 : raw
    // Resting and opening contacts have no restitution target. A bilateral
    // joint always ends at zero relative speed, even on the impact step.
    const shift = impact ? (!r.bilateral && q < 0 ? e * q : 0) : numeric(bias / length)
    lengths.push(length)
    free.push(q)
    offset.push(shift)
    scale.push(numeric(Math.abs(q) + Math.abs(shift)))
    return u
  })
  const A = U.map((u) => U.map((w) => dot(u, w)))
  const b = free.map((x, i) => numeric(x + offset[i]))
  const mu = activeSet(rows, U, A, b, scale)
  const lambda = mu.map((x, i) => {
    const l = numeric(x / lengths[i])
    requireValid(x === 0 || l !== 0, overflow)
    return l === 0 ? 0 : l
  })
  let residual = 0
  const result = mass.map((m, i) => {
    const col = rows.map((row) => row.j[i])
    const reaction = dot(col, lambda)
    const rhs = impact ? numeric(m * input[i]) : input[i]
    const sum = numeric(rhs + reaction)
    const reference = numeric(Math.abs(rhs) + magnitude(col, lambda))
    const x =
      reaction === 0 ? motion[i] : Math.abs(sum) <= 16 * Number.EPSILON * reference ? 0 : numeric(sum / m)
    residual = Math.max(residual, relative(numeric(m * x - rhs - reaction), reference + Math.abs(m * x)))
    return x
  })
  const z = result.map((v, i) => numeric(v * sqrt[i]))
  // Validate against the recovered motion, not just the reduced equations.
  for (let i = 0; i < rows.length; i++) {
    const w = numeric(dot(rows[i].j, result) / lengths[i]) + offset[i]
    const error = rows[i].bilateral || lambda[i] > 0 ? Math.abs(w) : Math.max(0, -w)
    const reference = scale[i] + magnitude(U[i], base) + magnitude(U[i], z) + magnitude(A[i], mu)
    residual = Math.max(residual, relative(error, reference))
    requireValid(rows[i].bilateral || lambda[i] >= 0, '单向接触出现负反力或负冲量。')
  }
  let loss = 0
  if (impact) {
    const before = 0.5 * dot(base, base),
      after = 0.5 * dot(z, z)
    // ΔK = Σ λ (Jv⁻ + Jv⁺)/2. With active Jv⁺ = -offset,
    // this form is stable even when the total center-of-mass energy is large.
    const work = mu.map((p, i) => numeric(0.5 * p * (free[i] - offset[i])))
    const change = dot(
      work,
      work.map(() => 1),
    )
    const workScale = work.reduce((s, x) => s + Math.abs(x), 0)
    requireValid(change <= 1e-10 * workScale, '同时碰撞条件导致动能增加，给定的恢复系数与接触组合不相容。')
    loss = Math.max(0, -change)
    residual = Math.max(residual, relative(before - after - loss, before + after + loss))
  }
  requireValid(residual <= 1e-8, '约束、冲量或能量的回代误差过大，无法可靠求解。')
  return { result, lambda, loss, residual }
}

export function constrained(
  mass: number[],
  drive: number[],
  rows: Row[],
): { a: number[]; lambda: number[]; residual: number } {
  const { result: a, lambda, residual } = solveKernel(mass, drive, rows, false)
  return { a, lambda, residual }
}
export function collide(
  mass: number[],
  v: number[],
  rows: Row[],
): { v: number[]; lambda: number[]; loss: number; residual: number } {
  const { result, lambda, loss, residual } = solveKernel(mass, v, rows, true)
  return { v: result, lambda, loss, residual }
}
