import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseOffline } from '../src/core/parse'
import { solve } from '../src/core/solve'
import { prioritized } from '../src/core/targets'

const cases: [string, Record<string, number>][] = [
  [
    'A质量3kg在光滑水平面上；B质量2kg竖直悬挂。轻绳跨过理想定滑轮连接两物体，由静止释放，1s后剪断轻绳。取g=10，求剪绳前张力、剪绳后两物体加速度。',
    {
      'before.E1.T1': 12,
      'after.E1.a': 0,
      'after.E1.a2': 10,
    },
  ],
  [
    'A质量3kg在光滑水平面上；B质量2kg竖直悬挂。轻绳跨过理想定滑轮连接两物体，由静止释放，1s后剪断轻绳。取g=10，求剪绳时刻、剪绳前后A的加速度和B的加速度。',
    {
      'at.E1': 1,
      'before.E1.a': 4,
      'after.E1.a': 0,
      'before.E1.a2': 4,
      'after.E1.a2': 10,
    },
  ],
  [
    'A质量3kg在光滑水平面上；B质量2kg竖直悬挂。轻绳跨过理想定滑轮连接两物体，由静止释放，1s后剪断轻绳。取g=10，求剪断轻绳前的张力、剪断轻绳后B的加速度及2s末B的速度。',
    {
      'before.E1.T1': 12,
      'after.E1.a2': 10,
      v2: 14,
    },
  ],
  [
    '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。各次碰撞均完全弹性，观察2s，求第一次碰撞时刻、第二次碰撞后各车速度。',
    {
      'at.impact1': 0.5,
      'after.impact2.v': 0,
      'after.impact2.v2': 0,
      'after.impact2.v3': 4,
    },
  ],
  [
    '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。各次碰撞均完全弹性，观察2s，求第1次碰撞前后各车速度。',
    {
      'before.impact1.v': 4,
      'before.impact1.v2': 0,
      'before.impact1.v3': 0,
      'after.impact1.v': 0,
      'after.impact1.v2': 4,
      'after.impact1.v3': 0,
    },
  ],
  [
    '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。各次碰撞均完全弹性，观察2s，求第2次碰撞前各车速度和第2次碰撞时刻。',
    {
      'before.impact2.v': 0,
      'before.impact2.v2': 4,
      'before.impact2.v3': 0,
      'at.impact2': 1.25,
    },
  ],
  [
    '质量2kg的小车从静止在光滑水平轨道上受向右6N拉力，2s后撤去拉力，3s时受到向左4N·s的冲量，求撤力前后的加速度及冲量前后速度。',
    {
      'before.E1.a': 3,
      'after.E1.a': 0,
      'before.E2.v': 6,
      'after.E2.v': 4,
    },
  ],
  [
    '质量2kg的小车从静止在光滑水平轨道上受向右6N拉力，2s后撤去拉力，3s时受到向左4N·s的冲量，求撤力时刻、冲量时刻和冲量后速度。',
    {
      'at.E1': 2,
      'at.E2': 3,
      'after.E2.v': 4,
    },
  ],
  [
    '滑块在离地5m的光滑水平桌面上以3m/s向右运动，距桌边6m，滑出桌面后做平抛运动，取g=10，求飞出桌面前的速度和落地时间。',
    {
      'before.E1.v': 3,
      t: 3,
    },
  ],
  [
    '光滑水平轨道上，A质量2kg，初位置0m，初速度4m/s；B质量1kg，初位置6m，初速度1m/s。发生完全弹性碰撞，求第一次碰撞时刻、第一次碰撞前后各车速度。',
    {
      'at.impact1': 2,
      'before.impact1.v': 4,
      'before.impact1.v2': 1,
      'after.impact1.v': 2,
      'after.impact1.v2': 5,
    },
  ],
]
for (const [question, expected] of cases)
  test('事件前后读数 · ' + question, () => {
    const scene = parseOffline(question)
    assert.deepEqual(scene.targets, Object.keys(expected))
    const result = solve(scene)
    const chosen = prioritized(scene, result.metrics)
    assert.equal(chosen.length, Object.keys(expected).length)
    for (const m of chosen) {
      assert.ok(Math.abs(m.value - expected[m.key]) < 1e-7, m.key + ' = ' + m.value)
      const [side, id, quantity] = m.key.split('.')
      if (!['before', 'after', 'at'].includes(side)) continue
      const stage = id.startsWith('impact')
        ? result.stages!.filter((s) => s.kind === 'impact')[Number(id.slice(6)) - 1]
        : result.stages!.find((s) => s.ruleIds?.includes(id))
      assert.ok(stage)
      const frame =
        side === 'before'
          ? stage.before
          : result.frames.find((f) => f.phase === result.stages!.indexOf(stage))
      assert.equal(m.value, side === 'at' ? stage.start : frame!.values[quantity])
    }
  })
const missing =
  '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。各次碰撞均完全弹性，观察2s，求第三次碰撞后各车速度。'
test('未发生的第三次碰撞不回退到末帧', () => {
  const scene = parseOffline(missing)
  assert.deepEqual(scene.targets, ['after.impact3.v', 'after.impact3.v2', 'after.impact3.v3'])
  assert.throws(() => solve(scene), /未发生/)
})
for (const question of [
  '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。各次碰撞均完全弹性，观察2s，求碰撞后各车速度。',
  '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。各次碰撞均完全弹性，观察2s，求第1次碰撞后1s的速度。',
  '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。各次碰撞均完全弹性，观察2s，求第二次碰撞时各车速度。',
  '光滑水平轨道上，A质量1kg，初位置0m，初速度4m/s；B质量1kg，初位置2m，静止；C质量1kg，初位置5m，静止。各次碰撞均完全弹性，观察2s，求第一次碰撞后的系统总动量。',
  'A质量3kg在光滑水平面上；B质量2kg竖直悬挂。轻绳跨过理想定滑轮连接两物体，由静止释放，1s后剪断轻绳。取g=10，求反弹前速度。',
])
  test('拒绝含糊或不存在的阶段 · ' + question, () => assert.throws(() => parseOffline(question)))
