import { close, guard, numberOf, positive, tex } from '../modBase'
import type { Answer, ExamReport, Working } from './types'

type Sign = 1 | -1
type Side = 'far' | 'home'
const sign = (x: number): Sign => (x > 0 ? 1 : -1)

export interface VelocityLoopInput {
  mass: number
  /** Signed charge, in C. */
  charge: number
  separation: number
  /** Signed vertical speeds at the start and end of the first traversal. */
  startVy: number
  farVy: number
  /** Side of each semicircle in velocity space, +1 right, -1 left. */
  farSide: Sign
  homeSide: Sign
}

function halfOrbit(m: number, q: number, vy: number, side: Sign, a: number) {
  guard(side === 1 || side === -1, '速度半圆应明确经过左侧或右侧。')
  // At entry dv_x/dt=(q/m) v_y B_z. At every instant |dv/dt|=a.
  const Bz = (side * m * a) / (q * vy)
  const omega = (q * Bz) / m,
    radius = Math.abs(vy / omega)
  const duration = Math.PI / Math.abs(omega)
  const dx = (2 * vy) / omega
  close((q * vy * Bz) / m, side * a, '速度图上的入射切线')
  close(dx, side * 2 * radius, '半周横向平移')
  close(duration * a, Math.PI * Math.abs(vy), '速度图弧长')
  close(omega * duration, sign(omega) * Math.PI, '磁区半周转角')
  return { Bz, duration, dx, radius, exitVy: -vy }
}

/** Exact one-cycle map. Home is the magnetic half plane incident to
 * the release point. It is not entered until the particle comes back. */
export function solveVelocityLoop(p: VelocityLoopInput) {
  const m = positive(p.mass, '质量'),
    q = numberOf(p.charge, '带符号电荷量'),
    d = positive(p.separation, '边界间距')
  const u = numberOf(p.startVy, '入射速度'),
    w = numberOf(p.farVy, '首次出电场速度')
  guard(
    q !== 0 && u * w > 0 && Math.abs(u) !== Math.abs(w),
    '粒子须带电，首次穿越电场前后的竖直速度应同号、非零且大小不同。',
  )
  const dy = sign(u) * d
  const ay = ((w - u) * (w + u)) / (2 * dy)
  const a = Math.abs(ay),
    electricY = (m * ay) / q,
    transit = (2 * dy) / (w + u)
  close(u + ay * transit, w, '第一次过电场末速', Math.max(Math.abs(u), Math.abs(w)))
  close(q * electricY * dy, (m * (w - u) * (w + u)) / 2, '电场力做功')
  const far = halfOrbit(m, q, w, p.farSide, a)
  close(far.exitVy + ay * transit, -u, '反向过电场末速', Math.max(Math.abs(u), Math.abs(w)))
  close(far.exitVy * transit + (ay * transit ** 2) / 2, -dy, '返回电场入口处')
  const home = halfOrbit(m, q, -u, p.homeSide, a)
  close(home.exitVy, u, '速度闭合')
  const period = 2 * transit + far.duration + home.duration
  const drift = far.dx + home.dx
  function crossing(target: Side, n: number) {
    guard(
      (target === 'home' || target === 'far') && Number.isSafeInteger(n) && n >= 1,
      '请指定目标磁区，并从第 1 次开始计数。',
    )
    const x = (n - 1) * drift + (target === 'home' ? far.dx : 0)
    const y = target === 'home' ? 0 : dy
    const time = (n - 1) * period + (target === 'home' ? 2 * transit + far.duration : transit)
    guard([x, y, time].every(Number.isFinite), '位移或时间超出可靠数值范围。')
    return { x, y, time }
  }
  return { electricY, transit, a, far, home, period, drift, crossing }
}

interface Reading {
  mass: string
  charge: string
  width: string
  speed: string
  polarity: Sign
  start: number
  finish: number
  farSide: Sign
  homeSide: Sign
  far: 1 | 2
  home: 1 | 2
}
const axes = /横(?:坐标|轴)(?:为|是|取)?vx[,和、与]?纵(?:坐标|轴)(?:为|是|取)?vy|\(vx,vy\)|vx[-,、与和]vy/
const variable = String.raw`[uvUV](?:\d+)?`
const decimal = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`
function parseCoordinate(y: string, base: string) {
  const m = y.match(
    new RegExp(tex`^([+-]?)(?:(${decimal})(?:/(${decimal}))?[×*·]?)?(${variable})(?:/(${decimal}))?$`),
  )
  guard(m && m[4] === base && !(m[3] && m[5]), '纵坐标应为同一速率符号的有符号数值倍数，请核对每个端点。')
  const v = +(m[2] || 1) / +(m[3] || m[5] || 1)
  guard(v >= 1e-4 && v <= 1e4, '速度倍率必须为正且有限，请核对速度图量级。')
  return m[1] === '-' ? -v : v
}

function turn(segment: string, vy: number, zone: number): Sign {
  const labels = [...segment.matchAll(/区([12])/g)]
  guard(
    labels.every((r) => +r[1] === zone),
    '速度图的磁区顺序与实际的边界相反，请核对磁区编号。',
  )
  guard(
    /半圆|半周|180°/.test(segment) && !/直线|四分之一|圆心(?:为|在)[^原O速坐(]/.test(segment),
    '在每个磁区内，速度图应为以速度原点为圆心的半圆。',
  )
  const sides: Sign[] = []
  for (const r of segment.matchAll(
    /([左右])(?:侧|边|边的|侧的|方的|面的)?(?:的)?半圆|半圆(?:的)?([左右])侧/g,
  ))
    sides.push((r[1] ?? r[2]) === '右' ? 1 : -1)
  for (const r of segment.matchAll(/(逆时针|顺时针)/g)) sides.push(sign(vy * (r[1] === '逆时针' ? -1 : 1)))
  guard(
    sides.length && sides.every((h) => h === sides[0]),
    '请分别说明两段速度半圆的左右侧或旋向，同一段的描述应一致。',
  )
  return sides[0]
}

function normalise(text: string) {
  return text
    .replace(/[ᵧγ]/g, 'y')
    .replace(/[ₓ]/g, 'x')
    .normalize('NFKC')
    .replace(/[\s_$]/g, '')
    .replace(/[−–]/g, '-')
    .replace(/[⁄／]/g, '/')
    .replace(/\((\d+\/\d+)\)(?=[uvUV])/g, '$1')
    .replace(/V([xy])/g, 'v$1')
    .replace(
      /(?:上、下|上下|下、上|下上)(?:两)?(?:个)?(?:侧|方)?(?:磁区|区域|磁场)?分别(?:为|是)(?:磁区)?(II|I)[、和与](?:磁区)?(II|I)/g,
      (all: string, a: string, b: string) =>
        all[0] + '侧为磁区' + a + ',' + (all[0] === '上' ? '下' : '上') + '侧为磁区' + b,
    )
    .replace(
      /(?:磁场区|磁场区域|磁区域|磁区|区域|区|磁场)(II|I|1|2)(?!I|\d)/g,
      (_, id: string) => '区' + (id === 'I' || id === '1' ? 1 : 2),
    )
    .replace(
      /(II|I|1|2)(?:号)?(?:磁区|区|号磁场)/g,
      (_, id: string) => '区' + (id === 'I' || id === '1' ? 1 : 2),
    )
    .replace(/(?:沿|顺着)?y轴(?:的)?(正|负)(?:方)?向/g, (_, d: string) => (d === '正' ? '+y' : '-y'))
    .replace(/(正|负)y/g, (_, d: string) => (d === '正' ? '+y' : '-y'))
}

function read(given: string): Reading {
  guard(
    !/非匀强|不均匀|额外|外力|阻力|叠加|重叠|碰撞|斜射|不垂直|交变|随时间变化|变速率|非匀速|不等速|偏离|不平行|第三个磁区|区3|圆心不|圆心偏|非原点|速率不(?:同|等)|不恒定|非等速|正方向向左|正方向向下/.test(
      given,
    ),
    '该速度闭环只适用于各区单独存在均匀场、无其他作用的情形。',
  )
  guard(
    /(?:忽略|不计|不考虑)[^,。;]{0,10}重力|重力(?:忽略|不计)/.test(given) && !/重力不可忽略/.test(given),
    '请确认忽略粒子的重力。',
  )
  const boundaries = [...given.matchAll(/(?<![a-zA-Z])y=([+-]?)([dDlLhH]|0)(?![a-zA-Z\d/*])/g)]
  guard(
    boundaries.length === 2 && boundaries.filter((m) => m[2] === '0').length === 1,
    '请用 y=0 和 y=±d 标明两条水平边界。',
  )
  const edge = boundaries.find((m) => m[2] !== '0')!
  const orientation = edge[1] === '-' ? -1 : 1
  guard(
    /匀强电场|均匀电场/.test(given) &&
      /沿[+-]?y轴|平行于?y轴|垂直于?边界|平行于?纵轴|[+-]y的?匀强电场|竖直(?:的)?匀强电场/.test(given) &&
      /之间|夹出|中间|两线间|两边界间|内侧/.test(given),
    '请明确电场位于两线之间，且沿 y 轴。',
  )
  guard(
    /匀强磁场|均匀磁场|磁场.{0,6}(?:均匀|匀强)/.test(given) &&
      /垂直(?:于)?(?:纸面|坐标平面|平面|xOy|xy平面)/.test(given),
    '请明确两侧均为垂直坐标平面的匀强磁场。',
  )
  const zones = new Map<string, 1 | 2>()
  const register = (loc: string, id: string) => {
    const zone = +id as 1 | 2
    guard(!zones.has(loc) || zones.get(loc) === zone, '同一侧给出了不同的磁区编号。')
    zones.set(loc, zone)
  }
  for (const m of given.matchAll(
    /([上下])(?:方|侧|部|面|边)(?:为|是|有|设为|记作|记为|的)?(?:匀强)?区([12])/g,
  ))
    register(m[1], m[2])
  for (const m of given.matchAll(/区([12])(?:在|位于)(?:电场|边界)?([上下])(?:方|侧|部|面|边)/g))
    register(m[2], m[1])
  for (const m of given.matchAll(
    /([上下])(?:和|、|与)?([上下])(?:方|侧|部|面|边)分别(?:为|是)区([12])(?:和|、|与)区([12])/g,
  )) {
    register(m[1], m[3])
    register(m[2], m[4])
  }
  const below = zones.get('下'),
    above = zones.get('上')
  guard(above && below && above !== below, '请标明上方和下方分别是哪一个磁区（Ⅰ、Ⅱ）。')
  const [far, home] = orientation < 0 ? [below, above] : [above, below]
  const mass = given.match(/质量(?:为|是)?([mM])(?![\d])/)
  const charge = given.match(/(?:电荷量?|电量|带电量)(?:为|是)?([+-])([qQe])(?![\d])/)
  guard(
    mass &&
      charge &&
      !/(?:正电|带正).{0,10}-[qQe]|(?:负电|带负).{0,10}\+[qQe]|[qQe]<0|带电量.{1,5}带电量/.test(given),
    '需给出粒子质量和带正负号的电荷量，如 m、+q 或 M、−Q。',
  )
  const polarity = charge[1] === '-' ? -1 : 1
  const graphIndex = given.search(axes)
  guard(graphIndex >= 0, '请标明速度图以 vx 为横坐标、vy 为纵坐标。')
  const start = given.slice(0, graphIndex),
    graph = given.slice(graphIndex)
  guard(
    /t=0(?![.\d])|零时刻|初始时刻|计时开始/.test(start) && /(?:由|从|在)(?:坐标)?(?:原点|O)/.test(start),
    '请说明 t=0 时从坐标原点入射。',
  )
  guard(
    /(?:射入|进入|进入到)电场/.test(start) &&
      /等速率|等弧速|匀速|速率(?:恒定|相同|相等|不变)|相同(?:的)?弧长速率|弧长速率(?:恒定|不变)|(?:相等|相同|等)时间.{0,10}(?:相同|相等)弧长/.test(
        graph,
      ),
    '请说明从电场开始运动，整个速度图上动点以相同弧长速率移动。',
  )
  const launch = start.slice(start.search(/(?:(?:由|从|在)(?:坐标)?(?:原点|O)|t=0|零时刻|初始时刻|计时开始)/))
  const dir = [...launch.matchAll(/([+-])y(?![=])|竖直向([上下])/g)]
  guard(
    dir.length === 1 && (dir[0][1] === '-' || dir[0][2] === '下' ? -1 : 1) === orientation,
    '初速度方向应沿 y 轴，且指向电场内部。',
  )
  const speed = start.match(
    new RegExp(tex`(?:初速度|初速|速度|速率|以)(?:大小)?(?:为|是)?(${variable})(?![\w/])`),
  )
  guard(speed, '请给出入射速率符号（如 v₀、u）。')
  const base = speed[1]
  guard(!/(?:经过?|直至|到达|返回)\(0,0\)/.test(graph), '速度过零时无法按当前闭环依序穿过两条边界。')
  const points = [...graph.matchAll(/\(([^(),]{1,20}),([^(),]{1,25})\)/g)].filter(
    (m) => m[1] !== 'vx' && !(m[1] === '0' && m[2] === '0'),
  )
  guard(
    (points.length === 4 || points.length === 5) && points.every((m) => m[1] === '0'),
    '速度图需要依次列出四个端点 (0,vy)，横向速度在各次跨区时应为零。',
  )
  const values = points.map((m) => parseCoordinate(m[2], base))
  const [u, w, c, d] = values
  guard(
    u === orientation &&
      sign(w) === sign(u) &&
      w !== u &&
      c === -w &&
      d === -u &&
      (values.length === 4 || values[4] === u),
    '速度图端点矛盾，请核对入射速率、出射速率和半圆两端相反的速度。',
  )
  const parts = points.slice(0, 4).map((p, i) => graph.slice(p.index! + p[0].length, points[i + 1]?.index))
  guard(
    [parts[0], parts[2]].every(
      (x) => /直线|直走|直达|直行|沿纵轴|沿vy轴|竖直|线段/.test(x) && !/半圆|弧线|曲线/.test(x),
    ),
    '电场内的两段速度路径应是纵轴上的直线段。',
  )
  guard(
    points.length === 5 || /回|循环|闭合|重复/.test(parts[3]) || /循环|闭合/.test(graph),
    '请明确第二段半圆回到初速度端点。',
  )
  const farSide = turn(parts[1], w, far),
    homeSide = turn(parts[3], -u, home)
  return {
    mass: mass[1],
    charge: charge[2],
    width: edge[2],
    speed: base,
    polarity,
    start: u,
    finish: w,
    farSide,
    homeSide,
    far,
    home,
  }
}

// Rational reconstruction is confined to the presentation layer. Every
// coefficient is checked against the dimensionless one-cycle map.
function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a
}
function denominator(x: number) {
  const a = Math.abs(x)
  if (!a) return 1
  let t = a,
    q = 1,
    prev = 0
  for (let i = 0; i < 30; i++) {
    const n = Math.floor(t)
    if (i > 0) [prev, q] = [q, prev + n * q]
    if (!Number.isSafeInteger(q) || q > 1000000) break
    if (Math.abs(Math.round(a * q) / q - a) <= 1e-11 * a) return q
    t = 1 / (t - n)
  }
  throw Error('速度倍率对应的分数精度过高，请改用较简单的有理数。')
}
function common(values: number[]) {
  const d = values.map(denominator).reduce((a, b) => (a / gcd(a, b)) * b, 1)
  const scaled = values.map((x) => Math.round(x * d))
  guard(Number.isSafeInteger(d) && scaled.every(Number.isSafeInteger), '速度倍率过大，请核对图中各端点。')
  scaled.forEach((v, i) => close(v / d, values[i], '分数化简'))
  return { scaled, d }
}
const frac = (top: string, bottom: string) => (bottom ? tex`\frac{${top}}{${bottom}}` : top)
const one = (n: number) => (n === 1 ? '' : String(n))
function scale(x: number, top: string, bottom = '') {
  if (!x) return '0'
  const d = denominator(x),
    n = Math.round(Math.abs(x) * d)
  return (x < 0 ? '-' : '') + frac(one(n) + top, one(d) + bottom)
}
function polynomial(a: number, b: number) {
  return a === 0
    ? String(b)
    : (a < 0 ? '-' : '') + one(Math.abs(a)) + 'n' + (b > 0 ? '+' + b : b < 0 ? b : '')
}
function position(drift: number, offset: number, width: string) {
  const {
    scaled: [a, b],
    d,
  } = common([drift, offset])
  if (!a) return scale(offset, width)
  const term = polynomial(a, b)
  return frac((b ? tex`\left(${term}\right)` : term) + width, one(d))
}
function timeExpression(kPi: number, bPi: number, k: number, b: number, width: string, speed: string) {
  const {
    scaled: [a, c, f, g],
    d,
  } = common([kPi, bPi, k, b])
  const pi = polynomial(a, c)
  const real = polynomial(f, g)
  const p = a || c ? (a && c ? tex`(${pi})` : pi === '1' ? '' : pi) + tex`\pi` : ''
  const sum = p + (p && !real.startsWith('-') ? '+' : '') + real
  return frac((p ? tex`\left[${sum}\right]` : real === '1' ? '' : real) + width, one(d) + speed)
}
const zoneName = (id: number) => (id === 1 ? 'Ⅰ' : 'Ⅱ')
const direction = (b: number) => (b > 0 ? '垂直平面向外' : '垂直平面向里')

function requested(asks: string[], r: Reading) {
  const electric = asks.some((a) =>
    /电场强度|场强|电场(?:E|的)?(?:方向|大小)|(?:^|[^A-Za-z])E(?![A-Za-z])/.test(a),
  )
  const magnetic = asks.some((a) => /磁感应强度|磁场(?:的)?(?:方向|大小)|B[12]/.test(a))
  const entries = asks.filter((a) => /位置|坐标|时刻|过轴|何时/.test(a))
  guard(electric || magnetic || entries.length, '请说明需要的场强、磁感应强度或入磁区的位置与时刻。')
  for (const a of asks) {
    guard(
      /电场|场强|磁场|磁感应强度|B[12]|E|位置|坐标|时刻|何时/.test(a) &&
        !/改变|若|改为|变化|比值|距离|速度|速率|加速度|半径|周期|路程|能量|电势|证明|画出|时间差|最短|最长|下一次从磁|第[二三四五六七八九十]/.test(
          a,
        ),
      '请将其他分问单独给出，目前反演支持场强和指定磁区的入射位置与时刻。',
    )
  }
  if (!entries.length) return { electric, magnetic }
  const a = entries.join('，')
  const targets = [...a.matchAll(/区([12])/g)].map((m) => +m[1])
  guard(
    targets.length &&
      targets.every((x) => x === targets[0]) &&
      /(?:进入|射入|跨入|飞入|穿入|进到|到达)(?:上方|下方)?(?:的)?区[12]/.test(a) &&
      !/离开|射出|出磁区/.test(a),
    '请指明从电场进入哪一个磁区。',
  )
  const target: Side = targets[0] === r.home ? 'home' : 'far'
  guard(!/过[轴x]|穿过x轴/.test(a) || target === 'home', '请核对目标磁区，只有原点所在的边界是 x 轴。')
  const toward = target === 'home' ? -sign(r.start) : sign(r.start)
  guard(!/进入上方|射入上方/.test(a) || toward > 0, '上方磁区与题中编号不相符。')
  guard(!/进入下方|射入下方/.test(a) || toward < 0, '下方磁区与题中编号不相符。')
  const index = a.match(/第(n|\d+|一)次/)
  guard(/每次|每一次|各次|历次/.test(a) || index, '请给出入射次数，或明确要求每一次的通式。')
  const n = index && index[1] !== 'n' ? (index[1] === '一' ? 1 : +index[1]) : undefined
  guard(n === undefined || (n > 0 && n <= 1e6), '入射次数应为正整数且不超过一百万。')
  return { electric, magnetic, target, n, position: /位置|坐标|过轴/.test(a), time: /时刻|何时/.test(a) }
}

function bindings(given: string, r: Reading) {
  const values = [r.mass, r.charge, r.width, r.speed].map((name, i) => {
    const unit = ['kg', 'C', 'm', 'm/s'][i]
    const hit = [...given.matchAll(new RegExp(tex`(?<![A-Za-z0-9])${name}=`, 'g'))]
    if (!hit.length) return undefined
    guard(hit.length === 1, name + ' 有重复赋值，请核对。')
    const m = given
      .slice(hit[0].index! + hit[0][0].length)
      .match(new RegExp(tex`^\+?(${decimal}(?:[eE][+-]?\d+)?)${unit}(?![\w/°^])`))
    guard(m, '请为 ' + name + ' 提供正数及单位 ' + unit + '。')
    return positive(+m[1], name)
  })
  if (values.every((x) => x === undefined)) return
  guard(
    values.every((x) => x !== undefined),
    '若需代入数值，请同时给出质量、正的电荷量绝对值、场宽和初速的 SI 单位数值。',
  )
  const [mass, charge, separation, speed] = values
  return solveVelocityLoop({
    mass,
    charge: charge * r.polarity,
    separation,
    startVy: speed * r.start,
    farVy: speed * r.finish,
    farSide: r.farSide,
    homeSide: r.homeSide,
  })
}

function report(r: Reading, asks: string[], given: string): ExamReport {
  const query = requested(asks, r)
  const p = solveVelocityLoop({
    mass: 1,
    charge: r.polarity,
    separation: 1,
    startVy: r.start,
    farVy: r.finish,
    farSide: r.farSide,
    homeSide: r.homeSide,
  })
  const u = r.speed.replace(/(\d+)/, '_{$1}').replace(/_\{(\d)\}/, '_$1'),
    w = r.width,
    m = r.mass,
    q = r.charge
  const ed = p.electricY > 0 ? '+' : '-'
  const mag = (n: number) => (n === r.home ? p.home : p.far)
  for (const a of given.matchAll(
    /([+-])y(?:轴)?(?:方向)?的?(?:匀强|均匀)电场|(?:匀强|均匀)电场(?:的)?(?:方向)?(?:为|沿|指向)?([+-])y/g,
  ))
    guard((a[1] ?? a[2]) === ed, '所给电场方向与速度变化及电荷符号相矛盾。')
  guard(
    !/向里|向外|向纸内|向纸外|向内|垂直纸面入/.test(given),
    '输入已包含磁场方向，须另行核对其与速度半圆旋向是否相容。',
  )
  const E = tex`E=${scale(Math.abs(p.electricY), m + u + '^2', q + w)},\quad ${ed}\hat y`
  const magnetic = (n: number) =>
    tex`B_${n}=${scale(Math.abs(mag(n).Bz), m + u, q + w)},\quad ${mag(n).Bz > 0 ? '\\odot' : '\\otimes'}`
  const answers: Answer[] = []
  if (query.electric)
    answers.push({ key: 'E', label: `电场强度 · 沿 y 轴${ed === '+' ? '正' : '负'}方向`, tex: E })
  if (query.magnetic)
    for (const n of [1, 2])
      answers.push({ key: 'B' + n, label: `磁区${zoneName(n)} · ${direction(mag(n).Bz)}`, tex: magnetic(n) })
  const firstT = 2 * p.transit,
    arcFar = p.far.duration / Math.PI,
    arcTotal = (p.far.duration + p.home.duration) / Math.PI
  const steps: Working[] = [
    {
      title: '把速度图上的匀速运动换成加速度',
      detail:
        '横、纵坐标都是速度分量。图上相同时间走过相同弧长，说明实际加速度的大小恒定，记作 a。电场两次穿越用时相同。',
      tex: tex`v_{y,0}=${scale(r.start, u)},\quad v_{y,1}=${scale(r.finish, u)},\quad \tau=\frac{2${w}}{|v_{y,0}|+|v_{y,1}|}=${scale(p.transit, w, u)}`,
    },
    {
      title: '由竖直位移反求电场',
      detail: `首次竖直位移为${r.start < 0 ? '负' : '正'}，根据末、初速度之差定出加速度方向。粒子带${r.polarity > 0 ? '正' : '负'}电，电场方向与加速度${r.polarity > 0 ? '相同' : '相反'}。`,
      tex: tex`a_y=\frac{v_{y,1}^2-v_{y,0}^2}{2\Delta y}=${scale(p.electricY * r.polarity, u + '^2', w)},\quad ${E}`,
    },
    {
      title: '由速度半圆的起始切线定磁场方向',
      detail: `先进入磁区${zoneName(r.far)}，再进入磁区${zoneName(r.home)}。右半圆起点处加速度指向 +x，左半圆指向 −x。用带符号电荷 Q 代入，⊙ 向外，⊗ 向里。`,
      tex: tex`a_x=\frac{Qv_y B_z}{${m}},\quad B=\frac{${m}a}{${q}|v_y|},\quad ${magnetic(1)},\quad ${magnetic(2)}`,
    },
    {
      title: '把每段半圆还原为时间与横向位移',
      detail:
        '入磁区的速率记为 s。实际轨道半径为 s²/a，半周后回到同一条水平边界。横向位移的符号由这段速度图上 vₓ 的符号决定。',
      tex: tex`t_B=\frac{\pi s}{a},\quad \Delta x_{${r.far}}=${scale(p.far.dx, w)},\quad \Delta x_{${r.home}}=${scale(p.home.dx, w)}`,
    },
    {
      title: '速度重复，位置按周期平移',
      detail:
        '一个周期包含两次电场直穿和两段磁场半周，电场内没有横向位移。周期结束时速度复原，下一周期各点整体水平平移。',
      tex: tex`T=2\tau+t_{B1}+t_{B2}=${timeExpression(0, arcTotal, 0, firstT, w, u)},\quad \Delta x=${scale(p.drift, w)}`,
    },
  ]
  if (query.target) {
    const target = query.target,
      n = query.n
    const back = target === 'home'
    const id = back ? r.home : r.far,
      occ = n ?? 'n'
    const first = p.crossing(target, 1)
    const multiplier = n === undefined ? 1 : 0,
      shift = (n ?? 0) - 1
    const X = position(multiplier * p.drift, first.x + shift * p.drift, w)
    const Y = scale(first.y, w)
    const time = timeExpression(
      multiplier * arcTotal,
      shift * arcTotal + (back ? arcFar : 0),
      multiplier * firstT,
      shift * firstT + (back ? firstT : p.transit),
      w,
      u,
    )
    const nth = n === undefined ? tex`,\quad n=1,2,\ldots` : ''
    if (query.position)
      answers.push({
        key: 'position',
        label: `进入磁区${zoneName(id)}的位置`,
        tex: tex`(x_{${occ}},y_{${occ}})=\left(${X},${Y}\right)${nth}`,
      })
    if (query.time)
      answers.push({
        key: 'time',
        label: `进入磁区${zoneName(id)}的时刻`,
        tex: tex`t_{${occ}}=${time}${nth}`,
      })
    steps.push(
      {
        title: `定位首次进磁区${zoneName(id)}的事件`,
        detail: back
          ? '先穿过电场，在对侧磁区转过半周，再穿过电场。起点在边界但正进入电场，不能计作首次入磁区。'
          : '第一次穿过电场后即到达指定磁区，横坐标还未改变。',
        tex: back
          ? tex`x_1=\Delta x_{${r.far}},\quad y_1=0,\quad t_1=2\tau+t_{B${r.far}}`
          : tex`x_1=0,\quad y_1=${Y},\quad t_1=\tau`,
      },
      {
        title: '从首次入射推到所求次数',
        detail: '在同一磁区，两次相邻入射之间恰好相隔一个完整周期，纵坐标保持不变。',
        tex: tex`x_n=x_1+(n-1)\Delta x,\quad t_n=t_1+(n-1)T`,
      },
    )
  }
  const numbers = bindings(given, r)
  if (numbers) {
    for (const a of answers) {
      if (a.key === 'E') {
        a.value = Math.abs(numbers.electricY)
        a.unit = 'N/C'
      }
      if (a.key === 'B1' || a.key === 'B2') {
        a.value = Math.abs(+a.key[1] === r.home ? numbers.home.Bz : numbers.far.Bz)
        a.unit = 'T'
      }
    }
    if (query.target && query.n) {
      const c = numbers.crossing(query.target, query.n)
      for (const a of answers) {
        if (a.key === 'position') a.tex += tex`=(${+c.x.toPrecision(8)},${+c.y.toPrecision(8)})\,\mathrm m`
        if (a.key === 'time') {
          a.value = c.time
          a.unit = 's'
        }
      }
    }
  }
  return {
    title: '从速度闭环反演分区电磁场',
    answers,
    steps,
    conditions: [
      `质量 ${r.mass}，电荷 ${r.polarity > 0 ? '+' : '−'}${q}，忽略重力。`,
      `从原点向${r.start > 0 ? '上' : '下'}穿过宽度 ${w} 的电场，首段速率变为原来的 ${Math.abs(r.finish)} 倍。`,
      `两段速度半圆依次在${r.farSide === 1 ? '右' : '左'}、${r.homeSide === 1 ? '右' : '左'}侧，速度图弧长速率相同。`,
    ],
    missing: [],
    checks: [
      '已用初速和边界间距作单位，复核电场做功、返回位移、磁区转角及末速度闭合。',
      '电场强度按力除以电荷量计算，磁感应强度按力除以电荷量与速率的乘积计算。',
    ],
  }
}

export function parseVelocityLoop(text: string): ExamReport | null {
  const s = normalise(text)
  if (
    !s.includes('电场') ||
    !/磁场|磁区|区[12]/.test(s) ||
    !/半圆|半周|180°/.test(s) ||
    !/速度图|速度坐标|横轴vx|横坐标vx|图.{0,6}动点|vx.{0,12}vy/.test(s)
  )
    return null
  const mark = s.search(/\(1\)|求|试问|计算/)
  guard(mark > 0, '请说明需要计算的电场、磁场或跨区事件。')
  const given = s.slice(0, mark)
  const asks = s
    .slice(mark)
    .split(/\(\d+\)/)
    .map((x) => x.replace(/^(?:求|试问|计算)[:，,]?/, ''))
    .filter(Boolean)
  return report(read(given), asks, given)
}
