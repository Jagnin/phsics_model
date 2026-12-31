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
test('混联等效 · 无电源时用电导化简，并与节点法独立核对', () => {
  const s = '2Ω和8Ω两个定值电阻串联，再把这组电阻与一个15Ω的电阻并联。电路的等效电阻是多少？'
  const d = interpretOffline(s)
  assert.equal(d.kind, 'derivation')
  assert.equal(d.report.answers.length, 1)
  near(d.report.answers[0].value!, 6)
  assert.throws(() => interpretOffline(s.replace('等效电阻', '总电流')))
  assert.throws(() => interpretOffline(s.replace('2Ω', '-2Ω')))
})
test('只受洛伦兹力 · 缺电性或电量必须停止，不能把负电强行当正电', () => {
  const t =
    '电子以200km/s垂直磁场方向射入匀强磁场，质量9.11×10⁻³¹kg，电荷量大小1.60×10⁻¹⁹C，磁感应强度100mT。只受洛伦兹力，电子的轨道半径是多少米？'
  const d = interpretOffline(t)
  assert.equal(d.kind, 'scene')
  assert.equal(d.scene.bodies[0].charge, -1.6e-19)
  near(solve(d.scene).metrics.find((x) => x.key === 'R')!.value!, (9.11e-31 * 200000) / (1.6e-19 * 0.1))
  assert.throws(() => interpretOffline(t.replace('1.60×10⁻¹⁹C', '未知')))
})
test('磁场图过强时拒绝越过折返点，改动符号后按积分重新求解', () => {
  const stem =
    '电子质量m、电荷量大小e、初速度v₀。（1）B-x图取向里为磁场正向，H=mv/(eL)，图线经过(0,0)、(L/2,H)、(L,0)。沿轴线向右射入速度v，到达x=L时速度方向？'
  for (const [t, v] of [
    [stem, -30],
    [stem.replace('L/2,H', 'L/2,−H'), 30],
  ] as const) {
    const a = interpretOffline(t)
    assert.equal(a.kind, 'derivation')
    near(a.report.answers[0].value!, v)
  }
  assert.throws(() => interpretOffline(stem.replace('H=mv', 'H=3mv')), /折返/)
})
test('临界模型 · 改成三组条带，最大发射速率随层数变化', () => {
  const s =
    '沿y轴正向依次是第一层电场、第一层磁场、第二层电场、第二层磁场、第三层电场、第三层磁场。宽度均为d。匀强电场均为E，沿y轴负向，匀强磁场均为B，垂直纸面向外。电子源发射的电子均未越过第三层磁场上边界。初速近似为零的电子恰不能进入第二层电场。（1）求最大发射速率。'
  const a = interpretOffline(s)
  assert.equal(a.kind, 'derivation')
  assert.ok(a.report.answers[0].tex?.includes('sqrt{6}'))
  assert.throws(() => interpretOffline(s.replace('近似为零', '很大')))
})
test('电路代词绑定 · 不把回指的上一部分识别成新操作', () => {
  const text = '10Ω和20Ω两电阻串联，然后将该串联部分与15Ω电阻并联，求总电阻。'
  const d = interpretOffline(text)
  assert.equal(d.kind, 'derivation')
  near(d.report.answers[0].value!, 10)
  assert.throws(() => interpretOffline(text.replace('该串联', '该并联')), /回指/)
})
test('粒子命名与荷质比解耦 · 氦核在匀强磁场的周期', () => {
  const t =
    '氦核以5×10⁵m/s垂直磁场方向射入足够大的匀强磁场，磁感应强度为0.3T，质量为6.64×10⁻²⁷kg，电荷量为+3.2×10⁻¹⁹C，不计重力，求周期。'
  const d = interpretOffline(t)
  assert.equal(d.kind, 'scene')
  near((solve(d.scene).metrics.find((x) => x.key === 'T')!.value * 3.2e-19 * 0.3) / 6.64e-27, 2 * Math.PI)
  assert.throws(() => interpretOffline(t.replace('+3.2', '-3.2')))
})
