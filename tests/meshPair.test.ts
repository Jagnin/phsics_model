import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 as V } from 'three'
import { solve } from '../src/core/solve'
import type { Body, Scene, Surface, XYZ } from '../src/core/types'

type Shape = Required<Pick<Surface, 'vertices' | 'triangles'>>
function rectangle(x = 0.5, z = 0.5): Shape {
  return {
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
// Ring made from four strips, with a true square opening of side 2*inner.
function ring(inner: number, outer: number): Shape {
  const vertices = [...rectangle(outer, outer).vertices, ...rectangle(inner, inner).vertices]
  const triangles: XYZ[] = []
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    triangles.push([i, j, i + 4], [j, i + 4, j + 4])
  }
  return { vertices, triangles }
}
// Welded central square plus four arms. Both the ring and this cross
// are connected but non-convex in their own material planes.
function cross(half: number, extent: number): Shape {
  const vertices: XYZ[] = [],
    triangles: XYZ[] = []
  for (const [x0, x1, z0, z1] of [
    [-half, half, -half, half],
    [-extent, -half, -half, half],
    [half, extent, -half, half],
    [-half, half, -extent, -half],
    [-half, half, half, extent],
  ]) {
    const i = vertices.length
    vertices.push([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1])
    triangles.push([i, i + 1, i + 2], [i, i + 2, i + 3])
  }
  return { vertices, triangles }
}
function carrier(id: string, center: XYZ, linear: XYZ = [0, 0, 0], mass = 1): Body {
  // Deliberately much smaller than the contact mesh. The inertia is
  // specified independently to check impulses about the carrier COM.
  return {
    id,
    solid: 'box',
    mass,
    center,
    linear,
    size: [0.1, 0.1, 0.1],
    angular: [0, 0, 0],
    principal: [mass / 6, mass / 6, mass / 6],
  }
}
function plate(shape: Shape = rectangle(), thickness = 0.2): Surface {
  return { id: '板', kind: 'mesh', body: 'A', origin: [0, 0, 0], thickness, ...shape }
}
function target(shape: Shape = rectangle(4, 4)): Surface {
  return { id: '台', kind: 'mesh', origin: [0, 0, 0], ...shape }
}
function make(a: Body, b?: Body, duration = 1, first = plate(), second = target()): Scene {
  return {
    domain: 'spatial',
    title: '双网格接触',
    question: '求末态、冲量和支持力',
    duration,
    gravity: 0,
    bodies: b ? [a, b] : [a],
    surfaces: [first, b ? { ...second, body: b.id } : second],
    pairs: [{ a: first.id, b: second.id, mu: 0, restitution: 1 }],
  }
}
function near(x: number, y: number, e = 2e-7) {
  assert.ok(Math.abs(x - y) <= e * Math.max(1, Math.abs(y)), x + ' ≠ ' + y)
}
function verify(s: Scene, expected: Record<string, number>) {
  const old = structuredClone(s)
  const r = solve(s),
    m = Object.fromEntries(r.metrics.map((m) => [m.key, m.value]))
  assert.deepEqual(s, old)
  for (const [k, v] of Object.entries(expected)) {
    assert.ok(Object.hasOwn(m, k), k)
    near(m[k], v)
  }
  const energy = (r.stages![0].before ?? r.frames[0]).values.energy
  for (const { values: v } of r.frames) {
    near(v.energy + v.loss + v.Q - v.W, energy, 2e-6)
    for (const i of s.pairs!.keys()) assert.ok(v['gap' + (i + 1)] >= -2e-6)
  }
  return r
}
const drop = () => carrier('A', [0, 1.1, 0], [0, -2, 0])
test('双网格 P01 · 板厚沿法向对称分配，正反安装和混合绕序的首碰时间相同', () => {
  for (const sign of [-1, 1]) {
    const a = carrier('A', [0, 1.1 * sign, 0], [0, -2 * sign, 0])
    const first = plate()
    first.triangles = [
      [0, 1, 2],
      [0, 3, 2],
    ]
    const r = verify(make(a, undefined, 1, first), {
      'at.impact1': 0.5,
      impacts: 1,
      Jn1: 4,
      y: 1.1 * sign,
      vy: 2 * sign,
      omega: 0,
      loss: 0,
    })
    const hits = r.frames.find((f) => f.phase === 1)!.spatialContacts!.filter((c) => c.impulse)
    assert.equal(hits.length, 4)
    for (const h of hits) {
      near(h.normal[1], sign)
      near(h.point[1], 0)
      near(Math.abs(h.point[0]), 0.5)
      near(Math.abs(h.point[2]), 0.5)
    }
  }
})
test('双网格 P02 · 两面高速相向穿越，厚度下限仍在步内找到第一次闭合', () => {
  const d = 1e-5
  const a = carrier('A', [0, 1 + d / 2, 0], [0, -1000, 0])
  const b = carrier('B', [0, 0, 0], [0, 1000, 0])
  const r = verify(make(a, b, 0.0015, plate(rectangle(), d)), {
    impacts: 1,
    Jn1: 2000,
    y: 1.5 + d / 2,
    y2: -0.5,
    vy: 1000,
    vy2: -1000,
    omega: 0,
    omega2: 0,
    loss: 0,
  })
  near(r.frames.find((f) => f.phase === 1)!.t, 0.0005, 1e-12)
})
test('双网格 P03 · 载体有任意姿态与双侧偏移，非完全弹性正碰满足动量和恢复定律', () => {
  const n = new V(2, 3, -6).normalize(),
    along = (s: number) => n.clone().multiplyScalar(s).toArray()
  const q = new Quaternion().setFromUnitVectors(new V(0, 1, 0), n).toArray()
  const a = carrier('A', along(2.6), along(-3)),
    b = carrier('B', along(0), along(1), 3)
  a.quaternion = q
  b.quaternion = q
  const s = make(a, b, 0.6, { ...plate(), origin: [0, -0.3, 0] }, { ...target(), origin: [0, 0.2, 0] })
  s.pairs![0].restitution = 0.5
  // Effective mass 3/4, closing speed 4, restitution 1/2.
  const r = verify(s, { 'at.impact1': 0.5, Jn1: 4.5, loss: 4.5, omega: 0, omega2: 0 })
  const [A, B] = r.frames.at(-1)!.bodies
  near(new V(A.vx, A.vy, A.vz).distanceTo(n.clone().multiplyScalar(1.5)), 0)
  near(new V(B.vx, B.vy, B.vz).distanceTo(n.clone().multiplyScalar(-0.5)), 0)
  near(new V(A.x, A.y, A.z).dot(n), 1.25)
  near(new V(B.x, B.y, B.z).dot(n), 0.45)
})
test('双网格 P04 · 板的窄侧面撞竖墙，接触区域贯穿板厚', () => {
  const wall = rectangle(2, 2)
  wall.vertices = wall.vertices.map(([x, , z]) => [0, x, z])
  const a = carrier('A', [1.5, 0, 0], [-2, 0, 0])
  const r = verify(make(a, undefined, 1, plate(), target(wall)), {
    'at.impact1': 0.5,
    Jn1: 4,
    x: 1.5,
    vx: 2,
    omega: 0,
  })
  const hits = r.frames.find((f) => f.phase === 1)!.spatialContacts!.filter((c) => c.impulse)
  assert.equal(hits.length, 4)
  for (const hit of hits) {
    near(hit.point[0], 0)
    near(Math.abs(hit.point[1]), 0.1)
    near(Math.abs(hit.point[2]), 0.5)
  }
})
test('双网格 P05 · 两张凹网格的实际交集分成四块，合力矩抵消且冲量落在实体上', () => {
  const r = verify(make(drop(), carrier('B', [0, 0, 0]), 1, plate(ring(0.5, 1)), target(cross(0.25, 1.5))), {
    'at.impact1': 0.5,
    impacts: 1,
    Jn1: 2,
    vy: 0,
    vy2: -2,
    omega: 0,
    omega2: 0,
    loss: 0,
  })
  const hits = r.frames.find((f) => f.phase === 1)!.spatialContacts!.filter((c) => c.impulse)
  const regions = new Set<string>()
  for (const h of hits) {
    const [x, y, z] = h.point,
      u = Math.abs(x),
      v = Math.abs(z),
      r = Math.max(u, v)
    near(y, 0)
    assert.ok(r <= 1 + 1e-8 && r >= 0.5 - 1e-8 && Math.min(u, v) <= 0.25 + 1e-8)
    regions.add(u > v ? 'x' + Math.sign(x) : 'z' + Math.sign(z))
  }
  assert.equal(regions.size, 4)
})
test('双网格 P06 · 十字板穿过方环孔，两侧互换时凸包重叠也不能误碰', () => {
  for (const [a, b] of [
    [ring(1, 1.5), cross(0.2, 0.9)],
    [cross(0.2, 0.9), ring(1, 1.5)],
  ]) {
    const A = carrier('A', [0, 1, 0], [0, -1000, 0])
    verify(make(A, undefined, 0.002, plate(a), target(b)), {
      impacts: 0,
      Jn1: 0,
      vy: -1000,
      y: -1,
      omega: 0,
      loss: 0,
    })
  }
})
test('双网格 P07 · 仅板上一处偏心顶点率先承压，双方角冲量大小相等方向相反', () => {
  const corner: Shape = {
    vertices: [
      [0.5, 0, 0],
      [0.8, 0, 0.2],
      [0.8, 0, -0.2],
    ],
    triangles: [[0, 1, 2]],
  }
  // Effective inverse mass 1+1+2(0.5²)/(1/6)=5.
  const r = verify(make(drop(), carrier('B', [0, 0, 0]), 0.51, plate(corner)), {
    'at.impact1': 0.5,
    Jn1: 0.8,
    vy: -1.2,
    vy2: -0.8,
    wz: 2.4,
    wz2: -2.4,
    loss: 0,
  })
  const hits = r.frames.find((f) => f.phase === 1)!.spatialContacts!.filter((c) => c.impulse)
  for (const h of hits) if (Math.hypot(...h.impulse!) > 1e-6) near(h.point[0], 0.5)
})
test('双网格 P08 · 上板、底座与固定地面叠放，两个接触组分别支承上板及总重', () => {
  const s = make(
    carrier('A', [0, 0.3, 0], [0, 0, 0], 2),
    carrier('B', [0, 0.1, 0], [0, 0, 0], 3),
    0.1,
    plate(),
    { ...target(), origin: [0, 0.1, 0] },
  )
  s.gravity = 10
  s.surfaces!.push({ ...plate(), id: '座', body: 'B' }, { ...target(), id: '地' })
  s.pairs!.push({ a: '座', b: '地', mu: 0, restitution: 0 })
  const r = verify(s, { v: 0, v2: 0, omega: 0, omega2: 0, y: 0.3, y2: 0.1, impacts: 0, N1: 20, N2: 50 })
  for (const f of r.frames) {
    near(f.values.N1, 20)
    near(f.values.N2, 50)
    for (const b of f.bodies)
      near(
        b.forces.reduce((v, F) => v + F.fy, 0),
        0,
      )
  }
})
test('双网格 P09 · 摩擦减速时压力中心前移，以力矩和能量独立检查接触位置', () => {
  const s = make(carrier('A', [0, 0.1, 0], [2, 0, 0]), undefined, 0.2)
  s.gravity = 10
  s.pairs![0].mu = 0.2
  const r = verify(s, { impacts: 0, x: 0.36, y: 0.1, vx: 1.6, vy: 0, N1: 10, f1: 2, omega: 0, Q: 0.72 })
  for (const f of r.frames) {
    const cop = f.spatialContacts!.reduce((v, c) => v + c.point[0] * c.force![1], 0) / 10
    near(cop - f.values.x, 0.02)
  }
})
test('双网格 P10 · 纯转动厚板的先导棱撞台，时刻和反冲量按截面三角关系核对', () => {
  const a = carrier('A', [0, 0.3, 0])
  a.angular = [0, 0, 1]
  const t = Math.asin(0.3 / Math.hypot(0.5, 0.1)) - Math.atan(0.2)
  const arm = Math.sqrt(0.5 ** 2 + 0.1 ** 2 - 0.3 ** 2),
    J = (2 * arm) / (1 + 6 * arm ** 2)
  verify(make(a, undefined, t + 0.02), { 'at.impact1': t, Jn1: J, vy: J, wz: 1 - 6 * arm * J, loss: 0 })
})

test('双网格 P11 · 沿凹折板的两组局部法向增厚，承压棱之间保留真实间距', () => {
  const c = Math.sqrt(3) / 2
  const fold: Shape = {
    vertices: [
      [-c, 0.2, -0.5],
      [-c, 0.2, 0.5],
      [0, -0.3, -0.5],
      [0, -0.3, 0.5],
      [c, 0.2, -0.5],
      [c, 0.2, 0.5],
    ],
    triangles: [
      [0, 1, 3],
      [3, 2, 0],
      [2, 3, 5],
      [5, 4, 2],
    ],
  }
  // Each lower edge is shifted horizontally by ±0.1 sin(30°)
  // and downwards by 0.1 cos(30°).
  const h = 0.3 + 0.1 * c
  const r = verify(make(carrier('A', [0, 1 + h, 0], [0, -2, 0]), undefined, 0.6, plate(fold)), {
    'at.impact1': 0.5,
    Jn1: 4,
    vy: 2,
    y: h + 0.2,
    omega: 0,
    loss: 0,
  })
  const hits = r.frames.find((f) => f.phase === 1)!.spatialContacts!.filter((c) => c.impulse)
  assert.equal(hits.length, 4)
  for (const c of hits) {
    near(Math.abs(c.point[0]), 0.05)
    near(c.point[1], 0)
    near(Math.abs(c.point[2]), 0.5)
  }
})
test('双网格 P12 · 厚板同时撞上折面底和侧壁，公共棱上的两个法向都参与解算', () => {
  const corner: Shape = {
    vertices: [
      [0, 0, -2],
      [2, 0, -2],
      [2, 0, 2],
      [0, 0, 2],
      [0, 2, -2],
      [0, 2, 2],
    ],
    triangles: [
      [0, 1, 2],
      [2, 3, 0],
      [0, 3, 5],
      [5, 4, 0],
    ],
  }
  const a = carrier('A', [1.5, 1.1, 0], [-2, -2, 0])
  const r = verify(make(a, undefined, 0.6, plate(), target(corner)), {
    'at.impact1': 0.5,
    impacts: 1,
    Jn1: 8,
    vx: 2,
    vy: 2,
    omega: 0,
    loss: 0,
  })
  const hits = r.frames.find((f) => f.phase === 1)!.spatialContacts!.filter((c) => c.impulse)
  for (const axis of [0, 1])
    near(
      hits.reduce((s, c) => s + c.impulse![axis], 0),
      4,
    )
})
test('双网格 P13 · 成组断开的棋盘面片穿过彼此空隙，层次包围盒重叠不代表发生碰撞', () => {
  function squares(color: number): Shape {
    const vertices: XYZ[] = [],
      triangles: XYZ[] = []
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 8; j++) {
        if ((i + j) % 2 !== color) continue
        const k = vertices.length
        for (const [x, , z] of rectangle(0.45, 0.45).vertices) vertices.push([i - 3.5 + x, 0, j - 3.5 + z])
        triangles.push([k, k + 1, k + 2], [k + 2, k + 3, k])
      }
    return { vertices, triangles }
  }
  const a = carrier('A', [0, 1, 0], [0, -500, 0]),
    b = carrier('B', [0, 0, 0], [0, 500, 0])
  verify(make(a, b, 0.002, plate(squares(0)), target(squares(1))), {
    impacts: 0,
    Jn1: 0,
    vy: -500,
    vy2: 500,
    y: 0,
    y2: 1,
  })
})
test('双网格 P14 · 拒绝错误厚度和缺失载体，显式零厚度须改为省略字段', () => {
  const bad = (patch: Partial<Surface>) => () => solve(make(drop(), undefined, 1, { ...plate(), ...patch }))
  for (const thickness of [0, -1, 1e-6, 100.1]) assert.throws(bad({ thickness }), /板厚/)
  assert.throws(bad({ body: undefined }), /板厚|附着/)
  assert.throws(bad({ kind: 'plane' }), /板厚|附着/)
})
test('双网格 P15 · 两张厚板或刚体与厚板可以配对，拒绝同载体、自身互撞和不支持的端点', () => {
  const b = carrier('B', [0, 0, 0])
  assert.throws(() => solve(make(drop(), undefined, 1, plate(), { ...target(), body: 'A' })), /载体/)
  verify(make(drop(), b, 1, plate(), { ...target(), thickness: 0.1 }), {
    'at.impact1': 0.475,
    vy: 0,
    vy2: -2,
    Jn1: 2,
    loss: 0,
  })
  const s = make(drop(), b)
  s.pairs![0].b = '板'
  assert.throws(() => solve(s), /自己|自身/)
  s.pairs![0].a = 'B'
  verify(s, { 'at.impact1': 0.475, vy: 0, vy2: -2, Jn1: 2, loss: 0 })
  s.pairs![0].a = '台'
  assert.throws(() => solve(s), /板厚|载体/)
  s.pairs![0].a = '板'
  s.pairs![0].b = 'B'
  assert.throws(() => solve(s), /网格/)
})
test('双网格 P16 · 厚板接触拒绝球端压缩材料，不把板厚当作材料变形量', () => {
  const s = make(drop())
  Object.assign(s.pairs![0], {
    restitution: 0,
    material: { law: 'linear', stiffness: 10000, damping: 0, maxCompression: 0.01 },
  })
  assert.throws(() => solve(s), /双网格|材料压缩/)
})
