import type { Frame, Metric, Scene, Solution, Step } from './types'
import { compile, type Model, type Particle } from './dynModel'
import { integrate, key, type Stats } from './dynIntegrate'
import { metric, step, tex, val } from './modBase'
export { resolvePulley } from './dynModel'

const fmt = (n: number) => Number(n.toPrecision(5)).toString()
function metrics(model: Model, last: Frame) {
  const list: Metric[] = []
  const add = (name: string, label: string, symbol: string, unit: string, p?: Particle) => {
    const k = p ? key(p, name) : name
    const prefix = p && model.parts.length > 1 ? p.id + ' ' : ''
    list.push(metric(k, prefix + label, symbol, unit, last.values[k]))
  }
  for (const p of model.parts) {
    if (!p.free) {
      add('a', '加速度', 'a', 'm/s²', p)
      add('v', '速度', 'v', 'm/s', p)
      add('s', '位移', 's', 'm', p)
    } else {
      add('x', '横坐标', 'x', 'm', p)
      add('y', '高度', 'y', 'm', p)
      add('v', '速率', 'v', 'm/s', p)
      if (!list.some((m) => m.key === 't')) add('t', '经过时间', 't', 's')
      add('peak', '最大高度', 'H', 'm', p)
      if (p.x) add('dx', '水平位移', 'Δx', 'm', p)
      if (p.y) add('dy', '竖直位移', 'Δy', 'm', p)
      add('vx', '水平分速度', 'vₓ', 'm/s', p)
      add('vy', '竖直分速度', 'vᵧ', 'm/s', p)
      add('a', '加速度大小', 'a', 'm/s²', p)
    }
  }
  for (const { index } of model.ropes) add('T' + (index + 1), '绳 ' + (index + 1) + ' 张力', 'T', 'N')
  for (const { index } of model.springs) {
    add('e' + (index + 1), '弹簧 ' + (index + 1) + ' 形变量', 'Δl', 'm')
    add('Fs' + (index + 1), '弹簧 ' + (index + 1) + ' 拉力', 'Fₛ', 'N')
    add('Us' + (index + 1), '弹性势能 ' + (index + 1), 'Eₚ', 'J')
  }
  for (const p of model.parts)
    if (!p.free) {
      add('distance', '路程', 'L', 'm', p)
      add('avgVelocity', '平均速度', 'v̄', 'm/s', p)
      add('avgSpeed', '平均速率', 'v̄速', 'm/s', p)
    }
  for (const p of model.parts)
    if (p.hasMass) {
      if (!p.free && p.u) add('N', '支持力', 'N', 'N', p)
      if (p.limit) add('f', '摩擦力', 'f', 'N', p)
      if (p.load && !p.prescribed) {
        add('W', '外力做功', 'W', 'J', p)
        add('P', '外力功率', 'P', 'W', p)
        add('power', '外力平均功率', 'P̄', 'W', p)
      }
      add('K', '动能', 'Eₖ', 'J', p)
      add('p', p.free ? '动量大小' : '动量', 'p', 'kg·m/s', p)
      if (p.free) {
        add('px', '水平动量', 'pₓ', 'kg·m/s', p)
        add('py', '竖直动量', 'pᵧ', 'kg·m/s', p)
      } else add('dp', '动量变化', 'Δp', 'kg·m/s', p)
      add('Wnet', '合力做功', 'W合', 'J', p)
      if (p.free || p.w) {
        add('dU', '重力势能变化', 'ΔU', 'J', p)
        add('Wg', '重力做功', 'Wɢ', 'J', p)
        add('Pg', '重力瞬时功率', 'Pɢ', 'W', p)
        add('PgAvg', '重力平均功率', 'P̄ɢ', 'W', p)
      }
      if (p.limit) add('Wf', '摩擦力做功', 'Wf', 'J', p)
    }
  return list
}

function singleRail(model: Model, p: Particle, first: Frame, last: Frame, firstStop?: number): Step[] {
  const end = last.values,
    init = first.values
  const { g, duration: t } = model
  const { hasMass, mu, angle, v0, w, load, normal } = p
  const axis =
    w === 0 ? '水平向右' : p.u ? (w > 0 ? '沿斜面向上' : '沿斜面向下') : w > 0 ? '竖直向上' : '竖直向下'
  const steps: Step[] = []
  const alpha = tex`${val(Math.abs(angle))}^\circ`
  const weight = hasMass ? 'mg' : 'g'
  if (p.u && w) {
    steps.push(
      step(
        '分解重力',
        `取${axis}为正方向，g = ${fmt(g)} m/s²。垂直斜面方向上，支持力与重力分量平衡。`,
        hasMass
          ? tex`N=mg\cos ${alpha}\approx ${val(normal)}\,\mathrm N`
          : tex`\frac{N}{m}=g\cos ${alpha}\approx ${val(normal)}\,\mathrm{m/s^2}`,
        0,
      ),
    )
  } else {
    steps.push(
      step(
        '确定正方向',
        `取${axis}为正方向，g = ${fmt(g)} m/s²。用正负号表示初速度和外力方向。`,
        tex`v_0=${val(v0)}\,\mathrm{m/s}`,
        0,
      ),
    )
  }
  const staticHold = !v0 && init.a === 0
  if (p.limit) {
    const f = hasMass ? init.f : staticHold ? -p.drive : -p.kinetic * Math.sign(v0 || p.drive)
    const facts = v0
      ? '物体起初在滑动，滑动摩擦力与速度方向相反。'
      : staticHold
        ? '沿轨道的驱动力未超过最大静摩擦力，静摩擦力恰好与其平衡。'
        : `驱动力大小 ${fmt(Math.abs(p.drive))} ${hasMass ? 'N' : 'N/kg'}，超过最大静摩擦${hasMass ? '力' : '力与质量之比'} ${fmt(p.limit)} ${hasMass ? 'N' : 'N/kg'}，开始滑动。`
    const equation = staticHold ? '' : tex`=${f < 0 ? '-' : ''}${val(mu)}\cdot ${val(normal)}`
    steps.push(
      step(
        '判断摩擦方向',
        facts,
        tex`${hasMass ? 'f' : 'f/m'}${equation}\approx ${val(f)}\,\mathrm{${hasMass ? 'N' : 'N/kg'}}`,
        0,
      ),
    )
  }
  const terms =
    [
      load ? 'F' : '',
      w ? (w > 0 ? '-' : load ? '+' : '') + weight + (p.u ? tex`\sin ${alpha}` : '') : '',
      p.limit ? (hasMass ? '+f' : '+f/m') : '',
    ]
      .join('')
      .replace(/^\+/, '') || '0'
  if (p.prescribed)
    steps.push(
      step(
        '读取加速度',
        '沿轨道的加速度已知，速度随时间线性变化。',
        tex`a=${val(init.a)}\,\mathrm{m/s^2}`,
        0,
      ),
    )
  else
    steps.push(
      step(
        '应用牛顿第二定律',
        `沿轨道把各力按符号相加，得到${firstStop ? '初始阶段的' : ''}加速度。${!hasMass ? '质量可以约去。' : ''}`,
        tex`a=${hasMass ? tex`\frac{${terms}}{m}` : terms}\approx ${val(init.a)}\,\mathrm{m/s^2}`,
        0,
      ),
    )
  if (firstStop !== undefined) {
    steps.push(
      step(
        '找出速度为零的时刻',
        '到达零速度时要重新比较驱动力和最大静摩擦力。',
        tex`t_1=-\frac{v_0}{a_1}\approx ${val(firstStop)}\,\mathrm s`,
        firstStop,
      ),
    )
    steps.push(
      step(
        end.a ? '反向运动' : '保持静止',
        end.a ? '物体反向，摩擦力也随之反向。后一段从静止出发。' : '静摩擦力能平衡驱动力，物体停在原处。',
        tex`v=a_2(t-t_1)\approx ${val(end.v)}\,\mathrm{m/s}`,
        t,
      ),
    )
    steps.push(
      step(
        '合并两段位移',
        '位移带方向，反向运动时两段位移的符号相反。',
        tex`s=\tfrac12 v_0t_1+\tfrac12 v(t-t_1)\approx ${val(end.s)}\,\mathrm m`,
        t,
      ),
    )
  } else {
    steps.push(
      step(
        '求末速度',
        `加速度恒定，将 t = ${fmt(t)} s 代入速度公式。`,
        tex`v=v_0+at\approx ${val(end.v)}\,\mathrm{m/s}`,
        t,
      ),
    )
    steps.push(
      step(
        '求沿轨道的位移',
        '对速度随时间的变化积分，也就是求速度图像与时间轴之间的有向面积。',
        tex`s=v_0t+\tfrac12 at^2\approx ${val(end.s)}\,\mathrm m`,
        t,
      ),
    )
  }
  if (load && !p.prescribed)
    steps.push(
      step(
        '计算外力做功与功率',
        `外力恒定，平均功率等于做功除以时间，得到 ${fmt(end.power)} W。`,
        tex`W=Fs\approx ${val(end.W)}\,\mathrm J,\quad P=Fv\approx ${val(end.P)}\,\mathrm W`,
        t,
      ),
    )
  return steps
}

function flight(p: Particle, t: number, last: Frame, ground: boolean): Step[] {
  const { ax, ay, vx, vy, x, y } = last.bodies[p.i]
  const peak = last.values[key(p, 'peak')]
  const u = p.v0 * p.u,
    w = p.v0 * p.w
  const steps = [
    step(
      p.id + ' · 分解初速度',
      '取水平方向向右、竖直方向向上为正，分别计算初速度的两个分量。',
      tex`(v_{0x},v_{0y})=(${val(u)},${val(w)})\,\mathrm{m/s}`,
      0,
    ),
    step(
      '列出运动方程',
      `水平、竖直加速度分别是 ${fmt(ax)} 和 ${fmt(ay)} m/s²。${ground ? '以首个抛体到达 y = 0 为终点。' : ''}`,
      tex`y=y_0+v_{0y}t+\tfrac12 a_yt^2`,
      0,
    ),
  ]
  if (ay < 0 && w > 0 && -w / ay <= t)
    steps.push(
      step(
        '到达最高点',
        '最高点的竖直分速度为零，水平方向仍按原规律运动。',
        tex`t_H=-\frac{v_{0y}}{a_y},\quad H\approx ${val(peak)}\,\mathrm m`,
        -w / ay,
      ),
    )
  steps.push(
    step(
      '求末位置',
      `将 t = ${fmt(t)} s 代入两个方向的位移公式，得到 y = ${fmt(Math.abs(y) < 1e-11 ? 0 : y)} m。`,
      tex`x=x_0+v_{0x}t+\tfrac12 a_xt^2\approx ${val(x)}\,\mathrm m`,
      t,
    ),
  )
  steps.push(
    step(
      '合成末速度',
      `两个正交分速度分别是 ${fmt(vx)} 和 ${fmt(vy)} m/s。`,
      tex`v=\sqrt{v_x^2+v_y^2}\approx ${val(Math.hypot(vx, vy))}\,\mathrm{m/s}`,
      t,
    ),
  )
  return steps
}

function coupled(model: Model, first: Frame, last: Frame, stats: Stats): Step[] {
  const steps: Step[] = []
  const { ropes, springs, groups, duration } = model
  steps.push(
    step(
      '分别建立坐标轴',
      '以各物体沿轨道的有向位移为坐标。角度从水平向右逆时针计，竖直悬挂物体没有轨道支持力。',
      tex`G_\parallel=-mg\sin\theta,\quad N=mg\cos\theta`,
      0,
    ),
  )
  if (ropes.length)
    steps.push(
      step(
        '写出绳长约束',
        '理想轻绳始终绷紧。每根绳连接的两物体位移大小相等，方向关系由 σ 指定。',
        tex`s_b=\sigma s_a,\quad a_b=\sigma a_a,\quad \sigma=\pm1`,
        0,
      ),
    )
  if (springs.length)
    steps.push(
      step(
        '代入弹簧的形变量',
        '沿弹簧拉力方向的位移缩短弹簧。用两端指向对方或导向点的符号 d 表示，固定端的位移为零。',
        tex`e=e_0-d_a s_a-d_b s_b,\quad F_s=ke`,
        0,
      ),
    )
  if (model.parts.some((p) => p.limit))
    steps.push(
      step(
        '区分滑动和静止',
        '沿绳约束方向合计驱动力与最大静摩擦力。速度为零时先判断能否维持静止，滑动时摩擦力与速度反向。',
        tex`|f_s|\le \mu_s N,\quad f_k=-\mu N\,\mathrm{sgn}(v)`,
        0,
      ),
    )
  for (const group of groups) {
    const root = group.root
    const name = group.members.map((p) => p.id).join('、')
    const firstA = first.values[key(root, 'a')]
    const i = root.group
    const reference = group.members.length > 1 ? '同组位移符号由绳长约束确定，合并方程后张力相消。' : ''
    const scale = group.root.hasMass ? '' : '按单位质量计算。'
    const elastic = group.K.map((x, j) =>
      x ? tex`${x < 0 ? '+' : '-'}${val(Math.abs(x))}q_{${j + 1}}` : '',
    ).join('')
    const friction = group.limit ? tex`+f_{${i + 1}}` : ''
    steps.push(
      step(
        name + ' · 列动力学方程',
        `用 q${i + 1} 表示 ${root.id} 的位移。${reference}${scale}${group.limit ? 'f 为沿此方向合计的摩擦力。' : ''}初始加速度为 ${fmt(firstA)} m/s²。`,
        tex`${val(group.m)}\ddot q_{${i + 1}}=${val(group.drive)}${elastic}${friction}`,
        0,
      ),
    )
  }
  const events: Step[] = []
  for (const [i, time] of stats.released)
    events.push(
      step(
        groups[i].root.id + ' · 开始滑动',
        '弹簧形变量变化使驱动力超过最大静摩擦力，随后用滑动摩擦力计算加速度。',
        tex`t\approx ${val(time)}\,\mathrm s`,
        time,
      ),
    )
  for (const [i, time] of stats.stopped)
    events.push(
      step(
        groups[i].root.id + ' · 速度降为零',
        '此时重新判断静摩擦力能否平衡驱动力，决定是否反向运动。',
        tex`t\approx ${val(time)}\,\mathrm s`,
        time,
      ),
    )
  steps.push(...events.sort((a, b) => a.time! - b.time!))
  for (const wire of ropes) {
    const T = last.values['T' + (wire.index + 1)]
    steps.push(
      step(
        '反求绳 ' + (wire.index + 1) + ' 的张力',
        `沿连接处截开，只看 ${wire.a.id} 一侧。按该物体的正方向折算质量和其余力，张力作用在正方向。`,
        tex`T=M a_a-\sum F_\parallel^{\,\prime}\approx ${val(T)}\,\mathrm N`,
        duration,
      ),
    )
  }
  for (const p of model.parts)
    if (!p.free) {
      const final = last.values
      steps.push(
        step(
          p.id + ' · 求运动状态',
          (springs.length
            ? '按每一时刻的形变量更新力，分小步积分。'
            : '在加速度不变的区间分别计算速度和位移。') + `末加速度为 ${fmt(final[key(p, 'a')])} m/s²。`,
          tex`v=${val(final[key(p, 'v')])}\,\mathrm{m/s},\quad s=${val(final[key(p, 's')])}\,\mathrm m`,
          duration,
        ),
      )
    }
  return steps
}

export function solveDynamics(scene: Scene): Solution {
  const model = compile(scene)
  const { frames, stats } = integrate(model),
    first = frames[0],
    last = frames[frames.length - 1]
  const { parts, groups, springs, ropes } = model
  const steps: Step[] = []
  if (parts.length === 1 && groups.length && !springs.length)
    steps.push(...singleRail(model, parts[0], first, last, stats.stopped.get(0)))
  else if (groups.length) steps.push(...coupled(model, first, last, stats))
  for (const p of parts) if (p.free) steps.push(...flight(p, last.t, last, !!scene.ground))
  if (/路程|平均速度|平均速率/.test(scene.question))
    for (const p of parts)
      if (!p.free) {
        const at = (k: string) => last.values[key(p, k)]
        steps.push(
          step(
            p.id + ' · 区分路程和位移',
            `沿轨道分段累加每段位移的绝对值。总位移为 ${fmt(at('s'))} m，路程为 ${fmt(at('distance'))} m。`,
            tex`L=\sum_i|\Delta s_i|,\quad s=\sum_i\Delta s_i`,
            last.t,
          ),
        )
        if (/平均速度|平均速率/.test(scene.question))
          steps.push(
            step(
              '计算平均速度与平均速率',
              `平均速度用位移除以总时间，得 ${fmt(at('avgVelocity'))} m/s。平均速率用路程除以总时间，得 ${fmt(at('avgSpeed'))} m/s。`,
              tex`\bar v=\frac{s}{t},\quad \overline{|v|}=\frac{L}{t}`,
              last.t,
            ),
          )
      }
  for (const p of parts)
    if (p.hasMass) {
      const at = (k: string) => last.values[key(p, k)]
      if (/动量|冲量/.test(scene.question))
        steps.push(
          step(
            p.id + ' · 从速度求动量',
            p.free
              ? '动量与速度同向，各分量等于质量乘对应方向的分速度。'
              : '动量的符号表示沿轨道的方向。动量变化等于合外力的冲量。',
            p.free
              ? tex`(p_x,p_y)=(${val(at('px'))},${val(at('py'))})\,\mathrm{kg\cdot m/s}`
              : tex`p=mv=${val(at('p'))},\quad \Delta p=${val(at('dp'))}\,\mathrm{kg\cdot m/s}`,
            last.t,
          ),
        )
      if (/动能|合力.*功|机械能/.test(scene.question))
        steps.push(
          step(
            p.id + ' · 应用动能定理',
            '合力做的功等于动能的变化量，速度取大小。',
            tex`W_\mathrm{net}=\tfrac12 m(v^2-v_0^2)\approx ${val(at('Wnet'))}\,\mathrm J`,
            last.t,
          ),
        )
      if ((p.free || p.w) && /势能|重力.*功|机械能/.test(scene.question))
        steps.push(
          step(
            p.id + ' · 计算重力势能变化',
            '上升时重力做负功，下降时重力做正功。',
            tex`\Delta U=mg\Delta y=-W_g\approx ${val(at('dU'))}\,\mathrm J`,
            last.t,
          ),
        )
      if (p.limit && /摩擦.*功|损失/.test(scene.question))
        steps.push(
          step(
            p.id + ' · 计算摩擦力做功',
            '把各段滑动路程相加，乘以滑动摩擦力大小，再取负号。',
            tex`W_f=-\mu N\sum_i|\Delta s_i|\approx ${val(at('Wf'))}\,\mathrm J`,
            last.t,
          ),
        )
      if (p.load && !p.prescribed && (p.free || springs.length || parts.length > 1))
        steps.push(
          step(
            p.id + ' · 计算功和功率',
            '恒力做功为力与位移的点积，瞬时功率为力与速度的点积。',
            tex`W_F=${val(at('W'))}\,\mathrm J,\quad P=${val(at('P'))}\,\mathrm W`,
            last.t,
          ),
        )
    }
  if (parts.every((p) => p.hasMass)) {
    const work = parts.reduce((s, p) => s + last.values[key(p, 'W')] + last.values[key(p, 'Wf')], 0)
    steps.push(
      step(
        '用能量检验结果',
        '重力势能、动能和弹性势能的总变化应等于沿轴外力与摩擦力做功之和。',
        tex`\Delta E=W_F+W_f\approx ${val(work)}\,\mathrm J`,
        last.t,
      ),
    )
  }
  const checks = [
    {
      label: '能量收支',
      detail: '逐帧核对能量与非保守力做功，最大归一化残差 ' + stats.energy.toExponential(2) + '。',
    },
  ]
  if (ropes.length)
    checks.push({
      label: '绳长与张力',
      detail: '各绳张力非负，最大绳长偏差 ' + stats.length.toExponential(2) + ' m。',
    })
  if (springs.length)
    checks.push(
      model.independent
        ? { label: '弹簧运动', detail: '各独立自由度在摩擦状态不变的区间使用振动解析解。' }
        : { label: '数值积分', detail: '四阶 Runge–Kutta 法，按最高固有频率上界限制步长。' },
    )
  const readings = metrics(model, last)
  if (scene.targets?.some((k) => k.startsWith('initial.'))) {
    if (parts.length !== 1 || parts[0].free || springs.length || ropes.length)
      throw Error('初态定点读数只适用于单物体直轨。')
    const p = parts[0]
    for (const [k, label, symbol, unit] of [
      ['a', '初加速度', 'a₀', 'm/s²'],
      ['N', '初始支持力', 'N₀', 'N'],
      ['f', '初始摩擦力', 'f₀', 'N'],
      ['F', '初始合力', 'F₀', 'N'],
    ]) {
      if (!scene.targets.includes('initial.' + k)) continue
      if (k !== 'a' && !p.hasMass) throw Error('初始力读数需要质量。')
      const value = k === 'F' ? p.m * first.values.a : first.values[k]
      readings.unshift(metric('initial.' + k, label, symbol, unit, value))
    }
    steps.unshift(
      step(
        '锁定初始时刻',
        '所求初态读数取第 0 帧。后续运动仅用于观察，反向后摩擦力方向可能改变。',
        tex`a(0)=${val(first.values.a)}\,\mathrm{m/s^2}`,
        0,
      ),
    )
  }
  if (
    /重力[^，。、；]{0,10}功率/.test(scene.question) &&
    parts.length === 1 &&
    parts[0].hasMass &&
    (parts[0].free || parts[0].w)
  ) {
    steps.push(
      step(
        '区分重力的瞬时与平均功率',
        '竖直向上为正。瞬时功率用该时刻的竖直速度计算，全程平均功率用重力做功除以历时。',
        tex`P_g=-mgv_y=${val(last.values.Pg)}\,\mathrm W,\quad \bar P_g=\frac{W_g}{t}=${val(last.values.PgAvg)}\,\mathrm W`,
        last.t,
      ),
    )
  }
  return { frames, metrics: readings, steps, checks, notes: model.notes }
}

export const dynamicsExamples: Scene[] = [
  {
    domain: 'dynamics',
    title: '跃过水渠的小球',
    gravity: 10,
    ground: true,
    question:
      '小球从离地面 1.8 m 的平台水平飞出，初速度为 6 m/s。忽略空气阻力，取 g = 10 m/s²。求落地时间、水平射程和落地速率。',
    bodies: [{ id: 'A', kind: 'free', angle: 0, speed: 6, y: 1.8 }],
  },
  {
    domain: 'dynamics',
    title: '斜抛球的最高点',
    gravity: 10,
    ground: true,
    question:
      '从地面以 12 m/s 的初速度斜向上抛出质量为 0.2 kg 的球，仰角为 30°。不计空气阻力，取 g = 10 m/s²。求最高点高度与落地点到抛出点的距离。',
    bodies: [{ id: 'A', kind: 'free', mass: 0.2, angle: 30, speed: 12, y: 0 }],
  },
  {
    domain: 'dynamics',
    title: '货箱与悬挂砝码',
    gravity: 10,
    duration: 1,
    question:
      '水平桌面上质量为 3 kg 的货箱 A 通过轻绳和桌边的理想定滑轮连接 2 kg 砝码 B。A 与桌面的动、静摩擦因数均为 0.2。由静止释放，取 g = 10 m/s²。求 1 s 内货箱的位移和绳张力。',
    bodies: [
      { id: 'A', kind: 'rail', mass: 3, angle: 0, speed: 0, mu: 0.2 },
      { id: 'B', kind: 'rail', mass: 2, angle: -90, speed: 0, x: 4, y: -1 },
    ],
    links: [{ kind: 'rope', a: 'A', b: 'B', x: 4, y: 0 }],
  },
  {
    domain: 'dynamics',
    title: '弹簧牵引的斜面系统',
    gravity: 10,
    duration: 1.4,
    question:
      '30° 斜面上的 2 kg 滑块 A 与 2 kg 悬挂物 B 通过理想定滑轮相连。A 的下端连一根沿斜面固定、原长 2 m 的轻弹簧，劲度系数 4 N/m。动、静摩擦因数均为 0.1。弹簧从原长、系统从静止开始，取 g = 10 m/s²。求 1.4 s 时 A 的速度和绳张力。',
    bodies: [
      { id: 'A', kind: 'rail', mass: 2, angle: 30, speed: 0, mu: 0.1 },
      { id: 'B', kind: 'rail', mass: 2, angle: -90, speed: 0, x: 2 * Math.sqrt(3), y: 0.5 },
    ],
    links: [
      { kind: 'rope', a: 'A', b: 'B', x: 2 * Math.sqrt(3), y: 2 },
      { kind: 'spring', a: 'A', x: -Math.sqrt(3), y: -1, k: 4, extension: 0 },
    ],
  },
  {
    domain: 'dynamics',
    title: '光滑轨道上的双滑块',
    gravity: 10,
    duration: 3,
    question:
      '质量均为 1 kg 的滑块 A、B 用轻弹簧相连，静置在光滑水平轨道上。弹簧原长 2 m，现拉至 3 m，劲度系数 2 N/m。两块同时释放，取 g = 10 m/s²。求 3 s 末两滑块速度和弹性势能。',
    bodies: [
      { id: 'A', kind: 'rail', mass: 1, angle: 0, speed: 0 },
      { id: 'B', kind: 'rail', mass: 1, angle: 0, speed: 0, x: 3 },
    ],
    links: [{ kind: 'spring', a: 'A', b: 'B', k: 2, extension: 1 }],
  },
  {
    domain: 'dynamics',
    title: '冲上坡道后返回',
    gravity: 10,
    duration: 2,
    question:
      '滑块质量为 0.5 kg，以 6 m/s 沿倾角 30° 的斜面向上运动，动、静摩擦因数均为 0.2。取 g = 10 m/s²，求 2 s 末滑块的速度、相对起点的位移及摩擦力做功。',
    bodies: [{ id: 'A', kind: 'rail', mass: 0.5, angle: 30, speed: 6, mu: 0.2 }],
  },
  {
    domain: 'dynamics',
    title: '运输车的牵引功率',
    gravity: 10,
    duration: 4,
    question:
      '一辆 20 kg 的小运输车在水平路面上从静止开始，受到水平牵引力 30 N，阻力按动、静摩擦因数均为 0.05 计算。取 g = 10 m/s²。求前 4 s 的牵引力做功、平均功率和末时刻的瞬时功率。',
    bodies: [{ id: 'A', kind: 'rail', mass: 20, angle: 0, speed: 0, mu: 0.05, force: 30 }],
  },
]
