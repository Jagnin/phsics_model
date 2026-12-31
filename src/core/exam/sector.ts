import { guard, tex, val } from '../modBase'
import type { Answer, ExamReport, Working } from './types'

const pi = Math.PI
const sq = (x: number) => x * x
const bounded = (x: number) => Math.max(-1, Math.min(1, x))

export interface SweepEvent {
  start: number
  end: number
  sweep: number
  kind: 'return' | 'exit'
}

// Lengths here are in units of R. For each polar ray, maximize the positive
// intersection radius over all allowed launch rays. Substitute δ = limit*u²
// on the non-constant segment to remove the square-root endpoint singularity.
function quadrature(angle: number, r: number, beta: number, n: number) {
  const limit = Math.min(angle, beta)
  function integrand(u: number) {
    const half = (limit * u * u) / 2
    const d = 2 * Math.sin(half) * (r * Math.cos(half) - Math.sin(half)) // A−1
    const root = Math.sqrt(d * (2 + d))
    return 2 * limit * u * root * (1 + d + root)
  }
  let sum = integrand(0) + integrand(1)
  for (let i = 1; i < n; i++) sum += (i % 2 === 1 ? 4 : 2) * integrand(i / n)
  const top = Math.hypot(1, r) + r
  return sum / (3 * n) + ((angle - limit) * (top * top - 1)) / 2
}

/**
 * Dimensionless radial launch. The angular coordinate runs from the exit side
 * to the injection side, mirroring the physical axes for positive rotation.
 * At U0 the first magnetic arc connects the two ends of the outer circle.
 * After a radial return the particle can brake to rest at the inner arc, then
 * retrace that radius. Time in the electric annulus is not part of fieldAngle.
 */
export function sectorSweep(angle: number, voltageRatio: number) {
  guard(Number.isFinite(angle) && angle > 0 && angle < pi, '扇形张角须在 0 与 π 弧度之间。')
  guard(Number.isFinite(voltageRatio) && voltageRatio > 0, '电压倍数应为正的有限数。')
  const r = Math.tan(angle / 2) * Math.sqrt(voltageRatio)
  const beta = Math.atan(r)
  guard(Number.isFinite(r) && r > 0, '请检查半径和电压比的量级。')
  const count = angle / (2 * beta)
  guard(count <= 4096, '径向折返次数过多，超出角度扫描的精度范围。')
  // An exact boundary hit terminates at the corner, not after another re-entry.
  const nearest = Math.round(count)
  const exact = nearest > 0 && Math.abs(count - nearest) < 64 * Number.EPSILON * Math.max(1, count)
  const returns = exact ? nearest - 1 : Math.floor(count)
  const events: SweepEvent[] = []
  for (let i = 0; i < returns; i++)
    events.push({
      start: angle - 2 * i * beta,
      end: angle - 2 * (i + 1) * beta,
      sweep: pi + 2 * beta,
      kind: 'return',
    })
  const remaining = exact ? 2 * beta : angle - 2 * returns * beta
  const cosLimit = Math.cos(remaining) - Math.sin(remaining) / r
  guard(cosLimit >= -1 - 1e-9 && cosLimit <= 1 + 1e-9, '末段未找到有效边界交点。')
  const last = remaining + (exact ? pi : Math.acos(bounded(cosLimit)))
  events.push({ start: remaining, end: 0, sweep: last, kind: 'exit' })
  const fieldAngle = returns * (pi + 2 * beta) + last
  // Independently reproject the trajectory endpoint onto the exit ray.
  const x = Math.cos(remaining) + r * (Math.sin(remaining) + Math.sin(last - remaining))
  const y = Math.sin(remaining) + r * (Math.cos(last - remaining) - Math.cos(remaining))
  guard(
    Math.abs(y) <= 1e-8 && x >= 1 - 1e-8 && last > 0 && last <= pi + 2 * beta + 1e-10,
    '出射点不满足磁区几何约束。',
  )

  // For δ ≤ β, put A=cosδ+r sinδ, u=r cosδ−sinδ. Then A²+u²=1+r².
  // ∫(ρ²−1)/2 dδ = ∫(A²−1)dδ + ∫sqrt(r²−u²)(−du).
  const limit = Math.min(angle, beta)
  const u = angle >= beta ? 0 : r * Math.cos(limit) - Math.sin(limit)
  const rho = Math.cos(limit) + r * Math.sin(limit) + Math.sqrt(Math.max(0, sq(r) - sq(u)))
  const curved = ((sq(r) - 1) * limit + r - u * rho + sq(r) * Math.acos(bounded(u / r))) / 2
  const fan = (angle - limit) * r * (r + Math.hypot(1, r))
  const areaRatio = curved + fan
  const coarse = quadrature(angle, r, beta, 256)
  const integral = quadrature(angle, r, beta, 512)
  const error = Math.max(Math.abs(coarse - integral), Math.abs(integral - areaRatio))
  guard(
    Number.isFinite(areaRatio) && areaRatio > 0 && error <= 1e-8 * areaRatio,
    '圆弧包络的解析面积和数值积分未能相互验证，请检查角度与电压比。',
  )
  return {
    angle,
    voltageRatio,
    radiusRatio: r,
    beta,
    events,
    returns,
    remaining,
    fieldAngle,
    areaRatio,
    integral,
    error,
  }
}
type Sweep = ReturnType<typeof sectorSweep>

// Only simplify small rational coefficients and standard angles.
// Unrecognized angles retain their trigonometric form and an approximation.
function fraction(x: number, max = 720) {
  for (let d = 1; d <= max; d++) {
    const n = Math.round(x * d)
    if (Math.abs(n - x * d) < 2e-12 && Number.isSafeInteger(n) && (n !== 0 || x === 0)) return { n, d }
  }
}
function frac(a: string, b: string) {
  return b === '1' ? a : tex`\frac{${a}}{${b}}`
}
function coeff(n: number, term: string) {
  return (n === 1 && term ? '' : String(n)) + term
}
function timesPi(angle: number) {
  const ratio = fraction(angle / pi, 120)
  if (!ratio) return val(angle)
  return frac(coeff(ratio.n, '\\pi'), String(ratio.d))
}
function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a
}
function squareRoot(n: number) {
  let factor = 1
  for (let i = 2; i * i <= n; i++) {
    while (n % (i * i) === 0) {
      n /= i * i
      factor *= i
    }
  }
  return { factor, root: n === 1 ? '' : tex`\sqrt{${n}}` }
}
// In the full-envelope case the result is a sum of a multiple of π,
// a multiple of π√[λ²(1+λ²)], and √(λ²)/2. Collect over a common denominator.
function radicalArea(s: Sweep) {
  const x = fraction(sq(s.radiusRatio), 100)
  const a = fraction(s.angle / pi, 36),
    b = fraction(s.beta / pi, 36)
  if (!x || !a || !b || s.angle < s.beta || x.n > 10000) return
  const gap = a.n / a.d - b.n / b.d
  const radical = squareRoot(x.n * (x.n + x.d)),
    simple = squareRoot(x.n * x.d)
  const a0 = (gap * x.n) / x.d + ((x.n / x.d - 1) * b.n) / (2 * b.d) + x.n / (4 * x.d)
  const a1 = (gap * radical.factor) / x.d
  const p = fraction(a0 + (radical.root ? 0 : a1), 7200)
  const q = fraction(radical.root ? a1 : 0, 7200)
  const t = fraction(simple.factor / (2 * x.d), 7200)
  if (!p || !q || !t || p.n < 0 || q.n < 0) return
  const denom = [p.d, q.d, t.d].reduce((a, b) => (a * b) / gcd(a, b), 1)
  const pieces: string[] = []
  if (p.n) pieces.push(String((p.n * denom) / p.d))
  if (q.n) pieces.push(coeff((q.n * denom) / q.d, radical.root))
  const terms = pieces.length > 1 ? '(' + pieces.join('+') + ')' : pieces[0] === '1' ? '' : pieces[0]
  if (!pieces.length) return
  return frac(terms + '\\pi+' + coeff((t.n * denom) / t.d, simple.root), String(denom))
}

function parseInput(text: string) {
  const source = text
    .normalize('NFKC')
    .replace(/[\s_$]/g, '')
    .replace(/[−–]/g, '-')
    .replace(/\\(?:circ|degree)/g, '°')
    .replace(/\^?{°}/g, '°')
    .replace(/\\frac\{(\w+)\}\{(\w+)\}/g, '$1/$2')
    .replace(/([A-Z])=\((0,R|R,0)\)/g, '$1($2)')
    .replace(/圆弧/g, '弧')
    .replace(/外侧弧/g, '外弧')
    .replace(/内侧弧/g, '内弧')
    .replace(/^\d+[、.]/, '')
    .replace(/^\(\d+分\)/, '')
  if (
    !/内弧/.test(source) ||
    !/外弧/.test(source) ||
    !/(?:辐向|径向)电场/.test(source) ||
    !/匀强磁场/.test(source) ||
    !/扇形|扇区|象限|圆心角|圆环/.test(source)
  )
    return null
  const parts = source.split(/\(\d+\)/)
  const first = parts.length === 1 ? source.search(/求|计算|确定/) : -1
  const given = first < 0 ? parts[0] : source.slice(0, first)
  const queries = first < 0 ? parts.slice(1) : [source.slice(first)]
  const s = given.replace(
    /(?:忽略|不计|不考虑)(?:电子|粒子)?(?:受到的|所受|的)?(?:重力|空气阻力|相互作用)/g,
    '',
  )
  guard(
    !/重力|不均匀|非匀强|匀强电场|旋转电场|外力|恒力|附加|阻力|变速电场|匀变|变化|交变|导体|介质|叠加|同时存在|辐射|碰撞|损失|弹簧|换向|斜向|挡板|反弹|吸收|多次|几次|不垂直|非径向|还受|另有|再加|随时间|反向|第二象限|第三象限|第四象限|其他象限/.test(
      s,
    ),
    '存在额外约束，不能直接按径向静止加速与圆弧离场计算。',
  )
  guard(
    /(?:静止|无初速|初速(?:度)?(?:为|等于)?(?:零|0|可忽略|不计)|(?:可以|可)?忽略(?:的)?初速)/.test(s) &&
      /加速/.test(s) &&
      !/非零初速|初速(?:度)?[^\d,;。]{0,6}[1-9]|初速(?:度)?为v/.test(s),
    '需从内弧静止或以可忽略的初速沿半径向外加速。',
  )
  guard(
    /(?:圆心|同心)/.test(s) &&
      /(?:半径(?:为)?R|R\)[到至]|外弧[^,。;]{0,10}R)/.test(s) &&
      /(?:距[A-Z](?:大于|超过)R|半径(?:为)?R(?:之外|以外|外侧)|外弧(?:外侧|以外|之外)|[rρ]>R)/.test(s),
    '请标明同心外弧的半径 R 及磁场仅分布在外弧以外的扇形区域。',
  )
  const angles = [...s.matchAll(/(\d+(?:\.\d+)?)°/g)].map((m) => Number(m[1]))
  const quarter = /第一象限|四分之一圆/.test(s)
  guard(
    (quarter || angles.length) && angles.every((a) => a === (quarter ? 90 : angles[0])),
    '请明确磁场扇区角度，第一象限对应 90°。',
  )
  const angle = ((quarter ? 90 : angles[0]) * pi) / 180
  guard(angle > 0 && angle < pi, '目前只处理张角小于 180° 的扇形磁区。')
  const upper = s.match(/([A-Z])点?(?:位于|在)(?:上边界|上侧边界|y轴正半轴)|([A-Z])=?\(0,R\)/)
  const lower = s.match(/([A-Z])点?(?:位于|在)(?:下边界|下侧边界|x轴正半轴)|([A-Z])=?\(R,0\)/)
  const high = upper?.[1] || upper?.[2],
    low = lower?.[1] || lower?.[2]
  guard(high && low && high !== low, '请说明外弧两个端点分别落在哪条扇区边界上。')
  guard(angle === pi / 2 || !/(?:x轴正半轴|y轴正半轴|\(R,0\)|\(0,R\))/.test(s), '角度与端点的坐标不一致。')
  const into = /纸面向里|纸面向内|指向纸内|垂直入纸面|⊗/.test(s),
    out = /纸面向外|指向纸外|穿出纸面|⊙/.test(s)
  const neg = /(?<!正)电子|负离子|负粒子|负电粒子|带负电|电荷(?:量)?(?:为)?-/.test(s)
  const pos = /质子|正电子|正离子|正粒子|正电粒子|带正电|电荷(?:量)?(?:为)?\+/.test(s)
  const charge = s.match(
    /(?:电荷量?|带电量|电量)(?:的)?(?:绝对值|大小)?(?:为)?[+-]?([eqQ])(?:[，、,;。的=]|$)/,
  )?.[1]
  guard(/质量(?:为)?m/.test(s) && charge && neg !== pos, '需给出质量 m、明确的电荷符号和电荷量大小。')
  const outwardE = /向外的(?:径向|辐向)电场|(?:径向|辐向)电场(?:的)?方向(?:径向|沿半径)?向外/.test(s)
  const inwardE = /向内的(?:径向|辐向)电场|(?:径向|辐向)电场(?:的)?方向(?:径向|沿半径)?向内/.test(s)
  guard(!(neg ? outwardE : inwardE), '从静止向外加速所需的电场方向与粒子电性矛盾。')
  guard(
    into !== out && /(?:磁感应强度(?:为|大小为?)?|匀强磁场)B/.test(s),
    '请给出磁感应强度 B 和垂直纸面向里或向外的方向。',
  )
  const injection = s.match(
    /(?:从|自|由)([A-Z])点?(?:沿\+?[xy]方向|沿径向|沿半径方向)?(?:进入|射入|入射到)磁场[^。;]{0,28}?(?:到达|到|从|经|至|由)([A-Z])点?(?:后)?(?:离开|出射|出磁场)/,
  )
  guard(
    injection && /直接|一段弧|首次|一次|第一次|一段轨迹/.test(s),
    '需明确标定电压下，粒子首次入射并由一段圆弧到达另一端点。',
  )
  const cw = neg === into
  const start = cw ? high : low,
    end = cw ? low : high
  guard(
    injection[1] === start &&
      injection[2] === end &&
      !(cw && angle !== pi / 2 && /沿\+?y方向/.test(injection[0])) &&
      !/(?:沿-[xy]|沿\+?[xy]负)/.test(s) &&
      !(cw ? /沿\+?x方向/ : /沿\+?y方向/).test(injection[0]),
    '电荷、磁场和入射方向的组合与两端点顺序矛盾。',
  )
  guard(/U0/.test(s) && /(?:电压|电势差)/.test(s), '请用 U₀ 指明连接两端点的基准加速电压。')
  const numbers: Record<string, number> = {}
  let residue = s
  for (const [key, unit] of [
    ['m', 'kg'],
    [charge, 'C'],
    ['R', 'm'],
    ['B', 'T'],
  ]) {
    const m = [
      ...s.matchAll(new RegExp('(?<![a-zA-Z])' + key + '=([0-9.]+)' + unit + '(?![a-zA-Z0-9+·^-])', 'g')),
    ]
    guard(m.length <= 1, '物理量 ' + key + ' 的赋值不唯一。')
    if (m.length) {
      const x = Number(m[0][1])
      guard(Number.isFinite(x) && x > 0, '请核对 ' + key + ' 的正数值及量纲。')
      numbers[key] = x
      residue = residue.replace(m[0][0], '')
    }
  }
  const leftover = residue.replace(/\d+(?:\.\d+)?°|U0|\((?:0,R|R,0)\)|初速(?:度)?(?:为|等于)?0/g, '')
  guard(!/[\d=<>≤≥]/.test(leftover), '另有数值或限制未能核对，请检查是否给了其他初始条件或场区约束。')
  return { angle, start, end, charge, cw, queries, given: s, numbers }
}

const cn = (s: string) => '零一二三四五六七八九十'.indexOf(s)
function voltage(q: string) {
  guard(
    !/[a-zA-Z+-]U0|U0[a-zA-Z]|[×*]|反向|反转|减少到负|负电压|相反/.test(q),
    '请明确给出同极性加速电压的正数倍数。',
  )
  const choices: number[] = []
  const t = q
    .replace(/([一二三四五六七八九十])分之([一二三四五六七八九十])/g, (_, b: string, a: string) => {
      choices.push(cn(a) / cn(b))
      return ''
    })
    .replace(/一半/g, () => {
      choices.push(0.5)
      return ''
    })
    .replace(/([一二三四五六七八九十])倍/g, (_, a: string) => {
      choices.push(cn(a))
      return ''
    })
    .replace(/(\d+(?:\.\d+)?)?U0(?:\/(\d+(?:\.\d+)?))?/g, (raw: string, a: string, b: string) => {
      if (raw !== 'U0') choices.push(Number(a || 1) / Number(b || 1))
      return ''
    })
    .replace(/(\d+(?:\.\d+)?)(?:倍|\/(\d+)|%)/g, (raw: string, a: string, b: string) => {
      choices.push(Number(a) / (b ? Number(b) : raw.endsWith('%') ? 100 : 1))
      return ''
    })
  guard(
    !/[0-9+·\/\-=<>≥≤]|再[增加]|提高了|减少了|降低了|增大了|减小了|k倍|翻倍|上一次|前一问/.test(t) &&
      choices.length <= 1,
    '请明确本问的电压是初值 U₀ 的多少倍。',
  )
  guard(
    choices.length || !/改变|改成|变为|降至|调至|增加|升至|提高|倍|此前|上述|此时/.test(t) || /U0/.test(q),
    '未给出可计算的电压比例。',
  )
  const factor = choices[0] ?? 1
  guard(
    factor > 0 &&
      Number.isFinite(factor) &&
      !(/降至/.test(q) && factor >= 1) &&
      !(/升至/.test(q) && factor <= 1),
    '电压倍数或变化方向不合理。',
  )
  return factor
}

export function parseSector(text: string): ExamReport | null {
  const data = parseInput(text)
  if (!data) return null
  const { angle, start, end, charge: e, cw, queries, numbers, given } = data
  const { m, B, R } = numbers,
    q0 = numbers[e]
  const steps: Working[] = [],
    checks: string[] = [],
    answers: Answer[] = [],
    missing: string[] = []

  const r0 = Math.tan(angle / 2)
  const c = fraction(sq(r0) / 2)
  const initial = c
    ? frac(coeff(c.n, e + 'B^2R^2'), coeff(c.d, 'm'))
    : tex`\frac{${e}B^2R^2}{2m}\tan^2\frac{\alpha}{2}`
  const u = m && B && R && q0 ? (q0 * sq(B * R * r0)) / (2 * m) : undefined
  guard(u === undefined || (Number.isFinite(u) && u > 0), '请核对电压计算的参数量级。')
  steps.push(
    {
      title: '把加速电压换成轨迹半径',
      detail: '从静止加速到外弧，电场力做功等于动能增量。磁场力垂直速度，只改变方向。',
      tex: tex`${e}U=\tfrac12 mv^2,\qquad r=\frac{mv}{${e}B}`,
    },
    {
      title: '用首段圆弧标定电压',
      detail: `外弧的两端 ${start}、${end} 是两圆的公共点。轨迹圆心位于入射点的切线上，两圆心连线平分张角 α。`,
      tex: tex`r_0=R\tan\frac{\alpha}{2},\qquad U_0=${initial}`,
    },
  )
  checks.push('半径正比于加速电压的平方根。标定时首段磁弧与外弧在两个端点相交。')
  for (const query of queries) {
    const ask = query.replace(/[。;?]+$/, '')
    if (!ask) continue
    const unknown = () => missing.push('未覆盖本问的条件或所求量。' + ask.slice(0, 52))
    if (
      /磁场改变|改变磁|反向|另|其余|附加|阻力|碰撞|电势能|动能|加速度|功率|证明|轨迹图|位移|路程|周期|方向|第[一二三\d]|首次|多少次|次数|最长|最短|最小|最大|初速度|变为负|改变粒子|电荷变化|轨迹半径|电场强度|速率|速度大小|磁场强度|磁感应强度|改变半径|重力|再加|若有/.test(
        ask,
      )
    ) {
      unknown()
      continue
    }
    const time = /时间|时长|历时|多久|用时/.test(ask)
    const area = /面积/.test(ask)
    if (!time && !area) {
      if (/U0|加速电压|电压大小|电势差/.test(ask) && !/改变|若|当|[1-9]|磁场|半径|速度|倍/.test(ask)) {
        answers.push({ key: 'voltage', label: '标定加速电压', tex: 'U_0=' + initial, value: u, unit: 'V' })
      } else unknown()
      continue
    }
    if (time === area || !/磁场|磁区/.test(ask) || /电场和|电场及|电场内|电场中|电场与|全过程/.test(ask)) {
      unknown()
      continue
    }
    if (time && !new RegExp('(?:由|自|从)' + start + '点?(?:出发|进入|射入|入射)').test(ask)) {
      unknown()
      continue
    }
    if (
      area &&
      (!/所有|各点|任意|全部/.test(ask + given) ||
        !(ask.includes('外弧') || ask.includes(start + end) || ask.includes(end + start)))
    ) {
      unknown()
      continue
    }
    const s = sectorSweep(angle, voltage(ask))
    const { radiusRatio: r, fieldAngle: phi, beta, areaRatio: S } = s
    steps.push({
      title: time ? '重新确定每次回穿的角度' : '确定所有入射方向的轨道半径',
      detail: `本问电压为初值的 ${val(s.voltageRatio)} 倍。以外弧半径作长度单位，轨迹圆心到 O 的距离为 √(1+λ²)。`,
      tex: tex`\lambda=\frac rR=\sqrt{\frac{U}{U_0}}\tan\frac\alpha2\approx ${val(r)},\quad\beta=\arctan\lambda`,
    })
    if (time) {
      const count = s.returns
      const last = s.events.at(-1)!.sweep
      const simple = fraction(phi / pi, 60) && fraction(angle / pi, 60) && fraction(beta / pi, 60)
      const answer = simple
        ? tex`t=${frac(timesPi(phi) + ' m', e + 'B')}`
        : tex`t=\frac{m\Phi}{${e}B}\approx ${val(phi)}\frac{m}{${e}B}`
      const value = m && q0 && B ? (m * phi) / (q0 * B) : undefined
      answers.push({ key: 'time', label: '磁场内累计运动时间', unit: 's', value, tex: answer })
      steps.push(
        {
          title: '检查是否先回到外弧',
          detail:
            '若不先碰侧边，粒子离开入射点后再次距 O 为 R 时，轨迹转角 φ 满足下式。第一个正根是 π+2β，此时两交点对 O 张角为 2β。',
          tex: tex`\sin\varphi+\lambda(1-\cos\varphi)=0`,
        },
        {
          title: '按出界先后累计圆心角',
          detail: `一次完整回穿使粒子的位置极角减少 2β，磁场内转过 π+2β。回到外弧时速度沿半径向内，电场使其在内弧处减至静止，再沿原半径加速返回。本问共回穿 ${count} 次。`,
          tex: tex`n=${count},\quad\psi=\alpha-2n\beta\approx ${val(s.remaining)}`,
        },
        {
          title: '求末段碰到扇区边线的时刻',
          detail: '以出射边为横轴，末段的纵坐标降到零时离场。取轨迹圆与这条射线的第一个有效交点。',
          tex: tex`\varphi=\psi+\arccos(\cos\psi-\sin\psi/\lambda)\approx ${val(last)}`,
        },
        {
          title: '只累加磁场内的时间',
          detail: '磁场中每段的角速度相同。电场内的减速和重新加速时间不计入本问。',
          tex: tex`\Phi=n(\pi+2\beta)+\varphi,\qquad ${answer}`,
        },
      )
      checks.push('末段交点已代回坐标检验，位于出射射线上且不在外弧以内。')
    } else {
      const exact = radicalArea(s)
      const answer = exact ? 'S=' + exact + 'R^2' : tex`S\approx ${val(S)}R^2`
      answers.push({
        key: 'area',
        label: '磁区内轨迹覆盖面积',
        tex: answer,
        value: R ? S * R * R : undefined,
        unit: 'm²',
      })
      steps.push(
        {
          title: '沿每条射线找最外侧交点',
          detail:
            '令 θ 为观察射线距出射边的角度，δ 为发射半径超出 θ 的角度。将轨迹圆方程写成关于径向距离 ρR 的二次式，取外侧的根。',
          tex: tex`A=\cos\delta+\lambda\sin\delta,\quad \rho=A+\sqrt{A^2-1}`,
        },
        {
          title: '合并重叠轨迹',
          detail:
            'A 在 0 到 β 递增，以后递减。可取的发射角差不超过 α−θ，所以最大值取在较小者。δ 从零连续变化，覆盖的径向距离没有空隙。再次入射也不会增加已覆盖的区域。',
          tex: tex`\delta_*=\min(\beta,\alpha-\theta),\quad \frac{S}{R^2}=\frac12\int_0^\alpha[\rho(\delta_*)^2-1]\,d\theta`,
        },
        {
          title: '分段计算覆盖面积',
          detail:
            '令 u=λcosδ−sinδ，则 du=−A dδ。令 L 为 α 和 β 中较小者。先算 0 到 L 的变动部分，当 α 更大时还需加上半径固定的扇环。',
          tex: tex`\frac12\int_0^L(\rho^2-1)d\delta=\int_0^L (A^2-1)d\delta+\int_{u(L)}^\lambda\sqrt{\lambda^2-u^2}\,du`,
        },
        {
          title: '积分并用计算机核对',
          detail:
            angle >= beta
              ? '此时 u(L)=0，第二项是四分之一圆面积。其余部分按三角函数积分和扇环面积计算。'
              : '扇区张角小于 β，只积分到 α。对径向包络用两种步长分别积分，核对解析结果。',
          tex:
            angle >= beta
              ? tex`\frac{S}{R^2}=(\alpha-\beta)\lambda(\lambda+\sqrt{1+\lambda^2})+\frac{(\lambda^2-1)\beta+\lambda}{2}+\frac{\pi\lambda^2}{4}`
              : answer,
        },
      )
      checks.push(
        `解析面积与 256、512 等分的辛普森积分相互核对，S/R² 约为 ${Number(S.toPrecision(10))}，最大差 ${s.error.toExponential(2)}。`,
      )
    }
  }
  guard(answers.length > 0, '请明确所求为标定电压、从指定弧端进入磁场的累计时间或所有入射点的磁区覆盖面积。')
  guard(
    answers.every((a) => a.value === undefined || (Number.isFinite(a.value) && a.value > 0)) &&
      new Set(answers.map((a) => a.key)).size === answers.length,
    '读数重复或量级越界，请核对参数并拆开同类小问。',
  )
  return {
    title: '扇形磁区中的径向入射',
    conditions: [
      `磁场扇区张角 ${val((angle * 180) / pi)}°，粒子从外弧 ${start} 端进入，沿${cw ? '顺' : '逆'}时针偏转。`,
      '采用理想径向电场与垂直匀强磁场，仅计电磁力。内弧为可折返的场区边界，离开扇区侧边即结束。',
    ],
    answers,
    steps,
    checks,
    missing,
  }
}
