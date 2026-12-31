import { guard, positive } from '../modBase'
import type { OrbitDiagram } from './types'

type XY = [number, number]
export type Trace = OrbitDiagram['paths'][number]
const tau = 2 * Math.PI
const eps = 1e-8
const unit = (angle: number): XY => [Math.cos(angle), Math.sin(angle)]
const length = ([x, y]: XY) => Math.hypot(x, y)
export function circumference(radius: number) {
  return Array.from({ length: 161 }, (_, i): XY => {
    const [x, y] = unit((tau * i) / 160)
    return [radius * x, radius * y]
  })
}

/** Direction of travel in radians, CCW positive. Geometry is in units of
 * the chosen reference length. The radial electric field need not be uniform:
 * only its geometric support, not its duration, is known. */
export class Orbit {
  readonly trace: Trace
  arcLength = 0
  constructor(
    label: string,
    p: XY,
    public direction: number,
    start: string,
  ) {
    this.trace = { label, points: [p], stops: [{ index: 0, label: start }] }
  }
  get p(): XY {
    return this.trace.points.at(-1)!
  }
  private stop(label: string) {
    const index = this.trace.points.length - 1
    guard(this.p.every(Number.isFinite) && index <= 16000, '轨迹过长或超出数值范围。')
    this.trace.stops.push({ index, label })
  }
  line(distance: number, label: string) {
    const [x, y] = this.p,
      [u, v] = unit(this.direction)
    this.trace.points.push([x + distance * u, y + distance * v])
    this.stop(label)
  }
  // Solve the next intersection of a Larmor circle and the requested
  // interface. A tangent alone never changes regions.
  arc(signedRadius: number, edge: { y: number } | { radius: number }, label: string) {
    const radius = positive(Math.abs(signedRadius), '回旋半径')
    const [x, y] = this.p,
      [u, v] = unit(this.direction)
    const cx = x - signedRadius * v,
      cy = y + signedRadius * u
    const origin = Math.atan2(y - cy, x - cx)
    const orientation = Math.sign(signedRadius)
    let candidates: number[]
    if ('y' in edge) {
      const sin = (edge.y - cy) / radius
      guard(Math.abs(sin) < 1 - 1e-12, '轨迹与磁区边界没有横穿交点。')
      const a = Math.asin(sin)
      candidates = [a, Math.PI - a]
    } else {
      const d = Math.hypot(cx, cy)
      const cos = (d * d + radius * radius - edge.radius ** 2) / (2 * d * radius)
      guard(Math.abs(cos) < 1 - 1e-12, '两个圆没有横穿交点。')
      const a = Math.atan2(-cy, -cx),
        b = Math.acos(cos)
      candidates = [a + b, a - b]
    }
    const turn = Math.min(
      ...candidates
        .map((a) => ((a - origin) * orientation + 2 * tau) % tau)
        .filter((a) => a > eps && a < tau - eps),
    )
    guard(Number.isFinite(turn), '没有可靠的下一过界点。')
    const count = Math.ceil(turn * 24)
    for (let i = 1; i <= count; i++) {
      const [c, s] = unit(origin + (orientation * turn * i) / count)
      this.trace.points.push([cx + radius * c, cy + radius * s])
    }
    this.direction += orientation * turn
    this.arcLength += radius * turn
    this.stop(label)
    return turn
  }
}

/** Parallel layers with opposite normal magnetic fields. Longitudinal
 * distances use one common length unit, time uses this unit divided by v. */
export function stripFlight(e: number, w: number, h: number, r: number, target: number, side = 1) {
  for (const x of [e, w, h, r]) positive(x, '区域宽度与磁半径')
  guard(r > w && Math.abs(side) === 1 && Number.isFinite(target), '粒子必须穿过第一层磁场才能进入第二层。')
  const a = Math.asin(w / r),
    c = Math.cos(a)
  const far = (2 * w * w) / (r * (1 + c)),
    sMax = h / (1 + Math.sin(a))
  const near = far - 2 * c * sMax
  // Each period translates by Δ∈[near,far). The upper bound corresponds to
  // infinite field and is excluded. The lower bound allows tangency.
  const delta = side * target
  const n = delta > 0 ? Math.floor(delta / far + 1e-11) + 1 : 1
  guard(n <= 100000 && delta / n >= near - 1e-10, '在有限的第二磁区内无法按指定方向到达目标。')
  const s = (far - delta / n) / (2 * c)
  guard(s > 1e-8 && s <= sMax + 1e-9, '第二磁区半径不满足过界条件。')
  const turn = Math.PI + 2 * a
  const time = n * (4 * e + 2 * r * a + s * turn)
  const path = new Orbit(target === 0 ? '原点回返' : '最短时间 · ' + n + ' 轮', [0, 0], -Math.PI / 2, '释放')
  const cycles = Math.min(n, 18)
  for (let i = 1; i <= cycles; i++) {
    const prev = path.arcLength
    path.direction = -Math.PI / 2
    path.line(e, '进入第一磁区')
    path.arc(side * r, { y: -e - w }, '进入第二磁区')
    path.arc(-side * s, { y: -e - w }, '返回第一磁区')
    path.arc(side * r, { y: -e }, '回到电场')
    guard(Math.abs(Math.sin(path.direction) - 1) < eps, '回程速度未沿电场法线。')
    path.line(e, '第 ' + i + ' 轮静止')
    guard(
      Math.hypot(path.p[0] - (target * i) / n, path.p[1]) < eps &&
        Math.abs(path.arcLength - prev + 4 * e - time / n) < eps,
      '回代轨迹未通过位移或时间检查。',
    )
  }
  return { a, far, near, n, s, sMax, time, trace: cycles === n ? path.trace : undefined }
}

/** Inner disk, radial annulus, exterior field. β is the central angle of
 * an exterior hop measured about the common origin. The two radial segments
 * have constant polar angle. Enumerate every integer winding and check each
 * candidate by independent forward intersections, including both orientations. */
export function radialReturns(
  theta: number,
  k: number,
  speed: number,
  before: number,
  innerTurn: number,
  outerTurn: number,
) {
  guard(
    theta > 0 && theta < Math.PI && k > 1 && speed > 0 && Number.isFinite(k + speed),
    '请核对圆心角、半径比与速率比。',
  )
  guard(
    [innerTurn, outerTurn].every((d) => Math.abs(d) === 1) &&
      Number.isInteger(before) &&
      before >= 2 &&
      before <= 10,
    '需给出磁场方向和 2 到 10 之间的入射次数。',
  )
  const results: { beta: number; ratio: number; j: number; out: boolean; winding: number; trace: Trace }[] =
    []
  const innerR = Math.tan(theta / 2)
  for (let j = 1; j < before; j++)
    for (const out of [false, true]) {
      const inner = (j + Number(out)) * theta * innerTurn
      for (let winding = -j; winding <= j; winding++) {
        const beta = (inner + winding * tau) / (j * outerTurn)
        if (beta <= eps || beta >= Math.PI - eps || results.some((p) => Math.abs(p.beta - beta) < eps))
          continue
        const outerR = k * Math.tan(beta / 2)
        const ratio = (speed * innerR) / outerR
        const path = new Orbit('外场 ' + Number(ratio.toPrecision(5)) + ' B', [1, 0], Math.PI, '入射点')
        for (let i = 0; i <= j; i++) {
          if (i < j || out) path.arc(innerTurn * innerR, { radius: 1 }, '离开内圆')
          if (i === j) break
          path.line(k - 1, '第 ' + (i + 1) + ' 次进入外场')
          guard(Math.abs(length(path.p) - k) < eps, '未径向进入外场。')
          path.arc(outerTurn * outerR, { radius: k }, '离开外场')
          path.line(k - 1, '返回内圆')
          guard(Math.abs(length(path.p) - 1) < eps, '未径向返回内圆。')
        }
        guard(Math.hypot(path.p[0] - 1, path.p[1]) < eps, '候选磁场未通过过点检查。')
        path.trace.stops.at(-1)!.label = '再次经过入射点'
        results.push({ beta, ratio, j, out, winding, trace: path.trace })
      }
    }
  return results.sort((a, b) => a.beta - b.beta)
}
