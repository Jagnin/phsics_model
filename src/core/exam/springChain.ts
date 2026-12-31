import { close, guard, positive, numberOf, tex } from '../modBase'
import { headOn } from './transfer'
import type { ExamReport } from './types'

/** SI units. Forces are actual contact forces in N, not coefficients. */
export function riseSpeed(mass: number, g: number, height: number, v0: number, drag: number) {
  for (const q of [mass, g, height, v0]) positive(q, '质量、重力加速度、竖直上升高度与初速')
  guard(numberOf(drag, '滑动摩擦力') >= 0, '上抛摩擦力不能为负。')
  const square = v0 * v0 - 2 * (g + drag / mass) * height
  guard(Number.isFinite(square) && square > 0, '初速度不足以到达下环并发生非零相对速度的碰撞。')
  close((mass * v0 * v0) / 2, (mass * square) / 2 + (mass * g + drag) * height, '上抛功与动能')
  return Math.sqrt(square)
}

export function springThreshold(mass: number, g: number, k: number, maxStatic: number) {
  for (const q of [mass, g, k]) positive(q, '质量、重力加速度、劲度系数')
  guard(numberOf(maxStatic, '最大静摩擦力') >= mass * g, '弹簧为原长时，上环的静摩擦力不足以平衡重力。')
  const compression = (maxStatic + mass * g) / k
  close(k * compression, mass * g + maxStatic, '上环的临界平衡')
  return compression
}

export function brakingFriction(mass: number, g: number, k: number, speed: number, distance: number) {
  for (const q of [mass, g, k, speed, distance]) positive(q, '质量、重力加速度、劲度系数、减速初速与停止距离')
  const decel = speed ** 2 / (2 * distance)
  const initial = mass * (decel - g)
  const last = initial - k * distance
  guard(last >= -1e-12 * mass * decel, '到达指定距离前将需要负摩擦力，请核对初速度或匀减速条件。')
  const at = (x: number) => {
    guard(Number.isFinite(x) && x >= 0 && x <= distance, '位移应在匀减速行程以内。')
    return Math.max(0, initial - k * x)
  }
  close(
    (mass * speed ** 2) / 2,
    mass * g * distance + (k * distance ** 2) / 2 + ((at(0) + at(distance)) * distance) / 2,
    '重力势能、弹性势能与摩擦热',
  )
  return { decel, at }
}

export interface SpringChainInput {
  massA: number
  massB: number
  massC: number
  g: number
  k: number
  height: number
  initialSpeed: number
  dragC: number
  maxStaticB: number
}
export function solveSpringChain(p: SpringChainInput) {
  const { massA: A, massB: B, massC: C, g, k } = p
  const incoming = riseSpeed(C, g, p.height, p.initialSpeed, p.dragC)
  const { a: outgoing, b: speed } = headOn(C, A, incoming, 0, 1)
  close(C * incoming ** 2, C * outgoing ** 2 + A * speed ** 2, '弹性正碰动能')
  const compression = springThreshold(B, g, k, p.maxStaticB)
  const { decel, at: friction } = brakingFriction(A, g, k, speed, compression)
  // Relative displacement is positive throughout ascent if C never
  // returns to A after separation. Even a heavy C cannot catch A here.
  guard(outgoing < speed / 2, '请补充二次碰撞条件。')
  return { incoming, outgoing, speed, compression, decel, friction }
}

const num = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`
const coefficient = tex`(?:${num}(?:/${num})?|k[12]|μ[12]?|[αβ])?`
function factor(s: string) {
  if (!s) return '1'
  if (/^[kμ]\d$/.test(s)) return s[0] + '_' + s[1]
  if (/[αβμ]/.test(s)) return s === 'α' ? tex`\alpha` : s === 'β' ? tex`\beta` : tex`\mu`
  const [n, d = '1'] = s.split('/')
  guard(Number.isFinite(+n / +d) && +d > 0, '请核对质量或力的比例。')
  return d === '1' ? n : tex`\frac{${n}}{${d}}`
}

function chainReport(q: string, drag: string, limit: string): ExamReport {
  const equal = q === '1',
    Q = equal ? '' : q
  const speedFactor = equal ? '' : tex`\frac{2\cdot ${q}}{1+${q}}`
  const resistance = equal ? drag : tex`\frac{${drag}}{${q}}`
  const D = tex`v_0^2-2\left(1+${resistance}\right)gH`
  const square = equal ? D : tex`\left(${speedFactor}\right)^2\!\left(${D}\right)`
  return {
    title: '上抛碰撞与弹簧临界平衡',
    conditions: [
      `下环 A 质量 m，上环 B 质量 M，入射环 C 质量为 ${equal ? 'm' : '题设的倍数乘 m'}`,
      '轻弹簧原长，A、B 静止，C 从 A 下方 H 处以 v₀ 向上抛出。',
      '取竖直向上为正，碰撞瞬间忽略重力、弹力与摩擦的冲量。',
    ],
    answers: [
      { key: 'speed', label: '碰后 A 的速率', tex: tex`v_A=${speedFactor}\sqrt{${D}}` },
      { key: 'compression', label: 'B 将向上滑动时的压缩量', tex: tex`x_m=\frac{(1+${limit})Mg}{k}` },
      {
        key: 'friction',
        label: 'A 向上滑动时的摩擦力大小',
        tex: tex`F_A(x)=\frac{m}{2x_m}\left[${square}\right]-mg-kx,\quad 0\le x<x_m`,
      },
    ],
    steps: [
      {
        title: '先求碰撞前的速度',
        detail: 'C 上升时需要克服重力和恒定摩擦力。根号内的量必须大于零，否则无法以正速度到达 A。',
        tex: tex`m_C=${Q}m,\quad f_C=${drag}\,mg,\quad u^2=v_0^2-2(g+f_C/m_C)H=${D}>0`,
      },
      {
        title: '用弹性正碰给出下环初速',
        detail: equal ? '两环等质量，碰撞后交换速度。' : '碰撞前 A 静止。动量守恒，分离速度等于接近速度。',
        tex: tex`m_C u=m_C v_C+mv_A,\quad v_A-v_C=u,\quad v_A=\frac{2m_C}{m_C+m}u`,
      },
      {
        title: '辨别上环的临界摩擦方向',
        detail:
          '原长时 B 静止，最大静摩擦力至少要等于其重力。随着弹簧压缩，B 受到向上的弹力，刚要上滑时静摩擦力向下。',
        tex: tex`f_{B,\max}=${limit}\,Mg\ge Mg,\quad kx_m=Mg+f_{B,\max}`,
      },
      {
        title: '由停止距离反求匀减速的大小',
        detail: 'B 未移动时，A 的上升位移就是压缩量。A 的重力、弹力、滑动摩擦力均向下。',
        tex: tex`a=\frac{v_A^2}{2x_m},\qquad ma=mg+kx+F_A(x)`,
      },
      {
        title: '检查摩擦力全程非负',
        detail:
          '摩擦力随位移线性减小，故只需核对停止前的极限值。若不满足下式，则给出的行程与匀减速条件矛盾。停止后的静摩擦另计。',
        tex: tex`F_A(x_m^-)\ge0\iff v_A^2\ge 2x_m\left(g+\frac{kx_m}{m}\right)`,
      },
    ],
    checks: [
      '速率平方各项量纲为 m²/s²，临界位移为 m，摩擦力各项为 N。',
      '以上为符号解，代入数值时还须满足上抛、初始静止及滑动摩擦非负的条件。',
    ],
    missing: [],
  }
}

// Resolve paired ("A、B 的质量分别为…") and individual mass declarations
// independently. Repeating a declaration must never change a role silently.
function springMasses(s: string) {
  const terms = new Map<string, string>()
  const bind = (role: string, value: string) => {
    guard(!terms.has(role) || terms.get(role) === value, role + ' 的质量前后不一致。')
    terms.set(role, value)
  }
  const mass = tex`(?:(?:${num})(?:/${num})?)?[mM](?![/\d\w])`
  const grouped = [
    new RegExp(tex`质量(?:分别)?(?:为|=)?(${mass})和(${mass})的?([AB])和([AB])`, 'g'),
    new RegExp(tex`([AB])和([AB])(?:的)?质量(?:分别)?(?:为|=)?(${mass})和(${mass})`, 'g'),
  ]
  for (const [i, re] of grouped.entries())
    for (const r of s.matchAll(re)) {
      if (i === 0) {
        bind(r[3], r[1])
        bind(r[4], r[2])
      } else {
        bind(r[1], r[3])
        bind(r[2], r[4])
      }
      s = s.replace(r[0], ' ')
    }
  for (const r of s.matchAll(new RegExp(tex`质量(?:也)?(?:为|=)?(${mass})的([ABC])`, 'g'))) bind(r[2], r[1])
  for (const r of s.matchAll(new RegExp(tex`(?:([ABC])\(?的?质量(?:也)?(?:为|=)?|m([ABC])=)(${mass})`, 'g')))
    bind(r[1] ?? r[2], r[3])
  guard(terms.get('A') === 'm' && terms.get('B') === 'M', '请明确下环 A 的质量为 m，上环 B 的质量为 M。')
  const c = terms.get('C')
  guard(c && c.endsWith('m'), '请用 m 或 m 的数值倍数给出入射环 C 的质量。')
  const q = c.slice(0, -1) || '1'
  guard(+q.split('/')[0] > 0, 'C 的质量必须为正。')
  return q
}

export function parseSpringChain(text: string): ExamReport | null {
  const s = text
    .normalize('NFKC')
    .replace(/[\s_]/g, '')
    .replace(/圆环|套环|小环/g, '')
    .replace(/初速度/g, '初速')
    .replace(/和|与|、/g, '和')
    .replace(/V0/g, 'v0')
  if (
    !/弹簧/.test(s) ||
    !/碰撞|正碰|撞击/.test(s) ||
    !/抛/.test(s) ||
    !['A', 'B', 'C'].every((id) => s.includes(id)) ||
    !/摩擦/.test(s)
  )
    return null
  guard(
    !/非弹性|不完全弹性|斜面|外力|电场|磁场|劲度系数为?\dk|变速上抛|恒定加速度向下|二次碰撞|(?:非|不|未|不是|不在|并非)(?:静止|原长)|上端和下端|上环A|下环B|上端(?:连接|为)?A|下端(?:连接|为)?B|A在B上方|B在A下方|C在A上方|A上方H|[AB]不做匀减速/.test(
      s,
    ),
    '请核对竖直运动、弹簧及弹性碰撞条件。',
  )
  guard(
    /竖直/.test(s) &&
      /向上抛|上抛/.test(s) &&
      /原长/.test(s) &&
      /静止/.test(s) &&
      /劲度系数(?:为|=)?k|弹簧常量k|劲度k/.test(s),
    '需要弹簧劲度系数 k，初始原长、两环静止及竖直上抛条件。',
  )
  const q = springMasses(s)
  guard(
    /(?:距|下方|下侧|下|相隔|相距).{0,8}H/.test(s) &&
      /v0/.test(s) &&
      !/[0-9]v0|v0[=/*]|[0-9]H|H[=/*]/.test(s),
    '请明确从 A 下方 H 处以初速 v₀ 竖直上抛。',
  )
  guard(
    /(?:C和A|A和C|C[^B。;]{0,30}抛(?:出)?(?:后)?[,]?和A)(?:发生|进行|作|做)?(?:完全)?弹性(?:碰撞|正碰)/.test(
      s,
    ),
    '请注明 C 和 A 沿杆弹性正碰。',
  )
  const drag = s.match(new RegExp(tex`C[^AB]{0,22}?摩擦力(?:大小)?(?:为|=)?(${coefficient})mg(?![/\d])`))
  const limit = s.match(
    new RegExp(tex`B[^AC]{0,13}?最大静摩擦力(?:大小)?(?:为|=)?(${coefficient})Mg(?![/\d])`),
  )
  guard(
    drag && limit,
    '请分别以 mg、Mg 的倍数给出 C 的恒定滑动摩擦力和 B 的最大静摩擦力，不能用摩擦因数代替力。',
  )
  const b = limit[1].split('/')
  guard(!/^[\d.]/.test(b[0]) || +b[0] / +(b[1] ?? '1') >= 1, 'B 的最大静摩擦力不能小于重力。')
  guard(
    /A.{0,12}匀减速/.test(s) &&
      /B.{0,6}(?:即将|刚要|将要|恰要|临界|将).{0,6}滑动/.test(s) &&
      /A.{0,8}(?:减速到0|减速至0|停止|停下|减为0|速度为0|速度为零)/.test(s),
    '请说明 A 匀减速，且 B 即将滑动时 A 恰好停止。',
  )
  guard(
    /(?:A(?:在)?碰(?:撞)?后|碰(?:撞)?后(?:瞬间)?[,]?A)(?:的|瞬时|瞬间|初始){0,3}(?:速度|速率|多快)/.test(s) &&
      /压缩(?:量|长度|距离)/.test(s) &&
      /(?:摩擦力|F)[^。]{0,16}(?:位移|x)/.test(s) &&
      !/求.{0,12}(?:时间|热量|冲量|加速度)|(?:B|C)碰(?:撞)?后(?:的)?(?:速度|速率)|[BC](?:的)?摩擦力.{0,8}(?:位移|x)/.test(
        s,
      ),
    '当前支持碰后 A 速度、临界压缩量和滑动摩擦力随位移的关系。',
  )
  return chainReport(factor(q), factor(drag[1]), factor(limit[1]))
}
