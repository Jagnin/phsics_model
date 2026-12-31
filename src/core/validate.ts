import type { Domain, Scene } from './types'
import { validateRules } from './stageSchema.ts'
import { validateMechanism } from './mechanismSchema.ts'
import { validateSpatial } from './spatialSchema.ts'
import { validateRig } from './rigSchema.ts'
import { validateFem } from './fem.ts'

type Schema = { global: string; body: string; title: string; subject: string }
export const schemas: Record<Domain, Schema> = {
  fem: { title: '三维有限元与材料', subject: '力学', global: 'duration fem', body: '' },
  spatial: {
    title: '空间刚体与接触',
    subject: '力学',
    global: 'duration gravity surfaces pairs actuations springs joints ropes',
    body: 'solid mass center linear angular quaternion radius height size principal push moment probes vertices triangles',
  },
  mechanism: {
    title: '曲轨与刚体系统',
    subject: '力学',
    global: 'duration gravity couplings strikes events ground',
    body: 'motion mass angle speed x y shape radius inertia offset spin rotation torque rolling support track exit fx fy force mu muStatic',
  },
  field: {
    global: 'gravity duration fields',
    body: 'mass charge speed angle x y',
    title: '带电粒子与匀强场',
    subject: '电学',
  },
  dynamics: {
    global: 'gravity duration ground links displacement finalSpeed events contacts allowSlack',
    body: 'kind mass angle speed x y mu muStatic force acceleration fx fy beltSpeed',
    title: '运动与受力',
    subject: '力学',
  },
  collision: { global: 'restitution duration', body: 'mass velocity x', title: '一维碰撞', subject: '力学' },
  lever: { global: 'gravity', body: 'mass x', title: '杠杆平衡', subject: '力学' },
  pulley: { global: 'gravity strands height efficiency', body: 'mass', title: '滑轮组', subject: '力学' },
  fluid: { global: 'gravity density depth', body: 'mass volume area', title: '压强与浮力', subject: '力学' },
  circular: {
    global: 'centralMass duration',
    body: 'mass radius velocity',
    title: '圆周运动与引力',
    subject: '力学',
  },
  circuit: { global: 'voltage duration', body: 'resistance from to', title: '直流电路', subject: '电学' },
  optics: { global: 'angle', body: 'index', title: '界面折射', subject: '光学' },
  thermal: { global: '', body: 'mass specificHeat temperature', title: '热平衡', subject: '热学' },
}
export const quantities: Record<string, [string, string, string]> = {
  young: ['弹性模量', 'E', 'Pa'],
  poisson: ['泊松比', 'ν', '1'],
  yield: ['初始屈服应力', 'σ₀', 'Pa'],
  hardening: ['硬化模量', 'H', 'Pa'],
  traction: ['表面牵引', 't', 'Pa'],
  nodes: ['节点坐标', 'x', 'm'],
  axis: ['轮轴', 'n', '1'],
  factor: ['加载系数', 'λ', '1'],
  thickness: ['板厚', 'h', 'm'],
  rollingResistance: ['滚阻力臂', 'b', 'm'],
  stiffness: ['接触刚度', 'k', 'N/m'],
  damping: ['材料阻尼系数', 'c', 's/m'],
  maxCompression: ['允许压缩量', 'δₘ', 'm'],
  axisA: ['铰链轴 A', 'n₁', '1'],
  axisB: ['铰链轴 B', 'n₂', '1'],
  vertices: ['网格顶点', 'P', 'm'],
  center: ['质心位置', 'r', 'm'],
  linear: ['初速度', 'v₀', 'm/s'],
  angular: ['初角速度', 'ω₀', 'rad/s'],
  principal: ['主惯量', 'I', 'kg·m²'],
  push: ['外力', 'F', 'N'],
  moment: ['力矩', 'τ', 'N·m'],
  rest: ['弹簧原长', 'ℓ₀', 'm'],
  time: ['触发时刻', 't', 's'],
  angularImpulse: ['角冲量', 'Jₗ', 'N·m·s'],
  size: ['边长', 'd', 'm'],
  origin: ['基准点', 'O', 'm'],
  local: ['局部坐标', 'r', 'm'],
  anchor: ['固定点', 'r', 'm'],
  friction: ['碰撞摩擦因数', 'μᵢ', '1'],
  spin: ['初角速度', 'ω₀', 'rad/s'],
  torque: ['力矩', 'τ', 'N·m'],
  inertia: ['质心转动惯量', 'I', 'kg·m²'],
  rotation: ['初始方位', 'φ₀', '°'],
  offset: ['偏心距', 'd', 'm'],
  length: ['轨道长度', 'L', 'm'],
  bend: ['转向角', 'Δθ', '°'],
  offsetA: ['接触臂 A', 'd₁', 'm'],
  offsetB: ['接触臂 B', 'd₂', 'm'],
  fx: ['水平分力', 'Fₓ', 'N'],
  fy: ['竖直分力', 'Fᵧ', 'N'],
  beltSpeed: ['带速', 'u', 'm/s'],
  separation: ['接触间距', 'd', 'm'],
  slack: ['初始余绳', 'δ', 'm'],
  impulse: ['冲量', 'I', 'N·s'],
  ex: ['水平电场', 'Eₓ', 'V/m'],
  ey: ['竖直电场', 'Eᵧ', 'V/m'],
  bz: ['垂直磁场', 'Bz', 'T'],
  charge: ['电荷量', 'q', 'C'],
  displacement: ['已知位移', 's', 'm'],
  finalSpeed: ['已知末速度', 'v', 'm/s'],
  acceleration: ['加速度', 'a', 'm/s²'],
  gravity: ['重力加速度', 'g', 'm/s²'],
  duration: ['时间', 't', 's'],
  mass: ['质量', 'm', 'kg'],
  angle: ['角度', 'θ', '°'],
  speed: ['初速度', 'v₀', 'm/s'],
  x: ['横坐标', 'x', 'm'],
  y: ['纵坐标', 'y', 'm'],
  mu: ['动摩擦因数', 'μ', '1'],
  muStatic: ['静摩擦因数', 'μₛ', '1'],
  force: ['外力', 'F', 'N'],
  k: ['劲度系数', 'k', 'N/m'],
  extension: ['初始伸长量', 'Δx', 'm'],
  ratio: ['方向系数', 'σ', '1'],
  restitution: ['恢复系数', 'e', '1'],
  velocity: ['速度', 'v', 'm/s'],
  strands: ['承重绳段数', 'n', '1'],
  height: ['提升高度', 'h', 'm'],
  efficiency: ['机械效率', 'η', '1'],
  density: ['液体密度', 'ρ', 'kg/m³'],
  depth: ['液体深度', 'h', 'm'],
  area: ['面积', 'S', 'm²'],
  volume: ['体积', 'V', 'm³'],
  radius: ['半径', 'r', 'm'],
  majorRadius: ['环面大圆半径', 'R', 'm'],
  centralMass: ['中心天体质量', 'M', 'kg'],
  resistance: ['电阻', 'R', 'Ω'],
  voltage: ['电源电压', 'U', 'V'],
  index: ['折射率', 'n', '1'],
  specificHeat: ['比热容', 'c', 'J/(kg·°C)'],
  temperature: ['温度', 'T', '°C'],
}
function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(label + '必须是 JSON 对象')
  return value as Record<string, unknown>
}
function string(value: unknown, label: string, max = 20): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new Error(label + '应为 1 至 ' + max + ' 个字符')
}
function members(record: Record<string, unknown>, allowed: string, scope: string) {
  const fields = allowed.split(' ')
  for (const [key, value] of Object.entries(record)) {
    if (!fields.includes(key)) throw new Error(scope + '不支持字段「' + key + '」。请核对物理模型。')
    if (Object.hasOwn(quantities, key)) {
      if (
        ['center', 'linear', 'angular', 'principal', 'push', 'moment', 'size', 'vertices'].includes(key) &&
        Array.isArray(value)
      )
        continue
      if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e45) {
        throw new Error(scope + '的' + quantities[key][0] + '须为有限数值，单位 ' + quantities[key][2])
      }
      if (
        [
          'mass',
          'volume',
          'area',
          'radius',
          'density',
          'centralMass',
          'resistance',
          'k',
          'duration',
          'specificHeat',
          'index',
        ].includes(key) &&
        value <= 0
      )
        throw new Error(quantities[key][0] + '必须大于零')
      if (['mu', 'muStatic', 'gravity'].includes(key) && value < 0)
        throw new Error('摩擦因数及重力加速度大小不能为负数')
    }
  }
}
const aliases: Record<string, string> = {
  'm/s^2': 'm/s²',
  'm/s2': 'm/s²',
  'm^2': 'm²',
  'm^3': 'm³',
  'kg/m^3': 'kg/m³',
  deg: '°',
  ohm: 'Ω',
  '℃': '°C',
  'J/(kg·K)': 'J/(kg·°C)',
}
/** Reject unrecognized fields, mixed dimensions and values outside the supported finite range. */
export function validate(input: unknown): Scene {
  const scene = object(input, '场景')
  const d = scene.domain
  if (typeof d !== 'string' || !Object.hasOwn(schemas, d))
    throw new Error('请选择一个已经支持的物理领域（domain）')
  const schema = schemas[d as Domain]
  members(scene, 'domain title question targets bodies units ' + schema.global, '该场景')
  string(scene.title, '标题', 100)
  string(scene.question, '题干', 5000)
  const { bodies, links, ground, units, targets } = scene
  if (
    targets !== undefined &&
    (!Array.isArray(targets) ||
      targets.length > 64 ||
      new Set(targets).size !== targets.length ||
      targets.some((k) => typeof k !== 'string' || !k.trim() || k.length > 64))
  )
    throw Error('targets 应为不重复的物理量键名列表。')
  if (!Array.isArray(bodies) || !bodies.length || bodies.length > 16)
    throw new Error('场景需要 1 至 16 个对象')
  if (d === 'field') {
    if (!Array.isArray(scene.fields) || !scene.fields.length || scene.fields.length > 2)
      throw Error('请给出匀强电场、匀强磁场或两者的组合。')
    const kinds = new Set()
    for (const field of scene.fields) {
      const value = object(field, '场')
      if ((value.kind !== 'electric' && value.kind !== 'magnetic') || kinds.has(value.kind))
        throw Error('场类型无效或重复。')
      kinds.add(value.kind)
      members(value, value.kind === 'electric' ? 'kind ex ey' : 'kind bz', '场')
    }
  }
  const ids = new Set<string>()
  for (const entry of bodies) {
    const body = object(entry, '对象')
    members(body, 'id ' + schema.body, '对象')
    string(body.id, '对象名称')
    if (ids.has(body.id) || ['__proto__', 'constructor', 'prototype'].includes(body.id))
      throw new Error('对象名称必须唯一且有效')
    ids.add(body.id)
    if (d === 'dynamics') {
      if (body.kind !== 'rail' && body.kind !== 'free') throw new Error('请指定 rail（轨道）或 free（抛体）')
      if (body.kind === 'free' && ['mu', 'muStatic', 'acceleration'].some((k) => k in body))
        throw new Error('抛体无接触面，请移除摩擦参数')
    }
    if (d === 'circuit') {
      string(body.from, '起点')
      string(body.to, '终点')
    }
  }
  if (ground !== undefined && typeof ground !== 'boolean') throw new Error('ground 只能填 true 或 false')
  if (links !== undefined) {
    if (!Array.isArray(links) || links.length > 24) throw new Error('连接关系须为不超过 24 项的数组')
    for (const item of links) {
      const link = object(item, '连接')
      if (link.kind !== 'rope' && link.kind !== 'spring') throw new Error('仅支持轻绳或弹簧连接')
      members(link, 'kind id a b ratio x y' + (link.kind === 'spring' ? ' k extension' : ' slack'), '连接')
      if (
        !ids.has(String(link.a)) ||
        typeof link.a !== 'string' ||
        (link.b !== undefined && (typeof link.b !== 'string' || !ids.has(link.b) || link.b === link.a))
      )
        throw new Error('请检查连接的物体编号')
      if (link.ratio !== undefined && link.ratio !== 1 && link.ratio !== -1)
        throw new Error('ratio 须为 1 或 -1')
      if ((link.x === undefined) !== (link.y === undefined)) throw new Error('请同时给出连接点的 x、y 坐标')
    }
  }
  if (units !== undefined) {
    for (const [field, unit] of Object.entries(object(units, '单位声明'))) {
      const q = Object.hasOwn(quantities, field) ? quantities[field] : undefined
      if (d === 'spatial' && field === 'stiffness' && Array.isArray(scene.pairs)) {
        const materials = (input as Scene).pairs!.flatMap((p) => (p?.material ? [p.material] : []))
        if (materials.length && materials.every((m) => m.law === 'hertz')) {
          if (unit !== 'N/m^1.5') throw Error('单位不匹配：赫兹接触刚度请使用 N/m^1.5。')
          continue
        }
        if (materials.some((m) => m.law === 'hertz'))
          throw Error('混合材料不能统一声明刚度单位，请分别使用 SI 数值。')
      }
      if (!q || typeof unit !== 'string' || (Object.hasOwn(aliases, unit) ? aliases[unit] : unit) !== q[2])
        throw new Error('单位不匹配：' + field + ' ' + (q ? '应使用 ' + q[2] : '未经定义') + '。请先换算。')
    }
  }
  if (d === 'dynamics') validateRules(input as Scene)
  if (d === 'fem') validateFem(input as Scene)
  if (d === 'mechanism') validateMechanism(input as Scene)
  if (d === 'spatial') {
    validateSpatial(input as Scene)
    validateRig(input as Scene)
  }
  return input as Scene
}
