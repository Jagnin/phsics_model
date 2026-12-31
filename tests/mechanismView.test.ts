import test from 'node:test'
import assert from 'node:assert/strict'
import type { Scene } from '../src/core/types'
import { solve } from '../src/core/solve'
import { mechanismExamples } from '../src/core/mechanismExamples'
import { V, geometry } from '../src/scene/geometry'
import { angleOf, atSite, applicationPoints, mechanismSummary, touching } from '../src/scene/mechanism'
import { chartSegments, seriesName } from '../src/scene/timeline'

const near = (a: number, b: number, tolerance = 1e-8) => assert.ok(Math.abs(a - b) < tolerance, a + ' ≠ ' + b)
const model = (parts: Pick<Scene, 'bodies'> & Partial<Scene>): Scene => ({
  title: '机构场景核对',
  question: '核对每帧几何位置。',
  domain: 'mechanism',
  gravity: 0,
  duration: 1,
  ...parts,
})
function inspect(scene: Scene) {
  const result = solve(scene)
  const world = geometry(scene, result)
  const { apparatus } = world
  assert.ok(apparatus)
  assert.ok(world.bounds.every((p) => Number.isFinite(p.length())))
  return { world, apparatus, result, frames: result.frames, last: result.frames.at(-1)! }
}
const byTitle = (title: string) => mechanismExamples.find((s) => s.title === title)!

test('闭环上纯滚动的圆环 · 轨道剖面与圆心轨迹相差一个轮半径，材料标记按累计角度转动', () => {
  const scene = model({
    bodies: [
      {
        id: 'A',
        motion: 'path',
        angle: 0,
        mass: 1,
        speed: 3,
        track: [{ length: 3 * Math.PI, bend: 360 }],
        shape: 'ring',
        rolling: true,
        radius: 0.3,
        support: 'left',
        exit: 'repeat',
      },
    ],
  })
  const { apparatus, world, frames } = inspect(scene)
  const strip = apparatus.strips[0],
    center = V(0, 1.5)
  assert.ok(strip.closed)
  assert.ok(strip.sections.length >= 100)
  for (const p of strip.sections) {
    near(p.center.distanceTo(center), 1.5)
    near(p.edge.distanceTo(center), 1.8)
    near(p.center.clone().sub(p.edge).dot(p.n), 0.3)
  }
  for (const [i, f] of frames.entries()) {
    const p = world.paths[0][i]
    near(p.x, 1.5 * Math.sin(2 * f.t))
    near(p.y, 1.5 - 1.5 * Math.cos(2 * f.t))
    near(angleOf(scene.bodies[0], f, 0), -10 * f.t)
    near(p.distanceTo(atSite(scene.bodies[0], f, 0, 0.3)), 0.3)
    near(f.values.an, 6)
    near(f.values.Kr, 4.5)
    near(
      applicationPoints(scene, f, 0)
        .find((o) => o?.name === 'Fₙ')!
        .at!.distanceTo(center),
      1.8,
    )
  }
})

test('直线接四分之一圆 · 飞出后保持原切线，实体轨道停在分离点，图表按阶段改名', () => {
  const scene = model({
    duration: 1.5,
    bodies: [
      {
        id: 'A',
        motion: 'path',
        mass: 1,
        angle: 0,
        speed: 2,
        track: [{ length: 1 }, { length: Math.PI / 2, bend: 90 }],
        exit: 'fly',
      },
    ],
  })
  const { apparatus, last, result } = inspect(scene)
  const end = apparatus.strips[0].sections.at(-1)!
  near(end.center.x, 2)
  near(end.center.y, 1)
  near(last.bodies[0].x, 2)
  near(last.bodies[0].y, 3 - Math.PI / 2)
  near(angleOf(scene.bodies[0], last, 0), Math.PI / 2)
  assert.ok(last.bodies[0].released)
  const speed = result.metrics.find((m) => m.key === 'v')!
  assert.match(seriesName(speed, result, 0), /沿轨/)
  assert.match(seriesName(speed, result, last.phase), /飞行/)
  assert.equal(chartSegments(result, 'v').length, result.stages!.length)
})

test('偏心销轴转杆 · 根据质心位置和材料角寻回不动的轴，受力点与质心分开', () => {
  const scene = model({
    bodies: [
      {
        motion: 'pin',
        shape: 'rod',
        id: 'P',
        mass: 2,
        x: 1,
        y: 2,
        offset: 0.5,
        radius: 1,
        rotation: -60,
        spin: 1.5,
      },
    ],
  })
  const { frames } = inspect(scene)
  const pivot = V(1, 2)
  for (const frame of frames) {
    const rod = scene.bodies[0]
    near(angleOf(rod, frame, 0), -Math.PI / 3 + 1.5 * frame.t)
    near(atSite(rod, frame, 0, -0.5).distanceTo(pivot), 0)
    near(atSite(rod, frame, 0, 1).distanceTo(pivot), 1.5)
    near(
      applicationPoints(scene, frame, 0)
        .find((p) => p?.name === '轴力')!
        .at!.distanceTo(pivot),
      0,
    )
  }
})

test('反向提升的二倍率动滑轮 · 三直绳段总长守恒，轮心随负载，切断后整组隐藏', () => {
  const scene = model({
    gravity: 10,
    bodies: [
      { id: 'A', mass: 4, x: 0, motion: 'path', angle: 90, speed: 0 },
      { id: 'B', mass: 1, x: 2, motion: 'path', angle: -90, speed: 0 },
    ],
    couplings: [
      {
        id: 'R',
        kind: 'cable',
        terms: [
          { body: 'A', coefficient: 2 },
          { body: 'B', coefficient: -1 },
        ],
      },
    ],
    events: [{ id: '剪断', when: { kind: 'time', value: 0.4 }, actions: [{ kind: 'cut', link: 'R' }] }],
  })
  const { frames, apparatus } = inspect(scene)
  assert.equal(apparatus.strips.length, 0)
  const { rig } = apparatus
  const first = rig.at(frames[0])
  const initial = first.wheels.find((w) => w.moving)!.center.y
  const length = first.parts
    .filter((p) => p.kind === 'cable')
    .reduce((s, p) => s + p.from.distanceTo(p.to), 0)
  for (const frame of frames) {
    const sample = rig.at(frame)
    if (frame.phase === 0) {
      const moving = sample.wheels.find((w) => w.moving)!
      near(frame.values.T1, 15)
      near(moving.center.y - initial, -1.25 * frame.t ** 2)
      near(moving.center.y - initial, frame.bodies[0].y)
      near(
        sample.parts.filter((p) => p.kind === 'cable').reduce((s, p) => s + p.from.distanceTo(p.to), 0),
        length,
      )
      assert.equal(sample.parts.filter((p) => p.leg !== undefined).length, 3)
      assert.ok(applicationPoints(scene, frame, 0).some((p) => p?.name === '2T'))
    } else {
      near(frame.values.T1, 0)
      assert.deepEqual([sample.count, sample.wheels.length, sample.parts.length], [0, 0, 0])
    }
  }
  assert.equal(frames.at(-1)?.phase, 1)
})

test('有质量的动滑轮 · 同一圆盘两侧竖直绳与半径相切，力矩臂符号相反', () => {
  const scene = byTitle('两侧张力不同的动滑轮')
  const { frames, apparatus } = inspect(scene)
  for (const frame of frames) {
    const sample = apparatus.rig.at(frame)
    const forces = applicationPoints(scene, frame, 0)
    const wheel = frame.bodies[0]
    for (const [k, x] of [
      [0, -0.25],
      [1, 0.25],
    ]) {
      const leg = sample.parts.find((p) => p.id === scene.couplings![k].id && p.leg === 0)!
      near(leg.from.x - wheel.x, x)
      near(leg.to.x - wheel.x, x)
      near(leg.from.y, wheel.y)
      near(forces.find((p) => p?.name === (k ? 'T₂' : 'T₁'))!.at!.distanceTo(leg.from), 0)
    }
    assert.equal(sample.anchors.length, 1)
    near(frame.values.alpha, 40 / 9)
    near(frame.values.T1, 190 / 9)
    near(frame.values.T2, 210 / 9)
  }
})

test('斜向弹性碰撞 · 接触点为两球共有点，图表速度在冲击时刻断开', () => {
  const scene = model({
    bodies: [
      { id: 'A', motion: 'plane', angle: 0, mass: 1, speed: 4, radius: 0.5 },
      { id: 'B', motion: 'plane', x: 3, y: 0.6, angle: 0, mass: 1, speed: 0, radius: 0.5 },
    ],
    strikes: [{ a: 'A', b: 'B', restitution: 1 }],
  })
  const { frames, apparatus, result, last } = inspect(scene)
  const moment = frames.find((f) => f.phase === 1)!
  near(moment.t, 0.55)
  const [hit] = touching(scene, moment, apparatus.scale)
  near(hit.point.distanceTo(V(2.6, 0.3)), 0)
  near(hit.normal.distanceTo(V(-0.8, -0.6)), 0)
  assert.equal(touching(scene, last, apparatus.scale).length, 0)
  const [incoming, outgoing] = chartSegments(result, 'vy')
  near(incoming.at(-1)!.t, outgoing[0].t)
  near(incoming.at(-1)!.value, 0)
  near(outgoing[0].value, -1.92)
})

test('同时反弹的两面直角挡板 · 两个接触点各落在对应壁面，两个速度分量同步反向', () => {
  const scene = model({
    duration: 1.5,
    bodies: [
      { id: 'A', motion: 'plane', x: 1.5, y: 1.5, angle: -135, mass: 1, speed: Math.SQRT2, radius: 0.5 },
    ],
    strikes: [
      { a: 'A', wall: { angle: 0, distance: 0 }, restitution: 1 },
      { a: 'A', wall: { angle: 90, distance: 0 }, restitution: 1 },
    ],
  })
  const { frames, apparatus } = inspect(scene)
  const moment = frames.find((f) => f.phase === 1)!
  near(moment.t, 1)
  near(moment.bodies[0].vx, 1)
  near(moment.bodies[0].vy, 1)
  const hits = touching(scene, moment, apparatus.scale)
  assert.equal(hits.length, 2)
  assert.equal(apparatus.strips.length, 2)
  hits.forEach(({ point, normal }, k) => {
    near(point.distanceTo(k ? V(0.5, 0) : V(0, 0.5)), 0)
    const wall = apparatus.strips[k]
    assert.equal(wall.material, 'wall')
    for (const p of wall.sections) near(p.edge.dot(normal), 0)
  })
})

test('卷筒与弹簧共用一个负载 · 切绳去掉对应绳段，保留弹簧及同一张力曲线', () => {
  const scene = byTitle('卷筒、弹簧和剪绳')
  const { frames, last, result, apparatus } = inspect(scene)
  const before = apparatus.rig.at(frames[0]).parts
  const rope = before.find((p) => p.kind === 'cable')!
  near(rope.from.x, 0.25)
  near(rope.to.x, 0.25)
  near(rope.to.y, 2)
  assert.notEqual(before.find((p) => p.kind === 'spring')?.from.x, 0.25)
  const after = apparatus.rig.at(last).parts
  assert.equal(
    after.some((p) => p.kind === 'cable'),
    false,
  )
  assert.ok(after.some((p) => p.kind === 'spring'))
  const live = result.metrics.filter((m) => Object.hasOwn(last.values, m.key))
  assert.deepEqual(
    mechanismSummary(scene, live).map((m) => m.key),
    ['T1', 'omega', 'v2'],
  )
})

test('杆端碰球 · 接触标记跟随转动端点，碰后不留残影', () => {
  const scene = byTitle('小球撞击定轴杆端')
  const { frames, apparatus, last } = inspect(scene)
  const moment = frames.find((f) => f.phase === 1)!
  const [hit] = touching(scene, moment, apparatus.scale)
  near(moment.t, 0.6)
  near(hit.point.distanceTo(V(0, 1)), 0)
  near(hit.point.distanceTo(atSite(scene.bodies[1], moment, 1, 1)), 0)
  near(moment.values.omega2, -3.6)
  assert.equal(touching(scene, last, apparatus.scale).length, 0)
})

test('缓和曲线 · 轨边法线由三次函数确定，连接点与两侧共同相切', () => {
  const scene = byTitle('缓和曲线上的滚动圆环')
  const { apparatus } = inspect(scene)
  const sections = apparatus.strips[0].sections
  for (const p of sections) {
    const u = p.s <= 3 ? p.s / 3 : (6 - p.s) / 3
    const angle = ((-Math.PI * 2) / 9) * u * u * (3 - 2 * u)
    near(p.n.x, -Math.sin(angle))
    near(p.n.y, Math.cos(angle))
    near(p.center.distanceTo(p.edge), 0.15)
  }
  const join = sections.find((p) => p.s === 3)!
  near(join.center.clone().multiplyScalar(2).distanceTo(sections.at(-1)!.center), 0)
})

test('带摩擦碰撞 · 切向冲量标记只出现在冲击帧，方向取正切线', () => {
  const scene = byTitle('粗糙挡板让圆盘自转')
  const { apparatus, frames } = inspect(scene)
  const impact = frames.findIndex(apparatus.atImpact)
  assert.ok(impact > 0)
  const marks = frames.map((f) => touching(scene, f, apparatus.scale, apparatus.atImpact(f)))
  assert.equal(marks.filter((sites) => sites.length !== 0).length, 1)
  const [hit] = marks[impact]
  near(hit.point.distanceTo(V(1.2, 0)), 0)
  near(-hit.normal.y * hit.tangentImpulse, -1.2)
  near(frames[impact].values.omega, -3)
})
