import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V, Quaternion } from 'three'
import { solve } from '../src/core/solve'
import { fit } from '../src/core/fit'
import { fields, patch } from '../src/params'
import { coupledExamples } from '../src/core/coupledExamples'
import type { Scene, Body, XYZ, Solution } from '../src/core/types'
const ex = (n: number) => structuredClone(coupledExamples[n])
const ball = (id: string, center: XYZ, linear: XYZ = [0, 0, 0], mass = 1): Body => ({
  id,
  solid: 'sphere',
  radius: 0.2,
  mass,
  center,
  linear,
  angular: [0, 0, 0],
})
const free = (bodies: Body[], duration = 1, gravity = 0): Scene => ({
  domain: 'spatial',
  title: '验算',
  question: '求末态',
  bodies,
  duration,
  gravity,
})
const near = (x: number, y: number, e = 2e-6) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) < e * Math.max(1, Math.abs(y)), x + ' ≠ ' + y)
const result = (r: Solution) => Object.fromEntries(r.metrics.map((m) => [m.key, m.value]))
const expect = (v: Record<string, number>, values: Record<string, number>, e?: number) => {
  for (const [key, y] of Object.entries(values)) near(v[key], y, e)
}
function run(s: Scene) {
  const copy = structuredClone(s),
    r = solve(s)
  assert.deepEqual(s, copy)
  const initial = r.stages![0].before ?? r.frames[0]
  for (const f of r.frames) {
    const { energy, Q, Qd, Qr, W, loss } = f.values
    near(energy + Q + Qd + Qr + loss - W, initial.values.energy, 3e-6)
    assert.ok(Math.min(Q, Qd, Qr, loss) > -1e-7)
    for (const c of f.spatialContacts!) {
      const k = s.pairs![c.pair],
        n = new V(...c.normal),
        F = new V(...c.force),
        N = F.dot(n)
      near(n.length(), 1)
      assert.ok(N >= -1e-8)
      assert.ok(F.addScaledVector(n, -N).length() <= (k.muStatic ?? k.mu) * N + 1e-6)
      if (c.rollingTorque) {
        const M = new V(...c.rollingTorque)
        near(M.dot(n), 0)
        assert.ok(M.length() <= k.rollingResistance! * N + 1e-8)
      }
    }
  }
  return r
}
test('耦合 C01 · 线性接触在压缩、回弹两侧逐帧满足简谐解', () => {
  const r = run(ex(0))
  expect(result(r), {
    'at.compress1': 0.2,
    'at.peak1': 0.2 + Math.PI / 100,
    'at.recover1': 0.2 + Math.PI / 50,
    'after.peak1.compression1': 0.04,
    'after.peak1.N1': 100,
    'after.peak1.Uc': 2,
    vy: 2,
    Qd: 0,
    loss: 0,
    impacts: 0,
  })
  for (const f of r.frames)
    if (f.phase === 1 || f.phase === 2) {
      const a = 50 * (f.t - 0.2)
      expect(
        f.values,
        {
          compression1: 0.04 * Math.sin(a),
          N1: 100 * Math.sin(a),
          vy: -2 * Math.cos(a),
          Uc: 2 * Math.sin(a) ** 2,
        },
        2e-5,
      )
    }
})
test('耦合 C02 · 赫兹接触峰值按能量积分验算，独立数值求积验证接触时长', () => {
  const s = ex(0),
    m = s.pairs![0].material!
  m.law = 'hertz'
  m.stiffness = 50000
  const depth = (5 / m.stiffness) ** 0.4
  let sum = 0
  for (let i = 0; i < 30000; i++) {
    const t = (i + 0.5) / 30000
    sum += (2 * t) / Math.sqrt(1 - (1 - t * t) ** 2.5)
  }
  const duration = (depth * sum) / 30000
  expect(result(run(s)), {
    'after.peak1.compression1': depth,
    'at.recover1': 0.2 + duration,
    'after.peak1.Uc': 2,
    vy: 2,
  })
})
test('耦合 C03 · 阻尼速度修正模型的相平面第一积分，核对碰后恢复速度', () => {
  for (const c of [0.05, 0.2, 0.75]) {
    const s = ex(0)
    s.pairs![0].material!.damping = c
    const r = run(s),
      v = result(r)
    const integral = (u: number) => (c * u - Math.log1p(c * u)) / (c * c)
    near(integral(-v.vy), integral(2), 2e-6)
    near(v.Qd, 2 - v.vy ** 2 / 2)
    assert.ok(v.vy > 0 && v.vy < 2)
    for (const f of r.frames)
      if (f.phase === 1 || f.phase === 2) near(f.values.Uc + integral(-f.values.vy), integral(2))
  }
})
test('耦合 C04 · 两球柔性碰撞用约化质量验算总动量、压缩和速度交换', () => {
  const s = ex(0)
  s.bodies = [ball('球', [0, 0, 0], [2, 0, 0]), ball('B', [0.8, 0, 0], [0, 0, 0], 3)]
  s.pairs![0].b = 'B'
  s.surfaces = []
  const r = run(s)
  expect(result(r), {
    vx: -1,
    vx2: 1,
    'after.peak1.compression1': 2 * Math.sqrt(0.75 / 2500),
    'at.recover1': 0.2 + Math.PI * Math.sqrt(0.75 / 2500),
  })
  for (const f of r.frames) expect(f.values, { px: 2, py: 0, pz: 0, Hx: 0, Hy: 0, Hz: 0 })
})
test('耦合 C05 · 斜入射赫兹球同时存在滑动热和阻尼损耗，保持方向对称性', () => {
  for (const scale of [1, 0.1]) {
    const s = ex(1)
    s.bodies[0].linear = [scale, -2, 0.8 * scale]
    const v = result(run(s))
    assert.ok(v.Q > 0 && v.Qd > 0)
    near(v.vz, 0.8 * v.vx)
    near(v.wx, -0.8 * v.wz)
    near(v.Qd, 2 - 0.5 * v.vy ** 2)
  }
})
test('耦合 C06 · 预压球在重力下平衡，接触能量不消失', () => {
  const s = ex(0)
  s.gravity = 10
  s.bodies = [ball('球', [0, 0.196, 0])]
  s.targets = []
  for (const f of run(s).frames) expect(f.values, { N1: 10, compression1: 0.004, Uc: 0.02, v: 0 })
})
test('耦合 C07 · 交换球与箱的主从次序后接触面和角动量一致', () => {
  const s = ex(0)
  s.targets = []
  s.bodies = [ball('球', [0, 0.6, 0], [0.6, -2, 0]), { ...ex(8).bodies[0], center: [0, -0.1, 0] }]
  const p = s.pairs![0]
  p.b = '杆'
  p.mu = 0.15
  s.surfaces = []
  const a = run(s)
  ;[p.a, p.b] = [p.b, p.a]
  const b = run(s)
  const peak = (r: Solution) => r.frames.find((f) => f.phase === 2)!.spatialContacts![0]
  near(new V(...peak(a).point).distanceTo(new V(...peak(b).point)), 0)
  for (const f of b.frames) near(f.values.Hz, -0.36)
  for (const k of ['vx', 'vy', 'wz', 'vx2', 'vy2', 'wz2']) near(result(a)[k], result(b)[k])
})
test('耦合 C08 · 同一撞击调整刚度后重算峰值与离面时间', () => {
  const s = ex(0),
    key = fields(s, s).find((f) => f.path === 'pairs.0.material.stiffness')!
  const updated = patch(s, key, 10000)
  expect(result(run(updated)), {
    'after.peak1.compression1': 0.02,
    'after.peak1.N1': 200,
    'at.recover1': 0.2 + Math.PI / 100,
  })
  assert.equal(s.pairs![0].material!.stiffness, 2500)
})
test('耦合 C09 · 材料适用压缩量越界、损失重复计算和错误量纲时拒算', () => {
  const s = ex(0),
    p = s.pairs![0]
  p.material!.maxCompression = 0.01
  assert.throws(() => solve(s), /压缩/)
  p.material!.maxCompression = 0.06
  p.restitution = 0.5
  assert.throws(() => solve(s), /恢复/)
  p.restitution = 0
  p.material!.damping = -0.1
  assert.throws(() => solve(s), /阻尼/)
  p.material!.damping = 0
  s.units = { damping: 's' }
  assert.throws(() => solve(s), /单位/)
  const a = ex(1)
  a.units = { stiffness: 'N\/m' }
  assert.throws(() => solve(a), /赫兹/)
})
test('耦合 C10 · 实心球受恒定滚阻力矩直至停止，核对行程与耗散', () => {
  const r = run(ex(2))
  expect(result(r), { 'at.stop1': 1.4, dx: 0.7, Qr: 0.7, Q: 0, v: 0, wz: 0 })
  for (const f of r.frames) {
    const t = Math.min(f.t, 1.4),
      v = 1 - (5 * t) / 7
    expect(f.values, { vx: v, wz: -5 * v, dx: t - (5 * t * t) / 14, Qr: 0.7 * (1 - v * v) })
  }
})
test('耦合 C11 · 先滑行再纯滚动，分开两笔摩擦损耗', () => {
  const s = ex(2)
  s.duration = 3
  s.bodies = [ball('球', [0, 0.2, 0], [2, 0, 0])]
  expect(result(run(s)), { 'at.roll1': 4 / 9, 'at.stop1': 2, Q: 8 / 9, Qr: 10 / 9, dx: 14 / 9 })
})
test('耦合 C12 · 坡度低于、等于或超过滚阻力矩临界值', () => {
  for (const slope of [0.05, 0.1, 0.15]) {
    const s = ex(2),
      d = Math.hypot(1, slope)
    s.duration = 1
    s.targets = []
    s.surfaces![0].axis = [slope, 1, 0]
    s.bodies = [ball('球', [(0.2 * slope) / d, 0.2 / d, 0])]
    const speed = (10 * Math.max(0, slope - 0.1)) / (1.4 * d)
    expect(result(run(s)), {
      v: speed,
      wz: -5 * speed,
      N1: 10 / d,
      rollingM1: (2 * Math.min(0.1, slope)) / d,
    })
  }
})
test('耦合 C13 · 法向自旋不产生滚动阻力矩', () => {
  const s = ex(2)
  s.targets = []
  s.bodies[0].linear = [0, 0, 0]
  s.bodies[0].angular = [0, 4, 0]
  expect(result(run(s)), { omega: 4, v: 0, rollingM1: 0, Qr: 0 })
})
test('耦合 C14 · 非凸 V 槽中沿棱滚动，核对双点约束、竖直分力和能量', () => {
  const r = run(ex(3))
  expect(result(r), { v: 0, Qr: 3.25, Q: 0, count1: 2 })
  for (const f of r.frames) {
    expect(f.values, { x: 0, y: 0.25, count1: 2, slip1: 0 })
    near(f.values.vz, 0.16 * f.values.wx)
    near(
      f.spatialContacts!.reduce((a, c) => a + c.force[1], 0),
      10,
    )
  }
})
test('耦合 C15 · 由停止距离反推滚阻力臂', () => {
  const r = fit({
    scene: ex(2),
    path: 'pairs.0.rollingResistance',
    metric: 'dx',
    target: 0.7,
    min: 0.016,
    max: 0.03,
  })
  near(r.value, 0.02)
  near(r.measured, 0.7)
})
test('耦合 C16 · 无探针棱锥与长方体四点同时碰撞的解析解', () => {
  const r = run(ex(4))
  expect(result(r), { 'at.impact1': 0.25, Jn1: 2.25, vy: 0.25, vy2: -0.75, loss: 1.125, omega: 0, omega2: 0 })
  assert.equal(r.frames.find((f) => f.phase === 1)!.spatialContacts!.length, 4)
})
test('耦合 C17 · 自由斜入射与折面法向的投影独立验算', () => {
  const s = ex(5),
    v = result(run(s))
  const t = (0.8 * 1.4 - 0.6 * 0.6 - 0.2) / (1.6 - 0.12)
  expect(v, { 'at.impact1': t, Jn1: 1.48 * 1.8, vx: 0.2 + 0.6 * 1.48 * 1.8, vz: 1.5 })
})
test('耦合 C18 · 自由落体绳索突然绷紧，速度跳变与张力冲量', () => {
  const r = run(ex(6))
  expect(result(r), {
    'at.tight1': Math.sqrt(0.2),
    ropeJ1: Math.sqrt(20),
    tension1: 10,
    y: -2,
    loss: 10,
    vy: 0,
    impacts: 0,
  })
  near(r.stages![1].before!.values.vy, -Math.sqrt(20))
  assert.equal(r.frames.find((f) => f.phase === 1)!.constraintImpulses!.length, 1)
})
test('耦合 C19 · 抛起悬球使绳卸载，回落后再次绷紧', () => {
  const s = ex(6)
  s.bodies[0].center = [0, -2, 0]
  s.actuations = [{ id: '击球', time: 0.2, body: '球', impulse: [0, 2, 0] }]
  const v = result(run(s))
  expect(v, { 'at.tight1': 0, 'at.loose1': 0.2, 'at.tight2': 0.6, ropeJ1: 2, tension1: 10, loss: 2, W: 2 })
})
test('耦合 C20 · 斜向平面内高速圆周运动，3D 绳长与张力逐帧守恒', () => {
  const s = ex(6)
  s.gravity = 0
  s.targets = []
  s.bodies = [ball('球', [0, -2, 0], [4.8, 0, 6.4])]
  const r = run(s)
  assert.equal(r.stages!.length, 1)
  for (const { t, values: v } of r.frames)
    expect(v, {
      tension1: 32,
      slack1: 0,
      x: 1.2 * Math.sin(4 * t),
      z: 1.6 * Math.sin(4 * t),
      y: -2 * Math.cos(4 * t),
      v: 8,
    })
})
test('耦合 C21 · 横跨空间的铰杆与导向绳张力，按长度和速度独立核验', () => {
  const s = ex(7)
  s.duration = 1.5
  const r = run(s)
  assert.equal(r.stages!.length, 1)
  const I = (2 * 4.04) / 12
  expect(r.frames[0].values, { tension1: (10 * I) / (1 + I), alphaz: 10 / (1 + I), ay2: -10 / (1 + I) })
  for (const {
    bodies: [a, b],
    values: v,
  } of r.frames) {
    const end = new V(1, 0, 0).applyQuaternion(new Quaternion(...a.quaternion!))
    const d = new V(1, 2, 0).sub(end)
    near(d.length() + 1.5 + 2 - b.y, 5.5, 1e-7)
    near(-d.normalize().dot(new V(0, 0, v.wz).cross(end)), b.vy, 1e-7)
    near(v.v, 0)
  }
})
test('耦合 C22 · 中心铰接横杆所受偏心撞击，角动量、恢复速度与冲量', () => {
  const s = ex(8),
    I = (2 * 4.04) / 12,
    J = 3.2 / (1 + 0.8 ** 2 / I)
  const r = run(s),
    f = r.frames.find((f) => f.phase === 1)!
  expect(result(r), { Jn1: J, wz: (-0.8 * J) / I, vy2: -2 + J, v: 0, Hz: -1.6, 'at.impact1': 0.5 })
  near(f.values.vy2 - 0.8 * f.values.wz, 1.2)
  near(
    f.constraintImpulses!.reduce((q, j) => q + j.impulse[1], 0),
    J,
  )
})
test('耦合 C23 · 球铰与杆联立维持圆锥摆，两种约束分别读数', () => {
  for (const { t, values: v } of run(ex(9)).frames) {
    const a = (Math.sqrt(4.5) / 0.6) * t
    expect(v, {
      jointF2: 12.5,
      jointF1: Math.hypot(7.5, 20),
      y2: -0.8,
      x2: 0.6 * Math.cos(a),
      z2: 0.6 * Math.sin(a),
    })
  }
})
test('耦合 C24 · 移动导向点受两段张力，改变重物质量可逆转运动', () => {
  for (const m of [1, 2, 3, 5]) {
    const s = ex(10)
    s.bodies[0].mass = m
    const a = (10 * (2 - m)) / (m + 4)
    for (const { t, values: v } of run(s).frames)
      expect(v, { ay: a, ay2: -2 * a, tension1: 10 - 2 * a, y: 0.5 * a * t * t, y2: -a * t * t, slack1: 0 })
  }
})
test('耦合 C25 · 碰撞尚未结束绳索绷紧，几何不变、速度突变、出现第二次压缩', () => {
  const s = ex(11),
    r = run(s),
    v = result(r)
  assert.ok(
    v['at.peak1'] < v['at.tight1'] && v['at.tight1'] < v['at.peak2'] && v['at.peak2'] < v['at.recover1'],
  )
  const i = r.stages!.findIndex((p) => p.ruleIds?.includes('tight1'))
  const f = r.frames.find((p) => p.phase === i)!.values,
    b = r.stages![i].before!.values
  near(f.Uc, b.Uc)
  near(f.compression1, b.compression1)
  near(f.vy2, b.vy2)
  near(f.ropeJ1, f.vy3 - b.vy3)
  near(b.Ktotal - f.Ktotal, f.loss)
  near(v.loss + v.Qd + v.Ktotal, 2)
  s.ropes![0].length = 4.55
  const alt = result(run(s))
  assert.ok(alt['at.tight1'] > alt['at.recover1'] && !('at.peak2' in alt))
})
test('耦合 C26 · 单轴铰链传递横向力偶，仅共同轴允许转动', () => {
  const s = ex(8)
  s.bodies = [s.bodies[0]]
  s.pairs = []
  s.targets = []
  s.duration = 0.5
  s.bodies[0].moment = [0, 3, 2]
  // Spin about a principal axis, so no gyroscopic torque about the other axes.
  expect(result(run(s)), { jointM1: 3, jointF1: 0, wz: 1 / ((2 * 4.04) / 12), wx: 0, wy: 0 })
})
test('耦合 C27 · 斜轴铰链固定实心球，外加角冲量按轴投影且关节不做功', () => {
  const s = free([ball('A', [0, 0, 0])])
  s.joints = [{ id: '轴', kind: 'hinge', a: 'A', axisA: [1, 2, 2], axisB: [1, 2, 2], anchor: [0, 0, 0] }]
  s.actuations = [{ id: '敲击', time: 0.1, body: 'A', impulse: [1, 2, 3], angularImpulse: [0.144, 0, 0] }]
  expect(result(run(s)), { wx: 1, wy: 2, wz: 2, v: 0, loss: 0, W: 0.072, Kr: 0.072 })
})
test('耦合 C28 · 两个移动球铰端点共同飞行，连杆反力保持距离', () => {
  const s = free([ball('A', [-0.5, 0, 0], [0, 0, 1]), ball('B', [0.5, 0, 0], [0, 0, -1])])
  s.joints = [{ id: '杆', kind: 'rod', a: 'A', b: 'B', length: 1 }]
  for (const { t, values: v } of run(s).frames)
    expect(v, { x: -0.5 * Math.cos(2 * t), z: 0.5 * Math.sin(2 * t), Hy: 1, px: 0, jointF1: 2 })
})
test('耦合 C29 · 伸直轻绳牵住两自由小球，绷紧时线动量守恒', () => {
  const s = free([ball('A', [-0.5, 0, 0], [-1, 0, 0]), ball('B', [0.5, 0, 0], [2, 0, 0], 2)])
  s.ropes = [{ id: '绳', length: 2.5, points: [{ body: 'A' }, { body: 'B' }] }]
  expect(result(run(s)), { 'at.tight1': 0.5, ropeJ1: 2, vx: 1, vx2: 1, px: 3, tension1: 0, loss: 3 })
})
test('耦合 C30 · 轻绳与弹簧同时作用，张力不足后自动放松', () => {
  const s = ex(6)
  s.bodies[0].center = [0, -2, 0]
  s.targets = []
  s.actuations = [{ id: '上拉', time: 0.2, body: '球', push: [0, 12, 0] }]
  s.springs = [{ id: 'S', a: '球', anchor: [0, -3, 0], rest: 1, k: 4 }]
  const t = 0.8
  expect(result(run(s)), {
    'at.loose1': 0.2,
    tension1: 0,
    slack1: 0.5 * (1 - Math.cos(2 * t)),
    vy: Math.sin(2 * t),
  })
})
test('耦合 C31 · 关节初始位置、速度、方向或冗余错误均给出提示', () => {
  const s = ex(8),
    j = s.joints![0]
  j.axisB = [0, 0, -1]
  assert.throws(() => solve(s), /同向/)
  j.axisB = [0, 0, 1]
  j.anchor = [0, 0.1, 0]
  assert.throws(() => solve(s), /重合/)
  j.anchor = [0, 0, 0]
  s.bodies[0].linear = [0, 1, 0]
  assert.throws(() => solve(s), /初始速度/)
  s.bodies[0].linear = [0, 0, 0]
  s.joints!.push({ ...j, id: '重复关节' })
  assert.throws(() => solve(s), /重复|奇异/)
})
test('耦合 C32 · 绳路超长、重叠点、非法编号及未发生的事件', () => {
  const s = ex(6),
    r = s.ropes![0]
  r.length = 0.5
  assert.throws(() => solve(s), /超过给定绳长/)
  r.length = 3
  r.points.push({ body: '球' })
  assert.throws(() => solve(s), /重合/)
  r.points.pop()
  r.points[1].body = '不存在'
  assert.throws(() => solve(s), /有效物体/)
  r.points[1].body = '球'
  s.duration = 0.02
  assert.throws(() => solve(s), /未发生/)
})
test('耦合 C33 · 球在非凸铰接网槽两侧同时反弹，按角动量与法向恢复验算', () => {
  const s = ex(12),
    I = (2 * (16 + 0.04)) / 12,
    J = (2 * 1.55) / (1 + 0.64 / I)
  const r = run(s)
  expect(result(r), { 'at.impact1': 0.5, Jn1: J / 0.8, vy: -2 + J, wx2: (0.8 * J) / I, v2: 0, Hx: 1.6 })
  const hit = r.frames.find((f) => f.phase === 1)!
  assert.equal(hit.spatialContacts!.length, 2)
  near(hit.values.vy + 0.8 * hit.values.wx2, 1.1)
})
test('耦合 C34 · 改用弹性材料后，双侧接触力随铰链转动、总角动量守恒', () => {
  const s = ex(12)
  s.targets = []
  s.pairs![0].restitution = 0
  s.pairs![0].material = { ...ex(0).pairs![0].material!, stiffness: 10000 }
  const r = run(s)
  for (const f of r.frames) {
    near(f.values.Hx, 1.6)
    if (f.values.N1 > 1e-6) {
      near(f.values.count1, 2)
      near(f.values.N1, 20000 * f.values.compression1)
    }
  }
  expect(result(r), { energy: 2, loss: 0, impacts: 0, 'at.compress1': 0.5 })
})
test('耦合 C35 · 双滑板四点撞自由折槽，改变板厚、质量和恢复系数后按相对速度及动量验算', () => {
  const source = ex(13)
  const field = fields(source, source).find((f) => f.path === 'surfaces.0.thickness')!
  assert.equal(field.unit, 'm')
  for (const [h, m, M, e] of [
    [0.1, 1, 2, 0.8],
    [0.03, 2, 3, 0.5],
    [0.2, 4, 1, 1],
  ]) {
    const s = patch(source, field, h)
    s.bodies[0].mass = m
    s.bodies[1].mass = M
    s.pairs![0].restitution = e
    const J = (2 * (1 + e)) / (1 / m + 1 / M),
      r = run(s)
    expect(result(r), {
      'at.impact1': (1.75 - 0.15 - h / 2 - 0.55) / 2,
      vy: J / m - 2,
      vy2: -J / M,
      Jn1: J / 0.8,
      omega: 0,
      omega2: 0,
      loss: (2 * (1 - e * e)) / (1 / m + 1 / M),
    })
    assert.equal(result(r).Jt1, 0)
    const contacts = r.frames.find((f) => f.phase === 1)!.spatialContacts!
    assert.equal(contacts.length, 4)
    for (const c of contacts) {
      near(Math.abs(c.point[0]), 0.6)
      near(c.point[1], 0.55)
      near(Math.abs(c.point[2]), 0.55)
      near(c.impulse![1], J / 4)
    }
  }
})
