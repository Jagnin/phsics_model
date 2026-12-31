import type { Scene, Body } from './types'
function cart(id: string, mass: number, x: number, speed = 0, other: Partial<Body> = {}): Body {
  return { id, kind: 'rail', mass, x, speed, angle: 0, ...other }
}
export const stageExamples: Scene[] = [
  {
    domain: 'dynamics',
    title: '三辆小车接力碰撞',
    gravity: 10,
    duration: 2,
    question:
      '光滑直轨上三辆 1 kg 小车的初始位置依次为 0、2、5 m。A 以 4 m/s 追上静止的 B，B 再撞上 C。均视为质点，碰撞完全弹性。求各次碰撞时刻和 2 s 末三车速度。',
    targets: ['v', 'v2', 'v3', 'at.impact1', 'at.impact2'],
    bodies: [cart('A', 1, 0, 4), cart('B', 1, 2), cart('C', 1, 5)],
    contacts: [
      { a: 'A', b: 'B', restitution: 1 },
      { a: 'B', b: 'C', restitution: 1 },
    ],
  },
  {
    domain: 'dynamics',
    title: '从斜面滑入粗糙跑道',
    gravity: 10,
    question:
      '质量 2 kg 的雪橇从长 5 m、倾角 30° 的光滑斜坡顶端静止下滑。经可忽略长度的光滑圆弧进入动摩擦因数为 0.25 的水平跑道。求到停止时的总路程、用时和摩擦生热。取 g = 10 m/s²。',
    targets: ['distance', 't', 'Q'],
    bodies: [cart('S', 2, 0, 0, { angle: -30, y: 2.5 })],
    events: [
      {
        id: '坡底',
        when: { kind: 'displacement', body: 'S', value: 5 },
        actions: [{ kind: 'turn', body: 'S', angle: 0, mu: 0.25 }],
      },
      { id: '停止', after: '坡底', when: { kind: 'stop', body: 'S' }, actions: [{ kind: 'end' }] },
    ],
  },
  {
    domain: 'dynamics',
    title: '弹簧牵引与剪绳',
    gravity: 10,
    duration: 1.4,
    question:
      '2 kg 滑块 A 在 30° 斜面上，与 2 kg 重物 B 通过坡顶定滑轮相连。A 下侧接原长 2 m、劲度系数 4 N/m 的轻弹簧，初始为原长。动、静摩擦因数均为 0.1。由静止释放 0.6 s 后剪绳，取 g = 10 m/s²。求 1.4 s 末速度及弹性势能。',
    targets: ['v', 'v2', 'Us1'],
    bodies: [
      cart('A', 2, 0, 0, { angle: 30, mu: 0.1 }),
      cart('B', 2, 2 * Math.sqrt(3), 0, { y: 0.5, angle: -90 }),
    ],
    links: [
      { id: 'L', kind: 'rope', a: 'A', b: 'B', x: 2 * Math.sqrt(3), y: 2 },
      { id: 'S', kind: 'spring', a: 'A', x: -Math.sqrt(3), y: -1, k: 4, extension: 0 },
    ],
    events: [{ id: '剪绳', when: { kind: 'time', value: 0.6 }, actions: [{ kind: 'cut', link: 'L' }] }],
  },
  {
    domain: 'dynamics',
    title: '驶出桌边的滑块',
    gravity: 10,
    ground: true,
    question:
      '光滑桌面高 5 m，滑块从距桌边 6 m 处以 3 m/s 水平向右滑行。离开桌面后只受重力，不计空气阻力，取 g = 10 m/s²。求自出发至落地的总时间和水平位移。',
    targets: ['t', 'dx', 'vy'],
    bodies: [cart('A', 1, 0, 3, { y: 5 })],
    events: [
      { id: '桌边', when: { kind: 'x', body: 'A', value: 6 }, actions: [{ kind: 'launch', body: 'A' }] },
    ],
  },
  {
    domain: 'dynamics',
    title: '先撤力，再施加冲量',
    duration: 5,
    gravity: 10,
    question:
      '光滑水平轨道上的 2 kg 小车静止出发，受向右 6 N 的恒力。2 s 后撤力，再过 1 s 施加向左 4 N·s 的冲量。求 5 s 末的速度、位移和动能。',
    targets: ['v', 's', 'K'],
    bodies: [cart('A', 2, 0, 0, { force: 6 })],
    events: [
      { id: '撤力', when: { kind: 'time', value: 2 }, actions: [{ kind: 'set', body: 'A', force: 0 }] },
      {
        id: '制动',
        when: { kind: 'time', value: 1 },
        after: '撤力',
        actions: [{ kind: 'impulse', body: 'A', impulse: -4 }],
      },
    ],
  },
  {
    domain: 'dynamics',
    title: '松绳绷紧的瞬间',
    gravity: 10,
    duration: 2,
    allowSlack: true,
    question:
      '光滑水平轨道上两辆 1 kg 的小车由 4 m 长的轻绳连接，初始相距 3 m。A 静止，B 以 2 m/s 远离 A。绳子绷紧时无回弹。求共同速度、绷紧时刻和动能损失。',
    targets: ['v', 'event2', 'loss'],
    bodies: [cart('A', 1, 0), cart('B', 1, 3, 2)],
    links: [{ kind: 'rope', id: 'L', a: 'A', b: 'B', slack: 1 }],
  },
  {
    domain: 'dynamics',
    title: '传送带上的包裹',
    gravity: 10,
    duration: 3,
    question:
      '2 kg 的包裹轻放在向右匀速 4 m/s 的长水平传送带上。动摩擦因数为 0.2，取 g = 10 m/s²。求 3 s 内包裹位移、相对滑动距离和摩擦生热。',
    targets: ['s', 'slipDistance', 'Q'],
    bodies: [cart('P', 2, 0, 0, { mu: 0.2, beltSpeed: 4 })],
  },
  {
    domain: 'dynamics',
    title: '碰撞粘连后共同制动',
    gravity: 10,
    duration: 4,
    question:
      '1 kg 车 A 以 6 m/s 追上前方 3 m 处静止的 2 kg 车 B。碰撞后两车粘在一起，B 立即受到反向 3 N 的恒力，直到停车时撤力。轨面光滑，车视为质点。求停车时刻、A 总路程和碰撞损失。',
    targets: ['at.停车', 'distance', 'loss'],
    bodies: [cart('A', 1, 0, 6), cart('B', 2, 3)],
    contacts: [{ a: 'A', b: 'B', restitution: 0, stick: true }],
    events: [
      {
        id: '刹车',
        when: { kind: 'impact', a: 'A', b: 'B' },
        actions: [{ kind: 'set', body: 'B', force: -3 }],
      },
      {
        id: '停车',
        after: '刹车',
        when: { kind: 'stop', body: 'A' },
        actions: [{ kind: 'set', body: 'B', force: 0 }],
      },
    ],
  },
  {
    domain: 'dynamics',
    title: '推着走，还是一起走',
    gravity: 10,
    duration: 2,
    question:
      '光滑直轨上 A、B 质量分别是 1 kg、3 kg。两车静止相接，中心距为 0.8 m。先用向右 8 N 的力推后车 A，1 s 时撤力并改用向右 12 N 的力拉前车 B。求换力前的接触压力和 2 s 末各车速度。',
    targets: ['before.换力.contact1', 'v', 'v2'],
    bodies: [cart('A', 1, 0, 0, { force: 8 }), cart('B', 3, 0.8)],
    contacts: [{ a: 'A', b: 'B', restitution: 0, separation: 0.8 }],
    events: [
      {
        id: '换力',
        when: { kind: 'time', value: 1 },
        actions: [
          { kind: 'set', body: 'A', force: 0 },
          { kind: 'set', body: 'B', force: 12 },
        ],
      },
    ],
  },
]
