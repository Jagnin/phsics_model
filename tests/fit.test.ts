import test from 'node:test'
import { strict as assert } from 'node:assert'
import { fit, type FitRequest } from '../src/core/fit'
import { solve } from '../src/core/solve'
import { fields } from '../src/params'
import type { Body, Scene } from '../src/core/types'

const body = (id: string, x: number, other: Partial<Body> = {}): Body => ({
  id,
  x,
  mass: 1,
  kind: 'rail',
  speed: 0,
  angle: 0,
  ...other,
})
const scene = (bodies: Body[], other: Partial<Scene> = {}): Scene => ({
  title: '参数反推',
  question: '根据观测量求未知参数。',
  domain: 'dynamics',
  duration: 2,
  gravity: 10,
  bodies,
  ...other,
})
const impact = scene([body('A', 0, { mass: 2, speed: 8 }), body('B', 4, { mass: 2 })], {
  contacts: [{ a: 'A', b: 'B', restitution: 0.75 }],
  targets: ['v', 'v2'],
})
const smooth = scene([body('A', 0, { speed: 1, mu: 0 })])
function request(
  s: Scene,
  path: string,
  metric: string,
  target: number,
  min: number,
  max: number,
): FitRequest {
  return { scene: s, path, metric, target, min, max }
}
const valid = request(smooth, 'bodies.0.speed', 's', 4, -3, 8)
const near = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-7 * Math.max(1, Math.abs(b)), `${a} ≠ ${b}`)
function check(q: FitRequest, expected: number) {
  const original = structuredClone(q)
  const r = fit(q)
  assert.deepEqual(q, original)
  assert.notEqual(r.scene, q.scene)
  assert.ok(r.evaluations >= 15 && r.evaluations <= 55)
  assert.ok(r.value >= q.min && r.value <= q.max)
  near(r.value, expected)
  near(r.measured, q.target)
  const forward = solve(r.scene).metrics.find((m) => m.key === q.metric)!
  near(forward.value, q.target)
  assert.equal(r.measured, forward.value)
  near(fields(r.scene, q.scene).find((f) => f.path === q.path)!.value, expected)
  return r
}

test('P01 两车正碰，用第二辆车碰后速度反求其质量，并保留原题的其他目标', () => {
  // v₂=(1+e)m₁u₁/(m₁+m₂)=28/(2+m₂).
  const result = check(request(impact, 'bodies.1.mass', 'after.impact1.v2', 5.6, 0.5, 7), 3)
  assert.deepEqual(result.scene.targets, ['v', 'v2', 'after.impact1.v2'])
})
test('P02 用首次碰撞的时间反推初速度', () => {
  check(request(impact, 'bodies.0.speed', 'at.impact1', 0.8, 3, 9), 5)
})
test('P03 同一事件的两侧分开测量，冲量后速度与冲量前速度不能混用', () => {
  const s = scene([body('A', 0, { mass: 2, force: 4 })], {
    events: [
      {
        id: '反冲',
        when: { kind: 'time', value: 1.5 },
        actions: [{ kind: 'impulse', body: 'A', impulse: -4 }],
      },
    ],
  })
  check(request(s, 'bodies.0.force', 'before.反冲.v', 4.5, 2, 9), 6)
  check(request(s, 'events.0.actions.0.impulse', 'after.反冲.v', 0.25, -7, -1), -5.5)
})
test('P04 根据剪绳前一刻的速度反推操作时刻，独立解析解为 v=2sin(t)', () => {
  const s = scene([body('A', 0), body('B', 3)], {
    duration: 1.2,
    links: [
      { id: '绳', kind: 'rope', a: 'A', b: 'B' },
      { kind: 'spring', a: 'B', x: 9, y: 0, k: 2, extension: 2 },
    ],
    events: [{ id: '剪绳', when: { kind: 'time', value: 0.5 }, actions: [{ kind: 'cut', link: '绳' }] }],
  })
  check(request(s, 'events.0.when.value', 'before.剪绳.v', 2 * Math.sin(0.743), 0.2, 1), 0.743)
})
test('P05 用停止路程反推斜面接水平面后的摩擦因数', () => {
  // v² at the slope foot = 2 g h = 50; horizontal distance = 2.5/μ.
  const s = scene([body('A', 0, { angle: -30, y: 2.5 })], {
    duration: 10,
    events: [
      {
        id: '坡底',
        when: { kind: 'distance', body: 'A', value: 5 },
        actions: [{ kind: 'turn', body: 'A', angle: 0, mu: 0.2 }],
      },
      { id: '停车', after: '坡底', when: { kind: 'stop', body: 'A' }, actions: [{ kind: 'end' }] },
    ],
  })
  check(request(s, 'events.0.actions.0.mu', 'distance', 15, 0.12, 0.55), 0.25)
})
test('P06 参数面板的正倾角映射到沿坡向下的负模型角度', () => {
  const r = check(request(scene([body('A', 0, { angle: -25 })]), 'bodies.0.angle', 'v', 10, 5, 55), 30)
  near(r.scene.bodies[0].angle!, -30)
})
test('P07 改变轻绳一端初速度时，同步改变其余受约束初速度', () => {
  const s = scene([body('A', 0, { speed: 2 }), body('B', 3, { speed: 2 })], {
    links: [{ kind: 'rope', a: 'A', b: 'B' }],
  })
  const r = check(request(s, 'bodies.0.speed', 's2', 6, 1, 6), 3)
  near(r.scene.bodies[1].speed!, 3)
})
test('P08 纯匀速轨道可选带符号初速度，端点目标也能回代', () => {
  check(valid, 2)
  check({ ...valid, target: -6 }, -3)
  check({ ...valid, target: 16 }, 8)
})
test('P09 独立碰撞模块通过恢复系数回代碰后速度', () => {
  const s: Scene = {
    domain: 'collision',
    title: '正碰',
    question: '求碰撞恢复系数。',
    bodies: [
      { id: 'A', x: 0, velocity: 4, mass: 1 },
      { id: 'B', x: 2, velocity: 0, mass: 1 },
    ],
    restitution: 0.5,
  }
  check(request(s, 'restitution', 'v1', 0.8, 0, 1), 0.6)
})
test('P10 水平滑行速度含有摩擦力，观测量随摩擦因数严格递减', () => {
  const s = scene([body('A', 0, { speed: 10, mu: 0.15 })])
  check(request(s, 'bodies.0.mu', 's', 16, 0, 0.4), 0.2)
})
test('P11 拒绝对质量无响应的匀速路程以及停车后形成的平台', () => {
  assert.throws(() => fit(request(smooth, 'bodies.0.mass', 's', 2, 0.5, 5)), /平台|不变/)
  const stopped = scene([body('A', 0, { speed: 1, mu: 0.5 })])
  assert.throws(() => fit(request(stopped, 'bodies.0.mu', 'v', 0, 0.15, 0.8)), /平台|不变/)
})
test('P12 带正负号的两个速度可对应同一动能，拒绝非单调双根', () => {
  assert.throws(() => fit({ ...valid, metric: 'K', target: 2 }), /不单调|多个解/)
})
test('P13 观察期内碰撞从发生变成未发生，拒绝跨事件分支反求', () => {
  assert.throws(() => fit(request(impact, 'bodies.0.speed', 'x2', 10, 0.5, 6)), /顺序|分支/)
})
test('P14 即使末速度关于力作用时间单调，也不能跨过两个事件互换次序的点', () => {
  const s = scene([body('A', 0, { force: 2 })], {
    events: [
      { id: '撤力', when: { kind: 'time', value: 0.8 }, actions: [{ kind: 'set', body: 'A', force: 0 }] },
      { id: '冲量', when: { kind: 'time', value: 1 }, actions: [{ kind: 'impulse', body: 'A', impulse: 1 }] },
    ],
  })
  assert.throws(() => fit(request(s, 'events.0.when.value', 'v', 3, 0.2, 1.7)), /顺序|分支/)
})
test('P15 缺少事件、未知目标、越界目标或区间内存在非法模型应明确拒绝', () => {
  assert.throws(() => fit(request(impact, 'bodies.1.mass', 'before.impact3.v2', 1, 0.5, 5)), /观测|事件/)
  assert.throws(() => fit({ ...valid, metric: 'unknown' }), /观测/)
  assert.throws(() => fit({ ...valid, target: 30 }), /范围/)
  assert.throws(
    () => fit(request(scene([body('A', 0, { fy: 1 })]), 'bodies.0.fy', 'N', 4, 0, 15)),
    /脱离|支持力/,
  )
})
test('P16 只允许面板列出的数值路径，拒绝参数截断、超限和非有限输入', () => {
  for (const extra of [
    { min: -11 },
    { max: 22 },
    { max: -3 },
    { min: 2, max: 2 + 1e-13 },
    { target: NaN },
    { max: Infinity },
    { path: 'bodies.0.__proto__.speed' },
    { path: 'bodies.0.id' },
    { path: '__proto__.polluted' },
  ])
    assert.throws(() => fit({ ...valid, ...extra }), /区间|范围|路径|限|精度/)
})
test('P17 质量接近零的区间中输出过于陡峭，不能把近似跳变当成可信根', () => {
  const s = scene([body('A', 0, { mass: 0.09, force: 1 })])
  assert.throws(() => fit(request(s, 'bodies.0.mass', 'a', 100, 0.0001, 0.27)), /跳变|陡峭/)
})
test('P18 固定时刻前后力的改变可由末位移反推，事件目标缺失时不能假定已触发', () => {
  const s = scene([body('A', 0)], {
    events: [
      { id: '启动', when: { kind: 'time', value: 1 }, actions: [{ kind: 'set', body: 'A', force: 3 }] },
    ],
  })
  check(request(s, 'events.0.actions.0.force', 's', 2.3, 1, 8), 4.6)
  assert.throws(() => fit(request(s, 'events.0.when.value', 'after.启动.a', 3, 0.3, 3)), /观测|事件/)
})

test('P19 跨越十亿量级的加速度区间不能掩盖微小目标或将界外目标截为零', () => {
  const s = scene([body('A', 0, { mass: 1e-9, force: 0 })])
  const q = request(s, 'bodies.0.force', 'a', 0.05, 0, 1)
  const result = check(q, 5e-11)
  near(result.value * 1e11, 5)
  assert.throws(() => fit({ ...q, target: -0.05 }), /范围/)
})
