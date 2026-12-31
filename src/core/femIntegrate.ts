import { assemble, correction, dot, type Assembly } from './femLaw'
import type { Mesh } from './femMesh'
import type { FemModel } from './femTypes'
import { guard } from './modBase'

export type Snapshot = Assembly & {
  factor: number
  u: Float64Array
  work: number
  residual: number
}
const total = (a: Assembly) => a.energy + a.hardeningEnergy + a.plasticWork
function imbalance(mesh: Mesh, a: Assembly, factor: number) {
  const rhs = new Float64Array(mesh.free.length)
  for (let i = 0; i < rhs.length; i++) {
    const d = mesh.free[i]
    rhs[i] = factor * mesh.forces[d] - a.internal[d]
  }
  return rhs
}
function elasticSolution(mesh: Mesh) {
  const u = mesh.fixed.slice()
  const boundary = assemble(mesh, u, undefined, true)
  const x = correction(mesh, boundary, imbalance(mesh, boundary, 1), true)
  for (const [i, d] of mesh.free.entries()) u[d] = x[i]
  const ref = assemble(mesh, u, undefined, true)
  const first = ref.points.reduce((limit, p, i) => {
    const y = mesh.cells[i].material.yield
    return y && p.mises > 0 ? Math.min(limit, y / p.mises) : limit
  }, Infinity)
  return { u, scale: ref.scale, first }
}
function schedule(model: FemModel, threshold: number) {
  const points: { t: number; factor: number; phase: number }[] = [{ t: 0, factor: 0, phase: 0 }]
  const { history, steps = 48 } = model
  let onset: number | undefined
  for (let i = 0; i < history.length - 1; i++) {
    const p = history[i],
      q = history[i + 1],
      dt = q.t - p.t
    const count = Math.max(1, Math.ceil((steps * dt) / history.at(-1)!.t))
    const times = Array.from({ length: count }, (_, j) => (j + 1) / count)
    if (onset === undefined && Math.abs(q.factor) >= threshold * (1 - 1e-12) && p.factor !== q.factor) {
      const fraction = Math.min(
        1,
        Math.max(0, (Math.sign(q.factor) * threshold - p.factor) / (q.factor - p.factor)),
      )
      if (fraction > 1e-10 && times.every((t) => Math.abs(t - fraction) > 1e-10)) times.push(fraction)
      onset = p.t + fraction * dt
    }
    for (const w of times.sort((a, b) => a - b)) {
      const last = w === 1
      points.push({
        t: last ? q.t : p.t + w * dt,
        factor: last ? q.factor : p.factor + (q.factor - p.factor) * w,
        phase: last ? Math.min(i + 1, history.length - 2) : i,
      })
    }
  }
  return { points, onset }
}

function boundaryWork(mesh: Mesh, prev: Snapshot, factor: number, u: Float64Array, a: Assembly) {
  let sum = 0
  for (let d = 0; d < u.length; d++) {
    const twice = mesh.map[d] < 0 ? prev.internal[d] + a.internal[d] : mesh.forces[d] * (prev.factor + factor)
    sum += 0.5 * twice * (u[d] - prev.u[d])
  }
  return sum
}
function small(a: Assembly) {
  guard(
    Number.isFinite(a.maxStrain) && a.maxStrain <= 0.03000000001 && a.maxGradient <= 0.05000000001,
    '超出小变形模型范围（应变范数 3% 或位移梯度范数 5%）。请降低载荷，或使用大变形模型。',
  )
}
function refinementError(a: Snapshot, b: Snapshot) {
  let delta = 0
  for (let j = 0; j < a.points.length; j++) {
    const pa = a.points[j],
      pb = b.points[j]
    let diff = 0
    for (let k = 0; k < 6; k++) diff += (pa.stress[k] - pb.stress[k]) ** 2
    const scale = Math.max(Math.sqrt(dot(pa.stress, pa.stress)), Math.sqrt(dot(pb.stress, pb.stress)))
    if (scale > 0) delta = Math.max(delta, Math.sqrt(diff) / scale)
    delta = Math.max(delta, Math.abs(pa.alpha - pb.alpha) / Math.max(1e-4, pa.alpha, pb.alpha))
  }
  return delta
}

export function integrateFem(mesh: Mesh, model: FemModel) {
  const ref = elasticSolution(mesh)
  const grid = schedule(model, ref.first)
  let peakLoad = 0,
    iterations = 0,
    accepted = 0,
    stepError = 0,
    peakResidual = 0,
    peakEnergy = 0,
    balance = 0
  let workUnits = 0
  const limitFactor = Math.max(...model.history.map((h) => Math.abs(h.factor)))
  const referenceForce = ref.scale * limitFactor
  const zero = new Float64Array(mesh.fixed.length)
  const initial: Snapshot = { factor: 0, u: zero, work: 0, residual: 0, ...assemble(mesh, zero) }
  const series = [{ t: 0, phase: 0, state: initial }]

  function equilibrate(prev: Snapshot, factor: number): Snapshot | undefined {
    if (factor === prev.factor) return prev
    const u = prev.u.slice()
    for (let i = 0; i < u.length; i++)
      u[i] =
        mesh.map[i] < 0
          ? factor * mesh.fixed[i]
          : prev.plasticWork === 0
            ? factor * ref.u[i]
            : u[i] + (factor - prev.factor) * ref.u[i]
    let a = assemble(mesh, u, prev.points)
    let rhs = imbalance(mesh, a, factor)
    const tolerance = () => 2e-9 * Math.max(a.scale, prev.scale * 0.001, referenceForce * 0.001, 1e-30)
    for (let iter = 0; iter < 24; iter++) {
      const norm = Math.sqrt(dot(rhs, rhs))
      if (norm <= tolerance()) {
        const work = prev.work + boundaryWork(mesh, prev, factor, u, a)
        return { ...a, factor, u, residual: norm, work }
      }
      iterations++
      workUnits += mesh.free.length ** 3 / 6 + mesh.cells.length * 1000
      guard(workUnits < 8e8 && iterations <= 2400, '非线性迭代量过大，请简化网格或缩小加载区间。')
      const step = correction(mesh, a, rhs)
      let improved = false
      // The material update always starts from the last accepted variables,
      // even inside backtracking. Rejected iterations add no plastic strain.
      const start = u.slice()
      for (let fraction = 1; fraction >= 1 / 1024; fraction *= 0.5) {
        for (let j = 0; j < mesh.free.length; j++) {
          const d = mesh.free[j]
          u[d] = start[d] + fraction * step[j]
        }
        const trial = assemble(mesh, u, prev.points)
        const candidate = imbalance(mesh, trial, factor)
        if (Math.sqrt(dot(candidate, candidate)) < norm * (1 - 1e-5 * fraction)) {
          a = trial
          rhs = candidate
          improved = true
          break
        }
      }
      if (!improved) return
    }
  }

  function accept(state: Snapshot) {
    small(state)
    for (const [i, p] of state.points.entries()) {
      const mat = mesh.cells[i].material
      if (mat.yield === undefined) continue
      const limit = mat.yield + (mat.hardening ?? 0) * p.alpha
      guard(
        p.alpha >= 0 &&
          p.mises <= limit * (1 + 1e-9) &&
          Math.abs(p.ep[0] + p.ep[1] + p.ep[2]) <= 1e-10 * Math.max(p.alpha, 1e-5),
        '塑性应变的体积不变或屈服条件未通过，请核对材料参数。',
      )
    }
    peakLoad = Math.max(peakLoad, state.scale)
    peakResidual = Math.max(peakResidual, state.residual)
    peakEnergy = Math.max(peakEnergy, total(state))
    balance = Math.max(balance, Math.abs(state.work - total(state)))
    accepted++
    return state
  }
  /** Compare one full step with two half steps whenever plasticity evolves.
   * The work error catches yield crossings even on proportional paths where
   * the two constitutive endpoint solutions coincide. */
  function advance(prev: Snapshot, factor: number, depth = 0): Snapshot {
    const full = equilibrate(prev, factor)
    if (full && full.plasticWork === prev.plasticWork) return accept(full)
    const mid = (factor + prev.factor) / 2
    if (full) {
      const half = equilibrate(prev, mid)
      const fine = half && equilibrate(half, factor)
      if (half && fine) {
        const defect = Math.abs(fine.work - prev.work - (total(fine) - total(prev)))
        const scale = Math.max(total(fine), total(prev), total(half), 1e-40)
        const error = refinementError(full, fine)
        if (error < 2e-4 && defect < 2e-5 * scale) {
          stepError = Math.max(stepError, error)
          accept(half)
          return accept(fine)
        }
      }
    }
    guard(
      depth < 16 && mid !== factor && mid !== prev.factor,
      '有限元迭代或加密误差未通过，无法可靠给出该载荷路径的解。请检查材料或减小载荷。',
    )
    const half = advance(prev, mid, depth + 1)
    return advance(half, factor, depth + 1)
  }
  for (const pt of grid.points.slice(1)) {
    const state = advance(series.at(-1)!.state, pt.factor)
    series.push({ state, t: pt.t, phase: pt.phase })
  }
  const energyError = balance / Math.max(peakEnergy, 1e-40)
  guard(
    Number.isFinite(energyError) && energyError < 1e-3,
    '外力功与弹性储能、硬化储能、塑性耗散的误差偏大，拒绝输出。',
  )
  return { series, onset: grid.onset, iterations, accepted, peakLoad, peakResidual, energyError, stepError }
}
