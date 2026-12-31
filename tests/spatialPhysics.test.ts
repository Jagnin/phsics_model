import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V, Quaternion as Q } from 'three'
import { solve, audit } from '../src/core/solve'
import { fit } from '../src/core/fit'
import { fields, patch } from '../src/params'
import { surfaceDistance, vec, xyz } from '../src/core/spatialGeometry'
import { spatialExamples } from '../src/core/spatialExamples'
import type { Scene, Body, Surface, XYZ, Solution } from '../src/core/types'

const ex = (i: number) => structuredClone(spatialExamples[i])
function near(x: number, y: number, e = 2e-6) {
  assert.ok(Number.isFinite(x) && Math.abs(x - y) <= e * Math.max(1, Math.abs(y)), x + ' ≠ ' + y)
}
function expect(v: Record<string, number>, expected: Record<string, number>, e?: number) {
  for (const [name, x] of Object.entries(expected)) {
    assert.ok(Object.hasOwn(v, name), name)
    near(v[name], x, e)
  }
}
function evaluate(s: Scene) {
  const old = structuredClone(s),
    r = solve(s)
  assert.deepEqual(s, old)
  const initial = r.stages![0].before ?? r.frames[0]
  for (const f of r.frames) {
    near(f.values.energy + f.values.Q + f.values.loss - f.values.W, initial.values.energy, 2e-6)
    for (const [i, b] of f.bodies.entries()) {
      near(Math.hypot(...b.quaternion!), 1, 1e-10)
      const total = b.forces.reduce((v, F) => v.add(new V(F.fx, F.fy, F.fz)), new V())
      near(total.sub(new V(b.ax, b.ay, b.az).multiplyScalar(s.bodies[i].mass!)).length(), 0)
    }
    for (const c of f.spatialContacts!) {
      const d = vec(c.impulse ?? c.force),
        n = vec(c.normal),
        value = d.dot(n)
      near(n.length(), 1)
      assert.ok(value >= 0)
      const p = s.pairs![c.pair],
        mu = c.impulse || c.mode === 'slide' ? p.mu : (p.muStatic ?? p.mu)
      assert.ok(d.addScaledVector(n, -value).length() <= mu * value + 1e-6)
    }
  }
  return r
}
const result = (r: Solution) => Object.fromEntries(r.metrics.map((m) => [m.key, m.value]))
const final = (s: Scene) => result(evaluate(s))
const ball = (center: XYZ, linear: XYZ, angular: XYZ = [0, 0, 0]): Body => ({
  id: 'A',
  solid: 'sphere',
  mass: 1,
  center,
  linear,
  angular,
  radius: 0.2,
})
const free = (b: Body, duration = 1): Scene => ({
  domain: 'spatial',
  title: '空间实验',
  question: '求末态',
  duration,
  bodies: [b],
  gravity: 0,
})
const floor = (body: Body, duration = 1): Scene => ({ ...ex(0), bodies: [body], targets: [], duration })
const rt = Math.sqrt

test('空间 S01 · 斜向平抛，三轴分量和机械能逐帧回代', () => {
  const r = evaluate({ ...free(ball([-1, 2, 3], [3, 5, 4])), gravity: 10 })
  for (const { t, values: v } of r.frames)
    expect(v, { x: -1 + 3 * t, y: 2 + 5 * t - 5 * t * t, z: 3 + 4 * t, vy: 5 - 10 * t, energy: 45 })
})
test('空间 S02 · 主轴恒力矩，四元数与角加速度的独立解析式', () => {
  const b: Body = { ...ball([0, 0, 0], [0, 0, 0]), moment: [0, 0.032, 0] }
  const r = evaluate(free(b))
  for (const { t, values: v } of r.frames)
    expect(v, {
      wy: 2 * t,
      alphay: 2,
      qy: Math.sin((t * t) / 2),
      qw: Math.cos((t * t) / 2),
      Kr: 0.032 * t * t,
      W: 0.032 * t * t,
    })
})
test('空间 S03 · 非对称刚体自由转动，惯量换轴与三轴角动量守恒', () => {
  const r = evaluate(ex(3)),
    I = new V(1.25 / 12, 4.25 / 12, 5 / 12)
  const H = I.clone().multiply(new V(0.6, 3, 1)),
    K = H.dot(new V(0.6, 3, 1)) / 2
  for (const {
    bodies: [b],
    values: v,
  } of r.frames) {
    const q = new Q(...b.quaternion!)
    const h = vec(b.angular).applyQuaternion(q.clone().invert()).multiply(I).applyQuaternion(q)
    near(h.distanceTo(H), 0)
    expect(v, { Kr: K, Hx: H.x, Hy: H.y, Hz: H.z })
  }
  assert.ok(Math.abs(r.frames.at(-1)!.values.wx - 0.6) > 0.1)
})
test('空间 S04 · 绕局部 y 轴旋转的圆柱被敲击，冲量改变平动和进动', () => {
  const s = ex(4)
  s.targets!.push('before.敲击.vz', 'after.敲击.wx')
  expect(final(s), {
    vz: 0.75,
    Lx: 0.9,
    Ly: 0.96,
    Lz: 0,
    z: 1.2,
    Kr: 0.9 ** 2 / 0.64 + 0.96 ** 2 / 0.32,
    'before.敲击.vz': 0,
    'after.敲击.wx': 0.9 / 0.32,
  })
})
test('空间 S05 · 初始姿态旋转九十度，局部冲量作用点变到世界坐标', () => {
  const b = ball([0, 0, 0], [0, 0, 0])
  b.quaternion = [0, 0, Math.SQRT1_2, Math.SQRT1_2]
  const s = free(b)
  s.actuations = [{ id: '推', body: 'A', time: 0.3, local: [0.2, 0, 0], impulse: [0, 0, 0.4] }]
  expect(final(s), { x: 0, z: 0.28, vz: 0.4, wx: 5, Lx: 0.08, W: 0.28 })
})
test('空间 S06 · 定时力偶与反向角冲量在终点消去自转', () => {
  const s = free(ball([0, 0, 0], [0, 0, 0]))
  s.actuations = [
    { id: '停', body: 'A', time: 1, angularImpulse: [0, 0, -0.016] },
    { id: '转', body: 'A', time: 0.5, moment: [0, 0, 0.032] },
  ]
  s.targets = ['before.停.wz', 'after.停.wz']
  expect(final(s), { 'before.停.wz': 1, 'after.停.wz': 0, W: 0, qz: Math.sin(0.125) })
})
test('空间 S07 · 斜向实心球滑到纯滚动，按两个水平分量核对摩擦与能量', () => {
  const s = ex(0)
  s.targets!.push('before.roll1.f1', 'after.roll1.f1')
  const r = evaluate(s)
  expect(result(r), {
    'at.roll1': 1,
    v: 5,
    omega: 25,
    Q: 7,
    x: 6.6,
    z: 8.8,
    wx: 20,
    wz: -15,
    'before.roll1.f1': 2,
    'after.roll1.f1': 0,
  })
  for (const { t, values: v } of r.frames) {
    const u = Math.min(t, 1)
    expect(v, { v: 7 - 2 * u, omega: 25 * u, slip1: 7 * (1 - u), Q: 14 * u - 7 * u * u })
  }
})
test('空间 S08 · 静摩擦失效后重新滚动，施力时刻与切换时刻分别定位', () => {
  const r = evaluate(ex(1))
  expect(result(r), { 'at.slide1': 0.5, 'at.roll1': 0, 'at.roll2': 1.5, v: 6, omega: 30, Q: 3.5, x: 8.75 })
  expect(r.stages![2].before!.values, { slip1: 3.5, v: 7, wz: -17.5 })
})
test('空间 S09 · 只给球自转，摩擦使球心从静止反向加速', () => {
  const r = final(floor(ball([0, 0.2, 0], [0, 0, 0], [0, 0, 35]), 2))
  expect(r, { 'at.roll1': 1, x: -3, vx: -2, wz: 10, Q: 7, slip1: 0 })
})
test('空间 S10 · 球受不过限水平恒力，静摩擦 2 N 无耗散', () => {
  const s = floor({ ...ball([0, 0.2, 0], [0, 0, 0]), push: [7, 0, 0] })
  expect(final(s), { a: 5, f1: 2, N1: 10, v: 5, omega: 25, x: 2.5, Q: 0, K: 17.5 })
})
test('空间 S11 · 斜面任意朝向，球从静止沿最大坡度方向纯滚动', () => {
  const a = 0.5,
    c = rt(0.75),
    n: XYZ = [a * 0.6, c, a * 0.8]
  const s = floor(ball(xyz(vec(n).multiplyScalar(0.2)), [0, 0, 0]))
  s.surfaces![0].axis = n
  expect(final(s), {
    N1: 10 * c,
    f1: 10 / 7,
    v: 25 / 7,
    vx: (25 / 7) * c * 0.6,
    vz: (25 / 7) * c * 0.8,
    vy: -25 / 14,
    Q: 0,
    omega: 125 / 7,
  })
})
test('空间 S12 · 斜坡太陡，静摩擦不足，不能强行滚动', () => {
  const s = floor(ball([0.16, 0.12, 0], [0, 0, 0]))
  s.surfaces![0].axis = [4, 3, 0]
  s.pairs![0].muStatic = 0.25
  expect(final(s), { v: 6.8, f1: 1.2, omega: 15, slip1: 3.8, Q: 2.28 })
})
test('空间 S13 · 含横向自转的斜抛落地，先有切向冲量再持续耗散', () => {
  const s = ex(9)
  const r = evaluate(s),
    t = 0.5 + (5 - 3.5 * 0.75) / (3.5 * 1.5)
  expect(result(r), {
    'at.impact1': 0.5,
    'at.roll1': t,
    Jn1: 5,
    Jt1: 0.75,
    K: 125 / 14,
    v: 25 / 7,
    loss: 15.265625,
  })
  expect(r.stages![1].before!.values, { vy: -5, vx: 4, vz: 3 })
})
test('空间 S14 · 四角同时撞桌面，四点压力分配抵消切向冲量产生的力矩', () => {
  const r = evaluate(ex(2))
  expect(result(r), { 'at.impact1': 0.5, Jn1: 3, Jt1: 0.9, vx: 1.26, vy: 1, vz: 1.68, omega: 0, loss: 3.795 })
  const points = r.frames.find((f) => f.phase === 1)!.spatialContacts!
  assert.equal(points.length, 4)
  const moment = points.reduce(
    (sum, c) =>
      sum.add(
        vec(c.point)
          .sub(new V(0.9, 0.5, 1.2))
          .cross(vec(c.impulse)),
      ),
    new V(),
  )
  near(moment.length(), 0)
})
test('空间 S15 · 四角着地的正方体绕竖直轴摩擦制动，停止后保持静止', () => {
  const b = ex(2).bodies[0]
  Object.assign(b, { center: [0, 0.5, 0], linear: [0, 0, 0], angular: [0, 1, 0] })
  const r = evaluate(floor(b))
  expect(result(r), { Q: 1 / 12, K: 0, N1: 10, f1: 0, omega: 0, count1: 4 })
  near(r.stages![1].start, 1 / (6 * rt(2)))
})
test('空间 S16 · 多点推箱，改变静摩擦上限可保持或起滑', () => {
  const b = ex(2).bodies[0]
  Object.assign(b, { center: [0, 0.5, 0], linear: [0, 0, 0], push: [1.5, 0, 2] })
  const s = floor(b)
  expect(final(s), { x: 0, z: 0, N1: 10, f1: 2.5, Q: 0 })
  s.pairs![0].muStatic = 0.21
  expect(final(s), { x: 0.15, z: 0.2, N1: 10, f1: 2, Q: 0.5, omega: 0 })
})
test('空间 S17 · 三球同刻摩擦碰撞，核对两切向冲量与总角动量', () => {
  const s = ex(5),
    j = 1.6 / 17
  const expected = {
    wz: 4 - 12.5 * j,
    wz2: -25 * j,
    wz3: 4 - 12.5 * j,
    Jn1: 3.6,
    Jn2: 3.6,
    Jt1: j,
    Jt2: j,
    Hz: 0.128,
    impacts: 1,
  }
  expect(final(s), expected)
  s.pairs!.reverse()
  expect(final(s), expected)
})
test('空间 S18 · 球与球、球与桌面同时作用，法向恢复和二次落地时刻', () => {
  const r = evaluate(ex(10))
  const p = r.frames.find((f) => f.phase === 2)!
  const J = 8 / (2 - 0.02)
  expect(result(r), {
    'at.impact1': 1.4,
    'at.impact2': 1.4 + (2 * 0.1 * J) / 10,
    Jn3: J,
    Jt3: 0.1 * J,
    impacts: 2,
  })
  expect(p.values, { vy: 0.1 * J, vy2: 0, vx: 5 - J, vx2: 0.98 * J })
  near(p.values.vx2 - p.values.vx, 3)
})
test('空间 S19 · 自由空间任意方向两球正碰，法向不平行于任一坐标轴', () => {
  const n = new V(1, 2, -2).normalize(),
    s = free(ball([0, 0, 0], xyz(n.clone().multiplyScalar(3))))
  s.bodies.push({ ...ball(xyz(n.clone().multiplyScalar(1.9)), [0, 0, 0]), id: 'B', mass: 2 })
  s.pairs = [{ a: 'B', b: 'A', mu: 0.2, restitution: 1 }]
  expect(final(s), {
    'at.impact1': 0.5,
    vx: -1 / 3,
    vy: -2 / 3,
    vz: 2 / 3,
    v2: 2,
    Jn1: 4,
    Jt1: 0,
    Ktotal: 4.5,
    loss: 0,
  })
})
test('空间 S20 · 两个半径 1 cm 的小球以 300 m/s 在一个积分步内相遇', () => {
  const s = free({ ...ball([0, 0, 0], [0, 0, 300]), radius: 0.01 }, 0.01)
  s.bodies.push({ ...ball([0, 0, 1.5], [0, 0, 0]), id: 'B', radius: 0.01 })
  s.pairs = [{ a: 'A', b: 'B', mu: 0, restitution: 1 }]
  expect(final(s), { 'at.impact1': 1.48 / 300, v: 0, vz2: 300, loss: 0 }, 1e-8)
})
test('空间 S21 · 非中心球端撞墙产生绕 x 轴角速度', () => {
  const b: Body = {
    id: 'A',
    solid: 'box',
    mass: 1,
    size: [1, 1, 1],
    center: [0, 1.2, 0],
    linear: [0, -2, 0],
    angular: [0, 0, 0],
    probes: [{ local: [0, 0, 1], radius: 0.2 }],
  }
  const s = floor(b, 0.55)
  s.gravity = 0
  s.pairs = [{ a: 'A', b: '台面', mu: 0, restitution: 1 }]
  expect(final(s), { Jn1: 4 / 7, wx: -24 / 7, vy: -10 / 7, K: 2, 'at.impact1': 0.5 })
})
test('空间 S22 · 球面内侧纬圈，独立检查曲率支持力与三维位置', () => {
  const r = evaluate(ex(6)),
    rate = rt(10 / 2.4)
  for (const { t, values: v } of r.frames)
    expect(v, {
      x: 1.8 * Math.cos(t * rate),
      z: 1.8 * Math.sin(t * rate),
      y: 0.6,
      N1: 12.5,
      gap1: 0,
      vy: 0,
      Q: 0,
    })
})
test('空间 S23 · 球冠外侧脱离，球心轨道半径等于两半径之和', () => {
  const s = floor(ball([0, 3, 0], [1.8, 0, 2.4]))
  s.surfaces = [{ kind: 'sphere', id: '台面', origin: [0, 0, 0], radius: 2.8 }]
  s.pairs![0].mu = 0
  s.pairs![0].muStatic = 0
  const r = evaluate(s),
    c = 23 / 30
  expect(r.stages![1].before!.values, { y: 3 * c, v: rt(30 * c), N1: 0 })
  expect(result(r), { N1: 0, ay: -10, energy: 34.5 })
})
test('空间 S24 · 长圆柱内壁的斜向匀速螺旋，轴向分量保持', () => {
  const s = ex(7)
  s.gravity = 0
  s.pairs![0].mu = s.pairs![0].muStatic = 0
  for (const { t, values: v } of evaluate(s).frames)
    expect(v, { x: 3 * Math.sin(t), y: 3.2 - 3 * Math.cos(t), z: 1.5 * t, N1: 3, omega: 0 })
})
test('空间 S25 · 槽中斜滚，逐帧测接触点滑速和侧向间隙', () => {
  const r = evaluate(ex(7))
  assert.equal(r.stages!.length, 2)
  for (const f of r.frames) {
    const b = f.bodies[0],
      c = f.spatialContacts![0]
    const u = vec(b.angular)
      .cross(vec(c.normal).multiplyScalar(-0.2))
      .add(new V(b.vx, b.vy, b.vz))
    near(Math.hypot(b.x, b.y - 3.2), 3)
    near(u.length(), f.values.slip1)
    if (f.phase) near(u.length(), 0)
  }
})
test('空间 S26 · 光滑抛物面上的恒高圆周，有限半径修正后的轨迹', () => {
  const s = ex(8)
  s.pairs![0].mu = s.pairs![0].muStatic = 0
  s.bodies[0].linear = [0, 0, rt(10.125)]
  for (const { values: v } of evaluate(s).frames) {
    near(Math.hypot(v.x, v.z), 1.35)
    expect(v, { y: 0.7625, N1: 12.5, ay: 0, omega: 0 })
  }
})
test('空间 S27 · 斜入抛物面，摩擦变化时无虚假脱离或重复冲击', () => {
  for (const mu of [0.1, 0.2, 0.3, 0.4, 0.8]) {
    const s = ex(8)
    s.pairs![0].mu = s.pairs![0].muStatic = mu
    const r = evaluate(s)
    expect(result(r), { impacts: 0, gap1: 0 })
    assert.equal(r.stages!.length, mu < 0.2 ? 1 : 2)
    for (const f of r.frames) {
      const [x, y, z] = f.spatialContacts![0].point
      near(y, (x * x + z * z) / 4)
    }
  }
})
test('空间 S28 · 任意轴向曲面的法线变化与独立差分一致', () => {
  const point = new V(0.7, 0.2, -1),
    velocity = new V(0.2, -0.4, 0.3),
    h = 1e-5
  for (const kind of ['plane', 'sphere', 'cylinder', 'paraboloid'] as const) {
    const surface: Surface = { kind, axis: [2, 1, -1], origin: [-0.3, 0.2, 0.1], radius: 2, id: '曲面' }
    const take = (t: number) => surfaceDistance(surface, point.clone().addScaledVector(velocity, t), velocity)
    const a = take(-h),
      b = take(h),
      f = take(0)
    near(f.n.dot(velocity), (b.gap - a.gap) / (2 * h), 1e-8)
    near(
      b.n
        .sub(a.n)
        .multiplyScalar(0.5 / h)
        .distanceTo(f.nd),
      0,
      1e-8,
    )
  }
})
test('空间 S29 · 偏心弹簧系统机械能及关于固定端的角动量', () => {
  const r = evaluate(ex(11))
  for (const { values: v } of r.frames) {
    near(v.energy, 1.5 * (rt(0.9 ** 2 + 0.7 ** 2 + 1.5 ** 2) - 1) ** 2)
    const h = new V(v.Hx, v.Hy, v.Hz).sub(new V(1.5, 1, 1.5).cross(new V(v.px, v.py, v.pz)))
    near(h.length(), 0)
  }
})
test('空间 S30 · 两体空间弹簧沿斜轴伸缩，核对独立简谐解', () => {
  const n = new V(1, 2, 2).normalize(),
    s = free(ball(xyz(n.clone().negate()), [0, 0, 0]))
  s.bodies.push({ ...ball(xyz(n), [0, 0, 0]), id: 'B' })
  s.springs = [{ id: '弹簧', a: 'A', b: 'B', k: 2, rest: 1.5 }]
  for (const { t, values: v } of evaluate(s).frames)
    expect(v, { e1: 0.5 * Math.cos(2 * t), T1: Math.cos(2 * t), energy: 0.25, px: 0, py: 0, pz: 0 })
})
test('空间 S31 · 反求滑动摩擦因数，时间回代与转速一致', () => {
  const r = fit({ scene: ex(0), path: 'pairs.0.mu', metric: 'at.roll1', min: 0.15, max: 0.29, target: 1 })
  near(r.value, 0.2)
  near(r.measured, 1)
})
test('空间 S32 · 改球半径保持相切，重算转动惯量与角速度', () => {
  const s = ex(0),
    f = fields(s, s).find((f) => f.path === 'bodies.0.radius')!
  const next = patch(s, f, 0.4)
  near(next.bodies[0].center![1], 0.4)
  near(s.bodies[0].center![1], 0.2)
  expect(final(next), { omega: 12.5, slip1: 0, v: 5 })
})
test('空间 S33 · 不合量纲、非单位姿态、惯量违反三角不等式', () => {
  const b = ball([0, 0, 0], [0, 0, 0])
  assert.throws(() => solve({ ...free(b), units: { angular: 'm/s' } }), /单位不匹配/)
  assert.throws(() => solve(free({ ...b, quaternion: [0, 0, 0, 0.5] })), /单位四元数/)
  assert.throws(() => solve(free({ ...b, principal: [1, 1, 3] })), /主惯量/)
})
test('空间 S34 · 禁止曲面非法穿透、缺失探针及伪造接触对', () => {
  const s = ex(8)
  s.bodies[0].center![1] = 0.1
  assert.throws(() => solve(s), /重叠/)
  s.bodies = [ex(4).bodies[0]]
  assert.throws(() => solve(s), /探针/)
  const a = ex(2)
  a.pairs!.push(a.pairs![0])
  assert.throws(() => solve(a), /一次/)
})
test('空间 S35 · 未发生指定滚动或碰撞时不给任意时刻', () => {
  const s = ex(0)
  s.duration = 0.3
  assert.throws(() => solve(s), /未发生/)
  s.targets = ['at.impact1']
  assert.throws(() => solve(s), /未发生/)
})
test('空间 S36 · 注入错误 z 向合力或姿态，审计阻止出图', () => {
  const s = ex(0),
    r = solve(s)
  const b = r.frames[0].bodies[0]
  b.forces[0].fz = 1
  assert.throws(() => audit(s, r), /校验/)
  b.forces[0].fz = 0
  b.quaternion![3] = 0
  assert.throws(() => audit(s, r), /校验/)
})
test('空间 S37 · 侧放圆柱双点滚动，转动惯量不同于球，平端接触需另给探针', () => {
  const s = ex(12)
  const r = evaluate(s)
  expect(result(r), { 'at.roll1': 0.5, vx: 2, wz: -20 / 3, Q: 3, count1: 2 })
  for (const f of r.frames) expect(f.values, { N1: 20, count1: 2, z: 0, y: 0.3, wx: 0, wy: 0 })
  delete s.bodies[0].quaternion
  s.bodies[0].center = [0, 0.5, 0]
  assert.throws(() => solve(s), /端面探针/)
})
test('空间 S38 · 弹簧逐渐拉紧，静摩擦达到上限的时刻随劲度变化', () => {
  for (const k of [6, 7, 9]) {
    const s = ex(14),
      freq = rt((5 * k) / 7),
      dx = 10.5 / k
    s.springs![0].k = k
    const r = evaluate(s)
    expect(
      result(r),
      {
        'at.slide1': Math.asin((dx * freq) / 5) / freq,
        'before.slide1.dx': dx,
        'before.slide1.f1': 3,
        'after.slide1.f1': 2,
      },
      1e-7,
    )
    for (const f of r.frames.filter((f) => !f.phase))
      expect(f.values, { dx: (5 * Math.sin(freq * f.t)) / freq, vx: 5 * Math.cos(freq * f.t), Q: 0 })
  }
})
test('空间 S39 · 环管内无摩擦恒高绕行，独立核对径向和竖直分量', () => {
  for (const f of evaluate(ex(13)).frames) {
    const a = 1.25 * f.t
    expect(f.values, {
      x: 4.8 * Math.cos(a),
      y: -0.8,
      z: 4.8 * Math.sin(a),
      v: 6,
      N1: 12.5,
      ax: -7.5 * Math.cos(a),
      ay: 0,
      az: -7.5 * Math.sin(a),
    })
  }
})
test('空间 S40 · 环管内三轴自转，改变接触律后检查无滑动约束和热量', () => {
  const s = ex(13)
  s.pairs![0].mu = s.pairs![0].muStatic = 0.2
  const r = evaluate(s)
  assert.equal(r.stages!.length, 2)
  const Q = r.frames.at(-1)!.values.Q
  assert.ok(Q > 0)
  for (const { phase, values: v, spatialContacts } of r.frames) {
    near(Math.hypot(Math.hypot(v.x, v.z) - 4.2, v.y), 1)
    if (!phase) continue
    const n = vec(spatialContacts![0].normal)
    const u = new V(v.vx, v.vy, v.vz).add(new V(v.wx, v.wy, v.wz).cross(n).multiplyScalar(-0.2))
    near(u.length(), 0)
    near(v.Q, Q)
  }
})
test('空间 S41 · 环管外壁斜轴碰撞，核对冲量、碰后方向、无效管径', () => {
  const s = ex(13),
    tube = s.surfaces![0]
  const axis = new V(0, 0.6, 0.8)
  tube.axis = xyz(axis)
  tube.inside = false
  s.gravity = 0
  s.bodies[0] = ball(xyz(new V(4.2, 0, 0).addScaledVector(axis, 2.4)), xyz(axis.clone().multiplyScalar(-2)))
  s.pairs![0].restitution = 0.7
  expect(final(s), { 'at.impact1': 0.5, vx: 0, vy: 0.84, vz: 1.12, Jn1: 3.4, loss: 1.02 })
  tube.majorRadius = 1.3
  assert.throws(() => solve(s), /中心孔/)
  tube.majorRadius = 1
  assert.throws(() => solve(s), /大圆半径/)
})
test('空间 S42 · 球只绕接触法线自旋，无切向滑速也未滚动', () => {
  const s = floor(ball([0, 0.2, 0], [0, 0, 0], [0, 10, 0]))
  const r = evaluate(s)
  assert.equal(r.frames.at(-1)!.spatialContacts![0].mode, 'stick')
  expect(result(r), { f1: 0, slip1: 0, wy: 10, Q: 0, v: 0 })
})
test('空间 S43 · 两球错位撞击自由长方体，按冲量方程独立核对并调换接触顺序', () => {
  // For ball A let -J, T, -D be the impulse components, Ω the box spin.
  // J=3+Ω/2, 3.5T=-Ω/2, Ω=6(T-J)/5, 3.5D=0.5-D.
  const s = ex(15),
    J = 123 / 62,
    T = 9 / 31,
    D = 1 / 9
  for (const reverse of [false, true]) {
    if (reverse) s.pairs = s.pairs!.reverse().map((p) => ({ ...p, a: p.b, b: p.a }))
    const r = evaluate(s)
    expect(result(r), {
      'at.impact1': 0.5,
      Jn1: J,
      Jn2: J,
      Jt1: Math.hypot(T, D),
      vx: 2 - J,
      vy: T,
      vz: 0.5 - D,
      vy2: -T,
      wz3: -63 / 31,
      vz3: D,
      wx3: 0,
      wy3: 0,
      vx3: 0,
      vy3: 0,
      px: 0,
      py: 0,
      pz: 1,
      Hz: -2,
    })
    const hits = r.frames.find((f) => f.phase === 1)!.spatialContacts!
    assert.equal(hits.length, 2)
    for (const hit of hits) near(hit.point[2], 0.25)
  }
})
test('空间 S44 · 小球在自由放置的箱顶滑滚，压力经箱体传至四角', () => {
  const s = ex(15)
  s.gravity = 10
  s.duration = 1
  s.targets = []
  s.bodies = [ball([-2, 1.2, 0], [3, 0, 0]), { ...s.bodies[2], size: [6, 1, 2], center: [0, 0.5, 0] }]
  s.surfaces = ex(0).surfaces
  s.pairs = [
    { a: 'C', b: 'A', mu: 0.2, restitution: 0 },
    { a: 'C', b: '台面', mu: 0.5, restitution: 0 },
  ]
  const r = evaluate(s)
  expect(result(r), { 'at.roll1': 3 / 7, Q: 9 / 7, wz: -75 / 7, vx: 15 / 7 })
  for (const f of r.frames) expect(f.values, { N1: 10, N2: 30, count2: 4, v2: 0, omega2: 0 })
})
test('空间 S45 · 球与转过角度的立方体顶角、有限圆柱轮缘及端面正碰', () => {
  const rotation = new Q().setFromAxisAngle(new V(1, 2, 3).normalize(), 0.63)
  for (const [shape, point] of [
    ['box', new V(0.5, 0.5, 0.5)],
    ['cylinder', new V(0.6, 0.8, 0)],
    ['cylinder', new V(0, -0.8, 0)],
    ['cylinder', new V(0, 0, 0.6)],
  ] as const) {
    const pt = point.applyQuaternion(rotation),
      n = pt.clone().normalize(),
      s = ex(15)
    const C: Body = {
      ...(shape === 'box'
        ? { ...s.bodies[2], size: [1, 1, 1] }
        : { ...ex(4).bodies[0], id: 'C', height: 1.6, radius: 0.6 }),
      angular: [0, 0, 0],
      quaternion: rotation.toArray(),
    }
    s.bodies = [ball(xyz(pt.addScaledVector(n, 1.2)), xyz(n.clone().multiplyScalar(-2))), C]
    s.pairs = [{ a: 'A', b: 'C', restitution: 1, mu: 0.3 }]
    s.targets = []
    expect(final(s), {
      'at.impact1': 0.5,
      Jn1: 8 / 3,
      Jt1: 0,
      omega: 0,
      omega2: 0,
      loss: 0,
      v: 2 / 3,
      v2: 4 / 3,
      vz: (2 * n.z) / 3,
    })
  }
})
test('空间 S46 · 两个未设置球形探针的非球刚体不按等效球碰撞', () => {
  const s = ex(15)
  s.bodies = [{ ...ex(4).bodies[0], center: [-2, 0, 0] }, s.bodies[2]]
  s.pairs!.pop()
  assert.throws(() => solve(s), /探针/)
})
