import type { Frame, Scene, Solution } from './types'
import { checkFields, close, guard, metric, numberOf, positive, step, tex, val } from './modBase'

/** Point particles, horizontal external impulse zero. At the event we expose the right-hand limit. */
export function impact(s: Scene): Solution {
  checkFields(s, ['duration', 'restitution'], ['mass', 'velocity', 'x'], 2)
  const [a, b] = s.bodies as [(typeof s.bodies)[number], (typeof s.bodies)[number]]
  const m = positive(a.mass, a.id + ' 的质量')
  const n = positive(b.mass, b.id + ' 的质量')
  const u = numberOf(a.velocity, a.id + ' 的初速度')
  const w = numberOf(b.velocity, b.id + ' 的初速度')
  const x = numberOf(a.x, a.id + ' 的初位置')
  const y = numberOf(b.x, b.id + ' 的初位置')
  const e = numberOf(s.restitution, '恢复系数 e（完全弹性取 1，粘连取 0）')
  guard(e >= 0 && e <= 1, '普通碰撞的恢复系数应在 0～1 之间。')
  guard(x <= y && u > w, '请依次输入左、右物体，并保证两者相向接近或后者能被追上。')
  const tc = (y - x) / (u - w)
  const xc = x + u * tc
  const duration = s.duration === undefined ? tc * 2 || 1 : positive(s.duration, '观察时长')
  guard(duration >= tc && Number.isFinite(duration), '观察时长不足以发生碰撞，请延长观察时间或检查初始条件。')

  const p = m * u + n * w
  const v1 = (p - n * e * (u - w)) / (m + n)
  const v2 = (p + m * e * (u - w)) / (m + n)
  const before = (m * u ** 2 + n * w ** 2) / 2
  const after = (m * v1 ** 2 + n * v2 ** 2) / 2
  const leftPositive = e === 0 && s.targets?.includes('commonVelocityLeft')
  const loss = ((1 - e ** 2) * m * n * (u - w) ** 2) / (2 * (m + n))
  close(p, m * v1 + n * v2, '动量守恒', Math.abs(m * u) + Math.abs(n * w))
  close(before, after + loss, '动能变化')
  close(v2 - v1, e * (u - w), '恢复系数', Math.abs(u) + Math.abs(w))
  close(y + w * tc, xc, '相遇位置', Math.abs(x) + Math.abs(y) + Math.abs(u * tc))
  const at = (t: number): Frame => {
    const hit = t >= tc
    const v = hit ? v1 : u
    const z = hit ? v2 : w
    return {
      t,
      bodies: [
        { id: a.id, x: hit ? xc + v1 * (t - tc) : x + u * t, y: 0, vx: v, vy: 0, ax: 0, ay: 0, forces: [] },
        { id: b.id, x: hit ? xc + v2 * (t - tc) : y + w * t, y: 0, vx: z, vy: 0, ax: 0, ay: 0, forces: [] },
      ],
      values: { v1: v, v2: z, p: m * v + n * z, E: hit ? after : before, loss: hit ? loss : 0 },
    }
  }
  // Insert the exact instant even for durations not aligned with the uniform sample grid.
  const times = Array.from({ length: 241 }, (_, i) => (i / 240) * duration)
  if (!times.includes(tc)) times.push(tc)
  return {
    frames: times.sort((a, b) => a - b).map(at),
    metrics: [
      metric('v1', a.id + ' 碰后速度', 'v₁', 'm/s', v1),
      metric('v2', b.id + ' 碰后速度', 'v₂', 'm/s', v2),
      ...(e === 0
        ? [
            metric('commonVelocity', '碰后共同速度', 'v', 'm/s', v1),
            metric('commonSpeed', '碰后共同速率', '|v|', 'm/s', Math.abs(v1)),
            ...(leftPositive
              ? [metric('commonVelocityLeft', '碰后共同速度（向左为正）', 'v左', 'm/s', -v1)]
              : []),
          ]
        : []),
      metric('time', '碰撞时刻', 't₀', 's', tc),
      metric('position', '相遇位置', 'x₀', 'm', xc),
      metric('loss', '动能损失', 'ΔE', 'J', loss),
      metric('p', '系统动量', 'p', 'kg·m/s', p),
      metric('E', '碰后总动能', 'Eₖ', 'J', after),
      metric('impulse', a.id + ' 受到的冲量', 'J₁', 'N·s', m * (v1 - u)),
    ],
    steps: [
      step(
        tc === 0 ? '选取碰撞参考点' : '确定相遇时刻',
        tc === 0
          ? '以两物体相碰瞬间为零时刻，向右为正。给定的是碰前速度，画面从碰后开始。'
          : '取向右为正方向。两质点相距 ' + (y - x).toPrecision(4) + ' m，距离以两者的相对速度缩短。',
        tex`t_0=\frac{x_2-x_1}{u_1-u_2}=${val(tc)}\,\mathrm{s}`,
        0,
      ),
      step(
        '列出动量守恒式',
        '沿运动方向没有外力冲量，碰撞前后的总动量相同。',
        tex`m_1v_1+m_2v_2=m_1u_1+m_2u_2=${val(p)}`,
        tc,
      ),
      step(
        '联立恢复系数',
        e === 0 ? '粘连后两物体同速运动。' : '分离速度与接近速度的比值等于恢复系数。',
        tex`\begin{aligned}v_2-v_1&=e(u_1-u_2)\\ (v_1,v_2)&=(${val(v1)},${val(v2)})\,\mathrm{m/s}\end{aligned}`,
        tc,
      ),
      ...(leftPositive
        ? [
            step(
              '按题设换算正方向',
              '画面与前面推导采用向右为正。题设取向左为正，速度读数取相反数。',
              tex`v_{\text{左}}=-v_1=${val(-v1)}\,\mathrm{m/s}`,
              tc,
            ),
          ]
        : []),
      step(
        '核对动能变化',
        e === 1 ? '弹性碰撞中，总动能保持不变。' : '动能的减少量可转化为内能、声能等。',
        tex`\Delta E=E_{\mathrm{i}}-E_{\mathrm{f}}=${val(loss)}\,\mathrm{J}`,
        duration,
      ),
    ],
    checks: [{ label: '碰撞守恒', detail: '相遇位置、动量守恒、恢复系数和动能变化均通过数值复核。' }],
    notes: ['一维质点碰撞，忽略碰撞时间。相遇帧使用碰后速度。碰撞瞬间的力与加速度无法由冲量单独确定。'],
  }
}

const G = 6.6743e-11

export function circular(s: Scene): Solution {
  checkFields(s, ['duration', 'centralMass'], ['mass', 'radius', 'velocity'], 1)
  const body = s.bodies[0]!
  const m = positive(body.mass, '物体质量')
  const r = positive(body.radius, '圆周半径（轨道半径从中心量起）')
  const central = s.centralMass === undefined ? null : positive(s.centralMass, '中心天体质量')
  const v = central ? Math.sqrt((G * central) / r) : positive(body.velocity, '线速度大小')
  if (central && body.velocity !== undefined) {
    const supplied = positive(body.velocity, '线速度大小')
    guard(
      Math.abs(supplied - v) <= v * 1e-6,
      '给定速度与万有引力圆轨道不符。请核对半径、中心质量，或删去速度让模型计算。',
    )
  }
  const omega = v / r
  const period = (2 * Math.PI) / omega
  const duration = s.duration === undefined ? period : positive(s.duration, '观察时长')
  const acc = v * omega
  const F = m * acc
  const E = (m * v ** 2) / 2
  close(acc, omega ** 2 * r, '向心加速度')
  if (central) close(F, (G * m * central) / r ** 2, '万有引力')
  guard(duration <= 10 * period, '为了清晰展示运动，请将观察时长缩短到 10 个周期以内。')
  const count = Math.max(240, Math.round((duration / period) * 120))
  const frames = Array.from({ length: count + 1 }, (_, i): Frame => {
    const t = (i / count) * duration
    // Suppress the residual of sin(k·π) at exact quadrant crossings.
    const snap = (n: number) => (Math.abs(n) < 1e-14 ? 0 : n)
    const c = snap(Math.cos(omega * t))
    const q = snap(Math.sin(omega * t))
    const vx = -v * q,
      vy = v * c,
      ax = -acc * c,
      ay = -acc * q
    close(Math.hypot(r * c, r * q), r, '轨道半径')
    close(vx * ax + vy * ay, 0, '速度与向心加速度的正交性', v * acc)
    return {
      t,
      bodies: [
        {
          id: body.id,
          x: r * c,
          y: r * q,
          vx,
          vy,
          ax,
          ay,
          forces: [{ label: central ? '引力' : '合力', fx: -F * c, fy: -F * q }],
        },
      ],
      values: { v, vx, vy, ax, ay, a: acc, F, E },
    }
  })
  return {
    frames,
    metrics: [
      metric('v', '线速度大小', 'v', 'm/s', v),
      metric('a', '向心加速度', 'aₙ', 'm/s²', acc),
      metric('F', central ? '万有引力' : '向心力', 'F', 'N', F),
      metric('T', '周期', 'T', 's', period),
      metric('omega', '角速度', 'ω', 'rad/s', omega),
      metric('E', '动能', 'Eₖ', 'J', E),
      metric('vx', '末速度水平分量', 'vₓ', 'm/s', frames[count]!.values.vx!),
      metric('vy', '末速度竖直分量', 'vᵧ', 'm/s', frames[count]!.values.vy!),
      metric('ax', '末加速度水平分量', 'aₓ', 'm/s²', frames[count]!.values.ax!),
      metric('ay', '末加速度竖直分量', 'aᵧ', 'm/s²', frames[count]!.values.ay!),
    ],
    steps: [
      ...(central
        ? [
            step(
              '由万有引力求轨道速度',
              '物体绕固定中心天体做圆周运动，引力提供全部向心力。',
              tex`\frac{GMm}{r^2}=\frac{mv^2}{r}\;\Rightarrow\;v=\sqrt{\frac{GM}{r}}=${val(v)}\,\mathrm{m/s}`,
              0,
            ),
          ]
        : []),
      step(
        '从弧长求角速度',
        '匀速圆周运动中，速度大小不变，方向与半径垂直。',
        tex`\omega=\frac{v}{r}=${val(omega)}\,\mathrm{rad/s}`,
        0,
      ),
      step(
        '求向心加速度与合力',
        '加速度始终指向圆心，合力也指向圆心。向心力是沿半径方向的合力。',
        tex`\begin{aligned}a_n&=\frac{v^2}{r}=${val(acc)}\,\mathrm{m/s^2}\\F&=ma_n=${val(F)}\,\mathrm{N}\end{aligned}`,
        Math.min(duration, period / 4),
      ),
      step(
        '计算一周用时',
        '一周弧长等于圆周长，除以线速度大小得到周期。',
        tex`T=\frac{2\pi r}{v}=${val(period)}\,\mathrm{s}`,
        Math.min(duration, period),
      ),
    ],
    checks: [{ label: '圆周运动', detail: '逐帧复核轨道半径及速度与加速度的垂直关系。' }],
    notes: [
      central
        ? '中心天体视为静止的质点，G 取 6.67430 × 10⁻¹¹ N·m²/kg²。'
        : '在运动平面内从正 x 轴开始逆时针运动，仅显示合力。',
    ],
  }
}
