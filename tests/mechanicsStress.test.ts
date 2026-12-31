import test from 'node:test'
import { strict as assert } from 'node:assert'
import { solve } from '../src/core/solve'
import type { Body, Scene, Solution, Strike } from '../src/core/types'

const path = (id: string, override: Partial<Body> = {}): Body => ({
  id,
  motion: 'path',
  mass: 1,
  angle: 0,
  speed: 0,
  ...override,
})
const plane = (id: string, override: Partial<Body> = {}): Body => ({
  id,
  motion: 'plane',
  mass: 1,
  angle: 0,
  speed: 0,
  ...override,
})
function near(value: number, expected: number, eps = 2e-7) {
  assert.ok(
    Math.abs(value - expected) <= eps * Math.max(1, Math.abs(expected)),
    `实测 ${value}，预期 ${expected}`,
  )
}
function readings(data: Record<string, number>, expected: Record<string, number>) {
  for (const [key, x] of Object.entries(expected)) {
    assert.ok(key in data, '缺少 ' + key)
    near(data[key], x)
  }
}
function exercise(question: string, duration: number, bodies: Body[], extra: Partial<Scene> = {}): Solution {
  const scene: Scene = {
    domain: 'mechanism',
    title: '组合系统解析核对',
    question,
    duration,
    bodies,
    gravity: 10,
    ...extra,
  }
  const original = structuredClone(scene)
  const result = solve(scene)
  assert.deepEqual(scene, original)
  assert.ok(result.frames.length >= 2)
  near(result.frames.at(-1)!.t, duration)
  for (const [i, f] of result.frames.entries()) {
    if (i) assert.ok(f.t > result.frames[i - 1].t)
    for (const [j, b] of f.bodies.entries()) {
      near(
        b.forces.reduce((s, p) => s + p.fx, 0),
        bodies[j].mass! * b.ax,
        2e-6,
      )
      near(
        b.forces.reduce((s, p) => s + p.fy, 0),
        bodies[j].mass! * b.ay,
        2e-6,
      )
    }
  }
  return result
}
const final = (solution: Solution) => solution.frames.at(-1)!.values

test('组合系统 M01 · 惯性轮两边各悬一物，重端加一根弹簧，验证全程张力和振动相位', () => {
  // 以 B 下移为 q。等效质量 2+3+0.5/0.5²=7 kg，7q″+7q=10。
  const r = exercise(
    'A、B 经惯性轮连接，B 下方固定弹簧从原长开始压缩，求转角和两段张力。',
    Math.PI,
    [
      path('A', { angle: -90, mass: 2, x: -0.5, y: 3 }),
      path('B', { angle: -90, mass: 3, x: 0.5, y: 3 }),
      { id: 'C', motion: 'pin', mass: 4, x: 0, y: 5, shape: 'disk', radius: 0.5, spin: 0 },
    ],
    {
      couplings: [
        {
          kind: 'cable',
          id: 'L',
          terms: [
            { body: 'A', coefficient: -1 },
            { body: 'C', angular: true, coefficient: -0.5 },
          ],
        },
        {
          kind: 'cable',
          id: 'R',
          terms: [
            { body: 'B', coefficient: -1 },
            { body: 'C', angular: true, coefficient: 0.5 },
          ],
        },
        { kind: 'spring', id: 'S', k: 7, extension: 0, terms: [{ body: 'B', coefficient: 1 }] },
      ],
    },
  )
  for (const { t, values } of r.frames) {
    const q = (10 / 7) * (1 - Math.cos(t)),
      u = (10 / 7) * Math.sin(t),
      a = (10 / 7) * Math.cos(t)
    readings(values, {
      s: -q,
      s2: q,
      phi3: 2 * q,
      omega3: 2 * u,
      v: -u,
      v2: u,
      a2: a,
      T1: 20 + 2 * a,
      T2: 20 + 4 * a,
      T3: -7 * q,
      Us3: 3.5 * q * q,
      Ktotal: 3.5 * u * u,
      energy: 350,
    })
  }
})

test('组合系统 M02 · 斜坡纯滚动实心球，摩擦力、转动动能及机械能逐帧闭合', () => {
  const sphere = path('A', {
    shape: 'sphere',
    radius: 0.5,
    mass: 7,
    angle: -30,
    rolling: true,
    muStatic: 0.3,
  })
  const r = exercise('实心球自静止从三十度斜坡滚下，静摩擦力与转动动能是多少？', 1.4, [sphere])
  for (const { t, values } of r.frames) {
    const a = 25 / 7,
      v = a * t,
      s = 0.5 * v * t
    readings(values, {
      s,
      v,
      a,
      omega: -2 * v,
      alpha: -2 * a,
      phi: -2 * s,
      N: 35 * Math.sqrt(3),
      f: -10,
      Kr: 1.4 * v * v,
      K: 35 * s,
      energy: 0,
    })
  }
  assert.throws(
    () => exercise('减小摩擦因数，检查纯滚动能否成立。', 1, [{ ...sphere, muStatic: 0.1 }]),
    /静摩擦/,
  )
})

test('组合系统 M03 · 受驱动转矩的薄环压向天花板，右侧支撑改变滚动方向', () => {
  // (m + I/r²)a = F + τ/r，f = ma−F。
  const r = exercise('薄环同时受水平拉力、向上推力和转矩，求角加速度。', 1.2, [
    path('A', {
      shape: 'ring',
      radius: 0.5,
      mass: 2,
      force: 6,
      torque: 1,
      fy: 40,
      rolling: true,
      support: 'right',
      muStatic: 0.2,
    }),
  ])
  readings(final(r), { a: 2, alpha: 4, s: 1.44, phi: 2.88, f: -2, N: 20, W: 11.52, K: 11.52 })
})

test('组合系统 M04 · 六车五处同时碰撞，逐对恢复率与系统动量同时满足', () => {
  const v = [5, 3, 1, -1, -3, -5]
  const bodies = v.map((speed, i) => path(String.fromCharCode(65 + i), { x: 2 * i, radius: 0.5, speed }))
  const strikes = bodies.slice(1).map((b, i) => ({ a: bodies[i].id, b: b.id, restitution: 0.5 }))
  const r = exercise('六辆等质量小车等间距排列，各相邻车同时碰撞，求末速度与总损失。', 1, bodies, { strikes })
  const last = r.frames.at(-1)!
  last.bodies.forEach((b, i) => {
    near(b.vx, -0.5 * v[i])
    near(b.x, 2 * i + 0.25 * v[i])
  })
  readings(last.values, { Ktotal: 8.75, loss: 26.25 })
})

test('组合系统 M05 · 余绳收紧后两车共同撞击第三车，冲量沿绳传递', () => {
  // 1/4 s 时 A 追上绳长限制，两车变为 2 m/s。1 s 时 B 撞 C。
  const r = exercise(
    'A 先拉紧绳带动 B，B 再弹性撞上 C，求末速度和能量损失。',
    1.3,
    [path('A', { x: 0, speed: 4 }), path('B', { x: 2 }), path('C', { x: 4 })],
    {
      couplings: [
        {
          kind: 'cable',
          id: 'R',
          slack: 1,
          terms: [
            { body: 'A', coefficient: -1 },
            { body: 'B', coefficient: 1 },
          ],
        },
      ],
      strikes: [{ a: 'B', b: 'C', separation: 0.5, restitution: 1 }],
    },
  )
  readings(final(r), {
    v: 2 / 3,
    v2: 2 / 3,
    v3: 8 / 3,
    x: 2.7,
    x2: 3.7,
    x3: 4.8,
    loss: 4,
    Ktotal: 4,
    slack1: 0,
  })
})

test('组合系统 M06 · 二维斜碰光滑圆片，独立核对法向冲量与碰后位置', () => {
  // t=1 s，n=(.6,.8)，法向接近速度 1.8，冲量为 (1+.5)×1.8×6/5。
  const r = exercise(
    '平面上 A 横向运动，与偏置静止的 B 斜碰，求两片速度分量。',
    1.5,
    [plane('A', { mass: 2, radius: 0.5, speed: 3 }), plane('B', { mass: 3, radius: 0.5, x: 3.6, y: 0.8 })],
    { gravity: 0, strikes: [{ a: 'A', b: 'B', restitution: 0.5 }] },
  )
  readings(final(r), {
    vx: 2.028,
    vy: -1.296,
    vx2: 0.648,
    vy2: 0.864,
    x: 4.014,
    y: -0.648,
    x2: 3.924,
    y2: 1.232,
    loss: 1.458,
  })
})

test('组合系统 M07 · 匀质杆单端触壁，角冲量带动原先静止的自转自由度', () => {
  const b = plane('A', { mass: 3, shape: 'rod', radius: 1, spin: 0, y: 1, speed: 2, angle: -90 })
  const hit: Strike = { a: 'A', offsetA: 1, wall: { angle: 90, distance: 0 }, restitution: 1 }
  const r = exercise('自由杆右端与光滑平台弹性碰撞，求质心速度和角速度。', 0.6, [b], {
    gravity: 0,
    strikes: [hit],
  })
  readings(final(r), { vy: -1, y: -0.1, omega: 3, phi: 0.3, Kr: 4.5, K: 6, loss: 0 })
})

test('组合系统 M08 · 同一根杆两端同时触地，对称冲量消去净角冲量', () => {
  const b = plane('A', { mass: 3, shape: 'rod', radius: 1, spin: 0, y: 1, speed: 2, angle: -90 })
  const strikes = [-1, 1].map((offsetA) => ({
    a: 'A',
    offsetA,
    wall: { angle: 90, distance: 0 },
    restitution: 0.5,
  }))
  const r = exercise('水平杆两端同时触壁，恢复系数相同，碰后是否转动？', 0.8, [b], { gravity: 0, strikes })
  readings(final(r), { vy: 1, y: 0.3, omega: 0, phi: 0, K: 1.5, loss: 4.5 })
})

test('组合系统 M09 · 以杆端为轴的大幅摆动，平行轴定理与质心运动一致', () => {
  const r = exercise('均匀杆自水平线由静止下摆，求质心轨迹与角加速度。', 0.75, [
    { id: 'A', motion: 'pin', mass: 3, shape: 'rod', radius: 1, offset: 1, spin: 0 },
  ])
  for (const { values: f } of r.frames) {
    const c = Math.cos(f.phi),
      s = Math.sin(f.phi)
    readings(f, {
      I: 4,
      x: c,
      y: s,
      alpha: -7.5 * c,
      vx: -s * f.omega,
      vy: c * f.omega,
      K: 2 * f.omega ** 2,
      energy: 0,
    })
    near(f.omega ** 2, -15 * s)
  }
})

test('组合系统 M10 · 封闭圆弧跨过一周接缝，向心力与速度保持连续', () => {
  const r = exercise(
    '无重力时质点在圆轨道内匀速运动一周多，求位置及支持力。',
    2.5 * Math.PI,
    [
      path('A', {
        mass: 3,
        speed: 2,
        track: [{ length: 4 * Math.PI, bend: 360 }],
        support: 'left',
        exit: 'repeat',
      }),
    ],
    { gravity: 0 },
  )
  for (const { t, values } of r.frames)
    readings(values, {
      x: 2 * Math.sin(t),
      y: 2 * (1 - Math.cos(t)),
      vx: 2 * Math.cos(t),
      vy: 2 * Math.sin(t),
      N: 6,
      an: 2,
    })
})

test('组合系统 M11 · 四分之一圆弧末端切向飞出，切换前后坐标连续', () => {
  const r = exercise(
    '质点沿四分之一圆弧运动，末端飞出四分之一秒后的位置在哪里？',
    Math.PI / 2 + 0.25,
    [path('A', { speed: 2, track: [{ length: Math.PI, bend: 90 }], exit: 'fly' })],
    { gravity: 0 },
  )
  readings(final(r), { x: 2, y: 2.5, vx: 0, vy: 2, N: 0, an: 0 })
  assert.equal(r.frames.at(-1)!.bodies[0].released, true)
})

test('组合系统 M12 · 双向传动初速度冲突与重复约束均拒绝', () => {
  const joint = {
    id: 'L',
    kind: 'joint' as const,
    terms: [
      { body: 'A', coefficient: 1 },
      { body: 'B', coefficient: -2 },
    ],
  }
  assert.throws(
    () =>
      exercise('两车初速度不符合传动倍率。', 0.5, [path('A', { speed: 1 }), path('B')], {
        couplings: [joint],
      }),
    /初速度/,
  )
  assert.throws(
    () =>
      exercise('重复指定同一传动装置无法唯一分配反力。', 0.5, [path('A'), path('B')], {
        couplings: [joint, { ...joint, id: 'R' }],
      }),
    /约束存在/,
  )
})

test('组合系统 M13 · 一步内高速穿过两个接触根，区分擦边与轻微偏碰', () => {
  // 两球半径均为 1 cm。0.01 s 内相对运动 3 m，首尾都完全分离。
  for (const h of [0, 1e-6, 0.1]) {
    const r = exercise(
      '高速小球贴近另一静止球经过，若有冲击求首次接触时刻与第二球速度。',
      0.01,
      [plane('A', { speed: 300, radius: 0.01 }), plane('B', { x: 1.5, y: 0.02 * (1 - h), radius: 0.01 })],
      { gravity: 0, strikes: [{ a: 'A', b: 'B', restitution: 1 }] },
    )
    const cosine = Math.sqrt(2 * h - h * h)
    readings(final(r), { impacts: h === 0 ? 0 : 1, v2: 300 * cosine, Ktotal: 45000 })
    if (h) near(r.stages!.find((s) => s.kind === 'impact')!.start, (1.5 - 0.02 * cosine) / 300, 1e-10)
  }
})
