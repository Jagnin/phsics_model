import { test } from 'node:test'
import assert from 'node:assert/strict'
import katex from 'katex'
import inputs from '../bench/exam-inputs.json' with { type: 'json' }
import { radialReturns, stripFlight, Orbit } from '../src/core/exam/orbit'
import { interpretOffline } from '../src/core/parse'
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, a + ' ≠ ' + b)
function attempt(text: string) {
  const result = interpretOffline(text)
  assert.equal(result.kind, 'derivation')
  for (const a of [...result.report.steps, ...result.report.answers])
    if (a.tex) katex.renderToString(a.tex, { throwOnError: true })
  return result.report
}
test('圆弧事件 · 接触边界但没有横穿，不能切换磁区', () => {
  const a = new Orbit('过界', [0, 0], -Math.PI / 2, '出发')
  assert.throws(() => a.arc(1, { y: -1 }, '切点'), /横穿/)
  const t = a.arc(1, { y: -0.5 }, '出射')
  near(t, Math.PI / 6)
  near(a.p[0], 1 - Math.sqrt(3) / 2)
  near(a.p[1], -0.5)
})
test('双磁层 · 与从 1 到 120 轮逐项穷举的最短时间比对', () => {
  for (const r of [Math.SQRT2, 1.6, 2, 3, 4.2])
    for (const w of [0.4, 0.85, 1])
      for (const target of [0.08, 1.2, 2.8, 4]) {
        const k = 1.6,
          a = Math.asin(w / r),
          c = Math.cos(a)
        const candidates = []
        for (let n = 1; n <= 120; n++) {
          const s = (r * (1 - c) - target / (2 * n)) / c
          if (s > 1e-10 && s * (1 + Math.sin(a)) <= k + 1e-10)
            candidates.push({ n, t: n * (4 * 0.8 + 2 * r * a + s * (Math.PI + 2 * a)) })
        }
        assert.ok(candidates.length > 0)
        const best = candidates.sort((a, b) => a.t - b.t)[0]
        const z = stripFlight(0.8, w, k, r, target)
        assert.equal(best.n, z.n)
        near(z.time, best.t)
      }
})
test('双磁层 · 方向互换、目标与层宽的可达性', () => {
  const a = stripFlight(1, 1, 1, Math.SQRT2, 2 * Math.SQRT2)
  const b = stripFlight(1, 1, 1, Math.SQRT2, -2 * Math.SQRT2, -1)
  assert.equal(a.n, 4)
  near(a.time, 16 + (9 - 4 * Math.SQRT2) * Math.PI)
  near(b.time, a.time)
  near(b.trace!.points.at(-1)![0], -2 * Math.SQRT2)
  assert.throws(() => stripFlight(1, 1, 1, Math.SQRT2, -0.02))
  assert.throws(() => stripFlight(1, 1, 0.01, 2, 0))
  assert.throws(() => stripFlight(1, 1, 1, 1, 1))
  const narrow = stripFlight(1, 1, 1, Math.SQRT2, 0)
  near(narrow.s, narrow.sMax)
})
test('单轮位移的上界需无限大磁场，等号必须增加一轮', () => {
  const r = 1 / Math.sin(Math.PI / 6)
  const target = 2 * r * (1 - Math.cos(Math.PI / 6))
  assert.equal(stripFlight(1, 1, 1, r, target).n, 2)
})
test('同心磁区 · 每多允许一次回穿都保留已有解，双向旋转均复核回返', () => {
  for (const t of [36, 60, 75, 110, 144])
    for (const d of [1, -1])
      for (const e of [1, -1]) {
        const first = radialReturns((Math.PI * t) / 180, 3, 0.6, 2, d, e)
        const later = radialReturns((Math.PI * t) / 180, 3, 0.6, 5, d, e)
        assert.ok(first.every((x) => later.some((y) => Math.abs(y.ratio - x.ratio) < 1e-9)))
        for (const x of later) {
          near(x.trace.points.at(-1)![0], 1)
          near(x.trace.points.at(-1)![1], 0)
          near(Math.cos(x.j * e * x.beta - ((x.j + Number(x.out)) * d * t * Math.PI) / 180), 1)
        }
      }
})
test('回穿次数、半径和速度变化独立影响解集', () => {
  const ratios = (k: number, s: number, n: number) =>
    radialReturns(Math.PI / 3, k, s, n, 1, 1).map((x) => x.ratio)
  const base = ratios(2, 0.5, 3)
  assert.equal(base.length, 3)
  assert.equal(ratios(2, 0.5, 2).length, 2)
  for (const [j, x] of [1 / 4, Math.sqrt(3) / 12, 1 / 12].entries()) {
    near(base[j], x)
    near(ratios(4, 0.5, 3)[j], x / 2)
    near(ratios(2, 1.5, 3)[j], 3 * x)
  }
})
test('跨区目标绑定 · 修改距离、次序或过点，不复用旧路径', () => {
  const r = attempt(inputs.h1.replace('2√2d', '0.8d'))
  assert.equal(r.answers.find((a) => a.key === 'cycles')?.value, 1)
  const a = attempt(inputs.h2.replace('第三次', '第二次'))
  assert.equal(a.diagram?.paths.length, 2)
  const b = attempt(inputs.h2.replace('经过P', '经过Z'))
  assert.equal(b.missing.length, 1)
  assert.ok(!b.diagram)
  const c = attempt(inputs.h1.replace('磁场B₂向外', '磁场B₂向里'))
  assert.equal(c.missing.length, 2)
  assert.ok(!c.diagram)
})
test('输入缺方向或新增未覆盖的条件必须停在已知问题', () => {
  const r = attempt(inputs.h1.replace('Q在P右方', 'Q在P左方'))
  assert.equal(r.missing.length, 1)
  assert.equal(r.diagram?.paths.length, 1)
  const a = attempt(inputs.h2.replace('第三次', '第十一次'))
  assert.ok(!a.diagram)
  assert.equal(a.missing.length, 1)
})
