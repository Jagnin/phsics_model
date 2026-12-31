import { strict as assert } from 'node:assert'
import test from 'node:test'
import katex from 'katex'
import { solveDynamics, dynamicsExamples } from '../src/core/dynamics'
import { validate } from '../src/core/validate'
import type { Body, Frame, Link, Scene } from '../src/core/types'
import { geometry } from '../src/scene/geometry'

function near(x: number, reference: number, key: string, tol = 2e-7) {
  assert.ok(
    Number.isFinite(x) && Math.abs(x - reference) <= tol * Math.max(1, Math.abs(reference)),
    `${key} 实测 ${x}，应得 ${reference}`,
  )
}
type Problem = Partial<Scene> & Pick<Scene, 'bodies'>
const rail = (id: string, mass?: number, extra: Partial<Body> = {}): Body => ({
  id,
  kind: 'rail',
  angle: 0,
  speed: 0,
  mass,
  ...extra,
})
const free = (extra: Partial<Body>): Body => ({ id: 'A', kind: 'free', angle: 0, speed: 0, ...extra })
const rope: Link = { kind: 'rope', a: 'A', b: 'B' }
function scene(question: string, data: Problem): Scene {
  const s = { domain: 'dynamics', title: '独立检验', question, gravity: 10, duration: 1, ...data }
  return validate(JSON.parse(JSON.stringify(s)))
}

/** Check every rendered pose, every reported scalar and the student's formulas.
 * Reference answers are independent closed-form calculations below. */
function check(
  question: string,
  data: Problem,
  expected: Record<string, number>,
  verify?: (frame: Frame) => void,
) {
  test(question, () => {
    const input = scene(question, data)
    const before = JSON.stringify(input)
    const solution = solveDynamics(input)
    assert.equal(JSON.stringify(input), before)
    const { frames, metrics, steps } = solution
    const last = frames.at(-1)!
    assert.ok(frames.length >= 121)
    for (const [k, target] of Object.entries(expected)) near(last.values[k], target, k)
    for (const metric of metrics) near(metric.value, last.values[metric.key], metric.key)
    for (const step of steps) {
      assert.ok(step.time !== undefined && step.time >= 0 && step.time <= last.t + 1e-10)
      if (step.formula) katex.renderToString(step.formula, { throwOnError: true, strict: 'error' })
    }
    let previous = -1
    for (const frame of frames) {
      assert.ok(frame.t > previous)
      previous = frame.t
      for (const metric of metrics) assert.ok(Number.isFinite(frame.values[metric.key]))
      for (const [i, b] of frame.bodies.entries()) {
        const spec = input.bodies[i]
        const k = (name: string) => frame.values[name + (i ? i + 1 : '')]
        assert.equal(spec.id, b.id)
        near(b.x, k('x'), 'x')
        near(b.y, k('y'), 'y')
        near(b.vx, k('vx'), 'vx')
        near(b.vy, k('vy'), 'vy')
        near(Math.hypot(b.vx, b.vy), Math.abs(k('v')), 'v')
        if (spec.kind === 'rail') {
          const theta = (spec.angle! * Math.PI) / 180
          near(b.x, (spec.x ?? 0) + k('s') * Math.cos(theta), '轨道 x')
          near(b.y, (spec.y ?? 0) + k('s') * Math.sin(theta), '轨道 y')
          near(b.ax, k('a') * Math.cos(theta), '轨道 ax')
          near(b.ay, k('a') * Math.sin(theta), '轨道 ay')
        }
        if (spec.mass !== undefined) {
          near(
            b.forces.reduce((s, f) => s + f.fx, 0),
            b.ax * spec.mass,
            'x 方向合力',
          )
          near(
            b.forces.reduce((s, f) => s + f.fy, 0),
            b.ay * spec.mass,
            'y 方向合力',
          )
          near(k('K'), (spec.mass * (b.vx * b.vx + b.vy * b.vy)) / 2, '动能')
        } else {
          assert.deepEqual(b.forces, [])
          assert.equal(k('K'), undefined)
        }
      }
      verify?.(frame)
    }
  })
}

check(
  'D01 匀速运送的标本盒初始 x=-3 m，向右 2.5 m/s，4 s 后的位置和位移是多少？',
  { bodies: [rail('A', undefined, { x: -3, speed: 2.5 })], duration: 4 },
  { a: 0, s: 10, x: 7, v: 2.5 },
)
check(
  'D02 直线上的模型车初速 6 m/s，加速度 -2 m/s²，5 s 后的速度和位移是多少？',
  { bodies: [rail('A', undefined, { speed: 6, acceleration: -2 })], duration: 5 },
  { v: -4, s: 5 },
  ({ t, values: r }) => near(r.s, 6 * t - t * t, '逐帧位移'),
)
check(
  'D03 4 kg 小车从静止在光滑水平轨道上受 12 N 牵引 3 s，求功、末动量及平均功率。',
  { bodies: [rail('A', 4, { force: 12 })], duration: 3 },
  { a: 3, v: 9, s: 13.5, p: 36, W: 162, power: 54, P: 108 },
)
check(
  'D04 水平雪地上 2 kg 的雪橇以 4 m/s 滑行，摩擦因数 0.2，3 秒后是否静止，摩擦力做了多少功？',
  { bodies: [rail('A', 2, { speed: 4, mu: 0.2 })], duration: 3 },
  { v: 0, s: 4, f: 0, Wf: -16, a: 0 },
  ({ t, values: r }) => near(r.v, Math.max(0, 4 - 2 * t), '不能发生摩擦反弹'),
)
check(
  'D05 粗糙水平面上静止的 2 kg 纸箱动摩擦因数 0.2、静摩擦因数 0.5，施加 7 N 水平力 1 s，求实际摩擦力。',
  { bodies: [rail('A', 2, { mu: 0.2, muStatic: 0.5, force: 7 })] },
  { s: 0, f: -7, N: 20, a: 0 },
)
check(
  'D06 0.5 kg 物体从静止沿光滑 30° 斜面下滑 2 s，求动能、重力势能变化和重力做功。',
  { bodies: [rail('A', 0.5, { angle: -30 })], duration: 2 },
  { a: 5, v: 10, s: 10, K: 25, dU: -25, Wg: 25 },
)
check(
  'D07 在月面 g=1.6 m/s² 上从静止沿 45° 斜坡下滑 2 s，摩擦因数 0.25，求水平位移。',
  { bodies: [rail('A', 4, { angle: -45, mu: 0.25 })], duration: 2, gravity: 1.6 },
  { x: 1.2, y: -1.2 },
)
const decel = 5 + Math.sqrt(3),
  reverse = 5 - Math.sqrt(3),
  tau = 2 - 6 / decel
check(
  'D08 1 kg 冰壶以 6 m/s 冲上 30° 粗糙坡，动静摩擦因数均为 0.2，求 2 s 后速度、位移和摩擦力做功。',
  { bodies: [rail('A', 1, { angle: 30, speed: 6, mu: 0.2 })], duration: 2 },
  {
    v: -reverse * tau,
    s: 18 / decel - (reverse * tau * tau) / 2,
    Wf: -Math.sqrt(3) * (18 / decel + (reverse * tau * tau) / 2),
  },
)
check(
  'D09 初始高度 45 m 的落体自由下落，求首次触地时间与速率。',
  { bodies: [free({ y: 45 })], ground: true, duration: undefined },
  { t: 3, y: 0, v: 30, vy: -30 },
  ({ t, bodies }) => near(bodies[0].y, 45 - 5 * t * t, '逐帧下落高度'),
)
check(
  'D10 从 5 m 高的传送带以 3 m/s 水平抛出质量为 2 kg 的包裹，求落地速度和动量。',
  { bodies: [free({ speed: 3, mass: 2, y: 5 })], ground: true },
  { x: 3, y: 0, v: Math.sqrt(109), px: 6, py: -20, dp: 2 * Math.sqrt(109) - 6 },
)
check(
  'D11 火星探测器喷出的尘粒从地面以 8 m/s、仰角 45° 斜抛，取 g=4 m/s²，求射程、最高点和飞行时间。',
  { bodies: [free({ speed: 8, angle: 45 })], ground: true, gravity: 4 },
  { x: 16, peak: 4, t: 2 * Math.sqrt(2), v: 8 },
)
check(
  'D12 失重环境一粒 0.5 kg 测试球从静止沿 30° 方向受恒力 1 N，3 s 后竖直位移、速率及外力功分别是多少？',
  { bodies: [free({ angle: 30, force: 1, mass: 0.5 })], gravity: 0, duration: 3 },
  { y: 4.5, x: (9 * Math.sqrt(3)) / 2, v: 6, W: 9 },
)
check(
  'D13 光滑桌面上 3 kg 物块通过定滑轮与 2 kg 悬挂物相连，从静止释放 1 s，求张力与加速度。',
  { bodies: [rail('A', 3), rail('B', 2, { x: 6, y: -1, angle: -90 })], links: [rope] },
  { T1: 12, a: 4, s2: 2 },
  ({ values: r }) => near(6 - r.x - r.y2, 7, '两段绳长之和'),
)
check(
  'D14 两重物质量分别为 1 kg 和 3 kg，通过定滑轮相连。两轨均向上为正，静止释放 1 s，求位移及绳张力。',
  {
    bodies: [rail('A', 1, { angle: 90 }), rail('B', 3, { x: 2, angle: 90 })],
    links: [{ ...rope, ratio: -1 }],
  },
  { s: 2.5, s2: -2.5, T1: 15 },
)
check(
  'D15 桌面 4 kg 物块静摩擦因数 0.4，动摩擦因数 0.2，连接 1 kg 悬挂物，静止释放后绳张力和摩擦力多大？',
  {
    bodies: [rail('A', 4, { mu: 0.2, muStatic: 0.4 }), rail('B', 1, { x: 3, y: -1, angle: -90 })],
    links: [rope],
  },
  { T1: 10, f: -10, s: 0 },
)
check(
  'D16 三节 1、2、3 kg 货车在光滑水平轨道从静止串联，末节受到 24 N 向前拉力，求前后两绳张力。',
  {
    bodies: [rail('A', 1), rail('B', 2, { x: 2 }), rail('C', 3, { x: 4, force: 24 })],
    links: [rope, { kind: 'rope', a: 'B', b: 'C' }],
  },
  { T1: 4, T2: 12, a3: 4, s2: 2 },
)
check(
  'D17 水平弹簧 k=4 N/m，初始伸长 0.5 m，右端固定，左端 1 kg 小球静止释放，π/4 秒后速度和动能是多少？',
  {
    bodies: [rail('A', 1)],
    links: [{ kind: 'spring', a: 'A', k: 4, extension: 0.5, x: 3, y: 0 }],
    duration: Math.PI / 4,
  },
  { v: 1, s: 0.5, K: 0.5, Us1: 0 },
  ({ t, values: r }) => near(r.s, 0.5 * (1 - Math.cos(2 * t)), '弹簧解析解'),
)
check(
  'D18 弹簧 k=2 N/m，原长 2 m，两端 1 kg 的滑块从间距 3 m 处静止释放，π/4 秒后的速度和弹性势能是多少？',
  {
    bodies: [rail('A', 1), rail('B', 1, { x: 3 })],
    links: [{ kind: 'spring', a: 'A', b: 'B', k: 2, extension: 1 }],
    duration: Math.PI / 4,
  },
  { v: 1, v2: -1, Us1: 0 },
  ({ t, values: r }) => {
    near(r.x + r.x2, 3, '质心不动')
    near(r.e1, Math.cos(2 * t), '双端弹簧形变量')
  },
)
const amp = (10 - Math.sqrt(3)) / 4
check(
  'D19 30° 斜面上 2 kg 的 A 连着下方固定的 k=4 N/m 弹簧，上方经定滑轮连着 2 kg 的 B，摩擦因数 0.1，从原长静止释放 1.4 s，求初始加速度、末速度、绳张力。',
  dynamicsExamples[3],
  { v: amp * Math.sin(1.4), T1: 20 - 2 * amp * Math.cos(1.4) },
  ({ t, values: r }) => {
    near(r.a, amp * Math.cos(t), '组合系统逐帧加速度')
    near(r.s2, amp * (1 - Math.cos(t)), '组合系统位移')
  },
)
check(
  'D20 水平弹簧 k=10 N/m，伸长 0.3 m，1 kg 滑块动摩擦因数 0.1、静摩擦因数 0.2，静止释放 2 s 后能否停住？',
  {
    bodies: [rail('A', 1, { mu: 0.1, muStatic: 0.2 })],
    links: [{ kind: 'spring', a: 'A', k: 10, extension: 0.3, x: 3, y: 0 }],
    duration: 2,
  },
  { s: 0.4, v: 0, f: 1, Wf: -0.4 },
)
check(
  'D21 三个相同的 1 kg 滑块串接两根 k=1 N/m 的弹簧，均伸长 0.2 m，两端对称释放，π/2 秒后三物体的速度分别是多少？',
  {
    bodies: [rail('A', 1), rail('B', 1, { x: 2 }), rail('C', 1, { x: 4 })],
    links: [
      { kind: 'spring', a: 'A', b: 'B', k: 1, extension: 0.2 },
      { kind: 'spring', a: 'B', b: 'C', k: 1, extension: 0.2 },
    ],
    duration: Math.PI / 2,
  },
  { v: 0.2, v2: 0, v3: -0.2 },
)
check(
  'D22 抛体甲从 5 m 高处以 3 m/s 平抛，乙从 20 m 高处静止释放。甲落地时乙多高？',
  { bodies: [free({ y: 5, speed: 3 }), free({ id: 'B', y: 20 })], ground: true },
  { t: 1, y: 0, y2: 15, x: 3 },
)

const invalid: [string, Problem, RegExp][] = [
  [
    'D23 静止物体在光滑面上受 6 N 拉力 1 秒，没说明质量，能求速度吗？',
    { bodies: [rail('A', undefined, { force: 6 })] },
    /质量/,
  ],
  [
    'D24 水平发射的钢珠速度 4 m/s，未知发射高度，何时落地？',
    { bodies: [free({ speed: 4 })], ground: true },
    /高度/,
  ],
  [
    'D25 光滑斜面上的木块初速度未知，1 秒后位移？',
    { bodies: [rail('A', 2, { angle: -20, speed: undefined })] },
    /初速度/,
  ],
  [
    'D26 弹簧 k=20 N/m，初始伸长未知，能求 1 秒后速度吗？',
    { bodies: [rail('A', 1)], links: [{ kind: 'spring', a: 'A', k: 20 }] },
    /形变量/,
  ],
  [
    'D27 一根绷紧轻绳两端同向、不同速，能否一直保持绷紧？',
    { bodies: [rail('A', 2), rail('B', 1, { speed: 2 })], links: [rope] },
    /初速度/,
  ],
  [
    'D28 A 在后，B 在前，推 A 使轻绳受压，此时绳张力是否为负？',
    { bodies: [rail('A', 2, { force: 4 }), rail('B', 1, { x: 2 })], links: [rope] },
    /松弛/,
  ],
  [
    'D29 两个粗糙面上的物体绳长固定但均静止，已知总拉力仍能唯一确定张力吗？',
    { bodies: [rail('A', 1, { mu: 0.4 }), rail('B', 1, { mu: 0.4, force: 3, x: 1 })], links: [rope] },
    /不唯一/,
  ],
  [
    'D30 光滑桌面上距定滑轮 1 m 的物体连接等质量悬挂物，由静止释放后能连续加速 3 秒吗？',
    { bodies: [rail('A', 1), rail('B', 1, { angle: -90, x: 1, y: -1 })], links: [rope], duration: 3 },
    /越过连接点/,
  ],
  [
    'D31 把速度标作千克的运动数据能直接代入公式吗？',
    { bodies: [rail('A', 1, { speed: 4 })], units: { speed: 'kg' } },
    /单位不匹配/,
  ],
  [
    'D32 已知匀加速同时又给了外力，能否跳过受力一致性验证？',
    { bodies: [rail('A', 1, { force: 1, acceleration: 2 })] },
    /已给加速度/,
  ],
  [
    'D33 竖直上抛的物体在失重环境何时落地？',
    { bodies: [free({ angle: 90, speed: 3 })], ground: true, gravity: 0 },
    /不会落地/,
  ],
]
for (const [q, data, msg] of invalid) test(q, () => assert.throws(() => solveDynamics(scene(q, data)), msg))

check(
  'D34 4 m/s 的滑块在水平面上以 0.2 的摩擦因数滑行，刚好 2 秒时，滑动摩擦力是否仍存在？',
  { bodies: [rail('A', 1, { speed: 4, mu: 0.2 })], duration: 2 },
  { s: 4, a: 0, f: 0, v: 0 },
)
check(
  'D35 从 15 m 高的平台以 10 m/s、俯角 30° 抛出石子，求落地时间和末竖直分速度。',
  { bodies: [free({ y: 15, angle: -30, speed: 10 })], ground: true },
  { t: (Math.sqrt(13) - 1) / 2, vy: -5 * Math.sqrt(13) },
)
// Until t=π/2, B moves alone, e = 2(1−cos t). After breakaway
// e'' = 3−2e and the total momentum grows at 1 N.
const delay = Math.PI / 2,
  after = Math.PI / (2 * Math.SQRT2)
check(
  'D36 1 kg 滑块 A（动静摩擦因数 0.1、0.2）与 1 kg 光滑滑块 B 由原长 4 m、劲度系数 1 N/m 的水平弹簧相连。起初静止且弹簧无形变，向右拉 B 的力为 2 N。A 何时开始运动，在 π/2 + π/(2√2) 秒时速度多大？',
  {
    bodies: [rail('A', 1, { mu: 0.1, muStatic: 0.2 }), rail('B', 1, { x: 4, force: 2 })],
    links: [{ kind: 'spring', a: 'A', b: 'B', k: 1, extension: 0 }],
    duration: delay + after,
  },
  { v: (2 + after + 1 / Math.SQRT2) / 2, v2: (2 + after - 1 / Math.SQRT2) / 2, e1: 1.5 + Math.SQRT2 },
  ({ t, values: r }) => {
    if (t < delay) {
      near(r.v, 0, '解锁前速度')
      near(r.e1, 2 * (1 - Math.cos(t)), '解锁前弹簧伸长量')
    } else assert.ok(r.v > 0)
  },
)
test('D37 无向约束图含闭环时不能编造各段绳的张力', () => {
  assert.throws(
    () =>
      solveDynamics(
        scene('重复绳约束', { bodies: [rail('A', 1), rail('B', 2, { x: 3 })], links: [rope, rope] }),
      ),
    /成环/,
  )
})
test('D38 劲度很高且观察过久，拒绝无法解析的振动', () => {
  assert.throws(
    () =>
      solveDynamics(
        scene('高速振动', {
          bodies: [rail('A', 1)],
          links: [{ kind: 'spring', a: 'A', k: 1e6, extension: 0.1 }],
        }),
      ),
    /振动过快/,
  )
})

test('D39 校验画面坐标，跟踪 7 个示例的绳长、弹簧长度和运动轨迹', () => {
  for (const input of dynamicsExamples) {
    const result = solveDynamics(input),
      space = geometry(input, result)
    assert.ok(space.span > 0 && Number.isFinite(space.span))
    const initialLength: number[] = []
    for (const [i, f] of result.frames.entries()) {
      for (const [j, p] of f.bodies.entries()) {
        const pos = space.paths[j][i]
        near(pos.x, p.x, '绘制路径 x')
        near(pos.y, p.y, '绘制路径 y')
        near(space.locate(f, j).distanceTo(pos), 0, '画面位置与路径吻合')
      }
      let spring = 0
      for (const [j, l] of space.joins.entries()) {
        const points = [space.paths[l.i][i], ...l.via]
        if (!l.anchor) points.push(space.paths[l.j][i])
        const length = points.slice(1).reduce((total, b, k) => total + points[k].distanceTo(b), 0)
        if (!i) initialLength[j] = length
        const change = l.spring ? f.values['e' + ++spring] - input.links![j].extension! : 0
        near(length, initialLength[j] + change, '三维连接长度')
      }
    }
  }
})

test('D40 不允许零质量绕过已知力的动力学计算', () => {
  assert.throws(
    () => solveDynamics(scene('零质量物体受 1 N 的力', { bodies: [rail('A', 0, { force: 1 })] })),
    /质量/,
  )
  assert.throws(
    () =>
      solveDynamics({
        domain: 'dynamics',
        title: '零质量',
        question: '零质量抛体',
        duration: 1,
        bodies: [free({ mass: 0 })],
      }),
    /质量/,
  )
})
test('D41 轻绳两端一个静止，另一个以 10⁻¹⁰ m/s 运动，拒绝悄悄消去初速度', () => {
  assert.throws(
    () =>
      solveDynamics(
        scene('极慢的初速度差', {
          bodies: [rail('A', 1), rail('B', 1, { speed: 1e-10, x: 1 })],
          links: [rope],
        }),
      ),
    /初速度/,
  )
})
test('D42 质量同为 10⁻⁹ kg 的两环位于光滑水平轨道上，施加 10⁻⁹ N 推力于后环，不能让绳传递推力', () => {
  assert.throws(
    () =>
      solveDynamics(
        scene('轻绳无法推物', {
          bodies: [rail('A', 1e-9, { force: 1e-9 }), rail('B', 1e-9, { x: 1 })],
          links: [rope],
        }),
      ),
    /松弛/,
  )
})
check(
  'D43 质量 10⁻⁹ kg 的微小滑块在水平轨上受 5×10⁻¹⁴ N 拉力，动静摩擦因数均为 10⁻⁶，求释放 1 秒后的速度',
  { bodies: [rail('A', 1e-9, { force: 5e-14, mu: 1e-6 })] },
  { v: 4e-5, s: 2e-5, a: 4e-5 },
  ({ bodies, values }) => {
    near(values.f * 1e14, -1, '微小动摩擦力')
    near(bodies[0].forces.find((f) => f.label === 'F')!.fx * 1e14, 5, '微小外力未被截断')
  },
)
check(
  'D44 1 kg 滑块右侧固定弹簧 k=10 N/m，初始伸长 0.3 m，动静摩擦因数为 0.1、0.2，静止释放后恰在 π/√10 秒时的摩擦力',
  {
    bodies: [rail('A', 1, { mu: 0.1, muStatic: 0.2 })],
    links: [{ kind: 'spring', a: 'A', k: 10, extension: 0.3, x: 3, y: 0 }],
    duration: Math.PI / Math.sqrt(10),
  },
  { s: 0.4, v: 0, f: 1, a: 0, Wf: -0.4 },
)
test('D45 时刻 0.504 s 的位移极值落在相邻两帧之间，仍须发现越过滑轮', () => {
  // s=1.008t−t², maximum 0.254016 m. Both adjacent samples are below 0.254006 m.
  const drive = (x: number) =>
    scene('先向右滑行，再反向运动', {
      bodies: [
        rail('A', 1, { speed: 1.008, force: -14 }),
        rail('B', 1, { speed: 1.008, angle: -90, x, y: -1 }),
      ],
      links: [rope],
    })
  assert.throws(() => solveDynamics(drive(0.254006)), /越过连接点/)
  near(solveDynamics(drive(0.254026)).frames.at(-1)!.values.s, 0.008, '未碰到滑轮时应正常反向')
})
test('D46 弹簧两端的已知初始坐标相同，不能假定正长度', () => {
  const links: Link[] = [{ kind: 'spring', a: 'A', b: 'B', k: 1, extension: 0.5 }]
  assert.throws(
    () =>
      solveDynamics(
        scene('重合的质点', { bodies: [rail('A', 1, { x: 3, y: 1 }), rail('B', 1, { x: 3, y: 1 })], links }),
      ),
    /重合/,
  )
})
test('D47 间距 1 μm 的水平轨道连接点偏离轨道 1 μm，拒绝不相符的几何条件', () => {
  const links: Link[] = [{ kind: 'spring', a: 'A', k: 1, extension: 0, x: 1e-6, y: 1e-6 }]
  assert.throws(() => solveDynamics(scene('微小的倾斜连接', { bodies: [rail('A', 1)], links })), /运动直线/)
})
check(
  'D48 悬挂物列在首位且竖直向上为正，桌面 2 kg 物体通过定滑轮与 0.5 kg 悬挂物相连，静摩擦因数 0.3，求张力和摩擦力',
  {
    bodies: [rail('B', 0.5, { angle: 90, x: 2, y: -1 }), rail('A', 2, { mu: 0.1, muStatic: 0.3 })],
    links: [{ ...rope, ratio: -1, x: 2, y: 0 }],
  },
  { T1: 5, s: 0, s2: 0, f2: -5 },
)
check(
  'D49 向左缓慢滑行的 1 kg 滑块初速度 −10⁻⁸ m/s，动摩擦因数 0.1，停下后是否反向移动？',
  { bodies: [rail('A', 1, { speed: -1e-8, mu: 0.1 })] },
  { v: 0, f: 0, a: 0 },
  ({ t, values: r }) => {
    if (t > 1e-8) near(r.s * 1e16, -0.5, '微小停止距离')
  },
)

check(
  'D50 小车初速 1.008 m/s，加速度 −2 m/s²，1 s 内反向一次，求位移、路程、平均速度和平均速率',
  { bodies: [rail('A', undefined, { speed: 1.008, acceleration: -2 })] },
  { s: 0.008, distance: 0.500032, avgSpeed: 0.500032, avgVelocity: 0.008 },
  ({ t, values: r }) => {
    const s = 1.008 * t - t * t
    near(r.distance, t <= 0.504 ? s : 2 * 0.254016 - s, '逐帧路程')
  },
)
check(
  'D51 水平传送带以 −2 m/s 匀速运送 3 s，平均速度和平均速率分别是多少？',
  { bodies: [rail('A', 1, { speed: -2 })], duration: 3 },
  { s: -6, distance: 6, avgVelocity: -2, avgSpeed: 2 },
  ({ values: r }) => {
    near(r.avgSpeed, 2, '恒定的平均速率')
    near(r.avgVelocity, -2, '带符号的平均速度')
  },
)
check(
  'D52 水平理想弹簧 k=4 N/m，初始伸长 0.5 m，右端固定，1 kg 物体从静止释放。3 秒内路程多长？',
  {
    bodies: [rail('A', 1)],
    links: [{ kind: 'spring', a: 'A', k: 4, extension: 0.5, x: 3, y: 0 }],
    duration: 3,
  },
  { distance: 2 - 0.5 * (1 - Math.cos(6)), avgVelocity: (1 - Math.cos(6)) / 6 },
)
check(
  'D53 30° 粗糙斜面上 1 kg 滑块以 6 m/s 冲上坡，动静摩擦因数均为 0.2，求 2 秒内的路程和平均速率。',
  { bodies: [rail('A', 1, { angle: 30, speed: 6, mu: 0.2 })], duration: 2 },
  { distance: 18 / decel + (reverse * tau * tau) / 2, avgSpeed: 9 / decel + (reverse * tau * tau) / 4 },
)
check(
  'D54 水平光滑轨道上两个 1 kg 滑块以初始伸长 1 m、劲度系数 2 N/m 的弹簧相连。静止释放 3 秒后，两个滑块走过的路程和平均速度各是多少？',
  {
    bodies: [rail('A', 1), rail('B', 1, { x: 3 })],
    links: [{ kind: 'spring', a: 'A', b: 'B', k: 2, extension: 1 }],
    duration: 3,
  },
  {
    distance: 2 - 0.5 * (1 - Math.cos(6)),
    distance2: 2 - 0.5 * (1 - Math.cos(6)),
    avgVelocity: (1 - Math.cos(6)) / 6,
    avgVelocity2: -(1 - Math.cos(6)) / 6,
  },
)
