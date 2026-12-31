import test from 'node:test'
import assert from 'node:assert/strict'
import type { Body, Frame, Scene, State, Surface, XYZ } from '../src/core/types'
import { geometry, V } from '../src/scene/geometry'
import { chartSegments } from '../src/scene/timeline'
import {
  coil,
  pose,
  spatialArrows,
  spatialSummary,
  springSites,
  surfacePatch,
  tangentBasis,
  worldAt,
} from '../src/scene/spatial'
import { solve } from '../src/core/solve'
import { spatialExamples } from '../src/core/spatialExamples'
const near = (a: number, b: number, tolerance = 1e-8) => assert.ok(Math.abs(a - b) < tolerance, a + ' ≠ ' + b)

const object = (options: Partial<Body> = {}): Body => ({
  id: 'A',
  mass: 1,
  solid: 'sphere',
  radius: 0.25,
  center: [0, 0, 0],
  linear: [0, 0, 0],
  angular: [0, 0, 0],
  ...options,
})
const experiment = (options: Partial<Scene>): Scene => ({
  domain: 'spatial',
  title: '空间轨迹核对',
  question: '检查坐标、姿态和实际接触点。',
  duration: 1,
  gravity: 0,
  bodies: [object()],
  ...options,
})
const state = (options: Partial<State> = {}): State => ({
  id: 'A',
  x: 1,
  y: 2,
  z: 3,
  vx: 0,
  vy: 0,
  vz: 0,
  ax: 0,
  ay: 0,
  az: 0,
  forces: [],
  ...options,
})
const half = Math.SQRT1_2

test('边长、姿态及探针 · 长方体绕 y 转 90° 后局部 +x 指向世界 −z，球端同步变换', () => {
  const rotated = state({ quaternion: [0, half, 0, half] })
  const p = pose(
    { id: 'A', solid: 'box', size: [4, 2, 1], probes: [{ local: [3, 0, 0], radius: 0.3 }] },
    rotated,
  )
  near(p.point(1, -1, 1).distanceTo(V(1.5, 1, 1)), 0)
  near(p.point(-1, 1, -1).distanceTo(V(0.5, 3, 5)), 0)
  near(p.min.distanceTo(V(0.5, 1, -0.3)), 0)
  near(p.max.distanceTo(V(1.5, 3, 5)), 0)
  near(p.probes[0].at.distanceTo(V(1, 2, 0)), 0)
  near(p.probes[0].radius, 0.3)
  near(p.u.clone().cross(p.v).dot(p.w), 1)
})

test('圆柱高度沿局部 y · 倾斜后两端盖、截面半径与世界包围盒满足解析几何', () => {
  const alpha = Math.PI / 4
  const b = state({ quaternion: [Math.sin(alpha / 2), 0, 0, Math.cos(alpha / 2)] })
  const p = pose({ id: 'A', solid: 'cylinder', height: 4, radius: 1 }, b)
  const a = p.point(0, 1, 0),
    c = p.point(0, -1, 0)
  near(a.distanceTo(c), 4)
  near(a.distanceTo(p.point(1, 1, 0)), 1)
  near(a.distanceTo(p.point(0, 1, 1)), 1)
  near(
    a
      .clone()
      .sub(c)
      .normalize()
      .distanceTo(V(0, half, half)),
    0,
  )
  near(p.max.x, 2)
  near(p.max.y, 2 + 3 * half)
  near(p.min.z, 3 - 3 * half)
})

test('刚体间弹簧 · 两端独立旋转，本地点变换到世界坐标，固定端保持不动', () => {
  const scene = experiment({
    bodies: [object(), object({ id: 'B' })],
    springs: [
      { id: 'AB', a: 'A', b: 'B', localA: [1, 0, 0], localB: [0, 0, 2], k: 1, rest: 3 },
      { id: 'A墙', a: 'A', anchor: [3, -1, 6], k: 2, rest: 3 },
    ],
  })
  const frame: Frame = {
    t: 0,
    values: {},
    bodies: [
      state({ quaternion: [0, 0, half, half] }),
      state({ id: 'B', x: 2, y: 3, z: 4, quaternion: [half, 0, 0, half] }),
    ],
  }
  const [AB, fixed] = springSites(scene, frame)
  near(AB.from.distanceTo(V(1, 3, 3)), 0)
  near(AB.to.distanceTo(V(2, 1, 4)), 0)
  near(fixed.to.distanceTo(V(3, -1, 6)), 0)
  near(fixed.from.distanceTo(V(1, 2, 3)), 0)
  assert.equal(fixed.fixed, true)
  assert.equal(AB.fixed, false)
  const helix = coil(AB.from, AB.to, 0.09)
  near(helix[0].distanceTo(AB.from), 0)
  near(helix.at(-1)!.distanceTo(AB.to), 0)
  const axis = AB.to.clone().sub(AB.from).normalize()
  for (const p of helix.slice(1, -1)) near(p.clone().sub(AB.from).projectOnPlane(axis).length(), 0.09)
  const z = tangentBasis(V(0, 0, 5))
  near(z.u.clone().cross(z.v).dot(z.n), 1)
})

test('任意轴向环面 · 大小圆双向闭合，环管每个截面均以大圆为中心', () => {
  const origin: XYZ = [4, -3, 2]
  const axis: XYZ = [1, -2, 3]
  const n = V(...axis).normalize()
  const R = 2.75,
    r = 0.4
  for (const inside of [true, false]) {
    const surface: Surface = { id: '管', kind: 'torus', origin, axis, majorRadius: R, radius: r, inside }
    const patch = surfacePatch(surface, [V(0), V(2, 3, 4)], 5)
    for (const row of patch.rows) {
      near(row[0].distanceTo(row.at(-1)!), 0)
      for (const p of row) {
        const d = p.clone().sub(V(...origin))
        const h = d.dot(n)
        const rho = d.projectOnPlane(n).length()
        near((rho - R) ** 2 + h ** 2, r * r)
      }
    }
    for (const section of patch.columns) {
      near(section[0].distanceTo(section.at(-1)!), 0)
      const center = section[0].clone().lerp(section[(section.length - 1) / 2], 0.5)
      near(center.distanceTo(V(...origin)), R)
      near(
        center
          .clone()
          .sub(V(...origin))
          .dot(n),
        0,
      )
      for (const v of section) near(v.distanceTo(center), r)
    }
  }
})

test('非轴对齐的四种曲面 · 所有网格节点满足各自的世界坐标隐式方程', () => {
  const origin: XYZ = [2, -1, 3]
  const axis: XYZ = [2, 3, -6]
  const surfaces: Surface[] = [
    { id: '壁', kind: 'plane', origin, axis },
    { id: '碗', kind: 'paraboloid', origin, axis, radius: 2 },
    { id: '内筒', kind: 'cylinder', origin, axis, radius: 3, inside: true },
    { id: '圆顶', kind: 'sphere', origin, radius: 5 },
  ]
  const n = V(...axis).normalize()
  for (const s of surfaces) {
    const patch = surfacePatch(s, [V(0), V(3, 4, 5), V(-1, 1, 0)], 7)
    assert.ok(patch.rows.length >= 4 && patch.columns.length >= 4)
    for (const p of patch.rows.flat()) {
      const d = p.clone().sub(V(...origin))
      const h = d.dot(n),
        radius = d.clone().projectOnPlane(n).length()
      if (s.kind === 'plane') near(h, 0)
      if (s.kind === 'paraboloid') near(h, radius ** 2 / 4)
      if (s.kind === 'sphere') near(d.length(), 5)
      if (s.kind === 'cylinder') near(radius, 3)
    }
    if (patch.closed) for (const row of patch.rows) near(row[0].distanceTo(row.at(-1)!), 0)
  }
})

test('接触合力按法向与切向拆分，物体之间成对反向，碰撞冲量仅标一次', () => {
  const scene = experiment({
    bodies: [object(), object({ id: 'B' })],
    pairs: [{ a: 'A', b: 'B', mu: 0.4, restitution: 0 }],
  })
  const frame: Frame = {
    t: 0.5,
    values: {},
    bodies: [
      state({
        forces: [
          { label: '接触力', fx: 8, fy: 3, fz: 6 },
          { label: 'F', fx: 1, fy: 2, fz: 4, at: [-2, 1, 0] },
        ],
      }),
      state({ id: 'B' }),
    ],
    spatialContacts: [
      { mode: 'slide', pair: 0, point: [1, 2, 1], normal: [0.8, 0, 0.6], force: [8, 3, 6], slip: 1 },
      {
        mode: 'impact',
        pair: 0,
        point: [1, 2, 1],
        normal: [0.8, 0, 0.6],
        force: [0, 0, 0],
        impulse: [4, 1, 3],
        slip: 1,
      },
    ],
  }
  const arrows = spatialArrows(scene, frame)
  assert.equal(arrows.length, 6)
  const push = arrows.find((a) => a.label === 'F')!
  near(push.at.distanceTo(V(-2, 1, 0)), 0)
  near(push.direction.distanceTo(V(1, 2, 4)), 0)
  const pair = arrows.filter((a) => a.label === 'Fₙ' || a.label === 'f')
  assert.equal(pair.length, 4)
  near(pair[0].direction.distanceTo(V(8, 0, 6)), 0)
  near(pair[1].direction.distanceTo(V(0, 3, 0)), 0)
  for (const p of pair) near(p.at.distanceTo(V(1, 2, 1)), 0)
  near(pair.reduce((total, a) => total.add(a.direction), V()).length(), 0)
  assert.equal(arrows.filter((a) => a.category === 'impulse').length, 1)
})

test('沿 z 轴加速且自转 · 每帧路径、速度、角位移与用户指定的实时指标一致', () => {
  const scene = experiment({
    bodies: [
      object({ center: [1, 2, 100], linear: [0, 0, 2], angular: [0, Math.PI / 2, 0], push: [0, 0, 2] }),
    ],
    targets: ['z', 'wy', 'vz'],
  })
  const result = solve(scene)
  const g = geometry(scene, result)
  assert.ok(g.spatial)
  near(g.vmax[0], 4)
  near(g.amax[0], 2)
  near(g.center.z, 101.5)
  assert.ok(g.span < 4)
  assert.deepEqual(
    spatialSummary(scene, result.metrics).map((m) => m.key),
    scene.targets,
  )
  result.frames.forEach((frame, j) => {
    const t = frame.t,
      expected = V(1, 2, 100 + 2 * t + t * t)
    near(g.paths[0][j].distanceTo(expected), 0)
    near(g.locate(frame, 0).distanceTo(expected), 0)
    near(
      worldAt(frame.bodies[0], [1, 0, 0]).distanceTo(
        expected.add(V(Math.cos((t * Math.PI) / 2), 0, -Math.sin((t * Math.PI) / 2))),
      ),
      0,
      1e-6,
    )
    const arrows = spatialArrows(scene, frame)
    near(arrows.find((a) => a.label === 'v')!.direction.z, 2 + 2 * t)
    near(arrows.find((a) => a.label === 'a')!.direction.z, 2)
    near(arrows.find((a) => a.label === 'ω')!.direction.y, Math.PI / 2)
  })
})

test('偏心冲量 · 仅在触发帧标注局部冲量，冲量前后曲线不跨越断点', () => {
  const scene = experiment({
    actuations: [{ id: '侧推', body: 'A', time: 0.5, local: [0.25, 0, 0], impulse: [0, 0, 2] }],
  })
  const result = solve(scene)
  const arrows = result.frames.flatMap((f) => spatialArrows(scene, f).filter((a) => a.category === 'impulse'))
  assert.equal(arrows.length, 1)
  near(arrows[0].at.distanceTo(V(0.25, 0, 0)), 0)
  const segments = chartSegments(result, 'vz')
  near(segments[0].at(-1)!.t, 0.5)
  near(segments[0].at(-1)!.value, 0)
  near(segments[1][0].t, 0.5)
  near(segments[1][0].value, 2)
  near(result.frames.at(-1)!.values.wy, -20)
})

test('斜向撞击平面 · 撞击点投影到世界 z=2 的平面，冲量与支撑面法线同向', () => {
  const scene = experiment({
    bodies: [object({ center: [0, 0, 3.25], linear: [1, 0, -2] })],
    surfaces: [{ id: '壁', kind: 'plane', origin: [0, 0, 2], axis: [0, 0, 1] }],
    pairs: [{ a: 'A', b: '壁', mu: 0, restitution: 1 }],
  })
  const result = solve(scene),
    g = geometry(scene, result)
  const hit = result.frames.find((f) => f.spatialContacts?.some((c) => c.mode === 'impact'))!
  const impacts = result.frames.flatMap((f) =>
    spatialArrows(scene, f).filter((a) => a.category === 'impulse'),
  )
  assert.equal(impacts.length, 1)
  near(hit.t, 0.5, 1e-6)
  near(impacts[0].at.distanceTo(V(0.5, 0, 2)), 0, 1e-6)
  near(impacts[0].direction.distanceTo(V(0, 0, 4)), 0, 1e-6)
  for (const p of g.spatial!.surfaces[0].rows.flat()) near(p.z, 2)
})

test('空间示例逐帧核对 · 真实姿态、簧长、碰撞点、法向合力与图形边界一致', () => {
  for (const scene of spatialExamples) {
    const result = solve(scene)
    const g = geometry(scene, result)
    assert.equal(g.spatial?.surfaces.length, scene.surfaces?.length ?? 0)
    for (const [i, f] of result.frames.entries()) {
      assert.equal(g.phaseOf[i], f.phase)
      for (const [k, b] of f.bodies.entries()) {
        const body = pose(scene.bodies[k], b)
        near(g.paths[k][i].distanceTo(body.center), 0)
        near(Math.hypot(...b.quaternion!), 1, 1e-6)
        for (const p of [body.min, body.max]) {
          assert.ok(p.distanceTo(g.center) <= g.span / 2 + 1e-8)
        }
      }
      for (const [k, endpoints] of springSites(scene, f).entries()) {
        const length = endpoints.from.distanceTo(endpoints.to)
        near(length - scene.springs![k].rest, f.values['e' + (k + 1)])
      }
      for (const [k] of (scene.pairs ?? []).entries()) {
        const contacts = f.spatialContacts!.filter((c) => c.pair === k)
        const normal = contacts.reduce((sum, hit) => sum + V(...hit.force).dot(V(...hit.normal)), 0)
        near(normal, f.values['N' + (k + 1)], 1e-6)
        for (const hit of contacts) {
          near(V(...hit.normal).length(), 1, 1e-6)
          if (hit.impulse) assert.equal(f.t, result.stages![f.phase!].start)
        }
      }
    }
  }
})
