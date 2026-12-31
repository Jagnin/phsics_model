import { stripQuestions, circularQuestions } from './returnQuestions'
import type { Answer, ExamReport } from './types'
import { guard } from '../modBase'

function input(text: string) {
  const clean = text
    .normalize('NFKC')
    .replace(/[\s_＄$]/g, '')
    .replace(/[−–]/g, '-')
    .replace(/\\(?:circ|degree)/g, '°')
    .replace(/\^?{°}/g, '°')
    .replace(/\\angle/g, '∠')
    .replace(/^\d+[.、]/, '')
    .replace(/^\(\d+分\)/, '')
  const split = clean.split(/\(\d+\)/)
  if (split.length === 1) {
    const first = clean.search(/求|判断|计算|试问/)
    return { given: first < 0 ? clean : clean.slice(0, first), asks: first < 0 ? [] : [clean.slice(first)] }
  }
  return { given: split[0], asks: split.slice(1).filter(Boolean) }
}
function verify(s: string) {
  guard(/(?:忽略|不计|不考虑)[^,;。]{0,14}重力|重力不计/.test(s), '请明确粒子重力是否忽略。')
  guard(
    !/另[有加受]|还受|叠加|同时存在|外力|引力|阻力|摩擦|碰撞|交变|随(?:时间|位置)|变化|非匀强|有界电场力|不垂直|非静止|相反方向|额外|辐射|匀变|反转|恒力|不均匀|相互作用|电荷量变化|反向运动|平行分量|施加|另外|其他力|改为|减小|增大|斜向|不平行|成角|重力不可忽略/.test(
      s,
    ),
    '包含额外作用或变化条件，不能直接使用分区作功模型。',
  )
}
function assign(s: string, key: string, unit: string) {
  const hits = [
    ...s.matchAll(new RegExp('(?<![a-zA-Z])' + key + '=([0-9.]+)' + unit + '(?![a-zA-Z/0-9+·^-])', 'g')),
  ]
  guard(hits.length <= 1, '物理量 ' + key + ' 存在重复赋值。')
  if (!hits.length) return
  const x = Number(hits[0][1])
  guard(Number.isFinite(x) && x > 0, '请核对 ' + key + ' 的正数值和单位。')
  return x
}
function select(asks: string[], later: Map<string, Answer[]>, selectOne: (q: string) => Answer[]) {
  const map = new Map<string, Answer>(),
    missing: string[] = []
  for (const q of asks) {
    const rows =
      later.get(q) ??
      (/若|改为|改变|变为|后来|假设|再次|第[二三四五\d]|重新|返回|回到|最快|最短|时间|轨迹|路程|位移|偏移|证明|作图|方向角|运动方向|加速度|受力|动量|动能|功率|轨道|周期|速率比|圆心坐标|求证|比值|同时|附加|阻力|另|重力|电场强度|场强/.test(
        q,
      )
        ? []
        : selectOne(q))
    for (const a of rows) map.set(a.key, a)
    if (!rows.length) missing.push('此问未解，需核对图中边界和后续轨迹条件。' + q.slice(0, 48))
  }
  guard(map.size > 0, '请说明所求的首段速度、比荷、电性或跨区电势差。其余跨区轨迹尚未可靠建模。')
  return { answers: [...map.values()], missing }
}

function linear(s: string, asks: string[]): ExamReport {
  const boundary = s.match(/([A-Z]\d+)(?:与|和|、|到|至)([A-Z]\d+)(?:边界)?之?间[^。;]{0,28}匀强电场/)
  const field = s.match(/(?:电场强度|场强|匀强电场)(?:大小)?(?:为|是)?(E)/)
  const d = s.match(/(?:间距|距离|相距|相隔|宽度)(?:均|都)?(?:为|是)?([dDlL])(?!\d)/)
  const m = s.match(/质量(?:为|是)?([mM])/)
  const q = s.match(/(?:电荷量?|带电量|电量)(?:为|是)?([+-])([qQe])/)
  const electric = s.split(/[;。]/).find((part) => part.includes('匀强电场')) ?? ''
  const dir = electric.match(/(?:由|从)([A-Z]\d+)(?:指向|到|向)([A-Z]\d+)/)
  const toward = [...electric.matchAll(/指向([A-Z]\d+)/g)]
  guard(
    boundary && d && field && m && q && (dir || toward.length === 1) && toward.length <= 1,
    '请给出电场的边界、宽度、方向、场强和粒子的质量及带符号电荷量。',
  )
  const [, a, b] = boundary
  const target = dir?.[2] ?? toward[0][1]
  const origin = dir?.[1] ?? (target === a ? b : a)
  guard(
    (s.match(/匀强电场/g) ?? []).length === 1 && !/重叠|复合场|同时有|反向电场|匀强电场以外/.test(s),
    '请确认粒子在首段只受单一均匀电场作用。',
  )
  guard(
    /互相平行|平行(?:的)?边界|边界[^。;]{0,22}平行/.test(s) && /垂直(?:于)?边界/.test(s),
    '需确认边界平行且电场垂直于边界。',
  )
  const release = s.match(/(?:由|从)([A-Z]\d*)(?:边界)?(?:上(?:的)?[A-Z]?)?(?:点|处)?(?:由|从)?静止释放/)
  guard(release && /匀强磁场/.test(s), '需要明确从电场边界静止释放并经过电场后进入磁区。')
  const on = (edge: string) =>
    release[1] === edge || new RegExp(edge + '上[^。;]{0,32}' + release[1] + '(?:[、,和与]|点)').test(s)
  guard(on(a) !== on(b), '请说明释放点位于电场哪一条边界。')
  const start = on(a) ? a : b,
    end = on(a) ? b : a
  const explicitExit = s
    .split(/[;。]/)
    .some(
      (part) =>
        new RegExp(end + '(?!\\d)').test(part) && part.includes('匀强磁场') && !part.includes('匀强电场'),
    )
  const adjacent =
    /匀强电场[^。;]{0,12}[。;,](?:紧接着|紧接|其下(?:方)?|下一区域|相邻区域)(?:是|为)?[^,。;]{0,14}匀强磁场/.test(
      s,
    )
  const exitMagnetic =
    explicitExit ||
    (start === a && end === b && adjacent && !/间隙|间隔|无场|空隙|真空带|反序|逆序|离开电场后/.test(s))
  guard(exitMagnetic, '无法确认电场出口直接连接磁区。')
  const plus = q[1] === '+'
  guard(
    !(plus ? /带负电|负离子|负粒子|(?<!正)电子/ : /带正电|正离子|正粒子|质子|正电子/).test(s),
    '粒子电性与标明的正负号矛盾。',
  )
  guard(
    (plus ? origin : target) === start && (plus ? target : origin) === end,
    '电场力没有从释放边界指向磁区，请检查电荷正负与场方向。',
  )
  guard(
    !/初速度|初速|沿[^,;。]{0,6}射入|静止释放前|负电粒子|正电粒子/.test(
      s.replace(plus ? '正电粒子' : '负电粒子', ''),
    ),
    '请检查初速和电荷符号。',
  )
  const [mass, charge, E, width] = [m[1], q[2], field[1], d[1]]
  const vars = [
    [mass, 'kg'],
    [charge, 'C'],
    [E, '(?:V/m|N/C)'],
    [width, 'm'],
  ]
  const [M, Q, F, D] = vars.map(([key, unit]) => assign(s, key, unit))
  for (const [i, [key]] of vars.entries())
    guard(!s.includes(key + '=') || [M, Q, F, D][i] !== undefined, '请检查 ' + key + ' 的单位。')
  const value = M && Q && F && D ? Math.sqrt((2 * Q * F * D) / M) : undefined
  guard(value === undefined || (Number.isFinite(value) && value > 0), '请检查质量、宽度、电荷与电场的量级。')
  const work = charge + E + width
  const tex = `v_{\\rm in}=\\sqrt{\\frac{2${work}}{${mass}}}`
  const answer = { key: 'entrySpeed', label: '首次进入磁场的速率', unit: 'm/s', tex, value }
  const more = stripQuestions(s, asks, start, end, release[1], plus ? 1 : -1, mass, charge, width)
  return {
    diagram: more.diagram,
    title: '跨越平行电场边界',
    ...select(asks, more.resolved, (t) =>
      /(?:进入|到达|刚入|射入)(?:第一个|第一|首个)?磁场/.test(t) &&
      /速率|速度大小|速度的大小|速度v/.test(t) &&
      !/大小B|磁感应|穿过磁场|离开磁场|时间|第\d|第二/.test(t)
        ? [answer]
        : [],
    ),
    conditions: [
      `从 ${start} 静止释放，电场力沿边界法线指向 ${end}，跨越距离 ${width}。`,
      '忽略粒子所受重力。',
      ...more.conditions,
    ],
    steps: [
      {
        title: '确定电场力作功的符号',
        detail: `粒子带${plus ? '正' : '负'}电，位移与电场${plus ? '同' : '反'}向，电场力作正功。`,
        tex: 'W=' + work,
      },
      {
        title: '以电场出口为末态',
        detail: '粒子从静止出发，电场力的功全部转为动能。',
        tex: `\\tfrac12 ${mass}v_{\\rm in}^2=${work},\\quad ${tex}`,
      },
      ...more.steps,
    ],
    checks: [...more.checks, '电荷量乘场强再乘位移的量纲为能量。后续磁区不影响首段末速。'],
  }
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a
}
function radial(s: string, asks: string[]): ExamReport {
  // Canonicalize the order of modifiers without filling in missing physics.
  s = s
    .replace(
      /同心圆([a-z])(?:、|,|和|与)([a-z])(?:的)?半径(?:分别|依次)?为([Rr])(?:和|与|、)(\d+(?:\.\d+)?)\3/,
      '半径为$3和$4$3的同心圆$1、$2',
    )
    .replace(/沿(?:半径方向|径向)(?:从|由|自)([A-Z])点?以/, '从$1点沿半径方向以')
    .replace(
      /(?:进入|射入)(I+)区时(?:的)?(?:速度|速率)(?:为)?(\d*(?:\.\d+)?v0?(?:\/\d+)?)(?=[,。;、]|$)/,
      '以速率$2进入$1区',
    )
  const radii = s.match(
    /半径(?:分别)?(?:为)?([Rr])(?:和|与|、)(\d+(?:\.\d+)?)\1的同心圆([a-z])(?:、|,|和|与)([a-z])/,
  )
  const center = s.match(/圆心(?:为|是)?([A-Z])/)
  const entry = s.match(/(?:从|由|自)([A-Z])点?沿(?:半径方向|径向)以(?:速度|速率)(v0?)(?:射入|进入)(I+)区/)
  const exit = s.match(/(?:从|由|于|自)([A-Z])点?离开(I+)区/)
  const angle = s.match(/∠([A-Z])([A-Z])([A-Z])(?:=|为)(\d+(?:\.\d+)?)°/)
  const final = s.match(/以(?:速度|速率)(\d*(?:\.\d+)?)(v0?)(?:\/(\d+))?(?:进入|射入)(III+)区/)
  const radial = s.match(/(?<!I)(I+)区[^;。]{0,24}(向外|向内)的辐向电场/)
  guard(
    radii &&
      Number(radii[2]) > 1 &&
      radii[3] !== radii[4] &&
      center &&
      entry &&
      exit &&
      angle &&
      final &&
      radial,
    '需要给出同心圆内外顺序、径向入射点、出射点、圆心角及经过辐向电场前后的速率。',
  )
  const [, R, , a, b] = radii
  const [, p, v, inside] = entry
  const k = exit[1],
    O = center[1],
    theta = Number(angle[4])
  guard(
    inside === 'I' &&
      exit[2] === inside &&
      radial[1] === inside + 'I' &&
      final[4] === radial[1] + 'I' &&
      final[2] === v &&
      s.includes('穿过' + radial[1] + '区'),
    '需要明确从内圆进入环形电场，再出射到外侧的次序和速率。',
  )
  guard(
    theta > 0 &&
      theta < 180 &&
      new Set([p, k, O]).size === 3 &&
      angle[2] === O &&
      [p + k, k + p].includes(angle[1] + angle[3]),
    '入射点和出射点相对圆心的夹角须在 0° 到 180° 之间。',
  )
  const inner = s.split(/[;。]/).find((t) => /(?<!I)I区|内区I(?!I)/.test(t) && t.includes('匀强磁场'))
  guard(
    inner &&
      /(?<!外区)磁感应强度(?:大小)?(?:为)?B(?!\d)/.test(inner) &&
      /垂直(?:于)?纸面/.test(inner) &&
      !/外区I(?!I)|内区II/.test(s),
    '内区应只有垂直纸面的匀强磁场，大小为 B。',
  )
  guard(
    (s.match(/电场/g) ?? []).length === 1 &&
      !/径向向外射入|反向穿过|折返|换向|多次|反复|带正电|带负电|电子|质子|正粒子|负粒子|电荷量为/.test(s),
    '请核对电场数量、过界次序以及是否另给了电性条件。',
  )
  const scale = Number(final[1] || 1) / Number(final[3] || 1)
  guard(Number.isFinite(scale) && scale > 0 && scale !== 1, '跨越非零的单向辐向电场时，速率应发生改变。')
  const outward = radial[2] === '向外'
  const sign = scale > 1 === outward ? 1 : -1
  const V = v === 'v' ? 'v' : 'v_0',
    angleTex = theta / 2 + '^\\circ'
  const tan = `\\tan ${angleTex}`
  const ratio = `\\frac{${V}}{B${R}${tan}}`
  const cotCoeff = theta === 60 ? '\\sqrt{3}' : theta === 90 ? '' : undefined
  const charge = cotCoeff === undefined ? ratio : `\\frac{${cotCoeff}${V}}{B${R}}`
  const [radius, F, speed] = [assign(s, R, 'm'), assign(s, 'B', 'T'), assign(s, v, 'm/s')]
  for (const [key, value] of [
    [R, radius],
    ['B', F],
    [v, speed],
  ] as const)
    guard(!s.includes(key + '=') || value !== undefined, '请检查 ' + key + ' 的单位。')
  const alpha = radius && F && speed ? speed / (radius * F * Math.tan((theta * Math.PI) / 360)) : undefined
  const voltage = speed && alpha ? ((scale ** 2 - 1) * speed ** 2) / (2 * sign * alpha) : undefined
  guard(
    alpha === undefined || (Number.isFinite(alpha) && alpha > 0 && Number.isFinite(voltage) && voltage !== 0),
    '输入量级过大或过小，无法可靠计算。',
  )
  const n = Number(final[1] || 1),
    d = Number(final[3] || 1)
  const num = Math.abs(n ** 2 - d ** 2),
    den = 2 * d ** 2
  guard(Number.isFinite(num) && Number.isFinite(den) && num > 0, '速率比的量级差过大。')
  const divisor = theta === 60 ? 3 : 1
  const g = Number.isSafeInteger(num) && Number.isSafeInteger(den * divisor) ? gcd(num, den * divisor) : 1
  const coef =
    Number.isInteger(n) &&
    Number.isInteger(d) &&
    Number.isSafeInteger(num) &&
    Number.isSafeInteger(den * divisor)
  const factor = theta === 60 ? '\\sqrt{3}' : theta === 90 ? '' : tan
  const expression = coef
    ? `\\frac{${num / g === 1 ? '' : num / g}B${R}${V}${factor}}{${(den * divisor) / g}}`
    : `\\frac{|${scale}^2-1|}{2}B${R}${V}${tan}`
  const polarity: Answer = {
    key: 'chargeSign',
    label: '电荷符号',
    value: sign,
    tex: sign > 0 ? 'q>0' : 'q<0',
  }
  const specific: Answer = {
    key: 'specificCharge',
    label: '比荷大小',
    value: alpha,
    tex: '\\frac{|q|}{m}=' + charge,
    unit: 'C/kg',
  }
  const U = (reverse: boolean): Answer => ({
    key: 'voltage',
    label: '电势差 ' + (reverse ? b + a : a + b),
    unit: 'V',
    value: voltage !== undefined ? (reverse ? -voltage : voltage) : undefined,
    tex: `U_{${reverse ? b + a : a + b}}=${reverse === outward ? '-' : ''}${expression}`,
  })
  guard(
    !(asks.some((t) => t.includes('U' + a + b)) && asks.some((t) => t.includes('U' + b + a))),
    '请一次指定一种电势差方向，交换下标时电压变号。',
  )
  const more = circularQuestions(s, asks, p, theta, Number(radii[2]), scale, sign, R)
  const query = select(asks, more.resolved, (t) => {
    const result: Answer[] = []
    if (/磁感应强度|磁场大小|回旋|周期|半径|第三|III区/.test(t)) return []
    if (/电性|正负|电荷符号/.test(t)) result.push(polarity)
    if (/比荷|荷质比|q\/m/.test(t)) result.push(specific)
    if (/电势差|电压|U/.test(t) && (t.includes('U' + a + b) || t.includes('U' + b + a)))
      result.push(U(t.includes('U' + b + a)))
    return result
  })
  return {
    title: '圆形磁区与辐向电场',
    ...query,
    diagram: more.diagram,
    conditions: [
      `内圆半径 ${R}，粒子从 ${p} 径向入射，在 ${k} 出射，两点对圆心张角 ${theta}°。`,
      `从 ${a} 穿过环形电场到 ${b}，电场指${radial[2]}，速率变为原来的 ${final[1] || 1}/${final[3] || 1}。`,
      ...more.conditions,
    ],
    steps: [
      {
        title: '从动能变化判断电性',
        detail: `电场指${radial[2]}，由内向外电势${outward ? '降低' : '升高'}。粒子动能${scale > 1 ? '增加' : '减少'}，说明它带${sign > 0 ? '正' : '负'}电。`,
        tex: `qU_{${a + b}}=\\tfrac12 m(v_{\\rm out}^2-${V}^2)`,
      },
      {
        title: '用两圆的公共弦确定轨道半径',
        detail:
          '轨迹圆心位于入射点的磁场圆切线上，也位于公共弦的垂直平分线上。因此两圆心连线平分已知圆心角。',
        tex: `\\rho=${R}${tan}`,
      },
      {
        title: '磁场力提供向心力',
        detail: '磁场中粒子速率保持不变，由轨迹半径可消去质量和电荷的单独取值。',
        tex: `|q|${V}B=\\frac{m${V}^2}{\\rho},\\quad ${specific.tex}`,
      },
      {
        title: '代回电场力做功公式',
        detail: '只需求两个等势圆之间的电势差，无需假定场强沿半径恒定。',
        tex: U(false).tex,
      },
      ...more.steps,
    ],
    checks: [
      ...more.checks,
      '磁场不做功，比荷使用电荷量的绝对值，电场力做功使用有符号电荷。',
      '磁感应强度与长度、速率的乘积具有电压量纲。',
    ],
  }
}

export function parseRegions(text: string): ExamReport | null {
  const { given, asks } = input(text)
  const circles = /同心圆/.test(given) && /辐向电场/.test(given) && /匀强磁场/.test(given)
  const strips =
    /边界/.test(given) &&
    /匀强电场/.test(given) &&
    /匀强磁场/.test(given) &&
    /静止释放/.test(given) &&
    /[A-Z]\d+/.test(given)
  if (!circles && !strips) return null
  verify(given)
  return circles ? radial(given, asks) : linear(given, asks)
}
