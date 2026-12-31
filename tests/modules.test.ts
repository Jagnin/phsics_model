import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToString } from 'katex'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import type { Scene } from '../src/core/types'
import { solve } from '../src/core/solve'
import { moduleExamples } from '../src/core/modules'
import { ModuleDiagram } from '../src/core/ModuleDiagram'

const [track, wheel, satellite, scale, crane, buoy, table, mixed, glass, mix] = moduleExamples
const near = (a: number, b: number) =>
  assert.ok(
    Number.isFinite(a) && Math.abs(a - b) <= 2e-9 * Math.max(1, Math.abs(b)),
    '实际 ' + a + '，参考值 ' + b,
  )
type CheckCase = [Scene, Record<string, number>]
function problem(question: string, scene: Omit<Scene, 'title' | 'question'>): Scene {
  return { ...scene, title: question.slice(0, 13), question }
}
const branch = (id: string, from: string, to: string, resistance: number) => ({ id, from, to, resistance })

// Hand-calculated references. These cases test parameters and topology, not question keywords.
const cases: CheckCase[] = [
  [track, { time: 2, position: 4, v1: 0, v2: 3, impulse: -4, loss: 0, E: 4.5 }],
  [wheel, { v: 4, F: 4, a: 20, T: Math.PI * 0.4, omega: 5, E: 1.6 }],
  [satellite, { v: 7075.1148400573675, T: 7104.546511789, a: 6.25715625 }],
  [scale, { mass: 2, left: 12, right: 12, reaction: 50 }],
  [crane, { force: 200, distance: 12, useful: 1800, total: 2400, extra: 600 }],
  [buoy, { buoyancy: 30, immersion: 0.3, support: 0, pressure: 9000 }],
  [table, { pressure: 2500, force: 50 }],
  [mixed, { resistance: 4, current: 3, power: 36, i0: 3, i1: 1, i2: 2, node0: 6 }],
  [glass, { reflection: 30, refraction: 48.590377890729, critical: 41.81031489578 }],
  [mix, { temperature: 39.5, heat: 8190, heat0: -8190, heat1: 8190 }],

  [
    problem('1 kg 磁吸小车以 4 m/s 从原点追上前方 3 m 处静止的 3 kg 小车，两车粘合。求共同速度与动能损失。', {
      domain: 'collision',
      restitution: 0,
      bodies: [
        { id: 'A', mass: 1, x: 0, velocity: 4 },
        { id: 'B', mass: 3, x: 3, velocity: 0 },
      ],
    }),
    { v1: 1, v2: 1, loss: 6, time: 0.75, position: 3 },
  ],
  [
    problem('两个 2 kg 冰壶从 −2、2 m 处均以 3 m/s 相向滑行，恢复系数 0.5。求两者碰后速度。', {
      domain: 'collision',
      restitution: 0.5,
      duration: 2,
      bodies: [
        { id: 'A', mass: 2, x: -2, velocity: 3 },
        { id: 'B', mass: 2, x: 2, velocity: -3 },
      ],
    }),
    { v1: -1.5, v2: 1.5, time: 2 / 3, loss: 13.5, p: 0 },
  ],
  [
    problem(
      '两颗等质量珠子向左运动。前珠位于 −5 m，以 1 m/s 运动，后珠位于 −1 m，以 5 m/s 运动。完全弹性碰撞后各自速度如何？',
      {
        domain: 'collision',
        restitution: 1,
        bodies: [
          { id: '前', mass: 0.01, x: -5, velocity: -1 },
          { id: '后', mass: 0.01, x: -1, velocity: -5 },
        ],
      },
    ),
    { v1: -5, v2: -1, position: -6, time: 1, loss: 0 },
  ],
  [
    problem(
      '质量 1 kg 的无人机在半径 3 m 的圆轨道以 6 m/s 匀速飞行。由正 x 轴逆时针运动 π/4 秒后，求速度与加速度分量。',
      {
        domain: 'circular',
        duration: Math.PI / 4,
        bodies: [{ id: 'A', mass: 1, radius: 3, velocity: 6 }],
      },
    ),
    { vx: -6, vy: 0, ax: 0, ay: -12, E: 18 },
  ],
  [
    problem('脚踏杆左边 0.8 m 处放 4 kg 配重，右边 1 m 处放 2 kg 配重。求合力矩。g 取 10。', {
      domain: 'lever',
      gravity: 10,
      bodies: [
        { id: 'L', mass: 4, x: -0.8 },
        { id: 'R', mass: 2, x: 1 },
      ],
    }),
    { left: 32, right: 20, torque: 12 },
  ],
  [
    problem('杆左侧 2 m 处有 3 kg，右侧 1 m 处有 6 kg，另有 4 kg 正好压在支点。g 取 10。求支持力。', {
      domain: 'lever',
      gravity: 10,
      bodies: [
        { id: 'L', mass: 3, x: -2 },
        { id: 'O', mass: 4, x: 0 },
        { id: 'R', mass: 6, x: 1 },
      ],
    }),
    { torque: 0, reaction: 130 },
  ],
  [
    problem('三段承重绳的理想滑轮组匀速提升 9 kg 的斗筐 0.4 m。g 取 9.8。求拉力及做功。', {
      domain: 'pulley',
      strands: 3,
      height: 0.4,
      efficiency: 1,
      bodies: [{ id: '筐', mass: 9 }],
    }),
    { force: 29.4, distance: 1.2, total: 35.28, extra: 0 },
  ],
  [
    problem(
      '体积 0.001 m³、底面积 0.01 m²、质量 3 kg 的等截面矿石沉在 2 m 深的水池底，底面可进水。求底部支持力，水密度 1000，g 取 10。',
      {
        domain: 'fluid',
        gravity: 10,
        density: 1000,
        depth: 2,
        bodies: [{ id: '矿石', mass: 3, volume: 0.001, area: 0.01 }],
      },
    ),
    { support: 20, buoyancy: 10, pressure: 20000, immersion: 0.1 },
  ],
  [
    problem(
      '漂浮木墩原在深水，现将液深降至 0.1 m。其质量 6 kg，体积 0.01 m³，底面积 0.02 m²，直立触底且底面可进水。水密度 1000，g 取 10，求支持力。',
      {
        domain: 'fluid',
        gravity: 10,
        density: 1000,
        depth: 0.1,
        bodies: [{ id: '木墩', mass: 6, volume: 0.01, area: 0.02 }],
      },
    ),
    { support: 40, buoyancy: 20, pressure: 1000, immersion: 0.1 },
  ],
  [
    problem(
      '中性浮力舱质量 8 kg，体积 0.01 m³，底面 0.1 m²，在密度 800 的油液中悬浮，液深 2 m，g 取 10。求浮力。',
      {
        domain: 'fluid',
        gravity: 10,
        density: 800,
        depth: 2,
        bodies: [{ id: '舱', mass: 8, volume: 0.01, area: 0.1 }],
      },
    ),
    { buoyancy: 80, support: 0, pressure: 16000 },
  ],
  [
    problem('一只质量 0.3 kg 的探测器稳放在水平积雪上，接触面积 0.015 m²，求压强，g 取 9.8。', {
      domain: 'fluid',
      bodies: [{ id: '探测器', mass: 0.3, area: 0.015 }],
    }),
    { pressure: 196, force: 2.94 },
  ],
  [
    problem('5 V 理想电源接 25 Ω 加热丝，电阻的参考方向取负极至正极。通电 60 s，求方向电流与电能。', {
      domain: 'circuit',
      voltage: 5,
      duration: 60,
      bodies: [branch('R', 'N', 'P', 25)],
    }),
    { current: 0.2, i0: -0.2, power: 1, energy: 60 },
  ],
  [
    problem('电桥两臂分别为串联的 2、4 Ω 和 3、6 Ω，中点间并一只 5 Ω 表头，接 9 V。求表头电流和总电流。', {
      domain: 'circuit',
      voltage: 9,
      bodies: [
        branch('R1', 'P', 'A', 2),
        branch('R2', 'A', 'N', 4),
        branch('R3', 'P', 'B', 3),
        branch('R4', 'B', 'N', 6),
        branch('R5', 'A', 'B', 5),
      ],
    }),
    { current: 2.5, resistance: 3.6, i4: 0, node0: 6, node1: 6 },
  ],
  [
    problem('非平衡电桥两臂为 1、2 Ω 及 2、1 Ω 串联，两中点 A、B 间跨 1 Ω，电源 7 V。求桥路电流。', {
      domain: 'circuit',
      voltage: 7,
      bodies: [
        branch('R1', 'P', 'A', 1),
        branch('R2', 'A', 'N', 2),
        branch('R3', 'P', 'B', 2),
        branch('R4', 'B', 'N', 1),
        branch('R5', 'A', 'B', 1),
      ],
    }),
    { node0: 4, node1: 3, i4: 1, current: 5, power: 35 },
  ],
  [
    problem('折射率 1 的光束入射介质与折射率 √2 的透明块相接，入射角 45°。求折射角。', {
      domain: 'optics',
      angle: 45,
      bodies: [
        { id: 'A', index: 1 },
        { id: 'B', index: Math.SQRT2 },
      ],
    }),
    { refraction: 30 },
  ],
  [
    problem('光线从折射率 2 的晶体射向真空，入射角 30°，折射光是否沿界面？', {
      domain: 'optics',
      angle: 30,
      bodies: [
        { id: '晶体', index: 2 },
        { id: '真空', index: 1 },
      ],
    }),
    { refraction: 90, critical: 30 },
  ],
  [
    problem('1 kg、20 °C 与 3 kg、80 °C 两份水绝热混合。比热容均为 4200，求平衡温度。', {
      domain: 'thermal',
      bodies: [
        { id: '甲', mass: 1, temperature: 20, specificHeat: 4200 },
        { id: '乙', mass: 3, temperature: 80, specificHeat: 4200 },
      ],
    }),
    { temperature: 65, heat: 189000 },
  ],
  [
    problem(
      '三块金属的热容都为 100 J/K，温度依次是 −10、20、50 °C。绝热接触至平衡，求中间温度金属的净吸热。',
      {
        domain: 'thermal',
        bodies: [
          { id: 'A', mass: 1, temperature: -10, specificHeat: 100 },
          { id: 'B', mass: 0.5, temperature: 20, specificHeat: 200 },
          { id: 'C', mass: 0.25, temperature: 50, specificHeat: 400 },
        ],
      },
    ),
    { temperature: 20, heat: 3000, heat1: 0 },
  ],
]
for (const [i, [scene, reference]] of cases.entries()) {
  test('扩展题 ' + (i + 1) + ' · ' + scene.question, () => {
    const initial = structuredClone(scene)
    const result = solve(scene)
    assert.deepEqual(scene, initial)
    const metrics = Object.fromEntries(result.metrics.map((m) => [m.key, m.value]))
    for (const [key, value] of Object.entries(reference)) near(metrics[key], value)
    for (const row of result.steps) {
      if (row.formula) renderToString(row.formula, { throwOnError: true, strict: 'error' })
    }
    if (scene.domain === 'collision') {
      assert.ok(result.frames.some((f) => f.t === metrics.time))
      for (const f of result.frames) {
        for (const [i, b] of f.bodies.entries()) {
          const expected = f.t < metrics.time ? scene.bodies[i].velocity! : metrics['v' + (i + 1)]
          near(b.vx, expected)
          near(f.values['v' + (i + 1)], expected)
          near(
            b.x,
            f.t < metrics.time
              ? scene.bodies[i].x! + f.t * expected
              : metrics.position + (f.t - metrics.time) * expected,
          )
        }
        near(f.values.p, metrics.p)
        near(f.values.E + f.values.loss, result.frames[0].values.E)
      }
    } else if (scene.domain === 'circular') {
      for (const f of result.frames) {
        const b = f.bodies[0],
          body = scene.bodies[0]
        near(Math.hypot(b.x, b.y), body.radius!)
        near(Math.hypot(b.vx, b.vy), metrics.v)
        near(f.values.vx, b.vx)
        near(f.values.ay, b.ay)
        near(b.ax, -b.x * metrics.omega ** 2)
        near(b.ay, -b.y * metrics.omega ** 2)
      }
    } else {
      assert.deepEqual(result.frames, [])
      const svg = renderToStaticMarkup(createElement(ModuleDiagram, { scene, solution: result }))
      assert.match(svg, /<svg /)
      assert.doesNotMatch(svg, /NaN|undefined|Infinity/)
    }
  })
}

test('扩展题 29 · 玻璃入射角改为 60°，发生全反射，不能画出折射光线', () => {
  const scene = { ...glass, angle: 60 }
  const result = solve(scene)
  assert.ok(!result.metrics.some((m) => m.key === 'refraction'))
  const svg = renderToStaticMarkup(createElement(ModuleDiagram, { scene, solution: result }))
  assert.match(svg, /全反射/)
  assert.doesNotMatch(svg, /折射 \d/)
})

test('扩展题 30 · 调压电源调至 0 V，串并联网络中所有电流和电压为零，等效电阻仍然是 4 Ω', () => {
  const result = solve({ ...mixed, voltage: 0 })
  for (const metric of result.metrics) near(metric.value, metric.key === 'resistance' ? 4 : 0)
  for (const step of result.steps)
    if (step.formula) renderToString(step.formula, { throwOnError: true, strict: 'error' })
})

test('扩展题 31 · 两侧介质相同，玻璃中 50° 的入射光线应保持原方向', () => {
  const solution = solve({
    ...glass,
    angle: 50,
    bodies: [
      { id: 'A', index: 1.5 },
      { id: 'B', index: 1.5 },
    ],
  })
  assert.deepEqual(
    solution.metrics.map((m) => m.key),
    ['refraction'],
  )
  near(solution.metrics[0].value, 50)
})

const incorrect: [string, Scene, RegExp][] = [
  ['没有说明滑块碰撞的弹性程度', { ...track, restitution: undefined }, /恢复系数/],
  ['滑块互相远离', { ...track, bodies: [{ ...track.bodies[0], velocity: -3 }, track.bodies[1]] }, /接近/],
  ['观察时间只有 0.1 秒，尚未碰撞', { ...track, duration: 0.1 }, /时长/],
  ['轨道速度与引力条件不相容', { ...satellite, bodies: [{ ...satellite.bodies[0], velocity: 5 }] }, /不符/],
  [
    '杠杆两端所挂质量都未知',
    {
      ...scale,
      bodies: [
        { id: 'A', x: 1 },
        { id: 'B', x: -1 },
      ],
    },
    /未知量/,
  ],
  [
    '杠杆在支点处求未知质量',
    {
      ...scale,
      bodies: [
        { id: 'A', x: 1, mass: 2 },
        { id: 'B', x: 0 },
      ],
    },
    /支点/,
  ],
  ['滑轮组未给效率，未说明是否理想', { ...crane, efficiency: undefined }, /效率/],
  ['承重绳段为小数', { ...crane, strands: 3.4 }, /整数/],
  ['浮标缺少液体密度', { ...buoy, density: undefined }, /密度/],
  ['电路负极与正极之间断开', { ...mixed, bodies: [branch('R', 'P', 'A', 3)] }, /通路/],
  ['孤立电阻支路', { ...mixed, bodies: [...mixed.bodies, branch('Rx', 'x', 'y', 1)] }, /独立/],
  ['光线角度数据不符合入射定义', { ...glass, angle: 100 }, /入射角/],
  [
    '混合题缺少热容条件',
    { ...mix, bodies: [mix.bodies[0], { id: '水', temperature: 20, mass: 0.1 }] },
    /比热容/,
  ],
  ['未知的温度量纲声明', { ...mix, units: { temperature: 'kg' } }, /单位/],
]
for (const [name, input, regex] of incorrect)
  test('拒绝 · ' + name, () => {
    assert.throws(() => solve(JSON.parse(JSON.stringify(input))), regex)
  })

test('回归 · 沉底、悬浮与漂浮的水下位置应匹配支持力', () => {
  const position = (mass: number) => {
    const scene = { ...buoy, depth: 2, bodies: [{ id: '试块', mass, volume: 0.001, area: 0.01 }] }
    const solution = solve(scene)
    const svg = renderToStaticMarkup(createElement(ModuleDiagram, { scene, solution }))
    const rects = [...svg.matchAll(/<rect [^>]*?y="([0-9.]+)"[^>]*?height="([0-9.]+)"/g)]
    const water = Number(rects[0][1]),
      floor = water + Number(rects[0][2])
    const upper = Number(rects[1][1]),
      lower = upper + Number(rects[1][2])
    return { water, floor, upper, lower }
  }
  const sunk = position(3),
    neutral = position(1),
    floating = position(0.5)
  near(sunk.lower, sunk.floor)
  assert.ok(neutral.upper > neutral.water && neutral.lower < neutral.floor)
  assert.ok(floating.upper < floating.water && floating.lower > floating.water)
})

test('回归 · 小数力臂相互抵消时不能把浮点余差当成应加的质量', () => {
  const bodies = [
    { id: 'A', x: -0.1, mass: 1 },
    { id: 'B', x: -0.2, mass: 1 },
    { id: 'C', x: 0.3, mass: 1 },
  ]
  const scene = { ...scale, gravity: 9.8, bodies }
  assert.equal(solve(scene).metrics.find((m) => m.key === 'torque')!.value, 0)
  assert.throws(() => solve({ ...scene, bodies: [...bodies, { id: 'D', x: 1 }] }), /无需增加/)
})

test('回归 · 折射角在临界值两侧分属不同光路，等折射率下接近掠射时保留原方向', () => {
  const scene = {
    ...glass,
    bodies: [
      { id: 'A', index: 2 },
      { id: 'B', index: 1 },
    ],
  }
  const angleAt = (angle: number) =>
    solve({ ...scene, angle }).metrics.find((m) => m.key === 'refraction')?.value
  assert.ok(angleAt(30 - 1e-12)! < 90)
  assert.equal(angleAt(30), 90)
  assert.equal(angleAt(30 + 1e-12), undefined)
  const grazing = solve({
    ...glass,
    angle: 89.9999999,
    bodies: [
      { id: 'A', index: 1.5 },
      { id: 'B', index: 1.5 },
    ],
  })
  assert.equal(grazing.metrics[0].value, 89.9999999)
})
