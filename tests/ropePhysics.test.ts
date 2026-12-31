import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import type { Scene, XYZ, Rope3, Body } from '../src/core/types'
import { solve } from '../src/core/solve'
import { initialRopePath } from '../src/core/ropePath'
import { ropeExamples } from '../src/core/ropeExamples'
import { Space } from '../src/core/spatialForces'

function ex(i: number) {
  const s = structuredClone(ropeExamples[i])
  delete s.targets
  return s
}
function near(x: number, y: number, e = 1e-7) {
  assert.ok(Number.isFinite(x) && Math.abs(x - y) <= e * Math.max(1, Math.abs(y)), x + ' ≠ ' + y)
}
function ball(id: string, center: XYZ, mass = 1, linear: XYZ = [0, 0, 0]): Body {
  return { id, solid: 'sphere', mass, center, linear, angular: [0, 0, 0], radius: 0.2 }
}
function scene(bodies: Body[], rope: Rope3): Scene {
  return {
    domain: 'spatial',
    title: '验算绳路',
    question: '求张力',
    gravity: 0,
    duration: 0.25,
    bodies,
    ropes: [rope],
  }
}
const point = (p: XYZ) => new V(...p)
function run(s: Scene) {
  const initial = structuredClone(s)
  const result = solve(s)
  assert.deepEqual(s, initial)
  for (const f of result.frames) {
    const { energy, loss, Q, Qr, Qd, W } = f.values
    near(energy + loss + Q + Qr + Qd - W, (result.stages![0].before ?? result.frames[0]).values.energy, 1e-5)
    assert.equal(s.ropes?.length, f.ropePaths!.length)
    let stored = 0
    s.ropes!.forEach((r, index) => {
      const k = index + 1,
        data = f.ropePaths![index]
      const { segments, arcs } = data
      assert.equal(r.id, data.id)
      assert.equal(r.points.length - 1, segments.length)
      let measured = segments.reduce((a, p) => a + point(p.a).distanceTo(point(p.b)), 0),
        wrap = 0
      for (const arc of arcs) {
        const n = point(arc.axis)
        near(n.length(), 1)
        const start = point(arc.start).sub(point(arc.center)),
          end = point(arc.end).sub(point(arc.center))
        for (const v of [start, end]) {
          near(v.length(), arc.radius)
          near(n.dot(v), 0)
        }
        const entry = segments[arc.point - 1],
          exit = segments[arc.point]
        const first = point(entry.b).sub(point(entry.a)).normalize()
        const last = point(exit.b).sub(point(exit.a)).normalize()
        near(first.dot(start), 0)
        near(last.dot(end), 0)
        near(n.clone().cross(start).normalize().dot(first), 1)
        near(n.clone().cross(end).normalize().dot(last), 1)
        near(start.clone().applyAxisAngle(n, arc.angle).distanceTo(end), 0)
        near(point(entry.b).distanceTo(point(arc.start)), 0)
        near(point(exit.a).distanceTo(point(arc.end)), 0)
        measured += arc.radius * arc.angle
        wrap += arc.angle
      }
      near(data.length, measured)
      near(f.values['path' + k], measured)
      near(f.values['wrap' + k], wrap)
      const extension = Math.max(0, measured - r.length)
      near(f.values['slack' + k], Math.max(0, r.length - measured))
      assert.ok(f.values['tension' + k] >= -1e-8)
      if (r.k) {
        near(f.values['tension' + k], r.k * extension)
        near(f.values['stretch' + k], extension)
        near(f.values['ropeU' + k], (r.k * extension ** 2) / 2)
        stored += (r.k * extension ** 2) / 2
      } else {
        near(extension, 0, 2e-6)
        if (r.length - measured > 2e-6) near(f.values['tension' + k], 0)
      }
    })
    near(f.values.Urope, stored)
  }
  return {
    result,
    last: result.frames.at(-1)!.values,
    metrics: Object.fromEntries(result.metrics.map((m) => [m.key, m.value])),
  }
}

test('绳路 R01 · 定滑轮逐帧复算切点、半圆、速度及张力', () => {
  const { result } = run(ropeExamples[0])
  for (const { t, values: v, ropePaths } of result.frames) {
    near(v.vy, 5 * t)
    near(v.vy2, -5 * t)
    near(v.tension1, 15)
    near(v.wrap1, Math.PI)
    near(v.path1, 4 + Math.PI / 2)
    const arc = ropePaths![0].arcs[0]
    near(arc.start[0], -0.5)
    near(arc.end[0], 0.5)
  }
})
test('绳路 R02 · 两轮内公切线和双倍位移比，组件收到两处拉力', () => {
  const { result } = run(ropeExamples[1])
  for (const { t, values: v, bodies, ropePaths } of result.frames) {
    near(v.vy, -4 * t)
    near(v.vy2, 8 * t)
    near(v.tension1, 18)
    near(v.dy2, -2 * v.dy)
    near(v.wrap1, 2 * Math.PI)
    near(v.path1, 6 + Math.PI)
    near(ropePaths![0].arcs[0].center[1], v.y)
    const forces = bodies[0].forces.filter((f) => f.label === 'T')
    assert.equal(forces.length, 2)
    near(forces[0].at![0], -0.5)
    near(forces[1].at![0], 0.5)
    near(v.omega, 0)
  }
})
test('绳路 R03 · 空间正交轮的两段 90° 包角，速度转向第三轴', () => {
  const { result, last } = run(ropeExamples[2])
  for (const arc of result.frames[0].ropePaths![0].arcs) near(arc.angle, Math.PI / 2)
  near(last.vy, -1)
  near(last.vz2, 1)
  near(last.vy2, 0)
  near(last.tension1, 1)
  near(last.W, 1)
})
test('绳路 R04 · 松绳进入拉伸再卸载，逐帧验证解析简谐解，无瞬时张力冲量', () => {
  const { result, metrics } = run(ropeExamples[3])
  near(metrics['at.tight1'], 0.25)
  near(metrics['at.loose1'], 0.25 + Math.PI / 10)
  for (const { t, values: v } of result.frames) {
    const phase = Math.min(Math.PI, Math.max(0, 10 * (t - 0.25)))
    near(v.stretch1, 0.1 * Math.sin(phase))
    near(v.tension1, 10 * Math.sin(phase))
    near(v.vy, -Math.cos(phase))
    near(v.ropeU1, 0.5 * Math.sin(phase) ** 2)
    near(v.ropeJ1, 0)
    near(v.loss, 0)
  }
})
test('绳路 R05 · 横向初速使包角变化，支路长度和总能守恒', () => {
  const s = ex(0)
  s.bodies[0].linear = [0.7, 0, 0]
  const { last } = run(s)
  assert.ok(Math.abs(last.wrap1 - Math.PI) > 0.05)
  near(last.path1, s.ropes![0].length)
  near(last.energy, 0.245)
})
test('绳路 R06 · 两端点受重力，滑轮由铰链固定，重端同时压地', () => {
  const s = ex(0)
  s.bodies[0].mass = 3
  s.bodies[1].mass = 1
  const wheel = ball('轮', [0, 2, 0], 0.5)
  wheel.angular = [0, 0, 3]
  s.bodies.push(wheel)
  s.ropes![0].points[1] = { body: '轮', radius: 0.5, axis: [0, 0, 1], sense: -1 }
  s.joints = [{ id: '铰链', kind: 'hinge', a: '轮', anchor: [0, 2, 0], axisA: [0, 0, 1], axisB: [0, 0, 1] }]
  s.surfaces = [{ id: '地', kind: 'plane', origin: [0, -0.14, 0], axis: [0, 1, 0] }]
  s.pairs = [{ a: '甲', b: '地', mu: 0, restitution: 0 }]
  const { last } = run(s)
  near(last.tension1, 10)
  near(last.N1, 20)
  near(last.jointF1, 25)
  near(last.wz3, 3)
})
test('绳路 R07 · 随动轮偏心安装，按切入切出点恢复真实力矩', () => {
  const s = scene([ball('轮', [0, 0, 0], 2)], {
    id: '绳',
    length: 1.9 + 0.4 * Math.PI,
    k: 10,
    points: [
      { anchor: [-0.2, 1, 0] },
      { body: '轮', local: [0.2, 0, 0], radius: 0.4, axis: [0, 0, 1], sense: 1 },
      { anchor: [0.6, 1, 0] },
    ],
  })
  const f = run(s).result.frames[0]
  near(f.values.tension1, 1)
  near(f.values.ay, 1)
  near(f.values.alphaz, 12.5)
  near(f.values.Urope, 0.05)
})
test('绳路 R08 · 两自由球间预拉弹性绳，松弛后的两端速度与动量', () => {
  const s = scene([ball('甲', [-0.6, 0, 0]), ball('乙', [0.6, 0, 0])], {
    id: '绳',
    length: 1,
    k: 50,
    points: [{ body: '甲' }, { body: '乙' }],
  })
  const { last, metrics } = run(s)
  near(metrics['at.loose1'], Math.PI / 20)
  near(last.vx, 1)
  near(last.vx2, -1)
  near(last.px, 0)
  near(last.tension1, 0)
})
test('绳路 R09 · 仅改变绕向即可同时改变两条切线和长弧', () => {
  const s = ex(0),
    r = s.ropes![0],
    left = s.bodies[0]
  left.center = [-2, 2, 0]
  s.bodies[1].center = [0, 0, 0]
  const a = initialRopePath(s, r)
  r.points[1].sense = 1
  const b = initialRopePath(s, r)
  near(a.segments.length, 2)
  const tangent = Math.sqrt(3.75)
  for (const path of [a, b]) {
    near(path.length, 2 * tangent + 0.5 * path.arcs[0].angle)
    assert.ok(path.arcs[0].angle > 0 && path.arcs[0].angle < 2 * Math.PI)
  }
  near(Math.abs(a.arcs[0].angle - b.arcs[0].angle), Math.PI)
})
test('绳路 R10 · 变化包角下的路径速度与加速度偏置用中心差分核对', () => {
  const s = ex(0)
  s.bodies[0].linear = [1, 0.2, 0]
  s.bodies[1].linear = [-0.7, 0.6, 0]
  const world = new Space(s),
    row = world.rig(world.start).ropes[0]
  function gap(t: number) {
    const shifted = structuredClone(s)
    for (const b of shifted.bodies) b.center = point(b.center!).addScaledVector(point(b.linear!), t).toArray()
    return s.ropes![0].length - initialRopePath(shifted, s.ropes![0]).length
  }
  const h = 0.0002
  near(row.speed, (gap(h) - gap(-h)) / (2 * h))
  near(row.bias, (gap(h) + gap(-h) - 2 * gap(0)) / (h * h), 2e-7)
})
test('绳路 R11 · 以刚体局部 Y 轴作为轮轴，经 90° 姿态变换对准世界 Z', () => {
  const s = ex(1),
    q = Math.SQRT1_2
  s.ropes![0].points[1].axis = [0, 1, 0]
  s.bodies[0].quaternion = [q, 0, 0, q]
  const { last } = run(s)
  near(last.tension1, 18)
  near(last.dy, -0.5)
})
test('绳路 R12 · 通过半圆的不可伸长绳绷紧时只消除伸长速度分量', () => {
  const s = ex(0)
  s.gravity = 0
  s.bodies[0].linear = [0, -2, 0]
  s.ropes![0].length += 0.4
  const { metrics, last } = run(s)
  near(metrics['at.tight1'], 0.2)
  near(last.vy, -0.5)
  near(last.vy2, 0.5)
  near(last.ropeJ1, 1.5)
  near(last.loss, 1.5)
})
test('绳路 R13 · 含点导向和弹性绳的联立，两个不同刚度对同一物体受力抵消', () => {
  const s = scene([ball('A', [0, 0, 0])], {
    id: '左',
    length: 1.5,
    k: 4,
    points: [{ body: 'A' }, { anchor: [-1, 0, 0] }, { anchor: [-1, 1, 0] }],
  })
  s.ropes!.push({ id: '右', length: 0.75, k: 8, points: [{ body: 'A' }, { anchor: [1, 0, 0] }] })
  const { last } = run(s)
  near(last.Urope, 0.75)
  near(last.tension1, 2)
  near(last.tension2, 2)
  near(last.x, 0)
})
const unsupported: [string, (s: Scene, r: Rope3) => void, RegExp][] = [
  ['绳端标轮', (_, r) => Object.assign(r.points[0], { radius: 0.2, axis: [0, 0, 1], sense: 1 }), /中间/],
  ['轮轴为零', (_, r) => (r.points[1].axis = [0, 0, 0]), /轮轴|轴向/],
  ['漏掉绕向', (_, r) => delete r.points[1].sense, /绕/],
  ['负半径', (_, r) => (r.points[1].radius = -1), /半径/],
  ['绳路不在轮槽平面内', (s) => (s.bodies[0].center![2] = 0.2), /轮槽/],
  ['运动逐渐偏离轮面', (s) => (s.bodies[0].linear![2] = 0.1), /轮槽/],
  ['端点在轮内', (s) => (s.bodies[0].center = [0, 1.9, 0]), /切线/],
  ['绳长少于圆弧加直线', (_, r) => (r.length = 4), /绳长/],
  ['错误劲度', (_, r) => (r.k = -2), /劲度/],
  [
    '两轮重叠',
    (_, r) => r.points.splice(2, 0, { anchor: [0, 2.75, 0], axis: [0, 0, 1], sense: 1, radius: 0.5 }),
    /滑轮相交/,
  ],
  ['包角为零', (s) => (s.bodies[1].center = [-0.5, 3, 0]), /包角/],
  ['后续绳段横穿轮槽', (_, r) => r.points.push({ anchor: [-0.5, 4, 0] }), /穿过/],
]
for (const [title, change, error] of unsupported)
  test('绳路拒算 · ' + title, () => {
    const s = ex(0)
    change(s, s.ropes![0])
    assert.throws(() => solve(s), error)
  })
