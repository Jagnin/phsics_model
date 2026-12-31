import assert from 'node:assert/strict'
import test from 'node:test'
import { parseOffline } from '../src/core/parse'

const staged = '质量2kg的小车从静止在光滑水平轨道上受向右6N拉力，2s后撤去拉力，求4s后的'
const rejected: [string, RegExp][] = [
  ['物体在光滑水平面上以3m/s匀速直线运动，求2s后的张力。', /张力/],
  ['质量2kg的物体在光滑水平面上以3m/s匀速直线运动，运动2s，张力是多少？', /张力/],
  ['小球从10m高处自由落体，求落地时的张力。', /张力/],
  ['光滑水平面上，小车从静止出发，经过3s后，动量是多少？', /质量/],
  ['小球从10m高处自由落体，不能忽略空气阻力，求落地时间。', /阻力/],
  ['质量为1kg的小车在光滑水平面上初速度2m/s，受风阻以加速度-1m/s²直线运动，求1秒后的速度。', /阻力/],
  ['物体从20m高处以5m/s水平抛出，求落地角度。', /所求/],
  ['质量2kg的小球从10m高处自由落体，求落地前的支持力。', /接触面/],
  [staged + '动能和张力。', /张力/],
  [staged + '神秘值。', /所求/],
  [staged + '速度和角动量。', /所求/],
  [staged + '速度和未知量。', /所求/],
]
for (const [question, error] of rejected)
  test('拒绝遗漏条件或问题 · ' + question, () => assert.throws(() => parseOffline(question), error))
test('明确不计空气阻力且只求运动量时可以缺省质量', () => {
  assert.equal(parseOffline('小球从10m高处自由落体，忽略空气阻力，求落地速度。').ground, true)
  assert.equal(parseOffline(staged + '速度和加速度。').duration, 4)
})
