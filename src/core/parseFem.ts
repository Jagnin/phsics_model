import type { Scene, XYZ } from './types'
import type { FemMaterial, FemModel } from './femTypes'
import { block } from './femExamples'
import { guard } from './modBase'

const dim: Record<string, number> = { mm: 0.001, cm: 0.01, m: 1, 毫米: 0.001, 厘米: 0.01, 米: 1 }
const stress: Record<string, number> = { Pa: 1, kPa: 1e3, MPa: 1e6, GPa: 1e9, 帕: 1, 兆帕: 1e6, 吉帕: 1e9 }
const force: Record<string, number> = { N: 1, kN: 1e3, 牛: 1, 千牛: 1e3 }
const faces: Record<string, [number, 0 | 1]> = {
  左端: [0, 0],
  左面: [0, 0],
  右端: [0, 1],
  右面: [0, 1],
  底面: [1, 0],
  顶面: [1, 1],
  顶部: [1, 1],
  下表面: [1, 0],
  上表面: [1, 1],
  前面: [2, 0],
  后面: [2, 1],
}
const scalar = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?`
function measured(value: string, units: Record<string, number>, desc: string) {
  const m = value.match(new RegExp('^(' + scalar + ')(.+)$'))
  guard(m && Object.hasOwn(units, m[2]), '请核对' + desc + '的数值和单位。')
  const x = Number(m[1]) * units[m[2]]
  guard(Number.isFinite(x), desc + '超出范围。')
  return x
}
function dimensions(text: string): XYZ {
  const parts = text.split(/[×*xX]/)
  guard(parts.length === 3, '请按 X、Y、Z 顺序填写三个边长，例如尺寸100×20×20mm。')
  const unit = parts[2].match(/(mm|cm|m|毫米|厘米|米)$/)?.[1]
  const common = unit && parts.slice(0, 2).every((s) => /^[.\d]+$/.test(s))
  const dims = parts.map((v) => measured(common && /^[.\d]+$/.test(v) ? v + unit : v, dim, '边长')) as XYZ
  guard(
    dims.every((x) => x >= 1e-7 && x <= 1e5),
    '各边长必须为正，且应在网格允许尺度内。',
  )
  return dims
}
function grid(text: string): XYZ {
  guard(/^\d+[×*xX]\d+[×*xX]\d+$/.test(text), '网格请按三个方向填写正整数分段数。')
  const n = text.split(/[×*xX]/).map(Number) as XYZ
  guard(
    n.every((i) => i > 0) && n.reduce((a, b) => a * b, 6) <= 384 && n.reduce((a, b) => a * (b + 1), 1) <= 128,
    '网格须为正整数划分，且最多 128 节点、384 个四面体。',
  )
  return n
}
function time(value: string) {
  return measured(value, { s: 1, 秒: 1, ms: 0.001, 毫秒: 0.001 }, '时间')
}
type Point = FemModel['history'][number]
function history(clauses: string[]): Point[] {
  if (clauses.length === 1 && /^(加载)?历程/.test(clauses[0])) {
    const points = clauses[0]
      .replace(/^(加载)?历程[:=为]?/, '')
      .split(/→|->/)
      .map((p) => {
        const [t, x, ...extra] = p.split(':')
        guard(
          !extra.length && new RegExp('^' + scalar + '$').test(x ?? ''),
          '历程请写“0s:0→2s:1→4s:0”，每项为时刻与倍率。',
        )
        return { t: time(t), factor: Number(x) }
      })
    guard(
      points.length >= 2 &&
        points[0].t === 0 &&
        points[0].factor === 0 &&
        points.every((p, i) => !i || p.t > points[i - 1].t),
      '加载历程须从 0s:0 开始，时间严格递增。',
    )
    return points
  }
  const points: Point[] = [{ t: 0, factor: 0 }]
  for (const item of clauses) {
    const step = item.replace(/^(再|随后|然后)?(用|在)?/, '')
    const move = step.match(
      /^(.+?(?:ms|s|毫秒|秒))(?:内)?(?:从零)?(?:线性|均匀|匀速)?(加载|完全卸载|卸载至零|卸载到零)$/,
    )
    const hold = step.match(/^(?:保持|保载)(.+)$/)
    guard(move || hold, '无法识别加载阶段，请说明加载、保载、完全卸载各自的时间。')
    const prev = points.at(-1)!,
      dt = time((move ?? hold)![1])
    guard(dt > 0, '各阶段时长应为正。')
    const next = hold ? prev.factor : move![2] === '加载' ? 1 : 0
    guard(
      (hold && prev.factor === 1) || (!hold && next !== prev.factor),
      '请按从零加载、保持或完全卸载的顺序给时间。',
    )
    points.push({ t: prev.t + dt, factor: next })
  }
  guard(points.length > 1, '请给出加载时间，例如“2s内线性加载”。')
  return points
}
function faceOf(label: string): [number, 0 | 1] {
  const id = label.replace(/端面$/, '端')
  if (Object.hasOwn(faces, id)) return faces[id]
  const m = id.match(/^([XYZxyz])(零|0|正|最大)面$/)
  guard(m, '请明确载荷或约束位置，如“右端”“底面”“X零面”。')
  return ['xyz'.indexOf(m[1].toLowerCase()), /零|0/.test(m[2]) ? 0 : 1]
}
function component(s: string) {
  const directed: Record<string, string> = { 向上: '+Y', 向下: '-Y', 向左: '-X', 向右: '+X' }
  const axis = directed[s] ?? s.replace(/^沿/, '')
  guard(/^[+-][xyzXYZ]$/.test(axis), '请注明载荷方向，例如沿+X或沿-Y。')
  return { index: 'xyz'.indexOf(axis[1].toLowerCase()), sign: axis[0] === '-' ? -1 : 1 }
}

const fields: Record<string, string> = {
  最大节点位移: 'uMax',
  最大等效应力: 'misesMax',
  最大累积塑性应变: 'plasticMax',
  最大累积等效塑性应变: 'plasticMax',
  最大应变张量范数: 'strainMax',
  最大节点反力: 'reactionMax',
  弹性储能: 'energy',
  弹性势能: 'energy',
  硬化储能: 'hardeningEnergy',
  塑性耗散: 'plasticWork',
  外力功: 'work',
  加载倍率: 'factor',
  体积: 'volume',
  参考体积: 'volume',
  首次屈服时刻: 'at.yield',
}
function target(label: string, tip: number) {
  const q = label.replace(/^(?:末态|最终)的?/, '')
  if (Object.hasOwn(fields, q)) return fields[q]
  if (/^(?:残余)?伸长(?:量)?$/.test(q)) return 'ux.' + tip
  const node = q.match(/^(顶角|末角点|节点\d+|结点\d+)的?([xyzXYZ])(?:向|方向)?(位移|外力|反力)$/)
  if (node)
    return (
      ({ 位移: 'u', 外力: 'f', 反力: 'r' } as Record<string, string>)[node[3]] +
      node[2].toLowerCase() +
      '.' +
      (node[1].match(/\d+/)?.[0] ?? tip)
    )
  const stress = q.match(/^单元(\d+)的?([XYZxyz]{2})(应力|应变|塑性应变)$/)
  if (stress) {
    const key = stress[2].toLowerCase()
    return (
      ({ 应力: 's', 应变: 'e', 塑性应变: 'p' } as Record<string, string>)[stress[3]] +
      (['yx', 'zy', 'xz'].includes(key) ? key[1] + key[0] : key) +
      '.' +
      stress[1]
    )
  }
  const elem = q.match(/^单元(\d+)的?(等效应力|累积等效塑性应变)$/)
  if (elem) return (elem[2] === '等效应力' ? 'mises.' : 'eqPlastic.') + elem[1]
  throw Error('尚不能确定所求量“' + q + '”。请指定节点和方向、单元和分量，或选择末态最大等效应力等读数。')
}

// Before solving check whether the stated supports remove every rigid
// translation and rotation. Unit-box coordinates give the same rank for
// these axis-aligned, whole-face zero-displacement constraints.
function supported(m: FemModel, size: XYZ) {
  const seen = new Set<string>()
  const basis: number[][] = []
  for (const b of m.constraints)
    for (const i of b.nodes)
      for (const axis of b.axes) {
        const tag = axis + i
        guard(!seen.has(tag), '节点 ' + i + ' 的 ' + axis + ' 方向存在重复约束。')
        seen.add(tag)
        if (basis.length === 6) continue
        const [x, y, z] = m.nodes[i].map((v, j) => v / size[j])
        const row =
          axis === 'x' ? [1, 0, 0, 0, z, -y] : axis === 'y' ? [0, 1, 0, -z, 0, x] : [0, 0, 1, y, -x, 0]
        for (const unit of basis) {
          const dot = row.reduce((a, c, k) => a + c * unit[k], 0)
          for (let j = 0; j < 6; j++) row[j] -= dot * unit[j]
        }
        const norm = Math.hypot(...row)
        if (norm > 1e-9) basis.push(row.map((v) => v / norm))
      }
  guard(basis.length === 6, '边界约束不足，试件仍可整体平移或转动。请补充各面的约束方向。')
}

// A finite-element request must opt in explicitly. Consume each clause once,
// construct the mesh only after bounding its size, and never use block()'s
// demo constraints/history unless the text actually requests them.
export function parseFem(text: string): Scene | null {
  const input = text.normalize('NFKC').replace(/\s+/g, '').replace(/[−–]/g, '-')
  if (!/有限元|^FEM[:，,。]/i.test(input)) return null
  guard(input.length <= 4000, '有限元题文字上限为 4000 字。')
  const [head, ask, ...more] = input
    .replace(/^(?:用|请用|采用)?(?:有限元(?:法|分析|模拟|求解|计算|模型)?|FEM)[:，,。]?/i, '')
    .split(/求|计算|试确定/)
  guard(!more.length && ask, '有限元题请用“求…”注明待求量。')
  const clauses = head.split(/[;。,]/).filter(Boolean)
  let size: XYZ | undefined, n: XYZ | undefined
  const material: Partial<FemMaterial> = { id: '材料' }
  const boundary: string[] = [],
    loads: string[] = [],
    stages: string[] = []
  let perfect = false
  for (const v of clauses) {
    const shape = v.match(
      /^(?:均匀)?(?:长方体|矩形试件|试件|钢棒|矩形梁)?(?:尺寸|边长|长宽高|长高宽)(?:为|=|:)?(.+)$/,
    )
    if (shape) {
      guard(!size, '尺寸条件重复。')
      size = dimensions(shape[1])
      if (v.includes('长宽高')) size = [size[0], size[2], size[1]]
      continue
    }
    const mesh = v.match(/^(?:四面体)?网格(?:划分)?(?:为|=|:)?(.+)$/)
    if (mesh) {
      guard(!n, '网格条件重复。')
      n = grid(mesh[1])
      continue
    }
    const mat = v.match(
      /^(弹性模量|杨氏模量|E|泊松比|ν|初始屈服应力|屈服应力|等向硬化模量|硬化模量|H)(?:为|=|:)?(.+)$/,
    )
    if (mat) {
      const key = /泊松|ν/.test(mat[1])
        ? 'poisson'
        : /屈服/.test(mat[1])
          ? 'yield'
          : /硬化|H/.test(mat[1])
            ? 'hardening'
            : 'young'
      guard(material[key] === undefined, '重复给出材料条件“' + mat[1] + '”。')
      if (key === 'poisson') {
        guard(new RegExp('^' + scalar + '$').test(mat[2]), '泊松比应为无量纲数。')
        material[key] = Number(mat[2])
      } else material[key] = measured(mat[2], stress, mat[1] + '（Pa、MPa 或 GPa）')
      continue
    }
    if (v === '理想弹塑性' && !perfect) {
      perfect = true
      continue
    }
    if (/加载|保持|保载|卸载|历程/.test(v)) stages.push(v)
    else if (/固支|固定|约束|限制|对称边界/.test(v)) boundary.push(v)
    else if (/均布|集中力/.test(v)) loads.push(v)
    else throw Error('未识别有限元条件“' + v + '”。请逐项写明尺寸、网格、材料、约束、载荷及时间。')
  }
  guard(size && n, '请注明试件尺寸和网格，如“长方体尺寸100×20×20mm，网格4×1×1”。')
  guard(material.young !== undefined && material.poisson !== undefined, '材料须给出弹性模量和泊松比。')
  guard(
    material.young >= 1 && material.young <= 1e14 && material.poisson >= -0.95 && material.poisson <= 0.49,
    '请核对弹性模量与泊松比，泊松比应在 −0.95 至 0.49 之间。',
  )
  if (perfect) {
    guard(material.hardening === undefined, '理想弹塑性不能重复指定硬化模量。')
    material.hardening = 0
  }
  guard(
    (material.yield === undefined) === (material.hardening === undefined),
    '弹塑性材料须同时给出初始屈服应力和等向硬化模量，或明确理想弹塑性。',
  )
  if (material.yield !== undefined)
    guard(material.yield > 0 && material.hardening! >= 0, '屈服应力须为正且硬化模量不能为负。')
  guard(boundary.length, '请指定边界条件，例如“左端固支”或“三个坐标零面约束法向位移”。')
  guard(loads.length, '请给出受力位置、方向、载荷及单位，并说明均布或集中。')
  const { fem, at, endFaces, tip } = block(size, n, [material as FemMaterial])
  fem.constraints = []
  fem.history = history(stages)
  const sym = '三个坐标零面约束法向位移'
  for (const item of boundary) {
    if (item === sym || item === '三个零面对称边界') {
      for (let k = 0; k < 3; k++) fem.constraints.push({ nodes: at(k), axes: 'xyz'[k] })
      continue
    }
    const m = item.match(/^(.+?)(?:固支|固定|(?:约束|限制)([xyzXYZ]{1,3}|法向)位移)$/)
    guard(m, '约束应明确定位，例如“左端固支”“底面限制Y位移”。')
    if (/^(?:全部|所有)(?:节点|结点)$/.test(m[1])) {
      guard(m[2] && m[2] !== '法向', '全部节点约束须写明坐标方向。')
      fem.constraints.push({ nodes: fem.nodes.map((_, i) => i), axes: m[2].toLowerCase() })
    } else {
      const [k, side] = faceOf(m[1])
      fem.constraints.push({
        nodes: at(k, size[k] * side),
        axes: m[2] === '法向' ? 'xyz'[k] : (m[2]?.toLowerCase() ?? 'xyz'),
      })
    }
  }
  supported(fem, size)
  const directions = new Set<string>()
  for (const item of loads) {
    const m = item.match(
      /^(.+?)(沿[+-][xyzXYZ]|向上|向下|向左|向右)(均布|集中力)(拉力|压力|剪力|合力|载荷|拉应力|压应力|剪应力|面力)?(?:为|=|:)?(.+)$/,
    )
    guard(m, '载荷须给出作用位置与正负方向，例如“右端沿+X均布拉力40kN”。')
    const { index, sign } = component(m[2])
    const node = m[3] === '集中力'
    const kind = m[4] ?? ''
    const pa = /应力|面力/.test(kind)
    const amount = measured(m[5], pa ? stress : force, pa ? '面力（Pa）' : '力（N 或 kN）')
    guard(amount > 0, '载荷大小须为正，符号请写在方向中。')
    const vec: XYZ = [0, 0, 0]
    if (node) {
      guard(!kind && /^(顶角|末角点|节点\d+|结点\d+)$/.test(m[1]), '集中力请指定节点编号或顶角。')
      vec[index] = sign * amount
      const id = Number(m[1].match(/\d+/)?.[0] ?? tip)
      guard(id < fem.nodes.length, '集中力节点编号超出网格范围。')
      const key = 'point' + id + ':' + index
      guard(!directions.has(key), '同一节点同一方向的载荷重复，请先合并。')
      directions.add(key)
      ;(fem.loads ??= []).push({ nodes: [id], force: vec })
    } else {
      const [axis, side] = faceOf(m[1])
      const key = 'face' + axis + side + index
      guard(!directions.has(key), '同一面同一方向的载荷重复，请先合并。')
      directions.add(key)
      if (/拉|压/.test(kind))
        guard(
          index === axis && sign === (side ? 1 : -1) * (kind.startsWith('拉') ? 1 : -1),
          '载荷方向与端面法向的拉压描述矛盾。',
        )
      if (kind.startsWith('剪')) guard(index !== axis, '剪切载荷须沿面内切向。')
      vec[index] = (sign * amount) / (pa ? 1 : size[(axis + 1) % 3] * size[(axis + 2) % 3])
      ;(fem.tractions ??= []).push({ faces: endFaces(axis, side), traction: vec })
    }
  }
  const targets = [
    ...new Set(
      ask
        .replace(/[。?]+$/, '')
        .split(/[、和及,与]/)
        .map((key) => target(key, tip)),
    ),
  ]
  if (/残余/.test(ask)) guard(fem.history.at(-1)!.factor === 0, '残余量须在完全卸载后读取。')
  if (/伸长/.test(ask))
    guard(
      boundary.length === 1 &&
        (boundary[0] === sym || boundary[0] === '三个零面对称边界') &&
        loads.length === 1 &&
        fem.tractions?.[0].traction[0] !== 0 &&
        /^右端|^右面|^[Xx](?:正|最大)面/.test(loads[0]),
      '伸长量仅用于三零面对称、右端沿 X 均布加载的试件，其余请指定节点位移。',
    )
  if (/屈服|塑性|硬化/.test(ask))
    guard(material.yield !== undefined, '查询塑性或屈服需提供材料屈服和硬化条件。')
  for (const target of targets) {
    const m = target.match(/^([a-zA-Z]+)\.(\d+)$/)
    if (m)
      guard(
        Number(m[2]) < (/^[urf]/.test(m[1]) ? fem.nodes.length : fem.elements.length),
        '所求节点或单元编号超出网格，编号从 0 开始。',
      )
  }
  return {
    domain: 'fem',
    title: '长方体试件的加载与变形',
    question: text,
    bodies: [{ id: '试件' }],
    fem,
    duration: fem.history.at(-1)!.t,
    targets,
  }
}
