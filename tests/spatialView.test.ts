import test from 'node:test'
import assert from 'node:assert/strict'
import type { Body, Frame, Scene, State, Surface, XYZ } from '../src/core/types'
import { geometry, hangingRope, V } from '../src/scene/geometry'
import { facets } from '../src/scene/triangles'
import { cutSphere, outline2, sphereCuts } from '../src/scene/compression'
import { chartSegments } from '../src/scene/timeline'
import {
  coil,
  compressedSites,
  jointSites,
  pose,
  ropeSites,
  spatialArrows,
  spatialSummary,
  springSites,
  surfacePatch,
  tangentBasis,
  updateMesh,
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

test('三角面拼接 · 相反绕序不产生假棱线，非零原点与凹折面顶点保持真实位置', () => {
  const mesh: Surface = {
    id: '折面',
    kind: 'mesh',
    origin: [3, -4, 2],
    vertices: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
      [1, 1, 0],
    ],
    triangles: [
      [0, 1, 2],
      [0, 3, 2],
      [1, 2, 4],
    ],
  }
  const patch = surfacePatch(mesh, [], 1)
  assert.equal(patch.facets!.length, 3)
  const kinds = patch.facets!.flatMap((f) => f.edges)
  assert.equal(kinds.filter((k) => k === 'rim').length, 5)
  assert.equal(kinds.filter((k) => k === 'seam').length, 2)
  assert.equal(kinds.filter((k) => k === 'bend').length, 2)
  near(patch.facets![2].corners[2].distanceTo(V(4, -3, 2)), 0)
  near(patch.facets![0].normal.dot(patch.facets![2].normal), 0)
})
test('无探针凸四面体 · 转后外法向一致，所有真实顶点确定世界包围盒', () => {
  const body: Body = {
    id: 'A',
    solid: 'polyhedron',
    principal: [0.2, 0.2, 0.2],
    vertices: [
      [1, 1, 1],
      [1, -1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
    ],
    triangles: [
      [0, 1, 2],
      [0, 3, 1],
      [2, 0, 3],
      [1, 2, 3],
    ],
  }
  const p = pose(body, state({ quaternion: [0, 0, half, half] }))
  near(p.vertices[0].distanceTo(V(0, 3, 4)), 0)
  near(p.min.distanceTo(V(0, 1, 2)), 0)
  near(p.max.distanceTo(V(2, 3, 4)), 0)
  for (const f of facets(p.vertices, body.triangles!, p.center)) {
    near(f.normal.dot(f.center.clone().sub(p.center)), 1 / Math.sqrt(3))
    assert.deepEqual(f.edges, ['bend', 'bend', 'bend'])
  }
})
test('铰链与球铰 · 独立姿态变换后端点和轴线重合，连杆两端间距不变', () => {
  const scene = experiment({
    bodies: [object(), object({ id: 'B' })],
    joints: [
      {
        id: '轴',
        kind: 'hinge',
        a: 'A',
        localA: [1, 0, 0],
        axisA: [0, 1, 0],
        anchor: [1, 3, 3],
        axisB: [-1, 0, 0],
      },
      { id: '铰', kind: 'ball', a: 'A', b: 'B', localA: [1, 0, 0], localB: [0, 0, 1] },
      { id: '杆', kind: 'rod', a: 'A', b: 'B', length: 2 },
    ],
  })
  const frame: Frame = {
    t: 0.8,
    values: { jointF1: 6, jointM1: 4, jointF2: 2 },
    bodies: [
      state({ quaternion: [0, 0, half, half] }),
      state({ id: 'B', y: 4, quaternion: [half, 0, 0, half] }),
    ],
  }
  const [axis, ball, rod] = jointSites(scene, frame)
  near(axis.from.distanceTo(axis.to), 0)
  near(axis.axisA!.distanceTo(axis.axisB!), 0)
  near(axis.axisA!.distanceTo(V(-1, 0, 0)), 0)
  near(ball.from.distanceTo(ball.to), 0)
  near(rod.from.distanceTo(rod.to), 2)
  assert.deepEqual([axis.fixed, ball.fixed, rod.fixed], [true, false, false])
  near(axis.force, 6)
  near(axis.moment, 4)
  near(ball.force, 2)
})
test('三维绳路 · 局部导向点随刚体旋转，余绳分配不改变任一端点，绷紧时恢复折线', () => {
  const scene = experiment({
    ropes: [
      {
        id: '绳',
        length: 8,
        points: [{ anchor: [-1, 0, 3] }, { body: 'A', local: [1, 0, 0] }, { anchor: [1, 2, 0] }],
      },
    ],
  })
  const frame: Frame = { t: 0.2, values: {}, bodies: [state({ quaternion: [0, half, 0, half] })] }
  const [s] = ropeSites(scene, frame)
  near(s.points[1].distanceTo(V(1, 2, 2)), 0)
  near(s.slack, 3)
  assert.deepEqual(s.fixed, [true, false, true])
  const curve = hangingRope(s.points, s.slack)
  for (const point of s.points) assert.ok(curve.includes(point))
  near(
    curve.slice(1).reduce((sum, next, i) => sum + next.distanceTo(curve[i]), 0),
    8,
  )
  const [taut] = ropeSites(scene, {
    ...frame,
    bodies: [state({ quaternion: [0, half, 0, half], z: 6 })],
    values: { slack1: 0, tension1: 5 },
  })
  assert.equal(taut.loose, false)
  near(taut.tension, 5)
  assert.equal(hangingRope(taut.points, taut.slack).length, 3)
})
test('接触压缩 · 固定面沿外法线舍去球冠，双体接触以未变形表面中点平分压缩量', () => {
  const scene = experiment({
    bodies: [object(), object({ id: 'B' })],
    pairs: [
      { a: 'A', b: '面', mu: 0, restitution: 0 },
      { a: 'A', b: 'B', mu: 0, restitution: 0 },
    ],
  })
  const frame: Frame = {
    t: 0.1,
    values: {},
    bodies: [],
    spatialContacts: [
      {
        pair: 0,
        mode: 'smooth',
        normal: [0, 1, 0],
        point: [0, 0, 0],
        compression: 0.05,
        force: [0, 5, 0],
        slip: 0,
      },
      {
        pair: 1,
        mode: 'smooth',
        normal: [1, 0, 0],
        point: [1, 0, 0],
        compression: 0.04,
        force: [4, 0, 0],
        slip: 0,
      },
    ],
  }
  const [staticCut, pair] = compressedSites(scene, frame)
  near(staticCut.from.y, -0.05)
  near(staticCut.to.y, 0)
  near(pair.from.x, 0.98)
  near(pair.to.x, 1.02)
  const center = V(0, 0.2, 0)
  const cap = cutSphere(center, 0.25, staticCut.point, staticCut.normal, V(0, 0, 1))!
  for (const p of cap.rim) {
    near(p.y, 0)
    near(p.distanceTo(center), 0.25)
    near(Math.hypot(p.x, p.z), 0.15)
  }
  const silhouette = outline2(cap.outline)
  near(Math.min(...silhouette.map((p) => p.y)), 0)
  near(Math.max(...silhouette.map((p) => p.y)), 0.45)
})
test('滚阻、约束力与冲量 · 两体力矩成对反向，绳与关节冲量只出现于相应帧', () => {
  const scene = experiment({
    bodies: [object(), object({ id: 'B' })],
    pairs: [{ a: 'A', b: 'B', mu: 0.2, restitution: 0, rollingResistance: 0.02 }],
  })
  const frame: Frame = {
    t: 0.3,
    values: {},
    bodies: [
      state({
        forces: [
          { label: 'R', fx: -1, fy: 2, fz: 4, at: [1, 2, 0] },
          { label: 'T', fx: 3, fy: 0, fz: 0, at: [1, 0, 3] },
        ],
      }),
      state({ id: 'B' }),
    ],
    spatialContacts: [
      {
        pair: 0,
        mode: 'slide',
        normal: [0, 1, 0],
        point: [0, 2, 0],
        force: [0, 10, 0],
        slip: 1,
        rollingTorque: [0, 0, 0.2],
      },
    ],
    constraintImpulses: [{ id: '绳', body: 'A', impulse: [0, 0, -2], point: [1, 0, 3] }],
  }
  const arrows = spatialArrows(scene, frame)
  const moments = arrows.filter((a) => a.label === 'Mᵣ')
  assert.equal(moments.length, 2)
  near(moments[0].direction.z, 0.2)
  near(moments[1].direction.z, -0.2)
  for (const m of moments) near(m.at.distanceTo(V(0, 2, 0)), 0)
  near(arrows.find((a) => a.label === 'R')!.at.distanceTo(V(1, 2, 0)), 0)
  near(arrows.find((a) => a.label === 'T')!.at.distanceTo(V(1, 0, 3)), 0)
  const action = arrows.find((a) => a.category === 'impulse')!
  near(action.at.distanceTo(V(1, 0, 3)), 0)
  near(action.direction.z, -2)
  assert.ok(spatialArrows(scene, { ...frame, constraintImpulses: [] }).every((a) => a.category !== 'impulse'))
})

test('偏置球端压缩 · 遵循实测接触点和简谐压缩量，不裁切相邻球端', () => {
  const scene = experiment({
    duration: 0.2,
    bodies: [
      {
        id: 'A',
        mass: 1,
        solid: 'box',
        size: [0.2, 0.2, 0.2],
        center: [0, 0.5, 0],
        linear: [0, -2, 0],
        angular: [0, 0, 0],
        probes: [
          { local: [0, -0.1, 0], radius: 0.2 },
          { local: [0.4, 0, 0], radius: 0.1 },
        ],
      },
    ],
    surfaces: [{ id: '台', kind: 'plane', origin: [0, 0, 0], axis: [0, 1, 0] }],
    pairs: [
      {
        a: 'A',
        b: '台',
        mu: 0,
        restitution: 0,
        material: { law: 'linear', stiffness: 10000, damping: 0, maxCompression: 0.08 },
      },
    ],
  })
  const result = solve(scene)
  let clipped = 0
  for (const frame of result.frames) {
    const t = frame.t
    const expected = t > 0.1 && t < 0.1 + Math.PI / 100 ? 0.02 * Math.sin(100 * (t - 0.1)) : 0
    near(frame.values.compression1, expected, 1e-7)
    near(frame.values.Uc, 5000 * expected ** 2, 1e-6)
    if (expected < 1e-7) continue
    const sites = compressedSites(scene, frame)
    const [tip, other] = pose(scene.bodies[0], frame.bodies[0]).probes
    const [cut] = sphereCuts(sites, 0, tip.at, tip.radius, V(0, 0, 1))
    assert.ok(cut)
    near(cut.rim[0].y, 0)
    near(tip.at.y, 0.2 - expected, 1e-7)
    assert.equal(sphereCuts(sites, 0, other.at, other.radius, V(0, 0, 1)).length, 0)
    clipped++
  }
  assert.ok(clipped > 0)
})
test('绳路跨越 z 轴 · 随帧测量总长度、画幅边界及绷紧冲量', () => {
  const scene = experiment({
    gravity: 10,
    bodies: [object({ center: [0, -1, 0] })],
    ropes: [{ id: '绳', length: 3, points: [{ anchor: [0, 0, 1] }, { anchor: [0, 0, 0] }, { body: 'A' }] }],
  })
  const result = solve(scene)
  const g = geometry(scene, result)
  let impulseFrames = 0
  for (const frame of result.frames) {
    const [rope] = ropeSites(scene, frame)
    const path = hangingRope(rope.points, rope.loose ? rope.slack : 0)
    near(
      path.slice(1).reduce((sum, p, i) => sum + p.distanceTo(path[i]), 0),
      3,
      1e-6,
    )
    for (const p of path) assert.ok(p.distanceTo(g.center) <= g.span / 2 + 1e-8)
    const impulse = spatialArrows(scene, frame).find((a) => a.category === 'impulse')
    if (!impulse) continue
    impulseFrames++
    near(frame.t, Math.sqrt(0.2))
    near(impulse.at.distanceTo(V(0, -2, 0)), 0)
    near(impulse.direction.distanceTo(V(0, Math.sqrt(20), 0)), 0)
  }
  assert.equal(impulseFrames, 1)
})

const carriage: Body = {
  id: '轨',
  solid: 'box',
  mass: 3,
  size: [1.4, 0.2, 1],
  center: [0, 0, 0],
  linear: [0, 0, 0],
  angular: [0, 0, 0],
}
const movingPanel: Surface = {
  id: '面',
  kind: 'mesh',
  body: '轨',
  origin: [0, 0.1, 0],
  vertices: [
    [-1, 0, -1],
    [1, 0, -1],
    [1, 0, 1],
    [-1, 0, 1],
  ],
  triangles: [
    [0, 1, 2],
    [2, 3, 0],
  ],
}
test('随动三角网 · 平移旋转及倒放时平面、法向和边界取实际位姿，顶点缓冲始终复用', () => {
  const panel: Surface = { ...movingPanel, origin: [2, 0.1, 0] }
  const scene = experiment({
    bodies: [{ ...carriage, angular: [Math.PI / 2, 0, 0], center: [30, 7, 10], linear: [0, 0.2, 2] }],
    surfaces: [panel],
  })
  const result = solve(scene),
    g = geometry(scene, result)
  const patch = g.spatial!.surfaces[0]
  const mesh = patch.mesh!
  const vertices = mesh.world.slice(),
    faces = mesh.panels.slice(),
    pixels = mesh.screen.slice()
  const first = vertices[0].clone()
  const frameBounds = g.bounds.map((p) => p.clone())
  assert.ok(g.span < 9)
  assert.equal(mesh.panels[0].corners[2], mesh.panels[1].corners[0])
  near(first.distanceTo(V(31, 7.1, 9)), 0)
  for (const f of result.frames) {
    updateMesh(patch, f)
    near(patch.origin.distanceTo(worldAt(f.bodies[0], panel.origin)), 0)
    for (const [i, p] of mesh.world.entries()) {
      const expected = V(...panel.vertices![i]).add(V(...panel.origin))
      near(p.distanceTo(worldAt(f.bodies[0], expected.toArray())), 0)
      assert.ok(p.distanceTo(g.center) <= g.span / 2 + 1e-8)
      assert.equal(p, vertices[i])
      assert.equal(mesh.screen[i], pixels[i])
    }
    for (const [i, face] of mesh.panels.entries()) {
      assert.equal(face, faces[i])
      for (const corner of face.corners) near(corner.clone().sub(face.center).dot(face.normal), 0)
      near(face.normal.length(), 1)
    }
  }
  near(mesh.panels[0].normal.distanceTo(V(0, 0, -1)), 0, 1e-6)
  near(mesh.world[0].distanceTo(V(31, 8.2, 12.1)), 0, 1e-6)
  updateMesh(patch, result.frames[0])
  near(mesh.world[0].distanceTo(first), 0)
  for (const [i, p] of g.bounds.entries()) near(p.distanceTo(frameBounds[i]), 0)
})
const carriageTest = (pair: NonNullable<Scene['pairs']>[number]) =>
  experiment({
    duration: 0.6,
    bodies: [object({ radius: 0.2, center: [0, 0.7, 0], linear: [0, -2, 0] }), carriage],
    surfaces: [movingPanel],
    pairs: [pair],
  })
test('自由载体上的弹性网面 · 图中压缩极值、接触中点及两侧法向力符合约化质量解', () => {
  const scene = carriageTest({
    a: 'A',
    b: '面',
    mu: 0,
    restitution: 0,
    material: { law: 'linear', stiffness: 10000, damping: 0, maxCompression: 0.08 },
  })
  const result = solve(scene)
  const peak = result.frames.reduce((a, b) => (a.values.compression1 > b.values.compression1 ? a : b))
  const [site] = compressedSites(scene, peak)
  const mu = 3 / 4,
    delta = 2 * Math.sqrt(mu / 10000)
  near(peak.t, 0.2 + (Math.PI / 2) * Math.sqrt(mu / 10000), 1e-7)
  near(site.delta, delta)
  assert.equal(site.b, 1)
  near(site.to.y, peak.bodies[1].y + 0.1)
  near(site.from.y, peak.bodies[0].y - 0.2)
  near(site.point.y, (site.to.y + site.from.y) / 2)
  const arrows = spatialArrows(scene, peak).filter((a) => a.label === 'Fₙ')
  assert.equal(arrows.length, 2)
  near(arrows[0].direction.y, 10000 * delta, 1e-5)
  near(arrows[1].direction.y, -10000 * delta, 1e-5)
  for (const a of arrows) near(a.at.distanceTo(site.point), 0)
})
test('自由载体上的刚性网面 · 正碰冲量只标一次，碰后网面与载体同速反冲', () => {
  const scene = carriageTest({ a: 'A', b: '面', mu: 0, restitution: 1 })
  const result = solve(scene)
  const impulses = result.frames
    .flatMap((f) => spatialArrows(scene, f))
    .filter((a) => a.category === 'impulse')
  assert.equal(impulses.length, 1)
  near(impulses[0].direction.distanceTo(V(0, 3, 0)), 0, 1e-6)
  near(impulses[0].at.distanceTo(V(0, 0.1, 0)), 0)
  const patch = geometry(scene, result).spatial!.surfaces[0]
  const end = result.frames.at(-1)!
  updateMesh(patch, end)
  near(end.bodies[0].vy, 1)
  near(end.bodies[1].vy, -1)
  near(patch.origin.y, -0.3)
  for (const p of patch.mesh!.world) near(p.y, -0.3)
})

test('载体导入的重复顶点 · 相同位置拼合为缝，不引用的远点不改变相机范围', () => {
  const panel: Surface = {
    ...movingPanel,
    vertices: [
      [-1, 0, -1],
      [1, 0, -1],
      [1, 0, 1],
      [9999, 0, 0],
      [1, 0, 1],
      [-1, 0, 1],
      [-1, 0, -1],
    ],
    triangles: [
      [0, 1, 2],
      [4, 5, 6],
    ],
  }
  const scene = experiment({ bodies: [carriage], surfaces: [panel] })
  const g = geometry(scene, solve(scene))
  const mesh = g.spatial!.surfaces[0].mesh!
  assert.equal(mesh.world.length, 4)
  assert.equal(mesh.panels[0].corners[2], mesh.panels[1].corners[0])
  assert.equal(mesh.panels[0].edges[2], 'seam')
  assert.ok(g.span < 4)
})

const thickPanel: Surface = {
  ...movingPanel,
  id: '板',
  body: '车',
  origin: [0, -0.2, 0],
  thickness: 0.2,
  vertices: [
    [-0.4, 0, -0.4],
    [0.4, 0, -0.4],
    [0.4, 0, 0.4],
    [-0.4, 0, 0.4],
  ],
}
test('厚网格 · 局部平面双侧各扩一半，旋转后法线和封闭边界正确，原点不重复偏移', () => {
  for (const triangles of [
    thickPanel.triangles,
    [
      [2, 1, 0],
      [2, 3, 0],
    ] as XYZ[],
  ]) {
    const patch = surfacePatch({ ...thickPanel, triangles }, [], 1)
    const mesh = patch.mesh!
    assert.equal(mesh.local.length, 8)
    assert.equal(mesh.panels.length, 12)
    for (const p of mesh.local) {
      near(Math.abs(p.y + 0.2), 0.1)
      near(Math.abs(p.x), 0.4)
      near(Math.abs(p.z), 0.4)
    }
    const frame: Frame = { t: 1, values: {}, bodies: [state({ id: '车', quaternion: [0, 0, half, half] })] }
    updateMesh(patch, frame)
    near(patch.origin.distanceTo(V(1.2, 2, 3)), 0)
    for (const p of mesh.world) {
      near(Math.abs(p.x - 1.2), 0.1)
      near(Math.abs(p.y - 2), 0.4)
      near(Math.abs(p.z - 3), 0.4)
    }
    for (const f of mesh.panels) {
      assert.ok(!f.edges.includes('rim'))
      const offset = f.center.clone().sub(patch.origin)
      near(offset.dot(f.normal), Math.abs(f.normal.x) > 0.5 ? 0.1 : 0.4)
    }
  }
})
test('折线形网格厚板 · 平面片分别沿自身法向延伸，保留折角和开口区', () => {
  const sheet: Surface = {
    ...thickPanel,
    origin: [1, 2, 3],
    vertices: [
      [0, 0, 0],
      [1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ],
    triangles: [
      [0, 1, 2],
      [0, 2, 3],
    ],
  }
  const patch = surfacePatch(sheet, [], 1)
  const sites = patch.mesh!.local
  assert.equal(sites.length, 12)
  for (const sign of [-1, 1]) {
    for (const [i, n] of [
      [1, V(0, 1, 0)],
      [3, V(1, 0, 0)],
    ] as const) {
      const expected = V(...sheet.vertices![i])
        .add(patch.origin)
        .addScaledVector(n, sign * 0.1)
      assert.ok(sites.some((p) => p.distanceTo(expected) < 1e-10))
    }
  }
  assert.ok(sites.every((p) => p.y < 2.2 || p.x < 1.2))
})
test('网格抵住网格 · 两个载体上的法向和摩擦各自反向，固定支承只保留一侧力', () => {
  const frame: Frame = {
    t: 0.4,
    bodies: [state({ id: '车' }), state({ id: '轨' })],
    values: {},
    spatialContacts: [
      { pair: 0, mode: 'slide', normal: [0, 1, 0], force: [-1, 5, 2], point: [0.4, 0.1, -0.4], slip: 1 },
    ],
  }
  for (const moving of [true, false]) {
    const scene = experiment({
      bodies: [{ ...carriage, id: '车' }, carriage],
      surfaces: [thickPanel, { ...movingPanel, body: moving ? '轨' : undefined }],
      pairs: [{ a: '板', b: '面', mu: 0.5, restitution: 0 }],
    })
    const vectors = spatialArrows(scene, frame)
    for (const [label, expected] of [
      ['Fₙ', V(0, 5, 0)],
      ['f', V(-1, 0, 2)],
    ] as const) {
      const arrows = vectors.filter((a) => a.label === label)
      assert.equal(arrows.length, moving ? 2 : 1)
      near(arrows[0].direction.distanceTo(expected), 0)
      if (moving) near(arrows[1].direction.distanceTo(expected.clone().negate()), 0)
      for (const arrow of arrows) near(arrow.at.distanceTo(V(0.4, 0.1, -0.4)), 0)
    }
  }
})

test('板底四角同时着地 · 固定网与另一随动网的冲量起点等于厚板下表面顶点，反冲速度正确', () => {
  for (const movable of [false, true]) {
    const car: Body = { ...carriage, id: '车', mass: 1, center: [0, 0.8, 0], linear: [0, -2, 0] }
    const rail: Body = { ...carriage, center: [0, -0.5, 0] }
    const floor: Surface = {
      ...movingPanel,
      body: movable ? '轨' : undefined,
      origin: [0, movable ? 0.5 : 0, 0],
    }
    const scene = experiment({
      duration: 0.6,
      bodies: movable ? [car, rail] : [car],
      surfaces: [thickPanel, floor],
      pairs: [{ a: '板', b: '面', mu: 0, restitution: 1 }],
    })
    const result = solve(scene),
      g = geometry(scene, result)
    const [plate, sheet] = g.spatial!.surfaces
    assert.ok(plate.closed && !sheet.closed)
    let frames = 0
    for (const frame of result.frames) {
      updateMesh(plate, frame)
      updateMesh(sheet, frame)
      for (const p of plate.mesh!.world) assert.ok(p.distanceTo(g.center) <= g.span / 2 + 1e-8)
      const impulses = spatialArrows(scene, frame).filter((a) => a.category === 'impulse')
      if (!impulses.length) continue
      frames++
      near(frame.t, 0.25)
      near(sheet.origin.y, 0)
      const corners = plate.mesh!.world.filter((p) => Math.abs(p.y) < 1e-8)
      assert.equal(corners.length, 4)
      assert.equal(impulses.length, 4)
      for (const corner of corners) {
        const action = impulses.find((a) => a.at.distanceTo(corner) < 1e-8)!
        near(action.direction.distanceTo(V(0, movable ? 0.75 : 1, 0)), 0)
      }
      near(frame.bodies[0].vy, movable ? 1 : 2)
      if (movable) near(frame.bodies[1].vy, -1)
    }
    assert.equal(frames, 1)
  }
})
