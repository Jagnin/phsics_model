import test from 'node:test'
import { strict as assert } from 'node:assert'
import { constrained, collide, type Row } from '../src/core/constraintKernel'

function near(value: number, expected: number, eps = 1e-10) {
  assert.ok(Math.abs(value - expected) <= eps * Math.max(1, Math.abs(expected)), `${value} ≠ ${expected}`)
}
function check(values: number[], expected: number[]) {
  assert.equal(values.length, expected.length)
  values.forEach((v, i) => near(v, expected[i]))
}
function chain(n: number, restitution = 0): Row[] {
  return Array.from({ length: n - 1 }, (_, k) => ({
    id: `接触${k}`,
    restitution,
    j: Array.from({ length: n }, (_, i) => (i === k ? -1 : i === k + 1 ? 1 : 0)),
  }))
}

test('约束核 · 无约束平动与转动，空碰撞不改变输入速度', () => {
  check(constrained([2, 0.1], [8, -1], []).a, [4, -10])
  const v = [-4.1, 0.07]
  const after = collide([0.031, 0.1], v, [])
  assert.deepEqual(after, { v, lambda: [], loss: 0, residual: 0 })
  assert.notEqual(after.v, v)
})

test('约束核 · 三十度坡面的法向投影，向外拉起后自动释放', () => {
  const c = Math.sqrt(3) / 2
  const rows = [{ id: '坡面', j: [-0.5, c] }]
  const r = constrained([2, 2], [0, -20], rows)
  check(r.a, [-5 * c, -2.5])
  check(r.lambda, [20 * c])
  check(constrained([2, 2], [0, 2], rows).lambda, [0])
})

test('约束核 · 圆弧法向加速度偏置，向心外力过大导致松绳', () => {
  const rows = [{ id: '细绳', j: [-1, 0], bias: -(4 ** 2) / 2 }]
  const r = constrained([3, 3], [0, 0], rows)
  check(r.a, [-8, 0])
  check(r.lambda, [24])
  check(constrained([3, 3], [-30, 0], rows).lambda, [0])
  check(collide([3, 3], [0, 4], rows).lambda, [0])
})

test('约束核 · 双向连杆传递有符号反力与冲量', () => {
  const joint = [{ id: '杆', j: [-1, 1], bilateral: true }]
  const r = constrained([2, 3], [0, 15], joint)
  check(r.a, [3, 3])
  check(r.lambda, [-6])
  const c = collide([1, 2], [0, 3], joint)
  check(c.v, [2, 2])
  check(c.lambda, [-2])
  near(c.loss, 3)
})

test('约束核 · 五层堆叠物的地面压力与四层相互作用力', () => {
  const m = [1, 2, 3, 4, 5],
    rows = [{ id: '地基', j: [1, 0, 0, 0, 0] }, ...chain(5)]
  const drive = m.map((x) => -10 * x)
  const r = constrained(m, drive, rows)
  check(
    r.a,
    m.map(() => 0),
  )
  check(r.lambda, [150, 140, 120, 90, 50])
  drive[4] = 5
  const lifted = constrained(m, drive, rows)
  check(lifted.a, [0, 0, 0, 0, 1])
  check(lifted.lambda, [100, 90, 70, 40, 0])
})

test('约束核 · 一、二、三股绳的统一张力，改变坐标单位不改变物体运动', () => {
  const T = 720 / 49
  for (const scale of [1, 1e-8, 1e6]) {
    const r = constrained([2, 3, 4], [-20, -30, 40], [{ id: '复合绳', j: [1, 2, -3].map((x) => x * scale) }])
    check(r.a, [-10 + T / 2, -10 + (2 * T) / 3, 10 - (3 * T) / 4])
    near(r.lambda[0] * scale, T)
    near(r.residual, 0)
  }
})

test('约束核 · 有惯量滑轮两端张力不等，角加速度满足力矩平衡', () => {
  const r = constrained(
    [2, 3, 0.5],
    [20, 30, 0],
    [
      { id: '左', j: [-1, 0, -0.5] },
      { id: '右', j: [0, -1, 0.5] },
    ],
  )
  check(r.a, [-10 / 7, 10 / 7, 20 / 7])
  check(r.lambda, [160 / 7, 180 / 7])
})

test('约束核 · 三球同时碰撞，原静止接触对获得冲量但不产生额外反弹', () => {
  const r = collide([1, 1, 1], [3, 0, 0], chain(3, 1))
  check(r.v, [-1, 2, 2])
  check(r.lambda, [4, 2])
  near(r.loss, 0)
})

test('约束核 · 六车五个接触同时压缩，恢复系数 0.5，行序不影响结果', () => {
  const rows = chain(6, 0.5)
  const m = [1, 1, 1, 1, 1, 1],
    v = [5, 3, 1, -1, -3, -5],
    order = [1, 3, 4, 0, 2]
  const r = collide(
    m,
    v,
    order.map((i) => rows[i]),
  )
  check(
    r.v,
    v.map((x) => -0.5 * x),
  )
  check(
    r.lambda,
    order.map((i) => [7.5, 12, 13.5, 12, 7.5][i]),
  )
  near(r.loss, 26.25)
  near(r.residual, 0)
})

test('约束核 · 异质量多车链与各不相同的恢复系数', () => {
  const m = [1, 4, 2, 3],
    v = [6, 4, 3, -1],
    e = [0.1, 0.7, 0.25]
  const rows = chain(4).map((r, i) => ({ ...r, restitution: e[i] }))
  // 动量为 25，末速度相对第一辆依次增加 0、0.2、0.9、1.9。
  const base = (25 - 4 * 0.2 - 2 * 0.9 - 3 * 1.9) / 10
  const post = [base, base + 0.2, base + 0.9, base + 1.9]
  const r = collide(m, v, rows)
  check(r.v, post)
  near(
    r.loss,
    m.reduce((s, x, i) => s + (x * (v[i] ** 2 - post[i] ** 2)) / 2, 0),
  )
})

test('约束核 · 原先分离的接触对只防穿透，不沿用另一对的反弹速度', () => {
  const rows = chain(3)
  rows[1].restitution = 1
  const r = collide([1, 1, 1], [5, 0, 1], rows)
  check(r.v, [2, 2, 2])
  check(r.lambda, [3, 1])
  near(r.loss, 7)
  const f = collide([1, 1, 1], [5, 0, 10], rows)
  check(f.v, [2.5, 2.5, 10])
  check(f.lambda, [2.5, 0])
})

test('约束核 · 两车刚接后和第三车弹性碰撞，刚接保持同速', () => {
  const rows = chain(3, 1)
  rows[0] = { id: '刚接', j: [-1, 1, 0], bilateral: true }
  const r = collide([2, 1, 1], [2, 2, 0], rows)
  check(r.v, [1, 1, 3])
  check(r.lambda, [2, 3])
  near(r.loss, 0)
})

test('约束核 · 杆端偏心冲击同时改变质心速度与角速度', () => {
  const r = collide([2, 2, 1], [3, -2, -1], [{ id: '杆端', j: [0, 1, 1], restitution: 0.5 }])
  check(r.v, [3, -0.5, 2])
  check(r.lambda, [3])
  near(r.loss, 2.25)
})

test('约束核 · 杆的两个端点同时落地，冲量按力臂分配', () => {
  const r = collide(
    [2, 2, 1],
    [3, -3, 1],
    [-1, 1].map((d) => ({ id: `端点${d}`, j: [0, 1, d], restitution: 0.5 })),
  )
  check(r.v, [3, 1.5, -0.5])
  check(r.lambda, [5.25, 3.75])
  near(r.loss, 0.75 * (9 + 0.5))
})

test('约束核 · 二维斜碰保持切向速度，法向冲量由约化质量决定', () => {
  const r = collide(
    [2, 2, 3, 3],
    [4, 2, -1, 2],
    [{ id: '球面', j: [-0.6, -0.8, 0.6, 0.8], restitution: 0.5 }],
  )
  check(r.v, [2.38, -0.16, 0.08, 3.44])
  check(r.lambda, [5.4])
  near(r.loss, 4.05)
})

test('约束核 · 非正交多点恢复条件导致动能增加时拒算', () => {
  const rows = [
    { id: '左', j: [1, 0], restitution: 1 },
    { id: '右', j: [-4, 3], restitution: 1 },
  ]
  assert.throws(() => collide([1, 1], [-1, -1], rows), /动能增加/)
})

test('约束核 · 主动集退出与相依半空间被更严格的边界替换', () => {
  for (const d of [0, 0.1]) {
    const r = constrained(
      [1, 1, 1],
      [0, 0, 0],
      [
        { id: '斜界', j: [1, 1, d], bias: -1.8 },
        { id: '横', j: [1, 0, 0], bias: -1 },
        { id: '纵', j: [0, 1, 0], bias: -1 },
      ],
    )
    check(r.a, [1, 1, 0])
    check(r.lambda, [0, 1, 1])
  }
})

test('约束核 · 两车同向高速行驶，仍可解析小相对速度与微小耗散', () => {
  const speed = 1e9,
    d = 1 / 1024
  const r = collide([1, 3], [speed + d, speed], chain(2))
  near(r.v[0] - speed, d / 4)
  near(r.v[1] - speed, d / 4)
  near(r.lambda[0], (3 * d) / 4)
  near(r.loss, (3 * d * d) / 8, 1e-16)
})

test('约束核 · 独立构造 48 个自由度与 24 条混合约束的精确解', () => {
  const m = Array.from({ length: 48 }, (_, i) => 1 + (i % 7))
  const a = m.map((_, i) => Math.sin(i))
  const lambda = Array.from({ length: 24 }, (_, k) => (k % 4 === 0 ? 0 : k % 4 === 1 ? -1 : k + 1))
  const rows = lambda.map((p, k) => {
    const j = m.map((_, i) => (i < 24 ? Number(i === k) : 0.15 * Math.sin(3 * k + i)))
    const bias = (p === 0 ? 1 : 0) - j.reduce((s, x, i) => s + x * a[i], 0)
    return { id: `混合${k}`, j, bias, bilateral: p < 0 }
  })
  const drive = m.map((x, i) => x * a[i] - rows.reduce((s, r, k) => s + r.j[i] * lambda[k], 0))
  const r = constrained(m, drive, rows)
  check(r.a, a)
  check(r.lambda, lambda)
  near(r.residual, 0)
})

test('约束核 · 拒绝冲突、重复受力、近奇异约束，不误拒严格松弛的重复方向', () => {
  const first = { id: 'A', j: [1, 0], bias: -1 }
  for (const row of [
    { j: [1, 0], bias: -1 },
    { j: [-1, 0], bias: -1 },
    { j: [1, 1e-7], bias: -1 },
  ]) {
    assert.throws(() => constrained([1, 1], [0, 0], [first, { ...row, id: 'B' }]), /约束存在/)
  }
  check(constrained([1, 1], [0, 0], [first, { id: 'B', j: [1, 0], bias: -0.5 }]).lambda, [1, 0])
  assert.throws(() => collide([1, 1], [2, 1], [...chain(2), { id: '重复', j: [-2, 2] }]), /约束存在/)
})

test('约束核 · 质量、惯量、维度、非有限值、零法向和恢复系数校验', () => {
  for (const m of [0, -1, NaN, Infinity]) assert.throws(() => constrained([m], [0], []), /正数/)
  assert.throws(() => collide([1, 1], [0], []), /维数/)
  assert.throws(() => collide([1], [NaN], []), /量级/)
  const row = { id: 'A', j: [1] }
  assert.throws(() => collide([1], [0], [row, row]), /唯一/)
  assert.throws(() => collide([1], [0], [{ ...row, j: [0] }]), /不能为零/)
  assert.throws(() => collide([1], [0], [{ ...row, restitution: 1.1 }]), /恢复系数/)
})
