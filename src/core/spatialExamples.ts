import { coupledExamples } from './coupledExamples'
import type { Body, Pair3, Scene, Surface, XYZ } from './types'
const ball = (id: string, center: XYZ, linear: XYZ, angular: XYZ = [0, 0, 0], radius = 0.2): Body => ({
  id,
  solid: 'sphere',
  mass: 1,
  center,
  linear,
  angular,
  radius,
})
const box = (size: XYZ, center: XYZ, linear: XYZ, angular: XYZ = [0, 0, 0]): Body => ({
  id: 'A',
  solid: 'box',
  mass: 1,
  center,
  linear,
  angular,
  size,
})
const contact = (a: string, b: string, mu: number, restitution = 0, muStatic = mu): Pair3 => ({
  a,
  b,
  mu,
  muStatic,
  restitution,
})
const floor: Surface = { id: '台面', kind: 'plane', axis: [0, 1, 0], origin: [0, 0, 0] }
export const spatialExamples: Scene[] = [
  {
    domain: 'spatial',
    title: '斜向滑行到纯滚动',
    question:
      '水平面上，1 kg、半径 0.2 m 的均匀实心球初速度为 (4.2, 0, 5.6) m/s，初始无自转。动、静摩擦因数分别为 0.2、0.3，取 g = 10 m/s²。求转入纯滚动的时刻、2 s 末的速率、角速度大小和摩擦生热。',
    duration: 2,
    gravity: 10,
    bodies: [ball('A', [0, 0.2, 0], [4.2, 0, 5.6])],
    surfaces: [floor],
    pairs: [contact('A', '台面', 0.2, 0, 0.3)],
    targets: ['at.roll1', 'v', 'omega', 'slip1', 'Q'],
  },
  {
    domain: 'spatial',
    title: '加力打滑，撤力恢复滚动',
    question:
      '半径 0.2 m、质量 1 kg 的实心球在水平面上以 1 m/s 沿 +x 纯滚动。0.5 s 时加水平拉力 14 N 作用于球心，1 s 时撤去。动、静摩擦因数为 0.2 和 0.3，g = 10 m/s²。求打滑及恢复滚动的时刻、2 s 时的速率和损耗。',
    duration: 2,
    gravity: 10,
    bodies: [ball('A', [0, 0.2, 0], [1, 0, 0], [0, 0, -5])],
    surfaces: [floor],
    pairs: [contact('A', '台面', 0.2, 0, 0.3)],
    actuations: [
      { id: '拉动', body: 'A', time: 0.5, push: [14, 0, 0] },
      { id: '撤力', body: 'A', time: 1, push: [0, 0, 0] },
    ],
    targets: ['at.slide1', 'at.roll2', 'v', 'slip1', 'f1', 'Q'],
  },
  {
    domain: 'spatial',
    title: '方块四角同时撞击粗糙平面',
    question:
      '均匀正方体边长 1 m，质量 1 kg，初始底面距台面 1 m，速度 (1.8, −2, 2.4) m/s，无自转。忽略重力。四角同时碰撞，恢复系数 0.5，摩擦因数 0.3。求法向和切向冲量大小之和及碰后速度。',
    duration: 1,
    gravity: 0,
    bodies: [box([1, 1, 1], [0, 1.5, 0], [1.8, -2, 2.4], [0, 0, 0])],
    surfaces: [floor],
    pairs: [contact('A', '台面', 0.3, 0.5)],
    targets: ['Jn1', 'Jt1', 'vx', 'vy', 'vz', 'loss'],
  },
  {
    domain: 'spatial',
    title: '非对称刚体的自由翻转',
    question:
      '均匀长方体质量 1 kg，三边长 2、1、0.5 m，初始角速度 (0.6, 3, 1) rad/s，各边与坐标轴平行。忽略外力和力矩，观察 3 s。角速度大小会改变吗？用角动量与动能核对。',
    duration: 3,
    gravity: 0,
    bodies: [box([2, 1, 0.5], [0, 0, 0], [0, 0, 0], [0.6, 3, 1])],
    targets: ['omega', 'L', 'Kr', 'wx', 'wy', 'wz'],
  },
  {
    domain: 'spatial',
    title: '偏心冲量与圆柱进动',
    question:
      '半径 0.4 m、高 1.2 m、质量 2 kg 的均匀圆柱沿 y 轴以 6 rad/s 自转，质心静止。0.4 s 时在上端面中心沿 +z 施加 1.5 N·s 冲量。忽略重力，求 2 s 时的质心速度、角动量与自转动能。',
    duration: 2,
    gravity: 0,
    bodies: [
      {
        id: 'A',
        solid: 'cylinder',
        mass: 2,
        radius: 0.4,
        height: 1.2,
        center: [0, 0, 0],
        linear: [0, 0, 0],
        angular: [0, 6, 0],
      },
    ],
    actuations: [{ id: '敲击', time: 0.4, body: 'A', local: [0, 0.6, 0], impulse: [0, 0, 1.5] }],
    targets: ['vz', 'L', 'Kr', 'wx', 'wy', 'wz'],
  },
  {
    domain: 'spatial',
    title: '三球带自转同时斜向传递冲量',
    question:
      '三个相同实心球质量各 1 kg，半径 0.2 m，沿 x 轴等距排开，间距 1.2 m。两侧球以 2 m/s 向静止的中间球靠近，各绕 +z 以 4 rad/s 自转。没有重力，恢复系数 0.8，摩擦因数 0.2。求同时碰撞后的角速度和损失。',
    gravity: 0,
    duration: 0.8,
    bodies: [
      ball('A', [-1.2, 0, 0], [2, 0, 0], [0, 0, 4]),
      ball('B', [0, 0, 0], [0, 0, 0]),
      ball('C', [1.2, 0, 0], [-2, 0, 0], [0, 0, 4]),
    ],
    pairs: [contact('A', 'B', 0.2, 0.8), contact('B', 'C', 0.2, 0.8)],
    targets: ['wz', 'wz2', 'wz3', 'loss', 'Jt1', 'Jt2'],
  },
  {
    domain: 'spatial',
    title: '球碗中的水平环绕',
    question:
      '球形光滑碗半径 3.25 m，球心 (0, 3, 0) m。质量 1 kg、半径 0.25 m 的小球从 (1.8, 0.6, 0) m 处沿 +z 以 √13.5 m/s 运动，初始不自转。取 g = 10 m/s²。观察 2 s 内的高度、支持力与速度。',
    duration: 2,
    gravity: 10,
    bodies: [ball('A', [1.8, 0.6, 0], [0, 0, Math.sqrt(13.5)], [0, 0, 0], 0.25)],
    surfaces: [{ id: '碗', kind: 'sphere', origin: [0, 3, 0], radius: 3.25, inside: true }],
    pairs: [contact('A', '碗', 0)],
    targets: ['N1', 'y', 'v', 'x', 'z'],
  },
  {
    domain: 'spatial',
    title: '斜入圆柱槽的实心球',
    question:
      '长圆柱槽内半径 3.2 m，轴线过 (0, 3.2, 0) m，平行 z 轴。质量 1 kg、半径 0.2 m 的球从槽底以 (3, 0, 1.5) m/s 出发，无初转动，摩擦因数 0.2。取 g = 10 m/s²，求 2 s 后的转速、轴向位移和摩擦热。',
    duration: 2,
    gravity: 10,
    bodies: [ball('A', [0, 0.2, 0], [3, 0, 1.5])],
    surfaces: [
      { id: '槽', kind: 'cylinder', origin: [0, 3.2, 0], axis: [0, 0, 1], radius: 3.2, inside: true },
    ],
    pairs: [contact('A', '槽', 0.2)],
    targets: ['omega', 'z', 'Q', 'slip1', 'N1'],
  },
  {
    domain: 'spatial',
    title: '抛物面上的滑滚转换',
    question:
      '静止旋转抛物面的方程为 y = (x² + z²)/4，单位 m。质量 1 kg、半径 0.25 m 的球从 (1.35, 0.7625, 0) m 以 2.4 m/s 沿 +z 出发，不自转。动、静摩擦因数均为 0.3，g = 10 m/s²。求 2 s 后的高度、压力和摩擦热。',
    duration: 2,
    gravity: 10,
    bodies: [ball('A', [1.35, 0.7625, 0], [0, 0, 2.4], [0, 0, 0], 0.25)],
    surfaces: [{ id: '曲面', kind: 'paraboloid', origin: [0, 0, 0], axis: [0, 1, 0], radius: 2 }],
    pairs: [contact('A', '曲面', 0.3)],
    targets: ['y', 'N1', 'Q', 'slip1', 'omega'],
  },
  {
    domain: 'spatial',
    title: '粗糙落地后继续滑行',
    question:
      '实心球质量 1 kg、半径 0.2 m，从球心高 1.45 m 处以 (4, 0, 3) m/s 水平抛出，无自转。地面恢复系数为零，冲击与滑动摩擦因数均为 0.15。取 g = 10 m/s²，求落地时刻、开始纯滚动时刻和 1.4 s 时的动能。',
    duration: 1.4,
    gravity: 10,
    bodies: [ball('A', [0, 1.45, 0], [4, 0, 3])],
    surfaces: [floor],
    pairs: [contact('A', '台面', 0.15)],
    targets: ['at.impact1', 'at.roll1', 'K', 'Jn1', 'Jt1', 'slip1'],
  },
  {
    domain: 'spatial',
    title: '两球与台面耦合冲击',
    question:
      '两实心球质量各 1 kg，半径 0.2 m，沿 x 轴相隔 8.4 m，均静置在粗糙台面上。起始给 A 水平速度 7 m/s，两球均无自转。台面摩擦因数 0.2、恢复系数为零。球间摩擦因数 0.1、恢复系数 0.6。取 g = 10 m/s²。求首次碰撞时刻、球间冲量及 2.6 s 末两球速率。',
    duration: 2.6,
    gravity: 10,
    bodies: [ball('A', [0, 0.2, 0], [7, 0, 0]), ball('B', [8.4, 0.2, 0], [0, 0, 0])],
    surfaces: [floor],
    pairs: [contact('A', '台面', 0.2), contact('B', '台面', 0.2), contact('A', 'B', 0.1, 0.6)],
    targets: ['at.impact1', 'Jn3', 'Jt3', 'v', 'v2', 'impacts'],
  },
  {
    domain: 'spatial',
    title: '偏心弹簧牵引空间刚体',
    question:
      '无重力下，质量 1 kg、边长 1.2、0.6、0.4 m 的长方体在原点静止。将原长 1 m、劲度 3 N/m 的弹簧从局部点 (0.6, 0.3, 0) m 接到固定点 (1.5, 1, 1.5) m。求 1.2 s 后的形变量、角速度和机械能。',
    duration: 1.2,
    gravity: 0,
    bodies: [box([1.2, 0.6, 0.4], [0, 0, 0], [0, 0, 0])],
    springs: [{ id: 'S', a: 'A', localA: [0.6, 0.3, 0], anchor: [1.5, 1, 1.5], k: 3, rest: 1 }],
    targets: ['e1', 'omega', 'energy', 'T1'],
  },
  {
    domain: 'spatial',
    title: '侧放圆柱的双点滑滚转换',
    question:
      '均匀圆柱半径 0.3 m、长 1 m、质量 2 kg，轴线平行 z 轴，侧放于水平面。以 3 m/s 沿 +x 方向滑行，无初始自转。摩擦因数 0.2，取 g = 10 m/s²。将线接触等效到两端轮缘。求何时开始纯滚动，以及 1 s 末的速度和角速度。',
    duration: 1,
    gravity: 10,
    bodies: [
      {
        id: 'A',
        mass: 2,
        solid: 'cylinder',
        radius: 0.3,
        height: 1,
        center: [0, 0.3, 0],
        linear: [3, 0, 0],
        angular: [0, 0, 0],
        quaternion: [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
      },
    ],
    surfaces: [floor],
    pairs: [contact('A', '台面', 0.2)],
    targets: ['at.roll1', 'vx', 'wz', 'Q', 'slip1', 'count1'],
  },
  {
    domain: 'spatial',
    title: '环形管道中的恒高绕行',
    question:
      '光滑水平环形管道中心线半径 4.2 m，管内半径 1.2 m，对称轴为 y 轴，环心在原点。半径 0.2 m、质量 1 kg 的球从 (4.8, −0.8, 0) m 沿 +z 以 6 m/s 运动，无初转动。取 g = 10 m/s²，求 2 s 后的位置和管壁支持力。',
    duration: 2,
    gravity: 10,
    bodies: [ball('A', [4.8, -0.8, 0], [0, 0, 6])],
    surfaces: [
      {
        id: '环管',
        kind: 'torus',
        origin: [0, 0, 0],
        axis: [0, 1, 0],
        radius: 1.2,
        majorRadius: 4.2,
        inside: true,
      },
    ],
    pairs: [contact('A', '环管', 0)],
    targets: ['N1', 'x', 'y', 'z', 'v'],
  },
  {
    domain: 'spatial',
    title: '弹簧拉力何时使球打滑',
    question:
      '实心球质量 1 kg、半径 0.2 m，沿水平面向 +x 以 5 m/s 纯滚动。正后方同高处有固定端，原长 2 m、劲度 7 N/m 的弹簧初始恰好原长，另一端连球心。最大静摩擦因数 0.3，动摩擦因数 0.2，g = 10 m/s²。求 0.5 s 内首次打滑的时刻、位移和摩擦力的变化。',
    duration: 0.5,
    gravity: 10,
    bodies: [ball('A', [0, 0.2, 0], [5, 0, 0], [0, 0, -25])],
    surfaces: [floor],
    pairs: [contact('A', '台面', 0.2, 0, 0.3)],
    springs: [{ id: '弹簧', a: 'A', k: 7, rest: 2, anchor: [-2, 0.2, 0] }],
    targets: ['at.slide1', 'before.slide1.dx', 'before.slide1.f1', 'after.slide1.f1', 'Q'],
  },
  {
    domain: 'spatial',
    title: '双球错位撞击自由长方体',
    question:
      '无重力。质量 2 kg 的长方体 C 静止在原点，沿 x、y、z 边长分别为 1、2、1 m。两球 A、B 各 1 kg、半径 0.2 m，初始无自转，从 (−1.7, 0.5, 0) 与 (1.7, −0.5, 0) m 以 (2, 0, 0.5) 与 (−2, 0, 0.5) m/s 同时出发。球与 C 的恢复系数 0.5，摩擦因数 0.2。求首次碰撞时刻、冲量以及 0.8 s 时 C 的运动。',
    duration: 0.8,
    gravity: 0,
    bodies: [
      ball('A', [-1.7, 0.5, 0], [2, 0, 0.5]),
      ball('B', [1.7, -0.5, 0], [-2, 0, 0.5]),
      { ...box([1, 2, 1], [0, 0, 0], [0, 0, 0]), id: 'C', mass: 2 },
    ],
    pairs: [contact('A', 'C', 0.2, 0.5), contact('B', 'C', 0.2, 0.5)],
    targets: ['at.impact1', 'Jn1', 'Jt1', 'vz3', 'wz3', 'loss'],
  },
  ...coupledExamples,
]
