import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import katex from 'katex'
import { Vector3 as V } from 'three'
import { solve } from '../src/core/solve'
import { femExamples, block } from '../src/core/femExamples'
import { femMesh } from '../src/core/femMesh'
import { assemble, stiffness } from '../src/core/femLaw'
import type { FemModel, FemMaterial, FemFrame } from '../src/core/femTypes'
import type { Scene, XYZ } from '../src/core/types'

const material: FemMaterial = { id: '合金', young: 2e11, poisson: 0.3, yield: 3e8, hardening: 1e10 }
const experiment = (fem: FemModel, targets?: string[]): Scene => ({
  title: '准静态材料试验',
  question: '按给定约束与载荷历程，求应力、应变和变形。',
  domain: 'fem',
  bodies: [{ id: '试件' }],
  duration: fem.history.at(-1)!.t,
  fem,
  targets,
})
const close = (a: number, b: number, relative = 1e-7, absolute = 1e-12) => {
  assert.ok(Math.abs(a - b) <= absolute + relative * Math.abs(b), a + ' ≠ ' + b)
}
const last = (s: Scene) => solve(s).frames.at(-1)!
const sample = (i: number) => structuredClone(femExamples[i])
function axial() {
  const { fem, endFaces } = block([0.1, 0.02, 0.02], [3, 1, 1], [{ ...material }])
  fem.tractions = [{ faces: endFaces(0), traction: [3.4e8, 0, 0] }]
  return fem
}
function affine(fn: (p: XYZ) => XYZ) {
  const fem: FemModel = {
    nodes: [
      [0.2, -0.1, 0],
      [0.35, 0.01, 0.09],
      [0.22, 0.12, 0.08],
      [-0.1, 0.02, 0.13],
    ],
    elements: [{ nodes: [0, 1, 2, 3], material: material.id }],
    materials: [{ ...material }],
    constraints: [],
    history: [
      { t: 0, factor: 0 },
      { t: 1, factor: 1 },
    ],
    steps: 4,
  }
  fem.constraints = fem.nodes.map((p, i) => ({ nodes: [i], axes: 'xyz', displacement: fn(p) }))
  return fem
}
function resultant(m: FemModel, f: FemFrame) {
  const force = new V(),
    moment = new V()
  for (const [i, p] of m.nodes.entries()) {
    const net = new V(...f.forces[i]).add(new V(...f.reactions[i]))
    force.add(net)
    moment.add(new V(...p).cross(net))
  }
  return { force, moment }
}
test('拉伸 · 40 kN 在 400 mm² 上产生 100 MPa，核对横向收缩与储能', () => {
  const s = sample(1)
  for (const f of solve(s).frames) {
    const k = f.t / 2
    close(f.values['ux.19'], 0.00005 * k)
    close(f.values['uy.19'], -0.000003 * k)
    close(f.values['sxx.0'], 1e8 * k)
    close(f.values.energy, k * k)
    close(
      f.fem!.reactions.reduce((sum, p) => sum + p[0], 0),
      -40000 * k,
    )
    close(
      f.fem!.forces.reduce((sum, p) => sum + p[0], 0),
      40000 * k,
    )
  }
})
test('树脂柱压缩 · 弹性能密度 16000 J/m³，体积与横向膨胀独立核算', () => {
  const { values: v } = last(sample(2))
  close(v.volume, 0.04 * 0.08 * 0.04)
  close(v['uy.35'], -0.004 * 0.08)
  close(v['ux.35'], 0.001 * 0.04)
  close(v['syy.0'], -8e6)
  close(v.energy, 16000 * v.volume)
})
test('纯剪切 · 工程剪应变为张量剪应变的两倍，von Mises 应力为剪应力的根号三倍', () => {
  const { values: v } = last(sample(3))
  close(v['exy.0'], 0.0025)
  close(v['sxy.0'], 4e6)
  close(v.misesMax, Math.sqrt(3) * 4e6)
  close(v.energy, 0.5 * 4e6 * 0.005 * 0.05 * 0.04 * 0.03)
})
test('混合材料 · 泊松比为零的两段同截面杆串联，界面位移连续', () => {
  const f = last(sample(5))
  close(f.values['exx.0'], 4e6 / 2e9)
  close(f.values['exx.12'], 4e6 / 5e9)
  close(f.values['ux.19'], 0.05 * (0.002 + 0.0008))
  for (const e of f.fem!.elements) close(e.stress[0], 4e6)
})
test('等静压 · 三向正应力均超过初始屈服应力，但偏应力为零', () => {
  const s = sample(6)
  const f = last(s)
  close(f.values['sxx.0'], -5e8)
  close(f.values.misesMax, 0)
  close(f.values.plasticMax, 0)
  close(f.values.energy, 6)
  s.targets = ['at.yield']
  assert.throws(() => solve(s), /没有达到/)
})
test('弯曲 · 悬臂端面均布向下 30 N，支座合力与 3.6 N·m 弯矩逐帧平衡', () => {
  const s = sample(4)
  const r = solve(s)
  for (const f of r.frames) {
    const scale = f.values.factor
    const { force, moment } = resultant(s.fem!, f.fem!)
    assert.ok(force.length() < 1e-8 && moment.length() < 1e-8)
    const reaction = f.fem!.reactions.reduce((a, p) => a + p[1], 0)
    close(reaction, 30 * scale)
    const support = f.fem!.reactions.reduce((a, p, i) => a - s.fem!.nodes[i][1] * p[0], 0)
    close(support, 3.6 * scale)
  }
  const end = r.frames.at(-1)!
  const externalWork = end.fem!.forces.reduce(
    (a, p, i) => a + new V(...p).dot(new V(...end.fem!.displacements[i])) / 2,
    0,
  )
  close(end.values.energy, externalWork)
  assert.ok(end.values['uy.80'] < 0)
})
test('任意朝向四面体 · 施加三维仿射位移，六项应变及应力均为解析值', () => {
  const model = affine(([x, y, z]) => [
    0.0003 * x + 0.0002 * y - 0.0006 * z,
    0.0004 * x - 0.0002 * y + 0.0001 * z,
    -0.0003 * y + 0.0001 * z,
  ])
  const e = last(experiment(model)).fem!.elements[0]
  const G = material.young / (2 * (1 + material.poisson)),
    lambda = (2 * G * material.poisson) / (1 - 2 * material.poisson)
  const exact = [0.0003, -0.0002, 0.0001, 0.0003, -0.0001, -0.0003]
  for (const [i, x] of exact.entries()) {
    close(e.strain[i], x)
    close(e.stress[i], 2 * G * x + (i < 3 ? lambda * 0.0002 : 0))
  }
  model.elements[0].nodes = [0, 2, 1, 3]
  const flipped = last(experiment(model)).fem!.elements[0]
  for (let i = 0; i < 6; i++) close(flipped.stress[i], e.stress[i])
})
for (const [name, fn] of [
  ['纯平移', () => [0.4, 0.1, 0.2] as XYZ],
  ['无穷小刚体转动', ([x, y]: XYZ) => [-0.01 * y, 0.01 * x, 0] as XYZ],
] as const)
  test(name + ' · 不产生虚假内力和形变能', () => {
    const f = last(experiment(affine(fn)))
    close(f.values.energy, 0)
    close(f.values.reactionMax, 0)
    close(f.values.strainMax, 0)
  })
test('单节点按轴加载 · 单个四面体有六个独立刚体约束，外力经 1/6 m³ 体积换算为正应力', () => {
  const fem: FemModel = {
    nodes: [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    elements: [{ nodes: [0, 1, 2, 3], material: material.id }],
    materials: [{ ...material }],
    constraints: [
      { nodes: [0], axes: 'xyz' },
      { nodes: [1], axes: 'yz' },
      { nodes: [2], axes: 'z' },
    ],
    loads: [{ nodes: [1], force: [1e6, 0, 0] }],
    history: [
      { t: 0, factor: 0 },
      { t: 1, factor: 1 },
    ],
  }
  const f = last(experiment(fem, ['ux.1', 'uy.2', 'rx.0', 'fx.1', 'sxx.0', 'mises.0']))
  close(f.values['ux.1'], 6e6 / 2e11)
  close(f.values['uy.2'], (-0.3 * 6e6) / 2e11)
  close(f.values['rx.0'], -1e6)
  close(f.values['fx.1'], 1e6)
  close(f.values['sxx.0'], 6e6)
  close(f.values['mises.0'], 6e6)
})
test('载荷升高、保持、卸除 · 精确捕捉首次屈服时刻及 0.4 mm 残余伸长', () => {
  const r = solve(sample(0))
  const onset = r.metrics.find((m) => m.key === 'at.yield')!.value
  close(onset, (2 * 300) / 340)
  const first = r.frames.find((f) => Math.abs(f.t - onset) < 1e-9)!
  close(first.values.plasticMax, 0)
  close(first.values.misesMax, 3e8)
  for (const f of r.frames) {
    const q = 340e6 * f.values.factor
    const plastic = Math.max(0, ((f.t >= 2 ? 340e6 : q) - 300e6) / 1e10)
    close(f.values.plasticMax, plastic)
    close(f.values['ux.19'], 0.1 * (q / 2e11 + plastic))
    close(f.values.misesMax, q)
  }
  const v = r.frames.at(-1)!.values
  close(v['ux.19'], 0.0004)
  close(v.plasticWork, 48)
  close(v.hardeningEnergy, 3.2)
  close(v.work, 51.2)
  close(v.energy, 0)
})
test('拉伸后反向加载 · 净塑性伸长和累积塑性应变不是同一个量', () => {
  const s = sample(7)
  s.targets = ['pxx.0', 'pyy.0', 'pzz.0', 'eqPlastic.0', 'ux.15']
  const v = last(s).values
  close(v['pxx.0'], 0.004 - 0.0034)
  close(v['pyy.0'] + v['pzz.0'], -0.0006)
  close(v['eqPlastic.0'], 0.004 + 0.0034)
  close(v['ux.15'], 0.00006)
  close(v.plasticWork, 3e8 * 0.0074 * 0.1 * 0.02 * 0.02)
  close(v.work, v.plasticWork + v.hardeningEnergy, 1e-4)
})
test('位移控制的拉伸 · 总应变给定为 0.006，硬化后正应力可由一维方程独立求出', () => {
  for (const H of [0, 1e10]) {
    const fem = axial()
    delete fem.tractions
    fem.materials[0].hardening = H
    fem.constraints.push({
      nodes: fem.nodes.flatMap((p, i) => (p[0] === 0.1 ? [i] : [])),
      axes: 'x',
      displacement: [0.0006, 0, 0],
    })
    const f = last(experiment(fem))
    const alpha = (material.young * 0.006 - material.yield!) / (material.young + H)
    close(f.values.plasticMax, alpha)
    close(f.values.misesMax, material.yield! + H * alpha)
  }
})
test('大于初始屈服的纯剪切 · 径向返回后的应力与塑性切变', () => {
  const fem = affine(([, y]) => [0.009 * y, 0, 0])
  const p = last(experiment(fem)).fem!.elements[0]
  const G = material.young / 2.6
  const gamma = (Math.sqrt(3) * G * 0.009 - material.yield!) / (3 * G + material.hardening!)
  close(p.eqPlastic, gamma)
  close(p.plasticStrain[3], (Math.sqrt(3) * gamma) / 2)
  close(p.stress[3], (material.yield! + material.hardening! * gamma) / Math.sqrt(3))
})
test('一致切线 · 自由节点方向的小扰动差分与组装矩阵一致', () => {
  const model = axial()
  const m = femMesh(experiment(model))
  const u = Float64Array.from(
    model.nodes.flatMap(([x, y, z]) => [0.006 * x + 0.001 * y, 0.002 * z - 0.001 * y, -0.002 * z]),
  )
  const base = assemble(m, u)
  const matrix = stiffness(m, base.points)
  const n = m.free.length
  assert.ok(base.points.every((p) => p.alpha > 0))
  const h = 1e-10
  for (const col of [0, 3, 7, 11, n - 1]) {
    const left = u.slice(),
      right = u.slice()
    left[m.free[col]] -= h
    right[m.free[col]] += h
    const a = assemble(m, left),
      b = assemble(m, right)
    for (let row = 0; row < n; row++) {
      const d = m.free[row],
        diff = (b.internal[d] - a.internal[d]) / (2 * h)
      close(diff, matrix[Math.max(row, col) * n + Math.min(row, col)], 1e-5, 2)
    }
  }
})
test('混合材料跨越屈服 · 不同起始步长下塑性区、储能与位移收敛', () => {
  const { fem, endFaces } = block(
    [0.1, 0.02, 0.02],
    [4, 1, 1],
    [material, { id: '铝', young: 7e10, poisson: 0.33 }],
  )
  fem.tractions = [{ faces: endFaces(0), traction: [3.5e8, 0, 0] }]
  const runs = [25, 50].map((steps) => last(experiment({ ...fem, steps })))
  for (const f of runs) {
    const v = f.values
    close(v.work, v.energy + v.hardeningEnergy + v.plasticWork, 1e-4)
    assert.ok(v.plasticMax > 0 && f.fem!.elements.slice(12).every((p) => p.eqPlastic === 0))
    assert.ok(resultant(fem, f.fem!).force.length() < 1e-3)
  }
  close(runs[0].values.uMax, runs[1].values.uMax, 0.001)
  close(runs[0].values.plasticMax, runs[1].values.plasticMax, 0.001)
})
test('全部有限元示例 · 指标、时序、阶段切换和 LaTeX 公式完整可读', () => {
  for (const s of femExamples) {
    const result = solve(s)
    assert.deepEqual(
      result.metrics.slice(0, s.targets!.length).map((m) => m.key),
      s.targets,
    )
    for (const f of result.frames) {
      assert.equal(f.fem!.elements.length, s.fem!.elements.length)
      assert.equal(f.fem!.displacements.length, s.fem!.nodes.length)
      assert.ok(Object.values(f.values).every(Number.isFinite))
    }
    for (const p of result.steps) if (p.formula) katex.renderToString(p.formula, { throwOnError: true })
    for (const [i, stage] of result.stages!.entries()) {
      const first = result.frames.find((f) => f.phase === i)!
      assert.equal(first.t, stage.start)
      if (i) assert.deepEqual(first.fem, stage.before!.fem)
    }
  }
})

test('文档内的完整 JSON · 读取示例独立核对 0.03 mm、6 MPa、−1 MN 和 15 J', () => {
  const text = readFileSync(new URL('../docs/fem.md', import.meta.url), 'utf8')
  const s = JSON.parse(text.split('```json')[1].split('```')[0])
  const v = last(s).values
  close(v['ux.1'], 0.00003)
  close(v['sxx.0'], 6e6)
  close(v['rx.0'], -1e6)
  close(v.energy, 15)
})

test('指定位移回零 · 支座未释放，轴向伸长为零时仍保留压应力与反力', () => {
  const { fem, at } = block([0.1, 0.02, 0.02], [3, 1, 1], [material])
  fem.constraints.push({ nodes: at(0, 0.1), axes: 'x', displacement: [0.0003, 0, 0] })
  fem.history = [
    { t: 0, factor: 0 },
    { t: 1, factor: 1 },
    { t: 2, factor: 0 },
  ]
  const result = solve(experiment(fem, ['sxx.0']))
  const end = result.frames.at(-1)!
  const alpha = (0.003 * material.young - material.yield!) / (material.young + material.hardening!)
  const stress = -material.young * alpha
  close(end.values['sxx.0'], stress)
  for (const i of at(0, 0.1)) close(end.fem!.displacements[i][0], 0)
  close(
    at(0, 0.1).reduce((net, i) => net + end.fem!.reactions[i][0], 0),
    stress * 0.02 * 0.02,
  )
  assert.match(result.steps.at(-1)!.text, /指定位移被约束为零.*支座反力/)
})
test('轴向拉伸 · 每帧各单元总应变和塑性应变的剪切分量严格为零，云图不会放大浮点噪声', () => {
  for (const i of [0, 1]) {
    const s = sample(i)
    s.targets = ['exy.0', 'pxy.0', 'exx.0', 'pxx.0']
    const r = solve(s)
    for (const f of r.frames) {
      assert.equal(f.values['exy.0'], 0)
      assert.equal(f.values['pxy.0'], 0)
      for (const cell of f.fem!.elements) {
        assert.deepEqual(cell.strain.slice(3), [0, 0, 0])
        assert.deepEqual(cell.plasticStrain.slice(3), [0, 0, 0])
      }
    }
    assert.ok(r.frames.some((f) => f.values['exx.0'] > 0))
    if (!i) close(r.frames.at(-1)!.values['pxx.0'], 0.004)
  }
})
test('分区独立阈值 · 同一帧的弱载区真实微小应变不被强载区掩盖', () => {
  const nodes: XYZ[] = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [2, 0, 0],
    [3, 0, 0],
    [2, 1, 0],
    [2, 0, 1],
  ]
  const model: FemModel = {
    nodes,
    elements: [
      { nodes: [0, 1, 2, 3], material: 'A' },
      { nodes: [4, 5, 6, 7], material: 'A' },
    ],
    materials: [{ id: 'A', young: 2e9, poisson: 0 }],
    constraints: nodes.map((_, i) => ({
      nodes: [i],
      axes: 'xyz',
      displacement: [i === 1 ? 0.01 : i === 5 ? 1e-15 : 0, 0, 0],
    })),
    history: [
      { t: 0, factor: 0 },
      { t: 1, factor: 1 },
    ],
  }
  const v = last(experiment(model, ['exx.0', 'exx.1', 'sxx.1'])).values
  close(v['exx.0'], 0.01)
  close(v['exx.1'], 1e-15, 1e-9, 1e-25)
  close(v['sxx.1'], 2e-6)
})
