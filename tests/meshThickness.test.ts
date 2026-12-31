import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V, Quaternion as Q } from 'three'
import { solve } from '../src/core/solve'
import { Space } from '../src/core/spatialForces'
import { surfaceDistance, vec } from '../src/core/spatialGeometry'
import { rotorExamples } from '../src/core/rotorExamples'
import type { Body, Scene, Surface, XYZ } from '../src/core/types'

function near(x: number, y: number, e = 2e-7) {
  assert.ok(Number.isFinite(x) && Math.abs(x - y) <= e * Math.max(1, Math.abs(y)), x + ' ≠ ' + y)
}
function block(id: string, center: XYZ, linear: XYZ = [0, 0, 0]): Body {
  return { id, solid: 'box', center, linear, angular: [0, 0, 0], mass: 1, size: [1, 1, 1] }
}
function ball(center: XYZ, linear: XYZ = [0, 0, 0]): Body {
  return { id: 'A', solid: 'sphere', center, linear, angular: [0, 0, 0], mass: 1, radius: 0.25 }
}
function slab(x = 0.5, z = 0.5, thickness = 0.4): Surface {
  return {
    id: '底板',
    kind: 'mesh',
    origin: [0, 0, 0],
    thickness,
    vertices: [
      [-x, 0, -z],
      [x, 0, -z],
      [x, 0, z],
      [-x, 0, z],
    ],
    triangles: [
      [0, 1, 2],
      [2, 3, 0],
    ],
  }
}
function scene(a: Body, b = slab(), carrier?: Body): Scene {
  return {
    domain: 'spatial',
    title: '板厚检验',
    question: '求末态',
    duration: 0.6,
    gravity: 0,
    bodies: carrier ? [a, carrier] : [a],
    surfaces: [carrier ? { ...b, body: carrier.id } : b],
    pairs: [{ a: a.id, b: b.id, restitution: 1, mu: 0 }],
  }
}
function verify(s: Scene, expected: Record<string, number>) {
  const original = structuredClone(s),
    r = solve(s)
  assert.deepEqual(s, original)
  const metrics = Object.fromEntries(r.metrics.map((x) => [x.key, x.value]))
  for (const [k, v] of Object.entries(expected)) {
    assert.ok(Object.hasOwn(metrics, k), k)
    near(metrics[k], v)
  }
  const initial = (r.stages![0].before ?? r.frames[0]).values.energy
  for (const { values: m } of r.frames) near(m.energy + m.Q + m.loss - m.W, initial, 2e-6)
  return r
}
test('厚网格 T01 · 两张不同厚度的板自由正碰，交换 a 与 b 后冲量反向且运动相同', () => {
  const s = structuredClone(rotorExamples[1])
  for (const sign of [1, -1]) {
    const r = verify(s, {
      'at.impact1': 0.5,
      impacts: 1,
      Jn1: 2,
      y: 0.8,
      y2: -1,
      vy: 0,
      vy2: -2,
      omega: 0,
      omega2: 0,
      loss: 0,
    })
    const hits = r.frames.find((f) => f.phase === 1)!.spatialContacts!.filter((c) => c.impulse)
    near(
      hits.reduce((v, c) => v + c.impulse![1], 0),
      2 * sign,
    )
    for (const h of hits) {
      near(h.point[1], 0.5)
      near(h.normal[1], sign)
    }
    const pair = s.pairs![0]
    ;[pair.a, pair.b] = [pair.b, pair.a]
  }
})
test('厚网格 T02 · 小球撞击固定板的上、下、左三个面，均沿入射方向返回', () => {
  for (const [x, y, z] of [
    [0, 1, 0],
    [0, -1, 0],
    [-1, 0, 0],
  ]) {
    const n = new V(x, y, z),
      p = x ? 1.75 : 1.45
    const a = ball(n.clone().multiplyScalar(p).toArray(), n.clone().multiplyScalar(-2).toArray())
    verify(scene(a), { 'at.impact1': 0.5, Jn1: 4, vx: 2 * x, vy: 2 * y, vz: 2 * z, omega: 0, loss: 0 })
  }
})
test('厚网格 T03 · 有限板棱与三面角的球面反射，碰撞半径指向真实棱角', () => {
  for (const [dx, dz] of [
    [0.15, 0],
    [0.09, 0.12],
  ]) {
    const x = 0.5 + dx,
      z = dz ? 0.5 + dz : 0
    const s = scene(ball([x, 1.4, z], [0, -2, 0]))
    const r = verify(s, {
      'at.impact1': 0.5,
      Jn1: 3.2,
      vx: (3.2 * dx) / 0.25,
      vy: 0.56,
      vz: (3.2 * dz) / 0.25,
      omega: 0,
      loss: 0,
    })
    const hit = r.frames.find((f) => f.phase === 1)!.spatialContacts![0]
    near(hit.point[0], 0.5)
    near(hit.point[1], 0.2)
    near(hit.point[2], dz ? 0.5 : 0)
  }
})
test('厚网格 T04 · 旋转载体上偏移的厚板与球相向运动，反作用和质量比一致', () => {
  const q = new Q().setFromUnitVectors(new V(0, 1, 0), new V(2, -1, 2).normalize())
  const n = new V(0, 1, 0).applyQuaternion(q),
    along = (x: number) => n.clone().multiplyScalar(x).toArray()
  const b = block('B', [0, 0, 0], along(1))
  b.mass = 3
  b.quaternion = q.toArray()
  const r = verify(scene(ball(along(2.25), along(-2)), { ...slab(), origin: [0, 0.3, 0] }, b), {
    'at.impact1': 0.5,
    Jn1: 4.5,
    omega: 0,
    omega2: 0,
    loss: 0,
  })
  const [A, B] = r.frames.at(-1)!.bodies
  near(new V(A.vx, A.vy, A.vz).dot(n), 2.5)
  near(new V(B.vx, B.vy, B.vz).dot(n), -0.5)
})
test('厚网格 T05 · 无探针方块和四面体在厚板上静置，接触点分别为底面和顶点', () => {
  const a = block('A', [0, 0.7, 0])
  const tetra: Body = {
    id: 'A',
    solid: 'polyhedron',
    mass: 1,
    principal: [0.4, 0.4, 0.4],
    center: [0, 0.2 + Math.sqrt(3), 0],
    angular: [0, 0, 0],
    linear: [0, 0, 0],
    quaternion: new Q().setFromUnitVectors(new V(1, 1, 1).normalize(), new V(0, -1, 0)).toArray(),
    vertices: [
      [1, 1, 1],
      [-1, -1, 1],
      [-1, 1, -1],
      [1, -1, -1],
    ],
    triangles: [
      [0, 1, 2],
      [0, 2, 3],
      [0, 1, 3],
      [1, 2, 3],
    ],
  }
  for (const obj of [a, tetra]) {
    const s = scene(obj, slab(2, 2))
    s.gravity = 10
    s.duration = 0.05
    const r = verify(s, { v: 0, omega: 0, N1: 10, gap1: 0, impacts: 0 })
    for (const f of r.frames) {
      assert.equal(f.spatialContacts!.length, obj === a ? 4 : 1)
      for (const c of f.spatialContacts!) near(c.point[1], 0.2)
    }
  }
})
test('厚网格 T06 · 凹板分片内部的隐藏侧壁不会重复计算跨缝压缩力', () => {
  const L: Surface = {
    ...slab(),
    vertices: [
      [-1, 0, -1],
      [1, 0, -1],
      [1, 0, 0],
      [0, 0, 0],
      [0, 0, 1],
      [-1, 0, 1],
      [-1, 0, 0],
    ],
    triangles: [
      [0, 1, 2],
      [0, 2, 3],
      [0, 3, 6],
      [6, 3, 4],
      [4, 5, 6],
    ],
  }
  const s = scene(ball([-0.5, 0.449, -0.014], [0, 0, 1]), L)
  s.gravity = 10
  s.duration = 0.028
  Object.assign(s.pairs![0], {
    restitution: 0,
    material: { law: 'linear', stiffness: 10000, damping: 0, maxCompression: 0.01 },
  })
  const r = verify(s, { N1: 10, compression1: 0.001, y: 0.449, z: 0.014, vz: 1, vy: 0, impacts: 0 })
  for (const f of r.frames) {
    assert.equal(f.spatialContacts!.length, 1)
    near(f.spatialContacts![0].point[1], 0.2)
    near(f.values.N1, 10)
  }
})
test('厚网格 T07 · 载体自转时，偏置探针接触厚板窄侧面的相对速度与法向导数', () => {
  const a = block('A', [1.35, 1, 0], [1, 0, 2])
  a.probes = [{ local: [-0.1, 0, 0], radius: 0.25 }]
  const b = block('B', [0, 1, 0], [0, 1, 0])
  b.angular = [0, 0, 3]
  const w = new Space(scene(a, slab(1, 1), b))
  const [c] = w.contacts(w.start)
  near(c.gap, 0)
  near(c.rb.distanceTo(new V(1, 0, 0)), 0)
  near(c.u.distanceTo(new V(1, -4, 2)), 0)
  near(c.nd.distanceTo(new V(0, 3, 0)), 0)
})
test('厚网格 T08 · 厚板外角的法向变化率与中心差分一致，内部点具有负间隙', () => {
  const h = slab(),
    p = vec([0.6, 0.25, 0.8]),
    v = vec([-1, 0.4, 0.2]),
    dt = 1e-6
  const at = (t: number) => surfaceDistance(h, p.clone().addScaledVector(v, t), v)
  const x = at(-dt),
    y = at(dt),
    m = at(0)
  near(m.gap, Math.hypot(0.1, 0.05, 0.3))
  near(m.n.dot(v), (y.gap - x.gap) / (2 * dt))
  near(m.nd.distanceTo(y.n.sub(x.n).multiplyScalar(0.5 / dt)), 0)
  near(surfaceDistance(h, vec([0, 0.1, 0]), v).gap, -0.1)
  assert.throws(() => solve(scene(ball([0, 0, 0]))), /重叠|穿透/)
})
test('厚网格 T09 · 静止厚板只可作第二端，厚度范围和双端载体检查仍生效', () => {
  const s = scene(ball([0, 1.2, 0]))
  const pair = s.pairs![0]
  pair.a = '底板'
  pair.b = 'A'
  assert.throws(() => solve(s), /载体|附着/)
  for (const d of [0, 1e-6, 101]) assert.throws(() => solve(scene(ball([0, 2, 0]), slab(1, 1, d))), /板厚/)
  const b = block('B', [0, 0, 0])
  const invalid = scene(ball([0, 1, 0]), slab(), b)
  invalid.surfaces![0].body = 'A'
  assert.throws(() => solve(invalid), /载体/)
})

test('厚网格 T10 · 两张不同厚度网格的孔口内壁不封住通道，进入实体区则按真实厚度反弹', () => {
  const rim = slab(2, 2, 0.6)
  rim.vertices!.push(...slab(0.5, 0.5).vertices!)
  rim.triangles = []
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    rim.triangles.push([i, j, j + 4], [i, j + 4, i + 4])
  }
  for (const x of [0, 1]) {
    const a = block('A', [x, 1.4, 0], [0, -1000, 0])
    const s = scene(a, rim)
    s.surfaces!.push({ ...slab(0.25, 0.25, 0.2), id: '板', body: 'A' })
    s.pairs![0].a = '板'
    s.duration = 0.003
    verify(
      s,
      x
        ? { 'at.impact1': 0.001, impacts: 1, y: 2.4, vy: 1000, Jn1: 2000, omega: 0, loss: 0 }
        : { impacts: 0, y: -1.6, vy: -1000, Jn1: 0, loss: 0 },
    )
  }
})
test('厚网格 T11 · 从 10 nm 间隙入射和从相切静止释放，分别核对线性接触的正弦和余弦解', () => {
  for (const gap of [1e-8, 0]) {
    const speed = gap ? 1 : 0
    const s = scene(ball([0, 0.45 + gap, 0], [0, -speed, 0]))
    s.gravity = gap ? 0 : 10
    s.duration = 0.005
    Object.assign(s.pairs![0], {
      restitution: 0,
      material: { law: 'linear', stiffness: 10000, damping: 0, maxCompression: 0.03 },
    })
    const theta = 100 * (s.duration - gap)
    const compression = gap ? Math.sin(theta) / 100 : 0.001 * (1 - Math.cos(theta))
    const vy = gap ? -Math.cos(theta) : -0.1 * Math.sin(theta)
    verify(s, { impacts: 0, y: 0.45 - compression, vy, compression1: compression, N1: 10000 * compression })
  }
})
