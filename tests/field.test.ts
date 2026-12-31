import { test } from 'node:test'
import assert from 'node:assert/strict'
import katex from 'katex'
import { fieldExamples } from '../src/core/field'
import type { Scene, Body, Field } from '../src/core/types'
import { solve } from '../src/core/solve'

const E = (ex: number, ey: number): Field => ({ kind: 'electric', ex, ey })
const B = (bz: number): Field => ({ kind: 'magnetic', bz })
const make = (
  question: string,
  fields: Field[],
  p: Partial<Body> = {},
  duration = 1,
  gravity = 0,
): Scene => ({
  domain: 'field',
  title: '匀强场测试',
  question,
  fields,
  duration,
  gravity,
  bodies: [{ id: 'P', mass: 1, charge: 1, speed: 0, angle: 0, ...p }],
})
function near(x: number, y: number, tolerance = 1e-10) {
  assert.ok(Math.abs(x - y) <= tolerance, x + ' ≠ ' + y)
}
function run(scene: Scene) {
  const answer = solve(scene)
  for (const s of answer.steps) if (s.formula) katex.renderToString(s.formula, { throwOnError: true })
  for (const m of answer.metrics) assert.equal(m.value, answer.frames.at(-1)!.values[m.key])
  for (const frame of answer.frames)
    for (const [i, b] of frame.bodies.entries()) {
      const m = scene.bodies[i].mass!
      near(
        b.forces.reduce((a, f) => a + f.fx, 0),
        b.ax * m,
        1e-9,
      )
      near(
        b.forces.reduce((a, f) => a + f.fy, 0),
        b.ay * m,
        1e-9,
      )
    }
  return answer.frames
}

test('电场与重力反向，微粒竖直净加速度 −4 m/s²', () => {
  const frames = run(fieldExamples[0])
  for (const {
    bodies: [p],
    t,
  } of frames) {
    near(p.x, 3 * t)
    near(p.y, -2 * t * t)
    near(p.vy, -4 * t)
  }
  const last = frames.at(-1)!.values
  near(last.v, 5)
  near(last.K, 0.025)
  near(last.WE, -0.024)
  near(last.Wg, 0.04)
})

test('两种电荷在同一垂直向外磁场中反向偏转', () => {
  const frames = run(fieldExamples[1])
  for (const {
    bodies: [a, b],
    values,
  } of frames) {
    near(a.x, b.x)
    near(a.y, -b.y)
    near(a.vx, b.vx)
    near(a.vy, -b.vy)
    near(Math.hypot(a.x, a.y + 2.5), 2)
    near(values['A.R'], 2)
    near(values['B.T'], Math.PI)
  }
  const [a, b] = frames.at(-1)!.bodies
  near(a.x, 2)
  near(a.y, -2.5)
  near(a.vy, -4)
  near(b.vy, 4)
})

test('正粒子从静止进入竖直电场与出纸面磁场，形成摆线', () => {
  const frames = run(
    make('q/m=1 C/kg，在 Ey=1 V/m、Bz=1 T 中走完 2π s，求轨迹。', [E(0, 1), B(1)], {}, 2 * Math.PI),
  )
  for (const {
    t,
    bodies: [p],
    values,
  } of frames) {
    near(p.x, t - Math.sin(t))
    near(p.y, 1 - Math.cos(t))
    near(p.vx, 1 - Math.cos(t))
    near(p.vy, Math.sin(t))
    near(values.K, p.y)
  }
})
test('速度选择器：4 m/s 入射时不偏转', () => {
  const end = run(
    make('Ey=8 V/m，Bz=2 T，粒子以4 m/s水平射入，1s内有偏转吗？', [B(2), E(0, 8)], { speed: 4 }),
  ).at(-1)!
  near(end.values.x, 4)
  near(end.values.y, 0)
  near(end.values.a, 0)
})
test('弱磁场极限保留一阶竖直偏转，B=0 时还原匀加速', () => {
  for (const bz of [0, 1e-12, -1e-12]) {
    const end = run(
      make('水平电场 6 V/m，改变极小法向磁感应强度，观察静止释放后 1 s 的位置。', [B(bz), E(6, 0)]),
    ).at(-1)!
    near(end.values.x, 3)
    near(end.values.y, -bz, 1e-24)
    near(end.values.vx, 6)
    near(end.values.vy, -3 * bz, 1e-24)
  }
})
test('零电荷粒子只受重力，竖直上抛 2 s 返回原处', () => {
  const end = run(
    make(
      '中性粒子从 (2,3) 以 10 m/s 竖直上抛，g=10。求 2 s 后的位置。',
      [E(10, 1), B(2)],
      { x: 2, y: 3, speed: 10, angle: 90, charge: 0 },
      2,
      10,
    ),
  ).at(-1)!
  near(end.values.x, 2)
  near(end.values.y, 3)
  near(end.values.vy, -10)
})
test('负电荷、电场、磁场与重力共同作用，用独立 RK4 参考轨迹核对', () => {
  const frames = run(
    make(
      '2 kg、−1 C 的理想粒子从原点水平向右 2 m/s 射入 E=(4,5) V/m、Bz=2 T，g=2，求 2 s 内轨迹。',
      [E(4, 5), B(2)],
      { mass: 2, charge: -1, speed: 2 },
      2,
      2,
    ),
  )
  let y = [0, 0, 2, 0]
  const rhs = ([, , u, v]: number[]) => [u, v, -2 - v, -4.5 + u]
  const add = (x: number[], k: number[], h: number) => x.map((v, i) => v + k[i] * h)
  const dt = 2 / (frames.length - 1) / 10
  for (const [
    i,
    {
      bodies: [b],
    },
  ] of frames.entries()) {
    if (i)
      for (let j = 0; j < 10; j++) {
        const a = rhs(y),
          k = rhs(add(y, a, dt / 2)),
          c = rhs(add(y, k, dt / 2)),
          d = rhs(add(y, c, dt))
        y = y.map((v, i) => v + (dt * (a[i] + 2 * k[i] + 2 * c[i] + d[i])) / 6)
      }
    near(b.x, y[0])
    near(b.y, y[1])
    near(b.vx, y[2])
    near(b.vy, y[3])
  }
})
test('高速回转按周期提高采样率，10 圈后回到起点', () => {
  const frames = run(
    make('荷质比为1，初速度3，Bz为−2，求10π秒后的状态。', [B(-2)], { speed: 3 }, 10 * Math.PI),
  )
  assert.ok(frames.length >= 801)
  const p = frames.at(-1)!.bodies[0]
  near(p.x, 0)
  near(p.y, 0)
  near(p.vx, 3)
  near(p.vy, 0)
})
test('微观带电粒子的荷质比与纳秒级观察时间不丢失', () => {
  const frames = run(
    make(
      '质量 1×10⁻³⁰ kg、电荷 −1×10⁻¹⁹ C 的粒子，以 10⁶ m/s 射入 0.01 T 磁场，求四分之一周期时的轨迹。',
      [B(0.01)],
      { mass: 1e-30, charge: -1e-19, speed: 1e6 },
      Math.PI * 5e-10,
    ),
  )
  const p = frames.at(-1)!.bodies[0]
  near(p.x, 0.001)
  near(p.y, 0.001)
  near(p.vy, 1e6)
  near(frames[0].bodies[0].forces[0].fy, 1e-15, 1e-28)
})
const invalid: [string, Partial<Scene>][] = [
  ['未说明重力', { gravity: undefined }],
  ['缺少时长', { duration: undefined }],
  ['未给电荷量', { bodies: [{ id: 'P', speed: 1, mass: 1, angle: 0 }] }],
  ['缺少电场分量', { fields: [{ kind: 'electric', ex: 1 } as Field] }],
  ['磁场单位误填成电压', { units: { bz: 'V' } }],
  ['重复磁场', { fields: [B(1), B(2)] }],
  ['两秒内回转过多', { fields: [B(100)], duration: 2 }],
  ['超出经典近似', { fields: [E(5e7, 0)] }],
  [
    '输入坐标数量级无法分辨微小位移',
    { fields: [E(1, 0)], bodies: [{ id: 'A', speed: 1, mass: 1, charge: 1, angle: 0, x: 1e20 }] },
  ],
]
for (const [reason, delta] of invalid)
  test('场模型拒绝' + reason, () => {
    assert.throws(() => solve({ ...make(reason, [B(1)]), ...delta }))
  })
