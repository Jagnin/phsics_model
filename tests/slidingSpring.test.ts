import assert from 'node:assert/strict'
import test from 'node:test'
import katex from 'katex'
import {
  solveSlidingSpring,
  parseSlidingSpring,
  type SlidingSpringInput,
} from '../src/core/exam/slidingSpring.ts'
const near = (x: number, y: number, tol = 1e-9) =>
  assert.ok(Math.abs(x - y) <= tol * Math.max(1, Math.abs(y)), `${x} vs ${y}`)
const p: SlidingSpringInput = {
  massA: 1,
  massB: 3,
  massC: 2,
  angle: 37,
  sin: 0.6,
  cos: 0.8,
  gravity: 10,
  mu: 1.5,
  compression: 0.5,
  releaseDistance: 1.5,
}
test('不同质量的粘合与静平衡，平移一周弹簧状态复原', () => {
  const r = solveSlidingSpring(p)
  near(r.k, 12)
  near(r.v1, Math.sqrt(8))
  near(r.loss, 6)
  near(r.trigger, 1.5)
  near(r.v2!, Math.sqrt(12))
  const m = r.motion!
  near(m.acceleration, 0)
  near(m.firstPeak, Math.sqrt(12))
  near(m.omega, Math.sqrt(8))
  near(m.t1!, Math.PI / Math.sqrt(2))
  near(m.Q!, 36 * Math.PI * Math.sqrt(1.5))
  const end = m.at(m.t1!)
  near(end.vA, r.v2!)
  near(end.vB, 0)
  near(end.x, r.trigger)
  near(end.sA, end.sB)
  assert.equal(m.globalPeak, true)
  assert.throws(() => m.at(m.t1! + 0.01), /首次/)
})
test('另一组平衡参数，热量随质量和压缩量缩放，时间随压缩量开方变化', () => {
  for (const [mass, x, g] of [
    [0.25, 0.4, 9.8],
    [4, 0.03, 10],
    [1.1, 2, 3],
  ]) {
    const r = solveSlidingSpring({
      massA: mass,
      massB: 4 * mass,
      massC: mass,
      angle: 30,
      gravity: g,
      mu: Math.sqrt(3) / 2,
      compression: x,
      releaseDistance: 4 * x,
    })
    near(r.v1, Math.sqrt(g * x))
    near(r.v2!, Math.sqrt(5 * g * x) / 2)
    near(r.motion!.firstPeak, Math.sqrt(5 * g * x) / 3)
    near(r.motion!.t1!, 2 * Math.PI * Math.sqrt((8 * x) / (3 * g)))
    near(r.motion!.Q!, (Math.PI * mass * g * x * 2 * Math.sqrt(30)) / 3)
  }
})
// Independently march the two Newton equations by velocity Verlet,
// finding the first sign change of v_B without the harmonic solution.
test('质心减速时与独立牛顿方程步进比较，首个过零点与摩擦热一致', () => {
  for (const mu of [1.53, 1.75, 2, 2.25]) {
    const r = solveSlidingSpring({ ...p, mu }),
      s = r.motion!
    const force = 24 * mu,
      dt = 1e-4
    let x = (force - 18) / 12,
      v = Math.sqrt(((12 + 18 * (x - 0.5) - 6 * (x * x - 0.25)) * 2) / 3),
      w = 0,
      L = 0,
      peak = 0
    for (let i = 1; i <= 60000; i++) {
      const a = 6 - 4 * x,
        b = 6 + 4 * x - force / 3
      L += w * dt + (b * dt * dt) / 2
      x += (v - w) * dt + ((a - b) * dt * dt) / 2
      v += ((a + 6 - 4 * x) * dt) / 2
      const last = w
      w += ((b + 6 + 4 * x - force / 3) * dt) / 2
      peak = Math.max(peak, w)
      if (w < 0) {
        near(s.t1!, dt * (i - 1 + last / (last - w)), 2e-7)
        near(s.Q!, force * L, 2e-7)
        near(s.firstPeak, peak, 2e-7)
        break
      }
    }
    assert.ok(w < 0)
    assert.ok(s.globalPeak)
  }
})
test('触发刚好即刻、质心持续加速、静摩擦过大不启动及不能断言全程峰值', () => {
  const immediate = solveSlidingSpring({ ...p, mu: 1 })
  near(immediate.v2!, immediate.v1)
  assert.ok(immediate.motion!.acceleration > 0)
  assert.equal(immediate.motion!.t1, undefined)
  assert.equal(immediate.motion!.Q, undefined)
  assert.equal(solveSlidingSpring({ ...p, mu: 3 }).motion, undefined)
  assert.equal(solveSlidingSpring({ ...p, mu: 1.7, releaseDistance: 500 }).motion!.globalPeak, false)
})
test('负质量、三角值错误或不能静平衡时拒算', () => {
  for (const bad of [
    { massA: -1 },
    { compression: 0 },
    { angle: 0 },
    { cos: 0.7 },
    { mu: 0.99 },
    { releaseDistance: NaN },
  ]) {
    assert.throws(() => solveSlidingSpring({ ...p, ...bad }))
  }
})
const stem =
  '固定斜面倾角37°，sin37°=0.6，cos37°=0.8。A和B从上到下质量分别为m、3m，二者由轻弹簧连接。静止时压缩量为L。质量为2m的C从A上方3L处静止释放，碰撞A后粘在一起。A和C与斜面无摩擦，B的动摩擦因数为1.5，最大静摩擦力等于滑动摩擦力。'
const asks =
  '（1）求弹簧劲度系数。（2）粘合后共同速率。（3）B启动时A的速度。（4）B最大速度。（5）B首次滑动时间。（6）B首次滑动的摩擦热。'
function report(text: string) {
  const r = parseSlidingSpring(text)!
  assert.ok(r)
  for (const a of [...r.steps, ...r.answers])
    if (a.tex) katex.renderToString(a.tex, { throwOnError: true, strict: 'error' })
  return r
}
test('短文本变更物理参数和所求，输出按指定小问组织，公式可排版', () => {
  for (const coef of ['1.5', '3/2', '1.75']) {
    const r = report(stem.replace('1.5', coef) + asks)
    assert.deepEqual(
      r.answers.map((a) => a.key),
      ['k', 'v1', 'v2', 'v3', 't1', 'Q'],
    )
    assert.deepEqual(r.missing, [])
  }
  const one = report(stem + '求 B 启动时的压缩量。')
  assert.equal(one.answers.length, 1)
  assert.equal(one.answers[0].tex, 'x_c=3L')
})
test('条件冲突时区分仍可求的分问和无法成立的后续过程', () => {
  for (const factor of ['1.1', '3']) {
    const r = report(stem.replace('1.5', factor) + asks)
    assert.ok(r.missing.length)
    assert.ok(r.answers.some((a) => a.key === 'v1'))
    assert.ok(!r.answers.some((a) => a.key === 'Q' || a.key === 'v3'))
  }
})
test('不截获其他题，缺失条件或未知所求时不猜', () => {
  assert.equal(parseSlidingSpring('斜面上压缩弹簧，求势能。'), null)
  for (const t of [
    stem.replace('静止释放', '以初速度释放'),
    stem.replace('无摩擦', '有摩擦'),
    stem.replace('等于', '大于'),
    stem.replace('上到下', '下到上'),
    stem.replace('2m', '2kg'),
    stem.replace('3L', '3m'),
    stem.replace('37°', '53°'),
  ])
    assert.throws(() => parseSlidingSpring(t + asks))
  assert.throws(() => parseSlidingSpring(stem + '求B的最大速度及其路程。'))
})

test('角色分别声明、计时定义和零点缺失', () => {
  const given =
    stem
      .replace('A和B从上到下质量分别为m、3m', 'A在B上方，A质量m，B质量3m')
      .replace('等于滑动摩擦力', '与滑动摩擦力相等') + 'B开始滑动时t=0，再次停止时刻为t₁。'
  const r = report(given + '求从0到t₁的摩擦热。')
  assert.deepEqual(
    r.answers.map((a) => a.key),
    ['Q'],
  )
  assert.throws(() => parseSlidingSpring(stem + '求从0到t₁的摩擦热。'))
  assert.throws(() => parseSlidingSpring(stem.replace('静止时', '某时刻') + asks))
  assert.throws(() => parseSlidingSpring(stem.replace('等于滑动摩擦力', '与滑动摩擦力') + asks))
  assert.throws(() => parseSlidingSpring(stem + '求碰撞后 A 的最大速度。'))
})
