import type { Body, Force, Frame, Metric, Scene, Solution, State, Step } from './types'
import { checkFields, guard, metric, numberOf, positive, step, tex, val } from './modBase'

const tau = 2 * Math.PI

function environment(s: Scene) {
  checkFields(s, ['gravity', 'duration', 'fields'], ['mass', 'charge', 'speed', 'angle', 'x', 'y'], 1, 8)
  const g = numberOf(s.gravity, '重力加速度 g（忽略重力请填 0）')
  const time = positive(s.duration, '观察时长（s）')
  guard(g >= 0, '重力加速度的大小不能为负。')
  guard(s.fields && s.fields.length >= 1 && s.fields.length <= 2, '请给出匀强电场、匀强磁场或二者的组合。')
  let ex = 0,
    ey = 0,
    bz = 0,
    electric = false,
    magnetic = false
  for (const field of s.fields) {
    if (field.kind === 'electric' && !electric) {
      ex = numberOf(field.ex, '水平电场分量（V/m）')
      ey = numberOf(field.ey, '竖直电场分量（V/m）')
      electric = true
    } else if (field.kind === 'magnetic' && !magnetic) {
      bz = numberOf(field.bz, '垂直磁场分量（T）')
      magnetic = true
    } else throw new Error('场类型无效或重复。请先合并同类匀强场。')
  }
  return { g, time, ex, ey, bz, electric, magnetic }
}
type Environment = ReturnType<typeof environment>

// Snap representable multiples of π/2. A small nonzero angle must stay nonzero.
function trig(z: number) {
  const n = Math.round((2 * z) / Math.PI)
  if (Math.abs(z - n * (Math.PI / 2)) <= 4 * Number.EPSILON * Math.abs(z)) {
    return { sin: [0, 1, 0, -1][((n % 4) + 4) % 4], cos: [1, 0, -1, 0][((n % 4) + 4) % 4] }
  }
  return { sin: Math.sin(z), cos: Math.cos(z) }
}

function particle(b: Body, env: Environment, multi: boolean) {
  const m = positive(b.mass, b.id + ' 的质量（kg）')
  const q = numberOf(b.charge, b.id + ' 的带符号电荷量（C）')
  const v = numberOf(b.speed, b.id + ' 的初速率（m/s）')
  const angle = numberOf(b.angle, b.id + ' 的初速度方向角（°）')
  const x0 = numberOf(b.x ?? 0, '初始横坐标')
  const y0 = numberOf(b.y ?? 0, '初始纵坐标')
  guard(v >= 0 && Math.abs(angle) <= 360, '请用非负初速率和 −360° 到 360° 之间的角度。')
  const { sin, cos } = trig((angle * Math.PI) / 180)
  const u = v * cos,
    w = v * sin
  const fx = q * env.ex,
    fy = q * env.ey,
    qb = q * env.bz
  const omega = qb / m
  const cx = fx / m,
    cy = fy / m - env.g
  const ax0 = cx + omega * w,
    ay0 = cy - omega * u
  const a0 = Math.hypot(ax0, ay0)
  const phase = omega * env.time
  guard([phase, a0, m * v * v, cx, cy, ax0, ay0].every(Number.isFinite), '场强或荷质比超出数值范围。')
  guard(Math.abs(phase) <= 12 * tau, '观察时间内回转超过 12 周，请缩短时长以避免动画采样失真。')
  const circle = omega !== 0 && cx === 0 && cy === 0 && v > 0
  const key = (k: string) => (multi ? b.id + '.' + k : k)
  return { id: b.id, m, v, u, w, x0, y0, fx, fy, qb, omega, cx, cy, ax0, ay0, a0, phase, circle, key }
}
type Particle = ReturnType<typeof particle>

// J(x,y)=(y,-x), R(z)=cos(z)I+sin(z)J. Integrate R once and twice without
// subtracting two velocities of order E/B in the weak-field limit.
function coefficients(z: number) {
  const { sin, cos } = trig(z)
  if (z === 0) return { sin, cos, S: 1, B: 0, C: 0.5, D: 0 }
  const S = sin / z,
    z2 = z * z
  const C = Math.abs(z) < 0.1 ? 0.5 * (Math.sin(z / 2) / (z / 2)) ** 2 : (1 - cos) / z2
  const D = Math.abs(z) < 0.1 ? z * (1 / 6 + z2 * (-1 / 120 + z2 * (1 / 5040 - z2 / 362880))) : (z - sin) / z2
  return { sin, cos, S, B: z * C, C, D }
}

function verify(error: number, scale: number, name: string) {
  guard(
    Number.isFinite(error) && Number.isFinite(scale) && Math.abs(error) <= 1e-8 * scale,
    name + '超出数值误差限。请核对物理量的数量级和单位。',
  )
}

function sample(p: Particle, env: Environment, t: number, values: Record<string, number>): State {
  const { id, m, u, w, x0, y0, cx, cy, fx, fy, qb, ax0, ay0, a0, omega } = p
  const { sin, cos, S, B, C, D } = coefficients(omega * t)
  // v' = c + ωJv, a' = ωJa. Integrate the initial acceleration to get v.
  const ax = cos * ax0 + sin * ay0,
    ay = cos * ay0 - sin * ax0
  const vx = p.circle ? cos * u + sin * w : u + t * (S * ax0 + B * ay0)
  const vy = p.circle ? cos * w - sin * u : w + t * (S * ay0 - B * ax0)
  const dx = !a0 ? t * u : t * (S * u + B * w) + t * t * (C * cx + D * cy)
  const dy = !a0 ? t * w : t * (S * w - B * u) + t * t * (C * cy - D * cx)
  const x = x0 + dx,
    y = y0 + dy
  const v = Math.hypot(vx, vy)
  guard(v <= 0.1 * 299792458, '速率超出经典低速模型的适用范围（上限取光速的 10%）。')
  const bx = qb * vy,
    by = -qb * vx
  const forces: Force[] = []
  if (env.g) forces.push({ label: 'G', fx: 0, fy: -m * env.g })
  if (env.electric) forces.push({ label: '电场力', fx, fy })
  if (env.magnetic) forces.push({ label: '磁场力', fx: bx, fy: by })
  const K = (m * v * v) / 2,
    K0 = (m * p.v * p.v) / 2
  const WE = fx * dx + fy * dy,
    Wg = -m * env.g * dy
  const forceScale = Math.hypot(fx, fy) + m * env.g + Math.abs(qb) * (v + p.v) + m * a0
  verify(Math.hypot(m * ax - fx - bx, m * ay - fy + m * env.g - by), forceScale, '洛伦兹力与加速度')
  verify(bx * vx + by * vy, Math.hypot(bx, by) * v, '磁场力垂直于速度')
  const workScale = K + K0 + Math.abs(fx * dx) + Math.abs(fy * dy) + Math.abs(Wg) + m * (t * a0) ** 2
  verify(K - K0 - WE - Wg, workScale, '动能定理')
  const scale = (p.v + a0 * t) * t
  verify(Math.hypot(x - x0 - dx, y - y0 - dy), scale, '初始坐标与位移的精度')
  const store = (key: string, n: number) => {
    values[p.key(key)] = n === 0 ? 0 : n
  }
  store('x', x)
  store('y', y)
  store('v', v)
  store('vx', vx)
  store('vy', vy)
  store('a', Math.hypot(ax, ay))
  store('K', K)
  store('WE', WE)
  store('Wg', Wg)
  if (p.circle) {
    store('R', p.v / Math.abs(omega))
    store('T', tau / Math.abs(omega))
  }
  return { id, x, y, vx, vy, ax, ay, forces }
}

function explain(p: Particle, env: Environment, end: Frame, metrics: Metric[], steps: Step[]) {
  const prefix = end.bodies.length > 1 ? p.id + ' · ' : ''
  const at = (key: string) => end.values[p.key(key)]
  function add(k: string, label: string, symbol: string, unit: string) {
    metrics.push(metric(p.key(k), prefix + label, symbol, unit, at(k)))
  }
  if (p.circle) {
    add('R', '回转半径', 'R', 'm')
    add('T', '回转周期', 'T', 's')
  }
  add('x', '横坐标', 'x', 'm')
  add('y', '纵坐标', 'y', 'm')
  add('v', '速率', 'v', 'm/s')
  add('vx', '水平速度', 'vₓ', 'm/s')
  add('vy', '竖直速度', 'vᵧ', 'm/s')
  add('a', '加速度大小', 'a', 'm/s²')
  add('K', '动能', 'Eₖ', 'J')
  if (env.electric) add('WE', '电场力做功', 'Wₑ', 'J')
  if (env.g) add('Wg', '重力做功', 'Wɢ', 'J')
  const pair = (x: number, y: number) => '(' + val(x) + ',' + val(y) + ')'
  steps.push(
    step(
      prefix + '分解初速度',
      '以水平向右为 0°，逆时针为正。电荷量带符号，负电荷所受电场力与电场反向。',
      tex`\vec v_0=v_0(\cos\alpha,\sin\alpha)=${pair(p.u, p.w)}\,\mathrm{m/s}`,
      0,
    ),
  )
  if (p.omega === 0) {
    steps.push(
      step(
        prefix + '分别求两轴加速度',
        '磁场力为零，电场力与重力都是恒力，两方向的运动可以独立计算。',
        tex`\vec a=\frac{q\vec E}{m}-(0,g)=${pair(p.cx, p.cy)}\,\mathrm{m/s^2}`,
        0,
      ),
    )
    steps.push(
      step(
        prefix + '沿两轴分别积分',
        '两个方向共用同一段运动时间。将初始坐标和初速度代入，合成末位置。',
        tex`\vec r=\vec r_0+\vec v_0 t+\tfrac12\vec a t^2`,
        env.time / 2,
      ),
    )
  } else {
    const sense = p.omega > 0 ? '顺时针' : '逆时针'
    const mid = Math.min(tau / 4 / Math.abs(p.omega), env.time / 2)
    if (p.circle) {
      steps.push(
        step(
          prefix + '求回转半径和周期',
          '其余力的合力为零。磁场力始终垂直于速度，提供向心力，速率不变。轨迹沿' + sense + '方向弯曲。',
          tex`\begin{aligned} R&=\frac{mv_0}{|qB_z|}=${val(at('R'))}\,\mathrm m\\ T&=\frac{2\pi m}{|qB_z|}=${val(at('T'))}\,\mathrm s \end{aligned}`,
          mid,
        ),
      )
    } else if (!p.a0) {
      steps.push(
        step(
          prefix + '检查受力平衡',
          '初速度使磁场力与其他力平衡，速度保持不变。若初始静止，则始终静止。',
          tex`q(\vec E+\vec v_0\times\vec B)+m\vec g=\vec 0`,
          mid,
        ),
      )
    } else {
      steps.push(
        step(
          prefix + '扣除匀速漂移',
          '电场力和重力产生恒定的加速度分量 c。取能让总力为零的速度作为参考系速度，剩余速度就会沿' +
            sense +
            '方向旋转。',
          tex`\begin{aligned}\omega &=qB_z/m=${val(p.omega)}\,\mathrm{s^{-1}}\\ \vec c&=${pair(p.cx, p.cy)}\,\mathrm{m/s^2}\\\vec v_d&=(c_y,-c_x)/\omega\end{aligned}`,
          0,
        ),
      )
    }
    if (p.a0)
      steps.push(
        step(
          prefix + '把偏转角换成位移',
          (p.circle ? '此时漂移速度为零，角速度参数 ω = qBz/m。' : '在漂移参考系内做圆周运动。') +
            '令 u 为相对初速度，J 将向量顺时针旋转 90°，按角度积分后加回漂移位移。',
          tex`\begin{aligned}\vec u&=\vec v_0-\vec v_d,\quad\theta=\omega t\\\Delta\vec r&=\vec v_dt+\frac{\sin\theta}{\omega}\vec u\\&\quad+\frac{1-\cos\theta}{\omega}J\vec u\end{aligned}`,
          mid,
        ),
      )
  }
  steps.push(
    step(
      prefix + '读出末位置与速度',
      '观察时长为 ' + Number(env.time.toPrecision(6)) + ' s，坐标和速度分量的正负号表示方向。',
      tex`\begin{aligned}\vec r&\approx ${pair(at('x'), at('y'))}\,\mathrm m\\ \vec v&\approx ${pair(at('vx'), at('vy'))}\,\mathrm{m/s}\\|\vec v|&\approx ${val(at('v'))}\,\mathrm{m/s}\end{aligned}`,
      env.time,
    ),
  )
  steps.push(
    step(
      prefix + '用功和动能复核',
      '磁场力不做功。电场力的功由电场与位移的点积决定，重力做功由高度差决定。',
      tex`\Delta E_k=q\vec E\cdot\Delta\vec r-mg\Delta y\approx ${val(at('WE') + at('Wg'))}\,\mathrm J`,
      env.time,
    ),
  )
}

export function solveField(s: Scene): Solution {
  const env = environment(s)
  const particles = s.bodies.map((b) => particle(b, env, s.bodies.length > 1))
  const turns = Math.max(...particles.map((p) => Math.abs(p.phase) / tau))
  const count = Math.max(240, Math.ceil(turns * 80))
  const frames: Frame[] = Array.from({ length: count + 1 }, (_, i) => {
    const t = (i / count) * env.time
    const values: Record<string, number> = {}
    const bodies = particles.map((p) => sample(p, env, t, values))
    return { t, bodies, values }
  })
  const metrics: Metric[] = []
  const steps: Step[] = [
    step(
      '确定坐标与受力',
      '向右为 x 正向，向上为 y 正向，垂直纸面向外为 z 正向。电场在纸面内，磁场沿 z 轴。右手定则给出正电荷所受磁场力的方向。',
      tex`\begin{aligned}ma_x&=qE_x+qB_zv_y\\ma_y&=qE_y-mg-qB_zv_x\end{aligned}`,
      0,
    ),
  ]
  for (const p of particles) explain(p, env, frames[count], metrics, steps)
  return {
    frames,
    metrics,
    steps,
    checks: [
      { label: '洛伦兹力', detail: '逐帧核对重力、电场力与磁场力的矢量和及质量与加速度的乘积。' },
      { label: '功与能量', detail: '逐帧核对磁场力的瞬时功率为零，且电场力与重力的总功等于动能变化。' },
    ],
    notes: [
      '采用经典低速点粒子模型。场在整个空间和观察期间保持均匀恒定，无碰撞、阻力、边界或粒子间相互作用。',
      '以解析式直接计算每帧。初始坐标省略时取原点，未列出的场分量为零。',
    ],
  }
}

export const fieldExamples: Scene[] = [
  {
    domain: 'field',
    title: '带电微粒穿过竖直电场',
    question:
      '质量为 2 g、电荷量为 +1 μC 的理想小球从原点向右以 3 m/s 射入竖直向上的匀强电场，场强 1.2×10⁴ V/m。取 g = 10 m/s²，求 1 s 末的位置和速率。',
    gravity: 10,
    duration: 1,
    fields: [{ kind: 'electric', ex: 0, ey: 12000 }],
    bodies: [{ id: 'A', mass: 0.002, charge: 1e-6, speed: 3, angle: 0 }],
  },
  {
    domain: 'field',
    title: '异号粒子的磁场偏转',
    question:
      '两理想粒子质量均为 2 mg，A、B 的电荷量分别为 +4 μC、−4 μC。它们从 (0, −0.5 m)、(0, 0.5 m) 同时以 4 m/s 向右射入垂直纸面向外的 1 T 匀强磁场。忽略重力及相互作用，求回转半径和 π/4 s 末各自的位置、速度。',
    gravity: 0,
    duration: Math.PI / 4,
    fields: [{ kind: 'magnetic', bz: 1 }],
    bodies: [
      { id: 'A', mass: 2e-6, charge: 4e-6, speed: 4, angle: 0, y: -0.5 },
      { id: 'B', mass: 2e-6, charge: -4e-6, speed: 4, angle: 0, y: 0.5 },
    ],
  },
]
