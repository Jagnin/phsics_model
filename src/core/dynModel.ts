import type { Scene, Body, Link } from './types'

/** A rail has signed position s = c·q in its rope-connected component.
 * Free projectiles have no constraints and use the exact ballistic solution. */
export interface Particle {
  id: string
  i: number
  free: boolean
  hasMass: boolean
  m: number
  x: number
  y: number
  angle: number
  u: number
  w: number
  v0: number
  load: number
  Fx: number
  Fy: number
  belt: number
  normal: number
  mu: number
  muS: number
  kinetic: number
  limit: number
  drive: number
  group: number
  c: number
  children: Branch[]
  prescribed: boolean
}
export interface Branch {
  child: Particle
  wire: Bond
  here: number
  there: number
}
export interface Bond {
  weld?: boolean
  a: Particle
  b?: Particle
  da: number
  db: number
  k: number
  stretch: number
  index: number
  lengthA?: number
  lengthB?: number
  gap?: number
}
export interface Cluster {
  root: Particle
  members: Particle[]
  m: number
  drive: number
  kinetic: number
  limit: number
  // stiffness row, with m·q'' = drive − K·q + friction
  K: number[]
}
export interface Model {
  parts: Particle[]
  groups: Cluster[]
  springs: Bond[]
  ropes: Bond[]
  g: number
  duration: number
  notes: string[]
  maxOmega: number
  independent: boolean
}
function finite(v: number | undefined, name: string, min = -1e9, max = 1e9) {
  if (v === undefined || !Number.isFinite(v)) throw new Error('请补充有效的' + name + '。')
  if (v < min || v > max) throw new Error(name + '超出可计算范围（' + min + ' 至 ' + max + '）。')
  return v
}
const clean = (x: number) => (Math.abs(x) < 1e-14 ? 0 : x)
function axis(deg: number) {
  return { u: clean(Math.cos((deg * Math.PI) / 180)), w: clean(Math.sin((deg * Math.PI) / 180)) }
}
function particle(body: Body, i: number, g: number, links: Link[]): Particle {
  const { id, kind, mass, force, speed, angle, mu, muStatic } = body
  if (typeof id !== 'string' || !id.trim()) throw new Error('每个物体都需要一个非空编号。')
  if (kind !== 'rail' && kind !== 'free') throw new Error(id + ' 需要指定轨道运动 rail 或抛体运动 free。')
  const free = kind === 'free'
  if (free && (mu || muStatic)) throw new Error('抛体不能指定接触摩擦，请确认 ' + id + ' 的运动方式。')
  const hasMass = mass !== undefined
  const external = finite(force === undefined ? 0 : force, id + ' 的沿轴外力')
  const fx = finite(body.fx === undefined ? 0 : body.fx, id + ' 的水平外力')
  const fy = finite(body.fy === undefined ? 0 : body.fy, id + ' 的竖直外力')
  const belt = finite(body.beltSpeed === undefined ? 0 : body.beltSpeed, id + ' 的传送带速度')
  const connected = links.some((l) => l.a === id || l.b === id)
  const prescribed = body.acceleration !== undefined
  if (
    prescribed &&
    (free ||
      connected ||
      force !== undefined ||
      mu !== undefined ||
      muStatic !== undefined ||
      fx !== 0 ||
      fy !== 0 ||
      belt !== 0)
  ) {
    throw new Error('已给加速度的运动学模型仅适用于独立直轨，不能再指定沿轨道的力和摩擦因数。')
  }
  if (belt && (free || connected)) throw new Error('运动传送带仅支持无连接的独立轨道物体。')
  const requiresMass = external !== 0 || connected || fx !== 0 || fy !== 0 || belt !== 0
  const m = hasMass || requiresMass ? finite(mass, id + ' 的质量（kg）', 1e-9) : 1
  const deg = finite(angle, id + ' 的角度（°）', free ? -360 : -90, free ? 360 : 90)
  const { u, w } = axis(deg)
  const imposed = prescribed ? m * finite(body.acceleration, id + ' 的加速度') : undefined
  const axial = imposed !== undefined ? imposed + m * g * w : external
  const Fx = fx + axial * u,
    Fy = fy + axial * w
  const load = axial + fx * u + fy * w
  const f = finite(mu === undefined ? 0 : mu, id + ' 的动摩擦因数', 0)
  const fs = finite(muStatic === undefined ? f : muStatic, id + ' 的静摩擦因数', 0)
  if (fs < f) throw new Error('最大静摩擦因数不能小于动摩擦因数，请核对 ' + id + '。')
  if (!free && !u && (fs || belt || fx))
    throw new Error('竖直悬挂物体没有侧向支持，请去掉横向外力、传送带与摩擦。')
  const pressure = (m * g - fy) * u + fx * w
  const tol = 32 * Number.EPSILON * ((m * g + Math.abs(fy)) * u + Math.abs(fx * w))
  if (!free && pressure < -tol) throw new Error(id + ' 的支持力将为负，物体已脱离轨道。请改用自由运动。')
  const normal = free || pressure <= tol ? 0 : pressure
  return {
    id,
    i,
    free,
    hasMass,
    m,
    x: finite(body.x === undefined ? 0 : body.x, id + ' 初始横坐标'),
    y: finite(body.y === undefined ? 0 : body.y, id + ' 初始纵坐标'),
    u,
    w,
    angle: deg,
    v0: finite(speed, id + ' 的初速度（m/s）', free ? 0 : -1e9),
    load,
    Fx,
    Fy,
    belt,
    normal,
    mu: f,
    muS: fs,
    kinetic: f * normal,
    limit: fs * normal,
    drive: imposed ?? load - m * g * w,
    group: -1,
    c: 1,
    children: [],
    prescribed,
  }
}

/** Intersection of straight center lines. Parallel tracks can use a pair of guides. */
export function resolvePulley(scene: Scene, link: Link): { x: number; y: number } | undefined {
  if (link.x !== undefined && link.y !== undefined) return { x: link.x, y: link.y }
  const a = scene.bodies.find((b) => b.id === link.a)
  const b = scene.bodies.find((b) => b.id === link.b)
  if (!a || !b) return
  const A = axis(a.angle ?? 0),
    B = axis(b.angle ?? 0)
  const det = A.u * B.w - A.w * B.u
  const dx = (b.x ?? 0) - (a.x ?? 0),
    dy = (b.y ?? 0) - (a.y ?? 0)
  if (Math.abs(det) < 1e-8 || (!dx && !dy)) return
  const d = (dx * B.w - dy * B.u) / det
  return { x: (a.x ?? 0) + d * A.u, y: (a.y ?? 0) + d * A.w }
}
function distance(p: Particle, target: { x: number; y: number }) {
  const dx = target.x - p.x,
    dy = target.y - p.y
  const roundoff =
    32 * Number.EPSILON * Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(target.x), Math.abs(target.y))
  if (Math.abs(dx * p.w - dy * p.u) > 1e-5 * Math.hypot(dx, dy) + roundoff) {
    throw new Error('连接点不在 ' + p.id + ' 的运动直线上，请核对坐标和角度。')
  }
  return dx * p.u + dy * p.w
}

function buildLinks(scene: Scene, parts: Particle[], notes: string[]) {
  const ropes: Bond[] = [],
    springs: Bond[] = []
  const byId = new Map(parts.map((p) => [p.id, p]))
  if (byId.size !== parts.length) throw new Error('物体编号不能重复。')
  for (const l of scene.links ?? []) {
    const a = byId.get(l.a),
      b = l.b === undefined ? undefined : byId.get(l.b)
    const rope = l.kind === 'rope'
    if (!rope && l.kind !== 'spring') throw new Error('当前连接仅支持轻绳和理想弹簧。')
    if (!a || ((l.b !== undefined || rope) && !b) || a === b) throw new Error('请检查连接两端的物体编号。')
    if (a.free || b?.free) throw new Error('连接只适用于沿轨道运动的物体，抛体不受约束。')
    if (l.ratio !== undefined && l.ratio !== 1 && l.ratio !== -1)
      throw new Error('连接方向 ratio 只能是 1 或 -1。')
    if (rope && (l.k !== undefined || l.extension !== undefined)) throw new Error('轻绳不能指定弹簧参数。')
    if (l.x !== undefined || l.y !== undefined) {
      finite(l.x, '连接点横坐标')
      finite(l.y, '连接点纵坐标')
    }
    const bond: Bond = {
      a,
      b,
      da: 1,
      db: -(l.ratio ?? 1),
      k: rope ? 0 : finite(l.k, '弹簧劲度系数（N/m）', 1e-9),
      stretch: rope ? 0 : finite(l.extension, '弹簧初始形变量（m）'),
      index: rope ? ropes.length : springs.length,
    }
    if (rope && b) {
      if (l.weld) {
        if (
          bond.db !== -1 ||
          Math.abs(a.u - b.u) + Math.abs(a.w - b.w) > 1e-8 ||
          Math.abs((a.x - b.x) * a.w - (a.y - b.y) * a.u) > 1e-7 * (1 + Math.hypot(a.x - b.x, a.y - b.y))
        ) {
          throw new Error('结合后的物体必须在同一直轨上且具有相同正方向。')
        }
        bond.weld = true
        ropes.push(bond)
        continue
      }
      const point = resolvePulley(scene, l)
      if (point) {
        bond.lengthA = distance(a, point)
        bond.lengthB = bond.db * distance(b, point)
        if (bond.lengthA <= 0 || bond.lengthB <= 0)
          throw new Error('滑轮与运动正方向不匹配。a 应朝滑轮，b 的正方向由 ratio 决定。')
      } else if (
        (b.x !== a.x || b.y !== a.y) &&
        Math.abs((b.x - a.x) * a.w - (b.y - a.y) * a.u) < 1e-7 * Math.hypot(b.x - a.x, b.y - a.y) &&
        Math.abs(a.u + bond.db * b.u) + Math.abs(a.w + bond.db * b.w) < 1e-7
      ) {
        bond.gap = distance(a, b)
        if (bond.gap <= 0) throw new Error('直接相连的绳端顺序有误，请检查 a 与 b。')
      } else notes.push('未确定滑轮坐标，按理想定滑轮等长约束计算，图中连接位置仅示意。')
      ropes.push(bond)
    } else {
      if (l.x !== undefined && l.y !== undefined) {
        const point = { x: l.x, y: l.y }
        const d = distance(a, point)
        bond.da = Math.sign(d) || 1
        bond.db *= bond.da
        bond.lengthA = Math.abs(d)
        if (b) bond.lengthB = bond.db * distance(b, point)
      } else if (b && (a.x !== b.x || a.y !== b.y)) {
        const d = distance(a, b)
        bond.da = Math.sign(d) || 1
        bond.db *= bond.da
        if (Math.abs(bond.da * a.u + bond.db * b.u) + Math.abs(bond.da * a.w + bond.db * b.w) > 1e-6) {
          throw new Error('直接相连的弹簧两端需共线且拉力反向，请核对角度或 ratio。')
        }
        bond.gap = Math.abs(d)
      } else if (b) {
        throw new Error('弹簧的两端坐标重合，请分别补充连接物体的初始位置。')
      } else notes.push('无固定端坐标时，弹簧拉伸对 a 的作用沿轨道正方向，长度仅示意。')
      const length = bond.gap ?? (bond.lengthA === undefined ? undefined : bond.lengthA + (bond.lengthB ?? 0))
      if (length !== undefined && length <= bond.stretch)
        throw new Error('弹簧原长应大于零，请核对连接位置和初始形变量。')
      springs.push(bond)
    }
  }
  return { ropes, springs }
}

// Acyclic taut constraints eliminate coordinates exactly, without penalty springs.
function clusters(parts: Particle[], ropes: Bond[], springs: Bond[]) {
  const groups: Cluster[] = []
  function walk(p: Particle, g: Cluster, c: number, parent?: Bond) {
    if (p.group >= 0) throw new Error('绳约束成环，无法唯一确定各段张力。请去掉冗余连接。')
    const speedScale = Math.max(Math.abs(g.root.v0), Math.abs(p.v0))
    if (Math.abs(c * g.root.v0 - p.v0) > 16 * Number.EPSILON * speedScale)
      throw new Error('同一根绳两端的初速度不满足绳长约束。')
    p.group = groups.length
    p.c = c
    g.members.push(p)
    g.m += p.m
    g.drive += c * p.drive
    g.kinetic += p.kinetic
    g.limit += p.limit
    for (const wire of ropes) {
      if (wire === parent || (wire.a !== p && wire.b !== p)) continue
      const first = wire.a === p
      const branch = {
        child: first ? wire.b! : wire.a,
        wire,
        here: first ? wire.da : wire.db,
        there: first ? wire.db : wire.da,
      }
      p.children.push(branch)
      walk(branch.child, g, -c * branch.here * branch.there, wire)
    }
  }
  for (const p of parts)
    if (!p.free && p.group < 0) {
      const g: Cluster = { root: p, members: [], m: 0, drive: 0, kinetic: 0, limit: 0, K: [] }
      walk(p, g, 1)
      groups.push(g)
    }
  // Cancellation in balanced systems (e.g., sin(30°) in floating point)
  // must not create a spurious acceleration and a tiny animated trajectory.
  const scales = groups.map((g) =>
    g.members.reduce((s, p) => s + Math.abs(p.load) + Math.abs(p.load - p.drive), 0),
  )
  for (const g of groups) g.K = groups.map(() => 0)
  for (const s of springs) {
    // e = e0 − Σ d_i q_i  ->  generalized force k e0 d - k ddᵀq
    const d = groups.map(() => 0)
    d[s.a.group] += s.da * s.a.c
    if (s.b) d[s.b.group] += s.db * s.b.c
    groups.forEach((g, i) => {
      g.drive += s.k * s.stretch * d[i]
      scales[i] += Math.abs(s.k * s.stretch * d[i])
      for (let j = 0; j < d.length; j++) g.K[j] += s.k * d[i] * d[j]
    })
  }
  groups.forEach((g, i) => {
    if (!g.root.prescribed && Math.abs(g.drive) <= 16 * Number.EPSILON * scales[i]) g.drive = 0
  })
  return groups
}

export function ballisticAcceleration(p: Particle, g: number) {
  const y = p.Fy / p.m
  return { ax: p.Fx / p.m, ay: Math.abs(y - g) <= 16 * Number.EPSILON * g ? 0 : y - g }
}
function landing(p: Particle, g: number) {
  if (p.y < 0) throw new Error('落地模式下初始高度不能小于零。')
  const { ay } = ballisticAcceleration(p, g)
  const vy = p.v0 * p.w
  if (p.y === 0 && vy <= 0) throw new Error('物体已在地面，缺少向上的初速度或正的释放高度。')
  let disc = vy * vy - 2 * ay * p.y
  if (Math.abs(disc) <= 32 * Number.EPSILON * vy * vy) disc = 0
  if (disc < 0 || (vy >= 0 && ay >= 0)) return Infinity
  // Use the stable root when the initial motion is downwards.
  return vy < 0 ? (2 * p.y) / (Math.sqrt(disc) - vy) : -(vy + Math.sqrt(disc)) / ay
}
export function compile(scene: Scene, incremental = false): Model {
  const g = finite(scene.gravity === undefined ? 9.8 : scene.gravity, '重力加速度（m/s²）', 0)
  if (!Array.isArray(scene.bodies) || !scene.bodies.length || scene.bodies.length > 16)
    throw new Error('请设置 1 至 16 个物体。')
  if (
    scene.links !== undefined &&
    (!Array.isArray(scene.links) || scene.links.length > (incremental ? 39 : 24))
  )
    throw new Error('连接数量不应超过 24。')
  const notes: string[] = []
  if (scene.gravity === undefined) notes.push('未指定重力加速度，取 g = 9.8 m/s²。')
  const parts = scene.bodies.map((p, i) => particle(p, i, g, scene.links ?? []))
  if (parts.some((p) => !p.hasMass)) notes.push('未给质量的物体仅计算运动学量，不显示受力大小及能量。')
  if (parts.some((p) => p.free)) notes.push('抛体忽略空气阻力，坐标轴向右、向上为正。')
  if (parts.some((p) => !p.free && !p.prescribed && p.u && scene.bodies[p.i].mu === undefined))
    notes.push('未指定摩擦因数的轨道按光滑面处理。')
  if (parts.some((p) => p.prescribed))
    notes.push('给定加速度时，沿轨道的 F 表示除重力外各力在此方向上的合力，不能据此分辨各力。')
  if (parts.some((p) => p.mu && scene.bodies[p.i].muStatic === undefined))
    notes.push('未单独指定静摩擦因数时，取其等于动摩擦因数。')
  const { ropes, springs } = buildLinks(scene, parts, notes)
  const groups = clusters(parts, ropes, springs)
  let duration = scene.duration
  if (scene.ground) {
    const projectiles = parts.filter((p) => p.free)
    if (!projectiles.length) throw new Error('落地停止只适用于抛体，请补充抛体或关闭此选项。')
    duration = Math.min(...projectiles.map((p) => landing(p, g)))
    if (!Number.isFinite(duration)) throw new Error('按当前加速度，物体不会落地。请核对外力或给出观察时间。')
    notes.push('计算终点为首个抛体碰到 y = 0 的瞬间，未模拟碰撞。')
  }
  duration = finite(duration, '运动时长（s）', incremental ? 1e-12 : 1e-6, 3600)
  const maxOmega = Math.sqrt(
    Math.max(0, ...groups.map((group) => group.K.reduce((s, x) => s + Math.abs(x), 0) / group.m)),
  )
  if (!incremental && maxOmega * duration > 360)
    throw new Error('振动过快，当前帧率无法可靠显示。请缩短观察时间或减小劲度系数。')
  const independent = groups.every((group, i) => group.K.every((k, j) => i === j || k === 0))
  return { parts, groups, springs, ropes, g, duration, notes: [...new Set(notes)], maxOmega, independent }
}
