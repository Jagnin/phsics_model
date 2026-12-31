import { Vector3 as V } from 'three'
import type { Scene, XYZ } from './types'
import { checkFields, guard } from './modBase'
import type { FemMaterial } from './femTypes'

export type Cell = {
  dofs: number[]
  /** 12 displacement DOFs × 6 Mandel components, stored by DOF. */
  B: Float64Array
  gradients: V[]
  material: FemMaterial
  volume: number
  shear: number
  bulk: number
}
export type Mesh = {
  cells: Cell[]
  forces: Float64Array
  fixed: Float64Array
  map: Int32Array
  free: number[]
  volume: number
  weights: Float64Array
  length: number
}

function fields(v: unknown, allowed: string, label: string) {
  guard(v && typeof v === 'object' && !Array.isArray(v), label + '应为对象。')
  const keys = allowed.split(' ')
  for (const key of Object.keys(v)) guard(keys.includes(key), label + '存在未识别字段 ' + key + '。')
}
function range(v: unknown, min: number, max: number, label: string) {
  guard(
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max,
    label + '应在 ' + min + ' 至 ' + max + ' 之间。',
  )
}
function list(v: unknown, min: number, max: number, label: string) {
  guard(
    Array.isArray(v) && v.length >= min && v.length <= max,
    label + '需要 ' + (min === max ? min : min + ' 至 ' + max) + ' 项。',
  )
}
function vector(v: XYZ, label: string, max = 1e12) {
  list(v, 3, 3, label)
  for (const x of v) range(x, -max, max, label)
}
const faceKey = (indices: number[]) =>
  indices
    .slice()
    .sort((a, b) => a - b)
    .join(',')
const faceArea = (p: V, q: V, r: V) => q.clone().sub(p).cross(r.clone().sub(p)).length() / 2
function tetra(points: V[], ids: number[], material: FemMaterial, index: number) {
  const [p, q, r, s] = points
  const a = q.clone().sub(p),
    b = r.clone().sub(p),
    c = s.clone().sub(p)
  const edges = [a, b, c, q.clone().sub(r), q.clone().sub(s), r.clone().sub(s)]
  const size = Math.max(...edges.map((e) => e.length()))
  const det = a.dot(b.clone().cross(c))
  guard(
    Math.abs(det) > 1e-7 * size ** 3 && size >= 1e-8,
    '单元 ' + index + ' 体积过小、过扁或四点共面，无法可靠求解。',
  )
  const gradients = [new V(), b.clone().cross(c), c.clone().cross(a), a.clone().cross(b)]
  for (let k = 1; k <= 3; k++) {
    gradients[k].divideScalar(det)
    gradients[0].sub(gradients[k])
  }
  const B = new Float64Array(72)
  for (let i = 0; i < 4; i++) {
    const { x, y, z } = gradients[i],
      k = 18 * i,
      h = Math.SQRT1_2
    B[k] = x
    B[k + 3] = h * y
    B[k + 5] = h * z
    B[k + 7] = y
    B[k + 9] = h * x
    B[k + 10] = h * z
    B[k + 14] = z
    B[k + 16] = h * y
    B[k + 17] = h * x
  }
  const dofs = ids.flatMap((i) => [3 * i, 3 * i + 1, 3 * i + 2])
  const shear = material.young / (2 * (1 + material.poisson)),
    bulk = material.young / (3 * (1 - 2 * material.poisson))
  const cell: Cell = { B, gradients, dofs, material, volume: Math.abs(det) / 6, shear, bulk }
  return { points, cell, edges, size, lo: p.clone().min(q).min(r).min(s), hi: p.clone().max(q).max(r).max(s) }
}
type Geometry = ReturnType<typeof tetra>
/** Signed separating axes of two T4s. Face/edge/point contact is permitted,
 * positive common volume would incorrectly count elastic energy twice. */
function overlapping(a: Geometry, b: Geometry) {
  const tol = Math.max(a.size, b.size) * 1e-10
  for (const k of ['x', 'y', 'z'] as const)
    if (a.hi[k] <= b.lo[k] + tol || b.hi[k] <= a.lo[k] + tol) return false
  const separates = (n: V) => {
    const norm = n.length()
    if (norm === 0) return false
    let minA = Infinity,
      minB = Infinity,
      maxA = -Infinity,
      maxB = -Infinity
    for (let k = 0; k < 4; k++) {
      const u = n.dot(a.points[k]),
        v = n.dot(b.points[k])
      minA = Math.min(minA, u)
      maxA = Math.max(maxA, u)
      minB = Math.min(minB, v)
      maxB = Math.max(maxB, v)
    }
    return maxA <= minB + tol * norm || maxB <= minA + tol * norm
  }
  if (a.cell.gradients.some(separates) || b.cell.gradients.some(separates)) return false
  const normal = new V()
  for (const x of a.edges) for (const y of b.edges) if (separates(normal.crossVectors(x, y))) return false
  return true
}

export function femMesh(s: Scene): Mesh {
  checkFields(s, ['fem', 'duration'], [], 1)
  range(s.duration, 1e-6, 1e7, '加载总时长（s）')
  const m = s.fem!
  fields(m, 'nodes elements materials constraints loads tractions history steps', '有限元模型 fem')
  list(m.nodes, 4, 128, '节点 nodes')
  list(m.elements, 1, 384, '四面体 elements')
  list(m.materials, 1, 16, '材料 materials')
  list(m.constraints, 1, 384, '位移约束 constraints')
  if (m.loads !== undefined) list(m.loads, 0, 384, '节点载荷 loads')
  if (m.tractions !== undefined) list(m.tractions, 0, 96, '面载荷 tractions')
  list(m.history, 2, 24, '加载历程 history')
  if (m.steps !== undefined) {
    range(m.steps, 2, 180, '时程步数 steps')
    guard(Number.isInteger(m.steps), 'steps 需要整数。')
  }
  let last = -Infinity
  for (const h of m.history) {
    fields(h, 't factor', '加载点')
    range(h.t, 0, s.duration!, '加载时刻 t')
    range(h.factor, -1e6, 1e6, '加载倍率 factor')
    guard(h.t - last > 1e-10 * s.duration!, '加载时刻应严格递增且间隔可分辨。')
    last = h.t
  }
  guard(
    m.history[0].t === 0 && m.history[0].factor === 0 && last === s.duration,
    '时程请从 t=0、factor=0 开始，并在总时长 duration 结束。',
  )
  guard(
    m.history.some((h) => h.factor !== 0),
    '请设置至少一个非零加载倍率。',
  )
  const materials = new Map<string, FemMaterial>()
  for (const mat of m.materials) {
    fields(mat, 'id young poisson yield hardening', '材料')
    guard(
      typeof mat.id === 'string' && mat.id.trim() && mat.id.length <= 60 && !materials.has(mat.id),
      '材料需要唯一的非空编号。',
    )
    range(mat.young, 1, 1e14, '弹性模量 young（Pa）')
    range(mat.poisson, -0.95, 0.49, '泊松比 poisson')
    if (mat.yield !== undefined) range(mat.yield, 1e-6, 1e14, '初始屈服应力 yield（Pa）')
    if (mat.hardening !== undefined) {
      guard(mat.yield !== undefined, '设置硬化模量前须给出屈服应力 yield。')
      range(mat.hardening, 0, 1e14, '硬化模量 hardening（Pa）')
    }
    materials.set(mat.id, mat)
  }
  const positions: V[] = [],
    used = new Set<string>()
  const n = m.nodes.length
  for (const p of m.nodes) {
    vector(p, '节点坐标（m）', 1e5)
    guard(!used.has(p.join(',')), '节点坐标重复，黏结面请共用节点编号。')
    used.add(p.join(','))
    positions.push(new V(...p))
  }
  function indices(ids: number[], count = 0) {
    list(ids, count || 1, count || n, '节点编号')
    guard(new Set(ids).size === ids.length, '同一组内不能重复填写节点编号。')
    for (const id of ids)
      guard(Number.isInteger(id) && id >= 0 && id < n, '节点编号应是 0 至 ' + (n - 1) + ' 之间的整数。')
  }
  const faces = new Map<string, number>(),
    seen = new Set<string>()
  const weights = new Float64Array(n)
  const parts: Geometry[] = []
  let volume = 0,
    length = 0
  for (const [j, e] of m.elements.entries()) {
    fields(e, 'nodes material', '四面体')
    indices(e.nodes, 4)
    const mat = materials.get(e.material)
    guard(mat, '单元 ' + j + ' 缺少相应材料。')
    const key = faceKey(e.nodes)
    guard(!seen.has(key), '不能将同一个四面体重复计入网格。')
    seen.add(key)
    const g = tetra(
      e.nodes.map((i) => positions[i]),
      e.nodes,
      mat,
      j,
    )
    for (const [k, b] of parts.entries())
      guard(!overlapping(g, b), '四面体 ' + k + ' 与 ' + j + ' 的内部重叠。')
    for (const id of e.nodes) {
      const k = faceKey(e.nodes.filter((i) => i !== id))
      const count = 1 + (faces.get(k) ?? 0)
      guard(count <= 2, '一个面不能同时被三个单元共用。')
      faces.set(k, count)
      weights[id] += g.cell.volume / 4
    }
    length = Math.max(length, g.size)
    volume += g.cell.volume
    parts.push(g)
  }
  guard(
    weights.every((w) => w > 0),
    '存在未被四面体使用的节点。',
  )
  // A node in the middle of another cell's face/edge needs a hanging-node
  // constraint. It cannot silently be treated as a bonded interface.
  const relative = new V()
  for (const g of parts)
    for (const point of positions) {
      if (g.points.includes(point)) continue
      const tol = 1e-10 * g.size
      if (
        point.x < g.lo.x - tol ||
        point.x > g.hi.x + tol ||
        point.y < g.lo.y - tol ||
        point.y > g.hi.y + tol ||
        point.z < g.lo.z - tol ||
        point.z > g.hi.z + tol
      )
        continue
      relative.subVectors(point, g.points[0])
      const inCell = g.cell.gradients.every((r, k) => r.dot(relative) + (k === 0 ? 1 : 0) >= -1e-10)
      guard(!inCell, '网格存在悬挂节点。相邻四面体须共用界面节点，并将两侧划分为一致的三角面。')
    }
  const map = new Int32Array(3 * n)
  const fixed = new Float64Array(3 * n),
    forces = new Float64Array(3 * n)
  for (const b of m.constraints) {
    fields(b, 'nodes axes displacement', '位移约束')
    indices(b.nodes)
    guard(
      typeof b.axes === 'string' && /^[xyz]{1,3}$/.test(b.axes) && new Set(b.axes).size === b.axes.length,
      'axes 需填写 x、y、z 中不重复的方向。',
    )
    const u = b.displacement === undefined ? ([0, 0, 0] as XYZ) : b.displacement
    vector(u, '指定位移（m）', 1e5)
    for (let k = 0; k < 3; k++) {
      if (!b.axes.includes('xyz'[k])) {
        guard(u[k] === 0, '非约束方向的指定位移应填写 0。')
        continue
      }
      for (const i of b.nodes) {
        const d = 3 * i + k
        guard(map[d] !== -1, '节点 ' + i + ' 的 ' + 'xyz'[k] + ' 方向被重复约束。')
        fixed[d] = u[k]
        map[d] = -1
      }
    }
  }
  const free: number[] = []
  for (let i = 0; i < map.length; i++) if (map[i] !== -1) map[i] = free.push(i) - 1
  for (const load of m.loads ?? []) {
    fields(load, 'nodes force', '节点载荷')
    indices(load.nodes)
    vector(load.force, '节点力（N）')
    for (const i of load.nodes) for (let k = 0; k < 3; k++) forces[3 * i + k] += load.force[k]
  }
  for (const tr of m.tractions ?? []) {
    fields(tr, 'faces traction', '面载荷')
    list(tr.faces, 1, 1536, '受载面列表')
    vector(tr.traction, '均布面力（Pa）', 1e14)
    const selected = new Set<string>()
    for (const tri of tr.faces) {
      indices(tri, 3)
      const key = faceKey(tri)
      guard(faces.get(key) === 1, '载荷面 ' + key + ' 应为只属于一个四面体的外表面。')
      guard(!selected.has(key), '同一组面力中不能重复选择同一面。')
      selected.add(key)
      const [a, b, c] = tri
      const share = faceArea(positions[a], positions[b], positions[c]) / 3
      for (const i of tri) for (let k = 0; k < 3; k++) forces[3 * i + k] += tr.traction[k] * share
    }
  }
  guard(fixed.some((v) => v !== 0) || forces.some((v) => v !== 0), '请补充非零外力、面力或指定位移。')
  return { cells: parts.map((p) => p.cell), weights, forces, map, free, fixed, length, volume }
}
