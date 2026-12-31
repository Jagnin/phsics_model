import test from 'node:test'
import assert from 'node:assert/strict'
import { parseOffline } from '../src/core/parse'
import type { Scene } from '../src/core/types'

const questions: [string, (scene: Scene) => unknown, unknown][] = [
  [
    '质量为 2 kg 的滑块从倾角为 30° 的斜面上由静止释放，滑块与斜面间的动摩擦因数为 0.2。求滑块的加速度、2 s 末的速度及这段时间内的位移。（取 g = 10 m/s²）',
    (s) => [s.bodies[0], s.gravity, s.duration],
    [{ id: 'A', kind: 'rail', mass: 2, angle: -30, mu: 0.2, speed: 0 }, 10, 2],
  ],
  [
    '质量为2kg的滑块从静止沿倾角30°的光滑斜面下滑，g=10m/s²，求2s后的速度和位移。',
    (s) => [s.bodies[0].mass, s.bodies[0].angle, s.gravity],
    [2, -30, 10],
  ],
  [
    '小球从20m高处以5m/s水平抛出，g=10m/s²，求落地时间和水平位移。',
    (s) => [s.ground, s.bodies[0]],
    [true, { id: 'A', kind: 'free', angle: 0, speed: 5, y: 20 }],
  ],
  [
    '从45 m高处自由落体，取重力加速度g=10m/s²，求落地时间。',
    (s) => [s.bodies[0].kind, s.bodies[0].speed, s.bodies[0].y, s.ground],
    ['free', 0, 45, true],
  ],
  [
    '小球从地面以20m/s的初速度与水平方向成30°角斜向上抛出，求射程(g=10m/s²)。',
    (s) => [s.bodies[0].angle, s.bodies[0].speed, s.ground],
    [30, 20, true],
  ],
  ['花盆从静止开始下落，3秒后速度是多少？g=10', (s) => [s.duration, s.gravity, s.ground], [3, 10, false]],
  [
    '质量1千克的小车以初速度36km/h在水平路面上做匀速运动，求2秒后的位移。',
    (s) => [s.bodies[0].mass, s.bodies[0].speed, s.duration],
    [1, 10, 2],
  ],
  [
    '质量2kg的小车在光滑水平面上受6N恒力作用，从静止开始运动3s，求速度。',
    (s) => [s.bodies[0].force, s.duration],
    [6, 3],
  ],
  [
    '光滑斜面倾角30°，质量2kg的滑块从静止释放，求加速度（g=10N/kg）。',
    (s) => [s.title.includes('观察 1 s'), s.duration],
    [true, 1],
  ],
  [
    '电源电压12V，两个电阻R1=3Ω、R2=6Ω并联，求总电流。',
    (s) => [s.domain, s.voltage, s.bodies.map((b) => [b.from, b.to, b.resistance])],
    [
      'circuit',
      12,
      [
        ['P', 'N', 3],
        ['P', 'N', 6],
      ],
    ],
  ],
  [
    '灯塔发出的一束光从折射率1.5的玻璃射入折射率1的空气，入射角为50度，求折射角。',
    (s) => [s.angle, s.bodies.map((b) => b.index)],
    [50, [1.5, 1]],
  ],
  [
    '一束光从甲射向乙，折射率分别为1.5和1.1，入射角为50度，求折射角。',
    (s) => [s.angle, s.bodies.map((b) => b.index)],
    [50, [1.5, 1.1]],
  ],
  [
    '面积20平方厘米、质量2kg的盒子放在水平桌面，求压强。',
    (s) => [s.domain, s.bodies[0].area, s.bodies[0].mass],
    ['fluid', 0.002, 2],
  ],
  [
    '质量0.5kg的小球以4m/s在半径2m的圆上做匀速圆周运动，求向心力。',
    (s) => [s.domain, s.bodies[0].radius, s.bodies[0].velocity],
    ['circular', 2, 4],
  ],
  [
    '质点质量2kg，初速度3m/s，加速度2m/s²，在水平直线上运动5秒，求位移。',
    (s) => [s.duration, s.bodies[0].speed, s.bodies[0].acceleration],
    [5, 3, 2],
  ],
  [
    '磁悬浮列车以72km/h的速度匀减速直线运动，加速度大小为2m/s²，求6秒后的位移。',
    (s) => [s.duration, s.bodies[0].speed, s.bodies[0].acceleration],
    [6, 20, -2],
  ],
  [
    '质量250g的小块以初速5m/s沿光滑斜面向上滑动，斜面倾角30°，求500ms后的速度。',
    (s) => [s.duration, s.bodies[0].mass, s.bodies[0].angle],
    [0.5, 0.25, 30],
  ],
  [
    '一颗小球从二十米高处自由落下，质量零点二千克，求一秒后速度。',
    (s) => [s.duration, s.bodies[0].mass, s.bodies[0].y],
    [1, 0.2, 20],
  ],
  [
    '小车做匀加速直线运动，初速度为0，加速度为4×10⁻¹ m/s²，求10s的位移。',
    (s) => [s.duration, s.bodies[0].speed, s.bodies[0].acceleration],
    [10, 0, 0.4],
  ],
]
for (const [question, select, expected] of questions) {
  test('离线识别：' + question, () => {
    const scene = parseOffline(question)
    assert.equal(scene.question, question)
    assert.deepEqual(select(scene), expected)
  })
}

const invalid: [string, RegExp][] = [
  ['质量为2米的物体从静止沿光滑斜面下滑，倾角30°，求2s后速度。', /质量/],
  ['物体沿光滑斜面下滑，倾角30°，求2s后速度。', /初速度/],
  ['斜面倾角30°，滑块由静止释放，求2s后速度。', /摩擦/],
  ['物体自由落体，求落地时间。', /高度/],
  ['水平抛出一颗小球，初速度5m/s，求落地速度。', /高度/],
  ['物体由静止自由落体，求2s末动能。', /质量/],
  ['初速度5s，水平匀速直线运动3s，求位移。', /量纲/],
  ['小球从高处自由下落，g=10kg，求3s后的速度。', /量纲/],
  ['物体从10m高处自由下落，求5秒时的速度。', /已落地/],
  ['如图所示，物体受力2N，求运动。', /图/],
  ['物体从高处自由落体，受到空气阻力，求2s后的速度。', /阻力/],
  ['电源电压6V，电阻2Ω和4Ω，求电功率。', /串联/],
  ['从2m高处抛出，初速度5m/s，求落地时间。', /角度/],
  ['两物体由弹簧连接后沿斜面下滑，求位移。', /多物体/],
  ['质量2kg的小车从静止在光滑水平面上运动，先受力2N，再撤去，求2秒位移。', /单一/],
  ['物体由静止自由落体，已知力5N，求1s后速度。', /条件/],
  ['小车在光滑水平面上运动，加速度3m/s²，末速度10m/s，求3s内位移。', /初速度/],
  ['物体在月球上自由落体，求1s后速度。', /重力加速度/],
]
for (const [question, hint] of invalid) {
  test('拒绝不可靠识别：' + question, () => assert.throws(() => parseOffline(question), hint))
}
