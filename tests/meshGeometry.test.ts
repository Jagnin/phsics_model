import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V, Quaternion as Q } from 'three'
import { solve } from '../src/core/solve'
import { Space } from '../src/core/spatialForces'
import { surfaceDistance, initial, geometryCCD, vec, type Phase3 } from '../src/core/spatialGeometry'
import { convexShape, staticMesh } from '../src/core/meshShape'
import { pose, sat } from '../src/core/meshSat'
import type { Scene, Body, Surface, XYZ } from '../src/core/types'

function near(actual: number, expected: number, tolerance = 1e-7) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)),
    actual + ' ≠ ' + expected,
  )
}
function nearV(v: V, x: XYZ, tolerance?: number) {
  near(v.distanceTo(vec(x)), 0, tolerance)
}
function ball(center: XYZ = [0, 0.25, 0], linear: XYZ = [0, 0, 0]): Body {
  return { id: 'A', solid: 'sphere', mass: 1, center, linear, angular: [0, 0, 0], radius: 0.25 }
}
function box(center: XYZ = [0, 0.5, 0], linear: XYZ = [0, 0, 0]): Body {
  return { id: 'A', solid: 'box', mass: 1, center, linear, angular: [0, 0, 0], size: [1, 1, 1] }
}
function poly(center?: XYZ, linear?: XYZ): Body {
  const b = box(center, linear)
  delete b.size
  return {
    ...b,
    solid: 'polyhedron',
    principal: [1 / 6, 1 / 6, 1 / 6],
    vertices: [
      [-0.5, -0.5, -0.5],
      [0.5, -0.5, -0.5],
      [0.5, 0.5, -0.5],
      [-0.5, 0.5, -0.5],
      [-0.5, -0.5, 0.5],
      [0.5, -0.5, 0.5],
      [0.5, 0.5, 0.5],
      [-0.5, 0.5, 0.5],
    ],
    triangles: [
      [0, 1, 2, 3],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [3, 2, 6, 7],
      [0, 3, 7, 4],
      [1, 2, 6, 5],
    ].flatMap(
      ([a, b, c, d]) =>
        [
          [a, b, c],
          [a, c, d],
        ] as XYZ[],
    ),
  }
}
const floor: Surface = {
  id: 'ground',
  kind: 'mesh',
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
const corner: Surface = {
  ...floor,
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
const L: Surface = {
  ...floor,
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
function scene(a: Body, b: Surface | Body = floor, duration = 0.1, gravity = 0): Scene {
  const fixed = 'origin' in b
  return {
    domain: 'spatial',
    title: '接触实验',
    question: '求末态',
    duration,
    gravity,
    bodies: fixed ? [a] : [a, { ...b, id: 'B' }],
    surfaces: fixed ? [b] : [],
    pairs: [{ a: 'A', b: fixed ? b.id : 'B', mu: 0, restitution: 1 }],
  }
}
function check(s: Scene, expected: Record<string, number>, tolerance = 2e-7) {
  const old = structuredClone(s)
  const r = solve(s),
    m = Object.fromEntries(r.metrics.map((m) => [m.key, m.value]))
  assert.deepEqual(s, old)
  for (const [k, v] of Object.entries(expected)) {
    assert.ok(Object.hasOwn(m, k), k)
    near(m[k], v, tolerance)
  }
  for (const { values: v } of r.frames) {
    near(v.energy + v.Q + v.loss - v.W, r.frames[0].values.energy, 2e-6)
    assert.ok(v.gap1 >= -1e-6)
  }
  return r
}
function touching(s: Scene) {
  const w = new Space(s)
  return w.contacts(w.start).filter((c) => c.gap <= 2e-8)
}
function sweep(s: Scene, dt: number) {
  const w = new Space(s),
    z = w.start
  function at(t: number): Phase3 {
    return { ...z, b: z.b.map((b) => ({ ...b, p: b.p.clone().addScaledVector(b.v, t) })) }
  }
  return geometryCCD(w.sites[0], z, at(dt), at, (z) => w.spin(z), dt)
}

test('网格 G01 · 正反两面从相反方向穿过，碰撞时刻独立于面片绕向', () => {
  for (const sign of [1, -1]) {
    const s = scene(
      ball([0, sign * 1.5, 0], [0, -sign * 1000, 0]),
      {
        ...floor,
        triangles: [
          [2, 1, 0],
          [2, 3, 0],
        ],
      },
      0.004,
    )
    near(sweep(s, 0.004)!, 1.25e-3, 1e-13)
    check(s, { 'at.impact1': 0.00125, impacts: 1, vy: sign * 1000, y: sign * 3, loss: 0, Jn1: 2000 })
  }
})
test('网格 G02 · 经过共面对角线持续承压，全程只计一次弹性力', () => {
  const s = scene(ball([0, 0.249, 0], [2, 0, 0]), floor, 1, 10)
  Object.assign(s.pairs![0], {
    restitution: 0,
    material: { law: 'linear', stiffness: 10000, damping: 0, maxCompression: 0.02 },
  })
  const w = new Space(s)
  for (const x of [-2, -0.0001, 0, 0.0001, 2]) {
    w.start.b[0].p.x = x
    const d = w.evaluate(w.start)
    assert.equal(d.support.length, 1)
    const l = d.support[0]
    near(l.normal, 10)
    nearV(l.c.point, [x, 0, 0])
    nearV(d.a[0], [0, 0, 0])
    near(l.c.gap, -0.001)
    assert.equal(l.site, 0)
  }
})
test('网格 G03 · 距离梯度及其导数在有限边和顶点附近分别与差分一致', () => {
  const v = new V(2, -1, -3)
  for (const p of [new V(4.3, 0.4, 1), new V(4.3, 0.4, 4.5)]) {
    const h = 1e-6
    const read = (t: number) => surfaceDistance(floor, p.clone().addScaledVector(v, t), v)
    const a = read(-h),
      b = read(h),
      m = read(0)
    near(m.gap, p.z > 4 ? Math.sqrt(0.5) : 0.5)
    near(m.n.dot(v), (b.gap - a.gap) / (2 * h))
    near(m.nd.distanceTo(b.n.sub(a.n).multiplyScalar(0.5 / h)), 0)
  }
})
test('网格 G04 · 一张折面中两个垂足同时承受冲量，顺序互换仍原路返回', () => {
  for (const triangles of [corner.triangles, corner.triangles!.slice().reverse()]) {
    const r = check(scene(ball([1.25, 1.25, 0], [-2, -2, 0]), { ...corner, triangles }, 1), {
      'at.impact1': 0.5,
      impacts: 1,
      vx: 2,
      vy: 2,
      x: 1.25,
      y: 1.25,
      Jn1: 8,
      loss: 0,
    })
    const hits = r.frames.find((f) => f.phase === 1)!.spatialContacts!.filter((c) => c.impulse)
    assert.equal(hits.length, 2)
    near(vec(hits[0].normal).dot(vec(hits[1].normal)), 0)
    hits.forEach((hit) => near(vec(hit.impulse).length(), 4))
  }
})
test('网格 G05 · 凹形开口留空，球可穿过轮廓的凸包', () => {
  const s = scene(ball([0.5, 1, 0.5], [0, -10, 0]), L, 0.2)
  assert.equal(sweep(s, 0.2), undefined)
  check(s, { impacts: 0, y: -1, vy: -10, gap1: Math.sqrt(1.25) - 0.25 })
})
test('网格 G06 · 球以高速擦过边缘后沿平面运动，无伪冲量', () => {
  const s = scene(ball([-5, 0.25, 0], [1000, 0, 0]), floor, 0.009)
  assert.equal(sweep(s, 0.009), undefined)
  check(s, { impacts: 0, vy: 0, y: 0.25, vx: 1000 })
})
test('网格 G07 · 瞬间掠入网格边管，反射法线由最近棱边决定', () => {
  const s = scene(ball([4.15, 1.2, 0], [0, -100, 0]), floor, 0.015)
  near(sweep(s, 0.015)!, 0.01, 1e-13)
  // 入射速度在 (0.6,0.8,0) 方向上的分量为 −80 m/s
  check(s, { 'at.impact1': 0.01, impacts: 1, vx: 96, vy: 28, omega: 0, loss: 0 })
})
test('网格 G08 · 两个独立面片取最早到达者，远面列在前面也不漏检', () => {
  const layer: Surface = {
    ...floor,
    vertices: [...floor.vertices!, ...floor.vertices!.map(([x, , z]): XYZ => [x, 1, z])],
    triangles: [...floor.triangles!, [4, 5, 6], [6, 7, 4]],
  }
  const s = scene(ball([0, 2, 0], [0, -1000, 0]), layer, 0.004)
  near(sweep(s, 0.004)!, 0.00075, 1e-13)
  check(s, { 'at.impact1': 0.00075, impacts: 1, y: 4.5, vy: 1000 })
})
test('网格 G09 · 局部偏心球探针的接触点随姿态变换，有限半径保留真实臂长', () => {
  const b: Body = {
    ...box([2, 0.8, 0]),
    probes: [{ local: [-0.6, 0, 0], radius: 0.2 }],
    quaternion: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
    angular: [0, 0, 5],
  }
  const [c] = touching(scene(b))
  nearV(c.ra, [0, -0.8, 0])
  nearV(c.point, [2, 0, 0])
  nearV(c.u, [4, 0, 0])
})

test('多面体 G10 · 高速方块与凸壳组合对撞，四点承载且质心速度互换', () => {
  for (const a of [box, poly])
    for (const b of [box, poly]) {
      const s = scene(a([-2, 0, 0], [1000, 0, 0]), b([2, 0, 0]), 0.008)
      near(sweep(s, 0.008)!, 0.003, 1e-13)
      const r = check(s, {
        'at.impact1': 0.003,
        impacts: 1,
        x: 1,
        x2: 7,
        vx: 0,
        vx2: 1000,
        omega: 0,
        omega2: 0,
        Jn1: 1000,
        loss: 0,
      })
      const hits = r.frames.find((f) => f.phase === 1)!.spatialContacts!.filter((c) => c.impulse)
      assert.equal(hits.length, 4)
      hits.forEach((hit) => near(vec(hit.impulse).length(), 250))
    }
})
test('多面体 G11 · 两个窄矩形交叉，任一顶点都不在对面内，仍应得到四个交点', () => {
  const a: Body = { ...box(), size: [4, 0.5, 0.5] }
  const b: Body = { ...box([0, 0, 0]), size: [0.5, 0.5, 4] }
  const contacts = touching(scene(a, b))
  assert.equal(contacts.length, 4)
  for (const { point: p } of contacts) nearV(new V(Math.abs(p.x), p.y, Math.abs(p.z)), [0.25, 0.25, 0.25])
  check(scene({ ...a, center: [0, 1.5, 0], linear: [0, -2, 0] }, b, 1), {
    'at.impact1': 0.5,
    vy: 0,
    vy2: -2,
    omega: 0,
    omega2: 0,
  })
})
test('多面体 G12 · 长条各绕长轴转 45°，只在两条异面棱的共同垂线端接触', () => {
  const z = Math.sin(Math.PI / 8),
    c = Math.cos(Math.PI / 8)
  const a: Body = { ...box([0, Math.SQRT1_2, 0]), size: [4, 0.5, 0.5], quaternion: [z, 0, 0, c] }
  const b: Body = { ...box([0, 0, 0]), size: [0.5, 0.5, 4], quaternion: [0, 0, z, c] }
  const contacts = touching(scene(a, b))
  assert.equal(contacts.length, 1)
  nearV(contacts[0].n, [0, 1, 0])
  nearV(contacts[0].point, [0, Math.sqrt(0.125), 0])
  check(scene({ ...a, center: [0, 1 + Math.SQRT1_2, 0], linear: [0, -2, 0] }, b, 1), {
    'at.impact1': 0.5,
    vy: 0,
    vy2: -2,
    omega: 0,
    omega2: 0,
  })
})
test('多面体 G13 · 方块和凸体各在整平面与三角网格上静置，法向合力和静力矩平衡', () => {
  const plane: Surface = { id: 'ground', kind: 'plane', axis: [0, 1, 0], origin: [0, 0, 0] }
  for (const a of [box(), poly()])
    for (const b of [floor, plane]) {
      const r = check(scene(a, b, 0.1, 10), { N1: 10, y: 0.5, omega: 0, v: 0, impacts: 0 })
      for (const frame of r.frames) {
        const loads = frame.spatialContacts!
        assert.equal(loads.length, 4)
        loads.forEach((c) => nearV(vec(c.force), [0, 2.5, 0]))
      }
    }
})
test('多面体 G14 · 球碰多面体，交换输入顺序后冲量反向而解不变', () => {
  const a = ball([0, 1.5, 0], [0, -4, 0]),
    b = poly()
  check(scene(a, b, 0.2), { 'at.impact1': 0.0625, vy: 0, vy2: -4, omega: 0, omega2: 0, Jn1: 4 })
  check(scene(b, a, 0.2), { 'at.impact1': 0.0625, vy: -4, vy2: 0, omega: 0, omega2: 0, Jn1: 4 })
})
test('多面体 G15 · 球从局部体对角线接触旋转凸壳的角点', () => {
  const q = new Q().setFromAxisAngle(vec([1, 2, 3]).normalize(), 0.8)
  const n = vec([1, 1, 1]).normalize().applyQuaternion(q)
  const corner = vec([0.5, 0.5, 0.5]).applyQuaternion(q)
  const a = ball(corner.clone().addScaledVector(n, 0.25).toArray())
  const b: Body = { ...poly([0, 0, 0]), quaternion: q.toArray() }
  for (const [i, s] of [scene(a, b), scene(b, a)].entries()) {
    const [c] = touching(s)
    near(c.point.distanceTo(corner), 0)
    near(c.n.dot(n), i === 0 ? 1 : -1)
  }
})
test('多面体 G16 · 规则四面体一个顶点正对开面网格，转动冲量为零', () => {
  const q = new Q().setFromUnitVectors(vec([1, 1, 1]).normalize(), vec([0, -1, 0]))
  const a: Body = {
    ...poly([0, 1 + Math.sqrt(3), 0], [0, -2, 0]),
    quaternion: q.toArray(),
    vertices: [
      [1, 1, 1],
      [-1, -1, 1],
      [-1, 1, -1],
      [1, -1, -1],
    ],
    triangles: [
      [0, 1, 2],
      [0, 1, 3],
      [0, 2, 3],
      [1, 2, 3],
    ],
    principal: [0.4, 0.4, 0.4],
  }
  check(scene(a, floor, 1), { 'at.impact1': 0.5, vy: 2, y: 1 + Math.sqrt(3), omega: 0, Jn1: 4 })
})
test('多面体 G17 · 凹形网格上承重的外缘与真正接触范围一致，内部网格线不承重', () => {
  const s = scene(poly(), L, 0.2, 10)
  const contacts = touching(s)
  assert.equal(contacts.length, 5)
  for (const { point: p } of contacts) {
    assert.ok(p.x <= 1e-9 || p.z <= 1e-9)
    near(Math.max(Math.abs(p.x), Math.abs(p.z)), 0.5)
  }
  check(s, { N1: 10, y: 0.5, omega: 0, v: 0, impacts: 0 })
})
test('多面体 G18 · 底面紧贴网格时前侧新闭合，另一法向冲量不能漏算', () => {
  const s = scene(box([1.5, 0.5, 0], [-5, 0, 0]), corner, 0.4, 10)
  near(sweep(s, 0.4)!, 0.2, 1e-13)
  check(s, { 'at.impact1': 0.2, impacts: 1, x: 1.5, y: 0.5, vx: 5, vy: 0, omega: 0, loss: 0 })
})
test('多面体 G19 · 双层方块持续承压，底面承担两块重力', () => {
  const s = scene({ ...poly([0, 1.5, 0]), mass: 2 }, box(), 0.1, 10)
  s.surfaces = [floor]
  s.pairs!.push({ a: 'B', b: floor.id, mu: 0, restitution: 0 })
  check(s, { N1: 20, N2: 30, y: 1.5, y2: 0.5, omega: 0, omega2: 0, v: 0, v2: 0 })
})
test('多面体 G20 · 高速穿越有限双面三角面，首碰位于步长内', () => {
  const s = scene(poly([0, -1.5, 0], [0, 2000, 0]), floor, 0.002)
  near(sweep(s, 0.002)!, 0.0005, 1e-13)
  check(s, { 'at.impact1': 0.0005, impacts: 1, y: -3.5, vy: -2000, omega: 0 })
})

test('几何 G21 · 任意姿态长方体间隙与全 15 轴投影半径独立核对', () => {
  let seed = 8273737
  function rnd() {
    seed = (1664525 * seed + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  const r = () => 2 * rnd() - 1
  function posed() {
    const q = new Q().setFromAxisAngle(new V(r(), r(), r()).normalize(), r() * Math.PI)
    const p = new V(r(), r(), r()),
      size: XYZ = [0.1 + rnd(), 0.1 + rnd(), 0.1 + rnd()]
    const body: Body = { ...box(p.toArray()), size, quaternion: q.toArray() }
    const axes = [0, 1, 2].map((i) => new V().setComponent(i, 1).applyQuaternion(q))
    const extent = (n: V) => axes.reduce((x, a, i) => x + (Math.abs(n.dot(a)) * size[i]) / 2, 0)
    return { p, axes, extent, s: pose(convexShape(body), initial(body)) }
  }
  for (let i = 0; i < 240; i++) {
    const a = posed(),
      b = posed()
    const axes = [
      ...a.axes,
      ...b.axes,
      ...a.axes.flatMap((x) => b.axes.map((y) => x.clone().cross(y).normalize())),
    ]
    const d = a.p.clone().sub(b.p)
    const expected = Math.max(...axes.map((n) => Math.abs(n.dot(d)) - a.extent(n) - b.extent(n)))
    near(sat(a.s, b.s).gap, expected, 1e-10)
    near(sat(b.s, a.s).gap, expected, 1e-10)
  }
})
test('几何 G22 · 同坐标接缝焊接，缺口与开面保留', () => {
  const face: Surface = {
    ...floor,
    vertices: [...floor.vertices!, [4, 0, 4], [-4, 0, -4]],
    triangles: [
      [0, 1, 2],
      [4, 3, 5],
    ],
  }
  assert.equal(staticMesh(face).parts.length, 1)
  assert.equal(staticMesh(L).parts.length, L.triangles!.length)
  const contacts = touching(scene(ball(), face))
  assert.equal(contacts.length, 1)
  nearV(contacts[0].n, [0, 1, 0])
})
test('几何 G23 · 多面体拒绝开口、凹陷、重复面、外置质心和缺失主惯量', () => {
  const b = poly()
  const bad = (patch: Partial<Body>) => () => solve(scene({ ...b, ...patch }))
  assert.throws(bad({ principal: undefined }), /主惯量/)
  assert.throws(bad({ triangles: b.triangles!.slice(0, -1) }), /开口/)
  assert.throws(bad({ vertices: b.vertices!.map((p, i) => (i === 7 ? [-0.2, 0.2, 0.2] : p)) }), /凸体/)
  assert.throws(bad({ triangles: [...b.triangles!, [2, 1, 0]] }), /重复/)
  assert.throws(bad({ vertices: b.vertices!.map(([x, y, z]) => [x + 2, y, z]) }), /质心/)
})
test('几何 G24 · 静态网格拒绝退化面、非法索引、轴向以及零半径探针', () => {
  const bad = (patch: Partial<Surface>) => () => solve(scene(ball(), { ...floor, ...patch }))
  assert.throws(bad({ triangles: [[0, 0, 1]] }), /共线|重合/)
  assert.throws(bad({ triangles: [[0, 1, -1]] }), /序号|非负/)
  assert.throws(bad({ triangles: [[0, 1, 1.2]] }), /序号/)
  assert.throws(bad({ axis: [1, 0, 0] }), /移除/)
  assert.throws(() => solve(scene({ ...box(), probes: [{ local: [0, 0, 0], radius: 0 }] })), /探针/)
})

test('多面体 G25 · 力矩使方块绕底棱倾转，支撑点不漂移且外力矩功等于机械能增量', () => {
  const r = check(scene({ ...box(), moment: [0, 0, 6] }, floor, 0.5, 10), { impacts: 0, vx: 0, loss: 0 })
  for (const { values: m } of r.frames) {
    const theta = 2 * Math.atan2(m.qz, m.qw)
    near(m.y, 0.5 * (Math.sin(theta) + Math.cos(theta)))
    near(m.W, 6 * theta)
    near(m.vy, 0.5 * (Math.cos(theta) - Math.sin(theta)) * m.wz)
  }
  assert.ok(r.frames.at(-1)!.values.qz > 0.1)
})
test('多面体 G26 · 滑过有限台边后承压点停留在台边，面法线随方块转动', () => {
  const r = check(scene(box([3, 0.5, 0], [2, 0, 0]), floor, 0.8, 10), { impacts: 0, loss: 0 })
  const f = r.frames.at(-1)!,
    m = f.values,
    theta = 2 * Math.atan2(m.qz, m.qw)
  assert.ok(theta < 0 && m.x > 4.5 && m.y < 0.5)
  near((4 - m.x) * Math.sin(theta) + m.y * Math.cos(theta), 0.5)
  assert.equal(f.spatialContacts!.length, 2)
  for (const c of f.spatialContacts!) near(c.point[0], 4)
})
test('网格 G27 · 2048 个三角形中检测高速球到达局部凸台的时刻', () => {
  const vertices: XYZ[] = [],
    triangles: XYZ[] = []
  for (let i = 0; i <= 32; i++)
    for (let j = 0; j <= 32; j++) {
      const k = vertices.length,
        x = i - 16,
        z = j - 16
      vertices.push([x, Math.max(Math.abs(x), Math.abs(z)) <= 1 ? 0 : -1 - 0.01 * Math.sin(i + j), z])
      if (i < 32 && j < 32) triangles.push([k, k + 1, k + 34], [k, k + 34, k + 33])
    }
  const s = scene(ball([0.1, 1.25, 0.1], [0, -2000, 0]), { ...floor, vertices, triangles }, 0.002)
  near(sweep(s, 0.002)!, 0.0005, 1e-13)
  check(s, { 'at.impact1': 0.0005, impacts: 1, vy: 2000, y: 3.25 })
})
test('网格 G28 · 压缩球匀速跨缝，压缩量、支持力和轨迹连续', () => {
  const s = scene(ball([-0.08, 0.249, 0], [2, 0, 0]), floor, 0.08, 10)
  Object.assign(s.pairs![0], {
    restitution: 0,
    material: { law: 'linear', stiffness: 10000, damping: 0, maxCompression: 0.02 },
  })
  for (const f of solve(s).frames) {
    near(f.values.x, -0.08 + 2 * f.t)
    near(f.values.y, 0.249)
    near(f.values.compression1, 0.001)
    near(f.values.N1, 10)
    assert.equal(f.spatialContacts!.length, 1)
  }
})
