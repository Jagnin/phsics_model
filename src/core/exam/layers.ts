import { tex, val, guard } from '../modBase'
import type { Answer, ExamReport } from './types'
import { grazingLayers, traceStack, invertTransmission, type Band } from './fieldPath'

function num(s: string) {
  const m = s.match(/^([+-]?)(\d*(?:\.\d+)?)(?:√(\d+))?(?:\/(\d+))?$/)
  return m
    ? ((m[1] === '-' ? -1 : 1) * Number(m[2] || 1) * Math.sqrt(Number(m[3] || 1))) / Number(m[4] || 1)
    : NaN
}
function multiple(x: number) {
  for (let d = 1; d <= 48; d++) {
    const y = x * d,
      n = Math.round(y * y)
    if (n > 10000 || n === 0 || Math.abs(y * y - n) > 1e-10) continue
    let j = Math.floor(Math.sqrt(n))
    while (n % (j * j)) j--
    const a = (j === 1 && n > 1 ? '' : String(j)) + (n === j * j ? '' : tex`\sqrt{${n / (j * j)}}`)
    return d === 1 ? a : tex`\frac{${a}}{${d}}`
  }
  return null
}
function order(s: string) {
  return Number(s) || '零一二三四五六七八九十'.indexOf(s)
}
const layer = /第([一二三四五六七八九十]|\d+)层([电磁])场/g
function target(q: string) {
  return Array.from(q.matchAll(layer), (m) => order(m[1]))[0]
}

function stacked(body: string, asks: string[]): ExamReport {
  const pieces = Array.from(body.matchAll(layer))
  const sequence = pieces.slice(
    0,
    pieces.findIndex((p, i) => i > 0 && pieces.slice(0, i).some((old) => old[0] === p[0])),
  )
  guard(
    sequence.length >= 4 &&
      sequence.length % 2 === 0 &&
      sequence.every((m, i) => m[2] === (i % 2 ? '磁' : '电') && order(m[1]) === Math.floor(i / 2) + 1),
    '请按顺序写明各层电场和磁场，从第一层电场开始。',
  )
  guard(
    /宽度.{0,6}d/.test(body) &&
      /均匀|匀强/.test(body) &&
      /均为E|强度为E/.test(body) &&
      /均为B|磁感应强度为B/.test(body) &&
      /沿y轴正向|向y轴正方/.test(body) &&
      /y轴负/.test(body) &&
      /纸面向[外里]/.test(body) &&
      !/不同宽度|相反|反向|依次减|间隙|初速度为[1-9]|不相等|[BdE]=|倾斜|交变|叠加|速度选择器|周期性变化/.test(
        body,
      ),
    '请明确等宽、等场强、沿正 y 发射且电场沿负 y 的交替场区。',
  )
  const bounds = body.split(/[。;，,]/)
  const first = bounds.find((t) => /不能进入|不能进到|未能进入/.test(t))
  const end = bounds.find((t) => /上边界|上方|越过/.test(t))
  const calibration = first && target(first),
    at = end && target(end)
  guard(
    calibration &&
      typeof calibration === 'number' &&
      at &&
      typeof at === 'number' &&
      first?.includes('电场') &&
      /恰|刚好/.test(first) &&
      /几乎为零|近似为零|静止|初速(?:度)?为零/.test(body) &&
      end?.includes('磁场') &&
      /未|没有|不能|无法/.test(end),
    '需要明确近零初速的临界边界和所有粒子均不能越过的磁层。',
  )
  const b = /纸面向外/.test(body) ? 1 : -1
  const bands: Band[] = sequence.map((m) =>
    m[2] === '电' ? { width: 1, electric: -1 } : { width: 1, magnetic: [b, b] },
  )
  const { k, max, steps } = grazingLayers(bands, 2 * (calibration - 1) - 1, 2 * at - 1, -1)
  const K = -k,
    energy = multiple(max)
  const answers: Answer[] = [],
    missing: string[] = []
  const report: ExamReport = {
    title: '交替场区的临界穿透',
    conditions: [
      '电子沿 +y 轴入射。已读取 ' +
        bands.length +
        ' 个连续条带。各层宽 d，电场强度大小 E，磁感应强度大小 B。',
      '初速最大值按允许的发射上限计算。若没有电子恰好相切，只能断定实际最大值不超过此上限。',
    ],
    answers,
    missing,
    steps: [
      {
        title: '用动能和横向冲量累计过界状态',
        detail:
          '取比荷大小为 κ。在电场内横向速度保持不变，在磁场内总速率不变。把洛伦兹力按时间积分时，纵向速度与 dt 的乘积就是纵向位移。',
        tex: tex`\kappa=\frac em,\quad v_j^2=u^2+2j\kappa Ed,\qquad |v_{x,j}|=j\kappa Bd`,
      },
      {
        title: '先用近零初速的相切条件反求比荷',
        detail: '在临界点，速度沿着界面，法向分量为零。把同一条件用于最外允许边界，得到发射速度的上界。',
        tex: tex`j_0=${calibration - 1},\quad 2j_0\kappa Ed=(j_0\kappa Bd)^2,\qquad u_{\max}^2=(${at}\kappa Bd)^2-2\cdot ${at}\kappa Ed`,
      },
    ],
    checks: ['按实际层序重新计算两个临界轨迹。已排除在较早的磁区提前折返。'],
  }
  const ks = multiple(K)
  for (const t of asks) {
    if (/改变|变化后|若|撤去|磁场强度|轨迹|证[明实]|方向|位置|加速度/.test(t)) {
      missing.push(t)
      continue
    }
    if (/比荷/.test(t)) {
      answers.push({
        key: 'specific',
        label: '电子比荷大小',
        tex: tex`\frac em${ks ? '=' : '\\approx'}${ks ?? val(K)}\frac E{dB^2}`,
      })
    } else if (/时间|多久/.test(t)) {
      const j = target(t)
      if (
        !j ||
        j !== at ||
        !t.includes('电场') ||
        !t.includes('磁场') ||
        !/最大/.test(t) ||
        !/总|合计|共/.test(t)
      ) {
        missing.push(t)
        continue
      }
      const incoming = steps[2 * j - 3].normal,
        outgoing = steps[2 * j - 2].normal
      const alpha = Math.asin(Math.abs(steps[2 * j - 2].tangent / steps[2 * j - 2].speed))
      const tot = 2 * steps[2 * j - 2].time! + 2 * steps[2 * j - 1].time!
      const a = multiple(((outgoing - incoming) * 2) / K)
      const half = multiple((2 * incoming) / K),
        full = multiple((2 * outgoing) / K)
      const arc = multiple((Math.PI - 2 * alpha) / K / Math.PI)
      const exact = (a || (half && full)) && arc
      const expr = exact ? tex`\left(${a ?? full + '-' + half}+${arc === '1' ? '' : arc}\pi\right)` : val(tot)
      report.steps.push({
        title: '累计最后一组电、磁场的去程和回程',
        detail:
          '电场中两次经过的时间相同。磁场中从切线入射角 α 转到沿边界时只走了一半，回程再走一半。α 相对界面法线量取。',
        tex: tex`v_{y,1}\approx ${val(incoming)}\frac EB,\quad v_{y,2}\approx ${val(outgoing)}\frac EB,\quad \alpha\approx ${val((alpha * 180) / Math.PI)}^\circ,\quad t=2\frac{v_{y,2}-v_{y,1}}{\kappa E}+\frac{\pi-2\alpha}{\kappa B}`,
      })
      answers.push({
        key: 'roundTime',
        label: '第 ' + j + ' 组场区内的总时间',
        tex: tex`t${exact ? '=' : '\\approx'}${expr}\frac{dB}E`,
      })
    } else if (/最大/.test(t) && /速/.test(t) && /离开O|发射|射出|初速/.test(t))
      answers.push({
        key: 'maxSpeed',
        label: '最大发射速率上限',
        tex: tex`u_{\max}${energy ? '=' : '\\approx'}${energy ?? val(max)}\frac EB`,
      })
    else missing.push(t)
  }
  guard(answers.length, '请明确临界发射速率、比荷或末段时间。')
  return report
}

// Coordinates of a piecewise linear field plot. In these axes the scalar
// value H is defined positive into the page, so use Bz = -H internally.
function fromPlot(t: string) {
  const unit = t.match(/H=([.\d√/]*)mv\/\(eL\)/)
  const origin = t.match(/(?:图线|折线|图像)[^。;]{0,12}(?:经过|通过|连接|连结|各点为|过点|过)/)
  const target = t.match(/到达x=([.\d√/]*L(?:\/\d+)?)/)
  if (!unit || !origin || !target || !/沿轴线向右|沿x轴正向/.test(t) || !/向里为.*正向/.test(t)) return
  const section = t.slice(origin.index! + origin[0].length).split(/[;。]/)[0]
  const points = Array.from(section.matchAll(/\(([\d.\/L]+),(-?[\d.\/H]+)\)/g))
  if (
    points.length < 2 ||
    points.length > 64 ||
    points.length !== (section.match(/\(/g) ?? []).length ||
    /弧|断点|不连续|曲线|虚线/.test(section)
  )
    return
  const h = num(unit[1])
  function ordinate(s: string, key: string) {
    if (s === '0') return 0
    const fields = s.split(key)
    return fields.length === 2 && (!fields[1] || /^\/\d+$/.test(fields[1])) ? num(fields.join('')) : NaN
  }
  const nodes = points.map(([, x, y]) => [ordinate(x, 'L'), -h * ordinate(y, 'H')])
  const finish = ordinate(target[1], 'L')
  if (nodes[0][0] !== 0 || finish !== nodes.at(-1)![0] || !nodes.flat().every(Number.isFinite) || !(h > 0))
    return
  const layers: Band[] = nodes
    .slice(1)
    .map(([x, y], i) => ({ width: x - nodes[i][0], magnetic: [nodes[i][1], y] }))
  const values = traceStack(layers, -1, 1, 0)
  guard(!values.some((p) => p.turn), '到达终点前或终点处出现法向速度为零的情形，请核实折返点。')
  const last = values.at(-1)!
  const angle = (Math.atan2(last.tangent, last.normal) * 180) / Math.PI
  return { angle, flux: -values.reduce((s, p) => s + p.flux, 0), count: layers.length }
}

function independent(intro: string, asks: string[]): ExamReport {
  const answers: Answer[] = [],
    missing: string[] = []
  const r: ExamReport = {
    title: '电子束加速与横向偏转',
    answers,
    missing,
    conditions: ['电子电荷为 −e，从题设各自的入射状态分别计算各问。'],
    steps: [],
    checks: ['核对电场功与动能变化。偏转角以轴向为零，逆时针为正。'],
  }
  for (const t of asks) {
    const s = intro + t
    if (
      /动能.*E[kK]|E[kK].*动能/.test(t) &&
      /电压/.test(t) &&
      /两板|电极/.test(t) &&
      /初速度v0/.test(s) &&
      !/阻力|碰撞|磁感应|另加/.test(t)
    ) {
      answers.push({ key: 'voltage', label: '所需加速电压大小', tex: tex`U=\frac{2E_k-mv_0^2}{2e}` })
      r.steps.push({
        title: '沿电势升高方向加速电子',
        detail: '电子从电场获得的动能等于电荷量大小乘加速电压。目标动能不得小于初动能。',
        tex: tex`eU=E_k-\tfrac12 mv_0^2\ge 0`,
      })
      continue
    }
    if (
      /磁场|磁区/.test(t) &&
      /均匀/.test(t) &&
      /匀强/.test(t) &&
      /右边界/.test(t) &&
      /速率v/.test(t) &&
      /宽度.{0,6}L/.test(t) &&
      /横向.*足够/.test(t) &&
      !/不均匀|碰撞|时间|周期|阻力|电场/.test(t)
    ) {
      const angles = t.match(/([+-]?\d+(?:\.\d+)?)°(?:到|至|~)([+-]?\d+(?:\.\d+)?)°/)
      const percentage = t.match(/(\d+(?:\.\d+)?)%[^,;。]{0,16}右边界/)
      const dir = t.match(/I区.{0,9}向(里|外)/)
      if (angles && percentage && dir && /磁感应强度/.test(t)) {
        const orientation = dir[1] === '里' ? 1 : -1
        const { angle, field } = invertTransmission(
          (+angles[1] * Math.PI) / 180,
          (+angles[2] * Math.PI) / 180,
          +percentage[1] / 100,
          orientation,
        )
        const simple = multiple(field)
        answers.push({
          key: 'field',
          label: '首个磁区的磁感应强度',
          tex: tex`B_1${simple ? '=' : '\\approx'}${simple ?? val(field)}\frac{mv}{eL}`,
        })
        r.steps.push({
          title: '把透射比例换算成角度分位数',
          detail:
            '各方向等概率。按磁场和电荷的符号，能穿出的方向位于角度区间' +
            (orientation > 0 ? '上端' : '下端') +
            '。分界射线到右边界时法向速度为零。',
          tex: tex`\varphi_c\approx ${val((angle * 180) / Math.PI)}^\circ,\qquad \frac{eB_1 L}{mv}=1${orientation === 1 ? '+' : '-'}\sin\varphi_c`,
        })
        continue
      }
    }
    if (/速度方向|偏转角/.test(t) && /磁场/.test(t) && !/电场|多久|运动时间|另加|冲量|阻力/.test(t)) {
      const result = fromPlot(t)
      if (result) {
        const { angle, flux, count } = result
        answers.push({
          key: 'direction',
          value: angle,
          unit: '°',
          label:
            '末速度方向 · ' + (Math.abs(angle) < 1e-7 ? '沿轴向右' : angle < 0 ? '向右下方' : '向右上方'),
        })
        r.steps.push({
          title: '按有向面积累加磁场偏转',
          detail:
            '题图以向里为正。沿轴向对每段线性磁场作梯形积分，负面积抵消正面积。已检查 ' +
            count +
            ' 段的端点和磁场反向点，横向速率未达到总速率，粒子可向右通过。',
          tex: tex`\sin\varphi_f=\sin\varphi_i-\frac e{mv}\int B(x)\,dx\approx ${val(-flux)},\quad\varphi_f\approx ${val(angle)}^\circ`,
        })
        continue
      }
    }
    missing.push('需核对本问的图示、速度范围或磁场分布 · ' + t.slice(0, 45))
  }
  guard(answers.length, '请标明各磁区宽度、入射方向、分布范围或磁场图折点。')
  return r
}

export function parseLayers(text: string): ExamReport | null {
  const norm = text.normalize('NFKC').replace(/[\s_]/g, '').replace(/[−–]/g, '-')
  if (!/电子/.test(norm) || !/磁场|加速电压|磁区/.test(norm)) return null
  const parts = norm.replace(/^\d+[.、]\(\d+分\)/, '').split(/\([1-9]\d?\)/)
  if (parts.length < 2) return null
  const [intro, ...asks] = parts
  if (/阻力|质量变化|交变电场|重力不可忽略|磁场随时间|粒子间相互作用|正电子/.test(intro)) return null
  if (/电子源/.test(intro) && /层磁场/.test(intro) && /层电场/.test(intro)) return stacked(intro, asks)
  if (/质量m/.test(intro) && /电荷量大小e/.test(intro) && asks.some((t) => /加速电压|均匀射向|B-x图/.test(t)))
    return independent(intro, asks)
  return null
}
