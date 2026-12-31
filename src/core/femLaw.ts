import type { Cell, Mesh } from './femMesh'
import { guard } from './modBase'

/** Internal tensors use the orthonormal Mandel basis. This keeps the shear
 * factors in B, makes σ:ε an ordinary dot product and yields a symmetric
 * consistent tangent. No mutation of the previously converged state. */
export type Point = {
  strain: Float64Array
  stress: Float64Array
  ep: Float64Array
  alpha: number
  mises: number
  energy: number
  // C_alg = K I⊗I + shearTerm P_dev − correction n⊗n.
  shearTerm: number
  correction: number
  direction: Float64Array
}
export function dot(a: ArrayLike<number>, b: ArrayLike<number>) {
  let v = 0
  for (let i = 0; i < a.length; i++) v += a[i] * b[i]
  return v
}

export function response(cell: Cell, strain: Float64Array, old?: Point, linear = false): Point {
  const { material, shear: G, bulk: K } = cell
  const trace = strain[0] + strain[1] + strain[2]
  const ep = old?.ep.slice() ?? new Float64Array(6)
  const stress = new Float64Array(6)
  for (let j = 0; j < 6; j++) stress[j] = 2 * G * (strain[j] - (j < 3 ? trace / 3 : 0) - ep[j])
  const norm = Math.sqrt(dot(stress, stress))
  const trial = Math.sqrt(1.5) * norm
  const H = material.hardening ?? 0
  let alpha = old?.alpha ?? 0
  const limit = (material.yield ?? Infinity) + H * alpha
  let correction = 0,
    shearTerm = 2 * G,
    mises = trial
  const direction = new Float64Array(6)
  if (!linear && trial > limit * (1 + 1e-12)) {
    const increment = (trial - limit) / (3 * G + H)
    alpha += increment
    mises = material.yield! + H * alpha
    const scale = mises / trial
    for (let j = 0; j < 6; j++) {
      direction[j] = stress[j] / norm
      ep[j] += (1.5 * increment * stress[j]) / trial
      stress[j] *= scale
    }
    shearTerm *= scale
    correction = 2 * G * ((3 * G) / (3 * G + H)) * (limit / trial)
  }
  const energy = 0.5 * K * trace * trace + dot(stress, stress) / (4 * G)
  for (let j = 0; j < 3; j++) stress[j] += K * trace
  return { stress, strain, ep, alpha, mises, energy, shearTerm, correction, direction }
}
export function assemble(mesh: Mesh, u: Float64Array, old?: Point[], linear = false) {
  const internal = new Float64Array(u.length)
  let energy = 0,
    hardeningEnergy = 0,
    plasticWork = 0,
    maxStrain = 0,
    maxGradient = 0,
    scale = 0
  const grad = new Float64Array(9)
  const points = mesh.cells.map((cell, i) => {
    const { dofs, B, volume, material, gradients } = cell
    const strain = new Float64Array(6)
    grad.fill(0)
    // Subtract the first node before taking gradients. This cancels any
    // rigid translation exactly, even for very large common offsets.
    for (let j = 3; j < 12; j++) {
      const uj = u[dofs[j]] - u[dofs[j % 3]],
        r = 3 * (j % 3),
        g = gradients[Math.floor(j / 3)]
      grad[r] += uj * g.x
      grad[r + 1] += uj * g.y
      grad[r + 2] += uj * g.z
      for (let k = 0; k < 6; k++) strain[k] += B[j * 6 + k] * uj
    }
    const gradient = Math.sqrt(dot(grad, grad))
    if (Math.sqrt(dot(strain, strain)) < gradient * 64 * Number.EPSILON) strain.fill(0)
    const point = response(cell, strain, old?.[i], linear)
    maxGradient = Math.max(maxGradient, gradient)
    maxStrain = Math.max(maxStrain, Math.sqrt(dot(strain, strain)))
    energy += volume * point.energy
    hardeningEnergy += volume * 0.5 * (material.hardening ?? 0) * point.alpha ** 2
    plasticWork += volume * (material.yield ?? 0) * point.alpha
    for (let j = 0; j < 12; j++) {
      let value = 0
      for (let k = 0; k < 6; k++) value += B[6 * j + k] * point.stress[k]
      internal[dofs[j]] += value * volume
      scale = Math.max(scale, Math.abs(value * volume))
    }
    return point
  })
  return { internal, points, energy, hardeningEnergy, plasticWork, maxStrain, maxGradient, scale }
}
export type Assembly = ReturnType<typeof assemble>

/** Only the lower triangle of the reduced stiffness matrix is stored. */
export function stiffness(mesh: Mesh, points: Point[]) {
  const { map, free } = mesh
  const n = free.length,
    matrix = new Float64Array(n * n),
    Db = new Float64Array(6)
  for (let i = 0; i < mesh.cells.length; i++) {
    const { B, dofs, volume, bulk } = mesh.cells[i]
    const { shearTerm, correction, direction } = points[i]
    const lambda = bulk - shearTerm / 3
    for (let j = 0; j < 12; j++) {
      const row = map[dofs[j]],
        s = 6 * j
      if (row < 0) continue
      const pressure = lambda * (B[s] + B[s + 1] + B[s + 2])
      let projection = 0
      if (correction !== 0) for (let k = 0; k < 6; k++) projection += B[s + k] * direction[k]
      for (let k = 0; k < 6; k++)
        Db[k] =
          volume * (shearTerm * B[s + k] + (k < 3 ? pressure : 0) - correction * projection * direction[k])
      for (let l = 0; l < 12; l++) {
        const col = map[dofs[l]]
        if (col < 0 || col > row) continue
        let sum = 0
        for (let k = 0; k < 6; k++) sum += B[l * 6 + k] * Db[k]
        matrix[row * n + col] += sum
      }
    }
  }
  return matrix
}

/** Cholesky with a relative pivot check. A singular/unrestrained mode is
 * never hidden by adding artificial diagonal springs. */
export function correction(mesh: Mesh, assembly: Assembly, rhs: Float64Array, elastic = false) {
  const n = mesh.free.length
  const a = stiffness(mesh, assembly.points)
  const x = rhs.slice()
  for (let i = 0; i < n; i++) {
    const row = n * i
    for (let j = 0; j <= i; j++) {
      let t = a[row + j]
      for (let k = 0; k < j; k++) t -= a[row + k] * a[n * j + k]
      if (i === j) {
        guard(
          t > 1e-11 * a[row + i] && Number.isFinite(t),
          elastic
            ? '约束不足或网格病态，存在自由平移、转动或机构。请检查支承和节点连接。'
            : '切线刚度奇异，可能已形成塑性机构。请减小载荷或改用位移控制。',
        )
        a[row + i] = Math.sqrt(t)
        x[i] /= a[row + i]
      } else {
        a[row + j] = t / a[j * n + j]
        x[i] -= a[row + j] * x[j]
      }
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j < n; j++) x[i] -= a[j * n + i] * x[j]
    x[i] /= a[i * n + i]
  }
  return x
}
