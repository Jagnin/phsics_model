import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Graph } from '../src/charts'
import { StageStrip } from '../src/scene/StageStrip'
import { V, axis, geometry, hangingRope, normal, ropeSlack } from '../src/scene/geometry'
import {
  boundaryAt,
  chartSegments,
  progressFor,
  scrubTime,
  stageRanges,
  seriesName,
} from '../src/scene/timeline'
import type { Frame, Scene, Solution, Stage } from '../src/core/types'
import { nearest } from '../src/core/solve'

const near = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, a + ' ≠ ' + b)
const base: Scene = {
  domain: 'dynamics',
  title: '实验轨道',
  question: '检查各段轨道与轨迹能否对齐。',
  bodies: [{ id: 'A', kind: 'rail', mass: 1, angle: -30, speed: 2, x: 0, y: 4 }],
}
const makeStage = (scene: Scene, start: number, end: number, label: string): Stage => ({
  scene,
  start,
  end,
  label,
  detail: label,
  slack: [],
})
const createSolution = (frames: Frame[], stages: Stage[]): Solution => ({
  stages,
  frames,
  steps: [],
  checks: [],
  metrics: [{ key: 'vy', value: frames.at(-1)!.values.vy, symbol: 'vᵧ', unit: 'm/s', label: '竖直速度' }],
})
function frame(t: number, phase: number, x: number, y: number, vx = 0, vy = 0, id = 'A'): Frame {
  return { t, phase, values: { x, y, vx, vy }, bodies: [{ id, x, y, vx, vy, ax: 0, ay: 0, forces: [] }] }
}
function trackAndLaunch() {
  const root = Math.sqrt(3)
  const belt: Scene = { ...base, bodies: [{ ...base.bodies[0], x: root, y: 3, angle: 0, beltSpeed: 2 }] }
  const free: Scene = { ...base, bodies: [{ ...base.bodies[0], kind: 'free', x: root + 2, y: 3, angle: 0 }] }
  const stages = [
    makeStage(base, 0, 1, '下滑'),
    makeStage(belt, 1, 2, '转入水平传送带'),
    makeStage(free, 2, 2.7, '离开轨道'),
    makeStage(free, 2.7, 2.7, '终点'),
  ]
  const at = (t: number, phase: number) => {
    if (!phase) return frame(t, phase, root * t, 4 - t, root, -1)
    const flight = phase < 2 ? 0 : t - 2
    return frame(t, phase, root + 2 * (t - 1), 3 - 5 * flight ** 2, 2, flight ? -10 * flight : 0)
  }
  const frames = [
    at(0, 0),
    at(0.2, 0),
    at(0.999999, 0),
    at(1, 1),
    at(1.8, 1),
    at(1.999999, 1),
    at(2, 2),
    at(2.4, 2),
    at(2.699999, 2),
    at(2.7, 3),
  ]
  for (const [i, stage] of stages.entries()) if (i) stage.before = at(stage.start, i - 1)
  return createSolution(frames, stages)
}

test('非均匀采样按物理时间定位，每个事件前后及零时长终点均可单独命中', () => {
  const result = trackAndLaunch(),
    ranges = stageRanges(result)
  assert.deepEqual(
    ranges.map((r) => [r.first, r.last]),
    [
      [0, 2],
      [3, 5],
      [6, 8],
      [9, 9],
    ],
  )
  const f = result.frames
  near(progressFor(f, 3) / 9, 1 / 2.7)
  for (const [i] of f.entries()) assert.equal(nearest(f, scrubTime(f, progressFor(f, i))), i)
  for (const r of ranges.slice(1)) {
    assert.equal(boundaryAt(ranges, r.first, r.phase), r)
    assert.equal(boundaryAt(ranges, r.first - 1, r.phase), r)
  }
  const strip = renderToStaticMarkup(
    createElement(StageStrip, { ranges, index: 5, phase: 1, pick: () => {} }),
  )
  assert.match(strip, /aria-current="step"/)
  assert.match(strip, /事件前/)
  assert.match(strip, /事件后/)
})

test('分段图在瞬时转向处分开，删除测量值后不外推，末端独立状态仍可见', () => {
  const result = trackAndLaunch()
  const parts = chartSegments(result, 'vy')
  assert.equal(parts.length, 4)
  assert.deepEqual(parts[0].at(-1), { t: 1, value: -1 })
  assert.deepEqual(parts[1][0], { t: 1, value: 0 })
  assert.equal(parts[3].length, 1)
  for (const f of result.frames.slice(6)) delete f.values.vy
  assert.equal(chartSegments(result, 'vy').length, 2)
  const markup = renderToStaticMarkup(createElement(Graph, { result, metric: result.metrics[0], index: 7 }))
  assert.doesNotMatch(markup, /NaN|undefined|Infinity/)
  assert.equal(markup.match(/<polyline/g)?.length, 2)
})

test('斜面交接处两段支撑面连续，水平轨道到抛出点为止，不延伸至落点', () => {
  const result = trackAndLaunch(),
    space = geometry(base, result)
  assert.equal(space.rails.length, 2)
  const [incline, flat] = space.rails
  near(incline.a, -Math.PI / 6)
  near(incline.right.distanceTo(flat.left), 0)
  near(flat.right.x, Math.sqrt(3) + 2)
  near(flat.right.y, 3 - space.sizes[0] / 2)
  assert.equal(space.phases[1].belts[0].speed, 2)
  assert.equal(space.phases[2].scene.bodies[0].kind, 'free')
  const speed = { key: 'v', label: 'A 末速率', symbol: 'v', unit: 'm/s', value: 0 }
  assert.equal(seriesName(speed, result, 1), 'A 沿轨速度')
  assert.equal(seriesName(speed, result, 2), 'A 飞行速率')
  for (const [i, f] of result.frames.entries()) {
    near(space.paths[0][i].x, f.values.x)
    near(space.paths[0][i].y, f.values.y)
    assert.equal(space.phaseOf[i], f.phase)
  }
})

test('轻绳的绘制弧长等于折线路径与实测余绳之和，导向点保持不变', () => {
  for (const path of [
    [V(0), V(3)],
    [V(0, 1), V(0, 5), V(1, 5), V(1, 2)],
    [V(-1, -0.5), V(2, 1)],
  ]) {
    const len = (ps: typeof path) => ps.slice(1).reduce((s, q, i) => s + q.distanceTo(ps[i]), 0)
    assert.equal(hangingRope(path, 0), path)
    for (const extra of [0.01, 0.5, 2]) {
      const sag = hangingRope(path, extra)
      near(len(sag), len(path) + extra, 1e-7)
      for (const p of path) assert.ok(sag.includes(p))
      assert.ok(sag.some((p) => p.y < path[0].y || p.z > 0))
    }
  }
})

test('绳松弛、拉直、剪断及弹簧移除按所在阶段切换，历史连接不泄漏', () => {
  const scene: Scene = {
    ...base,
    allowSlack: true,
    bodies: [
      { id: 'A', kind: 'rail', angle: 0, x: 0 },
      { id: 'B', kind: 'rail', angle: 0, x: 2 },
    ],
    links: [
      { kind: 'rope', id: 'R', a: 'A', b: 'B', slack: 0.5 },
      { kind: 'spring', id: 'S', a: 'A', x: -2, y: 0, k: 10, extension: 0 },
    ],
  }
  const stages = [0, 1, 2, 3].map((i) =>
    makeStage(
      { ...scene, links: i < 2 ? scene.links : i === 2 ? scene.links!.slice(1) : [] },
      i,
      i + 1,
      String(i),
    ),
  )
  stages[0].slack = ['R']
  const frames = stages.map((_, i) => {
    const f = frame(i, i, 0, 0)
    f.bodies.push(frame(i, i, i ? 2.5 : 2, 0, 0, 0, 'B').bodies[0])
    f.values['slack.R'] = i ? 0 : 0.5
    return f
  })
  const space = geometry(scene, createSolution(frames, stages))
  assert.deepEqual(
    space.phases.map((p) => p.joins.map((l) => l.link.id)),
    [['R', 'S'], ['R', 'S'], ['S'], []],
  )
  near(ropeSlack(space.phases[0].joins[0], frames[0]), 0.5)
  near(ropeSlack(space.phases[1].joins[0], frames[1]), 0)
})

test('斜轨连续碰撞按沿轴次序接触，质点真实坐标和法向位置不变', () => {
  const u = axis(Math.PI / 6),
    n = normal(Math.PI / 6)
  const scene: Scene = {
    ...base,
    contacts: [
      { a: 'A', b: 'B', restitution: 1 },
      { a: 'B', b: 'C', restitution: 1 },
    ],
    bodies: ['A', 'B', 'C'].map((id, i) => ({
      id,
      angle: 30,
      kind: 'rail',
      mass: 1,
      x: u.x * i,
      y: u.y * i,
    })),
  }
  const frames = [0, 1, 2].map((t) => {
    const f = frame(t, t, 0, 0)
    f.bodies = scene.bodies.map(({ id }, i) => {
      const x = Math.min(2, Math.max(i, t))
      return frame(t, t, x * u.x, x * u.y, 0, 0, id).bodies[0]
    })
    return f
  })
  const space = geometry(
    scene,
    createSolution(
      frames,
      frames.map((f) => makeStage(scene, f.t, f.t + 1, '碰撞')),
    ),
  )
  for (const [i, path] of space.paths.entries()) {
    near(path[2].dot(u), 2)
    near(space.displayPaths[i][2].dot(n), 0)
    if (i) near(space.displayPaths[i][2].distanceTo(space.displayPaths[i - 1][2]), space.sizes[i] * 1.1)
  }
  assert.equal(space.rails.length, 1)
})

test('明确非零碰撞间距时，显示位置以真实坐标为准，不再人为拉开', () => {
  const scene: Scene = {
    ...base,
    bodies: [
      { id: 'A', x: 0, angle: 0, kind: 'rail' },
      { id: 'B', x: 2, angle: 0, kind: 'rail' },
    ],
    contacts: [{ a: 'A', b: 'B', separation: 0.1, restitution: 1 }],
  }
  const fs = [frame(0, 0, 0, 0), frame(1, 0, 1.9, 0)]
  fs.forEach((f) => f.bodies.push(frame(f.t, 0, 2, 0, 0, 0, 'B').bodies[0]))
  const space = geometry(scene, createSolution(fs, [makeStage(scene, 0, 1, '接触')]))
  near(space.displayPaths[0][1].distanceTo(space.displayPaths[1][1]), 0.1)
  near(space.sizes[0] * 1.1, 0.1)
})
