import assert from 'node:assert/strict'
import test from 'node:test'
import katex from 'katex'
import { wallReturn, wallReturnFactors, parseWallReturn } from '../src/core/exam/wallReturn.ts'

const near = (x: number, y: number) =>
  assert.ok(Math.abs(x - y) <= 1e-10 * Math.max(Math.abs(y), 1), `${x} vs ${y}`)
const task = (
  ratio = 'M=1.5m',
  mu = '0.4μ',
) => `木板质量为m，物块质量为M，M>m。板块间摩擦系数μ，一起向右，板以 v₀ 弹性碰撞固定墙。
地面光滑时求物块不滑落所需的最小右端间距。地面粗糙且木板足够长时，地面的动摩擦系数为${mu}，${ratio}。
板会再次撞墙吗？计算再撞时的速度或最终距离。`
test('单墙，板由左滑转为右滑，达到共速后停在墙前', () => {
  const p = wallReturnFactors(1.5, 0.4)
  near(p.clearance, 4 / 5)
  near(p.x1, 1 / 5)
  near(p.x2, 1 / 25)
  near(p.x3, 1 / 20)
  near(p.finalGap, 11 / 100)
  assert.equal(p.returns, false)
  assert.equal(p.held, false)
  const r = parseWallReturn(task())!
  assert.match(r.answers[0].tex!, /2m v_0\^2/)
  assert.equal(r.answers.find((a) => a.key === 'returns')!.value, 0)
  assert.match(r.answers.find((a) => a.key === 'finalGap')!.tex!, /frac\{11\}\{100\}/)
})
test('地面光滑时以首碰后的质心速度返回墙边', () => {
  const p = wallReturnFactors(3, 0)
  near(p.returnSpeed, 0.5)
  near(p.clearance, 0.5)
  assert.equal(p.returns, true)
  assert.equal(p.early, false)
})
test('共速前撞墙，用板的制动和返回动能比复核速度', () => {
  const p = wallReturnFactors(10, 1 / 2)
  assert.equal(p.returns, true)
  assert.equal(p.early, true)
  near(p.returnSpeed, Math.sqrt(9 / 31))
  assert.ok(p.u - p.t2 > p.returnSpeed)
  near(p.x3, 0)
  const r = parseWallReturn(task('M=10m', 'μ/2'))!
  assert.match(r.answers.find((a) => a.key === 'returnSpeed')!.tex!, /sqrt\{\\frac\{9\}\{31\}\}/)
})
test('弱地面摩擦时先共速后回撞，核对两段位移和动能损失', () => {
  // R=2, β=1/3. The board moves left by 1/6, then right by 1/18
  // at acceleration 1. At v=1/3 the remaining gap is 1/9.
  const p = wallReturnFactors(2, 1 / 3)
  near(p.returnSpeed, Math.sqrt(1 / 27))
  near(p.x3, 1 / 9)
  assert.equal(p.returns, true)
  assert.equal(p.early, false)
})
test('地面静摩擦与上表面滑动摩擦平衡时，板停下后不再移动', () => {
  for (const beta of [2 / 3, 0.8, 1]) {
    const p = wallReturnFactors(2, beta)
    assert.equal(p.held, true)
    near(p.finalGap, 0.5 / (2 + 3 * beta))
    near(p.x2, 0)
    near(p.x3, 0)
  }
})
test('由两段动能推出临界地面摩擦，静止触墙不产生二次冲量', () => {
  // R=2. At the threshold the rightward travel before and after
  // synchronization exactly compensates for the entire leftward travel.
  function gap(b: number) {
    const tTurn = 1 / (2 + 3 * b)
    const tDrive = (1 - tTurn) / (3 - 3 * b)
    const v = (2 - 3 * b) * tDrive
    return tTurn / 2 - (v * tDrive) / 2 - (v * v) / (2 * b)
  }
  let lo = 0.2,
    hi = 0.6
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2
    if (gap(mid) > 0) hi = mid
    else lo = mid
  }
  assert.equal(wallReturnFactors(2, lo - 1e-6).returns, true)
  assert.equal(wallReturnFactors(2, lo).returns, false)
  assert.equal(wallReturnFactors(2, lo).finalGap, 0)
  assert.ok(wallReturnFactors(2, lo + 1e-6).finalGap > 0)
})
test('相同质量比与摩擦比支持多种分数写法，改变比值后结论也变化', () => {
  const base = parseWallReturn(task())!
  for (const ratio of ['M=3m/2', 'M=3/2 m', 'M：m=3：2', 'M/m=1.5'])
    for (const coeff of ['2μ/5', '2/5 μ', 'μ₂=0.4μ', 'μ 的 2/5 倍', '0.4倍μ'])
      assert.deepEqual(parseWallReturn(task(ratio, coeff)), base)
  assert.equal(parseWallReturn(task('M/m=2', 'μ/3'))!.answers.find((a) => a.key === 'returns')!.value, 1)
})
test('条件缺失、动摩擦比矛盾或有其他相互作用时拒绝套用', () => {
  assert.equal(parseWallReturn('求光滑斜面上木板的加速度'), null)
  for (const t of [
    task(''),
    task('M=0.5m'),
    task('M=2m', '1.1μ'),
    task('M=2m', ''),
    task('M=2m', 'μ 的几倍'),
    task('M=2m,M=3m'),
    task().replace('弹性碰撞', '非弹性碰撞'),
    task().replace('一起向右', '向右'),
    task().replace('足够长', '仅长1米'),
    task().replace('足够长', '不足够长'),
    task().replace('v₀', '2v₀'),
    task() + '另有弹簧作用。',
    task() + '再求运动时间。',
  ])
    assert.throws(() => parseWallReturn(t))
})
test('单墙各分支的推导与符号值均能排版', () => {
  for (const [R, b] of [
    [2, 0.8],
    [10, 0.5],
    [2, 1 / 3],
    [1.5, 0.4],
    [2, 0.4],
  ]) {
    const r = wallReturn(R, b)
    for (const row of [...r.answers, ...r.steps])
      if (row.tex) katex.renderToString(row.tex, { throwOnError: true, strict: 'error' })
  }
})
