import { test } from 'node:test'
import assert from 'node:assert/strict'
import katex from 'katex'
import { parseRegions } from '../src/core/exam/regions.ts'
import { interpretOffline } from '../src/core/parse.ts'
const strip =
  '平行边界A1与A2之间有垂直于边界的匀强电场，场强E，方向从A2指向A1，间距d；A2与A3之间为匀强磁场。质量M，电荷量-Q的粒子从A1静止释放，忽略重力，M=2kg，Q=4C，d=3m，E=3N/C。'
const circle =
  '半径r与3r的同心圆c、d，圆心C。Ⅰ区有磁感应强度B、垂直纸面向里的匀强磁场；Ⅱ区有沿半径向内的辐向电场；带电粒子从J点沿半径方向以速度v射入Ⅰ区，从H点离开Ⅰ区，穿过Ⅱ区以速度2v进入Ⅲ区，∠HCJ=90°，不计重力，r=2m，B=4T，v=8m/s。'
function check(t: string, n: number) {
  const r = parseRegions(t)
  assert.ok(r)
  assert.equal(r.missing.length, n)
  for (const row of [...r.answers, ...r.steps])
    if (row.tex) katex.renderToString(row.tex, { throwOnError: true })
  return Object.fromEntries(r.answers.map((a) => [a.key, a]))
}
test('平行场区 · 负电荷逆电场方向加速，未求后续时间', () => {
  const a = check(strip + '(1)求进入磁场时的速率。(2)求运动时间。', 1)
  assert.equal(a.entrySpeed.value, 6)
  assert.equal(
    check(
      strip.replace('-Q', '+Q').replace('A2指向A1', 'A1指向A2').replace('3N/C', '12N/C') +
        '求进入磁场的速度大小。',
      0,
    ).entrySpeed.value,
    12,
  )
})
test('同心磁区 · 径向加速、比荷、交换电压方向', () => {
  const a = check(circle + '(1)求电性和比荷。(2)求电势差Ucd。(3)求第三次过界的磁场大小。', 1)
  assert.equal(a.chargeSign.value, -1)
  assert.ok(Math.abs(a.specificCharge.value! - 1) < 1e-10)
  assert.ok(Math.abs(a.voltage.value! + 96) < 1e-10)
  assert.ok(Math.abs(check(circle + '求Udc。', 0).voltage.value! - 96) < 1e-10)
})
test('改变张角、射出速率与辐向场方向，数值同步变化', () => {
  const t = circle.replace('向内', '向外').replace('90°', '60°').replace('2v进入', 'v/3进入')
  const a = check(t + '求电性、荷质比和Ucd。', 0)
  assert.equal(a.chargeSign.value, -1)
  assert.ok(Math.abs(a.specificCharge.value! - Math.sqrt(3)) < 1e-10)
  assert.ok(Math.abs(a.voltage.value! - 256 / 9 / Math.sqrt(3)) < 1e-10)
  assert.equal(check(t.replace('向外', '向内') + '判断电性。', 0).chargeSign.value, 1)
})
test('首段条件冲突、缺失信息及额外作用不套用', () => {
  for (const s of [
    strip.replace('-Q', '+Q'),
    strip.replace('忽略重力', ''),
    strip + '粒子受到阻力。',
    strip.replace('3m', '3s'),
  ])
    assert.throws(() => parseRegions(s + '求进入磁场的速率。'))
  for (const s of [
    circle.replace('90°', '180°'),
    circle.replace('HCJ', 'HJC'),
    circle.replace('2v进入', 'v进入'),
    circle.replace('沿半径方向', '斜向'),
    circle + '另受向上恒力。',
  ])
    assert.throws(() => parseRegions(s + '求电性和比荷。'))
  assert.equal(parseRegions('匀强磁场中有一带电小球，求加速度。'), null)
})
test('相邻场区可以只写电场指向，但须确定出发边界、电性和出口', () => {
  const t =
    '平行边界A3至A4间有垂直边界且指向A3的匀强电场E，相隔D。紧接着为匀强磁场。质量M、电荷-Q的粒子由A3上的J点从静止释放，不计重力。M=4kg，Q=2C，D=2m，E=8N/C。求(1)进入磁场时的速度大小。(2)离开磁场的轨迹。'
  const r = interpretOffline(t)
  assert.equal(r.kind, 'derivation')
  if (r.kind === 'derivation') {
    assert.equal(r.report.answers[0].value, 4)
    assert.equal(r.report.missing.length, 1)
  }
  for (const broken of [
    t.replace('指向A3', '指向A4'),
    t.replace('指向A3', '指向A8'),
    t.replace('紧接着', '中间隔一段空隙随后'),
    t.replace('粒子', '正离子'),
    t.replace('A3上的', 'A4上的'),
  ]) {
    assert.throws(() => parseRegions(broken))
  }
})
test('同心圆改为先写标记、后写半径，入射点与入射方向可以换序', () => {
  const t =
    '同心圆c与d的半径分别为r与4r，圆心C。内区Ⅰ与外区Ⅲ均有垂直纸面向里的匀强磁场，内区磁感应强度B。Ⅱ区有向内的辐向电场。粒子沿径向自J点以速率v射入Ⅰ区，于H离开Ⅰ区，穿过Ⅱ区后进入Ⅲ区时的速度为2v，不计重力，∠JCH=90°，r=2m，B=4T，v=8m/s。求电性和比荷、Udc。'
  const r = interpretOffline(t)
  assert.equal(r.kind, 'derivation')
  if (r.kind === 'derivation') {
    assert.deepEqual(
      r.report.answers.map((x) => x.key),
      ['chargeSign', 'specificCharge', 'voltage'],
    )
    assert.ok(Math.abs(r.report.answers[2].value! - 96) < 1e-10)
  }
  for (const broken of [
    t.replace('内区磁感应', '外区磁感应'),
    t.replace('沿径向', ''),
    t.replace('内区Ⅰ', '内区Ⅱ'),
    t.replace('4r', '0.5r'),
    t.replace('进入Ⅲ区时', '离开Ⅲ区时'),
  ]) {
    assert.throws(() => parseRegions(broken))
  }
})
