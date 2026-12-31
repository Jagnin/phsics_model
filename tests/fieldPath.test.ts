import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  traceStack,
  grazingLayers,
  fieldPathReport,
  invertTransmission,
  advance,
  type Band,
} from '../src/core/exam/fieldPath'
import { interpretOffline } from '../src/core/parse'
import { solve } from '../src/core/solve'
const near = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-8 * Math.max(1, Math.abs(b)), a + ' != ' + b)

test('沿轴分层 · 从静止开始，通过反向电场与自由段', () => {
  const stages = traceStack(
    [
      { width: 2, electric: 2 },
      { width: 2, electric: 0 },
      { width: 3, electric: -2 },
    ],
    2,
    0,
    0,
  )
  near(stages[0].speed, 4)
  near(stages[0].time!, 1)
  near(stages[1].time!, 0.5)
  near(stages[2].width, 2)
  near(stages[2].time!, 1)
  assert.equal(stages[2].turn, true)
})
test('反号磁场 · 总面积为零但在首个零点前已折返', () => {
  const result = traceStack(
    [
      { width: 2, magnetic: [4, -4] },
      { width: 1, electric: 2 },
    ],
    -1,
    1,
    0,
  )
  assert.equal(result.length, 1)
  near(result[0].width, 1 - Math.SQRT1_2)
  near(result[0].tangent, 1)
  assert.equal(result[0].slopeZero, false)
  const limit = traceStack([{ width: 2, magnetic: [2, -2] }], 1, 1, 0)
  near(limit[0].width, 1)
  assert.equal(limit[0].slopeZero, true)
})
test('分层积分 · 改变场向与层宽，速度方向与有向面积一致', () => {
  for (const k of [-2, -1, 1, 2])
    for (const a of [-0.3, 0, 0.3]) {
      const result = traceStack(
        [
          { width: 1, magnetic: [0.2, 1.3] },
          { width: 2, magnetic: [0.1, -0.6] },
        ],
        k,
        5,
        a,
      )
      assert.equal(result.length, 2)
      near(result[1].tangent, 5 * Math.sin(a) - 0.25 * k)
      near(result[1].speed, 5)
      assert.equal(result[1].time, undefined)
    }
})
test('分层反求 · 两到六组边界，改变质量电荷符号及场强', () => {
  for (const n of [2, 3, 4, 5, 6])
    for (const charge of [-1, 1])
      for (const width of [0.2, 1, 3]) {
        const bands: Band[] = Array.from({ length: n }, (): Band[] => [
          { width, electric: charge * 3 },
          { width, magnetic: [2, 2] },
        ]).flat()
        const { k, max, steps } = grazingLayers(bands, 1, 2 * n - 1, charge)
        near(k, (charge * 6) / (width * 4))
        near(max, 3 * Math.sqrt(n * n - n))
        near(steps.at(-1)!.normal, 0)
        const above = traceStack(bands, k, max * 1.0001, 0).at(-1)!
        const below = traceStack(bands, k, max * 0.9999, 0).at(-1)!
        assert.ok(!above.turn && below.turn && below.width < width)
      }
})
test('匀角分布 · 正负旋向下，用一万条射线数值核对不同的通过率', () => {
  for (const sign of [-1, 1])
    for (const p of [0.2, 0.48, 0.61, 0.87]) {
      const { field } = invertTransmission(-0.6, 1.1, p, sign)
      let count = 0
      for (let i = 0; i < 10000; i++) {
        const t = -0.6 + (1.7 * (i + 0.5)) / 10000
        if (Math.abs(Math.sin(t) - sign * field) < 1) count++
      }
      near(count / 10000, p)
    }
})
test('拒绝非法层、无比荷、初始反向、非法角或丢失的场端值', () => {
  const data = {
    domain: 'fieldPath',
    chargeMass: -1,
    speed: 2,
    angle: 0,
    layers: [{ width: 2, magnetic: [1, 1] }],
  }
  for (const props of [
    { angle: 90 },
    { angle: NaN },
    { speed: -1 },
    { chargeMass: 0 },
    { gravity: 0 },
    { layers: [] },
    { layers: [{ width: -1, electric: 1 }] },
    { layers: [{ width: 1, electric: 1, magnetic: [1, 1] }] },
    { layers: [{ width: 1, magnetic: [1] }] },
  ])
    assert.throws(() => fieldPathReport({ ...data, ...props }))
  const r = fieldPathReport(data)
  near(r.answers.find((a) => a.key === 'time')!.value!, Math.PI / 2)
  assert.throws(() => advance({ width: 1, electric: -1 }, 1, { normal: 0, tangent: 2 }))
})
test('混联电路 · 节点图随运算顺序变化，可以继续串接、并接', () => {
  const current = (t: string) => {
    const d = interpretOffline(t + '，接到电压为9V的理想电源。求电源总电流。')
    assert.equal(d.kind, 'scene')
    assert.equal(d.scene.domain, 'circuit')
    return solve(d.scene).metrics.find((x) => x.key === 'current')!.value
  }
  near(current('4Ω和6Ω的电阻串联，再与5Ω电阻并联'), 2.7)
  near(current('4Ω和6Ω的电阻并联，再与5Ω电阻串联'), 9 / 7.4)
  near(current('4Ω和6Ω的电阻串联，再与5Ω电阻并联，后与1kΩ电阻串联'), 9 / (10 / 3 + 1000))
  assert.throws(() => current('4Ω和6Ω的电阻串联，5Ω和3Ω并联'))
  assert.throws(() => current('4Ω和6Ω的电阻串联，再与5Ω灯泡并联'))
})
test('质子与电子 · 科学计数法、磁场强度和电荷符号', () => {
  const t =
    '质子垂直于磁场射入匀强磁场，速率3×10⁴m/s，磁感应强度0.5T，质量1.67×10⁻²⁷kg，电荷量1.6×10⁻¹⁹C，忽略重力，求轨道半径和周期。'
  for (const q of [t, t.replace('质子', '电子').replace('1.67×10⁻²⁷', '9.11e-31')]) {
    const d = interpretOffline(q)
    assert.equal(d.kind, 'scene')
    const s = solve(d.scene)
    const m = q.startsWith('质子') ? 1.67e-27 : 9.11e-31
    near(s.metrics.find((x) => x.key === 'R')!.value, (m * 3e4) / (0.5 * 1.6e-19))
    near(s.metrics.find((x) => x.key === 'T')!.value / (m / (0.5 * 1.6e-19)), 2 * Math.PI)
  }
  for (const b of [
    t.replace('垂直', '不垂直'),
    t.replace('忽略重力', '不忽略重力'),
    t.replace('0.5T', '0T'),
    t.replace('1.6×', '-1.6×'),
  ])
    assert.throws(() => interpretOffline(b))
})
