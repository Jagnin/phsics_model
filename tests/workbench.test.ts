import test from 'node:test'
import assert from 'node:assert/strict'
import { audit, examples, intro, nearest, solve } from '../src/core/solve'
import { prioritized } from '../src/core/targets'
import { parseOffline } from '../src/core/parse'
import { fields, patch } from '../src/Parameters'
import { geometry } from '../src/scene/geometry'

test('离线反求测速车的初速度和加速度，回代最后一帧', () => {
  const q = '一辆测试车沿水平轨道做匀加速直线运动，4 s 内的位移为 24 m，末速度为 10 m/s。求初速度和加速度。'
  const s = parseOffline(q)
  assert.equal(s.bodies[0].speed, undefined)
  const r = solve(s)
  assert.deepEqual(
    prioritized(s, r.metrics)
      .slice(0, 2)
      .map((m) => m.key),
    ['v0', 'a'],
  )
  assert.equal(r.frames[0].values.v, 2)
  assert.equal(r.frames[0].values.a, 2)
  assert.ok(Math.abs(r.frames.at(-1)!.values.s - 24) < 1e-10)
})
test('离线速度和位移约束反求时间并保留多个根的歧义', () => {
  const s = parseOffline('水平直线上做匀变速运动，初速度为4m/s，加速度为-2m/s²，位移为3m，求时间。')
  assert.throws(() => solve(s), /两个正时间/)
})
test('匀减速货运列车的路程与平均速率', () => {
  const s = parseOffline(
    '水平铁路上列车初速度为72km/h，做匀减速直线运动，加速度大小为2m/s²，求6秒内的路程和平均速率。',
  )
  const result = solve(s)
  assert.ok(Math.abs(result.frames.at(-1)!.values.distance - 84) < 1e-10)
  assert.ok(Math.abs(result.frames.at(-1)!.values.avgSpeed - 14) < 1e-10)
})
test('目标字段不能把线速度指定成从未计算的量', () => {
  assert.throws(() => solve({ ...intro, targets: ['unknown'] }), /所求量/)
  assert.throws(() => solve({ ...intro, targets: ['a', 'a'] }), /targets/)
  const scene = { ...intro, targets: ['v', 'a'] }
  const r = solve(scene)
  assert.deepEqual(
    prioritized(scene, r.metrics).map((m) => m.key),
    ['v', 'a'],
  )
})
test('超出支持范围的外力、未知字段和错配量纲均被拒绝', () => {
  assert.throws(() => parseOffline('2kg的箱子从静止开始在光滑水平面上受斜拉力10N，求3s末速度。'), /分力/)
  assert.throws(() => solve({ ...intro, airDrag: 0.3 }), /不支持字段/)
  assert.throws(() => solve({ ...intro, units: { mass: 'kg', mu: 'm' } }), /单位不匹配/)
  assert.doesNotThrow(() => solve({ ...intro, units: { mass: 'kg', mu: '1', gravity: 'm\/s^2' } }))
})
test('修改绳端初速度按方向比传递，原始对象不变', () => {
  const scene = {
    ...intro,
    duration: 0.2,
    bodies: [
      { id: 'a', kind: 'rail' as const, speed: 0, mass: 3, angle: 90, x: 0 },
      { id: 'b', kind: 'rail' as const, speed: 0, mass: 2, angle: 90, x: 1 },
    ],
    links: [{ kind: 'rope' as const, a: 'a', b: 'b', ratio: -1 as const }],
  }
  const f = fields(scene, scene).find((f) => f.path === 'bodies.0.speed')!
  const after = patch(scene, f, 1.5)
  assert.equal(after.bodies[1].speed, -1.5)
  assert.equal(scene.bodies[1].speed, 0)
  const r = solve(after),
    space = geometry(after, r)
  const lengths = r.frames.map((frame) => {
    const l = space.joins[0]
    return space.locate(frame, 0).distanceTo(l.via[0]) + space.locate(frame, 1).distanceTo(l.via[1])
  })
  assert.ok(Math.max(...lengths) - Math.min(...lengths) < 1e-9)
})
test('把非有限读数、错误矢量和末帧漂移注入副本，校验器停止出图', () => {
  const r = solve(intro)
  const bad = structuredClone(r)
  bad.frames[11].values.s = NaN
  assert.throws(() => audit(intro, bad), /读数/)
  const force = structuredClone(r)
  force.frames[0].bodies[0].forces[0].fx += 1
  assert.throws(() => audit(intro, force), /受力/)
  const drift = structuredClone(r)
  drift.frames.at(-1)!.values.v += 1
  assert.throws(() => audit(intro, drift), /末帧/)
})
test('全库逐帧定位、三维坐标和边界时刻与求解器相符', () => {
  for (const scene of examples) {
    const before = JSON.stringify(scene),
      result = solve(scene)
    assert.equal(JSON.stringify(scene), before)
    const { frames } = result
    if (!frames.length) continue
    const space = geometry(scene, result)
    assert.ok(Number.isFinite(space.span) && space.span > 0)
    assert.equal(nearest(frames, -1), 0)
    assert.equal(nearest(frames, Infinity), frames.length - 1)
    for (const [i, f] of frames.entries()) {
      assert.equal(nearest(frames, f.t), i)
      f.bodies.forEach((b, j) => {
        const p = space.paths[j][i]
        const offset = scene.domain === 'collision' ? (j === 0 ? -1 : 1) * space.sizes[j] * 0.55 : 0
        assert.ok(Math.abs(p.x - offset - b.x) <= space.span * 1e-10)
        assert.ok(Math.abs(p.y - b.y) <= space.span * 1e-10)
        if (scene.domain === 'spatial') assert.ok(Math.abs(p.z - b.z!) <= space.span * 1e-10)
      })
    }
  }
})
