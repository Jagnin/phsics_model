import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion as Q, Vector3 as V } from 'three'
import { Space } from '../src/core/spatialForces'
import { geometryCCD, vec, type Phase3 } from '../src/core/spatialGeometry'
import { solve } from '../src/core/solve'
import { rotorExamples } from '../src/core/rotorExamples'
import type { Scene, Body } from '../src/core/types'

const zAxis = new V(0, 0, 1)
function near(x: number | undefined, y: number, tolerance = 1e-10) {
  assert.ok(x !== undefined && Math.abs(x - y) < tolerance, x + ' ≠ ' + y)
}
function trial(s: Scene) {
  const w = new Space(s),
    spin = s.bodies.map((b) => vec(b.angular))
  function at(t: number): Phase3 {
    return {
      ...w.start,
      b: w.start.b.map((b, i) => ({
        ...b,
        p: b.p.clone().addScaledVector(b.v, t),
        q: new Q().setFromAxisAngle(spin[i].clone().normalize(), t * spin[i].length()).multiply(b.q),
      })),
    }
  }
  const first = (dt = s.duration!) => geometryCCD(w.sites[0], at(0), at(dt), at, () => spin, dt)
  const read = (t: number) => w.contacts(at(t), spin).reduce((a, b) => (a.gap < b.gap ? a : b))
  return { first, read }
}
const yaw = (angle: number) => new Q().setFromAxisAngle(zAxis, angle)
const spinTime = (width: number, depth: number, omega: number, tilt = 0.007) =>
  (tilt - Math.atan(width) - Math.acos(1 - depth / Math.hypot(1, width))) / Math.abs(omega)

test('扫掠 R01 · 载入高速转臂例题，四等分均有间隙且首区间两端都在接近，仍取最早接触', () => {
  const s = rotorExamples[0],
    w = trial(s)
  const testStep = 0.04 / 400
  for (let i = 0; i <= 4; i++) assert.ok(w.read((testStep * i) / 4).gap > 0)
  assert.ok(w.read(0).vn < 0 && w.read(testStep / 4).vn < 0)
  // min(y) = H − cos(θ) − 0.004|sin(θ)|. The two minima occur
  // on different corners, with an intervening switch of support.
  const time = spinTime(0.004, 1e-8, 400)
  near(w.first(testStep), time, 2e-13)
  const out = solve(s)
  const m = Object.fromEntries(out.metrics.map((m) => [m.key, m.value]))
  near(m['at.impact1'], time, 2e-13)
  const radius = Math.hypot(1, 0.004),
    arm = Math.sqrt(2 * radius * 1e-8 - 1e-16)
  const inertia = (1.6 ** 2 + 0.06 ** 2) / 12,
    J = (2 * 400 * arm) / (1 + arm ** 2 / inertia)
  near(m.Jn1, J, 1e-8)
  near(m.vy, J, 1e-8)
  near(m.wz, 400 - (arm * J) / inertia, 1e-8)
  assert.ok(out.frames.some((f) => f.spatialContacts!.some((c) => !!c.impulse)))
})

function twoRotors(width: number, depth: number, rate: number, ratio: number, index: number) {
  const a = structuredClone(rotorExamples[0])
  const x = a.bodies[0],
    left = a.surfaces![0],
    right = a.surfaces![1]
  const scale = new Q().setFromAxisAngle(new V(2, -1, 3).normalize(), 0.317 * index)
  const ax = zAxis.clone().applyQuaternion(scale)
  const direction = Math.sign(rate),
    wA = rate * (1 - ratio),
    wB = -rate * ratio
  const dA = 0.03 + 0.013 * (index % 9),
    dB = 0.045 + 0.011 * (index % 5)
  left.thickness = dA
  left.origin = [0, -1 + dA / 2, 0]
  for (const v of left.vertices!) v[0] = Math.sign(v[0]) * width
  right.thickness = dB
  right.origin = [0, -Math.hypot(1, width) + depth - dB / 2, 0]
  x.center = [0, 0, 0]
  x.quaternion = scale
    .clone()
    .multiply(yaw(-0.007 * direction))
    .toArray()
  x.angular = ax.clone().multiplyScalar(wA).toArray()
  const b: Body = {
    ...x,
    id: 'B',
    quaternion: scale.toArray(),
    angular: ax.clone().multiplyScalar(wB).toArray(),
  }
  a.bodies.push(b)
  right.body = 'B'
  a.duration = 0.04 / Math.abs(rate)
  return a
}

test('扫掠 R02 · 24 组斜轴、正反转、不同板厚和双端转速，首碰与相对转角解析解相符', () => {
  for (let k = 0; k < 24; k++) {
    const width = 0.001 + 0.0002 * k,
      depth = 2e-9 * (1 + (k % 6))
    const rate = (k % 2 === 0 ? 1 : -1) * (80 + 120 * k)
    const s = twoRotors(width, depth, rate, (k % 7) / 6, k)
    near(trial(s).first(), spinTime(width, depth, rate), 2e-11)
  }
})
test('扫掠 R03 · 双端同一秒内先后有多个接触窗口，长步也定位到最早窗口', () => {
  const s = twoRotors(0.004, 1e-8, 600, 0.25, 7)
  near(trial(s).first((4 * Math.PI) / 600), spinTime(0.004, 1e-8, 600), 2e-12)
})
test('扫掠 R04 · 转动相切和相差几纳米的近失，无穿入时不施加冲量', () => {
  for (const d of [0, -3e-9, -1e-7]) {
    const s = twoRotors(0.004, d, 500, 0.45, 4)
    assert.equal(trial(s).first(), undefined)
  }
})
test('扫掠 R05 · 缓慢擦切低于法向速度分辨率时，检测器明确拒绝猜测碰撞', () => {
  const s = twoRotors(0.004, 1e-8, 0.001, 0.5, 0)
  assert.throws(() => trial(s).first(), /擦切|分辨率|可靠/)
})

test('扫掠 R06 · 旋转球端依次与固定板、平面和两种有限实体配对，端点顺序不影响碰撞时刻', () => {
  const radius = 0.002
  const x = structuredClone(rotorExamples[0].bodies[0])
  x.center = [0, Math.hypot(0.004, 1) - 1e-8 + radius, 0]
  x.probes = [{ local: [0.004, -1, 0], radius }]
  const t = spinTime(0.004, 1e-8, 400)
  const base: Scene = {
    domain: 'spatial',
    title: '偏心球端',
    question: '求首次碰撞',
    gravity: 0,
    duration: 0.0001,
    bodies: [x],
    surfaces: [{ kind: 'plane', id: 'B', origin: [0, 0, 0], axis: [0, 1, 0] }],
    pairs: [{ a: x.id, b: 'B', mu: 0, restitution: 1 }],
  }
  near(trial(base).first(), t, 2e-12)
  const bottom = structuredClone(rotorExamples[0].surfaces![1])
  bottom.id = 'B'
  bottom.origin = [0, -0.1, 0]
  near(trial({ ...base, surfaces: [bottom] }).first(), t, 2e-12)
  for (const solid of ['box', 'cylinder'] as const) {
    const b: Body = { id: 'B', solid, linear: [0, 0, 0], angular: [0, 0, 0], center: [0, -0.5, 0], mass: 1 }
    if (solid === 'box') b.size = [1, 1, 1]
    else {
      b.height = 1
      b.radius = 0.5
    }
    const s = { ...base, surfaces: [], bodies: [x, b] }
    near(trial(s).first(), t, 2e-12)
    near(trial({ ...s, pairs: [{ a: 'B', b: x.id, mu: 0, restitution: 1 }] }).first(), t, 2e-12)
  }
})
test('扫掠 R07 · 两个偏心小球端绕同一世界轴反转，初末时均在半径和以外', () => {
  const a: Body = {
    id: 'A',
    solid: 'box',
    mass: 1,
    size: [1, 1, 1],
    center: [0, 0, 0],
    linear: [0, 0, 0],
    angular: [0, 0, 240],
    quaternion: yaw(-0.013).toArray(),
    probes: [{ local: [1, 0, 0], radius: 0.0001 }],
  }
  const b: Body = { ...a, id: 'B', angular: [0, 0, -160], quaternion: yaw(0).toArray() }
  const s: Scene = {
    domain: 'spatial',
    title: '双球端',
    question: '求首碰',
    duration: 0.0001,
    gravity: 0,
    bodies: [a, b],
    pairs: [{ a: 'A', b: 'B', mu: 0, restitution: 1 }],
  }
  const w = trial(s)
  assert.ok(w.read(0).gap > 0 && w.read(0.0001).gap > 0)
  near(w.first(), (0.013 - 2 * Math.asin(0.0001)) / 400, 1e-13)
})

test('扫掠 R08 · 恒力矩从静止加速，按二次转角计算扫过第一条棱的时刻', () => {
  const s = structuredClone(rotorExamples[0])
  const alpha = 80000
  s.bodies[0].angular = [0, 0, 0]
  const world = new Space(s)
  const at = (t: number): Phase3 => ({
    ...world.start,
    b: world.start.b.map((b) => ({
      ...b,
      q: yaw((alpha * t * t) / 2).multiply(b.q),
      L: new V(0, 0, world.I[0].z * alpha * t),
    })),
  })
  const t = geometryCCD(world.sites[0], at(0), at(0.001), at, (z) => world.spin(z), 0.001)
  near(t, Math.sqrt((2 * spinTime(0.004, 1e-8, 1)) / alpha), 1e-12)
})
test('扫掠 R09 · 两块共轴同步旋转的平行板保持窄间隙，无虚假碰撞', () => {
  const s = twoRotors(0.004, 1e-8, 400, 0, 0)
  s.bodies[0].quaternion = [0, 0, 0, 1]
  s.bodies[1].angular = [0, 0, 400]
  assert.equal(trial(s).first(), undefined)
})
test('扫掠 R10 · 球起初远离厚板，受重力掉头后在同一步内反弹', () => {
  const a: Body = {
    id: 'A',
    solid: 'sphere',
    radius: 0.25,
    mass: 1,
    center: [0, 0.35001, 0],
    linear: [0, 0.01, 0],
    angular: [0, 0, 0],
  }
  const surface = rotorExamples[0].surfaces![1]
  const s: Scene = {
    domain: 'spatial',
    title: '掉头回落',
    question: '求碰撞时刻',
    bodies: [a],
    surfaces: [surface],
    pairs: [{ a: 'A', b: surface.id, restitution: 1, mu: 0 }],
    duration: 0.0002,
    gravity: 1000,
  }
  const speed = Math.sqrt(0.01 ** 2 + 2 * 1000 * 1e-5)
  const t = (0.01 + speed) / 1000
  const m = Object.fromEntries(solve(s).metrics.map((m) => [m.key, m.value]))
  near(m['at.impact1'], t, 2e-12)
  near(m.vy, speed - 1000 * (s.duration! - t), 2e-9)
})

test('扫掠 R11 · 姿态或相对位移超出给定速度的包围范围时拒绝推断无碰撞', () => {
  const s = twoRotors(0.004, 1e-8, 400, 0.25, 0),
    w = new Space(s),
    spin = s.bodies.map((b) => vec(b.angular))
  const end: Phase3 = { ...w.start, b: w.start.b.map((b) => ({ ...b, p: b.p.clone(), q: b.q.clone() })) }
  const read = () =>
    geometryCCD(
      w.sites[0],
      w.start,
      end,
      () => w.start,
      () => spin,
      s.duration!,
    )
  end.b[0].p.x += 0.01
  assert.throws(read, /位移/)
  end.b[0].p.copy(w.start.b[0].p)
  end.b[1].q.premultiply(yaw(0.2))
  assert.throws(read, /姿态/)
})
