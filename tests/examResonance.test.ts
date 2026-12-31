import { test } from 'node:test'
import assert from 'node:assert/strict'
import katex from 'katex'
import { cyclotronResponse, parseResonance, type CyclotronInput } from '../src/core/exam/resonance.ts'

const co: CyclotronInput = { m: 2, q: -3, Bz: -4, E: 5, k: 3, omega: 8, rotation: 'cw' }
function near(observed: number, expected: number, tolerance = 1e-10) {
  assert.ok(
    Math.abs(observed - expected) <= tolerance * Math.abs(expected),
    `预计 ${expected}，得到 ${observed}`,
  )
}
const problem =
  '电子质量为 m，电荷量大小 e。匀强磁场 B 垂直纸面向里，旋转电场幅值 E，顺时针转动。气体阻力与运动方向相反，大小 f=kv，考察稳态。'
const asks =
  '(1)只在磁场中时求回旋角速度 ω₀。(2)若电场的角速度为ω，求线速度大小；改变电场角速度，求速率最大时的角速度和最大速率。功率至少为最大功率的一半时，求 |ω₂-ω₁|。'
const fixed =
  '质量m=2kg，电荷量q=-3C，匀强磁场B=4T垂直纸面向里，旋转电场E=5V/m顺时针，ω=8rad/s，阻力f=kv，k=3kg/s，稳态。'

function answers(text: string) {
  const result = parseResonance(text)
  assert.ok(result)
  assert.deepEqual(result.missing, [])
  for (const a of [...result.answers, ...result.steps])
    if (a.tex) katex.renderToString(a.tex, { throwOnError: true, strict: 'error' })
  return Object.fromEntries(result.answers.map((a) => [a.key, a]))
}

test('同旋向线性阻力的峰值、半功率点及非共振速率', () => {
  const r = cyclotronResponse(co)
  assert.deepEqual(r, {
    omega0: 6,
    omegaPeak: 6,
    vMax: 5,
    v: 3,
    omega1: 4.5,
    omega2: 7.5,
    bandwidth: 3,
    P: 27,
    PMax: 75,
  })
  for (const omega of [r.omega1, r.omega2]) near(cyclotronResponse({ ...co, omega }).P, 37.5)
})

test('翻转电性、磁场、电场旋向，逐一验证八种符号组合', () => {
  for (const q of [-3, 3])
    for (const Bz of [-4, 4])
      for (const rotation of ['cw', 'ccw'] as const) {
        const r = cyclotronResponse({ ...co, q, Bz, rotation })
        if ((rotation === 'cw') === q * Bz > 0) assert.deepEqual(r, cyclotronResponse(co))
        else {
          assert.equal(r.omegaPeak, 0)
          assert.equal(r.omega1, 0)
          near(r.v, 15 / Math.sqrt(9 + 28 ** 2))
          near(r.PMax, 675 / 153)
          near(r.bandwidth, (Math.sqrt(297) - 12) / 2)
        }
      }
})

test('强阻尼和非半功率阈值在零角速度处截断', () => {
  const a = cyclotronResponse({ ...co, k: 20 })
  assert.equal(a.omega1, 0)
  assert.equal(a.omega2, 16)
  assert.equal(a.bandwidth, 16)
  const b = cyclotronResponse({ ...co, ratio: 0.2 })
  assert.equal(b.omega1, 3)
  assert.equal(b.omega2, 9)
  const c = cyclotronResponse({ ...co, k: 12, ratio: 0.5 })
  assert.equal(c.omega1, 0)
  assert.equal(c.omega2, 12)
})

test('独立积分洛伦兹运动方程，检验两旋向的长期速率和电场功率', () => {
  const { m, q, Bz, k, E, omega } = co
  for (const rotation of ['cw', 'ccw'] as const) {
    const w = rotation === 'cw' ? -omega : omega
    const deriv = (x: number, y: number, t: number) => [
      (q * (E * Math.cos(w * t) + Bz * y) - k * x) / m,
      (q * (E * Math.sin(w * t) - Bz * x) - k * y) / m,
    ]
    let vx = -7,
      vy = 1
    const h = 1e-3
    for (let i = 0; i < 20000; i++) {
      const t = i * h
      const a = deriv(vx, vy, t)
      const b = deriv(vx + (h * a[0]) / 2, vy + (h * a[1]) / 2, t + h / 2)
      const c = deriv(vx + (h * b[0]) / 2, vy + (h * b[1]) / 2, t + h / 2)
      const d = deriv(vx + h * c[0], vy + h * c[1], t + h)
      const step = (idx: number) => (h * (a[idx] + 2 * (b[idx] + c[idx]) + d[idx])) / 6
      vx += step(0)
      vy += step(1)
    }
    const r = cyclotronResponse({ ...co, rotation })
    near(r.v, Math.hypot(vx, vy), 1e-8)
    near(r.P, q * E * (vx * Math.cos(w * 20) + vy * Math.sin(w * 20)), 1e-8)
  }
})

test('数值输入检查及过窄频带的分辨率拒算', () => {
  for (const update of [
    { m: -1 },
    { q: 0 },
    { Bz: 0 },
    { E: 0 },
    { omega: -1 },
    { omega: NaN },
    { m: Infinity },
    { k: 0 },
    { k: 1e-30 },
    { ratio: 1 },
    { ratio: 0 },
    { rotation: 'none' },
    { g: 9.8 },
  ]) {
    assert.throws(() => cyclotronResponse({ ...co, ...update } as CyclotronInput))
  }
})

test('中文多问分离，纯符号答案保留条件且可排版', () => {
  const r = answers(problem + asks)
  assert.deepEqual(Object.keys(r), ['omega0', 'v', 'omegaPeak', 'vMax', 'bandwidth'])
  assert.equal(r.omega0.tex, '\\omega_0=\\frac{eB}{m}')
  assert.equal(r.v.tex, 'v=\\frac{eE}{\\sqrt{k^2+(m\\omega-eB)^2}}')
  assert.equal(r.omegaPeak.tex, '\\omega_{\\rm p}=\\frac{eB}{m}')
  assert.equal(r.vMax.tex, 'v_{\\max}=\\frac{eE}{k}')
  assert.ok(r.bandwidth.tex?.includes('\\frac{2k}{m}'))
  assert.ok(r.bandwidth.tex?.includes('eB<k'))
  assert.ok(Object.values(r).every((a) => a.value === undefined))
})

test('中文量纲解析并换算单位，峰值功率、阈值区间和指定角速度速率独立可求', () => {
  const input = fixed
    .replace('2kg', '2000g')
    .replace('4T', '4000mT')
    .replace('5V/m', '5N/C')
    .replace('3kg/s', '3N·s/m')
  const r = answers(
    input + '求稳态线速度。求电场做功的功率。求最大输入功率。功率不低于峰值的20%，求角速度范围和带宽。',
  )
  assert.equal(r.v.value, 3)
  assert.equal(r.P.value, 27)
  assert.equal(r.PMax.value, 75)
  assert.equal(r.omega1.value, 3)
  assert.equal(r.omega2.value, 9)
  assert.equal(r.bandwidth.value, 6)
})

test('改变符号、正负号与旋向，不能从粒子名称猜测共振', () => {
  const input = problem
    .replace('电子', '正离子')
    .replace('质量为 m', '质量为 M')
    .replace('大小 e', '大小 q')
    .replace('kv', 'βv')
  const r = answers(input + '求稳态线速度。功率不小于最大功率的四分之一，求带宽。')
  assert.ok(r.v.tex?.includes('(M\\omega+qB)'))
  assert.ok(r.v.tex?.includes('\\beta^2'))
  const reversed = answers(input.replace('顺时针', '逆时针') + '求稳态线速度。')
  assert.ok(reversed.v.tex?.includes('(M\\omega-qB)'))
})

test('科学计数值和 LaTeX 符号输入，缺少驱动角速度时保留速率式', () => {
  const input = String.raw`负离子质量 m=2·10^{-3}kg，电荷量大小 q=3mC，匀强磁场B=4T垂直纸面向里，顺时针旋转电场E=5V/m，阻力 f=\beta v，\beta=0.003kg/s，求稳态速率。求共振角速度。求半功率带宽。`
  const r = answers(input)
  assert.equal(r.v.value, undefined)
  near(r.omegaPeak.value!, 6)
  near(r.bandwidth.value!, 3)
})

test('附加约束、变量冲突、量纲错误与缺条件不猜测', () => {
  const variations = [
    fixed.replace('顺时针', ''),
    fixed.replace('向里', ''),
    fixed.replace('向里', '向里或向外'),
    fixed.replace('q=-3C', 'q=3C'),
    fixed.replace('q=-3C', '正离子q=-3C'),
    fixed.replace('4T', '4m/s'),
    fixed.replace('5V/m', '5N'),
    fixed.replace('k=3kg/s', 'k=-3kg/s'),
    fixed.replace('f=kv', 'f=kv²'),
    fixed.replace('f=kv', 'f=kv+F'),
    fixed.replace('f=kv', 'f与速度同向，f=kv'),
    fixed.replace('匀强磁场', '非匀强磁场'),
    fixed.replace('顺时针', '顺时针或逆时针'),
    fixed + '考虑重力。',
    fixed + '另有匀强电场。',
    fixed + '磁场随时间变化。',
    fixed + '其中B=8T。',
    fixed + 'F=3N。',
    fixed + '求带宽。',
  ]
  for (const t of variations) assert.throws(() => parseResonance(t + '求稳态速率。'), t)
  assert.equal(parseResonance('粒子垂直进入匀强磁场，求半径。'), null)
  const extra = parseResonance(problem + '求稳态速率。再求旋转半径。')
  assert.equal(extra?.missing.length, 1)
  assert.equal(extra?.answers.length, 1)
})

test('可单独询问不同功率比例的频带端点，阻力系数与电荷量支持直接数值', () => {
  const q =
    '带正电的粒子质量2kg，电荷+3C。匀强磁场4T垂直纸面向外，顺时针旋转电场幅值5V/m。阻力与速度成正比，比例系数3kg/s。稳态时，求功率不低于最大功率五分之一的角速度范围。'
  const r = answers(q)
  assert.deepEqual(Object.keys(r), ['omega1', 'omega2'])
  near(r.omega1.value!, 3)
  near(r.omega2.value!, 9)
  const a = answers(fixed + String.raw`当 P \ge 0.2P_{max} 时，求 |\omega_2-\omega_1|。`)
  near(a.bandwidth.value!, 6)
})
