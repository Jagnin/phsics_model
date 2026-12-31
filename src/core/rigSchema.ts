import type { Scene } from './types.ts'
import { guard } from './modBase.ts'
function strict(x: object, allowed: string) {
  guard(x && typeof x === 'object' && !Array.isArray(x), '材料与连接须为对象。')
  for (const k of Object.keys(x)) guard(allowed.split(' ').includes(k), '不支持的连接或材料条件 ' + k + '。')
}
function quantity(v: unknown, label: string, min = 0, max = 1e5) {
  guard(
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max,
    label + ' 应在 ' + min + ' 至 ' + max + ' 之间，请检查数值和单位。',
  )
}
function triple(v: unknown, label: string, axis = false) {
  guard(
    Array.isArray(v) &&
      v.length === 3 &&
      v.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 1e5),
    label + ' 须为三维向量。',
  )
  if (axis) guard(Math.hypot(...v) > 1e-8, label + ' 不能为零。')
}
export function validateRig(s: Scene) {
  const bodies = new Map(s.bodies.map((b) => [b.id, b]))
  const names = new Set(
    [...s.bodies, ...(s.surfaces ?? []), ...(s.actuations ?? []), ...(s.springs ?? [])].map((o) => o.id),
  )
  function id(name: string) {
    guard(
      typeof name === 'string' &&
        name.length &&
        name.length <= 28 &&
        name.trim() === name &&
        !/[.\n\r]/.test(name) &&
        !names.has(name),
      '空间连接名称应有效且不能重复。',
    )
    names.add(name)
  }
  for (const a of s.actuations ?? [])
    guard(!/^(compress|peak|recover|tight|loose|stop)\d+$/.test(a.id), '请避开自动事件名称。')
  for (const p of s.pairs ?? []) {
    if (p.rollingResistance !== undefined) quantity(p.rollingResistance, '滚阻力臂（m）', 0, 100)
    const m = p.material
    if (m === undefined) continue
    strict(m, 'law stiffness damping maxCompression')
    guard(m.law === 'linear' || m.law === 'hertz', '请选择 linear 或 hertz 接触材料。')
    quantity(m.stiffness, '法向刚度', 1e-6, 1e12)
    quantity(m.damping, '阻尼系数（s/m）', 0, 1e4)
    quantity(m.maxCompression, '最大允许压缩量（m）', 1e-8)
    guard(
      p.restitution === 0 && !p.rollingResistance && (p.muStatic ?? p.mu) === p.mu,
      '材料回弹由压缩与阻尼决定。请将恢复系数和滚阻力臂设为零，并令静、动摩擦因数相同。',
    )
    const rounded = [p.a, p.b].flatMap((k) => {
      const b = bodies.get(k)
      if (b?.probes) return b.probes.every((q) => q.radius > 0) ? b.probes.map((q) => q.radius) : []
      return b?.solid === 'sphere' ? [b.radius!] : []
    })
    guard(rounded.length > 0, '材料接触至少一侧需要球或正半径球端。')
    guard(m.maxCompression < Math.min(...rounded), '允许压缩量应小于球或探针半径。')
  }
  const { joints = [], ropes = [] } = s
  guard(
    Array.isArray(joints) && joints.length <= 12 && Array.isArray(ropes) && ropes.length <= 12,
    '请分别用数组填写不超过 12 个关节和 12 根绳。',
  )
  for (const l of joints) {
    strict(l, 'id kind a b localA localB anchor axisA axisB length')
    id(l.id)
    guard(['ball', 'hinge', 'rod'].includes(l.kind), '空间关节请选择球铰、铰链或定长连杆。')
    guard(bodies.has(l.a), '关节第一端找不到物体。')
    if (l.localA !== undefined) triple(l.localA, '关节偏移 A')
    if (l.b !== undefined) {
      guard(l.a !== l.b && bodies.has(l.b) && l.anchor === undefined, '关节第二端须选择另一物体或固定点。')
      if (l.localB !== undefined) triple(l.localB, '关节偏移 B')
    } else {
      triple(l.anchor, '关节固定点')
      guard(l.localB === undefined, '固定端请用 anchor。')
    }
    if (l.kind === 'hinge') {
      triple(l.axisA, '铰链轴 A', true)
      triple(l.axisB, '铰链轴 B', true)
    } else guard(l.axisA === undefined && l.axisB === undefined, '轴方向只适用于铰链。')
    if (l.kind === 'rod') quantity(l.length, '连杆长度', 1e-5)
    else guard(l.length === undefined, '球铰和铰链不应指定杆长。')
  }
  for (const r of ropes) {
    strict(r, 'id length points k')
    id(r.id)
    quantity(r.length, '绳长', 1e-5)
    if (r.k !== undefined) quantity(r.k, '弹性绳整体劲度系数（N/m）', 1e-6, 1e7)
    guard(
      Array.isArray(r.points) && r.points.length >= 2 && r.points.length <= 24,
      '一根绳需要 2 至 24 个有序绳路点。',
    )
    for (const [i, p] of r.points.entries()) {
      strict(p, 'body local anchor radius axis sense')
      if (p.radius !== undefined || p.sense !== undefined || p.axis !== undefined) {
        guard(i > 0 && i < r.points.length - 1, '滑轮只能位于绳路中间，两端须为固定点或物体连接点。')
        quantity(p.radius, '绳槽半径（m）', 1e-5)
        triple(p.axis, '滑轮轴向', true)
        guard(p.sense === 1 || p.sense === -1, '请用 sense = 1 或 −1 指明绳子沿滑轮轴向的右手正绕或反绕。')
      }
      if (p.body === undefined) {
        triple(p.anchor, '绳路固定点')
        guard(p.local === undefined, '固定点不能填局部偏移。')
      } else {
        guard(bodies.has(p.body) && p.anchor === undefined, '绳路点请指定有效物体或固定点。')
        if (p.local !== undefined) triple(p.local, '绳路偏移')
      }
    }
    guard(
      r.points.some((p) => p.body !== undefined),
      '绳路至少要连接一个运动物体。',
    )
  }
}
