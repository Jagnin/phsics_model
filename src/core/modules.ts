import type { Scene, Solution } from './types'
import { impact, circular } from './modMotion'
import { lever, pulley, fluid } from './modStatics'
import { circuit, optics, thermal } from './modScience'

const solvers = { collision: impact, circular, lever, pulley, fluid, circuit, optics, thermal }
export function solveModule(s: Scene): Solution {
  if (
    s.domain === 'dynamics' ||
    s.domain === 'spatial' ||
    s.domain === 'fem' ||
    s.domain === 'field' ||
    s.domain === 'mechanism' ||
    !Object.hasOwn(solvers, s.domain)
  )
    throw new Error('此物理模型尚未支持。')
  return solvers[s.domain](s)
}

export const moduleExamples: Scene[] = [
  {
    domain: 'collision',
    title: '气垫导轨上的正碰',
    question:
      '光滑水平气垫导轨上，质量分别为 2 kg 和 1 kg 的滑块 A、B 初始位置为 0 m 和 6 m，速度分别为 2 m/s 和 −1 m/s。两者视为质点，发生完全弹性正碰。求相遇时刻和碰后各自的速度。',
    restitution: 1,
    bodies: [
      { id: 'A', mass: 2, velocity: 2, x: 0 },
      { id: 'B', mass: 1, velocity: -1, x: 6 },
    ],
  },
  {
    domain: 'circular',
    title: '旋转平台上的传感器',
    question:
      '旋转平台上的传感器质量为 0.2 kg，与转轴相距 0.8 m。平台匀速转动，传感器线速度的大小为 4 m/s。求向心加速度、向心力及周期。',
    bodies: [{ id: 'A', mass: 0.2, radius: 0.8, velocity: 4 }],
  },
  {
    domain: 'circular',
    title: '行星探测器的圆轨道',
    question:
      '质量为 120 kg 的探测器绕质量为 6 × 10²⁴ kg 的行星匀速飞行，其圆轨道半径为 8 × 10⁶ m。忽略其他天体的引力，求运行速度和周期。',
    centralMass: 6e24,
    bodies: [{ id: 'A', mass: 120, radius: 8e6 }],
  },
  {
    domain: 'lever',
    title: '三只挂篮的平衡',
    question:
      '水平轻杆左侧距支点 0.6 m 处挂 2 kg 花篮。右侧距支点 0.2 m 处挂 1 kg 花篮。若在支点右侧 0.5 m 处再挂一个花篮，质量应为多少才能平衡？取 g = 10 m/s²。',
    gravity: 10,
    bodies: [
      { id: 'A', mass: 2, x: -0.6 },
      { id: 'B', mass: 1, x: 0.2 },
      { id: 'C', x: 0.5 },
    ],
  },
  {
    domain: 'pulley',
    title: '码头吊装的效率',
    question:
      '码头用 4 段绳承担动滑轮组和货物的重力。匀速提升 60 kg 货物 3 m，机械效率为 75%。求自由端拉力、拉绳距离和额外功。取 g = 10 m/s²。',
    gravity: 10,
    strands: 4,
    height: 3,
    efficiency: 0.75,
    bodies: [{ id: '货箱', mass: 60 }],
  },
  {
    domain: 'fluid',
    title: '测量浮标的吃水深度',
    question:
      '质量为 3 kg、体积为 0.005 m³、横截面积为 0.01 m² 的均匀直棱柱浮标竖直放在水池中，平衡时水深 0.9 m。水的密度取 1000 kg/m³，g = 10 m/s²，求浮力、浸入长度和池底液体表压。',
    gravity: 10,
    density: 1000,
    depth: 0.9,
    bodies: [{ id: '浮标', mass: 3, volume: 0.005, area: 0.01 }],
  },
  {
    domain: 'fluid',
    title: '叠放仪器对桌面的压强',
    question:
      '一台质量为 4 kg 的仪器放在 1 kg 的底座上，底座与水平桌面的接触面积为 0.02 m²。求桌面承受的压力和压强。取 g = 10 m/s²。',
    gravity: 10,
    bodies: [
      { id: '底座', mass: 1, area: 0.02 },
      { id: '仪器', mass: 4 },
    ],
  },
  {
    domain: 'circuit',
    title: '串并联电路的功率',
    question:
      '将 6 Ω 的 R₂ 与 3 Ω 的 R₃ 并联，再串联 2 Ω 的 R₁ 接到 12 V 理想直流电源上。求总电流、各支路电流和总功率。',
    voltage: 12,
    bodies: [
      { id: 'R₁', resistance: 2, from: 'P', to: 'A' },
      { id: 'R₂', resistance: 6, from: 'A', to: 'N' },
      { id: 'R₃', resistance: 3, from: 'A', to: 'N' },
    ],
  },
  {
    domain: 'optics',
    title: '从玻璃射向空气',
    question:
      '一束光从折射率 1.5 的玻璃射向折射率 1 的空气。入射光线与法线成 30° 角。求反射角、折射角和发生全反射的临界角。',
    angle: 30,
    bodies: [
      { id: '玻璃', index: 1.5 },
      { id: '空气', index: 1 },
    ],
  },
  {
    domain: 'thermal',
    title: '给铝块降温',
    question:
      '把质量为 0.2 kg、温度为 85 °C 的铝块放入 0.1 kg、20 °C 的水中。两者比热容分别取 900、4200 J/(kg·°C)。忽略容器吸热与散热，无相变。求平衡温度与水吸收的热量。',
    bodies: [
      { id: '铝块', mass: 0.2, specificHeat: 900, temperature: 85 },
      { id: '水', mass: 0.1, specificHeat: 4200, temperature: 20 },
    ],
  },
]
