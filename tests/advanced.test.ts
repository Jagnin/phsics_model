import test from 'node:test'
import { strict as assert } from 'node:assert'
import { solve } from '../src/core/solve'
import { fit } from '../src/core/fit'
import { fields, patch } from '../src/params'
import { mechanismExamples } from '../src/core/mechanismExamples'
import type { Body, Scene } from '../src/core/types'
import { pointAt } from '../src/core/track'

const example = (i: number) => structuredClone(mechanismExamples[i])
const end = (s: Scene) => solve(s).frames.at(-1)!.values
function near(x: number, y: number, tol = 1e-7) {
  assert.ok(Math.abs(x - y) < tol * Math.max(1, Math.abs(y)), x + ' ≠ ' + y)
}
function expect(v: Record<string, number>, expected: Record<string, number>) {
  for (const [key, x] of Object.entries(expected)) {
    assert.ok(key in v, key)
    near(v[key], x)
  }
}
const root = Math.sqrt
test('进阶 A01 · 下凹弧接直道后离台，分段解析验算末态', () => {
  const r = solve(example(0)),
    f = r.frames.at(-1)!
  const u = root(4 + 2 * 10),
    flight = root(4 / 10)
  expect(f.values, { speed: 8, dx: root(3) + 1 + u * flight, vx: u, vy: -flight * 10, y: 0 })
  near(r.stages![2].start - r.stages![1].start, 1 / u)
  near(f.t - r.stages![2].start, flight)
})
test('进阶 A02 · 多个圆顶临界脱离位置与抛出速度', () => {
  for (const v of [1, 2.3, 3, 5]) {
    const s = example(3)
    s.bodies[0].speed = v
    const r = solve(s),
      before = r.stages![1].before!
    const c = (2 + (v * v) / 30) / 3,
      h = root(1 - c * c),
      u = root(30 * c)
    expect(before.values, { x: 3 * h, y: 3 * c, speed: u, N: 0, vx: u * c, vy: -u * h })
    expect(r.frames.at(-1)!.values, { speed: root(v * v + 60), y: 0 })
  }
})
test('进阶 A03 · 初速度大于圆顶临界值，直接飞行', () => {
  const s = example(3)
  s.bodies[0].speed = 6
  const r = solve(s)
  assert.ok(r.frames[0].bodies[0].released)
  near(r.metrics.find((m) => m.key === 'at.release1')!.value, 0)
  expect(r.frames.at(-1)!.values, { x: 6 * root(0.6), vx: 6, vy: -root(60) })
})
test('进阶 A04 · 变曲率段的弧长坐标与独立中点积分对照', () => {
  const s = example(11),
    b = s.bodies[0],
    N = 24000
  for (const u of [0.1, 0.6, 1]) {
    const p = pointAt(b, 3 * u, -1)
    let x = 0,
      y = 0
    for (let j = 0; j < N; j++) {
      const a = ((j + 0.5) * u) / N,
        t = ((-Math.PI * 2) / 9) * a * a * (3 - 2 * a)
      x += (Math.cos(t) * 3 * u) / N
      y += (Math.sin(t) * 3 * u) / N
    }
    near(p.x, x, 2e-9)
    near(p.y, y, 2e-9)
    near(p.curvature, ((-Math.PI * 4) / 9) * u * (1 - u))
  }
  for (const f of solve(s).frames) {
    const v = f.values
    near(v.omega, -v.v / 0.15)
    near(v.energy, 9)
    near(v.K, v.v ** 2)
  }
})
test('进阶 A05 · 反向启程，进入轨道起点之前的切线', () => {
  const s = example(3)
  s.ground = false
  Object.assign(s.bodies[0], { angle: 30, speed: 0 })
  s.duration = 0.4
  s.targets = ['v', 's', 'an', 'x', 'y']
  expect(end(s), { v: -2, s: -0.4, an: 0, x: -0.2 * root(3), y: 2.8 })
})
test('进阶 A06 · 顺时针封闭圆轨道倒行两圈再走四分之一圈', () => {
  const s = example(3)
  s.ground = false
  s.gravity = 0
  s.duration = 4.5 * Math.PI
  s.targets = ['x', 'y', 'vy', 'N', 'an']
  Object.assign(s.bodies[0], {
    track: [{ length: 6 * Math.PI, bend: -360 }],
    exit: 'repeat',
    speed: -3,
    support: 'right',
  })
  expect(end(s), { x: -3, y: 0, vy: -3, N: 3, an: -3 })
})
test('进阶 A07 · 薄环在凸面脱离后角速度守恒', () => {
  const s = example(3)
  Object.assign(s.bodies[0], { rolling: true, radius: 0.2, shape: 'ring' })
  // v²−9=gR(1−cos θ) 并且 v²=gR cos θ。
  const r = solve(s),
    v = r.stages![1].before!.values,
    u = root(19.5)
  expect(v, { y: 1.95, N: 0, speed: u, omega: -u / 0.2 })
  expect(r.frames.at(-1)!.values, { omega: -u / 0.2, energy: 39 })
})
test('进阶 A08 · 三种承重股数和不同负载，逐帧核对动力学方程', () => {
  for (const n of [2, 3, 5]) {
    const s = example(1)
    s.couplings![0].terms[0].coefficient = n
    const m = 7,
      M = 2.5
    s.bodies[0].mass = m
    s.bodies[1].mass = M
    const a = ((n * M - m) * 10) / (m + n * n * M)
    for (const { values: v, t } of solve(s).frames)
      expect(v, { a, a2: n * a, s: (a * t * t) / 2, v2: n * a * t, T1: M * (10 - n * a), energy: 0 })
  }
})
test('进阶 A09 · 改动轮半径或惯量后联立两段张力，检验力矩差', () => {
  for (const r of [0.1, 0.25, 0.8]) {
    const base = example(2)
    const s = patch(
      base,
      fields(base, base).find((x) => x.path === 'bodies.0.radius')!,
      r,
    )
    s.bodies[0].inertia = 0.2
    const a = 20 / (16 + 0.2 / r ** 2),
      right = 3 * (10 - 2 * a)
    const f = end(s)
    expect(f, { a, alpha: a / r, T2: right, T1: 4 * (10 + a) - right, a2: 2 * a })
    near((f.T2 - f.T1) * r, 0.2 * f.alpha)
  }
})
test('进阶 A10 · 由动滑轮加速度反求自由端质量并回代', () => {
  const r = fit({ scene: example(2), path: 'bodies.1.mass', min: 2.1, max: 4.4, target: 10 / 9, metric: 'a' })
  near(r.value, 3)
  near(r.measured, 10 / 9)
})
test('进阶 A11 · 剪掉第一连接后，弹簧仍使用第二连接的编号', () => {
  const s = example(9)
  s.targets!.push('after.剪绳.T1', 'after.剪绳.T2')
  const r = solve(s)
  expect(Object.fromEntries(r.metrics.map((m) => [m.key, m.value])), {
    'before.剪绳.T1': 5 * Math.cos(1),
    'after.剪绳.T1': 0,
    'after.剪绳.T2': 10 * (1 - Math.cos(1)),
    omega: -10 * Math.sin(1),
  })
  const lines = r.steps
    .filter((x) => x.time === 0.5 && x.formula)
    .map((x) => x.formula)
    .join(' ')
  assert.match(lines, /T_\{2\}/)
  assert.doesNotMatch(lines, /T_\{1\}/)
  const rate = root(8)
  near(
    r.frames.at(-1)!.values.v2,
    2.5 * Math.sin(1) * Math.cos(rate / 2) + 1.25 * Math.cos(1) * rate * Math.sin(rate / 2),
  )
})
test('进阶 A12 · 违背纯滚动所需的静摩擦即停止计算', () => {
  const s = example(4)
  s.bodies[0].muStatic = 0.1
  assert.throws(() => solve(s), /静摩擦/)
})
test('进阶 A13 · 两圆盘偏心弹碰的前后读数与法向冲量', () => {
  const s = example(5)
  s.targets = ['before.impact1.vx', 'after.impact1.vx', 'at.impact1']
  const r = solve(s)
  expect(Object.fromEntries(r.metrics.map((m) => [m.key, m.value])), {
    'before.impact1.vx': 3,
    'after.impact1.vx': 0.44,
    'at.impact1': 0.4,
    vx2: 1.28,
    vy2: 0.96,
    Jn1: 3.2,
  })
  assert.ok(r.checks.some((c) => c.label === '碰撞守恒'))
})
test('进阶 A14 · 三盘同时碰撞的结果不依赖接触对排序', () => {
  for (const reverse of [false, true]) {
    const s = example(6)
    if (reverse) s.strikes!.reverse()
    expect(end(s), { impacts: 1, vx: -1.6, vx2: 0, vx3: 1.6, loss: 1.44, Jn1: 3.6, Jn2: 3.6 })
  }
})
test('进阶 A15 · 定轴杆端受冲击，球和杆关于铰点的总角动量守恒', () => {
  const r = solve(example(7))
  const f = r.frames.at(-1)!.values
  expect(f, { vx: 0.6, omega2: -3.6, Ktotal: 4.5, Jn1: 2.4 })
  near(f.x * f.vy - f.y * f.vx + f.L2, -3)
})
test('进阶 A16 · 自由杆的偏心碰撞同时引起平动和转动', () => {
  const s = example(7)
  Object.assign(s.bodies[1], { motion: 'plane', angle: 0, speed: 0 })
  // 等效逆质量 = 1 + 1/2 + 3/2，球给杆 2 N·s。
  const r = solve(s)
  expect(r.frames.at(-1)!.values, { vx: 1, omega2: -3, vx2: 1, Ktotal: 4.5, Jn1: 2 })
  assert.ok(r.checks.some((c) => c.label === '碰撞守恒'))
})
test('进阶 A17 · 不同粗糙程度下从滑动到临界无滑动，禁止切向反转', () => {
  for (const mu of [0, 0.02, 0.1, 1 / 6, 0.2, 1]) {
    const s = example(10)
    s.strikes![0].friction = mu
    assert.ok(s.targets!.includes('Jt1'))
    const J = Math.min(12 * mu, 2),
      v = 3 - J / 2,
      w = -2.5 * J
    const f = end(s)
    expect(f, { Jn1: 12, Jt1: J, vx: v, vy: 2, omega: w, loss: 25 - v * v - 4 - 0.08 * w * w })
    assert.ok(v + 0.4 * w >= -1e-8)
  }
})
test('进阶 A18 · 两圆盘初始接触，摩擦改变双方自转，读取零时刻碰前值', () => {
  const s = example(5)
  s.bodies[1].x = 1
  s.bodies[1].y = 0
  s.bodies[0].spin = 6
  s.strikes![0].friction = 0.5
  s.targets = ['before.impact1.omega', 'after.impact1.omega', 'at.impact1']
  const r = solve(s)
  // 逆切向质量 = 1+2+1/2+1=4.5。Jt=3/4.5。
  expect(Object.fromEntries(r.metrics.map((m) => [m.key, m.value])), {
    'before.impact1.omega': 6,
    'after.impact1.omega': 10 / 3,
    'at.impact1': 0,
    omega2: -4 / 3,
    vy: -2 / 3,
    vy2: 1 / 3,
    Jt1: 2 / 3,
    loss: 1,
  })
})
test('进阶 A19 · 三盘同时冲击，粗糙接触与相邻光滑接触共同传递冲量', () => {
  const s = example(6)
  s.strikes![0].friction = 0.2
  expect(end(s), { impacts: 1, Jn1: 3.6, Jn2: 3.6, Jt1: 0, vx: -1.6, vx2: 0, vx3: 1.6, loss: 1.44 })
  // 左盘另有 2 rad/s 的自转。第一处切速为 −1 m/s，等效逆质量 6 kg⁻¹。
  s.bodies[0].spin = 2
  expect(end(s), {
    Jn1: 3.6,
    Jn2: 3.6,
    Jt1: 1 / 6,
    Jt2: 0,
    vy: -1 / 6,
    vy2: 1 / 6,
    vy3: 0,
    omega: 4 / 3,
    omega2: -2 / 3,
    omega3: 0,
    loss: 1.44 + 1 / 12,
  })
})
test('进阶 A20 · 从碰后自转反求摩擦因数，拒绝平台区间', () => {
  const s = example(10)
  const input = { scene: s, path: 'strikes.0.friction', metric: 'omega', target: -3, min: 0.01, max: 0.15 }
  near(fit(input).value, 0.1)
  assert.throws(() => fit({ ...input, max: 0.9 }), /平台|不单调|分支/)
})
const rail = (b: Partial<Body>): Scene => ({
  domain: 'mechanism',
  title: '轨道测试',
  question: '求末态',
  gravity: 10,
  duration: 1,
  bodies: [{ id: 'A', motion: 'path', angle: 0, mass: 2, speed: 0, ...b }],
})
test('进阶 A21 · 制动到停，静摩擦保持，改力再出发', () => {
  const s = rail({ force: 2, mu: 0.2, muStatic: 0.3, speed: 0.5 })
  s.events = [
    { id: '变力', when: { kind: 'time', value: 0.75 }, actions: [{ kind: 'set', body: 'A', force: 8 }] },
  ]
  const r = solve(s)
  expect(r.stages![2].before!.values, { f: -2, v: 0, s: 0.125, Q: 0.5 })
  expect(r.frames.at(-1)!.values, { a: 2, v: 0.5, s: 0.1875, Q: 0.75, W: 0.75 })
})
test('进阶 A22 · 弹簧移出和瞬间推力分别记账', () => {
  const s = rail({})
  s.couplings = [{ id: 'K', kind: 'spring', terms: [{ body: 'A', coefficient: 1 }], k: 2, extension: 1 }]
  s.events = [
    {
      id: '脱钩',
      when: { kind: 'time', value: 0.5 },
      actions: [
        { kind: 'cut', link: 'K' },
        { kind: 'impulse', body: 'A', impulse: 2 },
      ],
    },
  ]
  const u = Math.sin(0.5)
  expect(end(s), { removed: Math.cos(0.5) ** 2, Wimpulse: 2 * u + 1, v: u + 1, Ktotal: (u + 1) ** 2, T1: 0 })
})
test('进阶 A23 · 非闭合轨道、错误支撑、缺少滑动摩擦与重复项拒算', () => {
  const s = example(0)
  s.bodies[0].exit = 'repeat'
  assert.throws(() => solve(s), /闭合/)
  assert.throws(() => solve(rail({ muStatic: 0.2 })), /动摩擦因数/)
  assert.throws(
    () =>
      solve(
        rail({ rolling: true, shape: 'ring', radius: 2, track: [{ length: 1, bend: -45, smooth: true }] }),
      ),
    /轮半径/,
  )
  const pulley = example(2)
  pulley.couplings![0].terms.push({ body: 'A', coefficient: 2 })
  assert.throws(() => solve(pulley), /重复/)
})
test('进阶 A24 · 牵引有质量的动滑轮、解绳过弯和斜碰，整条事件链随外力改变', () => {
  for (const F of [3.5, 7, 11, 21]) {
    const s = example(12)
    s.bodies[0].force = F
    // P 的等效质量为 2+1+2²×1=7。A 加速度为 P 的两倍。
    const a = (2 * F) / 7,
      u = root(8 * a),
      t = 4 / u,
      release = t + Math.PI / u,
      collision = release + 1 / u
    s.duration = collision + 0.3
    s.targets!.push('at.release1', 'before.release1.N', 'before.解绳.omega2', 'at.解绳')
    const r = solve(s)
    assert.equal(r.stages!.length, 4)
    const values = Object.fromEntries(r.metrics.map((m) => [m.key, m.value]))
    expect(values, {
      'before.解绳.T1': 0.5 * a,
      'before.解绳.T2': 1.5 * a,
      'before.解绳.omega2': 2 * u,
      'at.解绳': t,
      'at.release1': release,
      'before.release1.N': (u * u) / 2,
      'at.impact1': collision,
      'after.impact1.vx': -0.48 * u,
      'after.impact1.vy': 0.36 * u,
      'after.impact1.vx3': 0.24 * u,
      'after.impact1.vy3': 0.32 * u,
      Jn1: 0.8 * u,
      loss: 0.16 * u * u,
      W: 2 * F,
      Ktotal: 2 * F - 0.16 * u * u,
    })
    for (const f of r.frames) {
      if (!f.phase) near(f.values.s, 2 * f.values.s2)
      else expect(f.values, { T1: 0, T2: 0, omega2: 2 * u })
    }
  }
})
test('进阶 A25 · 绳刚好伸直时可先松后紧或在零时刻传递冲量', () => {
  const s = rail({ speed: 1, force: -4 })
  s.couplings = [{ id: '绳', kind: 'cable', terms: [{ body: 'A', coefficient: 1 }] }]
  s.duration = 1.5
  const r = solve(s)
  near(r.stages![1].start, 1)
  expect(r.frames.at(-1)!.values, { s: 0, v: 0, T1: 4, loss: 1 })
  s.bodies[0].speed = -1
  const instant = solve(s)
  assert.equal(instant.stages![0].kind, 'taut')
  expect(instant.frames[0].values, { s: 0, v: 0, T1: 4, loss: 1 })
})
