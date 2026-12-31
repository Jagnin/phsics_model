import type { Joint3, Material3, Rope3, RopePoint, XYZ } from './types'

const number = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?`
const lengthUnit: Record<string, number> = { m: 1, mm: 0.001, cm: 0.01, 米: 1, 毫米: 0.001, 厘米: 0.01 }
const lengthValue = new RegExp('^(' + number + ')(m|cm|mm|米|厘米|毫米)$')
function metres(source: string) {
  const m = source.match(lengthValue)
  if (!m) throw Error('请注明长度单位 m、cm 或 mm。')
  return Number(m[1]) * lengthUnit[m[2]]
}
function vector(source: string, direction = false) {
  const m = source.match(/^\(([^()]+)\)(m|cm|mm|米|厘米|毫米)?$/)
  const parts = m?.[1].split(',')
  const pattern = new RegExp('^' + number + '$', 'i')
  if (!m || !parts || parts.length !== 3 || parts.some((x) => !pattern.test(x)) || direction === !!m[2])
    throw Error(direction ? '铰轴或轮轴请用无量纲向量 (X,Y,Z) 表示。' : '请按 (X,Y,Z)m 给连接点的坐标。')
  return parts.map((x) => Number(x) * (direction ? 1 : lengthUnit[m[2]])) as XYZ
}
function endpoint(part: string): RopePoint {
  if (part.startsWith('固定点')) return { anchor: vector(part.slice(3)) }
  const m = part.match(/^([A-J甲乙丙丁])的?(质心|球心|局部点)(.*)$/)
  if (!m) throw Error('绳路或关节连接点请写 A质心、A局部点(x,y,z)m 或 固定点(x,y,z)m。')
  if (m[2] === '局部点') return { body: m[1], local: vector(m[3]) }
  if (m[3]) throw Error('每个连接点只能给出一个位置。')
  return { body: m[1] }
}

function splitFields(source: string) {
  let begin = 0
  const parts: string[] = [],
    stack: string[] = []
  for (const [i, c] of source.split('').entries()) {
    if (c === '(' || c === '[') stack.push(c)
    else if (c === ')' || c === ']') {
      if (stack.pop() !== (c === ')' ? '(' : '[')) throw Error('绳路和关节的括号须成对使用。')
    } else if (!stack.length && (c === ',' || c === '、')) {
      parts.push(source.slice(begin, i))
      begin = i + 1
    }
  }
  if (stack.length) throw Error('绳路和关节缺少闭括号。')
  return [...parts, source.slice(begin)]
}
function wheelOrPoint(token: string): RopePoint {
  if (!/轮/.test(token)) return endpoint(token)
  const m = token.match(/^(固定轮|定滑轮|固定滑轮|[A-J甲乙丙丁](?:质心)?滑轮)([^[]*)\[([^\[\]]+)\]$/)
  if (!m) throw Error('请用“固定轮(0,2,0)m[半径0.5m,轴向(0,0,1),反绕]”或注明物体和局部轮心。')
  const spec = splitFields(m[3])
  const size = spec.find((v) => v.startsWith('半径')),
    axis = spec.find((v) => /^(轴向|轮轴)/.test(v))
  const direction = spec.find((v) => /^(正绕|反绕)$/.test(v))
  if (spec.length !== 3 || !size || !axis || !direction)
    throw Error('滑轮请各给一次半径、轴向、绕向（正绕或反绕）。不支持轮槽摩擦或绕多圈。')
  const node: RopePoint = {
    radius: metres(size.replace(/^半径[为=:]?/, '')),
    axis: vector(axis.replace(/^(轴向|轮轴)[为=:]?/, ''), true),
    sense: direction === '正绕' ? 1 : -1,
  }
  if (/^(固定|定滑)/.test(m[1])) node.anchor = vector(m[2])
  else {
    node.body = m[1][0]
    if (m[1].includes('质心')) {
      if (m[2]) throw Error('质心滑轮不能重复给出局部偏移。')
    } else node.local = vector(m[2])
  }
  return node
}
function ropeLength(value: string) {
  if (!value.includes('π')) return metres(value)
  // Small unit-bearing grammar, never evaluate input as an expression.
  const m = value.match(
    /^\((\d+(?:\.\d+)?)\+(\d+(?:\.\d+)?)?π(?:\/(\d+(?:\.\d+)?))?\)(m|mm|cm|米|毫米|厘米)$/,
  )
  if (!m || m[3] === '0') throw Error('含圆弧的长度可写 (4+0.5π)m 或 (4+π/2)m。')
  return (Number(m[1]) + (Math.PI * Number(m[2] ?? 1)) / Number(m[3] ?? 1)) * lengthUnit[m[4]]
}
// Each route or joint occupies one punctuation-delimited clause. Preserve the
// unconsumed text so the general quantity scanner can reject extra conditions.
function constraints(source: string) {
  const ropes: Rope3[] = [],
    joints: Joint3[] = [],
    fit: number[] = []
  const clean = source.replace(/[^;。]+/g, (clause) => {
    const m = clause.match(/^(绳路|弹性绳路|铰链|球铰|定长连杆)(?::|为|连接|=)?(.+)$/)
    if (!m) return clause
    const [path, ...fields] = splitFields(m[2])
    const rope = m[1].endsWith('绳路')
    const ends = path.split(/→|->|与|和/).map(rope ? wheelOrPoint : endpoint)
    if (rope) {
      const len = fields.find((v) => /^(绳长|原长|初始刚好绷紧|初始恰好绷紧)/.test(v))
      const spring = fields.find((v) => /^(?:整体)?劲度系数/.test(v))
      if (!len || fields.length !== (spring ? 2 : 1))
        throw Error('请在每条绳路后指定绳长，例如“绳路：A质心→固定点(0,1,0)m，绳长1m”。')
      const k = spring?.match(new RegExp('^(?:整体)?劲度系数[为=:]?(' + number + ')N/m$'))
      if (!k && (spring || m[1] === '弹性绳路' || len.startsWith('原长')))
        throw Error('弹性绳请写明整体劲度系数，单位 N/m。')
      const exact = /^初始(?:刚好|恰好)绷紧$/.test(len)
      if (exact && spring) throw Error('弹性绳须给出实际原长。')
      if (exact) fit.push(ropes.length)
      ropes.push({
        id: '绳路' + (ropes.length + 1),
        points: ends,
        length: exact ? 0 : ropeLength(len.replace(/^(绳长|原长)[为=:]?/, '')),
        ...(k ? { k: Number(k[1]) } : {}),
      })
    } else {
      if (ends.length !== 2 || !ends[0].body) throw Error('关节须给出两个端点，第一端要连接物体。')
      const [a, b] = ends
      const kind = m[1] === '定长连杆' ? 'rod' : m[1] === '球铰' ? 'ball' : 'hinge'
      const j: Joint3 = {
        id: '关节' + (joints.length + 1),
        kind,
        a: a.body!,
        b: b.body,
        localA: a.local,
        localB: b.local,
        anchor: b.anchor,
      }
      if (kind === 'rod' && fields.length === 1 && fields[0].startsWith('杆长'))
        j.length = metres(fields[0].replace(/^杆长[为=:]?/, ''))
      else if (kind === 'hinge' && fields.length === 1 && fields[0].startsWith('铰轴'))
        j.axisA = j.axisB = vector(fields[0].replace(/^铰轴[为=:]?/, ''), true)
      else if (kind !== 'ball' || fields.length)
        throw Error('定长连杆请注明杆长，铰链请注明铰轴，球铰只需两个端点。')
      joints.push(j)
    }
    return ''
  })
  return { clean, ropes, joints, fit }
}

export function spatialExtras(text: string) {
  const start = text.search(/求|计算|问|试确定/)
  const { clean, ropes, joints, fit } = constraints(start < 0 ? text : text.slice(0, start))
  const tail = start < 0 ? '' : text.slice(start)
  let head = clean
  function scalar(label: string, unit: string) {
    const pattern = new RegExp(
      '(^|[,;。、])(?:' + label + ')[为=:]?(' + number + ')(' + unit + ')(?=[,;。、]|$)',
      'g',
    )
    let value: number | undefined
    head = head.replace(pattern, (_all, separator: string, n: string, u: string) => {
      if (value !== undefined) throw Error('接触参数有重复，请给出每一项的唯一数值。')
      value = Number(n) * (lengthUnit[u] ?? 1)
      return separator
    })
    return value
  }
  const len = 'mm|cm|m|毫米|厘米|米'
  const rollingResistance = scalar('滚阻力臂|滚动阻力(?:的?力)?臂', len)
  if (/滚阻|滚动阻力|滚动摩擦/.test(head))
    throw Error('滚动阻力请写“滚阻力臂 2 mm”，不能用无量纲摩擦因数代替长度。')
  let material: Material3 | undefined
  const model = /(^|[,;。、])(?:采用)?(线性|赫兹|Hertz)(?:材料)?压缩(?:模型)?(?=[,;。、]|$)/i
  const mode = head.match(model)
  if (mode) {
    head = head.replace(model, '$1')
    const law = mode[2] === '线性' ? 'linear' : 'hertz'
    const stiffness = scalar('(?:法向)?刚度', law === 'linear' ? 'N/m' : 'N/m\\^?1[.·]5')
    const damping = scalar('阻尼系数', 's/m')
    const maxCompression = scalar('允许压缩上限|压缩上限|最大允许压缩量?', len)
    if (stiffness === undefined || damping === undefined || maxCompression === undefined)
      throw Error(
        '请注明材料刚度（' + (law === 'linear' ? 'N/m' : 'N/m^1.5') + '）、阻尼系数（s/m）和压缩上限（m）。',
      )
    if (rollingResistance) throw Error('材料压缩模型不能同时指定滚阻力臂。')
    material = { law, stiffness, damping, maxCompression }
  }
  if (/刚度|阻尼系数|材料|形变|压缩|赫兹|Hertz|软接触|柔性碰撞/i.test(head))
    throw Error('材料接触请单独注明线性压缩或赫兹压缩，并给出刚度、阻尼系数和压缩上限。')
  if (/绳|铰|关节|连杆|锚点|固定点|局部点/.test(head))
    throw Error('请把绳路或关节单独写成一句，明确各端点和几何条件，或用空间模型表单搭建。')
  return { raw: head + tail, ropes, joints, material, rollingResistance, fit }
}
