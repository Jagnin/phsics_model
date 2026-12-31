import type { Scene, Surface } from './types'

// Half-widths are specified in the plate's own x–z plane.
function plate(
  id: string,
  body: string | undefined,
  y: number,
  x: number,
  z: number,
  thickness: number,
): Surface {
  return {
    id,
    kind: 'mesh',
    ...(body ? { body } : {}),
    origin: [0, y, 0],
    thickness,
    vertices: [
      [-x, 0, -z],
      [x, 0, -z],
      [x, 0, z],
      [-x, 0, z],
    ],
    triangles: [
      [0, 1, 2],
      [2, 3, 0],
    ],
  }
}

const halfWidth = 0.004
const height = 0.1 + Math.hypot(1, halfWidth) - 1e-8
const tilt = -0.007
export const rotorExamples: Scene[] = [
  {
    domain: 'spatial',
    title: '高速转臂何时擦到台面',
    question:
      '1 kg 的均匀转臂长 1.6 m，横截面 0.06 m × 0.16 m，下端安装质量可忽略的触片。片底距质心沿臂长方向 1 m，沿局部 x 方向的半宽为 4 mm。质心初始静止，距水平台面的高度比质心至片底外棱的回转半径小 10 nm。初始姿态绕 z 轴偏转 −0.007 rad，角速度为 +400 rad/s。忽略重力与摩擦，碰撞完全弹性。求首次接触时间、法向冲量和碰后质心竖直速度。',
    gravity: 0,
    duration: 0.001,
    bodies: [
      {
        id: 'A',
        solid: 'box',
        size: [0.06, 1.6, 0.16],
        mass: 1,
        center: [0, height, 0],
        quaternion: [0, 0, Math.sin(tilt / 2), Math.cos(tilt / 2)],
        linear: [0, 0, 0],
        angular: [0, 0, 400],
      },
    ],
    surfaces: [plate('触片', 'A', -0.9, halfWidth, 0.2, 0.2), plate('台面', undefined, 0, 1.2, 0.55, 0.2)],
    pairs: [{ a: '触片', b: '台面', mu: 0, restitution: 1 }],
    targets: ['at.impact1', 'Jn1', 'vy', 'wz'],
  },
  {
    domain: 'spatial',
    title: '不同厚度的两块碰撞板',
    question:
      '两个自由运动的组件各为 1 kg，各带一块与水平面平行的碰撞板。上板厚 0.2 m，下板厚 0.4 m，两块板的中面初始相距 1.3 m。上板以 2 m/s 竖直下落，下板静止。忽略重力和摩擦，正碰完全弹性。求接触时刻、法向总冲量及双方末速度。',
    gravity: 0,
    duration: 1,
    bodies: [
      {
        id: 'A',
        solid: 'box',
        size: [0.6, 0.2, 0.6],
        mass: 1,
        center: [0, 1.8, 0],
        linear: [0, -2, 0],
        angular: [0, 0, 0],
      },
      {
        id: 'B',
        solid: 'box',
        size: [0.6, 0.2, 0.6],
        mass: 1,
        center: [0, 0, 0],
        linear: [0, 0, 0],
        angular: [0, 0, 0],
      },
    ],
    surfaces: [plate('上板', 'A', -0.2, 0.6, 0.45, 0.2), plate('下板', 'B', 0.3, 0.7, 0.55, 0.4)],
    pairs: [{ a: '上板', b: '下板', mu: 0, restitution: 1 }],
    targets: ['at.impact1', 'Jn1', 'vy', 'vy2'],
  },
]
