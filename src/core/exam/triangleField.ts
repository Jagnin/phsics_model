import { guard, tex, val } from '../modBase'
import type { Answer, ExamReport, Working } from './types'

const pi = Math.PI
const near = (a: number, b: number) => Math.abs(a - b) < 2e-10 * Math.max(1, Math.abs(a), Math.abs(b))
type Point = [number, number]
export interface BeamGeometry {
  /** Radians below the +x axis, then the angle from OA to OC. */
  tilt: number
  wedge: number
  /** y/L=−parabola (x/L)^2, E=electric |q|B²L/m. */
  parabola: number
  electric: number
}
export interface FocusGeometry {
  center: Point
  radius: number
  target: Point
  /** Magnitude of the rectangular field in units of B. */
  fieldRatio: number
}

// Coordinates use L as the length unit; speeds use |q| B L/m. At launch
// v is parallel to AC and bends clockwise, so the centre lies along −OC.
export function triangleBeam(g: BeamGeometry) {
  const { tilt: a, wedge: b, parabola: p, electric: f } = g
  guard(
    [a, b, p, f].every(Number.isFinite) && a > 0 && b > 0 && a + b <= pi / 2 + 1e-12 && p > 0 && f > 0,
    '请检查三角形的倾角、顶角及电场参数。',
  )
  const ca = Math.cos(a),
    sa = Math.sin(a),
    cb = Math.cos(b)
  const sweep = pi - 2 * b
  // If the AO crossing happens before a quarter-turn, the OC clearance
  // decreases until that crossing. Otherwise check the interior minimum.
  const radiusMax = Math.sin(b) / Math.sin(Math.min(sweep, pi / 2))
  const xMax = ca
  const xMin = Math.max(0, ca * (1 - 2 * cb * radiusMax))
  const gap = sa - p * ca * ca
  guard(gap > 0, '抛物线须在入射点的上方。')
  const zeroSpeed = Math.sqrt(2 * f * gap)
  const linear = 4 * f * cb * (2 * p * ca * ca - sa)
  const quadratic = 1 - 8 * f * p * ca * ca * cb * cb
  const parallel = near(a, b)
  const uniform = parallel && near(linear, 0) && near(quadratic, 0)
  if (uniform) {
    for (const radius of [0, radiusMax / 3, radiusMax]) {
      const t = 1 - 2 * radius * cb
      const speed2 = radius * radius + 2 * f * (sa * t - p * (ca * t) ** 2)
      guard(near(speed2, zeroSpeed ** 2), '不同入射点的动能复核不一致。')
    }
  }
  guard(
    [radiusMax, sweep, zeroSpeed, linear, quadratic].every(Number.isFinite) && radiusMax > 0 && zeroSpeed > 0,
    '输入量级超出计算范围。',
  )
  return { radiusMax, sweep, xMin, xMax, zeroSpeed, parallel, uniform, linear, quadratic, parabola: p }
}
type Beam = ReturnType<typeof triangleBeam>

/**
 * A continuum of parallel rays crossing a circle and meeting at F requires
 * all orbit centres to lie on two circles: the translated entry circle and
 * the orbit-radius circle about F. They must coincide. For all post-bend rays
 * to hit the disk, also constrain the exit height, not only its aperture.
 */
export function rectangularFocus(beam: Beam, g: FocusGeometry) {
  guard(beam.uniform, '离开电场的全束必须平行且等速。')
  const {
    radius: a,
    center: [cx, cy],
    target: [fx, fy],
    fieldRatio,
  } = g
  guard(
    [cx, cy, fx, fy, a, fieldRatio].every(Number.isFinite) && a > 0 && fieldRatio > 0 && cy >= a,
    '请核对末圆的位置、半径和矩形区磁感应强度。',
  )
  const nx = (fx - cx) / a,
    ny = (fy - cy) / a
  guard(near(Math.hypot(nx, ny), 1), '指定出射点须在末圆的圆周上。')
  guard(
    Math.abs(nx) > 1e-8 && Math.abs(ny) > 1e-8,
    '末圆的径向位置对应水平或竖直出射，不能用一般上下边穿越模型。',
  )
  const clockwise = nx > 0
  const dx = clockwise ? -ny : ny,
    dy = Math.abs(nx)
  const r = beam.zeroSpeed / fieldRatio
  const shift = Math.sign(dx) * r * (1 - dy),
    height = r * Math.abs(dx)
  const left = beam.xMin + Math.min(0, shift),
    right = beam.xMax + Math.max(0, shift)
  const width = right - left
  const area = width * height
  // Let z be the top edge height. The entire ribbon must first clear the
  // electric field and the rectangle must end below the disk's lower arc.
  const minTop = height - beam.parabola * Math.max(0, left) ** 2
  const gapX = Math.max(left - cx, cx - right, 0)
  const maxTop = cy - Math.sqrt(Math.max(0, a * a - gapX * gapX))
  let low = minTop,
    high = maxTop
  const limit = (slope: number, rhs: number) => {
    if (slope > 0) high = Math.min(high, rhs / slope)
    else low = Math.max(low, rhs / slope)
  }
  // Signed distance to the line and along-track projection are affine in
  // the inlet coordinate. It suffices to test both ends, including tangency.
  for (const x of [beam.xMin + shift, beam.xMax + shift]) {
    const base = nx * (x - cx) - ny * cy
    limit(ny, a - base)
    limit(-ny, a + base)
    limit(dy, dy * cy - dx * (x - cx))
  }
  const feasible = low <= high + 1e-10
  const maxOffset = Math.max(
    ...[beam.xMin, beam.xMax].map((x) => Math.abs(nx * (x + shift - cx) + ny * (maxTop - cy))),
  )
  guard([low, high, area, maxOffset].every(Number.isFinite) && area > 0, '请检查末圆和束流的位置。')
  return {
    field: beam.zeroSpeed / a,
    clockwise,
    dx,
    dy,
    height,
    width,
    shift,
    area,
    minTop,
    maxTop,
    low,
    high,
    feasible,
    maxOffset,
  }
}

function fraction(x: number) {
  for (let d = 1; d <= 720; d++) {
    const n = Math.round(d * x)
    if (n > 0 && Math.abs(x * d - n) < 1e-11 && n <= 100000) return { n, d }
  }
}
function simple(x: number) {
  const t = fraction(x * x)
  if (!t) return
  let k = t.n * t.d,
    f = 1
  for (let j = 2; j * j <= k; j++)
    while (k % (j * j) === 0) {
      k /= j * j
      f *= j
    }
  let n = f,
    d = t.d
  for (let i = 2; i <= Math.min(n, d); i++)
    while (n % i === 0 && d % i === 0) {
      n /= i
      d /= i
    }
  return { n, d, root: k === 1 ? '' : tex`\sqrt{${k}}` }
}
function expression(x: number, num: string, den = '') {
  const t = simple(x)
  if (!t) return tex`\approx ${val(x)}${den ? tex`\frac{${num}}{${den}}` : num}`
  const top = (t.n === 1 ? '' : String(t.n)) + t.root + num
  const bottom = (t.d === 1 ? '' : String(t.d)) + den
  return '=' + (bottom ? tex`\frac{${top}}{${bottom}}` : top)
}

function parseFactor(raw: string) {
  const t = raw.replace(/[()·*]/g, '')
  guard(
    /^(?:\d+(?:\.\d+)?)?(?:√\d+)?(?:\/\d+(?:\.\d+)?)?$/.test(t),
    '无法识别系数或单位，请用简单的分数或根式。',
  )
  const [top, d] = t.split('/')
  const [factor, sqrt] = top.split('√')
  const z = (Number(factor || 1) * Math.sqrt(Number(sqrt ?? 1))) / Number(d ?? 1)
  guard(z > 0 && Number.isFinite(z), '比例系数须为正数。')
  return z
}
function coord(expr: string) {
  if (expr === '0') return 0
  const parts = expr.match(/[+-]?[^+-]+/g) ?? []
  guard(parts.length > 0 && parts.join('') === expr, '请用 L 表示末圆坐标。')
  return parts.reduce((total, item) => {
    guard(/^[+-]?[\d.√/]*L(?:\/[\d.]+)?$/.test(item), '末圆坐标需为长度。')
    return total + (item.startsWith('-') ? -1 : 1) * parseFactor(item.replace(/^[+-]/, '').replace('L', ''))
  }, 0)
}
function point(s: string): Point {
  const pair = s.split(',')
  guard(pair.length === 2, '末圆坐标需含横、纵两个分量。')
  return [coord(pair[0]), coord(pair[1])]
}

function parseGeometry(s: string) {
  const labels = s.match(/直角三角形O([A-Z])([A-Z])/)
  guard(labels && labels[1] !== labels[2], '请明确原点和三角形顶点。')
  const [, a, c] = labels
  guard(
    new RegExp(c + '(?:点)?(?:为|是)直角(?:顶点|点)|直角顶点(?:是|为)' + c).test(s),
    '请说明直角所在的顶点。',
  )
  guard(new RegExp('(?:O' + a + '|' + a + 'O)(?:的)?(?:边)?长(?:为)?L').test(s), '请用 L 表示斜边长度。')
  const inclination = s.match(/x轴正(?:向|方向|半轴)(?:的)?下方(\d+(?:\.\d+)?)°/)
  const wedge = s.match(new RegExp('∠(?:' + a + 'O' + c + '|' + c + 'O' + a + ')(?:=|为)([0-9.]+)°'))
  guard(
    inclination && wedge && /第四象限/.test(s) && new RegExp('(?:O' + a + '|' + a + 'O)(?:的)?上方').test(s),
    '请注明斜边倾角、原点处内角和电场所在侧。',
  )
  guard(
    new RegExp(a + '(?:点|处)?[^。;]{0,28}(?:向|指向|朝)' + c).test(s) && /不同|各异|连续|大小不一/.test(s),
    '需要从斜边端点沿直角边发射不同速率的粒子。',
  )
  const initial = s.split(/[。;]/)[0]
  const positive = /q>0|正电荷|正粒子|带正电|电荷量(?:均)?(?:为)?\+q/.test(s)
  const negative = /q<0|负电荷|负粒子|带负电|电荷量(?:均)?(?:为)?-q/.test(s)
  const out = /垂直(?:于)?纸面向外|向纸外/.test(initial)
  const into = /垂直(?:于)?纸面向里|向纸内/.test(initial)
  guard(
    positive !== negative && out !== into && positive === out,
    '请核对粒子电性和三角形磁场方向。初始洛伦兹力必须指向三角形内部。',
  )
  guard(
    /质量(?:均)?(?:为)?m/.test(s) && /电荷量(?:均)?(?:为)?[+-]?q/.test(s) && /匀强磁场B/.test(initial),
    '请明确质量 m、电荷 q 与三角形匀强磁场 B。',
  )
  guard(
    /忽略[^。;]{0,18}重力|不计[^。;]{0,12}重力/.test(s) &&
      !/叠加|同时有|变化|另受|还受|外力|电场反向|阻力|吸收|损失|非匀强|非均匀|周期性|交变|碰撞|折返|逆时针|不垂直|倾斜入射|重力不可忽略|不包括边|固定速度|相对论效应显著/.test(
        s,
      ),
    '请核对是否忽略重力，有附加作用时不能套用静态分区模型。',
  )
  guard(
    /边线|边界|含边|包括边|及边上|与边上/.test(initial) && !/不含边|不包括边|边界无场|边界没有/.test(initial),
    '粒子恰好与直角边相切时是否继续受磁场力取决于边界规定，请注明磁区包含边界。',
  )
  const vertical = positive ? /沿y轴正(?:方)?向|沿\+y/ : /沿y轴负方向|沿-y/
  guard(
    vertical.test(s) && /处处相同|匀强电场|均匀电场/.test(s),
    '电场须使粒子沿 y 轴正向加速，且场强处处相同。',
  )
  const line = s.match(/抛物线y=-([\d.√]*)x2\/\(([\d.√]*)L\)下方/)
  const e = s.match(/E=([\d.√]*)qB2L\/\(([\d.√]*)m\)(?=[,;。]|$)/)
  guard(line && e && positive, '请核对抛物线系数与电场量纲，当前仅支持 q 为正的场强幅值表示。')
  const p = parseFactor(line[1]) / parseFactor(line[2])
  const f = parseFactor(e[1]) / parseFactor(e[2])
  const tilt = (Number(inclination[1]) * pi) / 180,
    beta = (Number(wedge[1]) * pi) / 180
  return { a, c, beta, tilt, positive, beam: triangleBeam({ tilt, wedge: beta, electric: f, parabola: p }) }
}
function parseAperture(s: string) {
  const rect = s.match(
    /矩形匀强磁(?:场|区)[^。;]{0,45}(?:磁感应强度|场强)(?:大小)?(?:为)?([\d.√]*)B(?=[,。;]|$)/,
  )
  const disk = s.match(/以\(([^()]+)\)为圆心[,、]半径(?:为)?([^。;]+?)的圆形磁(?:场|区)/)
  const exit = s.match(/(?:最后|最终)?(?:都|均)?(?:从|由)\(([^()]+)\)(?:点)?(?:射出|离开|出射)/)
  guard(
    rect &&
      disk &&
      exit &&
      /下边(?:缘)?平行于?x轴|下边(?:缘)?与x轴平行/.test(s) &&
      /电场(?:之|的)?上方?|电场上面/.test(s) &&
      /(?:均|都)(?:从|由)/.test(s),
    '请确认矩形磁场的方向条件、相对位置、磁感应强度及末圆半径、圆心、共同出口。',
  )
  guard(
    !/与电场重叠|部分重叠|交叠|开孔|选取|狭缝|筛选|部分粒子|侧边进入|宽度为|高度为/.test(s),
    '给定的场区边界或选束规则需要另行分析。',
  )
  return {
    fieldRatio: parseFactor(rect[1]),
    center: point(disk[1]),
    radius: coord(disk[2]),
    target: point(exit[1]),
  }
}
function display(t: number) {
  return Number(t.toPrecision(6))
}
function symbolicArea(b: Beam, r: ReturnType<typeof rectangularFocus>) {
  const w = simple(r.height * (b.xMax - b.xMin)),
    d = simple(r.height * Math.abs(r.shift))
  if (!w || !d) return tex`\approx ${val(r.area)}L^2`
  function term(t: NonNullable<typeof w>) {
    const k = (t.n === 1 && t.root ? '' : String(t.n)) + t.root
    return t.d === 1 ? k : tex`\frac{${k}}{${t.d}}`
  }
  return tex`=\left(${term(w)}+${term(d)}\right)L^2`
}

export function parseTriangleField(text: string): ExamReport | null {
  const raw = text
    .normalize('NFKC')
    .replace(/[\s$_]/g, '')
    .replace(/[−–]/g, '-')
    .replace(/\^2/g, '2')
    .replace(/\\angle/g, '∠')
    .replace(/\\sqrt\{(\d+)\}/g, '√$1')
  if (
    !/直角三角形/.test(raw) ||
    !/粒子/.test(raw) ||
    !/匀强磁场/.test(raw) ||
    !/抛物线/.test(raw) ||
    !/电场/.test(raw)
  )
    return null
  const [given, ...questions] = raw.replace(/^\d+[.、]\(\d+分\)/, '').split(/\(\d+\)/)
  guard(questions.length > 0, '请用括号编号区分三角形内、加速区与后续聚焦等小问。')
  const { a, c, beam: b } = parseGeometry(given)
  const answers: Answer[] = [],
    steps: Working[] = [],
    missing: string[] = [],
    checks: string[] = []
  const conditions = [
    `三角形位于 O${a} 下方，${c} 为直角顶点。粒子带正电，从 ${a} 沿 ${a}${c} 发射，磁场包含各边。`,
    '长度按 L、速率按 qBL/m、时间按 m/(qB) 归一化。仅计电场力与洛伦兹力。',
  ]
  const asked = new Set<string>()
  for (const t of questions) {
    if (!t) continue
    if (
      /改变|变为|若|假设|另|追加|再加|反向|不计|碰撞|初速为[1-9]|第二次|第三次|是否|证明|动能|动量|冲量|加速度|位移|轨迹图/.test(
        t,
      )
    ) {
      missing.push('未解额外条件或其他问题。' + t.slice(0, 42))
      continue
    }
    if (
      new RegExp('(?:' + a + 'O|O' + a + ').{0,5}离开').test(t) &&
      (/三角形/.test(t) || (/边离开/.test(t) && !/电场|矩形|圆形/.test(t)))
    ) {
      if (/速率范围|速度范围|速度大小范围/.test(t)) asked.add('speedRange')
      if (/多久|时间|时长/.test(t)) asked.add('time')
      if (!/多久|时间|时长|范围/.test(t)) missing.push('未识别首段所求物理量。')
    } else if (
      new RegExp('从' + a + '点?').test(t) &&
      /零初速|从静止|初速(?:度)?为(?:零|0)/.test(t) &&
      /出电场|离开电场/.test(t) &&
      /速度|速率/.test(t)
    )
      asked.add('exitSpeed')
    else if (/圆形磁场|圆形磁区/.test(t) && /磁感应强度|场强|B1/.test(t)) asked.add('focusField')
    else if (/矩形/.test(t) && /最小|至少/.test(t) && /面积/.test(t)) asked.add('area')
    else missing.push('未解此问，请核对条件和所求量。' + t.slice(0, 42))
  }
  if (asked.has('speedRange') || asked.has('time')) {
    const coeff = expression(b.radiusMax, 'qBL', 'm')
    const t = expression(b.sweep / pi, '\\pi m', 'qB')
    if (asked.has('speedRange'))
      answers.push({
        key: 'speedRange',
        label: '从斜边离场的初速',
        tex: tex`0<v\le v_{\max},\quad v_{\max}${coeff}`,
        unit: 'm/s',
      })
    if (asked.has('time')) answers.push({ key: 'time', label: '三角形内的运动时间', tex: 't' + t, unit: 's' })
    steps.push(
      {
        title: '沿直角边进入磁区',
        detail: `记 ∠${a}O${c} 为 β。粒子沿 ${a}${c} 出发，向三角形内部顺时针偏转。由弦切角，回到斜边前转过 π−2β，所需时间与速率无关。`,
        tex: tex`r=\frac{mv}{qB},\quad\phi=\pi-2\beta,\quad t=\frac{m\phi}{qB}`,
      },
      {
        title: '检查是否提前越过另一条直角边',
        detail: `轨迹圆心到 O${c} 的距离为 Lsinβ。转角为 u 时，粒子与该边相距 Lsinβ−r sin u。只要在到达斜边前此距离始终非负，就不会提前离开。`,
        tex: tex`r\sin(\min(\phi,\pi/2))\le L\sin\beta`,
      },
    )
    checks.push('临界轨迹允许与边界接触。速率下界不含零，因为静止粒子不会沿磁弧运动。')
  }
  if (asked.has('exitSpeed')) {
    answers.push({
      key: 'exitSpeed',
      label: '由静止加速后的速率',
      tex: 'v_0' + expression(b.zeroSpeed, 'qBL', 'm'),
      unit: 'm/s',
    })
    conditions.push(`将零初速粒子视为在 ${a} 点刚进入电场，沿竖直方向加速。`)
    steps.push({
      title: '按竖直位移计算电场力做功',
      detail:
        '设斜边向下的倾角为 α，抛物线写作 y=−p x²/L。从静止开始时横坐标不变，竖直位移由上边界与斜边的高度差决定。',
      tex: tex`\Delta y=L(\sin\alpha-p\cos^2\alpha),\quad v_0^2=\frac{2qE\Delta y}{m}`,
    })
  }
  if (asked.has('focusField') || asked.has('area')) {
    if (!b.uniform) {
      missing.push('全束没有等速平行离开电场，不能采用平行束聚焦公式。')
    } else {
      const disk = parseAperture(given)
      const r = rectangularFocus(b, disk)
      const direction = r.clockwise ? '向外' : '向里'
      conditions.push('以下按整束从矩形下边进入、上边穿出，磁场之间不叠加的理想模型，检查聚焦所需的条件。')
      steps.push(
        {
          title: '核验整束离开电场时等速',
          detail: `α=β，故粒子在斜边上转为竖直向上。令 ξ=r/L，s=1−2ξcosβ，f=Em/(qB²L)。代入电场的高度差后，ξ 的一次项、二次项均为零，出射速率等于静止加速时的速率。`,
          tex: tex`\left(\frac{mv_0}{qBL}\right)^2=\xi^2+2f(s\sin\alpha-p s^2\cos^2\alpha)`,
        },
        {
          title: '由共同出射点确定末圆轨迹',
          detail:
            '记末圆圆心为 H，半径为 a，出口为 F。平行束进入时，轨迹圆心是入射点沿同一法向平移的结果，因此在一个半径为 a 的圆上。又因全部经过 F，这些轨迹圆心到 F 等距。两圆有连续公共弧，只能重合。',
          tex: tex`r_1=a,\qquad B_1=\frac{mv_0}{qa}`,
        },
        {
          title: '按入射方向判定磁场朝向',
          detail: `入射点到轨迹圆心的向量等于 HF 向量。选取向上分量为正的速度方向，单位向量约为 (${display(r.dx)}, ${display(r.dy)})。正电荷受力指向轨迹圆心，末圆磁场必须垂直纸面${direction}。`,
        },
      )
      if (asked.has('focusField'))
        answers.push({
          key: 'focusField',
          label: '末圆磁场必要条件 · 垂直纸面' + direction,
          tex: 'B_1' + expression(r.field, 'B'),
          unit: 'T',
        })
      if (asked.has('area')) {
        steps.push({
          title: '求容纳整束圆弧的矩形下界',
          detail: `用 u 表示上边出射的单位速度，r₂ 为矩形内回旋半径。束宽为 ${display(b.xMax - b.xMin)}L，每条弧横移 ${display(Math.abs(r.shift))}L，高 ${display(r.height)}L。矩形必须同时容纳起点和终点。`,
          tex: tex`h=r_2|u_x|,\quad w=\Delta x+r_2(1-u_y),\qquad S\ge wh`,
        })
        answers.push({
          key: r.feasible ? 'area' : 'areaBound',
          label: r.feasible ? '矩形最小面积' : '理想整束的面积下界',
          tex: (r.feasible ? 'S_{\\min}' : 'wh') + symbolicArea(b, r),
          unit: 'm²',
        })
      }
      checks.push(
        '末圆内能从入点 K 穿过出口 F 的等半径轨道，圆心只能在 H 或 K+F−H。前者沿边界相切，故真正穿过末圆的粒子入射方向唯一。矩形同一侧边不能让一段不同起点的弧以同一方向出射。',
      )
      if (!r.feasible) {
        checks.push(
          `若矩形与电场、末圆均不重叠，其上边高度 z/L 应在 ${display(r.minTop)} 至 ${display(r.maxTop)} 之间。再要求整束射线能碰到末圆后，须同时满足 z/L≥${display(r.low)} 和 z/L≤${display(r.high)}，没有可行交集。`,
        )
        missing.push(
          '整束聚焦与不重叠放置条件有冲突。以上给出必要条件，不能据此认定面积下界可以达到。请核对原图的场区位置、重叠规则及实际通过的粒子范围。',
        )
      } else
        checks.push(
          '已核对整束从矩形上边离开后能沿向前方向与末圆相交，且可将矩形放在不与上下场区重叠的位置。',
        )
    }
  }
  guard(answers.length, '现有条件未能可靠求出指定物理量。请核对粒子初始方向、磁区几何与所求量。')
  return { title: '三角形磁区偏转与平行束聚焦', conditions, answers, steps, checks, missing }
}
