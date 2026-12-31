import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBoard } from '../src/core/exam/parseBoard'

const wall =
  '光滑水平地面上有一块木板，木板质量为2000g，左端放一质量为1千克的滑块。动摩擦因数为0.1，取g=10N/kg。左右两侧各有固定墙，木板最初静靠左墙。滑块初速度10.8km/h，方向向右。每次碰墙前两者已共速。物块始终留在板上，不碰墙。板与墙完全弹性碰撞。'
const incline =
  '物块B质量1kg，木板A质量3kg，物块位于木板上端。倾角为30度的光滑斜面下端设固定挡板，木板前端距挡板40cm，木板与物块共同从静止释放，物块和木板均与挡板完全弹性碰撞，动摩擦因数0.2，g=10m/s²，物块不会滑离木板。'
const wallQuery = '求板长至少为多少、第一次撞墙时木板所受冲量大小、相对滑动总时间。'
const slopeQuery =
  '求：（1）木板第一次碰挡板时的速度；（2）木板撞挡板后经过多久速度减为零？这一过程中摩擦生热多少？（3）若改用长为100cm的轻板，物块反弹后最大高度是多少？'

function results(input: string, answers: Record<string, number>) {
  const report = parseBoard(input)!
  assert.deepEqual(
    report.answers.map((a) => a.key),
    Object.keys(answers),
  )
  for (const a of report.answers) assert.ok(Math.abs(a.value! - answers[a.key]) < 1e-8, a.key + '=' + a.value)
  assert.deepEqual(report.missing, [])
  assert.ok(report.steps.length && report.checks.length)
}
test('墙间板块 · 改写、单位与乱序读数', () =>
  results(wall + wallQuery, { minLength: 13 / 3, impulse: 4, totalSlipTime: 4 }))
test('墙间板块 · 改速度、恢复系数和问法，未问的值不列入答案', () =>
  results(
    wall.replace('10.8km/h', '6m/s').replace('完全弹性碰撞', '碰撞，恢复系数为0.5') +
      '（一）首次碰墙时墙对木板的冲量大小？',
    { impulse: 6 },
  ))
test('斜面两阶段与另换轻板 · 角度三角函数和长度单位', () => {
  const f = Math.sqrt(3),
    stop = 2 / (5 + f / 3),
    heat = f * (4 * stop - 0.5 * ((4 * f) / 3) * stop ** 2)
  results(incline + slopeQuery, { impactSpeed: 2, stopTime: stop, heat, maxHeight: 0.7 - f / 10 })
})
test('斜面 · 题号、分数和给定三角近似值', () => {
  const text =
    incline
      .replace('1kg', '2kg')
      .replace('3kg', '4kg')
      .replace('30度', '37°')
      .replace('40cm', '1/3m')
      .replace('0.2', '0.5') + 'sin37°=0.6，cos37°=0.8。'
  results('8.（19分）' + text + slopeQuery.replace('100cm', '2m'), {
    impactSpeed: 2,
    stopTime: 0.25,
    heat: 6.5,
    maxHeight: 0.6,
  })
})
test('轻板上先停，保留原板小问并说明最后一问不可用', () => {
  const r = parseBoard(incline.replace('0.2', '1.2') + slopeQuery)!
  assert.equal(r.missing.length, 1)
  assert.equal(r.answers.length, 3)
})
test('未支持的小问保留明确提示', () => {
  const r = parseBoard(wall + wallQuery + '求木板从起点到右墙的总时间。')!
  assert.equal(r.missing.length, 1)
  assert.ok(r.missing[0].includes('总时间'))
})
for (const [label, from, to] of [
  ['额外恒力', '滑块初速度', '滑块受恒力作用，初速度'],
  ['未同速', '已共速', '尚未达到共速'],
  ['动摩擦缺失', '动摩擦因数为0.1，', ''],
  ['量纲', '2000g', '2000m/s'],
  ['物块撞墙', '不碰墙', '会碰墙'],
  ['墙会运动', '固定墙', '不固定墙'],
  ['给板初速度', '滑块初速度', '木板初速度'],
  ['左端缺失', '左端', '中心'],
  ['初速方向', '向右', '向左'],
  ['碰撞性质', '完全弹性碰撞', '碰撞'],
])
  test('拒算 · ' + label, () => assert.throws(() => parseBoard(wall.replace(from, to) + wallQuery)))
for (const [label, from, to] of [
  ['挡板在上端', '斜面下端', '斜面上端'],
  ['轻板长度未给', '长为100cm的', ''],
  ['上端起点未给', '木板上端', '木板中间'],
  ['斜面不光滑', '光滑', '粗糙'],
  ['未知是否离板', '物块不会滑离木板', ''],
  ['三角近似不符', '30度', '30度，sin30°=0.8，cos30°=0.6'],
])
  test('斜面拒算 · ' + label, () => assert.throws(() => parseBoard((incline + slopeQuery).replace(from, to))))
test('不截获其他模型', () => assert.equal(parseBoard('滑块沿粗糙木板爬升至停止，求路程。'), null))
