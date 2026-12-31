import assert from 'node:assert/strict'
import test from 'node:test'
import katex from 'katex'
import { solveSpringChain, parseSpringChain, brakingFriction } from '../src/core/exam/springChain.ts'
const p = {
  massA: 1,
  massB: 2,
  massC: 2,
  g: 10,
  k: 100,
  height: 1,
  initialSpeed: Math.sqrt(61),
  dragC: 5,
  maxStaticB: 30,
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-10)
test('不同质量正碰后从停止距离反求线性摩擦力', () => {
  const r = solveSpringChain(p)
  near(r.incoming, 6)
  near(r.outgoing, 2)
  near(r.speed, 8)
  near(r.compression, 0.5)
  near(r.friction(0), 54)
  near(r.friction(0.2), 34)
  near(r.friction(0.5), 4)
  assert.throws(() => r.friction(0.51), /行程/)
})
test('等质量碰后交换速度，减速终点允许摩擦恰好降至零', () => {
  const r = solveSpringChain({ ...p, massC: 1, initialSpeed: Math.sqrt(90) })
  near(r.incoming, Math.sqrt(60))
  near(r.speed, r.incoming)
  near(r.outgoing, 0)
  near(r.friction(0.5), 0)
  near(r.friction(0.25), 25)
})
test('拒绝未撞到、静摩擦不足、需负摩擦、单位及定义域错误', () => {
  assert.throws(() => solveSpringChain({ ...p, initialSpeed: 5 }), /初速度/)
  assert.throws(() => solveSpringChain({ ...p, maxStaticB: 19 }), /静摩擦/)
  assert.throws(() => solveSpringChain({ ...p, initialSpeed: 7 }), /负摩擦/)
  assert.throws(() => brakingFriction(1, 10, 0, 6, 1), /劲度系数/)
  assert.throws(() => solveSpringChain({ ...p, height: Infinity }), /高度/)
})
const short =
  '轻弹簧劲度系数k，原长静止，A、B质量分别为m、M。C质量2m，从A下方H处以v₀竖直上抛，C与A弹性正碰。C滑动摩擦力为0.5mg，B最大静摩擦力3Mg。A匀减速，B刚要滑动时A停下。求A碰后速度、压缩量和摩擦力F(x)。'
test('短文本按角色绑定质量与力系数，改变质量相应改变上抛和正碰的系数', () => {
  for (const t of [
    short,
    short.replace('2m', 'm').replace('0.5mg', 'k₁mg').replace('3Mg', 'k₂Mg'),
    short.replace('2m', '3/2m'),
  ]) {
    const r = parseSpringChain(t)!
    assert.deepEqual(
      r.answers.map((a) => a.key),
      ['speed', 'compression', 'friction'],
    )
    for (const a of [...r.answers, ...r.steps])
      if (a.tex) katex.renderToString(a.tex, { strict: 'error', throwOnError: true })
  }
  const r = parseSpringChain(short)!
  assert.match(r.answers[0].tex!, /frac\{0.5\}\{2\}/)
  assert.match(r.answers[1].tex!, /1\+3/)
  assert.match(parseSpringChain(short.replace('2m', 'm'))!.answers[0].tex!, /v_A=\\sqrt/)
})
test('不截获普通题，拒绝错量纲或未给定各阶段条件', () => {
  assert.equal(parseSpringChain('求水平弹簧的伸长量'), null)
  for (const t of [
    short.replace('0.5mg', '0.5kg'),
    short.replace('3Mg', '0.4Mg'),
    short.replace('弹性', '非弹性'),
    short.replace('匀减速', '减速'),
    short.replace('v₀', 'v'),
    short.replace('原长', '压缩'),
  ])
    assert.throws(() => parseSpringChain(t))
})

test('独立声明或成组声明质量，允许同一小句中省略已知碰撞主体', () => {
  const branched = short.replace('C与A弹性', '与A弹性')
  const expected = parseSpringChain(short)
  for (const masses of [
    '质量为m的A与质量为M的B',
    'A质量m，B质量M',
    'A和B质量为m和M',
    'm_A=m，m_B=M',
    'B、A的质量分别为M、m',
  ]) {
    const parsed = parseSpringChain(branched.replace('A、B质量分别为m、M', masses))
    assert.deepEqual(parsed, expected)
  }
})
test('不推断互相矛盾的角色、初始状态或不同所求', () => {
  for (const t of [
    short.replace('m、M', 'M、m'),
    short.replace('静止', '不静止'),
    short.replace('A下方', 'A上方'),
    short.replace('原长', '非原长'),
    short.replace('C与A', 'C与B'),
    short.replace('A碰后速度', 'C碰后速度'),
    short.replace('A碰后速度', 'A碰后加速度'),
    short.replace('摩擦力F(x)', 'B的摩擦力F(x)'),
    short.replace('C质量2m', 'C质量2m，m_C=m'),
    short.replace('A、B质量分别为m、M', 'A质量m，B质量m'),
  ])
    assert.throws(() => parseSpringChain(t))
})
