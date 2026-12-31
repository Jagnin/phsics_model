import test from 'node:test'
import { strict as assert } from 'node:assert'
import { solve } from '../src/core/solve'
import type { Scene, Body, Strike } from '../src/core/types'

function disk(id: string, x: number, y: number, vx = 0, vy = 0, spin = 0): Body {
  return {
    id,
    x,
    y,
    motion: 'plane',
    shape: 'disk',
    radius: 0.5,
    mass: 1,
    angle: (Math.atan2(vy, vx) * 180) / Math.PI,
    speed: Math.hypot(vx, vy),
    spin,
  }
}
function scene(bodies: Body[], strikes: Strike[]): Scene {
  return {
    domain: 'mechanism',
    title: '粗糙多点冲击',
    question: '求各处法向与切向冲量以及碰后状态。',
    duration: 0.7,
    gravity: 0,
    bodies,
    strikes,
  }
}
function read(s: Scene) {
  const copy = structuredClone(s)
  const r = solve(s)
  assert.deepEqual(s, copy)
  const f = r.frames.at(-1)!.values
  assert.equal(f.impacts, 1)
  return f
}
function verify(f: Record<string, number>, expected: Record<string, number>) {
  for (const [k, v] of Object.entries(expected))
    assert.ok(Math.abs(f[k] - v) <= 2e-7 * Math.max(1, Math.abs(v)), `${k} 应为 ${v}，实测 ${f[k]}`)
}
const chain = (mu = 0.3) =>
  scene(
    [disk('A', -2, 0, 2, 0, 2), disk('B', 0, 0), disk('C', 2, 0, -2)],
    [
      { a: 'A', b: 'B', friction: mu, restitution: 0.5 },
      { a: 'B', b: 'C', friction: 0.3, restitution: 0.5 },
    ],
  )

test('平面多点 P01 · 自转从第一处传到第二处，两接触点均停止滑动', () => {
  // 对齐圆盘的法向矩阵为 [[2,−1],[−1,2]]，切向矩阵为 [[6,1],[1,6]]。
  // 碰前切速 (−1,0)，两处共同消除滑速需切向冲量 (6/35,−1/35)。
  const s = chain()
  s.targets = ['before.impact1.omega', 'after.impact1.omega3', 'at.impact1', 'Jt1', 'Jt2']
  const r = solve(s)
  verify(r.frames.at(-1)!.values, {
    Jn1: 3,
    Jn2: 3,
    Jt1: 6 / 35,
    Jt2: -1 / 35,
    vx: -1,
    vx2: 0,
    vx3: 1,
    vy: -6 / 35,
    vy2: 1 / 5,
    vy3: -1 / 35,
    omega: 46 / 35,
    omega2: -4 / 7,
    omega3: 4 / 35,
    loss: 3 + 3 / 35,
  })
  verify(Object.fromEntries(r.metrics.map((m) => [m.key, m.value])), {
    'before.impact1.omega': 2,
    'after.impact1.omega3': 4 / 35,
    'at.impact1': 0.5,
  })
  assert.ok(r.checks.some((c) => c.label === '碰撞守恒'))
  assert.ok(r.stages?.find((s) => s.kind === 'impact')?.equation?.includes('J_t'))
})

test('平面多点 P02 · 一处滑动一处止滑，更换接触顺序及主从物体仍得到同一冲量', () => {
  // Jt1 = 0.02×3，Jt2 = −Jt1/6，第一处碰后切速 −0.65 m/s。
  for (const reverse of [true, false])
    for (const swap of [true, false]) {
      const s = chain(0.02)
      if (reverse) s.strikes!.reverse()
      if (swap) for (const c of s.strikes!) [c.a, c.b] = [c.b!, c.a]
      const f = read(s)
      verify(f, {
        Jn1: 3,
        Jn2: 3,
        Jt1: reverse ? -0.01 : 0.06,
        Jt2: reverse ? 0.06 : -0.01,
        vy: -0.06,
        vy2: 0.07,
        vy3: -0.01,
        omega: 1.76,
        omega2: -0.2,
        omega3: 0.04,
        loss: 3.0495,
      })
    }
})

test('平面多点 P03 · 三盘以直角排列，无初始自转也会发生切向与法向的交叉耦合', () => {
  // 2P₁+T₂=3，2P₂−T₁=1.5。切向静止给出 6T₁+2T₂=P₂，2T₁+6T₂=−P₁。
  for (const reverse of [true, false]) {
    const s = scene(
      [disk('A', -2, 0, 2), disk('B', 0, 0), disk('C', 0, 1.5, 0, -1)],
      [
        { a: 'A', b: 'B', friction: 0.5, restitution: 0.5 },
        { a: 'B', b: 'C', friction: 0.5, restitution: 0.5 },
      ],
    )
    if (reverse) s.strikes!.reverse()
    const f = read(s)
    verify(f, {
      Jn1: reverse ? 31 / 35 : 59 / 35,
      Jn2: reverse ? 59 / 35 : 31 / 35,
      Jt1: reverse ? -13 / 35 : 19 / 70,
      Jt2: reverse ? 19 / 70 : -13 / 35,
      vx: 11 / 35,
      vy: -19 / 70,
      vx2: 46 / 35,
      vy2: -43 / 70,
      vx3: 13 / 35,
      vy3: -4 / 35,
      omega: -38 / 35,
      omega2: 0.4,
      omega3: 52 / 35,
      loss: 149 / 140,
    })
  }
})

function corner(floor = 0.1) {
  return scene(
    [disk('A', 1.5, 1, -2, -1)],
    [
      { a: 'A', wall: { angle: 0, distance: 0 }, restitution: 0.5, friction: 0.1 },
      { a: 'A', wall: { angle: 90, distance: 0 }, restitution: 0.5, friction: floor },
    ],
  )
}
test('平面多点 P04 · 圆盘同时撞击两面粗糙直角墙，两侧滑动冲量符号相反', () => {
  // P₁−0.1P₂=3，P₂−0.1P₁=1.5，角速度增量为 −4(T₁+T₂)。
  const f = read(corner())
  verify(f, {
    vx: 1,
    vy: 0.5,
    Jn1: 35 / 11,
    Jn2: 20 / 11,
    Jt1: -7 / 22,
    Jt2: 2 / 11,
    omega: 6 / 11,
    loss: 2.5 - 0.625 - (6 / 11) ** 2 / 16,
  })
})

test('平面多点 P05 · 光滑地面分担同一时刻粗糙墙面施加的竖直冲量', () => {
  const f = read(corner(0))
  // 竖墙接触点无滑动给出 ω=1，墙面切向冲量 −0.25，地面需补足 0.25。
  verify(f, { vx: 1, vy: 0.5, Jn1: 3, Jn2: 1.75, Jt1: -0.25, Jt2: 0, omega: 1, loss: 1.8125 })
})

test('平面多点 P06 · 独立轨道碰撞与两面粗糙墙同刻发生，能量损失相加', () => {
  const s = corner()
  s.bodies.push(
    { id: 'B', motion: 'path', mass: 1, x: 3, y: 3, speed: 1, angle: 0 },
    { id: 'C', motion: 'path', mass: 1, x: 4, y: 3, speed: 0, angle: 0 },
  )
  s.strikes!.unshift({ a: 'B', b: 'C', separation: 0.5, restitution: 0.5 })
  verify(read(s), {
    vx: 1,
    vy: 0.5,
    v2: 0.25,
    v3: 0.75,
    Jn1: 0.75,
    Jn2: 35 / 11,
    Jn3: 20 / 11,
    omega: 6 / 11,
    loss: 2.5 - 0.625 - (6 / 11) ** 2 / 16 + 0.1875,
  })
})

test('平面多点 P07 · 粗糙接触经光滑邻接触连到杆、滚轮或偏移点时拒算', () => {
  for (const kind of ['rod', 'rolling', 'offset']) {
    const s = chain()
    const c = s.bodies[2],
      edge = s.strikes![1]
    delete edge.friction
    if (kind === 'rod') {
      c.shape = 'rod'
      edge.separation = 1
    }
    if (kind === 'rolling') {
      c.motion = 'path'
      c.rolling = true
      c.speed = -2
      c.angle = 0
      delete c.spin
    }
    if (kind === 'offset') {
      edge.offsetB = 0
      edge.separation = 1
    }
    assert.throws(() => solve(s), /同时多点粗糙冲击/)
  }
})

test('平面多点 P08 · 经其他光滑接触连接带角传动的圆盘时拒算', () => {
  const s = chain()
  delete s.strikes![1].friction
  s.couplings = [{ id: '传动', kind: 'joint', terms: [{ body: 'C', angular: true, coefficient: 1 }] }]
  assert.throws(() => solve(s), /多点粗糙冲击组不能与绳/)
})

test('平面多点 P09 · 两墙恢复条件强制净增能时拒算', () => {
  // 法线 (1,0) 与 (−.8,.6) 同时接触。给定条件将要求 vx≥1 且 vy≥4vx/3。
  const s = scene(
    [disk('A', 0.5, 1.5, -1, -1)],
    [
      { a: 'A', wall: { angle: 0, distance: 0 }, restitution: 1, friction: 0.001 },
      {
        a: 'A',
        wall: { angle: (Math.atan2(0.6, -0.8) * 180) / Math.PI, distance: 0 },
        restitution: 1,
        friction: 0.001,
      },
    ],
  )
  assert.throws(() => solve(s), /动能增加/)
})
