import { close, guard, positive, tex } from '../modBase'
import { Measurements, select, split } from './measure'
import type { ExamReport } from './types'

type Incline = { sin: number; cos: number; mu: number }
type Induction = { field: number; width: number; capacitance: number }
const show = (x: number) => String(+x.toPrecision(7))

export function magneticLoad(m: number, p: Induction, speed: number) {
  const B = positive(p.field, 'B'),
    L = positive(p.width, '导轨间距'),
    C = positive(p.capacitance, '电容')
  const voltage = B * L * speed,
    charge = C * voltage,
    energy = 0.5 * C * voltage ** 2
  const effective = m + C * (B * L) ** 2
  close(0.5 * effective * speed ** 2, energy + 0.5 * m * speed ** 2, '电磁储能')
  return { voltage, charge, energy, effective }
}

// Start at the bottom. One outgoing and returning leg form a linear map in |v|.
export function leg(p: Incline, m: number, effective: number, g: number) {
  const { sin: s, cos: c, mu } = p
  guard(s > 0 && c > 0 && Math.abs(s * s + c * c - 1) < 1e-5 && mu >= 0, '请核对倾角和摩擦因数。')
  const down = (m * g * (s - mu * c)) / effective,
    up = (m * g * (s + mu * c)) / effective
  guard(down > 0, '重力分量不足以克服摩擦，不能从静止下滑。')
  const ratio = Math.sqrt(down / up)
  return { down, up, ratio, perSpeed: 1 / up + ratio / down }
}
export function oscillation(
  m: number,
  g: number,
  v: number,
  left: Incline,
  right: Incline,
  load: Induction,
): ExamReport {
  positive(m, '质量')
  positive(g, '重力加速度')
  positive(v, '首次到达谷底速率')
  const { voltage, charge, energy, effective } = magneticLoad(m, load, v)
  const a = leg(left, m, effective, g),
    b = leg(right, m, effective, g)
  const t = v / a.down,
    initialTravel = 0.5 * v * t
  const ratio = b.ratio * a.ratio
  guard(ratio < 1 - 1e-12, '没有足够的能量耗散，无法给出有限总时间。')
  const cycle = v * (b.perSpeed + b.ratio * a.perSpeed)
  const total = t + cycle / (1 - ratio)
  const heat = (p: Incline, d: number) => p.mu * m * g * p.cos * d
  const first = (0.5 * v * v) / b.up,
    second = (0.5 * (b.ratio * v) ** 2) / a.up
  const loss =
    heat(left, initialTravel) + (2 * heat(right, first) + 2 * heat(left, second)) / (1 - ratio ** 2)
  close(loss, m * g * initialTravel * left.sin, '总摩擦热与初始重力势能')
  close(m * g * initialTravel * left.sin, heat(left, initialTravel) + energy + 0.5 * m * v * v, '下降段能量')
  guard([t, total, charge, energy, loss].every(Number.isFinite), '往返求和超出数值范围。')
  return {
    title: '两侧斜轨上的往复运动与电容储能',
    conditions: [
      '导体棒 ' + show(m) + ' kg，首次过最低点 ' + show(v) + ' m/s，g = ' + show(g) + ' m/s²',
      '两侧动摩擦因数 ' + show(left.mu) + '、' + show(right.mu) + '，往返时都能重新滑下',
      'B = ' + show(load.field) + ' T，轨距 ' + show(load.width) + ' m，C = ' + show(load.capacitance) + ' F',
      '理想电容，回路电阻和电感忽略，过谷无冲击且感应电动势连续',
    ],
    answers: [
      { key: 'charge', label: '首次过最低点 · 电荷量', value: charge, unit: 'C' },
      { key: 'firstTime', label: '首次到达时间', value: t, unit: 's' },
      { key: 'capacitorEnergy', label: '首次过最低点 · 电场能', value: energy, unit: 'J' },
      { key: 'totalTime', label: '累计运动时间', value: total, unit: 's' },
      { key: 'voltage', label: '首次过最低点 · 电压', value: voltage, unit: 'V' },
      { key: 'heat', label: '总摩擦热', value: loss, unit: 'J' },
      { key: 'startDistance', label: '初始下滑距离', value: initialTravel, unit: 'm' },
    ],
    steps: [
      {
        title: '把电容储能写成速度的函数',
        detail: '回路无电阻，电容电压等于动生电动势。电场能和动能都正比于速度平方。',
        tex: tex`U=BLv,\quad Q=CU,\quad E_C=\tfrac12 C(BLv)^2`,
      },
      {
        title: '分开计算下滑与上滑',
        detail:
          '用 I = CBL a 和安培力 BIL 消去电流。等效惯性质量为 ' +
          show(effective) +
          ' kg，重力和摩擦仍按原质量计算。首次下滑加速度为 ' +
          show(a.down) +
          ' m/s²。',
        tex: tex`a_{\downarrow,\uparrow}=\frac{mg(\sin\theta\mp\mu\cos\theta)}{m+C B^2L^2},\quad t_1=\frac{v_1}{a_{\downarrow}}`,
      },
      {
        title: '用同一段路程连接两次过谷',
        detail:
          '某侧上滑到停，再原路返回。令 r 为返回与出发速率之比，τ 为往返时间除以出发速率。右侧 r = ' +
          show(b.ratio) +
          '，左侧 r = ' +
          show(a.ratio) +
          '。',
        tex: tex`r=\sqrt{\frac{a_{\downarrow}}{a_{\uparrow}}},\qquad \tau=\frac1{a_{\uparrow}}+\frac{r}{a_{\downarrow}}`,
      },
      {
        title: '把每两次往返合成一项',
        detail:
          '从第一次过谷起，每轮先向右再向左。下一轮的所有时间乘以 ' +
          show(ratio) +
          '，所以可以求无穷等比和。',
        tex: tex`T=t_1+\frac{v_1(\tau_R+r_R\tau_L)}{1-r_Rr_L}`,
      },
    ],
    missing: [],
    checks: [
      '两侧都可自行下滑，往返速度公比小于 1。',
      '初始重力势能与全程摩擦热一致，均为 ' + show(loss) + ' J。',
    ],
  }
}

export function parseOscillation(text: string): ExamReport | null {
  if (!/电容/.test(text) || !/导轨/.test(text) || !/导体棒|金属棒/.test(text)) return null
  const { given, query } = split(text)
  guard(
    /两|左右/.test(given) &&
      /最低|谷底/.test(given) &&
      /平滑|光滑连接|无能量损失/.test(given) &&
      /垂直.*(?:面|导轨)/.test(given) &&
      /匀强磁场/.test(given) &&
      /静止释放|由静止|从静止/.test(given) &&
      /(?:电阻.*(?:不计|为零)|忽略.*电阻|无电阻)/.test(given),
    '请明确两侧斜轨的无损连接、释放方式、磁场方向、回路电阻与电容。',
  )
  guard(
    /足够长|无限长/.test(given) &&
      /两侧|均为|相同/.test(given) &&
      /第[一1]次|首次/.test(given) &&
      !/开关|断开|反向|相反|碰撞|不同|第二根|两根|多根|击穿后|电源|带有初始电荷|变化的磁场|短接|绝缘棒|电阻为[^零]|电阻不为|电阻不能/.test(
        given,
      ),
    '需要一根棒、足够长的对称轨道和连续的理想回路。',
  )
  guard(
    !/第(?:[2-9]|1\d|n|[二三四五六七八九十])|末次|再次|(?:返回|最终|最后|初始|停止|静止|最高点|上滑)[^。;、]{0,16}(?:电荷|电量|电压|能量|电能|电场能|储能|用时)/.test(
      query,
    ),
    '请注明首次过谷读数，或询问全程时间与总摩擦热。',
  )
  guard(
    !/(?:左|右)(?:侧|边|端)?(?:的|为|是|轨道|导轨|斜面){0,3}(?:光滑|粗糙|动?摩擦)/.test(given) &&
      !/右侧.*?(?:静止释放|从静止)|右侧释放|(?:右边|右面)下滑/.test(given),
    '请明确左右轨道共用相同摩擦因数，并从左侧由静止释放。',
  )
  const q = new Measurements(given.replace(/t1\(未知\)/g, '').replace(/第1次/g, '首次'))
  const angle = q.get(/(?:θ|倾角|夹角)/, '°', '倾角')
  const { s, c } = q.trig(angle)
  const side = { sin: s, cos: c, mu: q.get(/(?:摩擦(?:因数|系数)|μ)/, '', '动摩擦因数') }
  const load = {
    capacitance: q.get(/(?:C|电容)/, 'F', '电容'),
    width: q.get(/(?:L|轨距|间距)/, 'm', '轨距'),
    field: q.get(/(?:B|磁感应强度)/, 'T', '磁感应强度'),
  }
  const m = q.get(/(?:m|质量)/, 'kg', '棒的质量'),
    g = q.get(/(?:g|重力加速度)/, 'm/s2', '重力加速度')
  // Consume a speed only if its own clause says it is the first valley
  // crossing. A first climb or a later return is a different boundary value.
  const v = q.get(
    /(?:第一次|首次)(?:运动|滑动)?(?:通过|到达|经过|滑过|过|抵达|滑到|滑至|到)?(?:导轨的?)?(?:最低点|谷底|最低处)(?:时|瞬间)?[,的]?(?:速度|速率|速率大小|速度大小)?(?:为|是)?(?:v_?1?)?/,
    'm/s',
    '首次过谷速率（例如“首次到达最低点时速率2m/s”）',
  )
  q.done()
  return select(oscillation(m, g, v, side, side, load), query, [
    [/电荷量|电量/, ['charge']],
    [/电压/, ['voltage']],
    [/储能|能量|电场能|电能/, ['capacitorEnergy']],
    [/总时间|总时长|全程.*时间|运动时间总/, ['totalTime']],
    [/首次.*(?:用时|时间)|第一次.*(?:用时|时间)|t1/, ['firstTime']],
    [/总摩擦热|总热量/, ['heat']],
    [/初始下滑距离/, ['startDistance']],
  ])
}
