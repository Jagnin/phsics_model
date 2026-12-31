import { guard, positive, numberOf, val, tex } from '../modBase'
import type { ExamReport } from './types'

/** Normal coordinate x points into the stack. Positive tangential direction
 * is its left normal, B>0 points out of the page. Values are SI or consistently
 * non-dimensionalized. Electric and magnetic bands may be concatenated. */
export type Band = { width: number; electric: number } | { width: number; magnetic: [number, number] }
interface State {
  normal: number
  tangent: number
}
export interface Passage extends State {
  width: number
  time?: number
  turn: boolean
  slopeZero: boolean
  speed: number
  flux: number
}
function checkedBand(b: Band) {
  guard(
    b && typeof b === 'object' && !Array.isArray(b) && Object.keys(b).length === 2,
    '每层需要宽度和一种场。',
  )
  positive(b.width, '层宽')
  if ('electric' in b) numberOf(b.electric, '纵向电场')
  else
    guard(
      Array.isArray(b.magnetic) && b.magnetic.length === 2 && b.magnetic.every(Number.isFinite),
      '请给出磁场两端的有符号磁感应强度。',
    )
}
const eps = 1e-11
function positiveRoot(x: number, scale: number) {
  guard(Number.isFinite(x) && Number.isFinite(scale) && x >= -eps * scale, '回代后的速度平方为负或量级过大。')
  return Math.abs(x) <= eps * scale ? 0 : Math.sqrt(x)
}

/** Integrate dv_t/dx = -(q/m) B(x) before solving for time. A sign change
 * of B splits the interval into monotone pieces. A valid endpoint alone
 * is insufficient if a trajectory already turned earlier in that interval. */
export function advance(b: Band, k: number, incoming: State): Passage {
  checkedBand(b)
  const { normal: u, tangent: v } = incoming,
    w = b.width
  guard(
    Number.isFinite(k) && k !== 0 && Number.isFinite(u) && u >= 0 && Number.isFinite(v),
    '请核对非零比荷和入射速度。',
  )
  const speed = Math.hypot(u, v)
  if ('electric' in b) {
    const a = k * b.electric
    guard(u > 0 || a > 0, '沿边界方向没有进入下一电场的速度或加速度。')
    const width = a < 0 ? Math.min(w, (-u * u) / (2 * a)) : w
    const normal = positiveRoot(u * u + 2 * a * width, u * u + Math.abs(2 * a * width))
    const time = (2 * width) / (u + normal)
    guard(Number.isFinite(time) && time > 0, '电场通过时间超出可计算范围。')
    return {
      width,
      time,
      normal,
      tangent: v,
      turn: normal === 0,
      slopeZero: false,
      speed: Math.hypot(normal, v),
      flux: 0,
    }
  }
  guard(u > 0 && Number.isFinite(speed), '入射法向速率必须为正。')
  const [start, end] = b.magnetic
  const slope = (end - start) / w
  const flux = (x: number) => x * (start + 0.5 * slope * x)
  const tangent = (x: number) => v - k * flux(x)
  let width = w,
    left = 0,
    turn = false
  const zero = -start / slope
  for (const right of zero > 0 && zero < w ? [zero, w] : [w]) {
    const t = tangent(right)
    guard(Number.isFinite(t), '磁通积分超出数值范围。')
    if (Math.abs(t) >= speed * (1 - eps)) {
      turn = true
      width = right
      if (Math.abs(t) > speed * (1 + eps)) {
        let hi = right
        for (let j = 0; j < 64; j++) {
          const mid = (left + hi) / 2
          if (Math.abs(tangent(mid)) > speed) hi = mid
          else left = mid
        }
        width = (left + hi) / 2
      }
      break
    }
    left = right
  }
  const vt = tangent(width)
  const normal = turn ? 0 : positiveRoot((speed - vt) * (speed + vt), speed ** 2)
  guard(Math.abs(Math.hypot(normal, vt) - speed) < 1e-8 * speed, '磁场不做功检查未通过。')
  const time =
    slope !== 0
      ? undefined
      : start === 0
        ? width / u
        : Math.abs(Math.atan2(vt, normal) - Math.atan2(v, u)) / Math.abs(k * start)
  const slopeZero = turn && Math.abs(start + slope * width) <= eps * Math.max(Math.abs(start), Math.abs(end))
  return { width, time, normal, tangent: vt, turn, slopeZero, speed, flux: flux(width) }
}

export function traceStack(layers: Band[], k: number, speed: number, angle: number) {
  guard(Array.isArray(layers) && layers.length > 0 && layers.length <= 64, '请给出 1 至 64 个有序场区。')
  guard(
    Number.isFinite(angle) && Math.abs(angle) < Math.PI / 2 && Number.isFinite(speed) && speed >= 0,
    '请检查入射角与速率。',
  )
  layers.forEach(checkedBand)
  let state: State = { normal: speed * Math.cos(angle), tangent: speed * Math.sin(angle) }
  const result: Passage[] = []
  for (const b of layers) {
    const next = advance(b, k, state)
    result.push(next)
    if (next.turn) break
    state = next
  }
  return result
}

/** Invert two independent grazing constraints with no initial transverse
 * velocity. Prefix integrals include every earlier layer, in order. */
export function grazingLayers(bands: Band[], calibration: number, limit: number, sign: number) {
  guard(
    Number.isInteger(calibration) &&
      Number.isInteger(limit) &&
      calibration >= 0 &&
      limit > calibration &&
      limit < bands.length &&
      Math.abs(sign) === 1,
    '请核对两处不同的临界边界。',
  )
  const sums = (through: number) => {
    let work = 0,
      flux = 0
    for (const b of bands.slice(0, through + 1)) {
      checkedBand(b)
      if ('electric' in b) work += b.width * b.electric
      else flux += (b.width * (b.magnetic[0] + b.magnetic[1])) / 2
    }
    return { work, flux }
  }
  const a = sums(calibration),
    b = sums(limit)
  const k = (2 * a.work) / a.flux ** 2
  guard(k * sign > 0 && Number.isFinite(k), '首个临界边界给不出物理可行的比荷。')
  const max = Math.sqrt((k * b.flux) ** 2 - 2 * k * b.work)
  positive(max, '临界发射速度')
  const check = (through: number, speed: number) => {
    const steps = traceStack(bands.slice(0, through + 1), k, speed, 0)
    const last = steps.at(-1)!
    guard(
      steps.length === through + 1 &&
        last.turn &&
        !last.slopeZero &&
        Math.abs(last.width - bands[through].width) < 1e-8 * last.width,
      '粒子在目标之前已折返，或尚未相切。',
    )
    return steps
  }
  check(calibration, 0)
  return { k, max, steps: check(limit, max) }
}

/** Quantile of a uniform distribution of signed angles. Crossing requires
 * |sin φ - kBd/v| ≤ 1 throughout the slab. */
export function invertTransmission(lo: number, hi: number, p: number, productSign: number) {
  guard(
    lo < hi && lo > -Math.PI / 2 && hi < Math.PI / 2 && p > 0 && p < 1 && Math.abs(productSign) === 1,
    '透射比例和入射角范围不成立。',
  )
  const angle = productSign > 0 ? hi - p * (hi - lo) : lo + p * (hi - lo)
  const field = 1 + productSign * Math.sin(angle)
  const marginal = advance({ width: 1, magnetic: [field, field] }, productSign, {
    normal: Math.cos(angle),
    tangent: Math.sin(angle),
  })
  guard(marginal.turn && Math.abs(marginal.width - 1) < 1e-8, '透射临界角未能回代。')
  return { angle, field }
}

export function fieldPathReport(obj: unknown): ExamReport {
  guard(!!obj && typeof obj === 'object' && !Array.isArray(obj), '需要分层场模型。')
  const m = obj as Record<string, unknown>
  guard(
    m.domain === 'fieldPath' &&
      Object.keys(m).every((k) => ['domain', 'chargeMass', 'speed', 'angle', 'layers'].includes(k)),
    '存在未建模的附加条件。',
  )
  const k = numberOf(m.chargeMass as number, '带符号电荷质量比（C/kg）')
  const angle = numberOf(m.angle as number, '有向入射角（度）')
  const speed = numberOf(m.speed as number, '初始速率（m/s）')
  const bands = m.layers as Band[]
  const steps = traceStack(bands, k, speed, (angle * Math.PI) / 180)
  const last = steps.at(-1)!
  const distance = steps.reduce((x, s) => x + s.width, 0)
  const both = steps.every((s) => s.time !== undefined)
  const status = last.slopeZero
    ? '渐近接近边界，不能按有限时间穿过'
    : last.turn
      ? '首次法向速率降至零'
      : '穿过全部场区'
  guard(Number.isFinite(distance) && distance > 0, '轴向长度超出计算范围。')
  return {
    title: '带电粒子逐层过界',
    conditions: [
      '以入射法线为 +x，左侧为 +y，磁场垂直纸面向外取正。电场沿 x 轴，磁场按层内两端读数作线性插值。',
      '有符号比荷 ' +
        val(k) +
        ' C/kg，入射速率 ' +
        val(speed) +
        ' m/s，入射角 ' +
        val(angle) +
        '°。忽略重力和其他作用。',
      status + '。',
    ],
    answers: [
      { key: 'distance', label: '沿法线前进距离', unit: 'm', value: distance },
      { key: 'exit', label: '末速率', value: last.speed, unit: 'm/s' },
      ...(last.speed
        ? [
            {
              key: 'direction',
              label: '末速度与 +x 夹角',
              value: (Math.atan2(last.tangent, last.normal) * 180) / Math.PI,
              unit: '°',
            },
          ]
        : []),
      ...(both
        ? [{ key: 'time', label: '本次前进时间', unit: 's', value: steps.reduce((t, p) => t + p.time!, 0) }]
        : []),
    ],
    steps: steps.map((p, i) => ({
      title: '第 ' + (i + 1) + ' 层 · ' + ('electric' in bands[i] ? '电场做功' : '磁场偏转'),
      detail:
        '沿轴前进 ' +
        val(p.width) +
        ' m，末速度分量为 (' +
        val(p.normal) +
        ', ' +
        val(p.tangent) +
        ') m/s。' +
        (p.turn ? status + '。' : ''),
      tex:
        'electric' in bands[i]
          ? tex`v_x'^2=v_x^2+2(q/m)E\Delta x,\quad v_y'=v_y`
          : tex`v_y'=v_y-\frac qm\int B\,dx,\qquad v'=v`,
    })),
    checks: [
      '对每层检查法向速度平方。磁场过零时分别核查两侧，避免漏掉内部折返点。',
      ...(both ? [] : ['含变磁场的层只解出位置和速度，未求运动时间。']),
    ],
    missing: [],
  }
}
