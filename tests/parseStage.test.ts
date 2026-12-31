import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseOffline } from '../src/core/parse'
import type { Scene } from '../src/core/types'
import { solve } from '../src/core/solve'
import { prioritized } from '../src/core/targets'

const phrases = [
  '质量2kg的小车从静止在光滑水平轨道上受向右6N拉力，2s后撤去拉力，3s时受到向左4N·s的冲量，求5s末速度和总位移。',
  '滑块在离地5m的光滑水平桌面上以3m/s向右运动，距桌边6m，滑出桌面后做平抛运动，取g=10，求落地时间和水平位移。',
  '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。各次碰撞均完全弹性，求2s末各车速度。',
  'A质量3kg在光滑水平面上；B质量2kg竖直悬挂。轻绳跨过理想定滑轮连接两物体，由静止释放，1s后剪断轻绳。取g=10，求2s末两物体速度。',
  '质量2kg的货箱从静止在水平传送带上运动，带速4m/s，动摩擦因数0.2，取g=10，求4s时速度和总位移。',
  '一质量为2kg的物块放在光滑水平面上，从静止开始受斜向右上方10N拉力，与水平面夹角30°，求3s后速度。',
  '滑块从静止沿倾角30°的光滑斜面下滑，滑行10m后转入光滑水平面，g=10，求3s末速度。',
  '水平光滑轨道上，甲车质量1kg，初始位置0m，初速度3m/s，乙车质量1kg，初始位置2m，静止，丙车质量1kg，初始位置4m，静止，所有碰撞均为完全弹性碰撞，求3秒后各车速度。',
  '质量2kg的物块在光滑水平面上从静止受4N力，速度达到6m/s时撤去外力，求5s末的位移。',
  '光滑水平轨道上，质量1kg的小车从静止受向右2N拉力，1s后撤去，再过2s施加向左3N的推力，求5s后速度。',
  '质量2kg的小车在光滑水平面上初速度2m/s，行驶4m后受到向左6N·s的冲量，求4秒末的位置。',
  '质量1kg的铁块在光滑水平面上向右以4m/s滑动，滑行6m后进入粗糙区域，动摩擦因数0.25，取g=10，求3s末速度。',
  '质量2kg的箱子在光滑水平面上从静止受10N拉力，2s后撤去拉力，继续运动3s，求总位移。',
  '质量2kg的小车在光滑水平面上从静止受右向4N的拉力，1s后改为向左2N的恒力，求5s内的位移。',
  '水平光滑轨道上，A质量1kg，初位置0m，速度2m/s；B质量1kg，初位置2m，静止。完全弹性碰撞，A与B碰撞后对B施加向右2N的拉力，求3s末各车速度。',
  '光滑水平轨道上，小车A质量1kg，初位置0m，初速度0；小车B质量2kg，初位置3m，静止。1s时对A施加向右4N·s的冲量，所有碰撞完全弹性，求3s末速度。',
  '物块质量2kg，在动摩擦因数0.2的水平面上初速度4m/s，第一次停止时结束观察，取g=10，求路程和时间。',
  'A质量3kg在光滑水平面上；B质量2kg竖直悬挂。轻绳跨过理想定滑轮连接两物体，初始余绳0.2m，由静止释放。取g=10，求2s末两物体速度。',
  '光滑水平台面高20m，小球从左端以5m/s向右运动，台面长10m，滑出后平抛，求落地总时间，g=10。',
  '滑块离地5m，在光滑水平桌面上速度为3m/s，当x=6m时滑出桌面，取g=10，求落地时间。',
  '初速度3m/s的滑块在光滑水平轨道上运动，距挡板6m，撞墙反弹，恢复系数为0.5，求4s时位置。',
  '静止的箱子质量2kg，在水平传送带上运动，动摩擦因数0.2，带速4m/s，2s时传送带速度改为向左2m/s，求6s时速度。',
]
const checks: Array<(scene: Scene) => void> = [
  (s) => {
    assert.equal(s.duration, 5)
    assert.equal(s.bodies[0].force, 6)
    assert.deepEqual(
      s.events?.map((r) => r.when),
      [
        { kind: 'time', value: 2 },
        { kind: 'time', value: 3 },
      ],
    )
    assert.deepEqual(s.events?.[1].actions, [{ kind: 'impulse', body: 'A', impulse: -4 }])
  },
  (s) => {
    assert.equal(s.ground, true)
    assert.equal(s.bodies[0].y, 5)
    assert.equal(s.duration, undefined)
    assert.deepEqual(s.events?.[0].when, { kind: 'distance', value: 6, body: 'A' })
    assert.equal(s.events?.[0].actions[0].kind, 'launch')
  },
  (s) =>
    assert.deepEqual(s.contacts, [
      { a: 'A', b: 'B', restitution: 1 },
      { a: 'B', b: 'C', restitution: 1 },
    ]),
  (s) => {
    assert.deepEqual(s.events?.[0].actions, [{ kind: 'cut', link: s.links?.[0].id }])
    assert.equal(s.duration, 2)
  },
  (s) => {
    assert.equal(s.bodies[0].beltSpeed, 4)
    assert.equal(s.bodies[0].speed, 0)
  },
  (s) => {
    assert.ok(Math.abs(s.bodies[0].fx! - Math.sqrt(75)) < 1e-9)
    assert.ok(Math.abs(s.bodies[0].fy! - 5) < 1e-9)
  },
  (s) => {
    assert.equal(s.bodies[0].angle, -30)
    assert.deepEqual(s.events?.[0].actions, [{ kind: 'turn', body: 'A', angle: 0, mu: 0, muStatic: 0 }])
  },
  (s) =>
    assert.deepEqual(
      s.bodies.map((b) => b.id),
      ['甲', '乙', '丙'],
    ),
  (s) => assert.deepEqual(s.events?.[0].when, { kind: 'speed', body: 'A', value: 6 }),
  (s) => {
    assert.equal(s.events?.[1].after, s.events?.[0].id)
    assert.deepEqual(s.events?.[1].actions, [{ kind: 'set', body: 'A', force: -3, fx: 0, fy: 0 }])
  },
  (s) => {
    assert.deepEqual(s.events?.[0].when, { kind: 'distance', body: 'A', value: 4 })
    assert.deepEqual(s.events?.[0].actions, [{ kind: 'impulse', body: 'A', impulse: -6 }])
  },
  (s) => assert.deepEqual(s.events?.[0].actions, [{ kind: 'set', body: 'A', mu: 0.25, muStatic: 0.25 }]),
  (s) => {
    assert.equal(s.events?.[1].after, s.events?.[0].id)
    assert.deepEqual(s.events?.[1].when, { kind: 'time', value: 3 })
    assert.equal(s.events?.[1].actions[0].kind, 'end')
  },
  (s) => assert.deepEqual(s.events?.[0].actions, [{ kind: 'set', body: 'A', force: -2, fx: 0, fy: 0 }]),
  (s) => {
    assert.deepEqual(s.events?.[0].when, { kind: 'impact', a: 'A', b: 'B' })
    assert.deepEqual(s.events?.[0].actions, [{ kind: 'set', body: 'B', force: 2, fx: 0, fy: 0 }])
  },
  (s) => {
    assert.equal(s.contacts?.[0].restitution, 1)
    assert.deepEqual(s.events?.[0].actions, [{ kind: 'impulse', body: 'A', impulse: 4 }])
  },
  (s) => {
    assert.deepEqual(s.events?.[0].when, { kind: 'stop', body: 'A' })
    assert.equal(s.events?.[0].actions[0].kind, 'end')
  },
  (s) => {
    assert.equal(s.allowSlack, true)
    assert.equal(s.links?.[0].slack, 0.2)
  },
  (s) => {
    assert.equal(s.ground, true)
    assert.deepEqual(s.events?.[0].when, { kind: 'distance', value: 10, body: 'A' })
  },
  (s) => assert.deepEqual(s.events?.[0].when, { kind: 'x', body: 'A', value: 6 }),
  (s) => assert.deepEqual(s.events?.[0].actions, [{ kind: 'bounce', body: 'A', restitution: 0.5 }]),
  (s) => assert.deepEqual(s.events?.[0].actions, [{ kind: 'set', body: 'A', beltSpeed: -2 }]),
]
// Expected values come from independent piecewise constant acceleration, momentum
// conservation, and signed impulse calculations. Keys must match what the student asked for.
const expected: Array<Record<string, number>> = [
  { v: 4, s: 20 },
  { t: 3, dx: 9 },
  { v: 0, v2: 0, v3: 4 },
  { v: 4, v2: 14 },
  { v: 4, s: 12 },
  { v: 7.5 * Math.sqrt(3) },
  { v: 10 },
  { v: 0, v2: 0, v3: 3 },
  { s: 21 },
  { v: -4 },
  { x: 2, y: 0 },
  { v: 0.25 },
  { s: 40 },
  { s: 1 },
  { v: 0, v2: 6 },
  { v: -4 / 3, v2: 8 / 3 },
  { distance: 4, t: 2 },
  { v: 8, v2: 8 },
  { t: 4 },
  { t: 3 },
  { x: 3, y: 0 },
  { v: -2 },
]
function verify(scene: Scene, reference: Record<string, number>) {
  const result = solve(scene)
  const chosen = prioritized(scene, result.metrics)
  assert.deepEqual(
    chosen.map((m) => m.key),
    Object.keys(reference),
  )
  for (const m of chosen) {
    assert.ok(Math.abs(m.value - reference[m.key]) < 1e-7, m.key + ' got ' + m.value)
    assert.ok(Math.abs(result.frames.at(-1)!.values[m.key] - reference[m.key]) < 1e-7)
  }
  for (const [phase, stage] of (result.stages ?? []).entries()) {
    const first = result.frames.find((f) => f.phase === phase)
    assert.ok(first && Math.abs(first.t - stage.start) < 1e-7)
    if (!stage.before) continue
    stage.before.bodies.forEach((p, i) => {
      assert.ok(Math.hypot(p.x - first.bodies[i].x, p.y - first.bodies[i].y) < 1e-7)
    })
  }
}
for (const [i, q] of phrases.entries()) {
  test('分段提取 ' + (i + 1) + ' · ' + q, () => {
    const scene = parseOffline(q)
    assert.equal(scene.domain, 'dynamics')
    assert.equal(scene.question, q)
    checks[i](scene)
    verify(scene, expected[i])
  })
}

const compositions: [string, Record<string, number>][] = [
  [
    '质量2kg的小车从静止在光滑水平轨道上受向右6N拉力，2s后撤去6N的拉力，求5s末速度和总位移。',
    { v: 6, s: 24 },
  ],
  [
    'A质量3kg在光滑水平面上；B质量2kg竖直悬挂。轻绳跨过理想定滑轮连接两物体，由静止释放，1s后剪断轻绳，继续运动1s。取g=10，求末速度。',
    { v: 4, v2: 14 },
  ],
  [
    '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。A与B完全弹性碰撞，B与C碰撞后粘在一起，求2s时各车速度。',
    { v: 0, v2: 2, v3: 2 },
  ],
  [
    '质量2kg的冰壶在动摩擦因数0.2的水平面上，从静止受向右8N拉力，运动2s后撤去拉力，随后滑行直到停止。g=10，求总路程。',
    { distance: 8 },
  ],
  [
    '质量1kg的滑块在初始高度为5m的光滑水平轨道上由静止受4N推力，1s后撤去，累计滑行6m后飞出，g=10，求落地时间。',
    { t: 3 },
  ],
  [
    '质量2kg的小车在光滑水平面上以初速度3m/s运动，1s后受到向右6N·s的冲量，再过2s施加向左4N的推力，求4s末速度。',
    { v: 4 },
  ],
  ['质量1kg物体在光滑水平面上初速1m/s，2s后改为受到一个向右4N的推力，求3s末速度。', { v: 5 }],
  [
    '在离地10m的水平传送带上，带速4m/s，质量2kg的货箱从静止开始运动，动摩擦因数0.2，到传送带边缘距离6m，飞出后做平抛，g=10，求落地时速度。',
    { v: Math.sqrt(216), vx: 4, vy: -10 * Math.sqrt(2) },
  ],
  [
    '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。A与B完全弹性碰撞，B与C碰撞后粘在一起，求2s时C的速度和B的位移。',
    { v3: 2, s2: 4.5 },
  ],
]
for (const [question, reference] of compositions)
  test('组合解析与数值核对 · ' + question, () => verify(parseOffline(question), reference))

const invalid = [
  '质量2kg的小车从静止在光滑水平轨道上受向右6N拉力，2s后撤去3N的拉力，求5s末速度和总位移。',
  '质量2kg的小车从静止在光滑水平轨道上受向右6N拉力，2s后撤去拉力，3s时撤去推力，求5s末速度和总位移。',
  '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。A与B完全弹性碰撞，求2s时各车速度。',
  '质量1kg的滑块在初始高度为5m的光滑水平轨道上由静止受4N推力，1s后撤去，滑行6m后飞出，g=10，求落地时间。',
  '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。A与B完全弹性碰撞，B与C碰撞后粘在一起，求2s时未声明物体D的速度。',
  '在离地10m的水平传送带上，带速4m/s，质量2kg的货箱从静止开始运动，动摩擦因数0.2，到传送带边缘距离6m，飞出后做平抛，g=10，求飞行时间。',
  '一只小车从静止在光滑水平面上运动，受到4N拉力，1s后撤去，求3s末的速度。',
  '质量1kg的物块从静止在光滑水平面上受3N恒力，1s后撤去拉力，求位移。',
  '质量1kg的小车在光滑水平面上静止，1s后受到2N的冲量，求3s后速度。',
  '质量1kg的小车在光滑水平面上静止，1s后受到2N·s的冲量，求3s后速度。',
  '质量1kg的小车在光滑水平面上静止，4s后受到向左2N·s的冲量，求3s后速度。',
  '质量2kg的物块在光滑水平面上初速度1m/s，1s后撤去拉力，求3s后的速度。',
  '质量2kg的物块在光滑水平面上初速度1m/s，1s后受到向左2N·s的冲量，2s后受到向右1N·s的冲量，求4s时位置。',
  '滑块在光滑水平桌面上以2m/s运动，距桌边1m，滑出后平抛，求落地时间。',
  '滑块在离地5m的光滑水平桌面上以3m/s运动，滑出桌面后做平抛运动，求落地时间。',
  '物体在粗糙斜面滑行5m后进入光滑水平面，求3s后速度。',
  '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。发生连环碰撞，求2s末各车速度。',
  '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置2m，静止。各次碰撞均完全弹性，求2s末速度。',
  '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m。各次碰撞均完全弹性，求2s末各车速度。',
  '质量2kg的小车A在光滑水平面上从静止开始运动，1s时对B施加向右2N·s冲量，求3s时速度。',
  '质量2kg的小车A在光滑水平面上从静止开始运动，1s时对A施加向右2N·s冲量，另有5V电压，求3s时速度。',
  'A质量2kg在光滑水平面上；B质量1kg竖直悬挂。理想定滑轮跨轻绳由静止释放，剪断轻绳，求2s末速度。',
  '质量2kg的小车在光滑水平面上从静止受斜拉力5N，2s时撤去拉力，求3s末速度。',
]
for (const q of invalid) test('分段拒绝 · ' + q, () => assert.throws(() => parseOffline(q)))
