import assert from 'node:assert/strict'
import test from 'node:test'
import katex from 'katex'
import {
  parseVelocityLoop,
  solveVelocityLoop,
  type VelocityLoopInput,
} from '../src/core/exam/velocityLoop.ts'

const near = (a: number, b: number, tol = 1e-10) =>
  assert.ok(Math.abs(a - b) < tol * Math.max(1, Math.abs(b)), `${a} vs ${b}`)
const standard: VelocityLoopInput = {
  mass: 2,
  charge: 3,
  separation: 4,
  startVy: -5,
  farVy: -10,
  farSide: 1,
  homeSide: -1,
}
test('有量纲逆推 · 第 n 次到达两边界，计时起点不算入磁区', () => {
  const r = solveVelocityLoop(standard)
  near(r.electricY, -6.25)
  near(r.far.Bz, -0.625)
  near(r.home.Bz, -1.25)
  near(r.far.radius, 32 / 3)
  near(r.home.radius, 8 / 3)
  near(r.drift, 16)
  for (const n of [1, 2, 7, 134]) {
    const c = r.crossing('home', n),
      d = r.crossing('far', n)
    near(c.x, (4 * n + 4 / 3) * 4)
    near(c.y, 0)
    near(c.time, (((6 * n - 2) * Math.PI + 4 * n) * 4) / 15)
    near(d.x, 16 * (n - 1))
    near(d.y, -4)
    near(d.time, 8 / 15 + (n - 1) * (16 / 15 + (8 * Math.PI) / 5))
  }
})

// Independent forward model: integrate the Lorentz ODE at uniform time
// increments. The expected period and drift never enter the integrator.
function verifyForward(input: VelocityLoopInput) {
  const f = solveVelocityLoop(input)
  let x = 0,
    y = 0,
    t = 0,
    vx = 0,
    vy = input.startVy
  const qOverM = input.charge / input.mass
  const a = qOverM * f.electricY
  const traverse = (v: number) => {
    const dt = (v - vy) / a
    assert.ok(dt > 0)
    y += (dt * (v + vy)) / 2
    vy = v
    t += dt
  }
  const orbit = (Bz: number, side: number) => {
    const omega = qOverM * Bz
    const dt = Math.PI / Math.abs(omega) / 1600
    const c = Math.cos(omega * dt),
      s = Math.sin(omega * dt)
    // Midpoint quadrature for dx,dy, with a half rotation at the midpoint.
    const h = Math.sin((omega * dt) / 2),
      k = Math.cos((omega * dt) / 2)
    for (let i = 0; i < 1600; i++) {
      const mx = k * vx + h * vy,
        my = k * vy - h * vx
      assert.ok(mx * side > 0)
      x += dt * mx
      y += dt * my
      ;[vx, vy] = [c * vx + s * vy, c * vy - s * vx]
      t += dt
    }
    near(vx, 0)
  }
  for (let n = 1; n <= 3; n++) {
    traverse(input.farVy)
    const far = f.crossing('far', n)
    near(x, far.x, 3e-7)
    near(y, far.y)
    near(t, far.time)
    orbit(f.far.Bz, input.farSide)
    traverse(-input.startVy)
    const home = f.crossing('home', n)
    near(x, home.x, 3e-7)
    near(y, home.y)
    near(t, home.time)
    orbit(f.home.Bz, input.homeSide)
    near(vy, input.startVy)
  }
}
test('正向积分复核 · 不同质量、速度、电荷、入射方向与半圆的组合', () => {
  for (const orientation of [-1, 1])
    for (const charge of [-1.6, 4])
      for (const ratio of [0.25, 1.5, 3])
        for (const side of [1, -1] as const) {
          verifyForward({
            ...standard,
            mass: 4.8,
            separation: 2.5,
            charge,
            startVy: orientation * 8,
            farVy: orientation * 8 * ratio,
            farSide: side,
            homeSide: ratio === 3 ? side : 1,
          })
        }
})
test('有量纲计算拒绝无效边界、零速、掉头、零电荷和错误圈数', () => {
  for (const p of [
    { mass: 0 },
    { charge: 0 },
    { startVy: 0 },
    { farVy: 1 },
    { farVy: -5 },
    { separation: -1 },
    { farVy: NaN },
  ])
    assert.throws(() => solveVelocityLoop({ ...standard, ...p }))
  assert.throws(() => solveVelocityLoop(standard).crossing('far', 1.5))
})

const text =
  '粒子质量为M，带电量−Q，不计重力。在y=0与y=L之间设沿y轴的匀强电场，上侧为磁区Ⅱ，下侧为磁区Ⅰ，均为垂直纸面的匀强磁场。t=0从原点以u沿y轴正方向进入电场。速度图(vx,vy)的动点匀速循环，从(0,u)直线至(0,3u)，沿逆时针半圆至(0,-3u)，沿直线至(0,-u)，沿顺时针半圆回到起点。求（1）电场强度与方向（2）磁感应强度及方向（3）每次从电场进入磁区Ⅰ的位置与时刻。'
function read(s: string) {
  const r = parseVelocityLoop(s)
  assert.ok(r)
  assert.deepEqual(r.missing, [])
  for (const row of [...r.steps, ...r.answers])
    if (row.tex) katex.renderToString(row.tex, { strict: 'error', throwOnError: true })
  return Object.fromEntries(r.answers.map((a) => [a.key, a]))
}
test('负电荷沿正 y 方向，交换磁区编号，分别由旋向确定两段向左的横移', () => {
  const a = read(text)
  assert.deepEqual(Object.keys(a), ['E', 'B1', 'B2', 'position', 'time'])
  assert.match(a.E.label, /负/)
  assert.match(a.E.tex!, /4Mu\^2/)
  assert.match(a.B1.label, /向里/)
  assert.match(a.B2.label, /向外/)
  assert.match(a.B2.tex!, /3QL/)
  assert.match(a.position.tex!, /-10n\+1/)
  assert.match(a.time.tex!, /4n-1/)
})
test('分数倍率减速与翻转半圆，直接求指定次数进入另一磁区的事件', () => {
  const v = text
    .replace('−Q', '+Q')
    .replaceAll('3u', 'u/2')
    .replace('逆时针', '右')
    .replace('顺时针', '左')
    .replace('每次从电场进入磁区Ⅰ', '第3次从电场进入磁区Ⅱ')
  const a = read(v)
  assert.match(a.E.label, /负/)
  assert.match(a.B1.label, /向外/)
  assert.match(a.B2.label, /向外/)
  assert.match(a.position.tex!, /-8L,L/)
  assert.match(a.time.tex!, /24\\pi\+20/)
  const first = read(v.replace('第3次', '第1次'))
  assert.match(first.position.tex!, /0,L/)
  assert.doesNotMatch(first.time.tex!, /\\pi/)
})
test('有序标签和完整起点闭合、坐标轴、不同速率及符号写法', () => {
  const t = text
    .replace('速度图(vx,vy)', '以横轴 vₓ、纵轴 vᵧ 描述速度')
    .replace('从(0,u)', '从a(0,u)')
    .replaceAll('3u', '3/2u')
    .replace('逆时针', '左')
    .replace('顺时针', '左')
    .replace('回到起点', '回到a(0,u)')
  const a = read(t)
  assert.match(a.E.tex!, /5Mu\^2/)
  assert.match(a.B2.tex!, /12QL/)
})
test('推断仅在条件充分时生效，遗漏与矛盾均停止', () => {
  assert.equal(parseVelocityLoop('在匀强磁场中运动半周，求半径'), null)
  for (const [a, b] of [
    ['−Q', 'Q'],
    ['沿y轴正方向', '沿y轴负方向'],
    ['y=L', 'y=−L'],
    ['不计重力', '计重力'],
    ['匀速循环', '循环'],
    ['(0,-3u)', '(0,-2u)'],
    ['(0,-u)', '(u,-u)'],
    ['(0,3u)', '(0,u)'],
    ['(0,3u)', '(0,-3u)'],
    ['(0,3u)', '(0,3v)'],
    ['逆时针半圆', '半圆'],
    ['逆时针半圆', '逆时针的右半圆'],
    ['下侧为磁区Ⅰ', '下侧为磁区Ⅱ'],
    ['下侧为磁区Ⅰ', ''],
    ['逆时针', '磁区Ⅰ的逆时针'],
    ['每次从电场进入磁区Ⅰ', '每次从磁区Ⅰ进入电场'],
    ['时刻', '时刻及路程'],
    ['垂直纸面', '不垂直纸面'],
    ['t=0', 't=1'],
    ['从原点', '从另一点'],
  ]) {
    assert.throws(() => parseVelocityLoop(text.replace(a, b)), a)
  }
})

test('更换边界、质量和电荷符号，另给 SI 数值时可直接求场强及指定时刻', () => {
  const values = '取 M=2kg，Q=4C，L=8m，u=4m/s。'
  const given = text
    .replace('上侧为磁区Ⅱ，下侧为磁区Ⅰ', '上下两侧分别为Ⅱ、Ⅰ')
    .replace('求（1）', values + '求（1）')
    .replace('每次', '第1次')
  const a = read(given)
  near(a.E.value!, 4)
  near(a.B1.value!, 1)
  near(a.B2.value!, 1 / 3)
  near(a.time.value!, 2 + 1.5 * Math.PI)
  assert.equal(a.time.unit, 's')
  assert.match(a.position.tex!, /\(-36,0\)/)
  for (const changed of [
    given.replace('8m', '8s'),
    given.replace('4C', '-4C'),
    given.replace('2kg', '2g'),
    given.replace('Q=4C，', ''),
    given.replace('8m', '8m，L=10m'),
  ])
    assert.throws(() => parseVelocityLoop(changed))
})
test('不能忽略重复朝向或同一轨迹内相互矛盾的几何位置', () => {
  for (const row of [
    text.replace('沿y轴', '沿+y轴'),
    text.replace('进入磁区Ⅰ', '进入上方磁区Ⅰ'),
    text.replace('原点', '别处').replace('沿逆时针', '圆心在原点沿逆时针'),
    text.replace('沿逆时针', '圆心不在原点沿逆时针'),
  ])
    assert.throws(() => parseVelocityLoop(row))
  const valid = read(text.replace('沿y轴', '沿-y轴').replace('沿y轴正方向', '沿+y轴'))
  assert.match(valid.E.label, /负/)
})
