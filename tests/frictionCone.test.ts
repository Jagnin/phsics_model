import test from 'node:test'
import { strict as assert } from 'node:assert'
import { solveCone, type ConeContact } from '../src/core/frictionCone'

const near = (a: number, b: number, eps = 2e-9) => {
  assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `实测 ${a}，应为 ${b}`)
}
function same(a: number[], b: number[]) {
  assert.equal(a.length, b.length)
  b.forEach((x, i) => near(a[i], x))
}
const I = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]
const mul = (W: number[][], x: number[]) => W.map((row) => row.reduce((s, a, i) => s + a * x[i], 0))
const repeat = (v: number[], n = 4) => Array.from({ length: n }, () => v).flat()

// Reconstruct all three velocities or accelerations in physical units and
// test normal complementarity, circular bounds, and the direction of friction.
function resolve(W: number[][], b: number[], law: ConeContact[]) {
  const { lambda: l, residual } = solveCone(W, b, law)
  assert.ok(residual < 1e-8)
  const y = mul(W, l).map((x, i) => x + b[i])
  law.forEach(({ mu, staticMu = mu, slide }, k) => {
    const i = k * 3,
      p = l[i],
      f = Math.hypot(l[i + 1], l[i + 2])
    assert.ok(p >= 0 && y[i] >= -1e-8)
    near(p * y[i], 0, 1e-7)
    assert.ok(f <= staticMu * p + 1e-8)
    const [u, v] = slide && Math.hypot(...slide) ? slide : [y[i + 1], y[i + 2]]
    const speed = Math.hypot(u, v)
    if (speed > 1e-7) {
      near(l[i + 1], (-mu * p * u) / speed, 1e-8)
      near(l[i + 2], (-mu * p * v) / speed, 1e-8)
    }
  })
  return { l, y }
}

test('摩擦锥 01 · 无接触与主动分离不会产生吸力或切向冲量', () => {
  assert.deepEqual(solveCone([], [], []), { lambda: [], residual: 0 })
  same(resolve(I, [3, -10, 8], [{ mu: 0.5 }]).l, [0, 0, 0])
  same(resolve(I, [0, 8, 4], [{ mu: 1, slide: [1, 0] }]).l, [0, 0, 0])
})

test('摩擦锥 02 · 已知滑速给定摩擦方向，即便切向加速度恰与滑速相反', () => {
  const { l, y } = resolve(I, [-10, -3, -4], [{ mu: 0.5, staticMu: 0.8, slide: [3, 4] }])
  same(l, [10, -3, -4])
  same(y, [0, -6, -8])
})

test('摩擦锥 03 · 静止到起滑，临界值用最大静摩擦，起滑后改用动摩擦', () => {
  for (const magnitude of [0, 4, 5, 5.001, 8]) {
    const { l } = resolve(
      I,
      [-10, 0.6 * magnitude, 0.8 * magnitude],
      [{ mu: 0.3, staticMu: 0.5, slide: [0, 0] }],
    )
    const expected = magnitude <= 5 ? magnitude : 3
    same(l, [10, -0.6 * expected, -0.8 * expected])
  }
})

test('摩擦锥 04 · 正碰恢复与斜向滑动，一次求得法向和切向冲量', () => {
  // 质量 2 kg 的实心球撞地，入射法速 2 m/s，e=0.5，切向有效逆质量 7/(2m)。
  const W = [
    [0.5, 0, 0],
    [0, 1.75, 0],
    [0, 0, 1.75],
  ]
  const s = resolve(W, [-3, 3, 4], [{ mu: 0.25 }])
  same(s.l, [6, -0.9, -1.2])
  same(s.y, [0, 1.425, 1.9])
  const stop = resolve(W, [-3, 0.7, -1.4], [{ mu: 0.25 }])
  same(stop.l, [6, -0.4, 0.8])
  same(stop.y, [0, 0, 0])
})

test('摩擦锥 05 · 法向与两切向混合，摩擦反向于求解后的切向量', () => {
  const W = [
    [2, 0.2, 0.4],
    [0.2, 3, 0.5],
    [0.4, 0.5, 1.5],
  ]
  const expected = [4, -1.2, -1.6],
    target = [0, 3, 4]
  const free = mul(W, expected).map((x, i) => target[i] - x)
  const r = resolve(W, free, [{ mu: 0.5 }])
  same(r.l, expected)
  same(r.y, target)
})

test('摩擦锥 06 · 摩擦为零时，非零切向偏置仍不得影响法向载荷', () => {
  const W = [
    [2, 1, 0],
    [1, 3, 0],
    [0, 0, 2],
  ]
  same(resolve(W, [-4, 17, -6], [{ mu: 0 }]).l, [2, 0, 0])
  same(resolve(W, [-4, -2, 0], [{ mu: 0, staticMu: 0.5 }]).l, [2, 0, 0])
})

// For two contacts the scalar 2×2 matrix below acts identically in all
// three axes. It is independent of any implementation contact builder.
function paired(a: number, b: number, d: number) {
  return Array.from({ length: 6 }, (_, i) =>
    Array.from({ length: 6 }, (_, j) =>
      i % 3 !== j % 3 ? 0 : i < 3 && j < 3 ? a : i >= 3 && j >= 3 ? d : b,
    ),
  )
}

test('摩擦锥 07 · 两层货箱压在地板上，上层外力经静摩擦传到底层', () => {
  const W = paired(1, -1, 2)
  const b = [-10, 0, 0, 0, 1.2, 1.6]
  same(resolve(W, b, [{ mu: 0.5 }, { mu: 0.25 }]).l, [20, -1.2, -1.6, 10, -1.2, -1.6])
  same(resolve(W, b, [{ mu: 0.5 }, { mu: 0.1, staticMu: 0.15 }]).l, [20, -0.6, -0.8, 10, -0.6, -0.8])
})

test('摩擦锥 08 · 同时闭合两点中一处被另一处的反力推开', () => {
  const { l, y } = resolve(paired(1, 0.5, 1), [-2, 0, 0, -0.5, 0, 0], [{ mu: 0.5 }, { mu: 0.5 }])
  same(l, [2, 0, 0, 0, 0, 0])
  same(y, [0, 0, 0, 0.5, 0, 0])
})

test('摩擦锥 09 · 完全重合的冗余接触对称分载，不需要虚构接触弹性', () => {
  const { l } = resolve(paired(1, 1, 1), repeat([-10, 0, 4], 2), [{ mu: 0.3 }, { mu: 0.3 }])
  same(l, repeat([5, 0, -1.5], 2))
})

// Unit-mass cuboid, x/y half-widths a,b and half-height h, +z normal.
// J maps COM velocity and angular velocity to each bottom corner velocity.
function cuboid(a = 0.5, b = 0.5, h = 0.5) {
  const J: number[][] = []
  const corners = [
    [-a, -b],
    [-a, b],
    [a, -b],
    [a, b],
  ]
  for (const [x, y] of corners) J.push([0, 0, 1, y, -x, 0], [1, 0, 0, 0, -h, -y], [0, 1, 0, h, 0, x])
  const inv = [1, 1, 1, 3 / (b * b + h * h), 3 / (a * a + h * h), 3 / (a * a + b * b)]
  const W = J.map((row) => J.map((col) => col.reduce((s, x, i) => s + row[i] * x * inv[i], 0)))
  return { W, corners }
}
const four = Array.from({ length: 4 }, () => ({ mu: 0.35, staticMu: 0.5 }))

test('摩擦锥 10 · 方块平放四点支持，法向力均等且无自平衡虚假摩擦力', () => {
  same(resolve(cuboid().W, repeat([-10, 0, 0]), four).l, repeat([2.5, 0, 0]))
})

test('摩擦锥 11 · 四角临界静摩擦，支持力偏心且位于正圆锥边界', () => {
  const { W, corners } = cuboid()
  const { l, y } = resolve(W, repeat([-10, 3, 4]), four)
  same(y, Array(12).fill(0))
  let sum = 0,
    cx = 0,
    cy = 0
  corners.forEach(([x, y], i) => {
    const p = l[3 * i]
    near(l[3 * i + 1], -0.3 * p)
    near(l[3 * i + 2], -0.4 * p)
    sum += p
    cx += x * p
    cy += y * p
  })
  near(sum, 10)
  near(cx, 1.5)
  near(cy, 2)
})

test('摩擦锥 12 · 超过静摩擦上限后发生整体滑动，左右分载保持镜面对称', () => {
  const { W } = cuboid(),
    free = repeat([-10, 6, 0])
  const { l, y } = resolve(W, free, four)
  // 总压力 10 N，地面切向力 −3.5 N，力矩平衡要求两侧支持力之差为 3.5 N。
  const expected = [1.625, 1.625, 3.375, 3.375].flatMap((p) => [p, -0.35 * p, 0])
  same(l, expected)
  same(y, repeat([0, 2.5, 0]))
  const order = [3, 0, 2, 1].flatMap((k) => [3 * k, 3 * k + 1, 3 * k + 2])
  const permuted = order.map((i) => order.map((j) => W[i][j]))
  same(
    resolve(permuted, free, four).l,
    order.map((i) => expected[i]),
  )
})

test('摩擦锥 13 · 高块绕右下棱翻转，左侧两点同时离地', () => {
  const { W } = cuboid(0.5, 0.5, 1)
  // 右棱转动惯量为 5/3，外力矩 8−5=3，角加速度 1.8。
  const { l, y } = resolve(
    W,
    repeat([-10, 8, 0]),
    four.map(() => ({ mu: 0.3, staticMu: 0.8 })),
  )
  same(l, [...repeat([0, 0, 0], 2), ...repeat([5.45, -3.1, 0], 2)])
  same(y, [...repeat([1.8, 0, 0], 2), ...repeat([0, 0, 0], 2)])
})

test('摩擦锥 14 · 已绕竖直轴自旋的方块，各角滑向不同但减速力矩同向', () => {
  const { W, corners } = cuboid()
  const law = corners.map(([x, y]): ConeContact => ({ mu: 0.2, slide: [-y, x] }))
  const { l } = resolve(W, repeat([-10, 0, 0]), law)
  let torque = 0
  corners.forEach(([x, y], i) => {
    near(l[3 * i], 2.5)
    torque += x * l[3 * i + 2] - y * l[3 * i + 1]
  })
  near(torque, -Math.SQRT2)
})

test('摩擦锥 15 · 接触缩放跨多个数量级，结果按等效质量和入射速度缩放', () => {
  for (const w of [1e-100, 1, 1e100])
    for (const speed of [1e-100, 1, 1e100]) {
      const { lambda } = solveCone(
        I.map((row) => row.map((x) => w * x)),
        [-2 * speed, 3 * speed, 4 * speed],
        [{ mu: 0.5 }],
      )
      same(
        lambda.map((x) => (x * w) / speed),
        [2, -0.6, -0.8],
      )
    }
})

test('摩擦锥 16 · 独立构造多点混合解，含滑动、静止、已知滑速与分离', () => {
  let seed = 893
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 31 - 1
  for (let n = 0; n < 36; n++) {
    const rows = Array.from({ length: 12 }, () => Array.from({ length: 12 }, random))
    const W = rows.map((v, k) => rows.map((w, i) => v.reduce((s, x, j) => s + x * w[j], Number(i === k))))
    const lambda: number[] = [],
      y: number[] = []
    const law = Array.from({ length: 4 }, (_, i): ConeContact => {
      const mu = 0.4 + random() * 0.3,
        p = i === 0 ? 0 : 1 + 0.8 * random(),
        theta = random() * Math.PI
      const u = Math.cos(theta),
        v = Math.sin(theta),
        f = mu * p * (i === 1 ? 0.6 : 1)
      lambda.push(p, -f * u, -f * v)
      y.push(Number(i === 0), i === 1 ? 0 : u, i === 1 ? 0 : v)
      return i === 3 ? { mu, slide: [u, v] } : { mu }
    })
    const b = mul(W, lambda).map((x, i) => y[i] - x)
    const actual = resolve(W, b, law)
    same(actual.y, y)
    same(actual.l, lambda)
  }
})

test('摩擦锥 17 · 未指定切向有效质量时允许零行，法向不可能支撑时拒算', () => {
  const W = [
    [1, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  same(resolve(W, [-1, 0, 0], [{ mu: 0.3 }]).l, [1, 0, 0])
  assert.throws(
    () =>
      solveCone(
        W.map((r) => r.map(() => 0)),
        [-1, 0, 0],
        [{ mu: 0.3 }],
      ),
    /未可靠收敛/,
  )
})

test('摩擦锥 18 · 冲突的相向法线和过大摩擦导致无解时不能输出近似假解', () => {
  assert.throws(
    () => solveCone(paired(1, -1, 1), repeat([-1, 0, 0], 2), [{ mu: 0 }, { mu: 0 }]),
    /未可靠收敛/,
  )
  // 已知正向滑动。法向平衡要求 −1 + (1−0.8×2)λn = 0，不存在正反力。
  assert.throws(
    () =>
      solveCone(
        [
          [1, 0.8, 0],
          [0.8, 1, 0],
          [0, 0, 1],
        ],
        [-1, 0, 0],
        [{ mu: 2, slide: [1, 0] }],
      ),
    /未可靠收敛/,
  )
})

test('摩擦锥 19 · 拒绝非有限、非对称、非半正定矩阵及非法摩擦参数', () => {
  const b = [-2, 0, 0]
  assert.throws(() => solveCone(I, [1], [{ mu: 0.3 }]), /法向分量/)
  for (const W of [
    [
      [1, 0.2, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    [
      [1, 0.8, 0.8],
      [0.8, 1, -0.8],
      [0.8, -0.8, 1],
    ],
    [
      [1, 0, 0],
      [0, NaN, 0],
      [0, 0, 1],
    ],
  ])
    assert.throws(() => solveCone(W, b, [{ mu: 0.3 }]), /半正定/)
  for (const c of [{ mu: -0.1 }, { mu: 0.5, staticMu: 0.4 }, { mu: Infinity }])
    assert.throws(() => solveCone(I, b, [c]), /摩擦因数/)
  assert.throws(() => solveCone(I, b, [{ mu: 0.3, slide: [NaN, 0] }]), /滑动速度/)
})

test('摩擦锥 20 · 互不相连的两个接触相差四十个数量级仍各自满足摩擦律', () => {
  const W = paired(1, 0, 1),
    free = [-2e20, 3e20, 4e20, -2e-20, 3e-20, 4e-20]
  const r = solveCone(W, free, [{ mu: 0.5 }, { mu: 0.5 }])
  same(
    r.lambda.map((x, i) => x / (i < 3 ? 1e20 : 1e-20)),
    repeat([2, -0.6, -0.8], 2),
  )
})

test('摩擦锥 21 · 旋转切面正交基，换回世界坐标后的反力不变', () => {
  const W = [
    [2, 0.2, 0.4],
    [0.2, 3, 0.5],
    [0.4, 0.5, 1.5],
  ]
  const b = [-4, 4, 7]
  const primary = resolve(W, b, [{ mu: 0.5 }]).l
  const R = [
    [1, 0, 0],
    [0, 0.6, -0.8],
    [0, 0.8, 0.6],
  ]
  const Rt = R.map((_, i) => R.map((r) => r[i]))
  const transformed = R.map((row) => mul(R, mul(W, row)))
  const alternate = resolve(transformed, mul(R, b), [{ mu: 0.5 }])
  same(mul(Rt, alternate.l), primary)
})
test('摩擦锥 22 · 同尺寸接触轮换并穿插异常，独立结果和零行不受上次矩阵影响', () => {
  const W = [
    [1, 0.3, -0.2],
    [0.3, 2, 0],
    [-0.2, 0, 1],
  ]
  const b = [-1, 0.2, -0.3],
    c = [{ mu: 0.5 }]
  const out = solveCone(W, b, c)
  const saved = structuredClone(out)
  for (let i = 0; i < 3; i++) {
    assert.throws(
      () =>
        solveCone(
          [
            [1, 0.9, 0],
            [0.9, 0.1, 0],
            [0, 0, 0],
          ],
          b,
          c,
        ),
      /半正定/,
    )
    const normal = solveCone(
      [
        [2, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
      [-6, 0, 0],
      [{ mu: 0 }],
    )
    same(normal.lambda, [3, 0, 0])
    same(solveCone(I, [-1, 3, 4], c).lambda, [1, -0.3, -0.4])
    assert.deepEqual(solveCone(W, b, c), saved)
    assert.deepEqual(out, saved)
  }
})
