import type { Scene, Solution } from './types'
import {
  checkFields,
  close,
  fixed,
  gravityNote,
  gravityOf,
  guard,
  metric,
  numberOf,
  positive,
  step,
  tex,
  val,
} from './modBase'

export function lever(s: Scene): Solution {
  checkFields(s, ['gravity'], ['mass', 'x'], 2, 16)
  const g = gravityOf(s)
  const arms = s.bodies.map((b) => numberOf(b.x, b.id + ' 相对支点的位置'))
  const unknowns = s.bodies.flatMap((b, i) => (b.mass === undefined ? [i] : []))
  guard(unknowns.length <= 1, '力矩平衡只有一个独立方程，请补充质量，只保留一个未知量。')
  const masses = s.bodies.map((b) => (b.mass === undefined ? 0 : positive(b.mass, b.id + ' 的质量')))
  const torque = (i: number) => -g * arms[i] * masses[i]
  const sum = arms.reduce((sum, _, i) => sum + torque(i), 0)
  const scale = arms.reduce((v, _, i) => v + Math.abs(torque(i)), 0)
  // A cancellation residual is not evidence that an extra positive weight is needed.
  const tolerance = Number.EPSILON * (2 * arms.length + 4)
  const known = Math.abs(sum) <= tolerance * scale ? 0 : sum
  const target = unknowns[0]
  const metrics = []
  const steps = [
    step(
      '标出支点与力臂',
      '把支点设为原点，向右为正。重力竖直向下，左侧力矩为正，右侧为负。',
      tex`M_i=-m_i g x_i`,
    ),
    step(
      '合并已知力矩',
      '对各个力矩作代数求和。支点对杆的作用力通过支点，力矩为零。',
      tex`M_{\mathrm{known}}=${val(known)}\,\mathrm{N\cdot m}`,
    ),
  ]
  if (target !== undefined) {
    guard(arms[target] !== 0, '待求物体位于支点，力矩为零，无法由平衡方程确定质量。')
    guard(known !== 0, '现有挂码已平衡，给定位置无需增加挂码。请核对未知质量或力臂。')
    const mass = known / (arms[target] * g)
    guard(mass > 0, '给定位置无法用正质量挂码平衡。请核对正负方向或调整位置。')
    masses[target] = mass
    metrics.push(metric('mass', s.bodies[target].id + ' 所需质量', 'm', 'kg', mass))
    steps.push(
      step(
        '由平衡条件解出质量',
        '待求物体的力矩必须与已知力矩大小相等、方向相反。',
        tex`m=\frac{M_{\mathrm{known}}}{g x}=${val(mass)}\,\mathrm{kg}`,
      ),
    )
  }
  const left = arms.reduce((sum, _, i) => sum + Math.max(0, torque(i)), 0)
  const right = arms.reduce((sum, _, i) => sum + Math.max(0, -torque(i)), 0)
  const balanced = Math.abs(left - right) <= tolerance * (left + right)
  const net = balanced ? 0 : left - right
  if (target !== undefined) guard(balanced, '力矩平衡复核失败，请检查力臂和质量的量级。')
  metrics.push(
    metric('torque', '合力矩', 'M', 'N·m', net),
    metric('left', '左侧力矩大小', 'Mₗ', 'N·m', left),
    metric('right', '右侧力矩大小', 'Mᵣ', 'N·m', right),
  )
  if (balanced) {
    const reaction = masses.reduce((sum, m) => sum + m * g, 0)
    metrics.push(metric('reaction', '支点支持力', 'N', 'N', reaction))
    steps.push(
      step(
        '验证水平平衡',
        '左右力矩大小相等，支点的支持力等于所有挂码的总重力。',
        tex`M_\mathrm{L}=M_\mathrm{R},\quad N=${val(reaction)}\,\mathrm{N}`,
      ),
    )
  } else {
    steps.push(
      step(
        '判断转动趋势',
        (net > 0 ? '左' : '右') + '侧力矩较大，这一侧有向下转动的趋势。',
        tex`M=M_{\mathrm L}-M_{\mathrm R}=${val(net)}\,\mathrm{N\cdot m}`,
      ),
    )
  }
  close(
    net,
    arms.reduce((sum, _, i) => sum + torque(i), 0),
    '力矩求和',
    left + right,
  )
  return fixed(metrics, steps, '力矩复核', balanced ? '左右力矩相互抵消。' : '逐项力矩之和与分侧求差一致。', [
    '水平轻杆，忽略摩擦与杆的自重。',
    ...gravityNote(s),
  ])
}

export function pulley(s: Scene): Solution {
  checkFields(s, ['gravity', 'strands', 'height', 'efficiency'], ['mass'], 1)
  const m = positive(s.bodies[0].mass, '负载质量')
  const g = gravityOf(s)
  const n = positive(s.strands, '承重绳段数')
  guard(Number.isInteger(n) && n <= 16, '承重绳段数应为 1 至 16 的整数。')
  const h = positive(s.height, '提升高度')
  const efficiency = positive(s.efficiency, '机械效率 η（理想机械取 1）')
  guard(efficiency <= 1, '机械效率不能超过 1。若使用百分数，请先除以 100。')
  const distance = n * h
  const useful = m * g * h
  const total = useful / efficiency
  const force = total / distance
  close(force * n * efficiency, m * g, '拉力与效率')
  return fixed(
    [
      metric('force', '自由端拉力', 'F', 'N', force),
      metric('distance', '拉绳距离', 's', 'm', distance),
      metric('useful', '有用功', 'W有', 'J', useful),
      metric('total', '总功', 'W总', 'J', total),
      metric('extra', '额外功', 'W额', 'J', total - useful),
    ],
    [
      step(
        '由绳长约束求距离',
        '负载升高 h 时，每段承重绳缩短 h，因此自由端的移动距离为各段缩短量之和。',
        tex`s=nh=${n}\times ${val(h)}=${val(distance)}\,\mathrm m`,
      ),
      step(
        '区分有用功与总功',
        '有用功等于重力势能的增加量。再用机械效率换算总功。',
        tex`\begin{aligned}W_{\rm out}&=mgh=${val(useful)}\,\mathrm J\\W_{\rm in}&=\frac{W_{\rm out}}{\eta}=${val(total)}\,\mathrm J\end{aligned}`,
      ),
      step(
        '求自由端拉力',
        '恒力做功等于拉力与沿拉力方向移动距离的乘积。',
        tex`F=\frac{W_{\rm in}}s=\frac{mg}{n\eta}=${val(force)}\,\mathrm N`,
      ),
    ],
    '功与效率',
    '输入功乘以效率等于负载增加的重力势能。',
    ['匀速竖直提升，轻绳不可伸长。机械效率已计入所有损耗。', ...gravityNote(s)],
  )
}

export function fluid(s: Scene): Solution {
  checkFields(s, ['gravity', 'density', 'depth'], ['mass', 'volume', 'area'], 1, 16)
  const g = gravityOf(s)
  const base = s.bodies[0]
  const area = positive(base.area, '底面积')
  const mass = positive(base.mass, base.id + ' 的质量')
  if (s.depth === undefined && s.density === undefined && !s.bodies.some((b) => b.volume !== undefined)) {
    guard(
      s.bodies.slice(1).every((b) => b.area === undefined),
      '叠放物体只需给最底层的接触面积，第一项为最底层。',
    )
    const total = s.bodies.reduce((sum, b) => sum + positive(b.mass, b.id + ' 的质量'), 0)
    const weight = total * g
    const pressure = weight / area
    close(pressure * area, weight, '压强与总压力')
    return fixed(
      [
        metric('pressure', '对地面压强', 'p', 'Pa', pressure),
        metric('force', '对地面压力', 'F', 'N', weight),
      ],
      [
        step(
          '合并叠放物体',
          '取所有静止物体为整体，物体间的作用力彼此抵消。',
          tex`m_{\rm total}=\sum m_i=${val(total)}\,\mathrm{kg}`,
        ),
        step(
          '计算对地面压力',
          '水平地面受到的压力大小等于总重力。',
          tex`F=m_{\rm total}g=${val(weight)}\,\mathrm N`,
        ),
        step(
          '除以实际接触面积',
          '面积取底层物体与地面的接触面积。',
          tex`p=\frac{F}{S}=\frac{${val(weight)}}{${val(area)}}=${val(pressure)}\,\mathrm{Pa}`,
        ),
      ],
      '压强复核',
      '压强乘以接触面积等于总重力。',
      gravityNote(s),
    )
  }

  guard(s.bodies.length === 1, '液体中只支持一个直立、等截面的棱柱。')
  const volume = positive(base.volume, '棱柱体积')
  const rho = positive(s.density, '液体密度')
  const depth = positive(s.depth, '液体最终深度')
  const weight = mass * g
  const maxDisplaced = Math.min(volume, depth * area)
  const tolerance = 8 * Number.EPSILON
  const floating = mass / rho <= maxDisplaced * (1 + tolerance)
  const neutral =
    Math.abs(mass / rho - volume) <= tolerance * volume && depth * area > volume * (1 + tolerance)
  const displaced = Math.min(mass / rho, maxDisplaced)
  const buoyancy = floating ? weight : displaced * rho * g
  const support = Math.max(0, weight - buoyancy)
  const immersion = displaced / area
  const pressure = rho * g * depth
  guard(
    Number.isFinite(volume / area) && weight > 0 && maxDisplaced > 0 && buoyancy > 0 && pressure > 0,
    '液体或棱柱参数的量级超出可计算范围，请核对单位。',
  )
  close(support + buoyancy, weight, '竖直方向平衡')
  close(buoyancy, rho * g * immersion * area, '液体压力差')
  return fixed(
    [
      metric('buoyancy', '浮力', 'F浮', 'N', buoyancy),
      metric('immersion', '浸入长度', 'h浸', 'm', immersion),
      metric('pressure', '池底液体表压', 'p', 'Pa', pressure),
      metric('support', '池底支持力', 'N', 'N', support),
      metric('displaced', '排液体积', 'V排', 'm³', displaced),
      metric('weight', '重力', 'G', 'N', weight),
    ],
    [
      step(
        '检查可排液体积',
        '棱柱最多能排开自身的体积。浅水时，还受水深和横截面积限制。',
        tex`V_{\max}=\min(V,Sh)=${val(maxDisplaced)}\,\mathrm{m^3}`,
      ),
      step(
        '判断平衡状态',
        neutral
          ? '物体密度等于液体密度。浸没后可以悬浮，具体深度不能确定。'
          : floating
            ? '只需排开质量与物体相等的液体即可平衡，池底无需提供支持。'
            : '可提供的浮力不足，棱柱触底，由池底提供其余支持力。',
        tex`\begin{aligned}V_{\rm d}&=\min(m/\rho,V_{\max})\\F_{\rm b}&=\rho g V_{\rm d}=${val(buoyancy)}\,\mathrm N\end{aligned}`,
      ),
      step(
        '求浸入长度与支持力',
        '浸入部分的体积等于排液体积。静止时，向上的浮力和支持力与重力平衡。',
        tex`\begin{aligned}h_{\rm d}&=V_{\rm d}/S=${val(immersion)}\,\mathrm m\\N&=mg-F_{\rm b}=${val(support)}\,\mathrm N\end{aligned}`,
      ),
      step(
        '求池底液体表压',
        '只计液柱产生的压强，采用平衡后的液深。',
        tex`p=\rho g h=${val(pressure)}\,\mathrm{Pa}`,
      ),
    ],
    '竖直力平衡',
    '浮力与支持力之和等于重力，底面与顶面液体压力之差等于浮力。',
    ['直立等截面棱柱，液体能进入棱柱底面下方。' + (neutral ? '悬浮位置仅作示意。' : ''), ...gravityNote(s)],
  )
}
