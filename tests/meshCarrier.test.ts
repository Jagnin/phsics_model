import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V, Quaternion as Q } from 'three'
import { solve } from '../src/core/solve'
import { Space } from '../src/core/spatialForces'
import { geometry3, geometryCCD, vec, type Phase3 } from '../src/core/spatialGeometry'
import type { Body, Scene, Surface, XYZ } from '../src/core/types'

const panel: Surface = {
  id: '台面',
  kind: 'mesh',
  body: 'B',
  origin: [0, 0, 0],
  vertices: [
    [-4, 0, -4],
    [4, 0, -4],
    [4, 0, 4],
    [-4, 0, 4],
  ],
  triangles: [
    [0, 1, 2],
    [2, 3, 0],
  ],
}
function ball(center: XYZ, linear: XYZ = [0, 0, 0]): Body {
  return { id: 'A', solid: 'sphere', mass: 1, center, linear, angular: [0, 0, 0], radius: 0.25 }
}
function box(center: XYZ = [0, 0, 0], linear: XYZ = [0, 0, 0]): Body {
  return { id: 'B', solid: 'box', mass: 1, center, linear, angular: [0, 0, 0], size: [1, 1, 1] }
}
function mobile(a: Body, b = box(), duration = 0.1, surface = panel): Scene {
  return {
    domain: 'spatial',
    title: '随动网格',
    question: '求末态',
    duration,
    gravity: 0,
    bodies: [{ ...a, id: 'A' }, b],
    surfaces: [surface],
    pairs: [{ a: 'A', b: surface.id, mu: 0, restitution: 1 }],
  }
}
function near(x: number, y: number, tol = 1e-7) {
  assert.ok(Math.abs(x - y) <= tol * Math.max(1, Math.abs(y)), x + ' ≠ ' + y)
}
function equal(v: V, p: XYZ) {
  near(v.distanceTo(vec(p)), 0)
}
function verify(s: Scene, expected: Record<string, number>) {
  const r = solve(s),
    metrics = Object.fromEntries(r.metrics.map((m) => [m.key, m.value]))
  for (const [name, value] of Object.entries(expected)) {
    assert.ok(Object.hasOwn(metrics, name), name)
    near(metrics[name], value)
  }
  for (const { values: m } of r.frames) near(m.energy + m.Q + m.loss - m.W, r.frames[0].values.energy, 2e-6)
  return r
}
// Trial motions have prescribed constant translation and angular velocity,
// independent of the trajectory integrator and momentum representation.
function trial(world: Space) {
  const spin = world.scene.bodies.map((b) => vec(b.angular))
  const at = (t: number): Phase3 => ({
    ...world.start,
    b: world.start.b.map((b, i) => ({
      ...b,
      p: b.p.clone().addScaledVector(b.v, t),
      q: new Q().setFromAxisAngle(spin[i].clone().normalize(), spin[i].length() * t).multiply(b.q),
    })),
  })
  return { at, spin, read: (t: number) => geometry3(world.sites[0], at(t), spin) }
}

test('随动网格 C01 · 平台越过静止球或方块，双端均分离仍定位到第一次接触', () => {
  for (const [a, r] of [
    [ball([0, 1.25, 0]), 0.25],
    [box([0, 1.5, 0]), 0.5],
  ] as const) {
    const s = mobile(a, box([0, 0, 0], [0, 2000, 0]), 0.002)
    const world = new Space(s),
      { at, spin } = trial(world)
    assert.equal(world.sites[0].j, 1)
    near(
      geometryCCD(world.sites[0], at(0), at(0.002), at, () => spin, 0.002)!,
      0.0005,
      1e-13,
    )
    verify(s, {
      'at.impact1': 0.0005,
      impacts: 1,
      y: 4 + r,
      y2: 1,
      vy: 2000,
      vy2: 0,
      omega: 0,
      omega2: 0,
      Jn1: 2000,
      loss: 0,
    })
  }
})
test('随动网格 C02 · 旋转载体局部原点与质心不同，核对接触点、表面速度及法向变化率', () => {
  const a: Body = { ...ball([3.25, 2.5, 0], [3, -2, 0]), angular: [0, 0, 4] }
  const b: Body = {
    ...box([4, 2, 0], [1, 5, 0]),
    quaternion: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
    angular: [0, 0, 2],
  }
  const w = new Space(mobile(a, b, 0.1, { ...panel, origin: [0, 0.5, 0] }))
  const [c] = w.contacts(w.start)
  equal(c.point, [3.5, 2.5, 0])
  equal(c.ra, [0.25, 0, 0])
  equal(c.rb, [-0.5, 0.5, 0])
  equal(c.n, [-1, 0, 0])
  equal(c.nd, [0, -2, 0])
  equal(c.u, [3, -5, 0])
  near(c.gap, 0)
  near(c.vn, -3)
})
test('随动网格 C03 · 球击偏心位置，载体获得与冲量臂一致的角速度', () => {
  // I_z=1/6, 1/m_eff = 1+1+0.5²/I_z = 7/2
  verify(mobile(ball([0.5, 1.25, 0], [0, -2, 0]), box(), 0.51), {
    'at.impact1': 0.5,
    Jn1: 8 / 7,
    vy: -6 / 7,
    vy2: -8 / 7,
    wz2: -24 / 7,
    omega: 0,
    loss: 0,
  })
})
test('随动网格 C04 · 受推平台带动物体持续加速，接触力成对出现', () => {
  for (const a of [ball([0, 0.25, 0]), box([0, 0.5, 0])]) {
    const r = verify(mobile(a, { ...box(), push: [0, 10, 0] }), {
      impacts: 0,
      N1: 5,
      vy: 0.5,
      vy2: 0.5,
      y2: 0.025,
      gap1: 0,
    })
    for (const f of r.frames) {
      near(f.bodies[0].ay, 5)
      near(f.bodies[1].ay, 5)
      near(f.values.y - f.values.y2, a.center![1])
    }
  }
})
test('随动网格 C05 · 载体绕 z 轴转动扫到静止球，首碰时刻和冲量由三角关系给出', () => {
  const b: Body = { ...box(), size: [2, 2, 2], angular: [0, 0, 1] }
  const t = Math.acos(0.25 / Math.SQRT2) - Math.PI / 4
  const arm = Math.sqrt(2 - 0.25 ** 2),
    J = (2 * arm) / (2 + arm ** 2 * 1.5)
  verify(mobile(ball([1, 1, 0]), b, 0.625), {
    'at.impact1': t,
    Jn1: J,
    vx: -J * Math.sin(t),
    vy: J * Math.cos(t),
    wz2: 1 - 1.5 * arm * J,
    loss: 0,
  })
})
test('随动网格 C06 · 转动台面扫到方块的一条棱，两端同时受冲量', () => {
  const b: Body = { ...box(), size: [2, 2, 2], angular: [0, 0, 1] }
  const s = mobile(box([1.5, 1.5, 0]), b, 0.48)
  const t = Math.atan(0.5),
    J = (2 * Math.sqrt(5)) / 9.8
  const r = verify(s, {
    'at.impact1': t,
    Jn1: J,
    vx: -J * Math.sin(t),
    vy: J * Math.cos(t),
    wz: 30 / 49,
    wz2: 1 - 1.5 * Math.sqrt(5) * J,
    loss: 0,
  })
  assert.equal(r.frames.find((f) => f.phase === 1)!.spatialContacts!.filter((c) => c.impulse).length, 2)
})
test('随动网格 C07 · 偏置球探针沿转动台面的有限边移动，差分验证曲率项和接触加速度', () => {
  const a: Body = {
    ...box([4.1, 0.2, -0.1], [1, 2, 3]),
    probes: [{ local: [0.05, 0, 0.1], radius: 0.25 }],
    angular: [1, 2, 3],
  }
  const b: Body = { ...box([0, 0, 0], [0.7, 0.8, 0.9]), angular: [0.1, 0.25, -0.4] }
  const { read } = trial(new Space(mobile(a, b))),
    h = 1e-6
  const x = read(-h),
    y = read(h),
    m = read(0)
  near(m.gap, 0)
  near(m.vn, (y.gap - x.gap) / (2 * h))
  near(m.nd.distanceTo(y.n.sub(x.n).multiplyScalar(0.5 / h)), 0)
  near(m.bias.distanceTo(y.u.sub(x.u).multiplyScalar(0.5 / h)), 0)
  near(m.nd.dot(m.u) + m.n.dot(m.bias), (y.vn - x.vn) / (2 * h))
})
test('随动网格 C08 · 一张移动折面同时承受两个正交冲量，对称反力矩抵消', () => {
  const corner: Surface = {
    ...panel,
    vertices: [
      [0, 0, -4],
      [4, 0, -4],
      [4, 0, 4],
      [0, 0, 4],
      [0, 4, -4],
      [0, 4, 4],
    ],
    triangles: [
      [0, 1, 2],
      [2, 3, 0],
      [0, 3, 5],
      [5, 4, 0],
    ],
  }
  verify(mobile(ball([1.25, 1.25, 0], [-2, -2, 0]), box(), 1, corner), {
    'at.impact1': 0.5,
    impacts: 1,
    Jn1: 4,
    v: 0,
    vx2: -2,
    vy2: -2,
    omega: 0,
    omega2: 0,
    loss: 0,
  })
})
test('随动网格 C09 · 弹性压缩回弹，半周期内的两体速度按约化质量计算', () => {
  const s = mobile(ball([0, 0.249, 0]), box(), 0.02)
  Object.assign(s.pairs![0], {
    restitution: 0,
    material: { law: 'linear', stiffness: 10000, damping: 0, maxCompression: 0.02 },
  })
  const v = (0.001 * Math.sqrt(2 * 10000)) / 2
  const r = verify(s, { impacts: 0, vy: v, vy2: -v, loss: 0 })
  const [p] = r.frames[0].spatialContacts!
  equal(vec(p.point), [0, -0.0005, 0])
})
test('随动网格 C10 · 拒绝无效载体、载体自接触和非网格的载体字段', () => {
  const bad = (patch: Partial<Surface>) => () =>
    solve(mobile(ball([0, 1, 0]), box(), 1, { ...panel, ...patch }))
  assert.throws(bad({ body: 'C' }), /未找到刚体/)
  assert.throws(bad({ body: 'A' }), /自身载体/)
  assert.throws(bad({ kind: 'plane' }), /仅三角网格/)
})

test('随动网格 C11 · 台面局部抬高，切向冲量同时改变两侧平动和自转', () => {
  const s = mobile(ball([-0.5, 1.75, 0], [1, -2, 0]), box(), 0.55, { ...panel, origin: [0, 0.5, 0] })
  s.pairs![0].mu = 0.2
  // The contact tangential inverse mass is 1+5/2+1+3/2 = 6.
  verify(s, {
    'at.impact1': 0.5,
    Jn1: 2,
    Jt1: 1 / 6,
    vx: 5 / 6,
    vx2: 1 / 6,
    vy: 0,
    vy2: -2,
    wz: -5 / 3,
    wz2: -0.5,
    loss: 1 / 12,
  })
})
test('随动网格 C12 · 转动面片在同一步内穿过微小球，起止均分离', () => {
  const a: Body = { ...ball([3 * Math.cos(0.02), 3 * Math.sin(0.02), 0]), radius: 0.002 }
  const b: Body = { ...box(), angular: [0, 0, 4] }
  const w = new Space(mobile(a, b)),
    { at, spin, read } = trial(w)
  assert.ok(read(0).gap > 0 && read(0.01).gap > 0)
  near(
    geometryCCD(w.sites[0], at(0), at(0.01), at, () => spin, 0.01)!,
    (0.02 - Math.asin(0.002 / 3)) / 4,
    1e-13,
  )
})
