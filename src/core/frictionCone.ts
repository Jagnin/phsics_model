/** Contact coordinates are normal, tangent 1, tangent 2, in an orthonormal frame.
 * A supplied nonzero slip fixes the direction of kinetic friction. */
export interface ConeContact {
  mu: number
  staticMu?: number
  slide?: [number, number]
}

type Vec = Float64Array
type Matrix = Vec[]
const invalid = '接触矩阵必须为有限、对称、半正定的矩阵，请检查质量、惯量和接触方向。'
const failed = '多点摩擦接触未可靠收敛，请检查接触几何、摩擦因数和初始条件。'
const accuracy = 3e-11
function check(condition: unknown, message = invalid): asserts condition {
  if (!condition) throw Error(message)
}
function product(a: Vec, b: Vec) {
  let s = 0
  for (let j = 0; j < a.length; j++) s += a[j] * b[j]
  return s
}
function square(n: number) {
  const data = new Float64Array(n * n)
  return Array.from({ length: n }, (_, i) => data.subarray(i * n, (i + 1) * n))
}

// Each solve owns its scratch space until the final residual check. Only
// small, common contact sizes are retained. No impulses or factors are reused.
function workspace(n: number) {
  return {
    A: square(n),
    J: square(n),
    order: new Int32Array(n),
    out: new Float64Array(n),
    norm: new Float64Array(n),
  }
}
type Work = ReturnType<typeof workspace>
const spare = new Map<number, Work>()

// Solve disconnected groups on separate scales. A large impact elsewhere
// must not hide a small sustained reaction at an independent point.
function components(W: number[][], count: number) {
  const groups: number[][] = [],
    seen = new Set<number>()
  for (let start = 0; start < count; start++)
    if (!seen.has(start)) {
      const group = [start]
      groups.push(group)
      seen.add(start)
      for (const i of group)
        for (let k = 0; k < count; k++)
          if (!seen.has(k)) {
            let joined = false
            for (let a = 3 * i; a < 3 * i + 3 && !joined; a++)
              for (let b = 3 * k; b < 3 * k + 3; b++)
                if (W[a][b] !== 0 || W[b][a] !== 0) {
                  joined = true
                  break
                }
            if (joined) {
              seen.add(k)
              group.push(k)
            }
          }
    }
  return groups
}

/** Pivoted Cholesky certificate on correlation scales. Exact zero pivots are
 * expected for redundant points, but their remaining cross terms must vanish. */
function verify(W: number[][], root: Vec, { A, order }: Work) {
  const n = root.length
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      const a = W[i][j],
        b = W[j][i]
      check(Number.isFinite(a) && Number.isFinite(b))
      if (!root[i] || !root[j]) {
        check(!a && !b)
        A[i][j] = A[j][i] = 0
        continue
      }
      const x = a / root[i] / root[j],
        y = b / root[j] / root[i]
      check(Math.abs(x - y) <= 2e-10 && Math.abs(x) <= 1 + 2e-10)
      A[i][j] = A[j][i] = (x + y) / 2
    }
  for (let i = 0; i < n; i++) order[i] = i
  for (let k = 0; k < n; k++) {
    let best = k
    for (let i = k + 1; i < n; i++) if (A[order[i]][order[i]] > A[order[best]][order[best]]) best = i
    const p = order[best]
    order[best] = order[k]
    order[k] = p
    const pivot = A[p][p]
    if (pivot < 1e-12) {
      for (let i = k; i < n; i++) for (let j = k; j <= i; j++) check(Math.abs(A[order[i]][order[j]]) < 2e-9)
      break
    }
    for (let i = k + 1; i < n; i++) {
      const a = order[i],
        r = A[a][p] / pivot
      for (let j = k + 1; j <= i; j++) {
        const b = order[j]
        A[b][a] = A[a][b] = A[a][b] - r * A[b][p]
      }
    }
  }
}

/** Rank-revealing row orthogonalization gives the minimum norm correction
 * of a consistent system. Inconsistent trial active sets are checked anew
 * against ALL original rows. No diagonal springs are added to the model. */
function correction(J: Matrix, rhs: Vec, { out, norm }: Work) {
  const n = J.length
  out.fill(0)
  let largest = 0
  for (let i = 0; i < n; i++) {
    norm[i] = product(J[i], J[i])
    largest = Math.max(largest, norm[i])
  }
  for (let i = 0; i < n; i++) {
    let k = i
    for (let j = i + 1; j < n; j++) if (norm[j] > norm[k]) k = j
    if (norm[k] <= 1e-24 * largest) break
    const u = J[k],
      length = Math.sqrt(norm[k]),
      step = rhs[k] / length
    J[k] = J[i]
    J[i] = u
    norm[k] = norm[i]
    rhs[k] = rhs[i]
    for (let j = 0; j < n; j++) {
      u[j] /= length
      out[j] += step * u[j]
    }
    for (let j = i + 1; j < n; j++) {
      const v = J[j],
        p = product(u, v)
      if (!p) continue
      rhs[j] -= p * step
      let s = 0
      for (let l = 0; l < n; l++) {
        v[l] -= p * u[l]
        s += v[l] * v[l]
      }
      norm[j] = s
    }
  }
  return out
}

export function solveCone(
  W: number[][],
  free: number[],
  contacts: ConeContact[],
): { lambda: number[]; residual: number } {
  check(Array.isArray(contacts) && Array.isArray(W) && Array.isArray(free))
  const count = contacts.length,
    n = 3 * count
  check(W.length === n && free.length === n, '每个接触点需要一个法向分量和两个切向分量。')
  const root = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    check(
      Array.isArray(W[i]) &&
        W[i].length === n &&
        Number.isFinite(free[i]) &&
        Number.isFinite(W[i][i]) &&
        W[i][i] >= 0,
    )
    root[i] = Math.sqrt(W[i][i])
  }
  const groups = count > 1 ? components(W, count) : []
  if (groups.length > 1) {
    const lambda = Array<number>(n)
    let residual = 0
    for (const group of groups) {
      const indices = group.flatMap((k) => [3 * k, 3 * k + 1, 3 * k + 2])
      const part = solveCone(
        indices.map((i) => indices.map((j) => W[i][j])),
        indices.map((i) => free[i]),
        group.map((k) => contacts[k]),
      )
      indices.forEach((i, k) => {
        lambda[i] = part.lambda[k]
      })
      residual = Math.max(residual, part.residual)
    }
    return { lambda, residual }
  }
  const work = spare.get(n) ?? workspace(n)
  spare.delete(n)
  try {
    return connectedCone(W, free, contacts, root, work)
  } finally {
    if (n <= 48) spare.set(n, work)
  }
}

function connectedCone(W: number[][], free: number[], contacts: ConeContact[], root: Vec, work: Work) {
  const { A, J } = work
  const n = root.length,
    count = contacts.length
  const scale = new Float64Array(n),
    b = new Float64Array(n)
  verify(W, root, work)
  const law = Array.from(contacts, (contact) => {
    check(contact && typeof contact === 'object', '每个接触点需要给出摩擦因数。')
    const { mu, staticMu = mu, slide } = contact
    check(
      Number.isFinite(mu) && mu >= 0 && Number.isFinite(staticMu) && staticMu >= mu,
      '请检查摩擦因数。最大静摩擦因数不得小于动摩擦因数。',
    )
    if (slide !== undefined)
      check(
        Array.isArray(slide) && slide.length === 2 && Number.isFinite(slide[0]) && Number.isFinite(slide[1]),
        '滑动速度需要两个有限的切向分量。',
      )
    const norm = slide ? Math.max(Math.abs(slide[0]), Math.abs(slide[1])) : 0
    const x = norm ? slide![0] / norm : 0,
      y = norm ? slide![1] / norm : 0,
      length = Math.hypot(x, y)
    return {
      mu,
      cap: length ? mu : staticMu,
      staticMu,
      fixed: length > 0,
      tx: length ? x / length : 0,
      ty: length ? y / length : 0,
      rate: 1,
    }
  })
  // Congruence with one scale per contact preserves circular cones and
  // the friction ratio. Normalize the largest closing normal demand to 1.
  let unit = 0
  for (let i = 0; i < n; i += 3) {
    const s = root[i] || root[i + 1] || root[i + 2] || 1
    if (free[i] < 0) check(root[i] > 0 && -free[i] / s > 0, failed)
    scale[i] = scale[i + 1] = scale[i + 2] = s
    unit = Math.max(unit, -free[i] / s)
  }
  if (!unit) return { lambda: Array(n).fill(0), residual: 0 }
  check(Number.isFinite(unit), failed)
  for (let i = 0; i < n; i++) {
    b[i] = free[i] / scale[i] / unit
    check(Number.isFinite(b[i]), failed)
    for (let j = 0; j < n; j++) {
      A[i][j] = W[i][j] / scale[i] / scale[j]
      check(Number.isFinite(A[i][j]), failed)
    }
    if (i % 3 === 2) law[(i - 2) / 3].rate = 1 / (Math.max(A[i][i], A[i - 1][i - 1]) || 1)
  }
  const rhs = new Float64Array(n),
    y = new Float64Array(n)
  const x = new Float64Array(n)
  // Natural map of the unilateral normal condition and the 2D disk projection.
  // First try zero tangential acceleration for every candidate static point.
  function evaluate(z: Vec, linearize: boolean, stick = false) {
    let merit = 0
    for (let j = 0; j < n; j++) {
      y[j] = b[j] + product(A[j], z)
      if (linearize) J[j].fill(0)
    }
    for (let k = 0; k < count; k++) {
      const i = 3 * k,
        t = i + 1,
        u = t + 1,
        c = law[k]
      const active = z[i] > y[i]
      if (linearize) {
        if (active) J[i].set(A[i])
        else J[i][i] = 1
      }
      rhs[i] = active ? -y[i] : -z[i]
      const r = c.rate,
        h = z[t] - r * y[t],
        v = z[u] - r * y[u],
        len = Math.hypot(h, v)
      const radius = c.cap * Math.max(0, z[i])
      if (!active || !c.cap) {
        rhs[t] = -z[t]
        rhs[u] = -z[u]
        if (linearize) J[t][t] = J[u][u] = 1
      } else if (!c.fixed && (stick || len <= radius)) {
        rhs[t] = -r * y[t]
        rhs[u] = -r * y[u]
        if (linearize)
          for (let j = 0; j < n; j++) {
            J[t][j] = r * A[t][j]
            J[u][j] = r * A[u][j]
          }
      } else {
        const a = c.fixed ? -c.tx : h / len,
          d = c.fixed ? -c.ty : v / len
        rhs[t] = a * radius - z[t]
        rhs[u] = d * radius - z[u]
        if (linearize) {
          J[t][t] = J[u][u] = 1
          J[t][i] = -c.cap * a
          J[u][i] = -c.cap * d
          // Derivative of the unit vector: project onto its perpendicular.
          if (!c.fixed)
            for (let j = 0; j < n; j++) {
              const p =
                (radius / len) * (d * (Number(j === t) - r * A[t][j]) - a * (Number(j === u) - r * A[u][j]))
              J[t][j] -= d * p
              J[u][j] += a * p
            }
        }
      }
      merit += rhs[i] ** 2 + rhs[t] ** 2 + rhs[u] ** 2
    }
    return merit
  }

  // Check the original Coulomb law, not only the solver's projection map.
  function audit() {
    let worst = 0
    for (let k = 0; k < count; k++) {
      const i = 3 * k,
        t = i + 1,
        u = t + 1,
        c = law[k],
        p = x[i],
        q = Math.hypot(x[t], x[u])
      const level = Math.max(1, Math.abs(p), q)
      const normal = Math.abs(Math.min(p, y[i])) / Math.max(1, Math.abs(b[i]))
      const speed = Math.hypot(y[t], y[u])
      const sticking = Math.max(
        Math.max(0, q - c.staticMu * p) / level,
        (c.rate * speed) / Math.max(level, c.rate * Math.hypot(b[t], b[u])),
      )
      const a = c.fixed ? c.tx : speed ? y[t] / speed : 0,
        d = c.fixed ? c.ty : speed ? y[u] / speed : 0
      const sliding = Math.hypot(x[t] + c.mu * p * a, x[u] + c.mu * p * d) / level
      worst = Math.max(worst, normal, c.fixed ? sliding : Math.min(sticking, sliding))
    }
    return worst
  }
  function result(residual: number) {
    // Remove roundoff impulses on strictly separating contacts. The caller
    // may count every positive normal impulse as a distinct impact.
    for (let i = 0; i < n; i += 3) {
      if (x[i] <= accuracy && y[i] > accuracy) x.fill(0, i, i + 3)
      // A frictionless disk is exactly {0}. Project out QR roundoff
      // before the independent residual check and the joint backsolve.
      if (law[i / 3].cap === 0) x.fill(0, i + 1, i + 3)
    }
    const lambda = Array.from(x, (p, i) => {
      let value = (p * unit) / scale[i]
      if (!Number.isFinite(value) || (value === 0 && p !== 0)) value = (p / scale[i]) * unit
      check(Number.isFinite(value) && (value !== 0 || p === 0), failed)
      return value === 0 ? 0 : value
    })
    // Independently substitute the returned physical reactions in the
    // original matrix, including the rows discarded as redundant by QR.
    for (let i = 0; i < n; i++) {
      let sum = free[i],
        rounding = 0
      for (let j = 0; j < n; j++) {
        const p = W[i][j] * lambda[j],
          next = sum + p
        rounding += Math.abs(p) > Math.abs(sum) ? p - next + sum : sum - next + p
        sum = next
      }
      y[i] = (sum + rounding) / scale[i] / unit
    }
    residual = Math.max(residual, audit())
    check(residual <= 1e-8, failed)
    return { lambda, residual }
  }
  const trial = new Float64Array(n)
  function direction(weighted: boolean) {
    // Solve for the entire next reaction, not a minimum change from an
    // asymmetric previous iterate. On the second static trial distribute
    // tangential load in proportion to the estimated local friction bound.
    for (let i = 0; i < n; i++) rhs[i] += product(J[i], x)
    for (let i = 0; weighted && i < n; i += 3) {
      const weight = Math.sqrt(Math.max(1e-8, x[i] * law[i / 3].cap))
      for (let j = 0; j < n; j++) {
        J[j][i + 1] *= weight
        J[j][i + 2] *= weight
      }
    }
    const d = correction(J, rhs, work)
    for (let i = 0; weighted && i < n; i += 3) {
      const weight = Math.sqrt(Math.max(1e-8, x[i] * law[i / 3].cap))
      d[i + 1] *= weight
      d[i + 2] *= weight
    }
    for (let i = 0; i < n; i++) d[i] -= x[i]
    return d
  }
  function move(d: Vec, step: number) {
    for (let j = 0; j < n; j++) trial[j] = x[j] + step * d[j]
    for (let j = 0; j < n; j += 3) if (trial[j] <= 0) trial[j] = trial[j + 1] = trial[j + 2] = 0
  }
  // A damped semismooth Newton step handles strongly coupled normal and
  // tangential motions. Parallel relaxed projection breaks active-set cycles.
  for (let iteration = 0; iteration < 1200; iteration++) {
    const weighted = iteration === 1 && count > 1 && law.some((c) => !c.fixed && c.cap > 0)
    const first = iteration === 0 || weighted
    const newton = iteration < 12 || iteration % 20 === 0
    const merit = evaluate(x, newton && !first)
    const residual = audit()
    if (residual <= accuracy) return result(residual)
    check(Number.isFinite(merit) && Number.isFinite(residual), failed)
    // Higher static limits are released only at points that really slip
    // after solving the static-limit problem.
    if (!first && merit < 1e-23) {
      let switched = false
      for (let k = 0; k < count; k++) {
        const c = law[k],
          i = 3 * k
        if (c.cap > c.mu && x[i] > 0 && c.rate * Math.hypot(y[i + 1], y[i + 2]) > accuracy) {
          c.cap = c.mu
          switched = true
        }
      }
      if (switched) continue
    }
    if (newton) {
      if (first) evaluate(x, true, true)
      const d = direction(weighted)
      let accepted = false
      for (let alpha = 1; alpha > 1e-4; alpha *= 0.5) {
        move(d, alpha)
        if (evaluate(trial, false) < merit * (1 - 1e-4 * alpha)) {
          x.set(trial)
          accepted = true
          break
        }
      }
      if (accepted) continue
      evaluate(x, false)
    }
    const factor = 0.85 / count
    move(rhs, factor)
    x.set(trial)
  }
  throw Error(failed)
}
