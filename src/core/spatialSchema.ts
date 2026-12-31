import type { Body, Scene, XYZ, Probe } from './types'
import { guard } from './modBase.ts'
import { convexShape, staticMesh } from './meshShape.ts'

const scalar = (x: unknown, name: string, min = -1e5, max = 1e5) => {
  guard(
    typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max,
    name + ' 应在 ' + min + ' 至 ' + max + ' 之间，请核对数值和单位。',
  )
}
function vector(v: unknown, label: string, n = 3) {
  guard(
    Array.isArray(v) &&
      v.length === n &&
      v.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 1e5),
    label + ' 须给出 ' + n + ' 个有限分量。',
  )
}
function fields(x: object, allowed: string) {
  guard(x && typeof x === 'object' && !Array.isArray(x), '曲面、接触、弹簧和动作应为对象。')
  for (const k of Object.keys(x)) guard(allowed.split(' ').includes(k), '空间模型不支持条件 ' + k + '。')
}
export function moments(b: Body): XYZ {
  if (b.principal) return b.principal
  const m = b.mass!,
    r = b.radius!
  guard(b.solid !== 'polyhedron', '凸多面体须给出沿局部主轴的质心主惯量 principal。')
  if (b.solid === 'box') {
    const [x, y, z] = b.size!.map((x) => x * x)
    return [((y + z) * m) / 12, ((x + z) * m) / 12, ((x + y) * m) / 12]
  }
  if (b.solid === 'cylinder') {
    const a = (m * (3 * r * r + b.height! ** 2)) / 12
    return [a, (m * r * r) / 2, a]
  }
  const a = 0.4 * m * r * r
  return [a, a, a]
}
export function probes(b: Body): Probe[] {
  if (b.probes) return b.probes
  if (b.solid === 'polyhedron') return b.vertices!.map((local) => ({ local, radius: 0 }))
  if (b.solid === 'cylinder')
    return [-1, 1].map((sign) => ({ local: [0, (sign * b.height!) / 2, 0], radius: 0 }))
  if (b.solid === 'sphere') return [{ local: [0, 0, 0], radius: b.radius! }]
  if (b.solid === 'box')
    return Array.from({ length: 8 }, (_, i) => ({
      local: b.size!.map((l, k) => l * ((i >> k) & 1 ? 0.5 : -0.5)) as XYZ,
      radius: 0,
    }))
  return []
}
export function solidTarget(b: Body) {
  return b.solid !== 'sphere' && !b.probes
}
export function validateSpatial(s: Scene) {
  const { bodies, surfaces = [], pairs = [], springs = [], actuations = [] } = s
  guard(bodies.length <= 10, '空间场景最多支持 10 个物体。')
  scalar(s.gravity ?? 9.8, '重力加速度', 0, 1000)
  scalar(s.duration, '观察时长（s）', 0.00001, 45)
  const used = new Set<string>()
  function reserve(id: string) {
    guard(
      typeof id === 'string' &&
        id.length > 0 &&
        id.trim() === id &&
        id.length <= 28 &&
        !/[.\r\n]/.test(id) &&
        !used.has(id),
      '名称应简短、唯一，不能包含点号或首尾空格。',
    )
    used.add(id)
  }
  function body(id: string) {
    const b = bodies.find((b) => b.id === id)
    guard(b, '未找到刚体 ' + id + '。')
    return b
  }
  for (const b of bodies) {
    reserve(b.id)
    guard(
      ['sphere', 'box', 'cylinder', 'polyhedron'].includes(b.solid ?? ''),
      b.id + ' 请选择球体、长方体、圆柱或凸多面体。',
    )
    scalar(b.mass, b.id + ' 质量', 1e-6, 1e5)
    vector(b.center, b.id + ' 质心位置（m）')
    vector(b.linear, b.id + ' 初速度（m/s）')
    vector(b.angular, b.id + ' 初角速度（rad/s）')
    if (b.push !== undefined) vector(b.push, '外力（N）')
    if (b.moment !== undefined) vector(b.moment, '力矩（N·m）')
    if (b.quaternion !== undefined) {
      vector(b.quaternion, '姿态四元数 [x,y,z,w]', 4)
      guard(Math.abs(Math.hypot(...b.quaternion) - 1) < 1e-6, '请给单位四元数，分量依次为 x、y、z、w。')
    }
    if (b.solid !== 'polyhedron')
      guard(b.vertices === undefined && b.triangles === undefined, '仅凸多面体刚体可指定顶点和三角面。')
    if (b.solid === 'polyhedron') {
      guard(b.size === undefined && b.radius === undefined, '凸多面体的尺寸由顶点给定。')
      convexShape(b)
    } else if (b.solid === 'box') {
      vector(b.size, '长方体边长')
      guard(
        b.size!.every((x) => x > 1e-5) && b.radius === undefined,
        '长方体需给三个正边长，不能设置球半径。',
      )
    } else {
      scalar(b.radius, '半径（m）', 1e-5)
      guard(b.size === undefined, '只有长方体可以指定 size。')
    }
    if (b.solid === 'cylinder') scalar(b.height, '圆柱高度（m）', 1e-5)
    else guard(b.height === undefined, '仅圆柱适用 height。')
    if (b.principal !== undefined) vector(b.principal, '主惯量（kg·m²）')
    const I = moments(b)
    guard(
      I.every((d) => d > 1e-12) && 2 * Math.max(...I) <= I[0] + I[1] + I[2] + Math.min(...I) * 1e-10,
      '主惯量应为正且最大值不能超过另两项之和。',
    )
    if (b.probes !== undefined) {
      guard(
        Array.isArray(b.probes) && b.probes.length > 0 && b.probes.length <= 12,
        '每个刚体请给 1 至 12 个接触探针。',
      )
      for (const p of b.probes) {
        fields(p, 'local radius')
        vector(p.local, '探针局部坐标')
        scalar(p.radius, '探针半径', 0)
      }
      guard(
        new Set(b.probes.map((p) => [...p.local, p.radius].join(','))).size === b.probes.length,
        '请去除重复的接触探针。',
      )
    }
  }
  guard(Array.isArray(surfaces) && surfaces.length <= 16, '请用 surfaces 数组指定至多 16 个曲面。')
  for (const r of surfaces) {
    fields(r, 'id kind origin axis radius majorRadius inside vertices triangles body thickness')
    reserve(r.id)
    vector(r.origin, r.id + ' 基准点')
    if (r.thickness !== undefined) {
      guard(r.kind === 'mesh', '板厚仅用于三角网格。')
      scalar(r.thickness, '网格板厚（m）', 1e-5, 100)
    }
    if (r.kind === 'mesh') {
      if (r.body !== undefined) {
        guard(typeof r.body === 'string', '网格载体 body 应为刚体名称。')
        body(r.body)
      }
      guard(
        [r.axis, r.radius, r.majorRadius, r.inside].every((x) => x === undefined),
        '双面三角网格使用顶点与三角面，请移除曲面轴、半径或 inside。',
      )
      staticMesh(r)
      continue
    }
    guard(r.body === undefined, '仅三角网格可以附着于刚体，请移除 body。')
    guard(r.vertices === undefined && r.triangles === undefined, '仅三角网格可指定曲面顶点和三角面。')
    guard(
      ['plane', 'cylinder', 'sphere', 'paraboloid', 'torus'].includes(r.kind),
      '目前支持平面、圆柱面、球面、环面及旋转抛物面。',
    )
    if (r.kind !== 'sphere') {
      vector(r.axis, '曲面轴向或平面法向')
      guard(Math.hypot(...r.axis!) > 1e-9, '轴或法线方向不能是零向量。')
    } else guard(r.axis === undefined, '球面不需要轴向。')
    if (r.kind !== 'plane') scalar(r.radius, '曲面半径或曲率参数', 1e-5)
    else guard(r.radius === undefined, '平面不应指定半径。')
    if (r.kind === 'torus') {
      scalar(r.majorRadius, '环面大圆半径（m）', r.radius! + 1e-5)
    } else guard(r.majorRadius === undefined, '仅环面需指定大圆半径 majorRadius。')
    if (r.inside !== undefined)
      guard(
        ['sphere', 'cylinder', 'torus'].includes(r.kind) && typeof r.inside === 'boolean',
        'inside 为布尔值，只适用于球面、圆柱面或环面。',
      )
  }
  guard(Array.isArray(pairs) && pairs.length <= 24, '请用 pairs 数组声明至多 24 对接触。')
  const seen = new Set<string>()
  let count = 0
  for (const p of pairs) {
    fields(p, 'a b mu muStatic restitution rollingResistance material')
    const panel = surfaces.find((r) => r.id === p.a)
    if (panel)
      guard(
        panel.kind === 'mesh' && panel.thickness !== undefined && panel.body !== undefined,
        '第一接触对象 a 须为刚体或有板厚且附着于载体的网格。',
      )
    const a = body(panel?.body ?? p.a),
      s = surfaces.find((r) => r.id === p.b)
    guard(p.a !== p.b, '不能对自己设置接触。')
    const key = JSON.stringify([p.a, p.b].sort())
    guard(!seen.has(key), '同一对物体与曲面只能指定一次。')
    seen.add(key)
    scalar(p.restitution, '恢复系数', 0, 1)
    scalar(p.mu, '动摩擦因数', 0, 5)
    if (p.muStatic !== undefined) scalar(p.muStatic, '最大静摩擦因数', p.mu, 5)
    if (panel) {
      guard(s?.kind === 'mesh', '有板厚的随动网格须与另一张网格配对。')
      guard(s.body !== a.id, '两个网格不能共用同一载体。')
      guard(p.material === undefined, '双网格接触暂不支持材料压缩。')
      count++
      continue
    }
    const A = probes(a)
    if (s) {
      if (s.kind === 'mesh') {
        guard(s.body !== p.a, '网格不能与自身载体设置接触。')
        guard(
          solidTarget(a) ? a.solid !== 'cylinder' : A.every((p) => p.radius > 0),
          '三角网格支持球与凸多面体，其他局部接触须给半径为正的探针 probes。',
        )
        count += solidTarget(a) ? 1 : A.length
        continue
      }
      guard(
        !solidTarget(a) || s.kind === 'plane',
        '圆柱、长方体与凸多面体和非平面曲面接触需指定局部探针 probes。',
      )
      if (s.inside || s.kind === 'paraboloid')
        guard(
          A.every((x) => x.radius < s.radius!),
          '接触球半径必须小于凹面最小曲率半径。',
        )
      if (s.kind === 'torus' && !s.inside)
        guard(
          A.every((x) => x.radius < s.majorRadius! - s.radius!),
          '外部接触球半径必须小于环面中心孔的半径。',
        )
      count += A.length
    } else {
      const b = body(p.b),
        B = probes(b)
      if (solidTarget(a) && solidTarget(b)) {
        guard(
          a.solid !== 'cylinder' && b.solid !== 'cylinder',
          '圆柱与其他非球形物体接触时，请给至少一方指定半径为正的局部探针 probes。',
        )
        count++
        continue
      }
      if (solidTarget(a) || solidTarget(b)) {
        const tips = solidTarget(a) ? B : A
        guard(
          tips.every((p) => p.radius > 0),
          '两个非球形物体接触时，请给至少一方指定半径为正的局部探针 probes。',
        )
        count += tips.length
        continue
      }
      guard(
        A.every((x) => B.every((y) => x.radius + y.radius > 0)),
        '刚体接触点对的半径和必须大于零。',
      )
      count += A.length * B.length
    }
  }
  guard(count <= 80, '接触候选点过多，请缩小接触范围。')
  guard(Array.isArray(springs) && springs.length <= 16, '请用 springs 数组声明至多 16 根弹簧。')
  for (const l of springs) {
    fields(l, 'id a b localA localB anchor k rest')
    reserve(l.id)
    body(l.a)
    if (l.localA !== undefined) vector(l.localA, '弹簧第一端')
    if (l.b !== undefined) {
      body(l.b)
      guard(l.a !== l.b && l.anchor === undefined, '另一端须选择其他物体，不能同时固定。')
      if (l.localB !== undefined) vector(l.localB, '弹簧第二端')
    } else {
      vector(l.anchor, '固定端世界坐标')
      guard(l.localB === undefined, '固定端使用 anchor。')
    }
    scalar(l.k, '弹簧劲度系数', 1e-6, 1e7)
    scalar(l.rest, '弹簧原长', 0)
  }
  guard(Array.isArray(actuations) && actuations.length <= 32, '请用 actuations 数组声明至多 32 个定时动作。')
  const writes = new Set<string>()
  for (const a of actuations) {
    fields(a, 'time body id push moment impulse angularImpulse local')
    reserve(a.id)
    guard(!/^(impact|roll|slide)\d+$/.test(a.id), '该名称保留给自动接触事件。')
    body(a.body)
    scalar(a.time, '触发时刻', 1e-7, 1e4)
    guard(
      [a.push, a.moment, a.impulse, a.angularImpulse].some((x) => x !== undefined),
      '请填写要改变的力、力矩或冲量。',
    )
    if (a.local !== undefined) {
      guard(a.impulse, '局部作用点只适用于线冲量。')
      vector(a.local, '冲量作用点')
    }
    for (const k of ['push', 'moment', 'impulse', 'angularImpulse'] as const)
      if (a[k] !== undefined) {
        vector(a[k], k)
        const tag = JSON.stringify([a.time, a.body, k])
        if (k === 'push' || k === 'moment') guard(!writes.has(tag), '同一时刻重复改写同一外力或力矩。')
        writes.add(tag)
      }
  }
}
