import { strict as assert } from 'node:assert'
import test from 'node:test'
import katex from 'katex'
import { solveInverse } from '../src/core/inverse'
import { solve } from '../src/core/solve'
import type { Body, Scene } from '../src/core/types'

type Input = [number?, number?, number?, number?, number?]
function problem(
  [speed, acceleration, duration, finalSpeed, displacement]: Input,
  props: Partial<Body> = {},
): Scene {
  return {
    domain: 'dynamics',
    title: '运动反求',
    question: '求未知运动量',
    duration,
    finalSpeed,
    displacement,
    bodies: [{ id: 'A', kind: 'rail', angle: 0, speed, acceleration, ...props }],
  }
}
const X = undefined
// The same trajectory u=2, a=3, t=4 gives v=14 and s=32.
// Nine triples include a terminal observation, one triple is forward-only.
const combinations: Input[] = [
  [2, 3, X, 14],
  [2, 3, X, X, 32],
  [2, X, 4, 14],
  [2, X, 4, X, 32],
  [2, X, X, 14, 32],
  [X, 3, 4, 14],
  [X, 3, 4, X, 32],
  [X, X, 4, 14, 32],
]
for (const input of combinations)
  test('已知三量反求并逐帧回代 ' + JSON.stringify(input), () => {
    const s = problem(input),
      before = JSON.stringify(s),
      r = solveInverse(s)
    assert.equal(JSON.stringify(s), before)
    for (const f of r.frames) {
      assert.ok(Math.abs(f.values.v - 2 - 3 * f.t) < 1e-9)
      assert.ok(Math.abs(f.values.s - 2 * f.t - 1.5 * f.t * f.t) < 1e-9)
      if (input[0] === X) assert.equal(f.values.v0, 2)
    }
    for (const part of r.steps)
      if (part.formula) katex.renderToString(part.formula, { strict: 'error', throwOnError: true })
    if (input[0] === X) assert.equal(r.metrics.find((m) => m.key === 'v0')!.value, 2)
    if (input[2] === X) assert.equal(r.metrics.find((m) => m.key === 't')!.value, 4)
  })
test('已知末速度、加速度和位移时，若曾两次经过同一点则拒绝两正根', () => {
  assert.throws(() => solveInverse(problem([X, 3, X, 14, 32])), /两个正时间/)
})
test('已知末速度 0、加速度 −2 和位移 16，求刹车时间与初速度', () => {
  const r = solve(JSON.parse(JSON.stringify({ ...problem([X, -2, X, 0, 16]), targets: ['v0', 't'] })))
  assert.equal(r.frames.at(-1)!.t, 4)
  assert.equal(r.frames[0].values.v, 8)
})
test('恰好到达折返点的重根是唯一解', () => {
  const r = solveInverse(problem([8, -2, X, X, 16]))
  assert.equal(r.frames.at(-1)!.t, 4)
})
test('向左匀速和带负号的末速度', () => {
  const r = solveInverse(problem([-2, 0, X, -2, -6]))
  assert.equal(r.frames.at(-1)!.t, 3)
})
test('额外给出的同向与反向条件均须回代', () => {
  const r = solveInverse(problem([2, 3, 4, 14, 32]))
  assert.ok(Math.abs(r.frames.at(-1)!.values.s - 32) < 1e-9)
  assert.throws(() => solveInverse(problem([2, 3, 4, 14, -32])), /矛盾/)
})
const invalid: [Input, RegExp][] = [
  [[2, -2, X, X, 0.75], /两个正时间/],
  [[2, -2, X, X, 3], /无法到达/],
  [[2, 1, X, 1], /正的时间/],
  [[2, 0, X, 2], /条件不足/],
  [[0, 0, X, X, 1], /矛盾/],
  [[-2, X, X, 2, 0], /条件不足/],
  [[X, X, X, 2, 1], /条件不足/],
  [[2, 3, X, 14, 31], /矛盾/],
]
for (const [input, pattern] of invalid)
  test('拒绝不充分或矛盾反求 ' + JSON.stringify(input), () => {
    assert.throws(() => solveInverse(problem(input)), pattern)
  })
test('不把有摩擦、斜面、连接或外力混入水平运动反求', () => {
  for (const extra of [{ mu: 0.2 }, { angle: 30 }, { force: 0 }])
    assert.throws(() => solveInverse(problem([2, 3, X, 14], extra)), /仅支持/)
  assert.throws(
    () =>
      solveInverse({ ...problem([2, 3, X, 14]), links: [{ kind: 'spring', a: 'A', k: 1, extension: 0 }] }),
    /仅支持/,
  )
})
