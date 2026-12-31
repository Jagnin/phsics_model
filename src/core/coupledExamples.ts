import { rotorExamples } from './rotorExamples'
import { ropeExamples } from './ropeExamples'
import type { Scene, Body, XYZ, Surface, Joint3, Pair3 } from './types'
const zero: XYZ = [0, 0, 0]
const ball = (id: string, center: XYZ, linear = zero, angular = zero): Body => ({
  id,
  solid: 'sphere',
  mass: 1,
  radius: 0.2,
  center,
  linear,
  angular,
})
const base: Surface = { id: '台面', kind: 'plane', axis: [0, 1, 0], origin: zero }
const pair = (a: string, b: string, mu = 0, restitution = 0): Pair3 => ({ a, b, mu, restitution })
const axle: Joint3 = { id: '轴', kind: 'hinge', a: '杆', anchor: zero, axisA: [0, 0, 1], axisB: [0, 0, 1] }
const beam: Body = {
  id: '杆',
  solid: 'box',
  size: [2, 0.2, 0.2],
  mass: 2,
  center: zero,
  linear: zero,
  angular: zero,
}
const trough: Surface = {
  kind: 'mesh',
  id: '槽',
  origin: zero,
  vertices: [
    [-1, 0.75, -2],
    [0, 0, -2],
    [1, 0.75, -2],
    [-1, 0.75, 2],
    [0, 0, 2],
    [1, 0.75, 2],
  ],
  triangles: [
    [0, 1, 4],
    [4, 3, 0],
    [1, 2, 5],
    [5, 4, 1],
  ],
}
const pyramid: Body = {
  id: '锥',
  solid: 'polyhedron',
  center: [0, 0.75, 0],
  mass: 1,
  principal: [0.078, 0.081, 0.078],
  linear: [0, -2, 0],
  angular: zero,
  vertices: [
    [-0.45, -0.25, -0.45],
    [0.45, -0.25, -0.45],
    [0.45, -0.25, 0.45],
    [-0.45, -0.25, 0.45],
    [0, 0.75, 0],
  ],
  triangles: [
    [0, 1, 2],
    [0, 2, 3],
    [0, 4, 1],
    [1, 4, 2],
    [2, 4, 3],
    [3, 4, 0],
  ],
}
export const coupledExamples: Scene[] = [
  {
    domain: 'spatial',
    title: '弹性球的压缩与回弹',
    question:
      '1 kg、半径 0.2 m 的球从球心高 0.6 m 处竖直向下以 2 m/s 撞击固定平面。忽略重力。接触法向刚度 2500 N/m，无阻尼、无摩擦，允许压缩 0.06 m。求压缩峰值、峰值时刻与离面速度。',
    duration: 0.4,
    gravity: 0,
    bodies: [ball('球', [0, 0.6, 0], [0, -2, 0])],
    surfaces: [base],
    pairs: [
      {
        ...pair('球', '台面'),
        material: { law: 'linear', stiffness: 2500, damping: 0, maxCompression: 0.06 },
      },
    ],
    targets: [
      'at.peak1',
      'after.peak1.compression1',
      'after.peak1.N1',
      'after.peak1.Uc',
      'at.recover1',
      'vy',
    ],
  },
  {
    domain: 'spatial',
    title: '斜入射的赫兹阻尼碰撞',
    question:
      '实心球质量 1 kg、半径 0.2 m，初始球心高 0.4 m，无自转，速度 (1, −2, 0.8) m/s。台面接触力的弹性项为 50000δ^1.5 N，δ 以米计，速度修正系数 0.2 s/m，允许压缩 0.08 m，摩擦因数 0.18。忽略重力。求最大压缩、阻尼与摩擦分别消耗的能量。',
    duration: 0.2,
    gravity: 0,
    bodies: [ball('球', [0, 0.4, 0], [1, -2, 0.8])],
    surfaces: [base],
    pairs: [
      {
        ...pair('球', '台面', 0.18),
        material: { law: 'hertz', stiffness: 50000, damping: 0.2, maxCompression: 0.08 },
      },
    ],
    targets: ['after.peak1.compression1', 'Qd', 'Q', 'vy', 'omega', 'at.recover1'],
  },
  {
    domain: 'spatial',
    title: '滚阻使球停下',
    question:
      '均匀实心球质量 1 kg、半径 0.2 m，沿 +x 以 1 m/s 在水平面纯滚动。摩擦因数 0.2，滚阻力臂 0.02 m，g = 10 m/s²。求停止时刻、行程与滚阻损失。',
    duration: 2,
    gravity: 10,
    bodies: [ball('球', [0, 0.2, 0], [1, 0, 0], [0, 0, -5])],
    surfaces: [base],
    pairs: [{ ...pair('球', '台面', 0.2), rollingResistance: 0.02 }],
    targets: ['at.stop1', 'dx', 'Qr', 'Q', 'omega'],
  },
  {
    domain: 'spatial',
    title: 'V 形网槽内的双侧滚动',
    question:
      '槽面 y = 0.75|x|，沿 z 方向延伸 4 m，由四个三角面拼成。半径 0.2 m、质量 1 kg 的实心球从 (0, 0.25, −1.4) m 沿 +z 以 2 m/s 纯滚动。两侧摩擦因数 0.3，滚阻力臂 0.02 m，g = 10 m/s²。求双侧压力大小之和、行程和能量损失。',
    duration: 3,
    gravity: 10,
    bodies: [ball('球', [0, 0.25, -1.4], [0, 0, 2], [12.5, 0, 0])],
    surfaces: [trough],
    pairs: [{ ...pair('球', '槽', 0.3), rollingResistance: 0.02 }],
    targets: ['N1', 'dz', 'Qr', 'v', 'count1'],
  },
  {
    domain: 'spatial',
    title: '四棱锥撞击自由平台',
    question:
      '质量 1 kg、高 1 m、底边 0.9 m 的均匀正四棱锥从底面距平台 0.5 m 处以 2 m/s 向下撞击静止的 3 kg 长方体平台。无重力，接触光滑，恢复系数 0.5。求碰撞时间、总法向冲量和两个物体碰后的竖直速度。',
    duration: 0.6,
    gravity: 0,
    bodies: [pyramid, { ...beam, id: '平台', size: [2, 0.3, 1.6], center: [0, -0.15, 0], mass: 3 }],
    pairs: [pair('锥', '平台', 0, 0.5)],
    targets: ['at.impact1', 'Jn1', 'vy', 'vy2', 'loss'],
  },
  {
    domain: 'spatial',
    title: '斜抛球撞上折面网格',
    question:
      '无重力。球从 (−0.6, 1.4, −0.8) m 以 (0.2, −2, 1.5) m/s 斜入两片相接的光滑斜面 y = 0.75|x|。球质量 1 kg，半径 0.2 m，恢复系数 0.8。求前 1 s 的碰撞次数与水平速度变化。',
    duration: 1,
    gravity: 0,
    bodies: [ball('球', [-0.6, 1.4, -0.8], [0.2, -2, 1.5])],
    surfaces: [trough],
    pairs: [pair('球', '槽', 0, 0.8)],
    targets: ['at.impact1', 'impacts', 'vx', 'vz', 'loss'],
  },
  {
    domain: 'spatial',
    title: '松绳落球与突然绷紧',
    question:
      '1 kg 小球从固定点正下方 1 m 处由静止下落。轻绳原先松弛，全长 2 m，绷紧时不可伸长且不反弹。g = 10 m/s²。求绷紧时间、张力冲量、绷紧后的张力和能量损失。',
    duration: 1,
    gravity: 10,
    bodies: [ball('球', [0, -1, 0])],
    ropes: [{ id: '绳', length: 2, points: [{ anchor: zero }, { body: '球' }] }],
    targets: ['at.tight1', 'ropeJ1', 'tension1', 'loss', 'y'],
  },
  {
    domain: 'spatial',
    title: '跨平面导向的悬重与铰链',
    question:
      '均匀长方杆质量 2 kg，长 2 m，正方形截面边长 0.2 m，水平沿 x 轴放置，中央铰链轴沿 z。右端的绳先向上 2 m，再沿 z 跨过 1.5 m 后向下 2 m，悬挂 1 kg 的球。轻绳不可伸长，导向点光滑，初态静止，g = 10 m/s²。求 0.45 s 后的张力、转速和铰链反力。',
    duration: 0.45,
    gravity: 10,
    bodies: [beam, ball('球', [1, 0, 1.5])],
    joints: [axle],
    ropes: [
      {
        id: '索',
        length: 5.5,
        points: [
          { body: '杆', local: [1, 0, 0] },
          { anchor: [1, 2, 0] },
          { anchor: [1, 2, 1.5] },
          { body: '球' },
        ],
      },
    ],
    targets: ['tension1', 'wz', 'jointF1', 'vy2', 'slack1'],
  },
  {
    domain: 'spatial',
    title: '来球偏心撞击铰接横杆',
    question:
      '质量 2 kg 的均匀长方杆长 2 m，截面边长 0.2 m，沿 x 轴放置，中心固定于沿 z 的铰链。质量 1 kg、半径 0.2 m 的球从 (0.8, 1.3, 0) m 向下以 2 m/s 撞杆。忽略重力，接触光滑，恢复系数 0.6。求冲量和碰后角速度。',
    duration: 0.8,
    gravity: 0,
    bodies: [beam, ball('球', [0.8, 1.3, 0], [0, -2, 0])],
    joints: [axle],
    pairs: [pair('球', '杆', 0, 0.6)],
    targets: ['at.impact1', 'Jn1', 'wz', 'vy2', 'loss'],
  },
  {
    domain: 'spatial',
    title: '球铰与定长杆组成的圆锥摆',
    question:
      '支座球 A 质量 1 kg，球心由球铰固定于原点。质量 1 kg 的球 B 由 1 m 长的轻杆连接两球球心。B 初始位于 (0.6, −0.8, 0) m，沿 +z 以 √4.5 m/s 运动，g = 10 m/s²。求水平环绕时的杆力、球铰反力和高度。',
    duration: 1.5,
    gravity: 10,
    bodies: [ball('A', zero), ball('B', [0.6, -0.8, 0], [0, 0, Math.sqrt(4.5)])],
    joints: [
      { id: '球铰', kind: 'ball', a: 'A', anchor: zero },
      { id: '连杆', kind: 'rod', a: 'A', b: 'B', length: 1 },
    ],
    targets: ['jointF2', 'jointF1', 'y2', 'x2', 'z2'],
  },
  {
    domain: 'spatial',
    title: '绕过移动导向点的双段承重',
    question:
      '一根轻绳由固定点竖直向下绕过 3 kg 物体 A 的理想导向点，再沿原路上升，水平转向后悬挂 1 kg 物体 B。三段竖直绳各长 2 m，水平段长 2 m。由静止开始，g = 10 m/s²。求加速度和绳张力。',
    duration: 0.6,
    gravity: 10,
    bodies: [{ ...ball('A', [-1, 0, 0]), mass: 3 }, ball('B', [1, 0, 0])],
    ropes: [
      {
        id: '索',
        length: 8,
        points: [
          { anchor: [-1, 2, 0] },
          { body: 'A' },
          { anchor: [-1, 2, 0] },
          { anchor: [1, 2, 0] },
          { body: 'B' },
        ],
      },
    ],
    targets: ['ay', 'ay2', 'tension1', 'slack1'],
  },
  {
    domain: 'spatial',
    title: '球撞铰杆，松绳在回弹中绷紧',
    question:
      '忽略重力。2 kg 水平匀质杆长 2 m、方形截面边长 0.2 m，中心沿 z 铰接。1 kg 球 A 半径 0.2 m，从 (−0.8, 0.9, 0) m 以 2 m/s 竖直向下撞杆。光滑接触刚度 2500 N/m，阻尼系数 0.2 s/m。4.42 m 轻绳从杆右端经过 (1, −1, 0)、(1, −1, 1.4) m 连到静止的 1 kg 球 B 初始球心 (1, −3, 1.4) m。求绷紧时刻、张力冲量和 B 最终速度。',
    gravity: 0,
    duration: 0.56,
    bodies: [beam, ball('A', [-0.8, 0.9, 0], [0, -2, 0]), ball('B', [1, -3, 1.4])],
    joints: [axle],
    ropes: [
      {
        id: '索',
        length: 4.42,
        points: [
          { body: '杆', local: [1, 0, 0] },
          { anchor: [1, -1, 0] },
          { anchor: [1, -1, 1.4] },
          { body: 'B' },
        ],
      },
    ],
    pairs: [
      {
        ...pair('A', '杆'),
        material: { law: 'linear', stiffness: 2500, damping: 0.2, maxCompression: 0.08 },
      },
    ],
    targets: ['at.tight1', 'ropeJ1', 'vy3', 'Qd', 'loss', 'wz'],
  },
  {
    domain: 'spatial',
    title: '双面冲击带动铰接网槽',
    question:
      '轻质 V 形槽面 y = 0.1 + 0.75|x| 安装在沿 z 方向长 4 m 的均匀支架上，槽与支架同轴。支架质量 2 kg，横截面宽 0.35 m、高 0.2 m，中心由沿 x 的铰链固定。1 kg、半径 0.2 m 的球从 (0, 1.35, 0.8) m 以 2 m/s 竖直向下撞槽。忽略重力，接触光滑，恢复系数 0.55。求双侧法向冲量大小之和、支架角速度与球的反弹速度。',
    gravity: 0,
    duration: 1,
    bodies: [ball('球', [0, 1.35, 0.8], [0, -2, 0]), { ...beam, id: '支架', size: [0.35, 0.2, 4] }],
    surfaces: [{ ...trough, origin: [0, 0.1, 0], body: '支架' }],
    joints: [{ ...axle, a: '支架', axisA: [1, 0, 0], axisB: [1, 0, 0] }],
    pairs: [pair('球', '槽', 0, 0.55)],
    targets: ['at.impact1', 'Jn1', 'wx2', 'vy', 'loss'],
  },
  {
    domain: 'spatial',
    title: '双滑板落入自由网槽',
    question:
      '忽略重力。1 kg 滑架携带两块对称的轻质水平滑板，板厚 0.10 m，中心面低于质心 0.15 m，外沿 x=±0.60 m。滑架质心从 y=1.75 m 以 2 m/s 竖直向下运动。2 kg 自由支架起初静止在原点，所附轻质槽面的初始位置为 y=0.10+0.75|x|。板与槽面光滑，恢复系数 0.80。求碰撞时刻、两架碰后竖直速度和各点法向冲量大小之和。',
    gravity: 0,
    duration: 1.1,
    bodies: [
      { ...beam, id: '滑架', mass: 1, size: [0.65, 0.2, 0.4], center: [0, 1.75, 0], linear: [0, -2, 0] },
      { ...beam, id: '支架', size: [0.35, 0.2, 4] },
    ],
    surfaces: [
      {
        id: '滑板',
        body: '滑架',
        kind: 'mesh',
        origin: [0, -0.15, 0],
        thickness: 0.1,
        vertices: [
          [-0.6, 0, -0.55],
          [-0.25, 0, -0.55],
          [-0.25, 0, 0.55],
          [-0.6, 0, 0.55],
          [0.25, 0, -0.55],
          [0.6, 0, -0.55],
          [0.6, 0, 0.55],
          [0.25, 0, 0.55],
        ],
        triangles: [
          [0, 1, 2],
          [0, 2, 3],
          [4, 5, 6],
          [4, 6, 7],
        ],
      },
      { ...trough, origin: [0, 0.1, 0], body: '支架' },
    ],
    pairs: [pair('滑板', '槽', 0, 0.8)],
    targets: ['at.impact1', 'vy', 'vy2', 'Jn1', 'loss'],
  },
  ...rotorExamples,
  ...ropeExamples,
  {
    ...structuredClone(rotorExamples[1]),
    title: '弹性绳能阻止两板相撞吗',
    question:
      '在失重环境中，上下两组件质量各为 1 kg，两块水平碰撞板的厚度分别为 0.2 m 和 0.4 m，初始中面间距 1.3 m。上组件以 2 m/s 竖直向下运动，下组件静止。系在上组件质心的轻弹性绳向上跨过半径 0.5 m 的光滑定滑轮，绕上半圆后竖直向下固定。两直段初始各长 1.5 m，绳有 0.8 m 余量，劲度系数为 16 N/m。不计摩擦，正碰完全弹性。求绳绷紧和卸载的时刻、碰撞次数与 1.05 s 时两组件的竖直速度。',
    duration: 1.05,
    targets: ['impacts', 'vy', 'vy2', 'at.tight1', 'at.loose1'],
    ropes: [
      {
        id: '缓冲绳',
        k: 16,
        length: 3.8 + Math.PI / 2,
        points: [
          { body: 'A' },
          { anchor: [0.5, 3.3, 0], radius: 0.5, axis: [0, 0, 1], sense: -1 },
          { anchor: [1, 1.8, 0] },
        ],
      },
    ],
  },
]
