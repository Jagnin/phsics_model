import { test } from 'node:test'
import assert from 'node:assert/strict'
import katex from 'katex'
import { parseSector, sectorSweep } from '../src/core/exam/sector.ts'
const pi = Math.PI
const close = (x: number, y: number, tolerance = 1e-10) =>
  assert.ok(Math.abs(x - y) < tolerance * Math.max(1, Math.abs(y)), `${x} 与 ${y} 不一致`)

test('扇形回穿 · 首次抵达边界的整角与折返点', () => {
  const a = sectorSweep(pi / 2, 1)
  assert.equal(a.events.length, 1)
  close(a.fieldAngle, 1.5 * pi)
  const b = sectorSweep(pi / 2, 1 / 3)
  assert.deepEqual(
    b.events.map((e) => e.kind),
    ['return', 'exit'],
  )
  close(b.events[0].sweep, (4 * pi) / 3)
  close(b.events[1].sweep, (2 * pi) / 3)
  close(b.fieldAngle, 2 * pi)
  const ratio = Math.tan(pi / 16) ** 2
  const c = sectorSweep(pi / 2, ratio)
  assert.equal(c.events.length, 4)
  close(c.fieldAngle, 4 * pi + pi / 2)
})

// Independent trajectory validation. Intersect the unit circle and the base
// ray by bracketing the first sign change in world coordinates.
test('逐段扫角与笛卡尔坐标下的独立碰界搜索一致', () => {
  for (const angle of [0.45, 1.2, pi / 2, 2.25])
    for (const ratio of [0.03, 0.18, 0.71, 1.5, 5]) {
      const a = sectorSweep(angle, ratio)
      const r = Math.tan(angle / 2) * Math.sqrt(ratio)
      let launch = angle
      for (const event of a.events) {
        close(event.start, launch)
        const Cx = Math.cos(launch) + r * Math.sin(launch)
        const Cy = Math.sin(launch) - r * Math.cos(launch)
        const point = (t: number) => [Cx - r * Math.sin(launch - t), Cy + r * Math.cos(launch - t)]
        const inside = (t: number) => {
          const [x, y] = point(t)
          return y > 0 && x * x + y * y > 1
        }
        let hi = 0.002
        while (hi < 2 * pi && inside(hi)) hi += 0.002
        let lo = hi - 0.002
        for (let j = 0; j < 45; j++) {
          const mid = (lo + hi) / 2
          if (inside(mid)) lo = mid
          else hi = mid
        }
        close(event.sweep, hi, 1e-9)
        const [x, y] = point(hi)
        launch = Math.atan2(y, x)
        close(event.end, launch)
      }
      close(launch, 0)
    }
})

test('包络积分 · 独立网格计数复核，含扇形截断和覆盖去重', () => {
  // A point in the exterior is reachable iff a circle of radius r through
  // it has a centre somewhere on the allowed centre arc.
  for (const [angle, ratio] of [
    [pi / 2, 3],
    [0.6, 16],
    [1.2, 0.3],
  ]) {
    const s = sectorSweep(angle, ratio)
    const r = Math.tan(angle / 2) * Math.sqrt(ratio)
    const xmax = Math.hypot(1, r) + r
    const low = [1, -r],
      high = [Math.cos(angle) + r * Math.sin(angle), Math.sin(angle) - r * Math.cos(angle)]
    const step = xmax / 600
    let covered = 0
    for (let i = 0; i < 600; i++)
      for (let j = 0; j < 600; j++) {
        const x = (i + 0.5) * step,
          y = (j + 0.5) * step
        const d = Math.hypot(x, y)
        if (d < 1 || x * Math.sin(angle) < y * Math.cos(angle)) continue
        const dist = ([u, v]: number[]) => (x - u) ** 2 + (y - v) ** 2
        const min = y * high[0] <= x * high[1] ? (d - Math.hypot(1, r)) ** 2 : dist(high)
        if (min <= r * r && Math.max(dist(low), dist(high)) >= r * r) covered++
      }
    close(s.areaRatio, covered * step * step, 0.001)
    close(s.integral, s.areaRatio, 1e-8)
  }
})

const intro =
  '第一象限的内弧和外弧以O为圆心。外弧半径R，C=(0,R)，D=(R,0)。负粒子质量m、电荷−q，由内弧静止出发，经径向电场加速。外弧以外是垂直纸面向里的匀强磁场B。电压U₀下，从C射入磁场后直接到D离开。'
const params = 'm=2kg，q=3C，R=5m，B=4T。'
const queries =
  '(1)求电压大小U₀。(2)电压降至三分之一，求从C出发在磁区内的时间。(3)电压升至初值的三倍，求外弧各点发出的粒子在磁场中覆盖的面积。'
function solve(t: string) {
  const r = parseSector(t)
  assert.ok(r)
  for (const row of [...r.steps, ...r.answers])
    if (row.tex) katex.renderToString(row.tex, { throwOnError: true, strict: 'error' })
  return r
}

test('中文独立变式 · 代入量纲与解析式一致，所有推导均可排版', () => {
  const symbolic = solve(intro + queries)
  assert.ok(symbolic.answers.every((a) => a.value === undefined))
  const r = solve(intro + params + queries)
  assert.deepEqual(r.missing, [])
  assert.deepEqual(
    r.answers.map((a) => a.key),
    ['voltage', 'time', 'area'],
  )
  close(r.answers[0].value!, 300)
  close(r.answers[1].value!, pi / 3)
  close(r.answers[2].value!, (25 * ((19 + 4 * Math.sqrt(3)) * pi + 6 * Math.sqrt(3))) / 12)
  assert.ok(r.answers[2].tex!.includes('19+4\\sqrt{3}'))
})

test('更换端点、旋向、扇形张角与电压比不沿用旧答案', () => {
  const mirrored = intro
    .replace('负粒子', '正粒子')
    .replace('−q', '+q')
    .replace('从C', '从D')
    .replace('到D', '到C')
  const rev = solve(mirrored + params + queries.replace('从C', '从D'))
  close(rev.answers[1].value!, pi / 3)
  const general = intro
    .replace('第一象限', '圆心角60°的扇区')
    .replace('C=(0,R)，D=(R,0)', 'C在上边界，D在下边界')
  const r = solve(general + params + queries.replace('三分之一', 'U₀/8').replace('初值的三倍', '8U₀'))
  close(r.answers[0].value!, 100)
  close(r.answers[1].value!, sectorSweep(pi / 3, 1 / 8).fieldAngle / 6)
  close(r.answers[2].value!, 25 * sectorSweep(pi / 3, 8).areaRatio)
})

test('方向、外力和初值冲突时拒算，超出范围的附加问保留未解', () => {
  assert.equal(parseSector('半径R的圆形磁场，求运动时间。'), null)
  for (const invalid of [
    intro.replace('向里', '向外'),
    intro.replace('−q', '+q'),
    intro.replace('从C', '从D'),
    intro.replace('静止', '带初速'),
    intro + '另有阻力。',
    intro.replace('径向电场', '向外的径向电场'),
    intro + 'B=3m。',
  ]) {
    assert.throws(() => parseSector(invalid + queries))
  }
  for (const ratio of ['−U₀/3', 'kU₀', 'U₀/0'])
    assert.throws(() => parseSector(intro + queries.replace('三分之一', ratio)))
  assert.equal(solve(intro + queries + '(4)求电场内的运动时间。').missing.length, 1)
  for (const [a, k] of [
    [0, 1],
    [pi, 1],
    [pi / 2, 0],
    [pi / 2, -1],
    [pi / 2, 1e-12],
    [NaN, 1],
    [pi / 4, Infinity],
  ])
    assert.throws(() => sectorSweep(a, k))
})
