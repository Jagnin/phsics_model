import type { Scene, Body } from './types'

const load = (id: string, mass: number, x: number, angle: number): Body => ({
  id,
  mass,
  x,
  y: 0,
  motion: 'path',
  angle,
  speed: 0,
})
const disk = (id: string, x: number, y: number, speed: number, angle: number, mass = 1): Body => ({
  id,
  mass,
  x,
  y,
  motion: 'plane',
  shape: 'disk',
  radius: 0.5,
  spin: 0,
  speed,
  angle,
})
export const mechanismExamples: Scene[] = [
  {
    domain: 'mechanism',
    title: '弯道、直道与离台飞行',
    question:
      '小球视为质点，从离地 3 m 处以 2 m/s 进入光滑下凹弯道。起点切线朝右下方 60°，半径 2 m，转过 60° 后接长 1 m 的水平直道。末端水平飞出，取 g = 10 m/s²。求落地时间、水平位移和落地速率。',
    duration: 3,
    ground: true,
    gravity: 10,
    bodies: [
      {
        id: 'A',
        mass: 1,
        motion: 'path',
        angle: -60,
        speed: 2,
        y: 3,
        support: 'left',
        track: [{ length: (2 * Math.PI) / 3, bend: 60 }, { length: 1 }],
        exit: 'fly',
      },
    ],
    targets: ['t', 'dx', 'speed'],
  },
  {
    domain: 'mechanism',
    title: '动滑轮与自由端重物',
    question:
      '4 kg 负载 A 随理想动滑轮一起升降，由两股轻绳承重。自由端跨过定滑轮，连接 3 kg 的 B。两端从静止释放，A 向上、B 向下为正，取 g = 10 m/s²。求 1 s 末两端速度、加速度和张力。',
    gravity: 10,
    duration: 1,
    bodies: [load('A', 4, 0, 90), load('B', 3, 2, -90)],
    couplings: [
      {
        id: 'L',
        kind: 'cable',
        terms: [
          { body: 'A', coefficient: 2 },
          { body: 'B', coefficient: -1 },
        ],
      },
    ],
    targets: ['a', 'a2', 'v', 'v2', 'T1'],
  },
  {
    domain: 'mechanism',
    title: '两侧张力不同的动滑轮',
    question:
      '质量 4 kg、半径 0.25 m 的均匀圆盘作动滑轮。左侧绳端固定，右侧绕过理想定滑轮后挂 3 kg 砝码。绳不打滑，初始静止，g = 10 m/s²。求轮心向上加速度、角加速度和两侧张力。',
    gravity: 10,
    duration: 1,
    bodies: [{ ...load('A', 4, 0, 90), shape: 'disk', radius: 0.25, spin: 0 }, load('B', 3, 2, -90)],
    couplings: [
      {
        id: '左绳',
        kind: 'cable',
        terms: [
          { body: 'A', coefficient: 1 },
          { body: 'A', angular: true, coefficient: -0.25 },
        ],
      },
      {
        id: '右绳',
        kind: 'cable',
        terms: [
          { body: 'A', coefficient: 1 },
          { body: 'A', angular: true, coefficient: 0.25 },
          { body: 'B', coefficient: -1 },
        ],
      },
    ],
    targets: ['a', 'alpha', 'T1', 'T2'],
  },
  {
    domain: 'mechanism',
    title: '滑过凸面何时脱离',
    question:
      '质量 1 kg 的质点从半径 3 m 的光滑圆顶最高点以 3 m/s 向右滑出。圆心在地面，轨道顺时针转过 90°，g = 10 m/s²。求脱离时刻和落地点横坐标。',
    gravity: 10,
    duration: 3,
    ground: true,
    bodies: [
      {
        id: 'A',
        mass: 1,
        motion: 'path',
        angle: 0,
        speed: 3,
        y: 3,
        support: 'left',
        track: [{ length: 1.5 * Math.PI, bend: -90 }],
      },
    ],
    targets: ['at.release1', 'x', 't'],
  },
  {
    domain: 'mechanism',
    title: '实心球无滑动滚下斜坡',
    question:
      '均匀实心球质量 1 kg、半径 0.1 m，在 30° 斜坡上从静止开始纯滚动，静摩擦因数 0.4，g = 10 m/s²。求 1 s 末沿坡加速度、角速度、转动动能和静摩擦力。',
    gravity: 10,
    duration: 1,
    bodies: [
      {
        id: '球',
        motion: 'path',
        mass: 1,
        angle: -30,
        speed: 0,
        radius: 0.1,
        shape: 'sphere',
        rolling: true,
        muStatic: 0.4,
      },
    ],
    targets: ['a', 'omega', 'Kr', 'f'],
  },
  {
    domain: 'mechanism',
    title: '两圆盘的偏心斜碰',
    question:
      '光滑水平桌面俯视图。两圆盘质量分别为 1、2 kg，半径均为 0.5 m。A 从原点以 3 m/s 向右运动，B 静止于 (2, 0.6) m，初始均不自转。完全弹性碰撞。求碰撞时刻和碰后两盘速度分量。',
    gravity: 0,
    duration: 1,
    bodies: [disk('A', 0, 0, 3, 0), disk('B', 2, 0.6, 0, 0, 2)],
    strikes: [{ a: 'A', b: 'B', restitution: 1 }],
    targets: ['at.impact1', 'vx', 'vy', 'vx2', 'vy2'],
  },
  {
    domain: 'mechanism',
    title: '同时撞向中间圆盘',
    question:
      '水平面上三个 1 kg 的光滑圆盘半径均为 0.5 m，圆心在同一直线上，相邻中心距 2 m。两侧圆盘分别以 2 m/s 向静止的中间圆盘靠近，恢复系数均为 0.8。求碰后水平速度和损失的动能。',
    gravity: 0,
    duration: 1.2,
    bodies: [disk('A', -2, 0, 2, 0), disk('B', 0, 0, 0, 0), disk('C', 2, 0, 2, 180)],
    strikes: [
      { a: 'A', b: 'B', restitution: 0.8 },
      { a: 'B', b: 'C', restitution: 0.8 },
    ],
    targets: ['vx', 'vx2', 'vx3', 'loss'],
  },
  {
    domain: 'mechanism',
    title: '小球撞击定轴杆端',
    question:
      '光滑水平桌面上，长 2 m、质量 2 kg 的均匀杆可绕中心 O 转动，初始沿 y 轴静止。质量 1 kg、半径 0.2 m 的球从 (−2, 1) m 以 3 m/s 向右运动，与杆上端点发生光滑弹性碰撞。求碰后球速及杆的角速度。',
    duration: 0.95,
    gravity: 0,
    bodies: [
      { ...disk('A', -2, 1, 3, 0), shape: 'sphere', radius: 0.2 },
      { id: '杆', motion: 'pin', mass: 2, shape: 'rod', radius: 1, rotation: 90, spin: 0 },
    ],
    strikes: [{ a: 'A', b: '杆', offsetB: 1, restitution: 1 }],
    targets: ['at.impact1', 'v', 'omega2', 'Ktotal'],
  },
  {
    domain: 'mechanism',
    title: '绕端点摆动的均匀杆',
    question:
      '长 2 m、质量 3 kg 的均匀杆，左端用无摩擦铰链固定。将杆水平放置，从静止释放。取 g = 10 m/s²。求 0.8 s 时的方位角、角速度与质心速率。',
    duration: 0.8,
    gravity: 10,
    bodies: [{ id: '杆', motion: 'pin', mass: 3, shape: 'rod', radius: 1, offset: 1, rotation: 0, spin: 0 }],
    targets: ['phi', 'omega', 'speed', 'I'],
  },
  {
    domain: 'mechanism',
    title: '卷筒、弹簧和剪绳',
    question:
      '质量 2 kg、半径 0.25 m 的均匀卷筒可绕固定中心旋转。右侧绳挂 1 kg 物块，物块上方另接劲度系数 8 N/m 的原长弹簧。初始静止，绳不打滑，0.5 s 时剪断绳。求剪绳前张力和 1 s 末卷筒角速度、物块速度。g = 10 m/s²。',
    duration: 1,
    gravity: 10,
    bodies: [
      { id: '筒', motion: 'pin', shape: 'disk', x: 0, y: 2, radius: 0.25, mass: 2, spin: 0 },
      load('B', 1, 0.25, -90),
    ],
    couplings: [
      {
        kind: 'cable',
        id: '绳',
        terms: [
          { body: '筒', angular: true, coefficient: -0.25 },
          { body: 'B', coefficient: -1 },
        ],
      },
      { kind: 'spring', id: '弹簧', k: 8, extension: 0, terms: [{ body: 'B', coefficient: -1 }] },
    ],
    events: [{ id: '剪绳', when: { kind: 'time', value: 0.5 }, actions: [{ kind: 'cut', link: '绳' }] }],
    targets: ['before.剪绳.T1', 'omega', 'v2'],
  },
  {
    domain: 'mechanism',
    title: '粗糙挡板让圆盘自转',
    question:
      '质量 2 kg、半径 0.4 m 的均匀圆盘在光滑水平面平动，初速度分量为 (3, −4) m/s，初始不自转。圆心距固定直挡板 2 m，法向恢复系数为 0.5，碰撞摩擦因数为 0.1。求冲量、碰后角速度与动能损失。',
    duration: 0.8,
    gravity: 0,
    bodies: [{ ...disk('A', 0, 2, 5, (-Math.atan2(4, 3) * 180) / Math.PI, 2), radius: 0.4 }],
    strikes: [{ a: 'A', wall: { angle: 90, distance: 0 }, restitution: 0.5, friction: 0.1 }],
    targets: ['Jn1', 'Jt1', 'omega', 'loss'],
  },
  {
    domain: 'mechanism',
    title: '缓和曲线上的滚动圆环',
    question:
      '半径 0.15 m、质量 1 kg 的薄环以 3 m/s 从水平入口纯滚动进入双向导轨。质心轨迹由两段 3 m 长的缓和曲线组成，先顺时针转 40°，再逆时针转 40°。各段切向角按弧长比例 u 的 3u²−2u³ 变化。取 g = 10 m/s²，求 1 s 末的角速度、速率和法向加速度。',
    duration: 1,
    gravity: 10,
    bodies: [
      {
        id: 'R',
        motion: 'path',
        angle: 0,
        speed: 3,
        mass: 1,
        shape: 'ring',
        radius: 0.15,
        rolling: true,
        support: 'guide',
        track: [
          { length: 3, bend: -40, smooth: true },
          { length: 3, bend: 40, smooth: true },
        ],
      },
    ],
    targets: ['omega', 'speed', 'an', 'N'],
  },
  {
    domain: 'mechanism',
    title: '牵引动滑轮、过弯与斜碰',
    question:
      '水平气垫台俯视。圆盘 A（1 kg，半径 0.2 m）沿 +x 受 7 N 牵引，拖动均匀动滑轮 P（2 kg，半径 0.25 m）。轮心沿 +y 运动，左绳固定，右绳经导向轮接 A，不打滑。由静止出发，A 走完 2 m 直道时撤力并解除两绳，接着沿半径 2 m 的光滑四分之一圆弧向左转弯，从 (4, 2) m 飞出。与静止圆盘 B（2 kg，半径 0.3 m，圆心 (4.3, 3.4) m）光滑碰撞，恢复系数 0.5。求解绳前两侧张力、碰撞时刻和碰后两盘速度。',
    duration: 2.5,
    gravity: 0,
    bodies: [
      {
        id: 'A',
        mass: 1,
        motion: 'path',
        shape: 'disk',
        radius: 0.2,
        spin: 0,
        speed: 0,
        angle: 0,
        force: 7,
        track: [{ length: 2 }, { length: Math.PI, bend: 90 }],
        exit: 'fly',
      },
      { ...load('P', 2, -1.25, 90), y: -3, shape: 'disk', radius: 0.25, spin: 0 },
      { ...disk('B', 4.3, 3.4, 0, 0, 2), radius: 0.3 },
    ],
    couplings: [
      {
        id: '左边',
        kind: 'cable',
        terms: [
          { body: 'P', coefficient: 1 },
          { body: 'P', angular: true, coefficient: -0.25 },
        ],
      },
      {
        id: '右边',
        kind: 'cable',
        terms: [
          { body: 'P', coefficient: 1 },
          { body: 'P', angular: true, coefficient: 0.25 },
          { body: 'A', coefficient: -1 },
        ],
      },
    ],
    events: [
      {
        id: '解绳',
        when: { kind: 'displacement', body: 'A', value: 2 },
        actions: [
          { kind: 'cut', link: '左边' },
          { kind: 'cut', link: '右边' },
          { kind: 'set', body: 'A', force: 0 },
        ],
      },
    ],
    strikes: [{ a: 'A', b: 'B', restitution: 0.5 }],
    targets: [
      'before.解绳.T1',
      'before.解绳.T2',
      'at.impact1',
      'after.impact1.vx',
      'after.impact1.vy',
      'after.impact1.vx3',
      'after.impact1.vy3',
    ],
  },
]
