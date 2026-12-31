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
    throw Error(direction ? '铰轴请用无量纲向量 (X,Y,Z) 表示。' : '请按 (X,Y,Z)m 给连接点的坐标。')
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

// Each route or joint occupies one punctuation-delimited clause. Preserve the
// unconsumed text so the general quantity scanner can reject extra conditions.
function constraints(source: string) {
  const ropes: Rope3[] = [],
    joints: Joint3[] = []
  const clean = source.replace(/[^;。]+/g, (clause) => {
    const m = clause.match(/^(绳路|铰链|球铰|定长连杆)(?::|为|连接|=)?(.+)$/)
    if (!m) return clause
    const [path, ...fields] = m[2].split(/,(?![^()]*\))/)
    const ends = path.split(/→|->|与|和/).map(endpoint)
    if (m[1] === '绳路') {
      if (fields.length !== 1 || !fields[0].startsWith('绳长'))
        throw Error('请在每条绳路后指定绳长，例如“绳路：A质心→固定点(0,1,0)m，绳长1m”。')
      ropes.push({
        id: '绳路' + (ropes.length + 1),
        points: ends,
        length: metres(fields[0].replace(/^绳长[为=:]?/, '')),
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
  return { clean, ropes, joints }
}

export function spatialExtras(text: string) {
  const start = text.search(/求|计算|问|试确定/)
  const { clean, ropes, joints } = constraints(start < 0 ? text : text.slice(0, start))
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
  return { raw: head + tail, ropes, joints, material, rollingResistance }
}
