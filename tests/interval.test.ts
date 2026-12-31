import { strict as assert } from 'node:assert'
import test from 'node:test'
import { makeInterval } from '../src/core/interval'
import type { Body, Frame, Link, Scene } from '../src/core/types'

const rail = (id: string, extra: Partial<Body> = {}): Body => ({
  id,
  kind: 'rail',
  angle: 0,
  speed: 0,
  mass: 1,
  ...extra,
})
const a = (extra: Partial<Body> = {}) => rail('A', extra)
const b = (extra: Partial<Body> = {}) => rail('B', { x: 1, ...extra })
const rope: Link = { kind: 'rope', a: 'A', b: 'B' }
const scene = (bodies: Body[], links: Link[] = [], duration = 3): Scene => ({
  domain: 'dynamics',
  title: '分段积分',
  question: '求运动状态',
  bodies,
  links,
  duration,
  gravity: 10,
})
const near = (x: number | undefined, y: number, eps = 1e-8) =>
  assert.ok(x !== undefined && Math.abs(x - y) < eps * Math.max(1, Math.abs(y)), `${x} ≠ ${y}`)
function answer(f: Frame, values: Record<string, number>) {
  for (const [key, expected] of Object.entries(values)) near(f.values[key], expected)
}
const X = (f: Frame) => f.bodies[0].x,
  V = (f: Frame) => f.bodies[0].vx
test('I01 弹簧耦合求解可乱序探测，历史采样不会污染已验证轨迹', () => {
  const iv = makeInterval(
    scene([a(), b({ x: 3 })], [{ kind: 'spring', a: 'A', b: 'B', k: 2, extension: 1 }]),
    false,
  )
  for (const t of [2.301, 0, 1.999, 0.00212, 2.1753]) {
    const f = iv.sample(t)
    near(X(f), 0.5 * (1 - Math.cos(2 * t)), 1e-10)
    near(V(f), Math.sin(2 * t), 1e-10)
    f.bodies[0].x = 800
    f.values.v = 900
    near(X(iv.sample(t)), 0.5 * (1 - Math.cos(2 * t)), 1e-10)
  }
  near(iv.firstRoot(V), Math.PI / 2)
  for (const t of [0, 0.06, 0.3001, 0.31002, 2.6, 3]) {
    const p = iv.accept(t)
    near(X(p), X(iv.sample(t)), 1e-12)
    near(p.values.s2, -X(p), 1e-12)
  }
  assert.throws(() => iv.accept(0.2), /倒退/)
  assert.throws(() => iv.sample(3.1), /超出/)
})
test('I02 水平拉箱的斜拉力改变压力、动摩擦力、功和瞬时功率', () => {
  const iv = makeInterval(scene([a({ mass: 5, mu: 0.25, force: 5, fx: 20, fy: 10 })]), false)
  const f = iv.accept(2)
  answer(f, { N: 40, f: -10, s: 6, a: 3, v: 6, W: 150, Wf: -60, P: 150, K: 90 })
  assert.deepEqual(
    f.bodies[0].forces.find((f) => f.label === 'F'),
    { label: 'F', fx: 25, fy: 10 },
  )
})
test('I03 向右上方拉斜面滑块的水平和竖直分力都参与切向及法向平衡', () => {
  const iv = makeInterval(scene([a({ mass: 2, angle: 30, mu: 0.1, force: 4, fx: 10, fy: 6 })]), false)
  const N = 7 * Math.sqrt(3) + 5
  const acceleration = (4 + 5 * Math.sqrt(3) - 7 - 0.1 * N) / 2
  answer(iv.accept(1), { N, f: -0.1 * N, v: acceleration, s: acceleration / 2 })
  assert.ok(iv.stats.force < 1e-12)
})
test('I04 自由飞行可叠加原发射轴恒力和世界坐标恒力', () => {
  const iv = makeInterval(
    scene([a({ kind: 'free', mass: 2, speed: 10, y: 18, force: 4, fx: -8, fy: 4 })]),
    false,
  )
  answer(iv.accept(2), { ax: -2, ay: -8, x: 16, y: 2, vx: 6, vy: -16, W: -128, P: -88 })
  near(
    iv.firstRoot(
      (f) => f.values.y,
      0,
      3,
      -1,
      (f) => f.values.vy,
    ),
    Math.sqrt(4.5),
  )
})
test('I05 上拉力超过重力时不能继续使用贴合轨道条件，临界零压力的摩擦为零', () => {
  assert.throws(() => makeInterval(scene([a({ fy: 10.01 })]), false), /脱离/)
  answer(makeInterval(scene([a({ fx: 2, fy: 10, mu: 0.5 })]), false).accept(1), { N: 0, f: 0, a: 2 })
})
test('I06 2 kg 货箱放到 3 m/s 传送带上，从滑动至相对静止，滑动发热和摩擦功均为 9 J', () => {
  const iv = makeInterval(scene([a({ mass: 2, beltSpeed: 3, mu: 0.2 })]), false)
  near(
    iv.firstRoot((f) => f.values.relativeSpeed),
    1.5,
  )
  answer(iv.accept(1), { a: 2, s: 1, v: 2, f: 4, relativeSpeed: -1, slipDistance: 2, Q: 8, Wf: 4 })
  answer(iv.accept(3), { a: 0, s: 6.75, v: 3, f: 0, relativeSpeed: 0, slipDistance: 2.25, Q: 9, Wf: 9 })
})
test('I07 物块在反向传送带上先减速、折返再与带同步，世界路程与位移须分别计算', () => {
  const iv = makeInterval(scene([a({ mass: 2, speed: 3, beltSpeed: -2, force: 2, mu: 0.3 })], [], 4), false)
  near(iv.firstRoot(V), 1.5)
  near(
    iv.firstRoot((f) => f.values.relativeSpeed),
    2.5,
  )
  answer(iv.accept(4), {
    a: 0,
    s: -1.75,
    v: -2,
    f: -2,
    slipDistance: 6.25,
    Q: 37.5,
    Wf: -1.5,
    distance: 6.25,
  })
})
test('I08 斜传送带同步上行，静摩擦力做正功但不发热', () => {
  const iv = makeInterval(scene([a({ speed: 3, beltSpeed: 3, angle: 30, mu: 0.7 })]), false)
  answer(iv.accept(2), { s: 6, v: 3, f: 5, Wf: 30, Q: 0, dU: 30 })
})
test('I09 结合后的两物体共同加速，内部结合力可受压且不触发松绳', () => {
  const iv = makeInterval(scene([a({ force: 9 }), b({ x: 0, mass: 2 })], [{ ...rope, weld: true }]), true)
  assert.equal(iv.firstSlack(), undefined)
  const f = iv.accept(1)
  answer(f, { T1: -6, a: 3, a2: 3, s: 1.5, s2: 1.5 })
  assert.equal(f.bodies[0].forces[0].label, '结合力')
})
test('I10 湿滑面上静止的两物体需要绳传递推力，初始时刻报告松绳', () => {
  const iv = makeInterval(scene([a({ mu: 0.5 }), b({ force: -1 })], [rope]), true)
  answer(iv.sample(0), { T1: -1, f: 1 })
  assert.deepEqual(iv.firstSlack(), { time: 0, index: 0 })
})
test('I11 弹簧牵引轻绳，张力 cos(t) 首次转负的根为 π/2', () => {
  const model = scene([a(), b()], [rope, { kind: 'spring', a: 'A', x: -3, y: 0, k: 2, extension: 1 }])
  const iv = makeInterval(model, true)
  const first = iv.firstSlack()!
  assert.equal(first.index, 0)
  near(first.time, Math.PI / 2, 1e-10)
  answer(iv.accept(first.time), { s: -1, v: -1, T1: 0 })
  assert.ok(iv.sample(2).values.T1 < 0)
  assert.throws(() => makeInterval(model, false).accept(2), /松弛/)
})
test('I12 张力 1+sin(t) 只触零未穿零，不应误报松绳', () => {
  const iv = makeInterval(
    scene(
      [a({ speed: 1 }), b({ speed: 1, force: 1 })],
      [rope, { kind: 'spring', a: 'A', x: -3, y: 0, k: 2, extension: 0.5 }],
      6,
    ),
    true,
  )
  near(iv.sample(1.5 * Math.PI).values.T1, 0)
  assert.equal(iv.firstSlack(), undefined)
})
test('I13 试探可越过滑轮，实际接纳只允许到达此前的触发点', () => {
  const iv = makeInterval(scene([a(), b({ angle: -90, x: 0.1, y: -1 })], [rope]), false)
  near(X(iv.sample(1)), 2.5)
  const t = iv.firstRoot((f) => X(f) - 0.025, 0, 1, 1, V)!
  near(t, 0.1)
  near(X(iv.accept(t)), 0.025)
  assert.throws(() => iv.accept(0.3), /越过连接点/)
})
test('I14 帧间的短暂超越可区分上行根和下行根', () => {
  const iv = makeInterval(scene([a({ speed: 1.008, force: -2 })], [], 1), false)
  const gap = (f: Frame) => X(f) - 0.254015
  for (const rate of [V, undefined]) {
    near(iv.firstRoot(gap, 0, 1, 1, rate), 0.503)
    near(iv.firstRoot(gap, 0, 1, -1, rate), 0.505)
  }
})
test('I15 摩擦停止后一直为零，报告刚停止的时刻，初始零速不算新事件', () => {
  const iv = makeInterval(scene([a({ speed: 3.14159, mu: 0.2 })]), false)
  near(iv.firstRoot(V, 0, 3, -1), 3.14159 / 2)
  assert.equal(iv.firstRoot(V, 2, 3), undefined)
  const rest = makeInterval(scene([a({ force: 3 })]), false)
  assert.equal(rest.firstRoot(V), undefined)
})
test('I16 碰撞间距沿斜直线变化，使用相对速度定位接触', () => {
  const iv = makeInterval(
    scene([a({ angle: 30, speed: 3 }), b({ angle: 30, x: Math.sqrt(3), y: 1, speed: 1 })]),
    false,
  )
  const gap = (f: Frame) => f.values.x2 - f.values.x - 0.1 * Math.sqrt(3)
  const rate = (f: Frame) => f.values.vx2 - f.values.vx
  near(iv.firstRoot(gap, 0, 3, -1, rate), 0.9, 1e-11)
})

test('I17 恰好相切时的根应在顶点，不能因浮点误差产生虚假碰撞速度', () => {
  for (const turn of [0.55, 1.234, 2.345678]) {
    const iv = makeInterval(scene([a({ speed: 2 * turn, force: -2 })]), false)
    for (const rate of [V, undefined]) {
      const time = iv.firstRoot((f) => X(f) - turn * turn, 0, 3, 0, rate)!
      near(time, turn, 1e-9)
      near(V(iv.sample(time)), 0, 1e-9)
    }
  }
})
test('I18 竖直微抛物体从地面出发，忽略初始相等并捕捉首帧内的落地', () => {
  const iv = makeInterval(scene([a({ kind: 'free', angle: 90, speed: 1e-4 })]), false)
  near(
    iv.firstRoot(
      (f) => f.values.y,
      0,
      3,
      -1,
      (f) => f.values.vy,
    ),
    2e-5,
    1e-12,
  )
})
test('I19 张力只在两采样点之间短暂变负，仍应定位首次松弛', () => {
  const pull = 1 - 1e-9
  const iv = makeInterval(
    scene(
      [a({ speed: 1 }), b({ speed: 1, force: pull })],
      [rope, { kind: 'spring', a: 'A', x: -3, y: 0, k: 2, extension: pull / 2 }],
      6,
    ),
    true,
  )
  near(iv.firstSlack()?.time, Math.PI + Math.asin(pull), 1e-9)
})
test('I20 结合力可传压，连接到第三个物体的轻绳不可传压', () => {
  const iv = makeInterval(
    scene(
      [a({ force: 3 }), b(), rail('C', { x: 2 })],
      [
        { ...rope, weld: true },
        { kind: 'rope', a: 'B', b: 'C' },
      ],
    ),
    true,
  )
  assert.deepEqual(iv.firstSlack(), { time: 0, index: 1 })
  answer(iv.sample(0), { T1: -2, T2: -1 })
})
test('I21 斜传送带上与带瞬间同速后静摩擦不足，接下来相对滑动方向改变', () => {
  const iv = makeInterval(scene([a({ speed: 3, angle: 30, beltSpeed: 1, mu: 0.2 })]), false)
  const hit = 2 / (5 + Math.sqrt(3))
  near(
    iv.firstRoot(
      (f) => f.values.relativeSpeed,
      0,
      3,
      0,
      (f) => f.values.a,
    ),
    hit,
  )
  answer(iv.accept(hit + 0.2), { f: Math.sqrt(3), v: 1 - (5 - Math.sqrt(3)) * 0.2, a: Math.sqrt(3) - 5 })
  assert.ok(iv.stats.energy < 1e-10)
})
test('I22 传送带速度设为零时保留滑移、热量与功的对应关系', () => {
  const iv = makeInterval(scene([a({ speed: 2, mu: 0.1, beltSpeed: 0 })]), false)
  answer(iv.accept(3), { slipDistance: 2, relativeSpeed: 0, Q: 2, Wf: -2, distance: 2 })
})

test('I23 临时接触需受拉才可维持时，两物体立即分离，不依赖绳松弛开关', () => {
  for (const enabled of [false, true]) {
    const iv = makeInterval(scene([a(), b({ force: 2 })], [{ ...rope, weld: true }]), enabled)
    near(iv.firstSeparation(0), 0)
    assert.equal(iv.firstSlack(), undefined)
  }
})
test('I24 压紧接触区间内 T=−cos(t)，达到零后转正，即在 π/2 分离', () => {
  const links: Link[] = [
    { ...rope, weld: true },
    { kind: 'spring', a: 'A', x: 4, y: 0, k: 2, extension: 1 },
  ]
  const iv = makeInterval(scene([a(), b()], links), false)
  assert.equal(iv.firstSeparation(0, 0, 1.5), undefined)
  near(iv.firstSeparation(0, 1.5, 2), Math.PI / 2, 1e-10)
  near(iv.accept(Math.PI / 2).values.T1, 0)
})
test('I25 结合处始终受压或仅瞬间触零时不分离', () => {
  const iv = makeInterval(
    scene(
      [a({ speed: 1 }), b({ speed: 1, force: -1 })],
      [
        { ...rope, weld: true },
        { kind: 'spring', a: 'A', x: 4, y: 0, k: 2, extension: 0.5 },
      ],
      6,
    ),
    false,
  )
  near(iv.sample(Math.PI / 2).values.T1, 0)
  assert.equal(iv.firstSeparation(0), undefined)
})
test('I26 多个临时结合处按活动约束编号查找分离，不混用普通绳', () => {
  const iv = makeInterval(
    scene([a(), b(), rail('C', { x: 3, force: 3 })], [rope, { kind: 'rope', a: 'B', b: 'C', weld: true }]),
    true,
  )
  assert.throws(() => iv.firstSeparation(0), /接触约束/)
  near(iv.firstSeparation(1), 0)
  assert.equal(iv.firstSlack(), undefined)
})
