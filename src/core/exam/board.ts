import { close, guard, numberOf, positive, tex, val } from '../modBase.ts'
import type { Answer, ExamReport, Working } from './types'

interface Contact {
  boardMass: number
  blockMass: number
  mu: number
  g: number
}
interface Orientation {
  angle?: number
  sin?: number
  cos?: number
}
interface Initial {
  blockSpeed: number
  boardSpeed?: number
}
export interface SlideBoardInput extends Contact, Initial, Orientation {
  /** Remaining length measured along the direction of relative travel, m. */
  length: number
}
export interface WallBoardInput extends Contact, Initial {
  restitution?: number
}
export interface SlopeBoardInput extends Contact, Orientation {
  angle: number
  distance: number
  restitution?: number
  /** Length of the original board if supplied. */
  length?: number
  /** Optional replacement of the original board by a massless board. */
  lightLength?: number
}
function contact(p: Contact, orientation: Orientation = {}) {
  const M = positive(p.boardMass, '板的质量'),
    m = positive(p.blockMass, '块的质量')
  const g = positive(p.g, '重力加速度'),
    mu = numberOf(p.mu, '板块间动摩擦因数')
  guard(mu >= 0, '板块间动摩擦因数不能为负。')
  const angle = numberOf(orientation.angle ?? 0, '斜面倾角')
  guard(angle >= 0 && angle < 90, '倾角应在 0° 至 90° 之间，不含 90°。')
  const theta = (angle * Math.PI) / 180
  const sin =
    orientation.sin ?? (orientation.cos === undefined ? Math.sin(theta) : Math.sqrt(1 - orientation.cos ** 2))
  const cos =
    orientation.cos ?? (orientation.sin === undefined ? Math.cos(theta) : Math.sqrt(1 - orientation.sin ** 2))
  guard(
    typeof sin === 'number' &&
      typeof cos === 'number' &&
      sin >= 0 &&
      sin < 1 &&
      cos > 0 &&
      cos <= 1 &&
      Math.abs(sin - Math.sin(theta)) < 0.006 &&
      Math.abs(cos - Math.cos(theta)) < 0.006 &&
      Math.abs(sin * sin + cos * cos - 1) < 0.002 &&
      (angle !== 0 || (sin === 0 && cos === 1)),
    '倾角与正弦、余弦不一致，请核对题给近似值。',
  )
  const f = mu * m * g * cos,
    k = mu * g * cos * (1 + m / M),
    a = g * sin
  guard(Number.isFinite(f + k + a + M + m), '板块参数过大，请核对量纲。')
  const conditions = [`板 M = ${val(M)} kg，块 m = ${val(m)} kg`, `μ = ${val(mu)}，g = ${val(g)} m/s²`]
  if (angle) conditions.push(`θ = ${angle}°，sin θ = ${val(sin)}，cos θ = ${val(cos)}`)
  return { M, m, g, mu, sin, cos, a, f, k, conditions }
}
type Model = ReturnType<typeof contact>
function start(p: Initial) {
  const u = numberOf(p.blockSpeed, '块的初速度'),
    U = numberOf(p.boardSpeed ?? 0, '板的初速度')
  return { u, U }
}
function restitution(e = 1) {
  guard(Number.isFinite(e) && e >= 0 && e <= 1, '恢复系数须在 0 与 1 之间。')
  return e
}
function result(key: string, label: string, value: number, unit: string): Answer {
  guard(Number.isFinite(value), label + '超出计算范围，请核对输入值。')
  return { key, label, value: Object.is(value, -0) ? 0 : value, unit }
}
// Work in a frame accelerating at g sin θ. Only the relative mode is
// dissipative. This is shared by finite boards, rebounds and the slope.
function sliding(c: Model, u: number, U: number) {
  const { M, m, f, a, k } = c
  const d = u - U,
    speed = Math.abs(d),
    direction = Math.sign(d)
  const relativeAcceleration = -direction * k
  const ab = a - (direction * f) / m,
    aB = a + (direction * f) / M
  const syncTime = speed === 0 ? 0 : k ? speed / k : Infinity
  const syncDistance = speed === 0 ? 0 : 0.5 * speed * syncTime
  function after(t: number) {
    guard(Number.isFinite(t) && t >= 0 && t <= syncTime * (1 + 1e-12), '相对滑动时段不合法，请核对共速条件。')
    const slipDistance = t * (speed - 0.5 * k * t)
    const finalBlockSpeed = u + ab * t,
      finalBoardSpeed = U + aB * t
    const dx = t * (u + 0.5 * ab * t),
      dX = t * (U + 0.5 * aB * t),
      heat = f * slipDistance
    const K = (v: number, V: number) => 0.5 * (m * v * v + M * V * V)
    const P = m * u + M * U + (M + m) * a * t,
      W = a * (m * dx + M * dX)
    close(
      m * finalBlockSpeed + M * finalBoardSpeed,
      P,
      '板块总动量与重力冲量',
      m * Math.abs(u) + M * Math.abs(U) + (M + m) * a * t,
    )
    close(
      K(u, U) + W,
      K(finalBlockSpeed, finalBoardSpeed) + heat,
      '板块能量收支',
      K(u, U) + Math.abs(W) + heat,
    )
    close(dx - dX, direction * slipDistance, '相对滑动距离', Math.abs(dx) + Math.abs(dX) + slipDistance)
    return { slipDistance, slipTime: t, heat, finalBlockSpeed, finalBoardSpeed }
  }
  return { d, speed, relativeAcceleration, ab, aB, syncTime, syncDistance, after }
}

/** Slide until the block reaches the edge or the two velocities match.
 * Positive points downhill (to the right for a horizontal board). */
export function slideBoard(p: SlideBoardInput) {
  const c = contact(p, p),
    { u, U } = start(p),
    L = positive(p.length, '沿相对滑动方向的可用板长')
  const s = sliding(c, u, U),
    { a, f, k, conditions } = c
  const exit = L < s.syncDistance * (1 - 8 * Number.EPSILON)
  const speedLeft = exit ? Math.sqrt(Math.max(0, s.speed ** 2 - 2 * k * L)) : 0
  // Rationalized small root avoids cancellation for long stopping distances.
  const t = exit ? (2 * L) / (s.speed + speedLeft) : s.syncTime
  const end = s.after(t)
  close(end.slipDistance, Math.min(L, s.syncDistance), '板端或共速事件')
  const relativeAcceleration = s.relativeAcceleration || 0
  const steps: Working[] = [
    {
      title: '比较块和板的速度',
      detail: `以${a ? '沿斜面向下' : '向右'}为正，块相对板的初速度为 ${val(s.d)} m/s。双方受到的沿面重力加速度相同。`,
      tex: tex`u=v_0-V_0,\quad f=\mu mg\cos\theta=${val(f)}\,\mathrm{N}`,
    },
    {
      title: exit ? '先到板端' : '先达到共速',
      detail: !s.speed
        ? '初始已共速，之后无相对滑动。'
        : !k
          ? '没有摩擦，块以恒定的相对速度通过可用板长。'
          : exit
            ? '到达板端时相对速度仍不为零。'
            : '可用板长足够，块与板共速后不再生热。',
      tex:
        s.speed && k
          ? tex`k=\mu g\cos\theta(1+m/M),\quad s=\min\!\left(L,\frac{u^2}{2k}\right)=${val(end.slipDistance)}\,\mathrm{m}`
          : tex`s=|u|t=${val(end.slipDistance)}\,\mathrm{m}`,
    },
    {
      title: '用相对平均速率求滑动时间',
      detail: '相对加速度在相滑过程中保持不变，取起始和末尾相对速率的平均值。',
      tex: s.speed ? tex`t=\frac{2s}{|u|+\sqrt{u^2-2ks}}=${val(t)}\,\mathrm{s}` : tex`t=0`,
    },
    {
      title: '按相对滑动距离计算热量',
      detail: '摩擦生热取决于两接触面相互滑过的长度。',
      tex: tex`Q=f s=${val(end.heat)}\,\mathrm{J}`,
    },
  ]
  const report: ExamReport = {
    title: '有限板上的相对滑动',
    conditions: [
      ...conditions,
      '板底光滑，沿相对滑动方向剩余 ' + val(L) + ' m',
      `块和板的初速度分别为 ${val(u)}、${val(U)} m/s`,
    ],
    steps,
    answers: [
      result('relativeAcceleration', '初始相对加速度', relativeAcceleration, 'm/s²'),
      result('slipDistance', '相对滑动距离', end.slipDistance, 'm'),
      result('slipTime', '滑动时间', t, 's'),
      result('heat', '摩擦生热', end.heat, 'J'),
    ],
    missing: [],
    checks: ['已核对两物体的位移差、总动量变化与能量收支。'],
  }
  return {
    ...report,
    ...end,
    relativeAcceleration,
    exit,
    syncDistance: Number.isFinite(s.syncDistance) ? s.syncDistance : undefined,
  }
}

/** Both walls are fixed. Before every strike there must be enough room
 * for relative slip to cease. A positive common speed ratio implies a
 * return to the same wall, not an alternating sequence. */
export function wallBoard(p: WallBoardInput) {
  const c = contact(p),
    { u, U } = start(p),
    e = restitution(p.restitution)
  const { M, m, f, k, conditions } = c
  guard(f > 0 && k > 0, '墙间运动需要正的板块摩擦，才能在反弹后重新共速。')
  guard(u > 0 && u >= U && U >= 0, '从左端起滑时，两者应向右或静止，块的初速应为正且不小于板速。')
  const initial = sliding(c, u, U)
  const first = initial.after(initial.syncTime)
  const commonSpeed = (m * u + M * U) / (m + M)
  close(first.finalBoardSpeed, commonSpeed, '首碰前共速')
  const impulse = M * (1 + e) * commonSpeed
  const ratio = e === 0 ? 0 : (m - e * M) / (m + M),
    r = Math.abs(ratio)
  guard(r < 1 && 1 - r > 1e-12, '两物体质量比过于悬殊，反弹级数超出可靠精度。')
  guard(ratio <= e + 1e-12, '板会在板块重新共速前再次碰到同一墙壁，与每次撞前共速的条件矛盾。')
  const slide = sliding(c, commonSpeed, -e * commonSpeed)
  const next = e === 0 ? undefined : slide.after(slide.syncTime)
  if (next) close(next.finalBoardSpeed, ratio * commonSpeed, '反弹后共速', commonSpeed)
  const t1 = next?.slipTime ?? commonSpeed / (f / m)
  const s1 = next?.slipDistance ?? 0.5 * commonSpeed * t1
  const minLength = first.slipDistance + (ratio > 0 ? s1 / (1 - r * r) : s1)
  const totalSlipTime = first.slipTime + t1 / (1 - r)
  const heat = f * (first.slipDistance + s1 / (1 - r * r))
  const wallLoss = (0.5 * M * (1 - e * e) * commonSpeed ** 2) / (1 - r * r)
  close(heat + wallLoss, 0.5 * (m * u * u + M * U * U), '多次反弹总能量')
  close(M * (-e * commonSpeed - commonSpeed), -impulse, '墙对板的首次冲量')
  const steps: Working[] = [
    {
      title: '先求第一次共速',
      detail: `向右为正。共速前两物体的总动量不变，初次相滑 ${val(first.slipTime)} s，块向右滑过板面 ${val(first.slipDistance)} m。`,
      tex: tex`v_c=\frac{mv_0+MV_0}{m+M}=${val(commonSpeed)}\,\mathrm{m/s},\quad k=\mu g(1+m/M),\quad t_0=\frac{v_0-V_0}{k}`,
    },
    {
      title: '板的速度在撞墙时突变',
      detail: '碰撞极短，块仍保持原速度。墙对板的首次冲量向左，下式取大小。',
      tex: tex`I=M|{-e v_c}-v_c|=${val(impulse)}\,\mathrm{N\cdot s}`,
    },
    {
      title: e === 0 ? '板抵墙后保持静止' : '求后续共速的递推关系',
      detail:
        e === 0
          ? '板不反弹，墙抵住板。块单独受到滑动摩擦减速直至静止。'
          : ratio < 0
            ? '每次反弹后重新共速时，方向与上次相反。板在两墙间往复。'
            : ratio > 0
              ? '板先向左减速，再向右加速。重新共速后回到同一面墙。'
              : '反弹后再次共速时两者同时静止。',
      tex:
        e === 0
          ? tex`t_1=\frac{v_c}{\mu g},\quad s_1=\frac{v_c^2}{2\mu g}`
          : tex`q=\frac{m-eM}{m+M}=${val(ratio)},\quad v_{n+1}=qv_n,\quad t_1=\frac{(1+e)v_c}{k}`,
    },
    {
      title: '找到块离左端最远的位置',
      detail:
        ratio < 0
          ? '反弹后相滑方向交替，距离逐次缩小。第一次反弹后重新共速时离左端最远。'
          : ratio > 0
            ? '每次滑动都向右，相邻滑距之比为速度比的平方，取累计距离的极限。'
            : '块一直相对板向右运动，停下时离左端最远。',
      tex: tex`s_0=\frac{(v_0-V_0)^2}{2k},\quad s_1=${e === 0 ? 'v_c' : '(1+e)v_c'}t_1/2,\quad L_{\min}=s_0+${ratio > 0 ? '\\frac{s_1}{1-q^2}' : 's_1'}=${val(minLength)}\,\mathrm{m}`,
    },
    {
      title: '只累加相对滑动的时间',
      detail: '板块共速前往墙壁的时间不计入。墙距未给定，无法据此确定总历时。',
      tex: r
        ? tex`t=t_0+\frac{t_1}{1-|q|}=${val(totalSlipTime)}\,\mathrm{s}`
        : tex`t=t_0+t_1=${val(totalSlipTime)}\,\mathrm{s}`,
    },
  ]
  const report: ExamReport = {
    title: '板块与固定墙的连续碰撞',
    conditions: [
      ...conditions,
      `块在板的左端，初速 ${val(u)} m/s，板初速 ${val(U)} m/s`,
      `地面光滑，墙面恢复系数 e = ${val(e)}，每次碰墙前板块已共速`,
    ],
    steps,
    answers: [
      result('impulse', '首次墙对板冲量大小', impulse, 'N·s'),
      result('minLength', '最小板长', minLength, 'm'),
      result('totalSlipTime', '累计相对滑动时间', totalSlipTime, 's'),
    ],
    missing: [],
    checks: [
      '已核对碰撞前后的动量及墙冲量。',
      `初动能分为摩擦热 ${val(heat)} J 和墙碰损失 ${val(wallLoss)} J。`,
    ],
  }
  return { ...report, impulse, minLength, totalSlipTime, commonSpeed, ratio, heat, wallLoss }
}

/** Board and load released together on an incline. A positive coordinate
 * points downhill. Once the velocities match both accelerate at g sin θ. */
export function slopeBoard(p: SlopeBoardInput) {
  const c = contact(p, p),
    { M, m, f, g, a, k, conditions } = c
  guard(a > 0, '从静止下滑需要正的斜面倾角。')
  const distance = positive(p.distance, '板前端至挡板的初距'),
    e = restitution(p.restitution)
  const impactSpeed = Math.sqrt(2 * a * distance)
  const s = sliding(c, impactSpeed, -e * impactSpeed)
  const freeStop = (e * impactSpeed) / s.aB
  const joined = s.syncTime < freeStop
  const phase = s.after(Math.min(freeStop, s.syncTime))
  const stopTime = phase.slipTime + (joined ? Math.max(0, -phase.finalBoardSpeed / a) : 0)
  if (p.length !== undefined)
    guard(
      positive(p.length, '原木板长度') >= phase.slipDistance * (1 - 1e-12),
      '原板长度不足，板停下前块已经滑离，需补充离板后的接触条件。',
    )
  const { heat, slipDistance } = phase
  const vBoard = phase.finalBoardSpeed + a * (stopTime - phase.slipTime)
  close(vBoard, 0, '木板停止条件', impactSpeed)
  const vBlock = phase.finalBlockSpeed + a * (stopTime - phase.slipTime)
  const dBoard =
    -e * impactSpeed * phase.slipTime +
    0.5 * s.aB * phase.slipTime ** 2 +
    phase.finalBoardSpeed * (stopTime - phase.slipTime) +
    0.5 * a * (stopTime - phase.slipTime) ** 2
  const dBlock = dBoard + slipDistance
  const loss = 0.5 * M * (1 - e * e) * impactSpeed ** 2
  close(
    (M + m) * a * distance + a * (M * dBoard + m * dBlock),
    loss + heat + 0.5 * m * vBlock ** 2,
    '挡板碰撞和上滑能量收支',
    (M + m) * a * distance + Math.abs(a * (M * dBoard + m * dBlock)),
  )
  const steps: Working[] = [
    {
      title: '先求共同下滑的速度',
      detail: '以沿斜面向下为正。两者从静止一起运动，板块之间无需摩擦力。',
      tex: tex`a=g\sin\theta=${val(a)}\,\mathrm{m/s^2},\quad v=\sqrt{2as}=${val(impactSpeed)}\,\mathrm{m/s}`,
    },
    {
      title: '板反弹，块仍向下运动',
      detail: `碰后板速度为 ${val(-e * impactSpeed)} m/s，块速度为 ${val(impactSpeed)} m/s。摩擦力对板沿斜面向下，对块沿斜面向上。`,
      tex: tex`f=\mu m g\cos\theta,\quad a_A=g\sin\theta+f/M=${val(s.aB)},\quad a_B=g\sin\theta-f/m=${val(s.ab)}`,
    },
    {
      title: joined ? '先共速，再一起上滑至静止' : '求板第一次停下的时间',
      detail: joined
        ? `相滑 ${val(phase.slipTime)} s 后两者共同上滑，之后只受沿面重力分量作用。`
        : '板的速度先达到零，计算这一段的滑动时间。',
      tex: joined
        ? tex`t_c=\frac{(1+e)v}{a_A-a_B},\quad t=t_c-\frac{v_A(t_c)}{g\sin\theta}=${val(stopTime)}\,\mathrm{s}`
        : tex`t=\frac{ev}{a_A}=${val(stopTime)}\,\mathrm{s}`,
    },
    {
      title: '用板块的相对位移求热量',
      detail: `块沿板面相对下滑 ${val(slipDistance)} m。只计发生相对滑动的时段 tₛ = ${val(phase.slipTime)} s。`,
      tex: tex`s_r=(1+e)vt_s-\frac{a_A-a_B}{2}t_s^2,\quad Q=f s_r=${val(heat)}\,\mathrm{J}`,
    },
  ]
  const answers = [
    result('impactSpeed', '首次碰挡板前的速率', impactSpeed, 'm/s'),
    result('stopTime', '板首次碰后至停止的时间', stopTime, 's'),
    result('heat', '这段时间的摩擦热', heat, 'J'),
  ]
  let maxHeight: number | undefined
  const missing: string[] = []
  if (p.lightLength !== undefined) {
    const L = positive(p.lightLength, '轻质板长度')
    const square = impactSpeed ** 2 + 2 * s.ab * L
    conditions.push(`换板时采用质量可忽略的轻板，板长 ${val(L)} m`)
    steps.push({
      title: '另算轻板上的下滑',
      detail: '在轻板质量趋于零的模型中，板抵住挡板，块在板上滑过全长。沿斜面用动能定理求块撞挡板前的速度。',
      tex: tex`v_B^2=v^2+2gL(\sin\theta-\mu\cos\theta)=${val(square)}\,\mathrm{m^2/s^2}`,
    })
    if (square <= 0)
      missing.push('按当前长度和摩擦因数，块会在到达挡板前或恰到挡板时停止，不能按碰撞后反弹计算高度。')
    else {
      maxHeight = (e ** 2 * square) / (2 * g)
      close(
        0.5 * m * impactSpeed ** 2 + m * a * L,
        f * L + 0.5 * m * (1 - e ** 2) * square + m * g * maxHeight,
        '轻板上的能量转化',
      )
      steps.push({
        title: '由反弹动能求上升高度',
        detail: '块反向后带动轻板沿光滑斜面上滑，忽略轻板获得的动能。高度以挡板处为零点。',
        tex: tex`mgH=\tfrac12 m e^2 v_B^2,\quad H=${val(maxHeight)}\,\mathrm{m}`,
      })
      answers.push(result('maxHeight', '换轻板后的最大竖直升高', maxHeight, 'm'))
    }
  }
  const report: ExamReport = {
    title: '斜面上的板块与固定挡板',
    conditions: [
      ...conditions,
      `光滑斜面，同时静止释放，板端距挡板 ${val(distance)} m，恢复系数 e = ${val(e)}`,
    ],
    answers,
    steps,
    missing,
    checks: [
      '已核对重力冲量与动量变化、板刚停下时的速度及能量收支。',
      `原板保持接触所需长度至少为 ${val(slipDistance)} m。`,
    ],
  }
  return { ...report, impactSpeed, stopTime, heat, slipDistance, relativeAcceleration: -k || 0, maxHeight }
}
