import type { Scene, XYZ } from './types'
import type { FemElement, FemMaterial, FemModel } from './femTypes'

/** A conforming structured mesh for the example inputs. The solver receives
 * only tetrahedra and node lists and never needs a beam or box identifier. */
export function block([x, y, z]: XYZ, [nx, ny, nz]: XYZ, materials: FemMaterial[], length: number = 2) {
  if (
    ![x, y, z].every((d) => Number.isFinite(d) && d > 0) ||
    ![nx, ny, nz].every((k) => Number.isInteger(k) && k > 0) ||
    (nx + 1) * (ny + 1) * (nz + 1) > 128 ||
    6 * nx * ny * nz > 384 ||
    !materials.length
  )
    throw Error('生成网格需要正尺寸、正整数分段数和材料。节点至多 128 个，四面体至多 384 个。')
  const nodes: XYZ[] = [],
    elements: FemElement[] = []
  const strides = [1, nx + 1, (nx + 1) * (ny + 1)]
  const index = (i: number, j: number, k: number) => i + j * strides[1] + k * strides[2]
  for (let k = 0; k <= nz; k++)
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        nodes.push([x * (i / nx), y * (j / ny), z * (k / nz)])
        if (i === nx || j === ny || k === nz) continue
        const start = index(i, j, k),
          end = index(i + 1, j + 1, k + 1)
        for (const a of strides)
          for (const b of strides)
            if (a !== b) {
              elements.push({
                nodes: [start, start + a, start + a + b, end],
                material: materials[Math.floor((i / nx) * materials.length)].id,
              })
            }
      }
  const at = (axis: number, value = 0) =>
    nodes.flatMap((p, i) => (Math.abs(p[axis] - value) < 1e-10 * [x, y, z][axis] ? [i] : []))
  const endFaces = (axis: number, side: 0 | 1 = 1) => {
    const group = new Set(at(axis, [x, y, z][axis] * side))
    return elements.flatMap((e) => {
      const tri = e.nodes.filter((j) => group.has(j))
      return tri.length === 3 ? [tri as XYZ] : []
    })
  }
  const fem: FemModel = {
    nodes,
    elements,
    materials,
    constraints: [
      { nodes: at(0), axes: 'x' },
      { nodes: at(1), axes: 'y' },
      { nodes: at(2), axes: 'z' },
    ],
    history: [
      { t: 0, factor: 0 },
      { t: length, factor: 1 },
    ],
  }
  return { fem, at, endFaces, tip: index(nx, ny, nz) }
}
function sample(title: string, question: string, fem: FemModel, targets: string[]): Scene {
  return {
    domain: 'fem',
    title,
    question,
    bodies: [{ id: '试件' }],
    duration: fem.history.at(-1)!.t,
    fem: structuredClone(fem),
    targets,
  }
}
const steel: FemMaterial = { id: '钢', young: 2e11, poisson: 0.3 }
const yielding: FemMaterial = { ...steel, yield: 3e8, hardening: 1e10 }
const resin: FemMaterial = { id: '树脂', young: 2e9, poisson: 0.25 }
function tension() {
  const { fem, endFaces, tip } = block([0.1, 0.02, 0.02], [4, 1, 1], [steel])
  fem.tractions = [{ faces: endFaces(0), traction: [1e8, 0, 0] }]
  return sample(
    '钢棒拉伸与横向收缩',
    '一段长 100 mm、截面 20 mm × 20 mm 的钢棒，弹性模量 200 GPa，泊松比 0.30。左端沿轴向固定，右端在 2 s 内逐渐施加均布轴向拉力至 40 kN。取两个侧面的零位移对称边界，求杆的伸长、横向尺寸变化及应力。',
    fem,
    ['ux.' + tip, 'uy.' + tip, 'sxx.0', 'energy'],
  )
}
function compression() {
  const { fem, endFaces, tip } = block([0.04, 0.08, 0.04], [2, 3, 2], [resin])
  fem.tractions = [{ faces: endFaces(1), traction: [0, -8e6, 0] }]
  return sample(
    '压缩树脂柱',
    '截面为 40 mm 正方形、高 80 mm 的树脂柱竖直置于光滑底座，顶部压力逐渐升至 8 MPa。弹性模量 2 GPa，泊松比 0.25。两相邻侧面作对称边界，求顶部位移、侧向膨胀和弹性储能。',
    fem,
    ['uy.' + tip, 'ux.' + tip, 'energy', 'syy.0'],
  )
}
function shear() {
  const { fem, endFaces, at, tip } = block([0.05, 0.04, 0.03], [2, 2, 1], [resin])
  fem.constraints = [
    { nodes: at(1), axes: 'x' },
    { nodes: fem.nodes.map((_, i) => i), axes: 'yz' },
  ]
  fem.tractions = [{ faces: endFaces(1), traction: [4e6, 0, 0] }]
  return sample(
    '受约束的剪切试验',
    '一块高 40 mm 的树脂试样，E = 2 GPa、ν = 0.25。底面固定，导向装置限制所有结点沿 y、z 运动。顶部沿 x 的均匀切向载荷逐渐增至 4 MPa。求顶面水平位移、张量剪应变和等效应力。',
    fem,
    ['ux.' + tip, 'exy.0', 'misesMax', 'sxy.0'],
  )
}
function unload() {
  const { fem, endFaces, tip } = block([0.1, 0.02, 0.02], [4, 1, 1], [yielding])
  fem.tractions = [{ faces: endFaces(0), traction: [3.4e8, 0, 0] }]
  fem.history = [
    { t: 0, factor: 0 },
    { t: 2, factor: 1 },
    { t: 3, factor: 1 },
    { t: 5, factor: 0 },
  ]
  return sample(
    '卸载后钢棒还会伸长吗',
    '钢棒长 100 mm，E = 200 GPa，ν = 0.30，初始屈服应力 300 MPa，等向硬化模量 10 GPa。左端限制轴向位移，右端面拉应力在 2 s 内从零均匀升至 340 MPa，保持 1 s，再用 2 s 完全卸载。求首次屈服时刻、残余伸长和累积等效塑性应变。',
    fem,
    ['ux.' + tip, 'plasticMax', 'misesMax', 'at.yield', 'plasticWork', 'hardeningEnergy'],
  )
}
function bending() {
  const { fem, at, endFaces, tip } = block([0.12, 0.03, 0.02], [8, 2, 2], [resin])
  fem.constraints = [{ nodes: at(0), axes: 'xyz' }]
  fem.tractions = [{ faces: endFaces(0), traction: [0, -5e4, 0] }]
  fem.steps = 32
  return sample(
    '悬臂梁的弯曲',
    '长 120 mm、高 30 mm、宽 20 mm 的树脂梁左端固支，E = 2 GPa，ν = 0.25。右端均布向下的切向力，合力逐渐增至 30 N。用给定的四面体网格估算自由端右上角位移、单元最大等效应力与弹性势能。',
    fem,
    ['uy.' + tip, 'misesMax', 'energy'],
  )
}
function layered() {
  const { fem, endFaces, tip } = block(
    [0.1, 0.025, 0.025],
    [4, 1, 1],
    [
      { id: '软段', young: 2e9, poisson: 0 },
      { id: '硬段', young: 5e9, poisson: 0 },
    ],
  )
  fem.tractions = [{ faces: endFaces(0), traction: [4e6, 0, 0] }]
  return sample(
    '两种材料串联受拉',
    '两段长 50 mm、截面相同的材料沿 x 串联并黏结。两段泊松比均为零，弹性模量分别为 2 GPa 与 5 GPa。左端沿轴向固定，右端施加均布 4 MPa 拉应力。比较两段轴向应变并求总伸长。',
    fem,
    ['exx.0', 'exx.12', 'ux.' + tip, 'energy'],
  )
}
function confinement() {
  const { fem, at } = block([0.02, 0.02, 0.02], [1, 1, 1], [yielding])
  for (const k of [0, 1, 2]) {
    const displacement: XYZ = [0, 0, 0]
    displacement[k] = -0.00002
    fem.constraints.push({ nodes: at(k, 0.02), axes: 'xyz'[k], displacement })
  }
  return sample(
    '三向压缩与屈服判据',
    '边长 20 mm 的小钢块，E = 200 GPa，ν = 0.30，初始屈服应力 300 MPa。三个坐标零面约束法向位移，对面的压板各向内平移 0.02 mm。求正应力与等效应力，判断 J₂ 模型下是否屈服。',
    fem,
    ['sxx.0', 'misesMax', 'plasticMax', 'energy'],
  )
}
function reverse() {
  const { fem, endFaces, tip } = block([0.1, 0.02, 0.02], [3, 1, 1], [yielding])
  fem.tractions = [{ faces: endFaces(0), traction: [3.4e8, 0, 0] }]
  fem.history = [
    { t: 0, factor: 0 },
    { t: 2, factor: 1 },
    { t: 6.2, factor: -1.1 },
    { t: 8.4, factor: 0 },
  ]
  return sample(
    '先拉后压的硬化钢棒',
    '100 mm 钢棒左端限制轴向位移，均布轴向应力从零逐渐升至 340 MPa，继而反向至 −374 MPa，最后回到零。E = 200 GPa，ν = 0.3，初始屈服应力 300 MPa，等向硬化模量 10 GPa。比较卸载后净伸长和累积塑性应变。',
    fem,
    ['ux.' + tip, 'plasticMax', 'sxx.0', 'plasticWork'],
  )
}
export const femExamples: Scene[] = [
  unload(),
  tension(),
  compression(),
  shear(),
  bending(),
  layered(),
  confinement(),
  reverse(),
]
