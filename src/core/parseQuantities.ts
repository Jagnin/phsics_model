type Dimension =
  | 'mass'
  | 'length'
  | 'time'
  | 'speed'
  | 'acceleration'
  | 'gravity'
  | 'angle'
  | 'force'
  | 'mu'
  | 'muStatic'
  | 'resistance'
  | 'voltage'
  | 'index'
  | 'area'
  | 'restitution'
  | 'density'
  | 'volume'
  | 'strands'
  | 'efficiency'
  | 'temperature'
  | 'specificHeat'
  | 'stiffness'
  | 'finalSpeed'
  | 'impulse'
  | 'torque'
  | 'inertia'
  | 'spin'

const units: [Dimension, number, string][] = [
  ['mass', 1, 'kg 千克 公斤'],
  ['mass', 0.001, 'g 克'],
  ['mass', 1000, '吨 t'],
  ['length', 1, 'm 米'],
  ['length', 0.01, 'cm 厘米'],
  ['length', 0.001, 'mm 毫米'],
  ['length', 1000, 'km 千米 公里'],
  ['time', 1, 's 秒钟 秒'],
  ['time', 60, 'min 分钟'],
  ['time', 0.001, 'ms 毫秒'],
  ['time', 3600, 'h 小时'],
  ['speed', 1, 'm/s 米/秒 米每秒'],
  ['speed', 1 / 3.6, 'km/h 千米/小时 公里/小时 千米每小时 公里每小时'],
  ['speed', 0.01, 'cm/s 厘米/秒'],
  ['acceleration', 1, 'm/s2 米/秒2 米每二次方秒 米每秒平方 米/秒平方 N/kg 牛/千克'],
  ['angle', 1, '° 度 deg'],
  ['angle', 180 / Math.PI, 'rad 弧度'],
  ['spin', 1, 'rad/s rad·s-1 弧度每秒 弧度/秒'],
  ['spin', Math.PI / 180, '°/s 度/秒 度每秒'],
  ['spin', Math.PI / 30, 'rpm r/min 转/分 转/分钟 转每分钟'],
  ['spin', Math.PI * 2, 'r/s 转/秒 转每秒'],
  ['torque', 1, 'N·m N⋅m N*m Nm 牛·米 牛米 牛顿米 牛顿·米'],
  ['torque', 0.01, 'N·cm N⋅cm N*cm Ncm'],
  ['torque', 1000, 'kN·m kN⋅m kN*m kNm'],
  ['inertia', 1, 'kg·m2 kg⋅m2 kg*m2 kgm2 千克米平方 千克·米2'],
  ['inertia', 1e-7, 'g·cm2 g⋅cm2 g*cm2 gcm2'],
  ['force', 1, 'N 牛顿 牛'],
  ['force', 1000, 'kN 千牛'],
  ['impulse', 1, 'N·s N⋅s N*s Ns kg·m/s kg*m/s 牛秒 牛·秒 牛顿秒'],
  ['resistance', 1, 'Ω 欧姆 欧 ohm'],
  ['resistance', 1000, 'kΩ 千欧 千欧姆'],
  ['voltage', 1, 'V 伏特 伏'],
  ['area', 1, 'm2 平方米'],
  ['area', 1e-4, 'cm2 平方厘米'],
  ['area', 1e-6, 'mm2 平方毫米'],
  ['volume', 1, 'm3 立方米'],
  ['volume', 1e-6, 'cm3 立方厘米 mL 毫升'],
  ['volume', 1e-3, '升 L'],
  ['density', 1, 'kg/m3 千克/立方米'],
  ['density', 1000, 'g/cm3 克/立方厘米'],
  ['strands', 1, '股 段'],
  ['efficiency', 0.01, '%'],
  ['temperature', 1, '°C 摄氏度'],
  ['specificHeat', 1, 'J/(kg·°C) J/(kg·K) J/(kg°C) J/(kg*K) J/(kg*°C) 焦耳/(千克·摄氏度)'],
  ['specificHeat', 1000, 'kJ/(kg·°C) kJ/(kg·K)'],
  ['stiffness', 1, 'N/m 牛/米 牛顿/米'],
  ['stiffness', 100, 'N/cm 牛/厘米'],
]
// Longest match first: 5m/s² must never become a length followed by unparsed text.
const lookup = units
  .flatMap(([dim, scale, names]) => names.split(' ').map((name) => ({ name, dim, scale })))
  .sort((a, b) => b.name.length - a.name.length)

// Only translate numerals immediately followed by a physical unit. Leave words such as
// “一个” and “第三题” intact. Ambiguous long or compound numbers require Arabic digits.
function numeral(token: string, position: number, text: string) {
  const rest = text.slice(position + token.length)
  if (!lookup.some((unit) => rest.startsWith(unit.name))) return token
  const normal = token.replace(/两/g, '二').replace(/〇/g, '零')
  const [whole, fraction] = normal.split('点')
  const digits = (s: string) => Array.from(s, (c) => '零一二三四五六七八九'.indexOf(c)).join('')
  if (
    !/^(?:[零一二三四五六七八九]|[一二三四五六七八九]?十[一二三四五六七八九]?)(?:点[零一二三四五六七八九]+)?$/.test(
      normal,
    )
  ) {
    throw new Error('请把“' + token + '”换成阿拉伯数字，并标清单位。')
  }
  const [tens, ones] = whole.split('十')
  const value = ones === undefined ? digits(tens) : (digits(tens) || '1') + (digits(ones) || '0')
  return fraction ? value + '.' + digits(fraction) : value
}

const labels: [RegExp, Dimension, string][] = [
  [/(重力加速度|(?:^|[^a-zA-Z])g|取g)$/, 'gravity', '重力加速度 g 应用 m/s²'],
  [/(角速度|转速|ω)$/, 'spin', '角速度应使用 rad/s 或转/分'],
  [/(力矩|转矩|扭矩|τ)$/, 'torque', '力矩应使用 N·m'],
  [/转动惯量$/, 'inertia', '转动惯量应使用 kg·m²'],
  [/(加速度|(?:^|[^a-zA-Z])a)$/, 'acceleration', '加速度应使用 m/s²'],
  [/(质量|质量为|(?:^|[^a-zA-Z])m)$/, 'mass', '质量应使用 kg 或 g'],
  [/(速度|速率|初速|(?:^|[^a-zA-Z])v)$/, 'speed', '速度应使用 m/s 或 km/h'],
  [/(倾角|夹角|入射角|角度|仰角|俯角|θ)$/, 'angle', '角度应使用度（°）'],
  [/(时间|时长|(?:^|[^a-zA-Z])t)$/, 'time', '时间应使用秒等时间单位'],
  [/(高度|高|半径|长度|水深|深度|位移|路程|距离)$/, 'length', '长度应使用 m 或 cm'],
  [/(受力|拉力|推力|阻力|合力|外力|牵引力|恒力|摩擦力|(?:^|[^a-zA-Z])F)$/, 'force', '力应使用 N'],
  [/静摩擦(?:因数|系数)$|μs$/, 'muStatic', '静摩擦因数无单位'],
  [/(摩擦因数|摩擦系数|μ|μk)$/, 'mu', '动摩擦因数无单位'],
  [/恢复系数$/, 'restitution', '恢复系数无单位'],
  [/(折射率|(?:^|[^A-Za-z])n)$/, 'index', '折射率无单位'],
  [/电压$/, 'voltage', '电压应使用 V'],
  [/电阻(?:值)?$/, 'resistance', '电阻应使用 Ω'],
  [/面积$/, 'area', '面积应使用 m²'],
  [/体积$/, 'volume', '体积应使用 m³'],
  [/密度$/, 'density', '密度应使用 kg/m³'],
  [/(承重绳段数|承重股数)$/, 'strands', '承重段数为整数'],
  [/(机械效率|效率|η)$/, 'efficiency', '效率应使用百分数或 0 到 1 之间的小数'],
  [/比热容$/, 'specificHeat', '比热容应使用 J/(kg·℃)'],
  [/(温度|初温)$/, 'temperature', '温度应使用 ℃'],
  [/劲度系数$/, 'stiffness', '劲度系数应使用 N/m'],
  [/冲量$/, 'impulse', '冲量应使用 N·s'],
]
export type Reading = {
  dim: Dimension
  value: number
  before: string
  after: string
  start: number
  end: number
}

export class Readings {
  private remaining: Reading[]
  constructor(values: Reading[]) {
    this.remaining = [...values]
  }
  has(dim: Dimension) {
    return this.remaining.some((r) => r.dim === dim)
  }
  list() {
    return this.remaining.slice()
  }
  drain() {
    return this.remaining.splice(0)
  }
  all(dim: Dimension) {
    const out = this.remaining.filter((q) => q.dim === dim)
    this.remaining = this.remaining.filter((q) => q.dim !== dim)
    return out
  }
  one(dim: Dimension): Reading | undefined {
    const found = this.all(dim)
    if (found.length > 1)
      throw new Error('存在多个同类物理量，请明确各自所属的物体或时间段，改用结构化输入。')
    return found[0]
  }
  take(dim: Dimension) {
    return this.one(dim)?.value
  }
  // Semicolons separate object descriptions. Consume global quantities before partitioning.
  groups(text: string) {
    let end = -1
    const parts = []
    for (const clause of text.split(';')) {
      end += 1 + clause.length
      const values = this.remaining.filter((r) => r.start < end)
      this.remaining = this.remaining.filter((r) => r.start >= end)
      if (values.length) parts.push({ clause, fields: new Readings(values) })
    }
    if (parts.length < 2) throw new Error('请按物体分别描述所有属性，在两个物体的条件之间用分号“；”隔开。')
    return parts
  }
  done() {
    if (this.remaining.length)
      throw new Error('有条件未能对应到当前模型。请检查单位，并用结构化输入标明每个量的作用。')
  }
}

// Trig data describe the given incline, not additional independent angles.
// Keep the question unchanged and replace only the numeric angle in the model.
function slopeFacts(normalized: string) {
  if (!/斜面|斜坡|坡道|山坡|坡角/.test(normalized) || !/(?:sin|cos)/i.test(normalized))
    return { input: normalized }
  const terms = new Map<string, number>()
  const expected: number[] = []
  const input = normalized.replace(
    /(sin|cos)\(?(\d+(?:\.\d+)?[°度]|[αθ])\)?(?:=|≈)(\d+(?:\.\d+)?|\.\d+)(?=[,;。)?]|$|sin|cos)/gi,
    (_, name: string, angle: string, value: string) => {
      const k = name.toLowerCase()
      if (terms.has(k)) throw Error('请只提供同一个斜面的正弦和余弦值。')
      terms.set(k, Number(value))
      if (!/[αθ]/.test(angle)) expected.push(parseFloat(angle))
      return ''
    },
  )
  const sin = terms.get('sin'),
    cos = terms.get('cos')
  if (
    !sin ||
    !cos ||
    sin >= 1 ||
    cos >= 1 ||
    /(?:sin|cos)/i.test(input) ||
    Math.abs(Math.hypot(sin, cos) - 1) > 0.001
  )
    throw Error('请核对同一倾角的 sin 和 cos，两者无单位，平方和应为 1。')
  const equivalent = (Math.atan2(sin, cos) * 180) / Math.PI
  return {
    input,
    apply: (values: Reading[]) => {
      const angles = values.filter((r) => r.dim === 'angle')
      if (
        angles.length !== 1 ||
        expected.some((a) => Math.abs(a - angles[0].value) > 1e-7) ||
        Math.abs(angles[0].value - equivalent) > 0.3
      )
        throw Error('请给出唯一的斜面倾角，并检查 sin、cos 是否与该倾角一致。')
      angles[0].value = equivalent
    },
  }
}

export function extract(question: string) {
  const normalized = question
    .replace(/([×*]10)([⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, '$1^$2')
    .normalize('NFKC')
    // Scores and numbered requests are not measurements. Preserve every request.
    .replace(/^\s*\d{1,3}\s*[.、]\s*\(\s*\d+\s*分\s*\)/, '')
    .replace(/\(\s*\d{1,2}\s*\)(?=\s*(?:求|试求|计算|问|试确定))/g, '。')
    .replace(/(?<=求[：:]?)\s*\(1\)/g, '')
    .replace(/([。;?])\s*\(\d{1,2}\)(?=[\u4e00-\u9fffA-H])/g, '$1求')
    .replace(/\s+/g, '')
    .replace(/[−–]/g, '-')
    .replace(/[零〇一二三四五六七八九十两][零〇一二三四五六七八九十两点百]*/g, numeral)
    .replace(/([0-9.]+)[×*]10\^([+-]?\d+)/g, '$1e$2')
    .replace(/\^([23])/g, '$1')
    .replace(/m[·⋅]s-([12])/g, (_, p: string) => (p === '2' ? 'm/s2' : 'm/s'))
    .replace(/(?<![a-zA-Z\d·⋅*])([nRrvVUμm])_?\d+(?=[=为是分别、和与,])/g, '$1')
    .replace(/(?:大小|分别)?(?:等于|[为是取约=:]){1,4}(?=[+\-.\d])/g, '=')
    // The same separator works for “A质量…,B质量…” and “甲车…；乙车…”.
    .replace(
      /[,。](?=(?:物体|小车|物块|滑块|砝码|小球)?[A-H甲乙丙丁戊己庚辛](?:车|球|块)?的?(?:质量|初位置|初始位置|初坐标|位于x))/g,
      ';',
    )
  const { input, apply } = slopeFacts(normalized)
  const numbers = /[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?/gi
  const values: Reading[] = []
  let match
  while ((match = numbers.exec(input))) {
    const before = input.slice(Math.max(0, match.index - 24), match.index).replace(/=$/, '')
    const label = labels.find(([pattern]) => pattern.test(before))
    const suffix = input.slice(numbers.lastIndex)
    if (/第$/.test(before) && /^次(?:碰撞|相撞|正碰|冲量|撤力|反弹|剪绳)/.test(suffix)) continue
    const unit = lookup.find(({ name }) => suffix.startsWith(name))
    let dim = unit?.dim
    if (
      dim === 'speed' &&
      (/落地速[度率]$/.test(before) ||
        (/达到$/.test(before) && !/^(?:时|后|就|立即|,)/.test(suffix.slice(unit?.name.length ?? 0))))
    ) {
      throw new Error('请用“初速度”和“末速度”明确数值的含义。')
    }
    if (!unit && !label && values.at(-1)?.dim === 'index' && /[、和及与]$/.test(before)) dim = 'index'
    if (label) {
      const [, expected, hint] = label
      if (expected === 'gravity' && (!unit || dim === 'acceleration')) dim = expected
      if (!unit && (expected === 'speed' || expected === 'spin') && Number(match[0]) === 0) dim = expected
      if (!unit && ['index', 'mu', 'muStatic', 'restitution', 'strands', 'efficiency'].includes(expected))
        dim = expected
      if (dim !== expected) throw new Error('请核对量纲，' + hint + '。')
    }
    if (!unit && !label && Number(match[0]) === 0 && /(?:位置|坐标|[xy])$/.test(before)) dim = 'length'
    const tail = suffix.slice(unit?.name.length ?? 0)
    if (
      !dim ||
      (/^[a-zA-Z0-9/·^²³×*]/.test(tail) && !/^[A-H](?=车|球|受到|施加|受|改为|改受|滑出|撤去)/.test(tail))
    ) {
      throw new Error('无法确认数值 ' + match[0] + ' 的单位。请补全单位，摩擦因数等无量纲量需标注名称。')
    }
    if (dim === 'speed' && /末速[度率]?$/.test(before)) dim = 'finalSpeed'
    const value = Number(match[0]) * (unit?.scale ?? 1)
    if (!Number.isFinite(value)) throw new Error('数值超出可计算范围。')
    numbers.lastIndex += unit?.name.length ?? 0
    values.push({
      dim,
      value,
      before,
      after: input.slice(numbers.lastIndex, numbers.lastIndex + 16),
      start: match.index,
      end: numbers.lastIndex,
    })
  }
  apply?.(values)
  return { input, quantities: new Readings(values) }
}
