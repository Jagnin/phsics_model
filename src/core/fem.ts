import { Vector3 as V } from 'three'
import type { Scene, Solution, Frame, Stage, XYZ } from './types'
import type { FemFrame, FemTensor } from './femTypes'
import { guard, metric, step, tex } from './modBase'
import { femMesh, type Mesh } from './femMesh'
import { dot } from './femLaw'
import { integrateFem, type Snapshot } from './femIntegrate'

type Readout = { label: string; symbol: string; unit: string; read?: (f: FemFrame) => number }
const quantities: Record<string, Readout> = {
  uMax: { label: '最大节点位移', symbol: 'uₘₐₓ', unit: 'm' },
  misesMax: { label: '最大等效应力', symbol: 'σₑ', unit: 'Pa' },
  plasticMax: { label: '最大累积塑性应变', symbol: 'αₘₐₓ', unit: '' },
  strainMax: { label: '最大应变张量范数', symbol: '‖ε‖', unit: '' },
  reactionMax: { label: '最大节点反力', symbol: 'Rₘₐₓ', unit: 'N' },
  energy: { label: '弹性储能', symbol: 'Uₑ', unit: 'J' },
  hardeningEnergy: { label: '硬化储能', symbol: 'Uₕ', unit: 'J' },
  plasticWork: { label: '塑性耗散', symbol: 'Dₚ', unit: 'J' },
  work: { label: '外力与支座做功', symbol: 'W', unit: 'J' },
  factor: { label: '加载倍率', symbol: 'λ', unit: '' },
  residual: { label: '自由节点残差范数', symbol: '‖r‖', unit: 'N' },
  volume: { label: '参考体积', symbol: 'V₀', unit: 'm³' },
  'at.yield': { label: '首次达到屈服面', symbol: 'tᵧ', unit: 's' },
}
const components = ['xx', 'yy', 'zz', 'xy', 'yz', 'zx']
function descriptor(key: string, s: Scene): Readout {
  if (Object.hasOwn(quantities, key)) return quantities[key]
  const match = /^([a-zA-Z]+)\.(0|[1-9]\d*)$/.exec(key)
  guard(match, '未知有限元指标 ' + key + '。可用 ux.0、sxx.0、misesMax 等。')
  const k = match[1],
    index = Number(match[2])
  if (/^[urf][xyz]$/.test(k)) {
    guard(index < s.fem!.nodes.length, '所选节点 ' + index + ' 不在网格中，编号从 0 开始。')
    const axis = 'xyz'.indexOf(k[1])
    const field = k[0] === 'u' ? 'displacements' : k[0] === 'r' ? 'reactions' : 'forces'
    return {
      label: '节点 ' + index + ' 的 ' + k[1] + (k[0] === 'u' ? ' 位移' : k[0] === 'r' ? ' 反力' : ' 外力'),
      symbol: k[0] + k[1],
      unit: k[0] === 'u' ? 'm' : 'N',
      read: (f) => f[field][index][axis],
    }
  }
  guard(index < s.fem!.elements.length, '所选单元 ' + index + ' 不在网格中，编号从 0 开始。')
  const label = '单元 ' + index + ' '
  if (k === 'mises')
    return { label: label + '等效应力', symbol: 'σₑ', unit: 'Pa', read: (f) => f.elements[index].mises }
  if (k === 'eqPlastic')
    return {
      label: label + '累积等效塑性应变',
      symbol: 'α',
      unit: '',
      read: (f) => f.elements[index].eqPlastic,
    }
  const j = components.indexOf(k.slice(1))
  guard(
    j >= 0 && 'sep'.includes(k[0]),
    '所求有限元分量 ' + key + ' 不受支持。应力、应变、塑性应变分别用 s、e、p 加分量名和编号。',
  )
  const field = k[0] === 's' ? 'stress' : k[0] === 'e' ? 'strain' : 'plasticStrain'
  return {
    label: label + k.slice(1) + (k[0] === 's' ? ' 应力' : k[0] === 'p' ? ' 塑性应变' : ' 应变'),
    symbol: (k[0] === 's' ? 'σ' : k[0] === 'e' ? 'ε' : 'εᵖ') + k.slice(1),
    unit: k[0] === 's' ? 'Pa' : '',
    read: (f) => f.elements[index][field][j],
  }
}
function setup(s: Scene) {
  const mesh = femMesh(s)
  const keys = Array.from(new Set([...(s.targets ?? []), ...Object.keys(quantities)]))
  const readings = keys.map((key) => ({ key, ...descriptor(key, s) }))
  return { mesh, readings }
}
export function validateFem(s: Scene): void {
  setup(s)
}

const norm = (p: XYZ) => Math.hypot(...p)
function tensor(a: Float64Array, zero: number): FemTensor {
  const c = (x: number) => (Math.abs(x) <= zero ? 0 : x)
  return [c(a[0]), c(a[1]), c(a[2]), c(a[3] * Math.SQRT1_2), c(a[4] * Math.SQRT1_2), c(a[5] * Math.SQRT1_2)]
}
type Cutoff = { stress: number; strain: number; plasticStrain: number }
function output(mesh: Mesh, state: Snapshot, cut: Cutoff[]): FemFrame {
  const triples = (value: (i: number) => number) =>
    Array.from({ length: mesh.weights.length }, (_, i): XYZ => [
      value(3 * i),
      value(3 * i + 1),
      value(3 * i + 2),
    ])
  const forces = triples((i) => mesh.forces[i] * state.factor)
  const reactions = triples((i) => (mesh.map[i] < 0 ? state.internal[i] - mesh.forces[i] * state.factor : 0))
  return {
    forces,
    reactions,
    displacements: triples((i) => state.u[i]),
    elements: state.points.map((p, i) => ({
      stress: tensor(p.stress, cut[i].stress),
      strain: tensor(p.strain, cut[i].strain),
      plasticStrain: tensor(p.ep, cut[i].plasticStrain),
      mises: p.mises < cut[i].stress ? 0 : p.mises,
      eqPlastic: p.alpha,
    })),
  }
}
/** Linearized equilibrium uses the original moment arms. Check it again
 * from the exact nodal loads and reactions exposed to the viewer. */
function balance(s: Scene, f: FemFrame, peakLoad: number) {
  const nodes = s.fem!.nodes,
    base = new V(...nodes[0])
  const force = new V(),
    moment = new V()
  let size = 0,
    sum = 0
  for (const [i, p] of nodes.entries()) {
    const arm = new V(...p).sub(base)
    const applied = new V(...f.forces[i]),
      support = new V(...f.reactions[i])
    size = Math.max(size, arm.length())
    sum += applied.length() + support.length()
    const net = applied.add(support)
    force.add(net)
    moment.add(arm.cross(net))
  }
  const scale = Math.max(sum, peakLoad, 1e-30)
  const error = Math.max(force.length(), moment.length() / size) / scale
  guard(error <= 1e-6, '节点载荷与反力的合力、合力矩未通过平衡校验。')
  return error
}
function center(s: Scene, m: Mesh, frame: FemFrame) {
  const c: XYZ = [0, 0, 0]
  s.fem!.nodes.forEach((p, i) => {
    for (let k = 0; k < 3; k++) c[k] += (m.weights[i] * (p[k] + frame.displacements[i][k])) / m.volume
  })
  return {
    id: s.bodies[0].id,
    x: c[0],
    y: c[1],
    z: c[2],
    vx: 0,
    vy: 0,
    vz: 0,
    ax: 0,
    ay: 0,
    az: 0,
    forces: [],
  }
}
function phases(s: Scene, frames: Frame[]): Stage[] {
  const h = s.fem!.history
  return h.slice(1).map((q, i) => {
    const p = h[i]
    const label =
      p.factor === q.factor
        ? '保持载荷'
        : p.factor * q.factor < 0
          ? '反向加载'
          : Math.abs(q.factor) > Math.abs(p.factor)
            ? '逐步加载'
            : '逐步卸载'
    const first = frames.find((f) => f.t === p.t)!
    return {
      scene: s,
      start: p.t,
      end: q.t,
      label,
      slack: [],
      kind: i === 0 ? 'initial' : 'rule',
      before: i ? { ...first, phase: i - 1 } : undefined,
      detail: '加载倍率从 ' + p.factor + ' 到 ' + q.factor + '，同步作用于节点力、面力与指定位移。',
    }
  })
}
const fmt = (x: number) => Number(x.toPrecision(5)).toString()

export function solveFem(s: Scene): Solution {
  const { mesh, readings } = setup(s)
  const m = s.fem!
  const { series, onset, accepted, iterations, peakLoad, peakResidual, energyError, stepError } =
    integrateFem(mesh, m)
  if (s.targets?.includes('at.yield'))
    guard(onset !== undefined, '给定历程没有达到初始屈服面，无法求出首次屈服时刻。请改选应力或位移读数。')
  let equilibriumError = 0
  // Set each display threshold relative to that element's own history.
  // An unrelated material or a much larger elastic strain must not erase
  // a small plastic strain. Solver state and equilibrium checks stay raw.
  const cut = mesh.cells.map(() => ({ stress: 0, strain: 0, plasticStrain: 0 }))
  const noise = (v: Float64Array) => 1e-12 * Math.sqrt(dot(v, v))
  for (const f of series)
    for (const [i, p] of f.state.points.entries()) {
      const limit = cut[i]
      limit.stress = Math.max(limit.stress, noise(p.stress))
      limit.strain = Math.max(limit.strain, noise(p.strain))
      limit.plasticStrain = Math.max(limit.plasticStrain, noise(p.ep))
    }
  const frames = series.map(({ t, phase, state }): Frame => {
    const fem = output(mesh, state, cut)
    equilibriumError = Math.max(equilibriumError, balance(s, fem, peakLoad))
    const values: Record<string, number> = {
      t,
      factor: state.factor,
      volume: mesh.volume,
      uMax: Math.max(...fem.displacements.map(norm)),
      misesMax: Math.max(...fem.elements.map((p) => p.mises)),
      plasticMax: Math.max(...fem.elements.map((p) => p.eqPlastic)),
      strainMax: state.maxStrain,
      reactionMax: Math.max(...fem.reactions.map(norm)),
      energy: state.energy,
      hardeningEnergy: state.hardeningEnergy,
      plasticWork: state.plasticWork,
      work: state.work,
      residual: state.residual,
    }
    for (const q of readings) if (q.read) values[q.key] = q.read(fem)
    guard(Object.values(values).every(Number.isFinite), '有限元计算超出可表示范围，请核对量纲。')
    return { t, phase, values, fem, bodies: [center(s, mesh, fem)] }
  })
  const end = frames.at(-1)!.values
  const metrics = readings.flatMap(({ key, label, symbol, unit }) => {
    const value = key === 'at.yield' ? onset : end[key]
    return value === undefined ? [] : [metric(key, label, symbol, unit, value)]
  })
  const peak = frames.reduce((a, b) => (a.values.misesMax > b.values.misesMax ? a : b))
  const plastic = m.materials.some((b) => b.yield !== undefined)
  const maxLoad = frames.reduce((a, b) => (Math.abs(a.values.factor) > Math.abs(b.values.factor) ? a : b))
  const steps = [
    step(
      '用节点描述形变',
      '把试件划分为 ' +
        mesh.cells.length +
        ' 个四面体，' +
        m.nodes.length +
        ' 个节点中共有 ' +
        mesh.free.length +
        ' 个自由位移分量。每个单元内位移线性变化，应变为常量。',
      tex`V_e=\tfrac16|\det[\mathbf x_1-\mathbf x_0,\mathbf x_2-\mathbf x_0,\mathbf x_3-\mathbf x_0]|,\quad\boldsymbol\varepsilon_e=B_e\mathbf u_e`,
      0,
    ),
    step(
      '把外载荷分配给节点',
      '约束指定方向的位移，其他方向由力的平衡决定。' +
        (m.tractions?.length
          ? '每个三角面的均布面力按面积换算后，由三个节点等分。'
          : '各节点施加指定载荷。') +
        '最大加载倍率的绝对值为 ' +
        fmt(Math.abs(maxLoad.values.factor)) +
        '。',
      tex`\mathbf f_\mathrm{int}=\sum_e V_e B_e^\mathsf{T}\boldsymbol\sigma_e=\mathbf f_\mathrm{ext}+\mathbf R`,
      maxLoad.t,
    ),
    step(
      '比较拉伸、剪切与等效应力',
      '体积变化和形状变化分别由体积模量 K、剪切模量 G 决定。去掉各方向相同的平均应力，剩下的偏应力决定等效应力。历程中单元最大等效应力为 ' +
        fmt(peak.values.misesMax) +
        ' Pa。',
      tex`G=\frac E{2(1+\nu)},\quad K=\frac E{3(1-2\nu)},\quad q=\sqrt{\tfrac32\,\mathbf s:\mathbf s}`,
      peak.t,
    ),
  ]
  if (plastic)
    steps.push(
      step(
        '检验屈服与塑性累积',
        onset === undefined
          ? '试算应力一直在屈服面以内，当前历程只产生弹性形变。'
          : '首次到达屈服面的时刻为 ' +
              fmt(onset) +
              ' s。随后若试算等效应力超过当前屈服应力，按径向返回更新塑性应变与硬化量。卸载时保留已经累积的塑性应变。',
        tex`\Delta\alpha=\frac{\langle q_\mathrm{tr}-(\sigma_{y0}+H\alpha)\rangle_+}{3G+H},\quad \Delta\boldsymbol\varepsilon^p=\frac{3\Delta\alpha}{2q_\mathrm{tr}}\mathbf s_\mathrm{tr}`,
        onset ?? peak.t,
      ),
    )
  steps.push(
    step(
      '核对末态和外力功',
      '末态最大节点位移为 ' +
        fmt(end.uMax) +
        ' m。外力与支座做功 ' +
        fmt(end.work) +
        ' J，分别计入弹性储能、等向硬化储能及不可逆塑性耗散。' +
        (end.factor !== 0
          ? ''
          : mesh.fixed.some((v) => v !== 0)
            ? '倍率归零后，指定位移被约束为零。若已发生塑性变形，试件可能仍有残余应力和支座反力。'
            : end.plasticMax > 0
              ? '施加的外力已归零，节点位移反映现有约束下的残余变形。'
              : ''),
      tex`W\approx U_e+U_h+D_p,\quad U_h=\sum_e\tfrac12 V_e H_e\alpha_e^2,\quad D_p=\sum_e V_e\sigma_{y0,e}\alpha_e`,
      s.duration,
    ),
  )
  return {
    frames,
    metrics,
    steps,
    stages: phases(s, frames),
    checks: [
      {
        label: '网格与约束',
        detail:
          mesh.cells.length +
          ' 个四面体，参考体积 ' +
          fmt(mesh.volume) +
          ' m³。已核对单元体积、重叠、外载面和自由刚度矩阵。',
      },
      {
        label: '节点平衡',
        detail:
          '最大自由节点力残差范数 ' +
          fmt(peakResidual) +
          ' N，合力与合力矩的最大归一化偏差 ' +
          fmt(equilibriumError) +
          '。共接受 ' +
          accepted +
          ' 个增量，执行 ' +
          iterations +
          ' 次非线性校正。',
      },
      {
        label: '功与能量',
        detail:
          '能量不平衡量相对历程峰值为 ' +
          fmt(energyError) +
          '。' +
          (end.plasticMax > 0 ? '塑性增量步长加密前后的最大相对差为 ' + fmt(stepError) + '。' : ''),
      },
    ],
    notes: [
      '小变形准静态模型。时间用于描述指定的加载历程，忽略惯性、自重、接触和断裂。',
      '四节点四面体给出分片常应力近似。粗网格弯曲可能偏硬，集中力附近的峰值受网格尺寸影响。',
      '第一个节点和单元的编号均为 0。张量剪应变是工程剪应变的一半。',
    ],
  }
}
