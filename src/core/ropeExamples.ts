import type { Body, Scene, XYZ } from './types'

const load = (id: string, mass: number, center: XYZ): Body => ({
  id,
  solid: 'sphere',
  radius: 0.14,
  mass,
  center,
  linear: [0, 0, 0],
  angular: [0, 0, 0],
})
export const ropeExamples: Scene[] = [
  {
    domain: 'spatial',
    title: '定滑轮两侧的砝码',
    question:
      '两球质量分别为 1 kg 和 3 kg，跨过半径 0.5 m 的光滑定滑轮，轻绳沿上半圆绕行。两边各垂下 2 m，初态静止，g 取 10 m/s²。求绳的实际路径长、包角、张力和 0.5 s 时两球的竖直速度。',
    gravity: 10,
    duration: 0.5,
    bodies: [load('甲', 1, [-0.5, 0, 0]), load('乙', 3, [0.5, 0, 0])],
    ropes: [
      {
        id: '主绳',
        length: 4 + 0.5 * Math.PI,
        points: [
          { body: '甲' },
          { anchor: [0, 2, 0], radius: 0.5, axis: [0, 0, 1], sense: -1 },
          { body: '乙' },
        ],
      },
    ],
    targets: ['path1', 'wrap1', 'tension1', 'vy', 'vy2'],
  },
  {
    domain: 'spatial',
    title: '动滑轮与定滑轮串联',
    question:
      '一端固定的轻绳从下方绕过 6 kg 的动滑轮组件，再从上方跨过定滑轮，右端挂 1 kg 的重物。两轮半径均为 0.5 m，三段竖直绳各长 2 m，槽面光滑。从静止释放，g 取 10 m/s²。求张力和 0.5 s 时两端的竖直位移。',
    gravity: 10,
    duration: 0.5,
    bodies: [load('组件', 6, [0, 0, 0]), load('重物', 1, [1.5, 0, 0])],
    ropes: [
      {
        id: '吊绳',
        length: 6 + Math.PI,
        points: [
          { anchor: [-0.5, 2, 0] },
          { body: '组件', radius: 0.5, axis: [0, 0, 1], sense: 1 },
          { anchor: [1, 2, 0], radius: 0.5, axis: [0, 0, 1], sense: -1 },
          { body: '重物' },
        ],
      },
    ],
    targets: ['tension1', 'dy', 'dy2', 'path1'],
  },
  {
    domain: 'spatial',
    title: '两只垂直轮槽改变拉力方向',
    question:
      '在失重环境中，两个半径 0.4 m 的光滑定滑轮的轮槽平面互相垂直。绳子依次绕过两个四分之一圆弧，三段直线各长 2 m。两端各接 1 kg 小球，均静止。给甲球施加沿负 Y 方向的 2 N 恒力，求绳张力与 1 s 时两球的速度分量。',
    gravity: 0,
    duration: 1,
    bodies: [{ ...load('甲', 1, [-0.4, -1, 0]), push: [0, -2, 0] }, load('乙', 1, [2.4, 1.4, -2.4])],
    ropes: [
      {
        id: '转向绳',
        length: 6 + 0.4 * Math.PI,
        points: [
          { body: '甲' },
          { anchor: [0, 1, 0], radius: 0.4, axis: [0, 0, 1], sense: -1 },
          { anchor: [2, 1.4, -0.4], radius: 0.4, axis: [0, 1, 0], sense: 1 },
          { body: '乙' },
        ],
      },
    ],
    targets: ['tension1', 'vy', 'vz2', 'wrap1'],
  },
  {
    domain: 'spatial',
    title: '弹性绳先松弛再回弹',
    question:
      '失重环境下，1 kg 的球以 1 m/s 竖直向下运动。弹性绳经半径 0.3 m 的光滑定滑轮绕上半圆后固定，初始直线段各 2.5 m，另有 0.25 m 余绳。整根绳的劲度系数为 100 N/m。求开始拉伸和卸载的时刻，以及 0.75 s 时球的竖直速度。',
    gravity: 0,
    duration: 0.75,
    bodies: [{ ...load('球', 1, [-0.3, -1.5, 0]), linear: [0, -1, 0] }],
    ropes: [
      {
        id: '弹性绳',
        length: 5.25 + 0.3 * Math.PI,
        k: 100,
        points: [
          { body: '球' },
          { anchor: [0, 1, 0], radius: 0.3, axis: [0, 0, 1], sense: -1 },
          { anchor: [0.3, -1.5, 0] },
        ],
      },
    ],
    targets: ['at.tight1', 'at.loose1', 'vy', 'Urope'],
  },
]
