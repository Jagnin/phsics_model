import test from 'node:test'
import assert from 'node:assert/strict'
import { parseFem } from '../src/core/parseFem'
import { solve } from '../src/core/solve'
import { prioritized } from '../src/core/targets'

const [plastic, tension, compression, shear, point] = [
  '有限元：长方体尺寸100×20×20mm，网格4×1×1，弹性模量200GPa，泊松比0.3，初始屈服应力300MPa，等向硬化模量10GPa。三个坐标零面约束法向位移。右端沿+X均布拉力136kN，2s内线性加载，保持1s，再用2s完全卸载。求首次屈服时刻、残余伸长和最大累积塑性应变。',
  '有限元：长方体尺寸100×20×20mm，网格4×1×1，弹性模量200GPa，泊松比0.3。三个坐标零面约束法向位移。右端沿+X均布拉力40kN，2s内线性加载。求伸长量、顶角Y位移和单元0XX应力。',
  '有限元：尺寸40×80×40mm，网格2×3×2，E=2GPa，ν=0.25，三个零面对称边界，顶面沿-Y均布压应力8MPa，历程0s:0→1s:1。求顶角Y位移、弹性储能、单元0YY应力。',
  '有限元：尺寸50×40×30mm，网格2×2×1，E=2GPa，ν=0.25，底面限制X位移，所有节点约束YZ位移，顶面沿+X均布剪应力4MPa，1s内加载。求顶角X位移、单元0XY应变、单元0XY应力。',
  '有限元：尺寸120×30×20mm，网格4×2×2，E=2GPa，ν=0.25，左端固支，顶角向下集中力30N，1s内加载。求顶角Y位移、最大节点位移和弹性储能。',
]
function near(x: number, y: number) {
  assert.ok(Number.isFinite(x) && Math.abs(x - y) <= 1e-8 * Math.max(1, Math.abs(y)), x + ' ≠ ' + y)
}
function check(text: string, expected: Record<string, number>) {
  const s = parseFem(text)!
  assert.equal(s.domain, 'fem')
  const r = solve(s),
    m = prioritized(s, r.metrics)
  assert.deepEqual(
    m.map((v) => v.key),
    Object.keys(expected),
  )
  for (const v of m) near(v.value, expected[v.key])
  return s.fem!
}
test('有限元文字 · 塑性拉伸、保载和卸载，屈服与残余量用单轴硬化公式独立复算', () => {
  const model = check(plastic, { 'at.yield': (2 * 300) / 340, 'ux.19': 0.1 * 0.004, plasticMax: 0.004 })
  assert.deepEqual(model.history, [
    { t: 0, factor: 0 },
    { t: 2, factor: 1 },
    { t: 3, factor: 1 },
    { t: 5, factor: 0 },
  ])
  near(model.tractions![0].traction[0], 340e6)
})
test('有限元文字 · 统一单位、分项单位及 X 面不同网格，合力换算面力', () => {
  const answers = { 'ux.19': 0.00005, 'uy.19': -0.000003, 'sxx.0': 1e8 }
  const model = check(tension, answers)
  assert.equal(model.nodes.length, 20)
  assert.equal(model.elements.length, 24)
  check(tension.replace('100×20×20mm', '0.1m×2cm×20mm').replace('40kN', '40000N'), answers)
  const finer = check(tension.replace('4×1×1', '2×2×2').replace('拉力40kN', '拉应力100MPa'), {
    'ux.26': 0.00005,
    'uy.26': -0.000003,
    'sxx.0': 1e8,
  })
  assert.equal(finer.tractions![0].faces.length, 8)
})
test('有限元文字 · Y 向压缩、应力符号与储能', () => {
  check(compression, {
    'uy.35': (-0.08 * 8e6) / 2e9,
    energy: 0.5 * 8e6 * 0.004 * 0.08 * 0.04 * 0.04,
    'syy.0': -8e6,
  })
})
test('有限元文字 · X 向剪切且导向约束限制 YZ，张量剪应变为工程量一半', () => {
  check(shear, { 'ux.17': 0.0002, 'exy.0': 0.0025, 'sxy.0': 4e6 })
})
test('有限元文字 · 悬臂顶角集中力与加载功', () => {
  const s = parseFem(point)!
  assert.deepEqual(s.fem!.loads, [{ nodes: [44], force: [0, -30, 0] }])
  const result = solve(s).frames.at(-1)!.values
  assert.ok(result['uy.44'] < 0)
  near(result.energy, -15 * result['uy.44'])
})
test('有限元文字 · 共同加载曲线反向后停在负倍率', () => {
  const s = check(tension.replace('2s内线性加载', '加载历程0s:0→1000ms:1→2s:-0.5'), {
    'ux.19': -0.000025,
    'uy.19': 0.0000015,
    'sxx.0': -5e7,
  })
  assert.equal(s.history.length, 3)
})
test('有限元文字 · 多面约束和两个方向的均布载荷独立组装', () => {
  const q = compression.replace(
    '三个零面对称边界',
    'X零面约束法向位移，Y零面约束法向位移，Z零面约束法向位移，右端沿+X均布拉应力4MPa',
  )
  check(q, {
    'uy.35': (-0.08 * 9e6) / 2e9,
    energy: 0.5 * (4e6 * 0.003 + 8e6 * 0.0045) * 0.08 * 0.04 * 0.04,
    'syy.0': -8e6,
  })
})
test('一般力学、三维几何和未明确选择有限元的材料题不受影响', () => {
  for (const q of [
    '滑块在光滑斜面上匀加速',
    '空间中长方体边长(1,2,3)m',
    '钢棒长100mm，弹性模量200GPa，求伸长',
    '网格2x2x2',
  ])
    assert.equal(parseFem(q), null)
})
const bad: [string, string, string, RegExp][] = [
  [tension, '网格4×1×1，', '', /网格/],
  [tension, '4×1×1', '99999999×2×3', /384/],
  [tension, '100×20×20mm', '100×20×20', /单位/],
  [tension, '100×20×20mm', '100mm×20×20mm', /单位/],
  [tension, '200GPa', '200kN', /弹性模量/],
  [tension, '泊松比0.3', '泊松比0.5', /泊松比/],
  [tension, '泊松比0.3', '泊松比0.3Pa', /泊松比/],
  [tension, '泊松比0.3', '', /泊松比/],
  [tension, '三个坐标零面约束法向位移', '', /边界/],
  [tension, '三个坐标零面约束法向位移', '左端限制X位移', /不足/],
  [tension, '沿+X', '沿-X', /矛盾/],
  [tension, '沿+X', '', /方向/],
  [tension, '拉力40kN', '拉力40MPa', /单位/],
  [tension, '40kN', '-40kN', /大小/],
  [tension, '右端沿+X均布拉力40kN', '', /受力/],
  [tension, '2s内线性加载', '', /加载时间/],
  [tension, '2s内线性加载', '2s完全卸载', /顺序/],
  [tension, '2s内线性加载', '历程0s:0→2s:1→1s:0', /严格递增/],
  [tension, '伸长量', '断裂时间', /所求量/],
  [tension, '单元0', '单元99', /编号/],
  [tension, '伸长量', '首次屈服时刻', /屈服/],
  [tension, '伸长量', '残余伸长', /完全卸载/],
  [plastic, '等向硬化模量10GPa', '', /硬化模量/],
  [plastic, '初始屈服应力300MPa', '', /屈服应力/],
  [tension, '泊松比0.3', '泊松比0.3，计入自重', /未识别/],
  [point, '顶角向下', '节点500向下', /编号/],
  [shear, '沿+X', '沿+Y', /切向/],
]
for (const [source, from, to, error] of bad)
  test('有限元条件拒算 · ' + from + ' → ' + to, () =>
    assert.throws(() => parseFem(source.replace(from, to)), error),
  )
