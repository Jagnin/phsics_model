import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 as V } from 'three'
import { coupledExamples } from '../src/core/coupledExamples'
import { solve } from '../src/core/solve'
import type { Scene, XYZ } from '../src/core/types'

test('网格运动 M01 · 四向滑出台边，40 组支撑从面缩成棱且没有瞬时碰撞', () => {
  const plane = {
    id: '地',
    kind: 'mesh' as const,
    origin: [0, 0, 0] as XYZ,
    vertices: [
      [-4, 0, -4],
      [4, 0, -4],
      [4, 0, 4],
      [-4, 0, 4],
    ] as XYZ[],
    triangles: [
      [0, 1, 2],
      [2, 3, 0],
    ] as XYZ[],
  }
  for (const v of [0.65, 1, 1.7, 2, 2.25, 3, 4, 5, 7, 10])
    for (const sign of [-1, 1])
      for (const axis of [0, 2]) {
        const center: XYZ = [0, 0.5, 0],
          linear: XYZ = [0, 0, 0]
        center[axis] = sign * 3
        linear[axis] = sign * v
        const s: Scene = {
          domain: 'spatial',
          title: '滑出台边',
          question: '求冲击次数和接触位置',
          gravity: 10,
          duration: 1 / v + Math.min(0.15, 0.27 / v),
          bodies: [{ id: 'A', solid: 'box', mass: 1, center, linear, angular: [0, 0, 0], size: [1, 1, 1] }],
          surfaces: [plane],
          pairs: [{ a: 'A', b: '地', mu: 0, restitution: 1 }],
        }
        const r = solve(s),
          end = r.frames.at(-1)!,
          p = end.values
        const theta = 2 * Math.atan2(axis ? -sign * p.qx : sign * p.qz, p.qw)
        const distance = (4 - sign * (axis ? p.z : p.x)) * Math.sin(theta) + p.y * Math.cos(theta)
        assert.equal(p.impacts, 0)
        assert.equal(p.loss, 0)
        assert.ok(!r.stages!.some((s) => s.label.includes('脱离接触')))
        assert.ok(theta < 0 && Math.abs(distance - 0.5) < 1e-7)
        assert.equal(end.spatialContacts!.length, 2)
        for (const c of end.spatialContacts!) assert.ok(Math.abs(c.point[axis] - sign * 4) < 1e-7)
      }
})

test('网格运动 M02 · 随机旋转、平移、共同重力及质量变化的 48 组双滑板与折槽', () => {
  let seed = 3179
  const u = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const rnd = () => new V(u() - 0.5, u() - 0.5, u() - 0.5)
  for (let k = 0; k < 48; k++) {
    const s = structuredClone(coupledExamples[13])
    const q = new Quaternion().setFromAxisAngle(rnd().normalize(), u() * 6.28)
    const up = new V(0, 1, 0).applyQuaternion(q)
    const offset = rnd().multiplyScalar(5),
      drift = rnd().multiplyScalar(2)
    const h = (s.surfaces![0].thickness = 0.002 + 0.23 * u()),
      e = (s.pairs![0].restitution = 0.05 + 0.95 * u())
    const m = (s.bodies[0].mass = 0.4 + 3 * u()),
      M = (s.bodies[1].mass = 0.4 + 3 * u())
    const speed = 1.2 + 3 * u()
    // In the translating, freely falling frame the only relative
    // motion before contact is along the rotated symmetry axis.
    const t = (1.75 - 0.15 - h / 2 - 0.55) / speed,
      J = ((1 + e) * speed) / (1 / m + 1 / M)
    s.gravity = u() * 10
    s.duration = t + 0.085
    for (const [i, b] of s.bodies.entries()) {
      b.quaternion = q.toArray()
      b.linear = drift
        .clone()
        .addScaledVector(up, i ? 0 : -speed)
        .toArray()
      b.center = offset
        .clone()
        .addScaledVector(up, i ? 0 : 1.75)
        .toArray()
    }
    const r = solve(s),
      v = r.frames.at(-1)!.values
    const metric = Object.fromEntries(r.metrics.map((m) => [m.key, m.value]))
    assert.ok(Math.abs(metric['at.impact1'] - t) < 1e-7)
    assert.ok(Math.abs(v.Jn1 - J / 0.8) < 1e-7)
    assert.equal(v.Jt1, 0)
    for (const [i, id] of ['', '2'].entries()) {
      const expected = drift.clone().addScaledVector(up, i ? -J / M : J / m - speed)
      expected.y -= s.duration * s.gravity
      assert.ok(expected.distanceTo(new V(v['vx' + id], v['vy' + id], v['vz' + id])) < 1e-7)
    }
  }
})
