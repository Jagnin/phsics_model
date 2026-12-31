import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { audit, solve } from '../src/core/solve'
import { coupledExamples } from '../src/core/coupledExamples'
import { rotorExamples } from '../src/core/rotorExamples'
import { femExamples } from '../src/core/femExamples'
import { fields, patch } from '../src/params'
import { femGeometry, displace, legend, pickFace, sample } from '../src/scene/femView'
import { ropeSites, arcPoints, surfacePatch, updateMesh } from '../src/scene/spatial'

function near(actual: number, expected: number, tol = 1e-6) {
  assert.ok(Math.abs(actual - expected) < tol, actual + ' ≠ ' + expected)
}
test('云图放大薄四面体不翻折，整体平移的起点终点都在取景范围内', () => {
  const s = structuredClone(femExamples[1])
  const m = s.fem!
  m.nodes = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [0.25, 0.25, 0.001],
  ]
  m.elements = [{ nodes: [0, 1, 2, 3], material: m.materials[0].id }]
  delete m.tractions
  m.constraints = [
    { nodes: [0, 1, 2], axes: 'xyz' },
    { nodes: [3], axes: 'xyz', displacement: [0, 0, -0.00002] },
  ]
  s.targets = ['uMax']
  const r = solve(s),
    g = femGeometry(m, r)
  assert.ok(displace(g, r.frames.at(-1)!.fem!, g.auto)[3].z > 0)
  m.constraints = [{ nodes: [0, 1, 2, 3], axes: 'xyz', displacement: [4, 0, 0] }]
  const moved = solve(s),
    view = femGeometry(m, moved)
  for (const f of moved.frames) {
    for (const v of displace(view, f.fem!, view.auto)) {
      for (const k of ['x', 'y', 'z'] as const)
        assert.ok(Math.abs(v[k] - view.center[k]) <= view.extent[k] + 1e-10)
    }
  }
})
const buffer = coupledExamples.find((s) => s.title === '弹性绳能阻止两板相撞吗')!
for (const [k, h, slack] of [
  [16, 0.4, 0.8],
  [25, 0.4, 0.8],
  [64, 0.4, 0.8],
  [81, 0.4, 0.8],
  [144, 0.4, 0.8],
  [144, 0.6, 0.8],
  [36, 0.3, 0.75],
  [64, 0.3, 0.75],
  [121, 0.47, 0.79],
]) {
  test('绕轮缓冲绳与双厚板 · 劲度 ' + k + ' 下板厚 ' + h + ' 余量 ' + slack, () => {
    const field = fields(buffer, buffer).find((item) => item.path === 'ropes.0.k')!
    assert.ok(field.min <= k && field.max >= k)
    const s = patch(buffer, field, k)
    s.ropes![0].length = 3 + Math.PI / 2 + slack
    s.surfaces![1].thickness = h
    s.duration = 1.3
    const r = solve(s),
      end = r.frames.at(-1)!.values
    const w = Math.sqrt(k),
      extension = 1.3 - (0.2 + h) / 2 - slack,
      tight = slack / 2
    const hit = extension * w < 2
    near(r.stages![1].start, tight)
    assert.equal(end.impacts, hit ? 1 : 0)
    if (hit) {
      const t = tight + Math.asin((extension * w) / 2) / w
      near(r.stages![2].start, t)
      near(r.stages![3].start, t + Math.PI / (2 * w))
      near(end.vy, extension * w)
      near(end.vy2, -Math.sqrt(4 - extension ** 2 * k))
      const impact = r.frames.find((f) => f.phase === 2)!
      const [a, b] = s.surfaces!.map((s) => surfacePatch(s, [], 1))
      for (const surface of [a, b]) updateMesh(surface, impact)
      near(Math.min(...a.mesh!.world.map((v) => v.y)), Math.max(...b.mesh!.world.map((v) => v.y)))
      near(impact.values.ropeU1, 0.5 * k * extension ** 2)
      near(impact.values.tension1, k * extension)
    } else {
      near(r.stages![2].start, tight + Math.PI / w)
      near(end.vy, 2)
      near(end.vy2, 0)
    }
    for (const frame of r.frames) {
      near(frame.values.energy, 2, 2e-6)
      const site = ropeSites(s, frame)[0],
        arc = site.path!.arcs[0]
      near(arc.angle, Math.PI)
      const points = arcPoints(arc)
      for (const p of points) near(p.distanceTo(new Vector3(...arc.center)), 0.5)
      near(points[0].x, 0)
      near(points.at(-1)!.x, 1)
      near(points[20].y, 3.8)
      near(site.path!.length, 3 + Math.PI / 2 - frame.values.dy)
      near(site.tension, k * Math.max(0, -frame.values.dy - slack))
    }
  })
}
test('微秒擦碰保留接触帧，毫秒内有足够的逐帧分辨率', () => {
  const r = solve(rotorExamples[0])
  assert.ok(r.frames.length > 40)
  const t = (0.007 - Math.atan(0.004) - Math.acos(1 - 1e-8 / Math.hypot(1, 0.004))) / 400
  near(r.stages![1].start, t, 1e-11)
  near(r.frames.find((f) => f.phase === 1)!.t, t, 1e-11)
  near(r.frames.at(-1)!.t, 0.001, 1e-12)
})
test('云图边界无内部面，统一色标保留峰值，显示倍率不篡改实际位移', () => {
  const s = femExamples[0],
    r = solve(s),
    g = femGeometry(s.fem!, r)
  assert.equal(g.faces.length, 36)
  near(legend(g, 'mises').hi, 340)
  near(legend(g, 'sxx').lo, -340)
  near(legend(g, 'plastic').hi, 0.4)
  assert.ok(g.auto > 1)
  const f = r.frames.at(-1)!.fem!,
    real = displace(g, f, 1),
    illustration = displace(g, f, g.auto)
  for (const e of f.elements) {
    near(sample(e, 'plastic'), 0.4)
    near(sample(e, 'sxx'), 0)
  }
  near(Math.max(...real.map((p) => p.x)), 0.1004)
  near(Math.max(...illustration.map((p) => p.x)), 0.1 + 0.0004 * g.auto)
  near(Math.max(...g.base.map((p) => p.x)), 0.1)
  const points = [
    { x: 1, y: 1 },
    { x: 9, y: 1 },
    { x: 1, y: 9 },
  ]
  const painted = [
    { owner: 0, points },
    { owner: 1, points: points.slice().reverse() },
  ]
  assert.equal(pickFace(painted, { x: 3, y: 3 }), 1)
  assert.equal(pickFace(painted, { x: 8, y: 8 }), -1)
})
test('实验面板正确换算 GPa 和 MPa，单独改变模量只影响应变', () => {
  const s = femExamples[1],
    controls = fields(s, s)
  const E = controls.find((x) => x.path === 'fem.materials.0.young')!
  const stress = controls.find((x) => x.path === 'fem.tractions.0.traction.0')!
  near(E.value, 200)
  near(stress.value, 100)
  const soft = patch(s, E, 100)
  for (const [model, ux, xx] of [
    [s, 0.00005, 100],
    [soft, 0.0001, 100],
    [patch(soft, stress, 200), 0.0002, 200],
  ] as const) {
    const cell = solve(model).frames.at(-1)!.fem!
    near(Math.max(...cell.displacements.map((d) => d[0])), ux, 1e-10)
    near(sample(cell.elements[0], 'sxx'), xx)
  }
})
test('节点、张量或云图峰值损坏时拒绝显示结果', () => {
  const s = femExamples[1],
    r = solve(s)
  const f = r.frames[3].fem!
  f.elements[0].mises += 1e9
  assert.throws(() => audit(s, r), /云图/)
  f.elements[0].strain[1] = NaN
  assert.throws(() => audit(s, r), /单元张量/)
  f.forces.pop()
  assert.throws(() => audit(s, r), /节点/)
})
