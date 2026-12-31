import { test } from 'node:test'
import assert from 'node:assert/strict'
import katex from 'katex'
import { parseTriangleField, triangleBeam, rectangularFocus } from '../src/core/exam/triangleField.ts'

const geometry = { tilt: Math.PI / 6, wedge: Math.PI / 6, parabola: 1 / 3, electric: 2 / 3 }
const beam = triangleBeam(geometry)
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9)
test('三角形 · 独立采样到 OC 的距离并检查斜边出射方向', () => {
  for (const wedge of [0.2, 0.4, Math.PI / 6, 0.9]) {
    const a = 0.35,
      s = triangleBeam({ ...geometry, tilt: a, wedge, parabola: 0.2 })
    const axis = [Math.cos(a + wedge), -Math.sin(a + wedge)]
    let clearance = 1
    for (let i = 0; i <= 10000; i++) {
      const u = (i * s.sweep) / 10000
      const x = Math.cos(a) + s.radiusMax * (Math.cos(a + wedge + u) - axis[0])
      const y = -Math.sin(a) + s.radiusMax * (-Math.sin(a + wedge + u) - axis[1])
      clearance = Math.min(clearance, axis[0] * y - axis[1] * x)
      if (i === 10000) close(y * Math.cos(a) + x * Math.sin(a), 0)
    }
    assert.ok(Math.abs(clearance) < 1e-7)
  }
  close(beam.radiusMax, 0.5)
  close(beam.sweep, (2 * Math.PI) / 3)
})
test('加速区 · 动能差补偿与改变场强后的失配', () => {
  assert.ok(beam.uniform)
  for (let i = 0; i <= 100; i++) {
    const r = i / 200
    const x = Math.sqrt(3) / 2 - 1.5 * r
    close(r * r + (4 / 3) * (x / Math.sqrt(3) - (x * x) / 3), beam.zeroSpeed ** 2)
  }
  assert.equal(triangleBeam({ ...geometry, electric: 0.5 }).uniform, false)
  assert.equal(triangleBeam({ ...geometry, tilt: 0.45 }).parallel, false)
})
test('聚焦 · 区别理想矩形面积和整束能否进入圆形磁区', () => {
  const r = rectangularFocus(beam, {
    center: [0, 1],
    radius: 0.5,
    target: [0.25, 1 + Math.sqrt(3) / 4],
    fieldRatio: 1,
  })
  close(r.field, 2 / Math.sqrt(3))
  close(r.area, 3 / 8 + Math.sqrt(3) / 12)
  assert.ok(r.clockwise && !r.feasible)
  const p = [beam.xMin + r.shift, 0.5 - 1]
  assert.ok(Math.abs(r.dx * p[1] - r.dy * p[0]) > 0.5)
  const other = rectangularFocus(beam, {
    center: [0, 2],
    radius: 0.7,
    target: [0.35, 2 + 0.35 * Math.sqrt(3)],
    fieldRatio: 1,
  })
  assert.ok(other.feasible)
  assert.throws(() =>
    rectangularFocus(beam, { center: [0, 1], radius: 0.5, target: [0.5, 1.5], fieldRatio: 1 }),
  )
})
test('符号题 · 更换标签与末圆尺寸，核验单位和排版', () => {
  const t =
    '第四象限内直角三角形ODH含边界，内部为垂直纸面向外的匀强磁场B。H是直角顶点，OD长L，在x轴正向下方30°，∠DOH=30°。D向H连续发射质量m、电荷量q（q>0）的粒子。OD上方、抛物线y=-x²/(3L)下方是沿y轴正方向的匀强电场，E=2qB²L/(3m)。电场上方的矩形匀强磁场下边平行x轴，场强为B。粒子进入以(0,2L)为圆心、半径为7L/10的圆形磁区，均从(7L/20,2L+7√3L/20)离开。不计重力。（1）从OD边离开三角形的速率范围与时间？（2）从D点以零初速出发，出电场的速率？（3）圆形磁区的场强？（4）矩形最小面积？'
  const r = parseTriangleField(t)
  assert.deepEqual(
    r?.answers.map((a) => a.key),
    ['speedRange', 'time', 'exitSpeed', 'focusField', 'area'],
  )
  assert.deepEqual(r?.missing, [])
  for (const item of [...r!.answers, ...r!.steps])
    if (item.tex) katex.renderToString(item.tex, { throwOnError: true })
  assert.throws(() => parseTriangleField(t.replace('向外', '向里')))
  assert.equal(parseTriangleField('求平行板内粒子的加速度。'), null)
})
