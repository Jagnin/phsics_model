import test from 'node:test'
import assert from 'node:assert/strict'
import questions from '../bench/exam-inputs.json' with { type: 'json' }
import { interpretOffline } from '../src/core/parse'

function change(id: keyof typeof questions, original: string, replacement: string) {
  const input = questions[id].replace(original, replacement)
  assert.notEqual(questions[id], input)
  const model = interpretOffline(input)
  assert.equal(model.kind, 'derivation')
  return Object.fromEntries(model.report.answers.map((a) => [a.key, a]))
}

test('单条件变化 · 墙间板块的初速加倍，冲量与滑动时间加倍，板长变为四倍', () => {
  const a = change('js', '3m/s', '6m/s')
  assert.equal(a.impulse.value, 8)
  assert.equal(a.totalSlipTime.value, 8)
  assert.ok(Math.abs(a.minLength.value! - 52 / 3) < 1e-9)
})
test('单条件变化 · 斜面起始间距为原来的四分之一，首次碰撞的速度减半', () => {
  const a = change('slope', '1/3m', '1/12m')
  assert.equal(a.impactSpeed.value, 1)
  assert.equal(a.stopTime.value, 0.125)
  assert.equal(a.heat.value, 6.5 / 4)
})
test('单条件变化 · 减小地面摩擦，原先停下的木板能回撞', () => {
  const a = change('yt', '0.4μ', '0.1μ')
  assert.equal(a.returns.value, 1)
  assert.ok(!a.finalGap)
})
test('单条件变化 · 首次过谷速率加倍，电量加倍而电场能变为四倍', () => {
  const a = change('yc', '1m/s', '2m/s')
  assert.equal(a.charge.value, 0.5)
  assert.equal(a.capacitorEnergy.value, 2)
  assert.ok(Math.abs(a.totalTime.value! - 3 * (1 + Math.sqrt(0.2))) < 1e-9)
})
test('单条件变化 · 反向旋转电场，正频率区间内的峰值退到零频', () => {
  const a = change('xc', '顺时针', '逆时针')
  assert.match(a.v.tex!, /m\\omega\+eB/)
  assert.match(a.omegaPeak.tex!, /=0$/)
})
test('单条件变化 · 圆弧压力过小，机械能不足以从入轨点到最低点', () => {
  assert.throws(() => change('sc', '79/3N', '43/3N'), /压力示数不足/)
})
test('单条件变化 · 不得将带初速的粒子视为静止释放', () => {
  assert.throws(() => change('h1', '静止释放', '以速度v释放'), /分区场|初速|静止/)
})
test('单条件变化 · 辐向电场反向而速率比不变，比荷大小保留，电性和电压反号', () => {
  const a = change('h2', '沿半径向外', '沿半径向内')
  assert.equal(a.chargeSign.value, 1)
  assert.match(a.specificCharge.tex!, /\\sqrt\{3\}/)
  assert.match(a.voltage.tex!, /=-/)
})
test('单条件变化 · 入射环质量加倍，动摩擦力不变，正碰传速系数和克服阻力项同时变化', () => {
  const a = change('h3', '质量m的圆环C', '质量2m的圆环C')
  assert.ok(a.speed.tex?.includes(String.raw`\frac{2\cdot 2}{1+2}`))
  assert.ok(a.speed.tex?.includes(String.raw`\frac{k_1}{2}`))
})
const namedArc =
  '质量m=2kg的小球P₄从位置D水平抛出，沿切线从E点进入光滑圆弧轨道，半径R=200cm，圆心角60°，最低点F处的支持力N=56N，g=10m/s²，忽略空气阻力。'
test('任意字母标注的轨道 · 区分切点、底端和指代错误的球', () => {
  const d = interpretOffline(
    namedArc + '求（1）P₄经过E处的速率；（2）位置D与E点的水平距离和竖直距离；（3）P₃经过F处的速率。',
  )
  assert.equal(d.kind, 'derivation')
  const a = Object.fromEntries(d.report.answers.map((v) => [v.key, v.value!]))
  assert.equal(a.entry, 4)
  assert.ok(Math.abs(a.airHorizontal - 0.4 * Math.sqrt(3)) < 1e-10)
  assert.ok(Math.abs(a.airVertical - 0.6) < 1e-10)
  assert.ok(!a.bottom)
  assert.equal(d.report.missing.length, 1)
})
test('圆弧上的水平与竖直跨度不包含空中飞行', () => {
  const d = interpretOffline(namedArc + '求E与F的水平距离及竖直距离。')
  assert.equal(d.kind, 'derivation')
  const a = Object.fromEntries(d.report.answers.map((v) => [v.key, v.value!]))
  assert.ok(Math.abs(a.arcHorizontal - Math.sqrt(3)) < 1e-10)
  assert.ok(Math.abs(a.arcVertical - 1) < 1e-10)
})
test('首次出现在前文时也不能把后续多次过谷速率用作初始条件', () => {
  assert.throws(() => change('yc', '首次过谷底速率', '首次上滑返回后第二次到达最低点的速度'), /首次过谷/)
})
