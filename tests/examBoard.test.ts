import assert from 'node:assert/strict'
import test from 'node:test'
import katex from 'katex'
import { slideBoard, slopeBoard, wallBoard } from '../src/core/exam/board.ts'

const near = (x: number, y: number) =>
  assert.ok(Math.abs(x - y) <= 1e-10 * Math.max(Math.abs(y), 1), `${x} vs ${y}`)
const load = { boardMass: 2, blockMass: 1, mu: 0.1, g: 10 }
const springboard = { ...load, blockSpeed: 3 }
const slope = {
  boardMass: 4,
  blockMass: 2,
  mu: 0.5,
  g: 10,
  sin: 0.6,
  cos: 0.8,
  angle: 37,
  distance: 1 / 3,
  lightLength: 2,
}
test('有限板长决定是否离板，临界长度时正好共速', () => {
  const exact = slideBoard({ ...springboard, length: 3 })
  assert.equal(exact.exit, false)
  near(exact.relativeAcceleration, -1.5)
  near(exact.slipTime, 2)
  near(exact.heat, 3)
  near(exact.finalBlockSpeed, 1)
  near(exact.finalBoardSpeed, 1)
  const short = slideBoard({ ...springboard, length: 2.25 })
  assert.equal(short.exit, true)
  near(short.heat, 2.25)
  near(short.slipTime, 1)
  near(short.finalBlockSpeed, 2)
  near(short.finalBoardSpeed, 0.5)
})
test('初速相反，块相对板向负方向滑动，按约化质量复核生热', () => {
  const r = slideBoard({ ...load, boardSpeed: 3, blockSpeed: -3, length: 100 })
  near(r.relativeAcceleration, 1.5)
  near(r.finalBoardSpeed, 1)
  near(r.finalBlockSpeed, 1)
  near(r.heat, ((0.5 * 2) / 3) * 36)
  near(r.slipDistance, 12)
})
test('斜面上两物体的公共加速度在求相对运动时抵消', () => {
  const r = slideBoard({ ...slope, blockSpeed: 2, boardSpeed: -1, length: 1 })
  near(r.relativeAcceleration, -6)
  near(r.slipTime, 0.5)
  near(r.slipDistance, 0.75)
  near(r.finalBlockSpeed, 3)
  near(r.finalBoardSpeed, 3)
  near(r.heat, 6)
})
test('光滑接触可匀速通过板端，已共速时没有相滑', () => {
  const r = slideBoard({ ...springboard, mu: 0, length: 6 })
  assert.equal(r.exit, true)
  assert.equal(r.syncDistance, undefined)
  near(r.slipTime, 2)
  near(r.heat, 0)
  const together = slideBoard({ ...springboard, boardSpeed: 3, length: 6 })
  assert.equal(together.exit, false)
  near(together.slipTime, 0)
  near(together.relativeAcceleration, 0)
  near(together.heat, 0)
})
test('双墙间弹性反射，分别验算冲量、板长与累计相滑时间', () => {
  const r = wallBoard(springboard)
  near(r.impulse, 4)
  near(r.minLength, 13 / 3)
  near(r.totalSlipTime, 4)
  near(r.heat, 4.5)
  near(r.wallLoss, 0)
  near(r.ratio, -1 / 3)
})
test('改变载荷、初始同向板速和恢复系数后，用逐碰动量与相对位移独立累加', () => {
  for (const [M, m, u, U, e] of [
    [6, 2, 4, 1, 0.85],
    [1, 3, 5, 1, 0.8],
    [2, 2, 3, 3, 1],
    [3, 1, 5, 0, 0.5],
    [1, 3, 6, 2, 0.6],
  ]) {
    const r = wallBoard({
      boardMass: M,
      blockMass: m,
      blockSpeed: u,
      boardSpeed: U,
      g: 9.8,
      mu: 0.35,
      restitution: e,
    })
    let v = u,
      V = U,
      time = 0,
      offset = 0,
      L = 0,
      loss = 0,
      heat = 0
    const friction = 0.35 * m * 9.8
    for (let n = 0; n < 300; n++) {
      const common = (m * v + M * V) / (m + M)
      const t = Math.abs(m * (common - v)) / friction
      const dx = ((v + common) * t) / 2,
        dX = ((V + common) * t) / 2
      time += t
      offset += dx - dX
      L = Math.max(L, offset)
      heat += friction * Math.abs(dx - dX)
      loss += 0.5 * M * (common * common - (e * common) ** 2)
      v = common
      V = -e * common
      if (Math.abs(common) < 1e-14) break
    }
    near(r.minLength, L)
    near(r.totalSlipTime, time)
    near(r.wallLoss, loss)
    near(r.heat, heat)
  }
})
test('板完全不反弹时墙持续抵板，只需计块的单独制动', () => {
  const r = wallBoard({ ...springboard, restitution: 0 })
  near(r.totalSlipTime, 3)
  near(r.minLength, 3.5)
  near(r.heat, 3.5)
  near(r.wallLoss, 1)
  near(r.impulse, 2)
})
test('斜面先撞板，核对时间、相对位移、热量和更换轻板后的高度', () => {
  const r = slopeBoard(slope)
  near(r.impactSpeed, 2)
  near(r.stopTime, 0.25)
  near(r.slipDistance, 0.8125)
  near(r.heat, 6.5)
  near(r.maxHeight!, 0.6)
  assert.deepEqual(r.missing, [])
})
test('上滑时先共速，之后外力仅沿斜面改变总动量，热量不再增长', () => {
  const r = slopeBoard({ ...slope, boardMass: 5, blockMass: 1, mu: 2 })
  near(r.stopTime, 2 / 9)
  near(r.heat, 20 / 3)
  assert.equal(r.maxHeight, undefined)
  assert.equal(r.missing.length, 1)
})
test('非弹性反射的轻板极限按返回动能变化，原板反弹也变慢', () => {
  const r = slopeBoard({ ...slope, restitution: 0.5 })
  near(r.stopTime, 1 / 8)
  near(r.heat, 8 * (3 / 8 - 3 / 64))
  near(r.maxHeight!, 0.15)
})
test('模型拒绝条件矛盾、初值缺失、三角函数不一致和越界接触', () => {
  assert.throws(() => slideBoard({ ...springboard, length: 0 }), /板长/)
  assert.throws(() => slideBoard({ ...springboard, blockMass: 0, length: 10 }), /质量/)
  assert.throws(() => wallBoard({ ...springboard, blockSpeed: NaN }), /初速度/)
  assert.throws(() => wallBoard({ ...springboard, restitution: 1.1 }), /恢复/)
  assert.throws(() => wallBoard({ ...springboard, mu: 0 }), /摩擦/)
  assert.throws(() => wallBoard({ ...springboard, blockMass: 4, restitution: 0.1 }), /再次碰到/)
  assert.throws(() => slopeBoard({ ...slope, cos: 0.6 }), /正弦/)
  assert.throws(() => slopeBoard({ ...slope, length: 0.8 }), /滑离/)
})
test('三类板块推导与极限分支均可排版', () => {
  for (const r of [
    wallBoard(springboard),
    wallBoard({ ...springboard, restitution: 0 }),
    wallBoard({ ...springboard, blockMass: 3 }),
    slideBoard({ ...springboard, length: 3 }),
    slopeBoard(slope),
    slopeBoard({ ...slope, boardMass: 5, blockMass: 1, mu: 2 }),
  ]) {
    for (const step of r.steps)
      if (step.tex) katex.renderToString(step.tex, { throwOnError: true, strict: 'error' })
  }
})
