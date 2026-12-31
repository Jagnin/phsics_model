import type { Answer, ExamReport } from './types'

/** SI units. Positive Bz points out of the page. ω is a magnitude; its sign is set by rotation. */
export interface CyclotronInput {
  m: number
  q: number
  Bz: number
  E: number
  k: number
  omega: number
  rotation: 'cw' | 'ccw'
  ratio?: number
}

function guard(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

/**
 * In complex coordinates u=vx+i vy and s=+1 for ccw,
 * m u' + (k+i q Bz)u = q E exp(i s ω t). The homogeneous term decays for k>0.
 * The half-line ω≥0 matters for reverse rotation and for broad resonances.
 */
export function cyclotronResponse(input: CyclotronInput) {
  guard(
    Object.keys(input).every((key) => ['m', 'q', 'Bz', 'E', 'k', 'omega', 'rotation', 'ratio'].includes(key)),
    '有稳态模型以外的参数。',
  )
  const { m, q, Bz, E, k, omega, rotation, ratio = 0.5 } = input
  guard([m, q, Bz, E, k, omega, ratio].every(Number.isFinite), '请使用有限的 SI 数值。')
  guard(
    m > 0 && q !== 0 && Bz !== 0 && E > 0 && k > 0 && omega >= 0,
    '质量、电场幅值、阻力系数必须为正，电荷和磁场不能为零，角速度大小不能为负。',
  )
  guard(rotation === 'cw' || rotation === 'ccw', '请指定电场旋向 cw 或 ccw。')
  guard(ratio > 0 && ratio < 1, '功率阈值应在最大功率的 0 与 1 倍之间。')
  const s = rotation === 'ccw' ? 1 : -1
  const c = -s * q * Bz
  const drive = Math.abs(q) * E
  const omega0 = Math.abs(c) / m
  const omegaPeak = Math.max(0, c / m)
  const speed = (w: number) => drive / Math.hypot(k, m * w - c)
  const v = speed(omega)
  const vMax = speed(omegaPeak)
  const P = k * v * v
  const PMax = k * vMax * vMax
  // D = k² + (mω − c)². Solve D ≤ min(D)/ratio. Rationalize the
  // counter-rotating upper endpoint instead of subtracting near-equal roots.
  const floor = Math.max(0, -c)
  const excess = Math.hypot(k, floor) * Math.sqrt((1 - ratio) / ratio)
  const radius = Math.hypot(floor, excess)
  const omega1 = Math.max(0, (c - radius) / m)
  const omega2 = (c < 0 ? excess * (excess / (radius - c)) : c + radius) / m
  const bandwidth = omega2 - omega1
  const result = { omega0, v, omegaPeak, vMax, P, PMax, omega1, omega2, bandwidth }
  guard(
    Object.values(result).every(Number.isFinite) && Math.min(omega0, v, vMax, P, PMax, bandwidth) > 0,
    '参数超出稳态响应的数值范围，请检查量级。',
  )
  const relativePower = (w: number) => (speed(w) / vMax) ** 2
  guard(
    P <= PMax * (1 + 1e-10) &&
      Math.abs(relativePower(omega2) / ratio - 1) < 1e-7 &&
      (omega1 > 0
        ? Math.abs(relativePower(omega1) / ratio - 1) < 1e-7
        : relativePower(0) >= ratio * (1 - 1e-7)),
    '频带端点的功率复核未通过，参数的量级差过大。',
  )
  return result
}

type Variable = 'm' | 'q' | 'B' | 'E' | 'k' | 'omega'
type Quantity = { symbol: string; value?: number }
type Parameters = Record<Variable, Quantity>
const normalise = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/\\(?:mathrm|text|operatorname)\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:d?frac)\{(\d+)\}\{(\d+)\}/g, '$1/$2')
    .replace(/\\(?:var)?omega(?![a-zA-Z])/g, 'ω')
    .replace(/\\Omega(?![a-zA-Z])/g, 'Ω')
    .replace(
      /\\(?:alpha|beta|gamma|lambda|mu)(?![a-zA-Z])/g,
      (t) => ({ '\\alpha': 'α', '\\beta': 'β', '\\gamma': 'γ', '\\lambda': 'λ', '\\mu': 'μ' })[t] || t,
    )
    .replace(/\\(?:cdot|times)/g, '·')
    .replace(/\\(?:geq?|geqslant)\b/g, '≥')
    .replace(/\\(?:left|right)|\\[,;!]|[\s$`]/g, '')
    .replace(/[−–—﹣]/g, '-')
    .replace(/[∗×*]/g, '·')
    .replace(/[→⇒]/g, '到')
    .replace(/\^?\{?\\circ\}?/g, '°')
    .replace(/[{}]/g, '')
    .replace(/_/g, '')
    .replace(/电荷量的大小/g, '电荷量大小')
const numberPattern = String.raw`[+\-]?(?:\d+(?:\.\d+)?|\.\d+)(?:(?:[eE][+\-]?|·10\^?\(?[+\-]?)\d+\)?)?`
const units: Record<Variable, Record<string, number>> = {
  m: { kg: 1, g: 1e-3, mg: 1e-6, 千克: 1, 克: 1e-3 },
  q: { C: 1, mC: 1e-3, μC: 1e-6, uC: 1e-6, nC: 1e-9, pC: 1e-12, 库仑: 1 },
  B: { T: 1, mT: 1e-3, μT: 1e-6, uT: 1e-6, 特斯拉: 1 },
  E: { 'V/m': 1, 'N/C': 1, 'kV/m': 1e3, 'V·m^-1': 1, 'N·C^-1': 1 },
  k: { 'kg/s': 1, 'N·s/m': 1, 'Ns/m': 1, 'kg·s^-1': 1, 'N/(m/s)': 1 },
  omega: { 'rad/s': 1, 's^-1': 1, 'rad·s^-1': 1, '弧度/秒': 1 },
}
const labels: Record<Variable, string> = {
  m: '质量',
  q: '电荷量',
  B: '磁感应强度',
  E: '电场幅值',
  k: '线性阻力系数',
  omega: '电场角速度',
}
const symbols: Record<Variable, string> = { m: 'mM', q: 'qeQ', B: 'B', E: 'E', k: 'kKbαβγλ', omega: 'ωΩ' }
const greek: Record<string, string> = {
  ω: '\\omega',
  Ω: '\\Omega',
  α: '\\alpha',
  β: '\\beta',
  γ: '\\gamma',
  λ: '\\lambda',
}
function latex(name: string) {
  return (greek[name[0]] ?? name[0]) + (name.length > 1 ? '_{' + name.slice(1) + '}' : '')
}

function numeric(raw: string, key: Variable, chargeSign: number) {
  const digits = raw.match(new RegExp('^' + numberPattern))?.[0]
  guard(digits, '请检查' + labels[key] + '的数值。')
  const unit = raw.slice(digits.length)
  const scale = unit ? units[key][unit] : 1
  guard(typeof scale === 'number', labels[key] + '的单位与物理量不符。')
  const n = Number(digits.replace(/·10\^?\(?/, 'e').replace(')', '')) * scale
  guard(Number.isFinite(n), '请检查' + labels[key] + '的量级。')
  if (key === 'q') {
    guard(
      n !== 0 && !(n < 0 && chargeSign === 1) && !(/^\+/.test(raw) && chargeSign === -1),
      '电荷量与粒子电性冲突。',
    )
    return Math.abs(n)
  }
  guard(key === 'omega' ? n >= 0 : n > 0, labels[key] + (key === 'omega' ? '不能为负。' : '必须为正。'))
  return n
}

const prefixes: Record<Variable, string> = {
  m: '质量|粒子质量',
  q: '电荷量|电荷|带电量|荷量|电量|带(?:有)?(?:正|负)电荷',
  B: '磁感应强度|(?:匀强)?磁场(?:强度|幅值)?',
  E: '电场强度|场强|幅值|振幅|(?:旋转|转动|圆偏振)?电场(?:幅值|振幅)?',
  k: '阻力系数|阻尼系数|比例系数',
  omega: '电场(?:旋转|转动)?(?:的)?角速度|以角速度',
}

function readQuantities(t: string, chargeSign: number, dragName?: string) {
  // Remove only parsed values. Leftover dimensioned numbers or unexpected equations
  // are evidence of additional data, not permission to ignore a condition.
  let residue = t
  const entries: Parameters = {} as Parameters
  for (const key of Object.keys(labels) as Variable[]) {
    const prefix = `(?:${prefixes[key]})(?:的)?(?:大小|幅值)?(?:恒定|恒)?(?:等于|为|是|取|=|:)?`
    const token = `[${symbols[key]}]0?`
    const unit = Object.keys(units[key])
      .sort((a, b) => b.length - a.length)
      .map((u) => u.replace(/[()^]/g, '\\$&'))
      .join('|')
    const literal = `(?:${numberPattern})(?:${unit})?`
    const defs = [...t.matchAll(new RegExp(`${prefix}([+-]?${token}|${literal})`, 'g'))]
    const assigned = [...t.matchAll(new RegExp(`(?<![a-zA-Z])([+-]?${token})=(${literal})`, 'g'))]
    const names = defs.map((f) => f[1]).filter((n) => !/\d/.test(n[0]) && !/^[+-]?[.\d]/.test(n))
    for (const a of assigned) names.push(a[1])
    if (key === 'k' && dragName) names.push(dragName)
    for (const name of names) {
      if (key === 'q')
        guard(
          !(name.startsWith('-') && chargeSign > 0) && !(name.startsWith('+') && chargeSign < 0),
          '粒子电性与电荷符号冲突。',
        )
      else guard(!name.startsWith('-'), labels[key] + '须采用正的大小。')
    }
    const choices = new Set(names.map((n) => n.replace(/^[+-]/, '')))
    guard(choices.size <= 1, labels[key] + '出现多个符号，请明确参数。')
    const readings: number[] = []
    for (const match of [...assigned, ...defs]) {
      const raw = match[2] ?? match[1]
      if (!/^[+\-]?[.\d]/.test(raw)) continue
      const next = t.slice(match.index! + match[0].length)
      guard(
        !/^[a-zA-Z0-9μ\.\/+·^()倍-]/.test(next.replace(/^\.(?!\d)|^\)/, '')),
        labels[key] + '的单位或表达式暂不能识别。',
      )
      readings.push(numeric(raw, key, chargeSign))
      residue = residue.replace(match[0], '')
    }
    guard(
      readings.every((v) => v === readings[0]),
      labels[key] + '的不同取值相互冲突。',
    )
    guard(
      choices.size || readings.length || key === 'omega',
      '缺少可识别的' + labels[key] + '，请给出其符号或 SI 数值。',
    )
    const symbol = choices.values().next().value ?? symbols[key][0]
    entries[key] = { symbol, value: readings[0] }
  }
  return { params: entries, residue }
}

function readSign(t: string) {
  const negative =
    /负(?:电荷|电粒子|离子|粒子)|带负电|(?<!正)电子|(?:电荷量|电荷|带电量|荷量|电量|[qQ]=)(?:为|是|=)?-/.test(
      t,
    )
  const positive =
    /正(?:电子|电荷|电粒子|离子|粒子)|质子|带正电|(?:电荷量|电荷|带电量|荷量|电量|[qQ]=)(?:为|是|=)?\+/.test(
      t,
    )
  guard(positive !== negative, '请唯一指定粒子的正负电性，如电子、正离子或带负电的粒子。')
  const into = /(?:向|朝)(?:纸面|纸内|屏幕|平面)?(?:里|内)|穿入纸面|入纸面|指向纸内|⊗/.test(t)
  const out = /(?:向|朝)(?:纸面|屏幕|平面)?外|穿出纸面|出纸面|指向纸外|⊙/.test(t)
  guard(into !== out, '请明确磁场是垂直纸面向里还是向外。')
  const cw = /顺时针/.test(t),
    ccw = /逆时针|反时针/.test(t)
  guard(
    cw !== ccw && !/(?:非|不|不是|并非)(?:顺时针|逆时针|反时针)/.test(t),
    '请明确旋转电场的唯一旋向（顺时针或逆时针）。',
  )
  const sign = negative ? -1 : 1
  const bz = into ? -1 : 1
  return { sign, bz, cw, co: (cw ? 1 : -1) * sign * bz > 0 }
}

function threshold(t: string) {
  const digits = '零一二三四五六七八九十'
  const choices: { n: number; d: number; raw: string }[] = []
  for (const m of t.matchAll(
    /一半|半功率|半高全宽|([二三四五六七八九十])分之([一二三四五六七八九])|(\d+(?:\.\d+)?)%|(\d+)\/(\d+)|(?:P(?:max|最大|0)|最大功率)\/(\d+)|([01]\.\d+)(?:倍|(?=Pmax|P0))/g,
  )) {
    let n = 1,
      d = 2
    if (m[1]) {
      n = digits.indexOf(m[2])
      d = digits.indexOf(m[1])
    } else if (m[3]) {
      n = Number(m[3])
      d = 100
    } else if (m[4]) {
      n = Number(m[4])
      d = Number(m[5])
    } else if (m[6]) d = Number(m[6])
    else if (m[7]) {
      n = Number(m[7])
      d = 1
    }
    choices.push({ n, d, raw: m[0] })
  }
  const band =
    choices.length > 0 ||
    /带宽|频带|半功率|半高全宽|ω[12]|Ω[12]|功率[^。;]{0,36}(?:不小于|不低于|至少|达到|大于|高于|≥|>)/.test(t)
  guard(!band || choices.length, '请给出频带所对应的功率占最大功率的比例，如一半。')
  const { n, d } = choices[0] ?? { n: 1, d: 2 }
  const ratio = n / d
  guard(
    ratio > 0 && ratio < 1 && choices.every((c) => c.n / c.d === ratio),
    '请给出单一的功率阈值，且严格介于 0 和最大功率之间。',
  )
  guard(!choices.length || /功率|Pmax|P0|半高全宽/.test(t), '仅支持按最大功率比例求频带。')
  return {
    ratio,
    ratioTex: ratio === 0.5 ? '\\frac12' : d === 1 ? String(n) : `\\frac{${n}}{${d}}`,
    band,
    residue: choices.reduce((s, m) => s.replace(m.raw, '阈值'), t),
  }
}

function verifyScope(t: string) {
  const clean = t.replace(
    /(?:不计|忽略|不考虑|无|不受|不涉及)(?:求解)?(?:粒子|电子)?(?:的)?(?:重力|重力作用|其他外力|其它外力|电磁波引起的能量变化|辐射损失|半径的问题)/g,
    '',
  )
  guard(
    !/非匀强|非均匀|不均匀|非线性|椭圆|椭偏|线偏振|三维|相对论|附加|还受|兼有|再受|又受|还存在|追加|外加(?:恒|静|一)|电磁波|辐射|恒力|弹力|第二个|相反旋向|正交分量|偏离|不再|突然|停转|另(?:有|加|受|施)|再(?:加|施加)(?:一|恒|额外)|叠加|额外|外力|重力|弹簧|摩擦|碰撞|约束|边界|壁|突变|随(?:时间|位置|速[率度])|依赖|变化的磁场|[电磁]场[^,。;]{0,8}(?:增强|减弱|变化|翻转|反转)|反向旋转|改[成为]|减[为至半]|倍增|倍数|倍[大小]|增大|减小|翻倍|改变(?:磁|电荷|阻)|调节(?:磁|电荷|阻)|改变(?:旋转)?电场(?:的)?(?:强度|大小|方向|幅值)|非匀速|变速旋转|初(?:始|速)|从静止|瞬态|暂态|瞬时|非稳态|交变磁场|有界|不垂直|夹角为(?!定值|锐角)|斜[向入]|周期性|无阻力|忽略阻力|不计阻力|阻力为零|速度的平方|阻力[^,。;]{0,20}(?:平方|二次|等向|同向|相同)|速度[^,。;]{0,10}(?:同向|方向相同)|功率(?:不大于|不高于|不超过|最多|低于|小于|≤|<)/.test(
      clean,
    ),
    '题中有额外的力、变化条件或超出匀强磁场和线性阻力稳态模型的约束。',
  )
  guard(/匀强磁场|均匀磁场|磁场(?:为|是)?(?:均匀|匀强)/.test(t), '需要明确为匀强磁场。')
  guard(
    /稳态|最终|稳定后|长期|足够长|同步|最后|等角速度|相同的角速度|回旋共振/.test(t),
    '请说明研究长期稳态，瞬态响应不适用此模型。',
  )
  guard(/阻尼|阻力/.test(t), '请给出阻力及其与速度的关系。')
  const law = t.match(
    /(?:[fF](?:阻|阻力|d)?(?:大小)?(?:=|为)|阻力(?:大小)?(?:为|等于|=))(-?)([kbKαβγλ]0?)·?v(?![a-zA-Z\d+/\-·^])/,
  )
  const proportional =
    /(?:阻力|阻尼)[^。;]{0,28}(?:(?:与|和)速[率度]v?(?:大小)?成正比|正比于速[率度]|为线性)|线性(?:速度)?(?:阻力|阻尼)/.test(
      t,
    )
  guard(law || proportional, '请给出与速率成正比的阻力，例如大小 f=kv。')
  guard(!/大小(?:为)?[fF]?=?-[kbKαβγλ]·?v/.test(t), '阻力的大小应为正，矢量方向与速度相反。')
  return law?.[2]
}

type Result = ReturnType<typeof cyclotronResponse>
function questions(t: string) {
  const keys = new Set<keyof Result>(),
    missing: string[] = []
  const clean = t.replace(/\(提示:[^)]*\)/g, '').replace(/不涉及求解半径的问题/g, '')
  let continues = false
  for (const block of clean.split(/([;。!?])/)) {
    if (!block) continue
    if (/^[;。!?]$/.test(block)) {
      continues = continues && block === ';'
      continue
    }
    const parts = block.split(/求解?|计算|写出|问|给出|确定/)
    const query: string =
      parts.length > 1
        ? parts.slice(1).join('、')
        : /多少|多大|何时/.test(block) || (continues && /速率|功率|速度|带宽|力|半径/.test(block))
          ? block
          : ''
    continues = !!query
    if (!query) continue
    const found = new Set<keyof Result>()
    if (
      /(?:ω|Ω)0|回旋角速度|固有角速度|自由角速度|自然角速度/.test(query) ||
      (/(?:仅|只|单独|无电场)[^;。]*(?:磁场|洛伦兹力)/.test(block) && /角速度/.test(query))
    )
      found.add('omega0')
    if (/共振(?:时|的|所需)?(?:电场)?角速度|峰值角速度|共振条件/.test(query)) found.add('omegaPeak')
    const bandQuery = /(?:半功率|半高全宽|分之|%|一半|P(?:max|0)|[0-9]倍|\d\/\d)/.test(query)
    const peak =
      /(?:最大|峰值|共振)/.test(query) && !(bandQuery && /不低于|不小于|至少|超过|[≥>]/.test(query))
    const speed = /(?:线速度|速率|(?<!角|加)速度|v)/.test(query)
    if (peak && /角速度|何时|多大时|[Ωω](?![012])/.test(query)) found.add('omegaPeak')
    if (speed) {
      if (
        !peak ||
        /(?<!最大)(?:线速度|速率|v)(?:大小)?[、,和及与]|(?:稳态|最终)(?:线速度|速率|速度)(?:和|及|与)/.test(
          query,
        )
      )
        found.add('v')
      if (peak) found.add('vMax')
    }
    if (/功率|P/.test(query) && !bandQuery) {
      if (!peak || /(?<!最大)功率[和及、,]/.test(query)) found.add('P')
      if (peak) found.add('PMax')
    }
    if (/带宽|频带|半高全宽|[ωΩ]2-[ωΩ]1|[ωΩ]1-[ωΩ]2|频宽|范围的宽度/.test(query)) found.add('bandwidth')
    if (/(?:上限|下限|两端|范围|区间|上下界|[ωΩ]1[与及、和~到][ωΩ]2)/.test(query)) {
      found.add('omega1')
      found.add('omega2')
    }
    if (
      !found.size ||
      /半径|轨迹|周期|相位|方向|角度|夹角|加速度|受力|时间|历时|图像|证明|原因|能量|动能|路程|位移|动量|热量|(?:做|作)功(?!的?功率)|频率(?!带宽)/.test(
        query,
      )
    )
      missing.push('未完整覆盖所求量：' + query.slice(0, 60))
    for (const item of found) keys.add(item)
  }
  guard(keys.size, '请说明要计算的量，例如稳态速率、共振角速度或半功率带宽。')
  return { keys, missing }
}

function solveResponse(
  p: Parameters,
  field: ReturnType<typeof readSign>,
  thresholds: ReturnType<typeof threshold>,
  ask: ReturnType<typeof questions>,
): ExamReport {
  const { co, cw, bz, sign } = field
  const { ratio, ratioTex, band } = thresholds
  const {
    m,
    q,
    B,
    E,
    k,
    omega: w,
  } = Object.fromEntries(Object.entries(p).map(([key, a]) => [key, latex(a.symbol)]))
  const frac = (a: string, b: string) => `\\frac{${a}}{${b}}`
  const magnetic = q + B,
    force = q + E
  const offset = m + w + (co ? '-' : '+') + magnetic
  const D = `${k}^2+(${offset})^2`
  const Dmin = co ? k + '^2' : `${k}^2+(${magnetic})^2`
  const root = `\\sqrt{${D}}`
  const pNumerator = `${k} ${q}^2${E}^2`
  const speed = frac(force, root),
    power = frac(pNumerator, D)
  const natural = frac(magnetic, m)
  const width =
    ratio === 0.5 ? (co ? k : `\\sqrt{2(${magnetic})^2+${k}^2}`) : `\\sqrt{${frac(Dmin, ratioTex)}-${k}^2}`
  const lower = co ? `\\max\\left(0,${frac(magnetic + '-' + width, m)}\\right)` : '0'
  const upper = frac((co ? magnetic + '+' : '') + width + (co ? '' : '-' + magnetic), m)
  const bandwidth = co
    ? `\\begin{cases}${frac('2' + width, m)},&${magnetic}\\ge ${width}\\\\${upper},&${magnetic}<${width}\\end{cases}`
    : upper
  const val = (key: Variable) => p[key].value
  let values: Partial<Result> = {}
  if (val('m') !== undefined && val('q') !== undefined && val('B') !== undefined) {
    const omega0 = (val('q')! * val('B')!) / val('m')!
    guard(Number.isFinite(omega0) && omega0 > 0, '请核对质量、电荷和磁场的量级。')
    values = { omega0, omegaPeak: co ? omega0 : 0 }
    if (val('k') !== undefined && val('E') !== undefined) {
      values = cyclotronResponse({
        m: val('m')!,
        q: sign * val('q')!,
        Bz: bz * val('B')!,
        E: val('E')!,
        k: val('k')!,
        omega: val('omega') ?? 0,
        rotation: cw ? 'cw' : 'ccw',
        ratio,
      })
      if (val('omega') === undefined) {
        delete values.v
        delete values.P
      }
    }
  }
  const options: Record<keyof Result, [string, string, string]> = {
    omega0: ['自由回旋角速度', `\\omega_0=${natural}`, 'rad/s'],
    v: ['稳态线速度大小', 'v=' + speed, 'm/s'],
    omegaPeak: ['峰值对应的电场角速度', `\\omega_{\\rm p}=${co ? natural : '0'}`, 'rad/s'],
    vMax: ['最大线速度', `v_{\\max}=${frac(force, co ? k : `\\sqrt{${Dmin}}`)}`, 'm/s'],
    P: ['稳态输入功率', 'P=' + power, 'W'],
    PMax: ['最大输入功率', `P_{\\max}=${co ? frac(q + '^2' + E + '^2', k) : frac(pNumerator, Dmin)}`, 'W'],
    omega1: ['角速度下界', '\\omega_1=' + lower, 'rad/s'],
    omega2: ['角速度上界', '\\omega_2=' + upper, 'rad/s'],
    bandwidth: [ratio === 0.5 ? '半功率带宽' : '角频率带宽', `|\\omega_2-\\omega_1|=${bandwidth}`, 'rad/s'],
  }
  const answers: Answer[] = []
  for (const key of ask.keys) {
    const [label, tex, unit] = options[key]
    answers.push({ key, label, tex, unit, value: values[key] })
  }
  const conditions = [
    `${sign < 0 ? '负' : '正'}电荷，电荷量大小 ${p.q.symbol}，磁场垂直纸面向${bz < 0 ? '里' : '外'}，电场${cw ? '顺' : '逆'}时针旋转。`,
    `平面内等幅、匀速旋转的电场，反向阻力大小 ${p.k.symbol}v。只求长期稳态，角速度按非负大小计。`,
    `质量、电荷量大小、场强大小和阻力系数均为正。数值使用 SI，未给出数值的量保留符号。`,
  ]
  const given = Object.values(p)
    .filter((a) => a.value !== undefined)
    .map((a) => a.symbol + ' = ' + a.value)
  if (given.length) conditions.push('代入量（SI） ' + given.join('，'))
  const checks = [
    '磁场力与速度垂直，不做功。稳态电场每秒输入的能量等于阻力耗散的能量。',
    '阻力系数、质量乘角速度、电荷量乘磁感应强度的单位均为 kg/s。电场力除以该量得到 m/s。',
    co
      ? '自由回旋与电场同向，峰值处电场力正好抵消阻力。'
      : '旋向相反，正角速度内没有共振峰。零频给出静电场极限，若要求严格正角速度，最大值只能逼近。',
  ]
  if (band && values.bandwidth !== undefined)
    checks.push('已用稳态功率反代核验频带端点，下端受零频截断时核验阈值不等式。')
  const steps = [
    {
      title: '由洛伦兹力确定自由回旋',
      detail: `按纸面向外为磁场正向。用左手定则并考虑电荷符号，自由回旋为${sign * bz > 0 ? '顺' : '逆'}时针。只有磁场时，洛伦兹力全部提供向心力。`,
      tex: `${magnetic}v=${m}\\omega_0v,\\quad ${options.omega0[1]}`,
    },
    {
      title: '在速度方向和向心方向分解电场力',
      detail: `取向心为法向正方向。稳态时速率恒定，电场力的切向分量平衡阻力。磁场力指向${co ? '圆心' : '圆心的反方向'}，法向分量须保留正负号。`,
      tex: `F_t=${k} v,\\quad F_n=(${offset})v`,
    },
    {
      title: '消去夹角，得到稳态速率',
      detail: '电场力两分量的平方和等于其大小的平方。线性阻力使初始运动造成的速率扰动逐渐衰减。',
      tex: `F_t^2+F_n^2=(${force})^2,\\quad ${options.v[1]}`,
    },
    {
      title: '找出速率峰值',
      detail: co
        ? '两种角速度相等时，磁场力恰好提供全部向心力，分母最小。'
        : '电场逆着自由回旋方向旋转，分母随角速度增加。取非负角速度范围的左端点。',
      tex: options.omegaPeak[1] + ',\\quad ' + options.vMax[1],
    },
    {
      title: '核对功率平衡',
      detail: '只有电场力的切向分量做功。稳态功率与速率平方成正比，二者同时取峰值。',
      tex: `P=${k} v^2=${power},\\quad ${options.PMax[1]}`,
    },
  ]
  if (band)
    steps.push(
      {
        title: '从功率阈值反解频带',
        detail: '将最小分母除以功率比例得到分母的上限。求出两根后，须和允许的非负角速度范围取交集。',
        tex: `P\\ge ${ratioTex}P_{\\max}\\iff |${offset}|\\le ${width}`,
      },
      {
        title: '检查频带下界',
        detail: co
          ? '若下根非负，带宽就是两根之差。下根为负时，固定旋向的可用频带只能从零开始。'
          : '固定反向旋转时，响应从零频开始单调减小。',
        tex: options.omega1[1] + ',\\quad ' + options.omega2[1],
      },
    )
  return { title: '带电粒子在旋转电场中的稳态响应', answers, conditions, checks, steps, missing: ask.missing }
}

export function parseResonance(text: string): ExamReport | null {
  const t = normalise(text).replace(/电场,强度(?=[为是=:])/g, '电场强度')
  if (
    !/回旋共振|圆偏振|(?:旋转|转动)电场|电场[^。;]{0,34}(?:旋转|转动|顺时针|逆时针)/.test(t) ||
    !/磁场|洛伦兹|磁感应强度/.test(t)
  )
    return null
  const field = readSign(t)
  const drag = verifyScope(t)
  const { params, residue } = readQuantities(t, field.sign, drag)
  const thresholds = threshold(residue)
  const rest = thresholds.residue
    .replace(/^(?:第\d+题|\d+[.、])/, '')
    .replace(/\(\d+分\)|\(\d\)|图\d+|90°|[ωΩ][012]|[BE]0|P0|(?:[a-zA-Z]|α|β|γ|λ)0/g, '')
    .replace(/a[n向]?=ωv|[fF](?:阻|阻力|d)?=-?[kbKαβγλ]·?v|P(?:≥|>)阈值/g, '')
  guard(
    !/[\d=<>≤≥^±]|[a-zA-ZωΩ][+·\-\/][a-zA-ZωΩ]/.test(rest),
    '还有未识别的数值、公式或约束，请核对量纲和题干条件。',
  )
  return solveResponse(params, field, thresholds, questions(t))
}
