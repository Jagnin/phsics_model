import test from 'node:test'
import assert from 'node:assert/strict'
import { parseOffline } from '../src/core/parse'
import { solve } from '../src/core/solve'
import { prioritized } from '../src/core/targets'

const [fixed, moving, elastic] = [
  '空间中，实心球A质量1kg，半径0.14m，质心(-0.5,0,0)m，静止；实心球B质量3kg，半径0.14m，质心(0.5,0,0)m，静止。绳路：A质心→固定轮(0,2,0)m[半径0.5m，轴向(0,0,1)，反绕]→B质心，初始刚好绷紧。g=10，观察0.5s，求包角、绳路长度、绳张力和各球Y速度。',
  '空间中，实心球A质量6kg，半径0.14m，质心(0,0,0)m，静止；实心球B质量1kg，半径0.14m，质心(1.5,0,0)m，静止。绳路：固定点(-0.5,2,0)m→A滑轮(0,0,0)m[半径0.5m，轴向(0,0,1)，正绕]→固定轮(1,2,0)m[半径0.5m，轴向(0,0,1)，反绕]→B质心，绳长(6+π)m。g=10，观察0.5s，求总包角、绳张力和各球Y位移。',
  '空间中，实心球A质量1kg，半径0.14m，质心(-0.3,-1.5,0)m，初速度(0,-1,0)m/s，无自转。弹性绳路：A质心→固定轮(0,1,0)m[半径0.3m，轴向(0,0,1)，反绕]→固定点(0.3,-1.5,0)m，原长(5.25+0.3π)m，劲度系数100N/m。g=0，观察0.75s，求首次绷紧时刻、首次卸载时刻、末速度、伸长量和绳的弹性势能。',
]
function check(q: string, expected: Record<string, number>) {
  const s = parseOffline(q)
  assert.equal(s.domain, 'spatial')
  const result = solve(s)
  const readings = prioritized(s, result.metrics)
  assert.deepEqual(
    readings.map((r) => r.key),
    Object.keys(expected),
  )
  for (const x of readings) assert.ok(Math.abs(x.value - expected[x.key]) < 1e-6, x.key + '=' + x.value)
  return s
}
test('文字绳路 · 只有明确初始刚好绷紧时才据几何确定全长', () => {
  const s = check(fixed, { wrap1: Math.PI, path1: 4 + Math.PI / 2, tension1: 15, vy: 2.5, vy2: -2.5 })
  assert.equal(s.ropes![0].length, 4 + Math.PI / 2)
})
test('文字绳路 · 半径与轮心单位可分别换算，精确圆弧长度保留 π', () => {
  const q = fixed
    .replace('初始刚好绷紧', '绳长(400+50π)cm')
    .replace('固定轮(0,2,0)m', '定滑轮(0,2000,0)mm')
    .replace('半径0.5m', '半径50cm')
  const s = check(q, { wrap1: Math.PI, path1: 4 + Math.PI / 2, tension1: 15, vy: 2.5, vy2: -2.5 })
  assert.deepEqual(s.ropes![0].points[1], { anchor: [0, 2, 0], radius: 0.5, axis: [0, 0, 1], sense: -1 })
  check(q.replace('(400+50π)cm', '(4+π/2)m'), {
    wrap1: Math.PI,
    path1: 4 + Math.PI / 2,
    tension1: 15,
    vy: 2.5,
    vy2: -2.5,
  })
})
test('文字绳路 · 物体局部偏移定义动轮，导向点次序和绕向保留', () => {
  const s = check(moving, { wrap1: Math.PI * 2, tension1: 18, dy: -0.5, dy2: 1 })
  assert.deepEqual(s.ropes![0].points[1], {
    body: 'A',
    local: [0, 0, 0],
    radius: 0.5,
    axis: [0, 0, 1],
    sense: 1,
  })
  check(moving.replace('A滑轮(0,0,0)m', 'A质心滑轮'), { wrap1: Math.PI * 2, tension1: 18, dy: -0.5, dy2: 1 })
})
test('文字绳路 · 弹性模型查询两个切换时刻、末速度、伸长和储能', () => {
  const s = check(elastic, {
    'at.tight1': 0.25,
    'at.loose1': 0.25 + Math.PI / 10,
    vx: 0,
    vy: 1,
    vz: 0,
    stretch1: 0,
    ropeU1: 0,
  })
  assert.equal(s.ropes![0].k, 100)
  check(
    elastic
      .replace('观察0.75s', '观察0.4s')
      .replace('首次绷紧时刻、首次卸载时刻、末速度、伸长量和绳的弹性势能', '绳张力、伸长量和总弹性势能'),
    {
      tension1: 10 * Math.sin(1.5),
      stretch1: 0.1 * Math.sin(1.5),
      Urope: 0.5 * Math.sin(1.5) ** 2,
    },
  )
})
const invalid: [string, string, string, RegExp][] = [
  [fixed, '反绕', '顺时针', /绕向/],
  [fixed, '反绕', '正绕，反绕', /绕向/],
  [fixed, '半径0.5m', '半径0.5s', /长度/],
  [fixed, '轴向(0,0,1)', '轴向(0,0,1)m', /无量纲/],
  [fixed, '(0,2,0)m', '(0,2,1)m', /轮槽/],
  [fixed, '初始刚好绷紧', '', /绳长/],
  [fixed, '反绕]', '反绕', /括号/],
  [fixed, '反绕', '反绕，轮槽摩擦因数0.2', /摩擦/],
  [fixed, '初始刚好绷紧', '绳长(4+π/0)m', /圆弧/],
  [fixed, '包角', '伸长量', /劲度/],
  [moving, '总包角', '包角', /总包角/],
  [moving, 'A滑轮(0,0,0)m', 'A滑轮', /坐标/],
  [elastic, '，劲度系数100N/m', '', /劲度/],
  [elastic, '100N/m', '100N', /劲度/],
  [elastic, '100N/m', '-1N/m', /劲度/],
  [elastic, '原长(5.25+0.3π)m', '初始刚好绷紧', /原长/],
  [elastic, '伸长量', '张力冲量', /瞬时/],
]
for (const [q, from, to, error] of invalid)
  test('文字绳路拒算 · ' + from + ' → ' + to, () =>
    assert.throws(() => parseOffline(q.replace(from, to)), error),
  )
