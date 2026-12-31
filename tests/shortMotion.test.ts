import { test } from 'node:test'
import assert from 'node:assert/strict'
import { interpretOffline } from '../src/core/parse'
import { solve } from '../src/core/solve'
import { prioritized } from '../src/core/targets'

function answer(text: string, key: string, expected: number, unit: string) {
  const input = interpretOffline(text)
  assert.equal(input.kind, 'scene')
  const { scene } = input
  const result = solve(scene)
  const metrics = prioritized(scene, result.metrics)
  assert.equal(metrics.length, 1)
  assert.equal(metrics[0].key, key)
  assert.equal(metrics[0].unit, unit)
  assert.ok(Math.abs(metrics[0].value - expected) < 1e-8)
  return { scene, result, end: result.frames.at(-1)! }
}

const incline =
  '一木块质量3kg，正沿倾角37°的斜面下滑，动摩擦因数0.25。g=10m/s²，sin37°=0.6，cos37°=0.8。求木块的加速度大小。'
test('按题设三角值投影重力，只求初态时标明未知初速的示意边界', () => {
  const { scene, result } = answer(incline, 'initial.a', 4, 'm/s²')
  assert.match(scene.title, /初速未知/)
  assert.match(scene.title, /三角值/)
  const f = result.frames[0].values
  assert.ok(Math.abs(f.N - 24) < 1e-8)
  assert.ok(Math.abs(f.f + 6) < 1e-8)
})
test('另一组斜面几何和时长使用同一求解器，保留已给初速', () => {
  const { scene, end } = answer(
    '一滑块沿倾角为53°的斜面以2m/s向下滑动，μ=0.5，取g=10，cos(53°)=0.6，sin(53°)=0.8，求2s后的速度。',
    'v',
    12,
    'm/s',
  )
  assert.equal(scene.bodies[0].speed, 2)
  assert.ok(Math.abs(end.values.s - 14) < 1e-8)
})
const horizontal =
  '小球从离水平地面19.6m高的平台边缘以7.5m/s的初速度水平抛出。忽略空气阻力，重力加速度取9.8m/s²。小球落地时距抛出点正下方的地面点多远？'
test('以正下方为横坐标基准，平抛到落地终止', () => {
  const { scene, end } = answer(horizontal, 'x', 15, 'm')
  assert.equal(scene.ground, true)
  assert.equal(scene.duration, undefined)
  assert.equal(scene.bodies[0].y, 19.6)
  assert.ok(Math.abs(end.t - 2) < 1e-8)
  assert.ok(Math.abs(end.bodies[0].y) < 1e-8)
})
test('距水平地面的高度可换算，保留水平射程的单位', () => {
  answer('从距水平地面500厘米的平台以速度18km/h平抛小球，g=10，求小球落地时的水平距离。', 'x', 5, 'm')
})
const crash =
  '在光滑水平直轨道上，质量为0.4kg的甲车以3m/s向右运动，质量为0.2kg的乙车以1.5m/s向左运动。两车迎面相撞后粘在一起，求碰后两车的共同速率。'
test('正碰以接触时空点为原点，不臆造碰前间距', () => {
  const { scene, result } = answer(crash, 'commonSpeed', 1.5, 'm/s')
  assert.deepEqual(
    scene.bodies.map((b) => [b.id, b.x, b.velocity]),
    [
      ['甲', 0, 3],
      ['乙', 0, -1.5],
    ],
  )
  assert.equal(scene.restitution, 0)
  assert.ok(result.frames.every((f) => f.bodies.every((b) => Math.abs(b.vx - 1.5) < 1e-10)))
  assert.match(result.steps[0].text, /碰后/)
})
test('物体出场顺序与空间顺序不同，向左运动的速度带符号，速率取非负值', () => {
  const q =
    '光滑水平轨道上，甲车质量2kg，以4m/s向左运动；乙车质量1kg，向右速度2m/s。两车完全非弹性碰撞，求共同速度。'
  const { scene } = answer(q, 'commonVelocity', -2, 'm/s')
  assert.deepEqual(
    scene.bodies.map((b) => b.id),
    ['乙', '甲'],
  )
  answer(q.replace('共同速度', '共同速度的大小'), 'commonSpeed', 2, 'm/s')
})
test('总动量为零的粘连碰撞，零速率仍是有效答案', () => {
  const { end } = answer(crash.replace('1.5m/s', '6m/s'), 'commonSpeed', 0, 'm/s')
  assert.deepEqual([end.values.v1, end.values.v2], [0, 0])
})
test('静止靶与同向追碰也按碰前速度和质量绑定', () => {
  answer(
    '光滑水平面上，甲球质量200g，以3m/s向右运动；乙球质量400g，静止。两球正碰后黏合，求共同速度。',
    'commonVelocity',
    1,
    'm/s',
  )
  answer(
    '光滑水平轨道上，A质量1kg，向右速度2m/s；B质量3kg，向右速度6m/s。两车碰撞后粘连，求共同速率。',
    'commonSpeed',
    5,
    'm/s',
  )
})
for (const text of [
  incline.replace('cos37°=0.8', 'cos53°=0.8'),
  incline.replace('0.6', '0.9'),
  incline.replace('0.8', '0.8kg'),
  incline.replace('0.25', '0.9'),
  incline.replace('加速度大小', '2s后位移'),
  horizontal.replace('水平地面19.6m高', '水平位移19.6m'),
  horizontal.replace('正下方的地面点', ''),
  crash.replace('向左', '向右'),
  crash.replace('向左', ''),
  crash.replace('粘在一起', '不粘在一起'),
  crash.replace('共同速率', '相遇时刻'),
  crash.replace('共同速率', '共同速率和动能损失'),
  crash.replace('相撞后粘在一起', '完全弹性碰撞'),
  crash.replace('0.4kg', '0.4m'),
]) {
  test('不可靠条件拒算 ' + text, () => assert.throws(() => interpretOffline(text)))
}
