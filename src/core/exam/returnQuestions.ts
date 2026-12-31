import { tex, val } from '../modBase'
import { circumference, radialReturns, stripFlight } from './orbit'
import type { Answer, ExamReport, OrbitDiagram } from './types'

type Extension = Pick<ExamReport, 'steps' | 'checks' | 'conditions' | 'diagram'> & {
  resolved: Map<string, Answer[]>
}
function empty(): Extension {
  return { steps: [], conditions: [], checks: [], resolved: new Map() }
}
const deg = (t: number) => val((t * 180) / Math.PI)
// Display small surds without feeding the rounded value back to the solver.
function factor(x: number) {
  for (let d = 1; d <= 60; d++) {
    const y = x * d
    for (let a = 0; a <= Math.min(12, Math.floor(y + 1e-12)); a++) {
      const n = Math.round((y - a) ** 2)
      if (n < 0 || n > 100 || Math.abs(a + Math.sqrt(n) - y) > 1e-12) continue
      const top = Number.isInteger(Math.sqrt(n)) ? String(Math.round(y)) : tex`${a ? a + '+' : ''}\sqrt{${n}}`
      return d === 1 ? (a && !Number.isInteger(y) ? '(' + top + ')' : top) : tex`\frac{${top}}{${d}}`
    }
  }
  return undefined
}
function strength(s: string) {
  const out = /向外|向纸外|穿出/.test(s),
    into = /向里|向内|向纸内|穿入/.test(s)
  return out === into ? 0 : out ? 1 : -1
}
function multiplier(n: string) {
  const a = /^(\d+(?:\.\d+)?)?(?:√(\d+))?(?:\/(\d+))?$/.exec(n)
  return a ? (Number(a[1] || 1) * Math.sqrt(Number(a[2] || 1))) / Number(a[3] || 1) : NaN
}

export function stripQuestions(
  s: string,
  asks: string[],
  start: string,
  end: string,
  release: string,
  chargeSign: number,
  m: string,
  q: string,
  d: string,
) {
  const ext = empty()
  const vars = s.match(/([A-Z])(\d+)(?:、[A-Z]\d+){3}|([A-Z])(\d+)至[A-Z]\d+/)
  if (!vars || !/(?:间距|相距)均为|依次相隔/.test(s)) return ext
  const base = vars[1] || vars[3],
    i = Number(vars[2] || vars[4])
  const edges = [0, 1, 2, 3].map((j) => base + (i + j))
  if (
    edges[0] !== start ||
    edges[1] !== end ||
    !(s.includes(edges.join('、')) || s.includes(start + '至' + edges[3]))
  )
    return ext
  if (!s.includes('均为' + d) && !s.includes('依次相隔' + d)) return ext
  const compact = s.match(/其下(?:方)?是宽([a-zA-Z])的([^,。;]+)匀强磁场B1=[^,。;]+,再下方磁场B2([^,。;]+)/)
  const parts = s.split(/[。;]/)
  const field = (j: number) =>
    parts.find(
      (part) =>
        part.includes(edges[j] + '与' + edges[j + 1]) &&
        part.includes('匀强磁场') &&
        part.includes('垂直') &&
        part.includes('B' + j),
    )
  if (compact && compact[1] !== d) return ext
  const a = strength(compact?.[2] ?? field(1) ?? ''),
    b = strength(compact?.[3] ?? field(2) ?? '')
  if (!a || a !== -b || /B2=[^未]|场强不变|非平行|边界[^。]*?倾斜/.test(s)) return ext
  const assigned = s.match(/B1=([^,。;]+)/)?.[1]
  const norm = '√(' + m + 'E/(' + q + d + '))'
  if (!assigned?.endsWith(norm)) return ext
  const f = multiplier(assigned.slice(0, -norm.length))
  if (!(f > 0 && f < Math.SQRT2)) return ext
  const pair = s.match(/(?:间距|距离|相距)(?:为)?([\d.√/]+)([a-zA-Z])的([A-Z])、([A-Z])两点/)
  const oriented = s.match(/([A-Z])在([A-Z])(?:点)?(左|右)(?:方|侧)?([\d.√/]+)([a-zA-Z])/)
  const p = oriented?.[2] ?? pair?.[3],
    dest = oriented?.[1] ?? pair?.[4]
  if (!p || !dest || p === dest || !(p === release || release === start) || !s.includes(start + '上'))
    return ext
  const side = -chargeSign * a
  const r = Math.SQRT2 / f
  const slope = oriented ? (oriented[3] === '左' ? -1 : 1) : side
  const sep = multiplier(oriented?.[4] ?? pair?.[1] ?? '')
  const scale = tex`\sqrt{\frac{${m}E}{${q}${d}}}`
  const paths: OrbitDiagram['paths'] = []
  for (const ask of asks) {
    const back = ask.includes('回到' + p) && /B2|磁感应强度/.test(ask)
    const fast =
      /最短.*时间|时间最短/.test(ask) && ask.includes(p) && ask.includes(dest) && /改变|调节|可调/.test(ask)
    if (back === fast || /反转|方向|电场强度|另加|轨迹|第[一二三四\d]|不改变/.test(ask)) continue
    if (fast && (!(sep > 0) || !Number.isFinite(sep) || (oriented?.[5] ?? pair?.[2]) !== d)) continue
    const target = back ? 0 : slope * sep
    let z
    try {
      z = stripFlight(1, 1, 1, r, target, side)
    } catch (error) {
      if (error?.constructor !== Error) throw error
      continue
    }
    if (!oriented && fast && z.near < -1e-10) continue
    if (!ext.steps.length) {
      ext.conditions.push(
        '四条平行边界等间距，第一、第二磁区方向相反。以第一磁区的偏转侧为平移正向。图中沿释放方向向下。',
      )
      ext.steps.push(
        {
          title: '从过界速度确定圆弧',
          detail:
            '以边界间距为长度单位，磁半径分别为 r、s。第一段转角为 α，第二磁区转过 π+2α，随后再穿回第一磁区。最深处不能越出下边界。',
          tex: tex`B_*=${scale},\quad r=\frac{\sqrt2 B_*}{B_1}\approx ${val(r)},\quad \sin\alpha=\frac1r,\quad \alpha\approx ${deg(z.a)}^\circ,\quad 0<s\le\frac{1}{1+\sin\alpha}`,
        },
        {
          title: '把一次往返化为平移',
          detail:
            '第一磁区两段弧各向正向偏移，第二磁区的弦向反向。回到电场后沿法线减速至零。每一轮都从静止重新开始，横向净位移相同。',
          tex: tex`\Delta=2r(1-\cos\alpha)-2s\cos\alpha,\qquad B_2=\frac{\sqrt2}{s}B_*`,
        },
      )
    }
    if (back) {
      const ratio = Math.SQRT2 / z.s,
        exact = factor(ratio)
      ext.steps.push({
        title: '回到出发点要求零平移',
        detail: '任何正整数轮的总位移为零都要求单轮位移为零。解出第二磁区半径后复核最深处。',
        tex: tex`s=\frac{r(1-\cos\alpha)}{\cos\alpha}\approx ${val(z.s)},\qquad s(1+\sin\alpha)\approx ${val(z.s * (1 + Math.sin(z.a)))}\le 1`,
      })
      ext.resolved.set(ask, [
        {
          key: 'returnRatio',
          label: '回到起点所需的 B₂ / B*',
          value: ratio,
          tex: tex`B_2${exact ? '=' : '\\approx'}${exact ?? val(ratio)}${scale}`,
        },
      ])
    } else {
      const shift = target * side
      ext.conditions.push(
        dest +
          ' 相对 ' +
          p +
          ' 的有向距离为 ' +
          val(shift) +
          ' 倍边界间距。' +
          (!oriented ? '按可达方向推定，请核对题图。' : ''),
      )
      ext.steps.push({
        title: '按可达的整数轮数求最短时间',
        detail:
          '第二磁区半径必须大于零，单轮平移的上界不能取到。每轮电场往返耗时为 4 倍间距除以入场速率。替换 s 后总时间是轮数的严格递增一次函数，取满足深度限制的最小正整数。',
        tex: tex`X=${val(shift)},\quad \frac{X}{n}=\Delta<2r(1-\cos\alpha),\quad n_{\min}=${z.n},\quad s=\frac{2r(1-\cos\alpha)-X/n}{2\cos\alpha}\approx${val(z.s)}`,
      })
      ext.resolved.set(ask, [
        {
          key: 'timeFactor',
          label: '最短时间 · 以 ' + d + '/v 为单位',
          value: z.time,
          tex: tex`t_{\min}=${z.n}\left[4+2r\alpha+s(\pi+2\alpha)\right]\frac{${d}}{v_{\rm in}}\approx ${val(z.time)}\sqrt{\frac{${m}${d}}{2${q}E}}`,
        },
        { key: 'cycles', label: '最少往返次数', value: z.n },
      ])
    }
    if (z.trace) paths.push(z.trace)
  }
  if (paths.length) {
    const xs = paths.flatMap((p) => p.points.map((p) => p[0]))
    const lo = Math.min(...xs) - 0.2,
      hi = Math.max(...xs) + 0.2
    ext.diagram = {
      unit: d,
      paths,
      guides: edges.map((label, j) => ({
        label,
        points: [
          [lo, -j],
          [hi, -j],
        ],
      })),
    }
  }
  if (ext.resolved.size) ext.checks.push('通过圆与分界线的交点逐段回算，已核对回程速度方向、位移和飞行时间。')
  return ext
}

export function circularQuestions(
  s: string,
  asks: string[],
  p: string,
  angle: number,
  k: number,
  speed: number,
  sign: number,
  R: string,
) {
  const ext = empty()
  const clauses = s.split(/[;。]/)
  const dir = (region: string) =>
    strength(
      clauses.find(
        (c) =>
          new RegExp('(?<!I)' + region + '区|(?:内|外)区' + region + '(?!I)').test(c) &&
          c.includes('匀强磁场') &&
          c.includes('垂直'),
      ) ?? '',
    )
  const inner = -sign * dir('I'),
    outer = -sign * dir('III')
  if (!inner || !outer || /外区[^。;]*大小为|III区[^。;]*B[3Ⅲ]?=/.test(s)) return ext
  for (const t of asks) {
    const hit = t.match(
      /第([二三四五六七八九十]|\d+)次(?:从II区)?进入III区(?:之)?前(?:能|可|会|恰好)?(?:经过|通过)([A-Z])点/,
    )
    if (
      !hit ||
      hit[2] !== p ||
      !/III区磁场磁感应强度|III区磁感应强度/.test(t) ||
      /首次|恰好一次|仅|不能|不会|速率|时间|方向|不经过|至少|最多|最少/.test(t)
    )
      continue
    const n = Number(hit[1]) || '零一二三四五六七八九十'.indexOf(hit[1])
    if (n < 2 || n > 10) continue
    const theta = (angle * Math.PI) / 180
    const results = radialReturns(theta, k, speed, n, inner, outer)
    if (!results.length) continue
    const ratios = results.map((x) => factor(x.ratio))
    const exact = ratios.every((x) => !!x)
    const values = results.map((x, i) => (exact ? ratios[i] : val(x.ratio))).join(',\\ ')
    ext.resolved.set(t, [
      {
        key: 'outerFields',
        label: '所有可行的外区磁感应强度',
        tex: tex`\frac{B_{\rm out}}B${exact ? '\\in' : '\\ \\text{近似取}\\ '}\left\{${values}\right\}`,
      },
    ])
    ext.conditions.push(
      '外圆半径为内圆的 ' +
        val(k) +
        ' 倍，两磁区旋向' +
        (inner === outer ? '相同' : '相反') +
        '。检查第 ' +
        n +
        ' 次进入外区之前的全部过点。',
    )
    ext.steps.push(
      {
        title: '跟踪每次径向出入时的极角',
        detail:
          '两个轨迹圆在交点处与分区圆正交。每次进入环形电场时速度沿半径，电场不改变极角。取逆时针为正，内区跨过的极角与速度旋向相反，外区与速度旋向相同。',
        tex: tex`\theta=${angle}^\circ,\quad 0<\beta<\pi,\quad \rho_{\rm out}=${val(k)}${R}\tan(\beta/2)`,
      },
      {
        title: '检查再次经过入射点的两种途径',
        detail:
          'j 表示已走完的外区弧数。回到入射点可以发生在重新进入内圆时，也可以发生在再走一段内圆弧之后，分别取 ε 为 0、1。对每种情况枚举整数圈数，排除超出范围或重复的解。',
        tex: tex`1\le j<${n},\quad ${outer < 0 ? '-' : ''}j\beta ${inner > 0 ? '-' : '+'}(j+\varepsilon)\theta=2\pi l,\quad l\in\mathbb Z,\quad \varepsilon\in\{0,1\}`,
      },
      {
        title: '代回磁半径并逐条核对',
        detail:
          results
            .map(
              (x) =>
                '走完 ' +
                x.j +
                ' 段外弧' +
                (x.out ? '再出内圆' : '刚回内圆') +
                '时，β 为 ' +
                deg(x.beta) +
                '°',
            )
            .join('。') + '。',
        tex: tex`\frac{B_{\rm out}}B=\frac{${val(speed)}\tan(\theta/2)}{${val(k)}\tan(\beta/2)}`,
      },
    )
    ext.diagram = {
      unit: R,
      paths: results.map((x) => x.trace),
      guides: [
        { label: '内圆', points: circumference(1) },
        { label: '外圆', points: circumference(k) },
      ],
    }
    ext.checks.push(
      '每个候选值已通过轨迹圆与边界圆求交回算。图中以共同圆心为原点、入射点为横轴正向，电场段不假定匀加速。',
    )
  }
  return ext
}
