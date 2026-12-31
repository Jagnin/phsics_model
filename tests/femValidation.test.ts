import test from 'node:test'
import assert from 'node:assert/strict'
import { solve } from '../src/core/solve'
import { block, femExamples } from '../src/core/femExamples'
import type { FemModel } from '../src/core/femTypes'
import type { Scene } from '../src/core/types'
function reject(name: string, edit: (m: FemModel, s: Scene) => void, description: RegExp) {
  test('拒算 · ' + name, () => {
    const s = structuredClone(femExamples[1])
    edit(s.fem!, s)
    assert.throws(() => solve(s), description)
  })
}
reject(
  '缺少模型',
  (_, s) => {
    delete s.fem
  },
  /有限元模型/,
)
reject(
  '缺少时程终点',
  (m) => {
    m.history[1].t = 1
  },
  /总时长/,
)
reject(
  '加载历程时刻下降',
  (m) => {
    m.history.splice(1, 0, { t: 1, factor: 0.2 }, { t: 0.5, factor: 0.3 })
  },
  /递增/,
)
reject(
  '初始载荷不为零',
  (m) => {
    m.history[0].factor = 0.25
  },
  /factor=0/,
)
reject(
  '未指定激励',
  (m) => {
    m.tractions = []
  },
  /补充非零/,
)
reject(
  '未知材料参数',
  (m) => {
    Object.assign(m.materials[0], { density: 7000 })
  },
  /未识别字段/,
)
reject(
  '缺少单元材料',
  (m) => {
    m.elements[0].material = '无'
  },
  /相应材料/,
)
reject(
  '未定义屈服阈值就启用硬化',
  (m) => {
    m.materials[0].hardening = 100
  },
  /前须给出/,
)
reject(
  '无物理意义的负模量',
  (m) => {
    m.materials[0].young = -1
  },
  /弹性模量/,
)
reject(
  '不可压缩极限',
  (m) => {
    m.materials[0].poisson = 0.5
  },
  /泊松比/,
)
reject(
  '材料单位不是 Pa',
  (_, s) => {
    s.units = { young: 'GPa' }
  },
  /单位不匹配/,
)
reject(
  '四面体共用同一节点编号两次',
  (m) => {
    m.elements[0].nodes = [0, 1, 2, 2]
  },
  /重复填写/,
)
reject(
  '无穷大坐标',
  (m) => {
    m.nodes[0][0] = Infinity
  },
  /节点坐标/,
)
reject(
  '重复节点',
  (m) => {
    m.nodes[0] = m.nodes[1]
  },
  /坐标重复/,
)
reject(
  '共面的四点',
  (m) => {
    m.elements[0].nodes = [0, 1, 5, 6]
  },
  /过小|共面/,
)
reject(
  '未使用节点',
  (m) => {
    m.nodes.push([1, 2, 3])
  },
  /未被四面体/,
)
reject(
  '重复单元且换序',
  (m) => {
    const {
      nodes: [a, b, c, d],
      material,
    } = m.elements[0]
    m.elements.push({ nodes: [b, a, d, c], material })
  },
  /重复计入/,
)
reject(
  '嵌入原网格的另一四面体',
  (m) => {
    const start = m.nodes.length
    m.nodes.push([0.005, 0.001, 0.001], [0.01, 0.001, 0.001], [0.005, 0.009, 0.001], [0.005, 0.001, 0.011])
    m.elements.push({ nodes: [start, start + 1, start + 2, start + 3], material: m.materials[0].id })
  },
  /内部重叠/,
)
reject(
  '内部面误作外载面',
  (m) => {
    m.tractions![0].faces = [[0, 1, 16]]
  },
  /外表面/,
)
reject(
  '重复计算同一个面载荷',
  (m) => {
    m.tractions![0].faces.push(m.tractions![0].faces[0])
  },
  /重复选择/,
)
reject(
  '漏掉支承导致刚度奇异',
  (m) => {
    m.constraints.splice(1)
  },
  /约束不足/,
)
reject(
  '指定位移轴与约束不一致',
  (m) => {
    m.constraints[0].displacement = [0, 0.1, 0]
  },
  /非约束方向/,
)
reject(
  '自由度重复约束',
  (m) => {
    m.constraints.push({ nodes: [0], axes: 'x' })
  },
  /重复约束/,
)
reject(
  '载荷节点编号越界',
  (m) => {
    m.loads = [{ nodes: [-1], force: [2, 3, 4] }]
  },
  /节点编号/,
)
reject(
  '错误的输出节点编号',
  (_, s) => {
    s.targets = ['ux.200']
  },
  /所选节点/,
)
reject(
  '错误的张量分量',
  (_, s) => {
    s.targets = ['sx.1']
  },
  /有限元分量/,
)
reject(
  '理想塑性模型施加超过极限的轴力',
  (m) => {
    m.materials[0].yield = 5e7
  },
  /塑性机构|无法可靠/,
)
reject(
  '超出小应变范围',
  (m) => {
    m.tractions![0].traction = [1e10, 0, 0]
  },
  /小变形/,
)
reject(
  '刚体大转动不能用小转动公式',
  (m) => {
    m.constraints = m.nodes.map(([x, y], i) => ({
      nodes: [i],
      axes: 'xyz',
      displacement: [-0.2 * y, 0.2 * x, 0],
    }))
  },
  /小变形/,
)
test('正反两个端面 · 均布牵引折算为节点力时不依赖三角形的绕序', () => {
  const { fem, at, endFaces } = block([0.1, 0.05, 0.02], [3, 2, 1], [{ id: '软体', young: 2e9, poisson: 0 }])
  fem.constraints = [{ nodes: at(0, 0.1), axes: 'xyz' }]
  fem.tractions = [{ faces: endFaces(0, 0), traction: [-1e6, 0, 0] }]
  const s: Scene = {
    domain: 'fem',
    bodies: [{ id: '条' }],
    title: '反向拉伸',
    question: '求左端位移',
    duration: 2,
    fem,
    targets: ['ux.0'],
  }
  const r = solve(s)
  assert.ok(Math.abs(r.metrics[0].value + 0.00005) < 1e-10)
  fem.tractions[0].faces.forEach((t) => t.reverse())
  assert.ok(Math.abs(solve(s).metrics[0].value + 0.00005) < 1e-10)
})

test('拒算 · 相接四面体的界面划分不一致，产生未约束悬挂节点', () => {
  const s = structuredClone(femExamples[1]),
    m = s.fem!
  m.nodes = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0.2, 0.3, 0],
    [0, 0, -1],
  ]
  m.elements = [
    [0, 1, 2, 3],
    [0, 1, 4, 5],
  ].map((nodes) => ({ nodes: nodes as [number, number, number, number], material: m.materials[0].id }))
  assert.throws(() => solve(s), /悬挂节点/)
})
test('拒算 · 网格生成器在分配数组前拒绝非有限或过大的分段数', () => {
  const material = [{ id: '填料', young: 1e9, poisson: 0.2 }]
  for (const nx of [0, Infinity, 1.5, 1e9])
    assert.throws(() => block([1, 1, 1], [nx, 1, 1], material), /正整数分段数/)
})
