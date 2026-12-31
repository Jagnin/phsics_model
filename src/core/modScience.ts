import type { Scene, Solution } from './types'
import { checkFields, close, fixed, guard, metric, numberOf, positive, step, tex, val } from './modBase'

export function optics(s: Scene): Solution {
  checkFields(s, ['angle'], ['index'], 2)
  const a = positive(s.bodies[0].index, '入射介质折射率')
  const b = positive(s.bodies[1].index, '第二介质折射率')
  const angle = numberOf(s.angle, '入射角（相对法线）')
  guard(angle >= 0 && angle < 90, '入射角应在 0°（含）至 90°（不含）之间。')
  const rad = Math.PI / 180
  const sine = (a * Math.sin(angle * rad)) / b
  const critical = a > b ? Math.asin(b / a) / rad : undefined
  const grazing = critical !== undefined && Math.abs(critical - angle) <= 16 * Number.EPSILON * critical
  const total = critical !== undefined && !grazing && angle > critical
  const metrics = a === b ? [] : [metric('reflection', '反射角', 'θᵣ', '°', angle)]
  const steps = [
    a === b
      ? step('以法线为基准', '两侧折射率相同，按同一均匀介质处理，不绘制反射光线。')
      : step(
          '以法线为基准',
          '入射角和反射角分别是光线与法线的夹角。根据反射定律，两角相等。',
          tex`\theta_{\mathrm r}=\theta_1=${val(angle)}^\circ`,
        ),
    step(
      '列出折射定律',
      '将入射介质和第二介质的折射率分别记为 n₁ 和 n₂。求出折射角的正弦候选值。',
      tex`\sin\theta_2=\frac{n_1}{n_2}\sin\theta_1\approx ${val(sine)}`,
    ),
  ]
  if (critical !== undefined) {
    metrics.push(metric('critical', '临界角', 'C', '°', critical))
    steps.push(
      step(
        '比较临界角',
        '光从光密介质射向光疏介质。折射角为 90° 时对应的入射角就是临界角。',
        tex`C=\arcsin\frac{n_2}{n_1}\approx ${val(critical)}^\circ`,
      ),
    )
    close(a * Math.sin(critical * rad), b, '临界角')
  }
  if (total) {
    guard(sine > 1, '此角度过于接近临界角，请提高输入精度。')
    steps.push(
      step(
        '判断全反射',
        '入射角大于临界角，正弦候选值超过 1，第二介质内没有传播的折射光线。',
        tex`\theta_1>C,\quad \theta_{\mathrm r}=${val(angle)}^\circ`,
      ),
    )
  } else {
    const refraction = a === b ? angle : grazing ? 90 : Math.asin(Math.min(1, sine)) / rad
    metrics.unshift(metric('refraction', '折射角', 'θ₂', '°', refraction))
    steps.push(
      step(
        '求折射角',
        grazing
          ? '达到临界角，折射光沿界面传播。'
          : refraction === angle || a === b
            ? '光的传播方向不变。'
            : refraction < angle
              ? '折射光线向法线偏折。'
              : '折射光线偏离法线。',
        tex`\theta_2\approx ${val(refraction)}^\circ`,
      ),
    )
    close(a * Math.sin(angle * rad), b * Math.sin(refraction * rad), '折射定律')
  }
  return fixed(
    metrics,
    steps,
    '光路复核',
    total ? '入射角超过临界角，已排除无实数解的折射光线。' : '将折射角代回折射定律，两侧相符。',
    ['介质均匀、界面平直。只讨论光线方向，线宽不代表光强。'],
  )
}

export function thermal(s: Scene): Solution {
  checkFields(s, [], ['mass', 'specificHeat', 'temperature'], 2, 16)
  const list = s.bodies.map((b) => {
    const capacity = positive(b.mass, b.id + ' 的质量') * positive(b.specificHeat, b.id + ' 的比热容')
    const initial = numberOf(b.temperature, b.id + ' 的初温')
    guard(initial >= -273.15, '初温不可低于绝对零度（−273.15 °C）。')
    return { id: b.id, capacity, initial }
  })
  const capacity = list.reduce((sum, item) => sum + item.capacity, 0)
  const minT = Math.min(...list.map((b) => b.initial)),
    maxT = Math.max(...list.map((b) => b.initial))
  // Center around the minimum to avoid cancellation for nearly identical temperatures.
  const T = minT + list.reduce((sum, b) => sum + (b.initial - minT) * b.capacity, 0) / capacity
  const heat = list.map((b) => b.capacity * (T - b.initial))
  const gain = heat.reduce((sum, Q) => sum + Math.max(0, Q), 0)
  const loss = heat.reduce((sum, Q) => sum + Math.max(0, -Q), 0)
  close(gain, loss, '吸放热平衡')
  guard(T >= minT && T <= maxT, '平衡温度超出初温范围，请核对数据。')
  return fixed(
    [
      metric('temperature', '平衡温度', 'T', '°C', T),
      metric('heat', '传递热量', 'Q', 'J', gain),
      ...heat.map((Q, i) => metric('heat' + i, list[i].id + ' 净吸热', 'Q' + (i + 1), 'J', Q)),
    ],
    [
      step(
        '求各物体的热容',
        '质量与比热容的乘积表示温度升高 1 °C 需要吸收的热量。',
        tex`C_i=m_ic_i,\quad\sum C_i=${val(capacity)}\,\mathrm{J/K}`,
      ),
      step(
        '建立热平衡方程',
        '把吸热记为正、放热记为负。系统与外界绝热，各物体的热量代数和为零。',
        tex`\sum_i C_i(T-T_i)=0`,
      ),
      step(
        '解出共同温度',
        '将含未知温度的项合并，得到以热容为权重的平均温度。',
        tex`T=\frac{\sum_i C_iT_i}{\sum_i C_i}=${val(T)}\,{}^\circ\mathrm C`,
      ),
      step(
        '求热量转移',
        '分别代回各物体的初温，所有吸热量相加即为传递热量。',
        tex`Q_i=C_i(T-T_i),\quad Q_{\rm in}=${val(gain)}\,\mathrm J`,
      ),
    ],
    '热量守恒',
    '总吸热量与总放热量相等，平衡温度在各初温之间。',
    ['忽略容器吸热和散热。比热容恒定，无相变、无化学反应。缺少导热参数时只求终态。'],
  )
}

// Partial-pivot elimination for the reduced weighted graph Laplacian G·V=b.
function gauss(A: number[][]) {
  const n = A.length
  for (let j = 0; j < n; j++) {
    let pivot = j
    for (let i = j + 1; i < n; i++) if (Math.abs(A[i][j]) > Math.abs(A[pivot][j])) pivot = i
    ;[A[pivot], A[j]] = [A[j], A[pivot]]
    const scale = A[j][j]
    guard(Number.isFinite(scale) && scale !== 0, '节点电压方程无唯一解，请核对连接。')
    for (let k = j; k <= n; k++) A[j][k] /= scale
    for (let i = 0; i < n; i++) {
      if (i === j) continue
      const f = A[i][j]
      for (let k = j; k <= n; k++) A[i][k] -= f * A[j][k]
    }
  }
  return A.map((row) => row[n])
}

export function circuit(s: Scene): Solution {
  checkFields(s, ['voltage', 'duration'], ['resistance', 'from', 'to'], 1, 16)
  const U = numberOf(s.voltage, '电源电压')
  guard(U >= 0, '请把正极标为 P、负极标为 N，并输入非负的电源电压。')
  // At zero supply, a virtual 1 V test source determines equivalent resistance.
  const source = U || 1
  const edges = s.bodies.map(({ id, from, to, resistance }) => {
    guard(
      typeof from === 'string' && from.trim() && typeof to === 'string' && to.trim(),
      '请补充 ' + id + ' 两端的节点名。',
    )
    guard(from !== to, id + ' 两端接在同一节点，请检查短接情况。')
    return { id, a: from, b: to, R: positive(resistance, id + ' 的电阻') }
  })
  const nodes = new Set(edges.flatMap((e) => [e.a, e.b]))
  const reached = new Set(['P'])
  for (const x of reached) {
    for (const { a, b } of edges) {
      if (a === x) reached.add(b)
      if (b === x) reached.add(a)
    }
  }
  guard(reached.has('N'), '请用 P、N 表示电源正负极，并检查两极之间是否存在通路。')
  guard(reached.size === nodes.size, '存在未接入电源的独立电阻网络，请检查节点名。')
  const vars = [...nodes].filter((x) => x !== 'P' && x !== 'N')
  const matrix = vars.map((x) => {
    const row = Array(vars.length + 1).fill(0) as number[]
    for (const { a, b, R } of edges) {
      if (a !== x && b !== x) continue
      const y = a === x ? b : a
      row[vars.indexOf(x)] += 1 / R
      if (y === 'P') row[vars.length] += source / R
      else if (y !== 'N') row[vars.indexOf(y)] -= 1 / R
    }
    return row
  })
  const voltages = gauss(matrix)
  const V = (x: string) => (x === 'P' ? source : x === 'N' ? 0 : voltages[vars.indexOf(x)])
  const balance = new Map([...nodes].map((x) => [x, 0]))
  const branch = edges.map(({ a, b, R }) => {
    const voltage = V(a) - V(b)
    const current = voltage / R
    balance.set(a, balance.get(a)! + current)
    balance.set(b, balance.get(b)! - current)
    return U ? { voltage, current, power: current * voltage } : { voltage: 0, current: 0, power: 0 }
  })
  const testI = positive(balance.get('P'), '电源总电流')
  const I = U ? testI : 0
  const resistance = source / testI
  for (const x of vars) close(balance.get(x)!, 0, '内部节点电流守恒', testI)
  close(testI, -balance.get('N')!, '电源电流守恒')
  if (!U) voltages.fill(0)
  close(
    branch.reduce((sum, c) => sum + c.power, 0),
    U * I,
    '电功率守恒',
  )
  const steps = [
    step(
      '确定参考电势',
      '电源负极 N 的电势取零，正极 P 的电势即为电源电压。',
      tex`V_N=0,\quad V_P=${val(U)}\,\mathrm V`,
    ),
    ...(vars.length
      ? [
          step(
            '求内部节点电势',
            '对每个内部节点列出流出电流代数和为零的方程。联立得到 ' +
              vars.map((x, i) => x + ' 为 ' + Number(voltages[i].toPrecision(5)) + ' V').join('，') +
              '。',
            tex`\sum_j\frac{V_i-V_j}{R_{ij}}=0`,
          ),
        ]
      : []),
    step(
      '计算支路电流',
      '电势差除以电阻。以 ' +
        edges[0].id +
        ' 为例，参考正方向为 ' +
        edges[0].a +
        ' 指向 ' +
        edges[0].b +
        '。',
      tex`I_1=\frac{${val(branch[0].voltage)}}{${val(edges[0].R)}}=${val(branch[0].current)}\,\mathrm A`,
    ),
    U === 0
      ? step(
          '计算等效电阻',
          '零电压下，实际电流和功率均为零。为计算等效电阻，临时以 1 V 代入同一方程组。',
          tex`R_{\rm eq}=\frac{1}{${val(testI)}}=${val(resistance)}\,\Omega`,
        )
      : step(
          '合并电源电流',
          '将正极流出的各支路电流按方向求和，再求整个电路的等效电阻和总功率。',
          tex`\begin{aligned}I&=${val(I)}\,\mathrm A\\R_{\rm eq}&=U/I=${val(U / I)}\,\Omega\\P&=UI=${val(U * I)}\,\mathrm W\end{aligned}`,
        ),
  ]
  const metrics = [
    metric('current', '总电流', 'I', 'A', I),
    metric('resistance', '等效电阻', 'R', 'Ω', resistance),
    metric('power', '总功率', 'P', 'W', U * I),
  ]
  if (s.duration !== undefined) {
    const E = U * I * positive(s.duration, '通电时间')
    metrics.push(metric('energy', '电能', 'W', 'J', E))
    steps.push(step('计算电能', '恒定功率乘以通电时间得到电源输出的电能。', tex`W=Pt=${val(E)}\,\mathrm J`))
  }
  return fixed(
    [
      ...metrics,
      ...branch.flatMap((c, i) => [
        metric('i' + i, edges[i].id + ' 电流', 'I' + (i + 1), 'A', c.current),
        metric('u' + i, edges[i].id + ' 电压', 'U' + (i + 1), 'V', c.voltage),
        metric('p' + i, edges[i].id + ' 功率', 'P' + (i + 1), 'W', c.power),
      ]),
      ...vars.map((x, i) => metric('node' + i, x + ' 电势', 'V' + (i + 1), 'V', voltages[i])),
    ],
    steps,
    '电路守恒',
    '各节点电流的代数和为零，电源功率等于各电阻功率之和。',
    ['理想直流电源、理想导线和线性电阻。电压和电流的负号代表方向与标注相反。'],
  )
}
