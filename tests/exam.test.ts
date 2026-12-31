import { test } from 'node:test'
import assert from 'node:assert/strict'
import katex from 'katex'
import { interpretOffline, parseOffline } from '../src/core/parse'
import { solve } from '../src/core/solve'
import { prioritized } from '../src/core/targets'
import { oscillation } from '../src/core/exam/oscillation'
import { headOn, heatEnvelope, transfer } from '../src/core/exam/transfer'
import type { ExamReport } from '../src/core/exam/types'
const near = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) <= 1e-8 * Math.max(1, Math.abs(b)), a + ' != ' + b)
const read = (r: ExamReport) => {
  for (const item of [...r.steps, ...r.answers])
    if (item.tex) katex.renderToString(item.tex, { throwOnError: true })
  return Object.fromEntries(r.answers.map((a) => [a.key, a.value!]))
}
const response = (text: string) => {
  const d = interpretOffline(text)
  assert.equal(d.kind, 'derivation')
  assert.deepEqual(d.report.missing, [])
  return read(d.report)
}
const track =
  '质量m=2kg的球水平抛出，沿切线进入光滑圆弧轨道，半径R=200cm，圆心角60°，最低点支持力N=56N，g=10m/s²，忽略空气阻力。求最低点速率、入轨速率、水平距离及竖直距离。'
const conductor =
  '两侧足够长的导轨倾角均为30°，最低点平滑连接。导轨间距L=50cm，上端接电容C=500mF的电容器。金属棒质量m=1kg，两侧动摩擦因数0.2。匀强磁场垂直导轨平面，B=2T，电阻不计。左侧由静止释放，首次过谷底速率2m/s，g=10m/s²。求首次到达时间、电压、电荷量、电场能及全程运动时间。'
test('压力与几何条件反推轨道和平抛初态', () => {
  const r = response(track)
  near(r.bottom, 6)
  near(r.entry, 4)
  near(r.horizontal, 1.4 * Math.sqrt(3))
  near(r.vertical, 1.6)
  const other = response(track.replace('56N', '0.065kN'))
  near(other.bottom, Math.sqrt(45))
  near(other.entry, 5)
})
test('带载有限板 · 先共速和先滑离均用摩擦冲量复核', () => {
  const p = { boardMass: 2, length: 1.5, mu: 0.2 }
  const law = heatEnvelope(p, 10, 6)
  near(law.threshold, 10)
  for (const m of [0.3, 3, 9, 10, 11, 15, 65]) {
    const relativeDecel = 2 * (1 + m / 2)
    const travel = Math.min(18 / relativeDecel, 1.5)
    near(law.at(m), 2 * m * travel)
  }
  const s = transfer({ mass: 2, g: 10, sin: Math.sqrt(0.75), cos: 0.5, radius: 2, normal: 56 }, p)
  near(read(s).criticalMass, 10)
  assert.match(s.answers.find((a) => a.key === 'heatLaw')!.tex!, /cases/)
  near(
    read(
      transfer(
        { mass: 2, g: 10, sin: Math.sqrt(0.75), cos: 0.5, radius: 2, normal: 56 },
        { ...p, blockMass: 1 },
      ),
    ).heat,
    3,
  )
})
test('斜向入轨衔接碰撞，改变质量比及恢复系数', () => {
  const { a, b } = headOn(1, 3, 4, 0, 0.5)
  near(a, -0.5)
  near(b, 1.5)
  assert.throws(() => headOn(1, 3, 4, 0, 1.5), /恢复/)
})
test('电容器的单位与感应电压，电荷随电容改变', () => {
  const r = response(conductor)
  near(r.charge, 1)
  near(r.voltage, 2)
  near(r.capacitorEnergy, 1)
  near(r.firstTime, 3 / (5 - Math.sqrt(3)))
  const other = response(conductor.replace('500mF', '1/4F'))
  near(other.charge, 0.5)
  near(other.firstTime / r.firstTime, 5 / 6)
})
test('非对称斜轨 · 按逐次往返运动独立累计，核对闭合解', () => {
  const l = { sin: 0.6, cos: 0.8, mu: 0.22 },
    r = { sin: 0.8, cos: 0.6, mu: 0.32 }
  for (const B of [0.2, 2, 5]) {
    const eff = 2 + 0.25 * B * B
    let speed = 4,
      time = (speed * eff) / (20 * (l.sin - l.mu * l.cos))
    for (let i = 0; i < 250; i++) {
      const { sin, mu, cos } = i % 2 ? l : r
      const t = (speed * eff) / (20 * (sin + mu * cos))
      const back = Math.sqrt((speed * t * eff) / (20 * (sin - mu * cos)))
      time += t + back
      speed = (20 * (sin - mu * cos) * back) / eff
    }
    near(read(oscillation(2, 10, 4, l, r, { field: B, width: 0.5, capacitance: 1 })).totalTime, time)
  }
})
for (const [name, bad] of [
  ['额外外力', track.replace('求', '施加恒力，求')],
  ['压力过小', track.replace('56N', '25N')],
  ['错单位', track.replace('56N', '56kg')],
  ['质量缺失', track.replace('m=2kg', '')],
  ['未消费长度', track.replace('求', '另高3m，求')],
  ['动摩擦过大', conductor.replace('0.2', '1.2')],
  ['错误的电容单位', conductor.replace('500mF', '500mT')],
  ['额外电源', conductor.replace('求', '另接电源，求')],
  ['多余磁场数值', conductor.replace('求', 'B=5T。求')],
  ['矛盾三角函数', conductor.replace('求', 'sin30°=0.9。求')],
  ['不是首次读数', conductor.replace('首次到达时间', '第二次到达时间')],
])
  test('拒算 · ' + name, () => assert.throws(() => interpretOffline(bad)))
test('未覆盖的分问单列，不丢弃', () => {
  const d = interpretOffline(conductor + '（4）求灯泡亮度。')
  assert.equal(d.kind, 'derivation')
  assert.match(d.report.missing.join(), /灯泡/)
})
test('压力读数必须属于最低点，速率不能代替加速度', () => {
  assert.throws(
    () => interpretOffline(track.replace('最低点支持力', '入轨点支持力').replace('求', '最低点为C。求')),
    /最低点/,
  )
  assert.throws(() => interpretOffline(track.split('求')[0] + '求最低点加速度。'), /所求/)
})
test('不把单边摩擦套用到两边，附加电流需单列', () => {
  assert.throws(() => interpretOffline(conductor.replace('两侧动摩擦', '左侧光滑，右侧动摩擦')), /摩擦因数/)
  const d = interpretOffline(conductor.split('求')[0] + '求首次到达时间和电流。')
  assert.equal(d.kind, 'derivation')
  assert.match(d.report.missing.join(), /电流/)
})
const [initial, instant, missing, avg] = [
  '质量2kg的滑块从倾角30°的斜面底端，以初速度2m/s沿斜面上滑，动摩擦因数0.2，g=10。求刚开始上滑的加速度。',
  '质量1kg的小球从20m高处以10m/s平抛，g=10。求落地前瞬间的速度和重力的瞬时功率。',
  '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。各次碰撞均完全弹性，观察2s，求第一次碰撞时刻。求第三次碰撞后C的速度。',
  '15.（12分）质量1kg的小球从20m高处以10m/s平抛，g=10。（1）求落地前瞬间的速度；（2）求重力的平均功率。',
]
function answer(text: string) {
  const s = parseOffline(text)
  return Object.fromEntries(prioritized(s, solve(s).metrics).map((a) => [a.key, a.value]))
}
test('方向反转后仍以第零帧回答初态问题', () => {
  const r = answer(initial)
  near(r['initial.a'], -5 - Math.sqrt(3))
  assert.equal(r.a, undefined)
  const s = parseOffline(initial)
  near(solve(s).frames.at(-1)!.values.a, -5 + Math.sqrt(3))
})
test('功率与做功分辨，题号与分值不进求解器', () => {
  const r = answer(instant)
  near(r.Pg, 200)
  near(r.v, Math.sqrt(500))
  assert.equal(r.Wg, undefined)
  near(answer(avg).PgAvg, 100)
  near(answer(instant.replace('20m', '5m')).Pg, 100)
})
test('多次求问不截断后续阶段，缺少事件必须拒绝作答', () => {
  assert.throws(() => answer(missing), /impact3/)
  const r = answer(missing.replace('第三次', '第二次'))
  near(r['at.impact1'], 0.5)
  near(r['after.impact2.v3'], 4)
})
