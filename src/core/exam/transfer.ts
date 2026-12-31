import { guard, close, positive, tex, val } from '../modBase'
import { slideBoard } from './board'
import { Measurements, split } from './measure'
import type { ExamReport, Answer, Working } from './types'

type Bend = { mass: number; radius: number; normal: number; g: number; sin: number; cos: number }
type Receiver = { boardMass: number; length: number; mu: number; blockMass?: number }
const show = (x: number) => String(+x.toPrecision(7))

/** Work back from a load cell at the bottom through a frictionless bend to horizontal release. */
export function recoverFlight(p: Bend) {
  const { mass: m, radius: r, normal: n, g, sin: s, cos: c } = p
  for (const v of [m, r, n, g, s, c]) positive(v, '质量、半径、压力、重力及锐角三角函数')
  guard(Math.abs(s * s + c * c - 1) < 1e-5, '角度条件不相容。')
  const rise = r * (1 - c),
    base2 = r * (n / m - g)
  const entry2 = base2 - 2 * g * rise
  guard(entry2 > 0, '压力示数不足以让物体从指定入轨点以非零速度滑下。')
  const entry = Math.sqrt(entry2),
    base = Math.sqrt(base2),
    vx = entry * c,
    vy = entry * s,
    t = vy / g
  const airX = vx * t,
    airY = 0.5 * g * t * t,
    arcX = r * s
  const dx = airX + arcX,
    dy = airY + rise
  close(m * g + (m * base ** 2) / r, n, '最低点的法向力')
  close(vx * vx + 2 * g * dy, base2, '全程机械能')
  close(vy * c, vx * s, '切线入轨')
  return { base, entry, vx, t, dx, dy, rise, airX, airY, arcX }
}

export function headOn(m: number, M: number, u: number, v: number, e: number) {
  positive(m, '入射质量')
  positive(M, '受撞质量')
  guard(u > v && e >= 0 && e <= 1, '请确认两物体正在接近且恢复系数在 0 与 1 之间。')
  const impulse = ((1 + e) * (u - v) * m * M) / (m + M)
  const a = u - impulse / m,
    b = v + impulse / M
  close(m * a + M * b, m * u + M * v, '碰撞动量')
  close(b - a, e * (u - v), '碰撞恢复关系')
  return { a, b, impulse }
}

export function heatEnvelope(p: Receiver, g: number, boardSpeed: number) {
  const { boardMass: M, length: L, mu } = p
  for (const x of [M, L, mu, g, boardSpeed]) positive(x, '质量、长度、动摩擦因数、重力和冲后板速')
  const perKg = mu * g * L,
    numerator = 0.5 * M * boardSpeed ** 2,
    threshold = numerator / perKg - M
  const at = (m: number) => {
    const solution = slideBoard({ ...p, g, blockMass: m, boardSpeed, blockSpeed: 0 })
    const value = m * Math.min(perKg, numerator / (M + m))
    close(value, solution.heat, '摩擦功与相对动能')
    return value
  }
  for (const m of threshold > 0 ? [threshold * 0.5, threshold, threshold * 2] : [M]) at(m)
  return { perKg, numerator, threshold, at }
}

export function transfer(p: Bend, plate?: Receiver): ExamReport {
  const f = recoverFlight(p)
  const answers: Answer[] = [
    { key: 'bottom', label: '轨道最低点速率', value: f.base, unit: 'm/s' },
    { key: 'horizontal', label: '抛出点到最低点 · 水平距离', value: f.dx, unit: 'm' },
    { key: 'vertical', label: '抛出点到最低点 · 竖直距离', value: f.dy, unit: 'm' },
    { key: 'airHorizontal', label: '抛出点到入轨点 · 水平距离', value: f.airX, unit: 'm' },
    { key: 'airVertical', label: '抛出点到入轨点 · 竖直距离', value: f.airY, unit: 'm' },
    { key: 'arcHorizontal', label: '入轨点到最低点 · 水平距离', value: f.arcX, unit: 'm' },
    { key: 'arcVertical', label: '入轨点到最低点 · 竖直距离', value: f.rise, unit: 'm' },
    { key: 'entry', label: '入轨速率', value: f.entry, unit: 'm/s' },
    { key: 'flight', label: '平抛时间', value: f.t, unit: 's' },
    { key: 'launch', label: '水平初速', value: f.vx, unit: 'm/s' },
  ]
  const conditions = [
    '水平抛出后沿切线进入光滑圆弧，不计空气阻力',
    '入射质量 ' +
      show(p.mass) +
      ' kg，轨道半径 ' +
      show(p.radius) +
      ' m，最低点支持力 ' +
      show(p.normal) +
      ' N',
    'g = ' + show(p.g) + ' m/s²，圆心角余弦 ' + show(p.cos),
  ]
  const steps: Working[] = [
    {
      title: '从压力反推最低点速率',
      detail: '传感器读数等于轨道对滑块的支持力大小。合力指向圆心。',
      tex: tex`N-mg=\frac{mv_{\rm bottom}^2}{R}`,
    },
    {
      title: '沿圆弧回推入轨速度',
      detail: '入轨点比最低点高 ' + show(f.rise) + ' m。法向力不做功，入轨速率为 ' + show(f.entry) + ' m/s。',
      tex: tex`v_{\rm in}^2=v_{\rm bottom}^2-2gR(1-\cos\theta)`,
    },
    {
      title: '用切向条件接上平抛',
      detail:
        '竖直分速度从零增加到入轨速度的竖直分量。飞行 ' +
        show(f.t) +
        ' s，下面两式的第一项是平抛段距离，第二项是圆弧段距离。两项相加才是抛出点到最低点的距离。',
      tex: tex`t=\frac{v_{\rm in}\sin\theta}{g},\quad x=v_{\rm in}t\cos\theta+R\sin\theta,\quad h=\frac12gt^2+R(1-\cos\theta)`,
    },
  ]
  const checks = ['支持力、切向速度和全程机械能已回代。']
  if (plate) {
    const M = plate.boardMass
    const collision = headOn(p.mass, M, f.base, 0, 1)
    guard(collision.a <= 1e-12, '入射物仍向前运动，需考虑后续追撞。')
    const law = heatEnvelope(plate, p.g, collision.b)
    conditions.push(
      '水平面光滑，板质量 ' +
        show(M) +
        ' kg，可滑长度 ' +
        show(plate.length) +
        ' m，动摩擦因数 ' +
        show(plate.mu) +
        '，正碰完全弹性',
    )
    answers.push({ key: 'boardSpeed', label: '碰后木板速度', value: collision.b, unit: 'm/s' })
    steps.push(
      {
        title: '只在正碰瞬间联立动量和机械能',
        detail:
          '碰撞历时极短，板上的物块还来不及获得有限的摩擦冲量。记入射质量为 m，板质量为 M，板上物块质量为 x。碰后板速 ' +
          show(collision.b) +
          ' m/s。',
        tex: tex`V=\frac{2m}{m+M}v_{\rm bottom}`,
      },
      {
        title: '比较滑离与共速两种终点',
        detail: '物块滑完板长时的摩擦热为 μxgL。若先共速，损失的是相对运动的动能。应取两者中较小的一个。',
        tex: tex`Q=\min\left(\mu xgL,\frac{Mx}{2(M+x)}V^2\right)`,
      },
    )
    if (plate.blockMass !== undefined) {
      conditions.push('板上物块质量 ' + show(plate.blockMass) + ' kg')
      answers.push({ key: 'heat', label: '摩擦热', value: law.at(plate.blockMass), unit: 'J' })
    } else {
      const exit = (Math.abs(law.perKg - 1) < 1e-12 ? '' : val(law.perKg)) + 'x',
        sync = tex`\frac{` + val(law.numerator) + 'x}{' + val(M) + '+x}'
      const limit = val(law.threshold)
      answers.push({
        key: 'heatLaw',
        label: '摩擦热 Q（J）与板上质量 x（kg）',
        tex:
          law.threshold > 0
            ? 'Q(x)=' +
              tex`\begin{cases}` +
              exit +
              '&0<x<' +
              limit +
              tex`\\` +
              sync +
              '&x\\ge ' +
              limit +
              tex`\end{cases}`
            : 'Q(x)=' + sync + ',\\ x>0',
      })
      if (law.threshold > 0)
        answers.push({ key: 'criticalMass', label: '恰在边缘共速的质量', value: law.threshold, unit: 'kg' })
    }
    checks.push('已检验正碰动量与恢复关系，并用相对位移积分核对热量分支。')
  }
  return {
    title: plate ? '平抛、圆弧与板块碰撞' : '由轨道压力反推平抛初态',
    conditions,
    answers,
    steps,
    checks,
    missing: [],
  }
}
export function parseTransfer(text: string): ExamReport | null {
  if (!/圆弧/.test(text) || !/压力|支持力/.test(text) || !/平抛|水平.*抛出/.test(text)) return null
  const { given, query } = split(text)
  guard(
    /光滑.*圆弧|圆弧.*光滑/.test(given) &&
      /切线|相切/.test(given) &&
      /最低|正下方/.test(given) &&
      /不计空气阻力|忽略空气阻力|无空气阻力/.test(given) &&
      !/粗糙|磁|电场|非弹性|不光滑|阻力不忽略|弹性势能/.test(given),
    '需要明确无阻力平抛、相切入轨和最低点压力，轨道应光滑。',
  )
  const bottomPoint = given.match(/(?:最低点|正下方)([A-Z])/)?.[1]
  const terms = given.split(/[,。;()]/)
  const atBottom = terms.some((clause) => {
    if (!/压力|支持力|示数|读数/.test(clause) || !/\d+(?:\.\d+)?(?:k?N|牛)/.test(clause)) return false
    return /最低点|底端/.test(clause) || !!(bottomPoint && clause.includes(bottomPoint + '处'))
  })
  guard(
    atBottom && !/入轨点.*?(压力|支持力)|最高点.*?(压力|支持力)/.test(given),
    '请把压力示数与最低点绑定，例如“最低点支持力为 32 N”。',
  )
  const hasBoard = given.includes('木板')
  guard(
    !/不计摩擦|动摩擦.*变化|斜抛|竖直抛|电场|匀速运动|非光滑|角速度|半圆|第二次/.test(given),
    '请核对圆弧、抛出方向与板的运动状态。',
  )
  guard(
    !/第二次|第[2-9]次|再次|返回|碰后.*(?:滑块|小球).*速|平均|冲量|功率|角动量/.test(query),
    '暂不支持该分问涉及的碰后状态或其他读数。',
  )
  const q = new Measurements(given.replace(/P_?\d+/g, '滑块').replace(/m_?\d+未知/g, '质量未知'))
  const radius = q.get(/半径|[rR]/, 'm', '半径'),
    angle = q.get(/圆心角|θ/, '°', '圆心角')
  const { s, c } = q.trig(angle)
  const normal = q.get(/示数|读数|支持力|压力|N/, 'N', '最低点压力'),
    g = q.get(/重力加速度|g/, 'm/s2', '重力加速度')
  let plate: Receiver | undefined
  if (hasBoard) {
    guard(
      /光滑的?水平面/.test(given) &&
        /静止/.test(given) &&
        /最?右端/.test(given) &&
        /弹性(?:正|碰)/.test(given) &&
        !/粘|黏|反向|倾斜|左端|恢复系数|不完全/.test(given),
      '需要静止的水平木板，物块静置于右端，来物从左侧弹性正碰。',
    )
    const boardMass = q.get(/M/, 'kg', '板质量 M')
    const length = q.get(/长度|板长|[Ll]/, 'm', '板长')
    const mu = q.get(/动摩擦因数|μ/, '', '动摩擦因数')
    const blockMass =
      /质量未知/.test(q.rest) && /质量.*?未知/.test(given)
        ? undefined
        : q.get(/m_?1|板上物块质量/, 'kg', '板上物块质量 m₁')
    plate = { boardMass, length, mu, blockMass }
  }
  const mass = q.get(/m_?2|m|入射质量|质量/, 'kg', '入射物质量')
  q.done()
  const r = transfer({ mass, radius, normal, g, sin: s, cos: c }, plate)
  // Resolve point names in the statement before selecting a velocity or a
  // displacement. Distances are symmetric and may share a pair of endpoints.
  const launch = given.match(/(?:位置|抛出点|平抛起点)([A-Z])|从([A-Z])(?:点|处)[^,。]*抛出/)
  const entry = given.match(/(?:从|由|在)([A-Z])(?:点|处)(?:进入|入轨)|(?:入轨点|切点)([A-Z])/)
  const incoming = given.match(/(P_?\d+)[^。;]{0,64}?抛出/)?.[1].replace('_', '')
  const pointIds = [launch?.[1] ?? launch?.[2], entry?.[1] ?? entry?.[2], bottomPoint]
  const named = pointIds.filter(Boolean)
  guard(named.length === new Set(named).size, '请确认各点名称不同。')
  const chosen = new Set<string>()
  const add = (key: string, part: string) => {
    if (r.answers.some((a) => a.key === key)) chosen.add(key)
    else r.missing.push('需补充条件 · ' + part)
  }
  for (const question of query.split(/\(\d+\)|[;。?]/)) {
    let pair = ''
    for (const part of question.replace(/时,/g, '时').split(/[、,及]|和(?=竖直|水平)/)) {
      if (!part || /^(?:求|试求)$/.test(part)) continue
      const missing = () => r.missing.push('需确认所求量或点位 · ' + part)
      if (/加速度|角速度|相对速度|速度变化|速率变化|时间差|方向|位移大小/.test(part)) {
        missing()
        continue
      }
      const body = part.match(/P_?\d+/)?.[0].replace('_', '')
      if (/热量|摩擦热|生热/.test(part)) {
        if (body && body === incoming) {
          missing()
          continue
        }
        if (plate?.blockMass === undefined && plate) {
          add('heatLaw', part)
          add('criticalMass', part)
        } else add('heat', part)
        continue
      }
      if (body && body !== incoming) {
        missing()
        continue
      }
      const points = Array.from(
        part.replace(/P_?\d+/g, '').matchAll(/平抛起点|抛出点|入轨点?|切点|最低点|底端|[A-Z]/g),
        ([p]) =>
          p.length === 1 ? pointIds.indexOf(p) : /最低点|底端/.test(p) ? 2 : /入轨|切点/.test(p) ? 1 : 0,
      )
      if (points.includes(-1)) {
        missing()
        pair = '?'
        continue
      }
      if (/水平距离|竖直距离|高度差/.test(part)) {
        if (points.length) pair = [...new Set(points)].sort().join('')
        const vertical = /竖直距离|高度差/.test(part)
        const key =
          pair === '01'
            ? vertical
              ? 'airVertical'
              : 'airHorizontal'
            : pair === '12'
              ? vertical
                ? 'arcVertical'
                : 'arcHorizontal'
              : pair === '' || pair === '02'
                ? vertical
                  ? 'vertical'
                  : 'horizontal'
                : null
        if (key) add(key, part)
        else missing()
      } else if (/飞行时间|平抛时间/.test(part)) add('flight', part)
      else if (/初速/.test(part) && !points.some((x) => x !== 0)) add('launch', part)
      else if (/板.*速度/.test(part)) add('boardSpeed', part)
      else if (/速/.test(part) && points.length === 1) add(['launch', 'entry', 'bottom'][points[0]], part)
      else missing()
    }
  }
  guard(chosen.size, '请明确所求物理量与对应的物体和位置。')
  return { ...r, answers: r.answers.filter((a) => chosen.has(a.key)) }
}
