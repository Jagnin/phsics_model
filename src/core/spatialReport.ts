import type { Space } from './spatialForces'
import type { Frame, Solution, Stage, Metric, Step, Actuation } from './types'
import { guard, val, tex } from './modBase'
import { suffix } from './stageSchema'
const num = (x: number) => (Math.abs(x) < 1e-11 ? 0 : Number(x.toPrecision(5)))
function eventName(id: string) {
  const m = /^(roll|slide|impact|compress|peak|recover|tight|loose|stop)(\d+)$/.exec(id)
  if (!m) return id
  const names: Record<string, string> = {
    roll: '无滑动滚动',
    slide: '滑动',
    impact: '碰撞',
    compress: '压缩开始',
    peak: '压缩极值',
    recover: '材料分离',
    tight: '绷紧',
    loose: '绳索卸载',
    stop: '滚动停止',
  }
  const label = names[m[1]]
  return '第 ' + m[2] + ' 次' + label
}
const triple = (x: number[]) => '(' + x.map(num).join(', ') + ')'
type Definitions = Record<string, [string, string, string]>
const perBody: Definitions = {
  v: ['速率', 'v', 'm/s'],
  omega: ['角速度大小', 'ω', 'rad/s'],
  a: ['加速度大小', 'a', 'm/s²'],
  alpha: ['角加速度大小', 'α', 'rad/s²'],
  K: ['动能', 'K', 'J'],
  Kr: ['自转动能', 'Kᵣ', 'J'],
  U: ['重力势能', 'U', 'J'],
  L: ['自转角动量大小', 'L', 'kg·m²/s'],
  qw: ['姿态四元数 w', 'qw', '1'],
}
const whole: Definitions = {
  t: ['观察时间', 't', 's'],
  Ktotal: ['系统总动能', 'K', 'J'],
  energy: ['机械能', 'E', 'J'],
  Us: ['弹簧势能', 'Uₛ', 'J'],
  W: ['外力、力矩与外加冲量做功', 'W', 'J'],
  Q: ['滑动摩擦生热', 'Q', 'J'],
  loss: ['冲击损失', 'ΔE', 'J'],
  impacts: ['碰撞组数', 'n', '组'],
}
const perPair: Definitions = {
  slip: ['受压点最大滑速', 'uₜ', 'm/s'],
  N: ['法向力大小之和', 'N', 'N'],
  f: ['摩擦力大小之和', 'f', 'N'],
  gap: ['最小间隙', 'δ', 'm'],
  count: ['受压点数', 'n', '个'],
  Jn: ['最近法向冲量大小之和', 'Jₙ', 'N·s'],
  Jt: ['最近切向冲量大小之和', 'Jₜ', 'N·s'],
}
for (const [i, k] of ['x', 'y', 'z'].entries()) {
  const sub = ['ₓ', 'ᵧ', 'z'][i]
  for (const [key, label, symbol, unit] of [
    ['', '质心位置', k, 'm'],
    ['d', '位移', 'Δ' + k, 'm'],
    ['v', '速度', 'v' + sub, 'm/s'],
    ['a', '加速度', 'a' + sub, 'm/s²'],
    ['w', '角速度', 'ω' + sub, 'rad/s'],
    ['alpha', '角加速度', 'α' + sub, 'rad/s²'],
    ['L', '自转角动量', 'L' + sub, 'kg·m²/s'],
    ['q', '姿态四元数', 'q' + sub, '1'],
  ])
    perBody[key + k] = [label + ' ' + k, symbol, unit]
  whole['p' + k] = ['系统动量 ' + k, 'p' + sub, 'kg·m/s']
  whole['H' + k] = ['关于原点总角动量 ' + k, 'H' + sub, 'kg·m²/s']
}
export function spatialReport(w: Space, frames: Frame[], stages: Stage[], pending: Actuation[]): Solution {
  const s = w.scene,
    metrics: Metric[] = [],
    steps: Step[] = [],
    end = frames.at(-1)!.values
  function define(set: Definitions, label = '', k = '') {
    for (const [prefix, [name, symbol, unit]] of Object.entries(set)) {
      const key = prefix + k
      metrics.push({ key, label: label + name, symbol, unit, value: end[key] })
    }
  }
  s.bodies.forEach((b, i) => define(perBody, b.id + ' ', suffix(i)))
  define(whole)
  if (s.pairs?.some((p) => p.material))
    define({ Uc: ['接触弹性势能', 'U꜀', 'J'], Qd: ['材料耗散', 'Qd', 'J'] })
  if (s.pairs?.some((p) => p.rollingResistance !== undefined)) define({ Qr: ['滚阻耗散', 'Qᵣ', 'J'] })
  s.pairs?.forEach((p, i) => {
    const label = p.a + '–' + p.b + ' '
    if (p.material) define({ compression: ['最大压缩深度', 'δ', 'm'] }, label, String(i + 1))
    if (p.rollingResistance !== undefined)
      define({ rollingM: ['滚阻力矩大小之和', 'Mᵣ', 'N·m'] }, label, String(i + 1))
  })
  if (s.ropes?.some((r) => r.k)) define({ Urope: ['绳的总弹性势能', 'Uᵣ', 'J'] })
  s.ropes?.forEach((r, i) => {
    define(
      {
        tension: ['张力', 'T', 'N'],
        slack: ['余绳', 'Δℓ', 'm'],
        ropeJ: ['最近张力冲量', 'Jₜ', 'N·s'],
        path: ['绳路几何长度', 'ℓ', 'm'],
        wrap: ['总包角', 'θ', 'rad'],
      },
      r.id + ' ',
      String(i + 1),
    )
    if (r.k)
      define({ stretch: ['伸长量', 'Δx', 'm'], ropeU: ['弹性势能', 'Uᵣ', 'J'] }, r.id + ' ', String(i + 1))
  })
  s.joints?.forEach((j, i) =>
    define(
      { jointF: ['关节反力大小', 'R', 'N'], jointM: ['约束力偶大小', 'M', 'N·m'] },
      j.id + ' ',
      String(i + 1),
    ),
  )
  s.pairs?.forEach((p, i) => define(perPair, p.a + '–' + p.b + ' ', String(i + 1)))
  s.springs?.forEach((l, i) =>
    define({ T: ['弹力', 'T', 'N'], e: ['形变量', 'Δℓ', 'm'] }, l.id + ' ', String(i + 1)),
  )
  const names = new Map<string, number>()
  for (const [i, stage] of stages.entries()) {
    const f = frames.find((f) => f.phase === i)!,
      last = stages[i + 1]?.before ?? frames.at(-1)!
    for (const id of stage.ruleIds ?? []) {
      names.set(id, i)
      metrics.push({
        key: 'at.' + id,
        label: eventName(id) + '时刻',
        symbol: 't',
        unit: 's',
        value: stage.start,
      })
    }
    steps.push({ title: stage.label, text: stage.detail, time: stage.start, formula: stage.equation })
    if (!i) {
      const line = s.bodies
        .map((b, i) => b.id + ' 的质心主惯量为 ' + triple(w.I[i].toArray()) + ' kg·m²')
        .join('。')
      steps.push({
        time: 0,
        title: '取质心为转动参考点',
        text: line + '。用当前姿态把主惯量转到世界坐标系，速度由合力改变，角动量由合力矩改变。',
        formula: tex`m\dot{\mathbf v}=\sum \mathbf F,\quad \dot{\mathbf L}_C=\sum\boldsymbol\tau_C,\quad \mathbf L_C=R I_C R^T\boldsymbol\omega`,
      })
    }
    if (!i)
      for (const sheet of s.surfaces ?? []) {
        const h = sheet.thickness
        if (h === undefined) continue
        steps.push({
          time: 0,
          title: '从网格中面确定真实碰撞边界',
          text:
            sheet.id +
            ' 固定在 ' +
            sheet.body +
            ' 上，板厚 ' +
            num(h) +
            ' m。沿每片的单位法向向两侧各延伸 ' +
            num(h / 2) +
            ' m，连同侧边一起检查接触。位于孔洞内的点不受支持力。',
          formula: tex`\mathbf p_\pm=\mathbf x_C+R\left(\mathbf r\pm\frac{h}{2}\mathbf n\right),\quad h/2=${val(h / 2)}\,\mathrm m`,
        })
      }
    if (!i && s.joints?.length)
      steps.push({
        time: 0,
        title: '限制连接点的相对运动',
        text:
          s.joints
            .map((j, k) => j.id + ' 的初始反力大小为 ' + num(f.values['jointF' + (k + 1)]) + ' N')
            .join('。') +
          '。球铰保持两端重合，铰链仅允许绕共同轴相对转动，连杆保持两端距离。按作用点计算力矩。',
        formula: tex`\mathbf v_P=\mathbf v_C+\boldsymbol\omega\times \mathbf r,\quad\boldsymbol\tau_C=\mathbf r\times\mathbf R+\mathbf M`,
      })
    if (!i)
      for (const path of f.ropePaths ?? []) {
        if (!path.arcs.length) continue
        const arc = path.arcs.reduce((sum, v) => sum + v.radius * v.angle, 0)
        steps.push({
          time: 0,
          title: '确定 ' + path.id + ' 的切点和包角',
          text:
            path.arcs
              .map(
                (a) =>
                  '第 ' +
                  (a.point + 1) +
                  ' 个绳路点的切入点为 ' +
                  triple(a.start) +
                  ' m，切出点为 ' +
                  triple(a.end) +
                  ' m。半径 ' +
                  num(a.radius) +
                  ' m，沿给定方向绕过 ' +
                  num(a.angle) +
                  ' rad',
              )
              .join('。') +
            '。直线段合计 ' +
            num(path.length - arc) +
            ' m，圆弧合计 ' +
            num(arc) +
            ' m。沿切线施力，同轮两侧张力对轴心的力矩抵消。',
          formula: tex`\ell=\sum_i d_i+\sum_j R_j\theta_j \approx ${val(path.length - arc)}+${val(arc)}=${val(path.length)}\,\mathrm m`,
        })
      }
    if (s.ropes?.some((r) => !r.k))
      steps.push({
        time: stage.start,
        title: '联立各段绳长与张力',
        text:
          s.ropes
            .map((r, k) =>
              r.k
                ? ''
                : r.id +
                  ' 的几何路径长 ' +
                  num(f.values['path' + (k + 1)]) +
                  ' m，当前余长 ' +
                  num(f.values['slack' + (k + 1)]) +
                  ' m，张力 ' +
                  num(f.values['tension' + (k + 1)]) +
                  ' N',
            )
            .filter(Boolean)
            .join('。') + '。若有余长，张力为零。移动导向点受到两段绳的合力。',
        formula: tex`s=L-\ell\geq0,\quad T\geq0,\quad sT=0`,
      })
    if (s.ropes?.some((r) => r.k)) {
      steps.push({
        time: stage.start,
        title: '由整根绳的伸长量求张力',
        text:
          s.ropes
            .flatMap((r, k) =>
              r.k
                ? [
                    r.id +
                      ' 原长 ' +
                      num(r.length) +
                      ' m，当前路径长 ' +
                      num(f.values['path' + (k + 1)]) +
                      ' m，伸长 ' +
                      num(f.values['stretch' + (k + 1)]) +
                      ' m。整体劲度系数为 ' +
                      num(r.k) +
                      ' N/m，张力为 ' +
                      num(f.values['tension' + (k + 1)]) +
                      ' N，弹性势能为 ' +
                      num(f.values['ropeU' + (k + 1)]) +
                      ' J',
                  ]
                : [],
            )
            .join('。') + '。绳子只能拉，不能推。松弛时张力和储能都为零。',
        formula: tex`x=\max(0,\ell-L_0),\quad T=kx,\quad U_r=\tfrac12 kx^2`,
      })
    }
    if (stage.ruleIds?.some((x) => /^(compress|peak)\d+$/.test(x)))
      steps.push({
        time: stage.start,
        title: '跟踪接触压缩与回弹',
        text:
          '压缩速度取正。线性接触指数 p 为 1，赫兹接触为 1.5。阻尼使部分能量耗散，法向力最低为零。本时刻储能 ' +
          num(f.values.Uc) +
          ' J。',
        formula: tex`N=k\delta^p\max(0,1+c\dot\delta),\quad U_c=\frac{k\delta^{p+1}}{p+1}`,
      })
    if (s.pairs?.some((p, k) => p.rollingResistance && f.values['N' + (k + 1)] > 0))
      steps.push({
        time: stage.start,
        title: '计算滚动阻力矩',
        text: '滚阻力臂 b 的单位为米。接触点即使不滑动，相对滚动也会耗散机械能。滚动停止后检查保持静止需要的力矩。',
        formula: tex`\|\mathbf M_r\|\le bN,\quad P_r=-\mathbf M_r\cdot\boldsymbol\omega_{rel}`,
      })
    if (stage.ruleIds?.some((id) => id.startsWith('peak'))) {
      s.pairs?.forEach((pair, k) => {
        if (!pair.material || !(f.values['compression' + (k + 1)] > 0)) return
        const { material: m } = pair,
          p = m.law === 'linear' ? 1 : 1.5
        const depth = f.values['compression' + (k + 1)],
          elastic = m.stiffness * depth ** p
        steps.push({
          time: stage.start,
          title: '把压缩量代入材料方程',
          text:
            pair.a +
            ' 与 ' +
            pair.b +
            ' 的最深接触点压缩 ' +
            num(depth * 1000) +
            ' mm。该点弹性部分的力为 ' +
            num(elastic) +
            ' N。按力随压缩量的变化累加，得到这一点暂时储存的能量。',
          formula: tex`U=\frac{${val(m.stiffness)}\times ${val(depth)}^{${val(p + 1)}}}{${val(p + 1)}}\approx ${val((elastic * depth) / (p + 1))}\,\mathrm J`,
        })
      })
    }
    if ((stage.kind === 'impact' || f.constraintImpulses?.length) && stage.before) {
      const incoming = stage.before
      const changes = f.bodies.flatMap((b, j) => {
        const a = incoming.bodies[j],
          m = s.bodies[j].mass!
        const J = [b.vx - a.vx, b.vy - a.vy, b.vz! - a.vz!].map((x) => m * x)
        return Math.hypot(...J) > 1e-10
          ? [
              b.id +
                ' 的合冲量为 ' +
                triple(J) +
                ' N·s，速度从 ' +
                triple([a.vx, a.vy, a.vz!]) +
                ' 变为 ' +
                triple([b.vx, b.vy, b.vz!]) +
                ' m/s',
            ]
          : []
      })
      if (changes.length)
        steps.push({
          time: stage.start,
          title: '按方向合成冲量',
          text:
            changes.join('。') +
            '。先把同一物体受到的冲量按分量相加，再除以质量。不同接触点的力臂不同，角冲量要分别计算。',
          formula: tex`m(\mathbf v^+-\mathbf v^-)=\sum_i\mathbf J_i,\quad\Delta\mathbf L_C=\sum_i\mathbf r_i\times\mathbf J_i+\mathbf J_\tau`,
        })
    }
    if (stage.end <= stage.start) continue
    const contacts = f.spatialContacts!.filter((c) => c.mode !== 'impact')
    if (contacts.length) {
      const labels = Array.from(new Set(contacts.map((c) => c.pair))).map((k) => {
        const p = s.pairs![k],
          q = f.values
        return (
          p.a +
          ' 与 ' +
          p.b +
          ' 在本段起点有 ' +
          q['count' + (k + 1)] +
          ' 个受压点，法向力与摩擦力的大小分别合计 ' +
          num(q['N' + (k + 1)]) +
          ' N 和 ' +
          num(q['f' + (k + 1)]) +
          ' N'
        )
      })
      steps.push({
        time: stage.start,
        title: '联立接触点受力',
        text: labels.join('。') + '。每个接触点单独检查法向压力与摩擦上限，再按各自的力臂计算力矩。',
        formula: tex`N_i\ge0,\quad \|\mathbf f_{s,i}\|\le \mu_s N_i,\quad \boldsymbol\tau_i=\mathbf r_i\times\mathbf F_i`,
      })
    }
    const duration = stage.end - stage.start
    const slipping = contacts.filter((c) => c.mode === 'slide' && c.slipRate !== undefined)
    for (const k of new Set(slipping.map((c) => c.pair))) {
      const pair = s.pairs![k],
        u = f.values['slip' + (k + 1)]
      const a = slipping.find((c) => c.pair === k && c.slip === u)?.slipRate
      if (a === undefined || a >= 0 || Math.abs(u + a * duration) > 1e-6 * u) continue
      const samples = frames.filter((p) => p.phase === i)
      if (
        samples.length < 4 ||
        samples.some((p) => Math.abs(p.values['slip' + (k + 1)] - u - a * (p.t - f.t)) > 1e-6 * u)
      )
        continue
      steps.push({
        time: stage.start,
        title: '计算相对滑速降至零的时间',
        text:
          pair.a +
          ' 与 ' +
          pair.b +
          ' 接触处，平动与转动共同决定相对滑速。各帧符合匀减速关系，起始滑速为 ' +
          num(u) +
          ' m/s，沿滑动方向的相对加速度为 ' +
          num(a) +
          ' m/s²。滑速降至零后还要检查静摩擦上限。',
        formula: tex`\Delta t\approx\frac{u_0}{|\dot u|}\approx \frac{${val(u)}}{${val(-a)}}\ \mathrm{s}\approx ${val(duration)}\ \mathrm{s}`,
      })
    }
    steps.push({
      time: frames.findLast((p) => p.phase === i)!.t,
      title: '推进 ' + num(duration) + ' s',
      text:
        last.bodies
          .map(
            (p) =>
              p.id +
              ' 的末速度 ' +
              triple([p.vx, p.vy, p.vz!]) +
              ' m/s，角速度 ' +
              triple(p.angular!) +
              ' rad/s',
          )
          .join('。') + '。',
      formula: tex`K=\sum_i\left(\tfrac12 m_i v_i^2+\tfrac12 \boldsymbol\omega_i\cdot\mathbf L_{C,i}\right)\approx ${val(last.values.Ktotal < 1e-20 ? 0 : last.values.Ktotal)}\,\mathrm{J}`,
    })
  }
  for (const target of s.targets ?? []) {
    const [when, id, key, ...rest] = target.split('.')
    if (!id || !['before', 'after', 'at'].includes(when)) continue
    const i = names.get(id)
    guard(i !== undefined, '未发生所问事件 ' + id + '，请核对初始条件与观察时长。')
    if (when === 'at' && !key) continue
    const f = when === 'before' ? stages[i].before : frames.find((x) => x.phase === i)
    const m = metrics.find((m) => m.key === key)
    guard(
      when !== 'at' && !rest.length && m && f && Object.hasOwn(f.values, key),
      '无法读取指定事件该侧的数据。',
    )
    metrics.push({
      ...m,
      key: target,
      label: eventName(id) + (when === 'before' ? ' 前 · ' : ' 后 · ') + m.label,
      value: f.values[key],
    })
  }
  const notes = ['右手坐标系，+y 向上。初角速度、力和力矩按世界坐标输入。姿态由单位四元数表示。']
  if (s.gravity === undefined) notes.push('未指定 g，使用 9.8 m/s²。')
  if (s.pairs?.length)
    notes.push(
      '只计算指定接触对。未设材料的接触采用刚性瞬时碰撞。冗余接触的单点分力可能不唯一，读数显示各点大小之和，滑速仅统计持续受压点。',
    )
  if (s.bodies.some((b) => b.probes)) notes.push('自定义探针代替外形接触，只在指定球端或点上检测。')
  if (s.ropes?.length) {
    notes.push(
      '绳子无质量，沿程张力相同。未给劲度系数的绳不可伸长，绷紧时按非弹性约束处理。松绳下垂形状仅供示意。',
    )
    if (s.ropes.some((r) => r.k))
      notes.push('弹性绳用整根绳的劲度系数，只在伸长时受力。忽略绳内阻尼和应力波传播。')
    if (s.ropes.some((r) => r.points.some((p) => p.radius)))
      notes.push(
        '滑轮采用光滑圆槽，绳可沿槽滑动，不规定轮的自转速度。路径按给定绕向计算，无半径的导向点按折线处理。',
      )
  }
  if (s.pairs?.some((p) => p.material))
    notes.push(
      '用局部法向压缩描述形变。画面只示意接触变形，未求材料内部应力。瞬时碰撞组数不含有限时长的材料接触。',
    )
  for (const a of pending) notes.push('本次观察尚未执行 ' + a.id + '。')
  return {
    frames,
    steps,
    checks: [
      { label: '三维运动与姿态', detail: '按三轴惯量、世界角动量与单位四元数推进，检查各分量和姿态长度。' },
      {
        label: '能量平衡',
        detail: '核对平动、自转、势能、外功及各项耗散，最大归一化误差 ' + w.maxError.toExponential(2) + '。',
      },
      ...(s.ropes?.length || s.joints?.length
        ? [
            {
              label: '绳路与关节',
              detail:
                '绳长超限量、关节位置和速度偏差的最大绝对值（SI）为 ' + w.maxRigError.toExponential(2) + '。',
            },
          ]
        : []),
      ...(s.ropes?.length
        ? [
            {
              label: '绳长与张力校验',
              detail:
                '由每帧切点重建直线段和圆弧，核对长度、两侧张力做功与单侧受力条件。最大归一化偏差 ' +
                w.maxRopeError.toExponential(2) +
                '。',
            },
          ]
        : []),
      ...(s.pairs?.some((p) => p.material)
        ? [
            {
              label: '材料适用范围',
              detail: '采样最大压缩量 ' + num(w.maxCompression * 1000) + ' mm，已核对每步压缩上限。',
            },
          ]
        : []),
      ...(s.pairs?.length
        ? [
            {
              label: '接触与摩擦',
              detail:
                '最大接触方程残差 ' +
                w.residual.toExponential(2) +
                '，最大采样穿透 ' +
                w.penetration.toExponential(2) +
                ' m。',
            },
          ]
        : []),
      ...(w.momentChecks
        ? [
            {
              label: '自由碰撞',
              detail:
                '核对各方向冲量与关于原点的角冲量，最大归一化偏差 ' + w.momentError.toExponential(2) + '。',
            },
          ]
        : []),
    ],
    metrics,
    notes,
    stages,
  }
}
