import { Vector3 as V } from 'three'
import { guard } from './modBase'
import { solveCone, type ConeContact } from './frictionCone'
import type { Phase3, Patch3 } from './spatialGeometry'
import { term, couple, type Row3, type RigState } from './rig3'
import type { Space } from './spatialForces'

/** Remove bilateral rows using the Schur complement. Factor the scaled
 * Gram matrix just once, for free acceleration and every contact column.
 * A dependent joint would make its reported individual reaction ambiguous. */
function eliminate(G: number[][], free: number[], n: number) {
  const scale = G.slice(0, n).map((r, i) => Math.sqrt(r[i]))
  const L = G.slice(0, n).map((r, i) => r.slice(0, n).map((x, j) => x / scale[i] / scale[j]))
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let x = L[i][j]
      for (let k = 0; k < j; k++) x -= L[i][k] * L[j][k]
      if (i === j) guard(x > 1e-11, '关节相互重复或接近奇异构型，不能唯一确定反力。')
      L[i][j] = i === j ? Math.sqrt(x) : x / L[j][j]
    }
  const solve = (rhs: number[]) => {
    const y = scale.map((s, k) => rhs[k] / s)
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < i; j++) y[i] -= L[i][j] * y[j]
      y[i] /= L[i][i]
    }
    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j < n; j++) y[i] -= L[j][i] * y[j]
      y[i] /= L[i][i]
    }
    return y.map((v, i) => v / scale[i])
  }
  const lift = G.slice(n).map(solve),
    base = solve(free)
  function project(row: number[], x: number[], v: number) {
    for (let k = 0; k < n; k++) v -= row[k] * x[k]
    return v
  }
  const b = G.slice(n).map((r, i) => project(r, base, free[n + i]))
  const W = G.slice(n).map((r, i) =>
    lift.map((x, j) => {
      const v = project(r, x, r[n + j]),
        scale = Math.sqrt(G[n + i][n + i] * G[n + j][n + j])
      return Math.abs(v) <= 5e-13 * scale ? 0 : v
    }),
  )
  for (let i = 0; i < W.length; i++) {
    if (W[i][i] === 0 && Math.abs(b[i]) < 1e-8) b[i] = 0
    for (let j = 0; j < i; j++) W[i][j] = W[j][i] = (W[i][j] + W[j][i]) / 2
  }
  return {
    W,
    b,
    reconstruct: (u: number[]) => base.map((v, k) => -v - lift.reduce((a, x, i) => a + x[k] * u[i], 0)),
  }
}
// For a single prescribed pressure and isotropic tangential response the
// exact projection is radial. This remains well conditioned at incipient
// slip, where a direction inferred from a tiny acceleration is unreliable.
function diskOrCone(W: number[][], b: number[], laws: ConeContact[]) {
  if (
    laws.length === 1 &&
    W[0][0] > 0 &&
    W[1][1] > 0 &&
    W[0][1] === 0 &&
    W[0][2] === 0 &&
    W[1][0] === 0 &&
    W[2][0] === 0
  ) {
    const k = W[1][1],
      err = (Math.abs(W[2][2] - k) + Math.abs(W[1][2]) + Math.abs(W[2][1])) / k
    if (err < 1e-14) {
      const { mu, staticMu = mu, slide } = laws[0]
      const N = Math.max(0, -b[0] / W[0][0])
      const [x, y] = slide ?? [b[1], b[2]],
        speed = Math.hypot(x, y)
      const scale = speed === 0 ? 0 : slide || speed / k > N * staticMu ? (-mu * N) / speed : -1 / k
      return { lambda: [N, x * scale, y * scale], residual: err }
    }
  }
  return solveCone(W, b, laws)
}
export interface ContactInput {
  c: Patch3
  free: number[]
  law: ConeContact
  // A compliant normal force is prescribed by compression; its tangential
  // reactions remain coupled to all other rows.
  pressure?: number
  roll?: { rate: number[]; slide?: [number, number] }
}
export function contactSystem(
  world: Space,
  z: Phase3,
  input: ContactInput[],
  rig: RigState,
  demand: number[],
) {
  const { joints, ropes } = rig
  guard(input.length <= 16, '同时接触点超过 16 个，请简化接触几何。')
  const n = joints.length,
    rows: Row3[] = joints.map((j) => j.row),
    free = demand.slice(0, n),
    laws: ConeContact[] = []
  const prescribed: number[] = [],
    rolling: { site: number; index: number; arm: number }[] = []
  const push = (row: Row3[], rhs: number[], law: ConeContact) => {
    rows.push(...row)
    free.push(...rhs)
    laws.push(law)
  }
  for (const [index, { c, free: acc, law, pressure }] of input.entries()) {
    const block = c.axes.map((d) => {
      const row = [term(c.i, c.ra, d)]
      if (c.j >= 0) row.push(term(c.j, c.rb, d.clone().negate()))
      return row
    })
    // Substitute an independent normal row lambda_n = pressure.
    if (pressure !== undefined) {
      block[0] = []
      acc[0] = -pressure
      prescribed.push(3 * index)
    }
    push(block, acc, law)
  }
  for (const [i, r] of ropes.entries()) push([r.row, [], []], [demand[n + i], 0, 0], { mu: 0 })
  for (const [site, { c, roll }] of input.entries())
    if (roll) {
      const index = 3 * laws.length
      rolling.push({ site, index, arm: c.pair.rollingResistance! })
      prescribed.push(index)
      const block = c.axes.slice(1).map((d) => {
        const row = [couple(c.i, d)]
        if (c.j >= 0) row.push(couple(c.j, d.clone().negate()))
        return row
      })
      push([[], ...block], [0, ...roll.rate], { mu: 1, slide: roll.slide })
    }
  const ready = rows.map((row) => row.map((t) => ({ ...t, response: world.inverse(z, t.index, t.t) })))
  const G = ready.map((row) =>
    ready.map((other) => {
      let value = 0
      for (const a of row)
        for (const b of other)
          if (a.index === b.index) value += a.d.dot(b.d) / world.m[a.index] + a.t.dot(b.response)
      return value
    }),
  )
  for (const i of prescribed) G[n + i][n + i] = 1
  const { W, b, reconstruct } = n
    ? eliminate(G, free, n)
    : { W: G, b: free, reconstruct: (_v: number[]) => [] }
  // A rolling moment is bounded by the normal reaction at this same site.
  // Recompute both, including transfer of load by levers and constraints.
  let u: number[] = []
  if (laws.length)
    for (let pass = 0; ; pass++) {
      const result = diskOrCone(W, b, laws)
      world.residual = Math.max(world.residual, result.residual)
      u = result.lambda
      let diff = 0
      for (const r of rolling) {
        const bound = r.arm * u[3 * r.site]
        diff = Math.max(diff, Math.abs(b[r.index] + bound) / (1 + bound))
        b[r.index] = -bound
      }
      if (diff < 2e-11) break
      guard(pass < 30, '滚阻力矩与支持力不能稳定联立，请核对滚阻力臂与几何尺寸。')
    }
  const reactions = [...reconstruct(u), ...ropes.map((_, i) => u[3 * (input.length + i)])]
  const vector = (c: Patch3, i: number) => c.axes.reduce((v, a, j) => v.addScaledVector(a, u[i + j]), new V())
  const loads = input.map(({ c }, k) => {
    const r = rolling.find((t) => t.site === k)
    const torque = r ? vector(c, r.index).addScaledVector(c.n, -u[r.index]) : new V()
    return {
      total: vector(c, 3 * k),
      normal: u[3 * k],
      tangent: Math.hypot(u[3 * k + 1], u[3 * k + 2]),
      torque,
    }
  })
  return { loads, reactions }
}
