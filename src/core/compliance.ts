import { Vector3 as V } from 'three'
import { cross, type Phase3, type Patch3 } from './spatialGeometry'
import type { Space } from './spatialForces'
import { guard } from './modBase'

export function deform(c: Patch3, w: V[]) {
  if (!c.pair.material || c.gap >= 0) return c
  // Use a single application point so both tangential forces exert exactly
  // opposite moments about a common origin, even at finite compression.
  const share = c.j < 0 ? 1 : 0.5
  const shift = c.n.clone().multiplyScalar(-c.gap * share)
  const shiftRate = c.n
    .clone()
    .multiplyScalar(-c.vn * share)
    .addScaledVector(c.nd, -c.gap * share)
  c.ra.add(shift)
  c.point.add(shift)
  const spin = w[c.i].clone()
  if (c.j >= 0) {
    c.rb.sub(shift)
    spin.add(w[c.j])
  }
  c.u.add(cross(spin, shift))
  c.vt = c.u.clone().addScaledVector(c.n, -c.vn)
  c.bias.add(cross(spin, shiftRate))
  return c
}
export function pressureAt(c: Patch3) {
  const mat = c.pair.material!
  const power = mat.law === 'linear' ? 1 : 1.5,
    depth = Math.max(0, -c.gap)
  const elastic = mat.stiffness * depth ** power
  const force = elastic * Math.max(0, 1 - mat.damping * c.vn)
  return { force, stored: (elastic * depth) / (1 + power), dissipated: (elastic - force) * c.vn }
}
export function inverseMass(world: Space, z: Phase3, c: Patch3, n: V) {
  const at = (i: number, r: V) => {
    const arm = cross(r, n)
    return 1 / world.m[i] + arm.dot(world.inverse(z, i, arm))
  }
  return at(c.i, c.ra) + (c.j >= 0 ? at(c.j, c.rb) : 0)
}
export function compressionStep(world: Space, z: Phase3, c: Patch3) {
  const m = c.pair.material!
  const p = m.law === 'hertz' ? 1.5 : 1
  const stiffness = m.stiffness * m.maxCompression ** (p - 1)
  const freq = Math.sqrt(stiffness * inverseMass(world, z, c, c.n))
  return (
    0.026 /
    (freq * Math.max(1, Math.sqrt(1 + m.damping * Math.abs(c.vn)), m.damping * freq * Math.max(0, -c.gap)))
  )
}
export function checkDepth(c: Patch3) {
  const m = c.pair.material
  if (m) guard(-c.gap <= m.maxCompression + 1e-9, '接触压缩超过材料允许范围，请核对刚度、尺寸与入射速度。')
}
export function tangentialSpin(c: Patch3, w: V[]) {
  const v = w[c.i].clone()
  if (c.j >= 0) v.sub(w[c.j])
  return v.addScaledVector(c.n, -c.n.dot(v))
}
