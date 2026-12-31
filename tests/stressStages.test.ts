import test from 'node:test'
import { strict as assert } from 'node:assert'
import { solve } from '../src/core/solve'
import type { Action, Body, Link, Rule, Scene, Solution } from '../src/core/types'

const rail = (id: string, x: number, extra: Partial<Body> = {}): Body => ({
  id,
  x,
  y: 0,
  kind: 'rail',
  angle: 0,
  speed: 0,
  mass: 1,
  ...extra,
})
const rope: Link = { kind: 'rope', id: 'R', a: 'A', b: 'B' }
const timed = (id: string, value: number, ...actions: Action[]): Rule => ({
  id,
  when: { kind: 'time', value },
  actions,
})
const near = (actual: number, expected: number, eps = 2e-8) => {
  assert.ok(
    Math.abs(actual - expected) < eps * Math.max(1, Math.abs(expected)),
    `应为 ${expected}，实测 ${actual}`,
  )
}
function exercise(question: string, bodies: Body[], duration: number, extras: Partial<Scene>): Solution {
  const input: Scene = {
    domain: 'dynamics',
    title: '分段组合验证',
    question,
    bodies,
    duration,
    gravity: 10,
    ...extras,
  }
  const saved = JSON.stringify(input)
  const result = solve(input)
  assert.equal(JSON.stringify(input), saved)
  assert.ok(result.stages?.length)
  for (const [i, f] of result.frames.entries()) {
    if (i) assert.ok(f.t > result.frames[i - 1].t)
    for (const p of f.bodies) {
      const m = bodies.find((b) => b.id === p.id)!.mass!
      near(
        p.forces.reduce((s, v) => s + v.fx, 0),
        m * p.ax,
      )
      near(
        p.forces.reduce((s, v) => s + v.fy, 0),
        m * p.ay,
      )
    }
  }
  return result
}
const final = (r: Solution) => r.frames.at(-1)!
function point(r: Solution, i: number, x: number, v: number) {
  near(final(r).bodies[i].x, x)
  near(final(r).bodies[i].vx, v)
}

test('S01 外拉力保持不变，弹簧自然引起松绳、自由运动、再次绷紧及冲量损失', () => {
  // While taut q=sin(t), T=C+sin(t). Write d=sqrt(1-C²). For time τ
  // after release, qA=−C(1+cos(√2 τ))/2−d sin(√2 τ)/√2,
  // qB=−C−dτ+Cτ²/2. Choose C so the first reunion is τ=π/√2.
  const looseDuration = Math.PI / Math.SQRT2
  const ratio = (Math.PI ** 2 / 4 - 1) / looseDuration
  const C = 1 / Math.sqrt(1 + ratio ** 2),
    d = C * ratio
  const off = Math.PI + Math.asin(C),
    on = off + looseDuration,
    after = 0.2
  const common = (C * looseDuration) / 2
  const r = exercise(
    '两个小车以相同初速度出发，前车受恒力，后车接弹簧。绳何时松弛和再次拉紧？',
    [rail('A', 0, { speed: 1 }), rail('B', 3, { speed: 1, force: C })],
    on + after,
    { allowSlack: true, links: [rope, { kind: 'spring', a: 'A', k: 2, extension: C / 2, x: -4, y: 0 }] },
  )
  const loosen = r.stages!.find((p) => p.kind === 'loose')!,
    taut = r.stages!.find((p) => p.kind === 'taut')!
  near(loosen.start, off)
  near(taut.start, on)
  near(taut.loss!, (C * looseDuration - 2 * d) ** 2 / 4)
  for (const f of r.frames) {
    const t = f.t,
      tau = t - off
    const qa =
      t <= off
        ? Math.sin(t)
        : t < on
          ? (-C * (1 + Math.cos(Math.SQRT2 * tau))) / 2 - (d * Math.sin(Math.SQRT2 * tau)) / Math.SQRT2
          : common * Math.sin(t - on)
    const qb = t > off && t < on ? -C - d * tau + (C * tau * tau) / 2 : qa
    near(f.bodies[0].x, qa)
    near(f.bodies[1].x, 3 + qb)
  }
  point(r, 1, 3 + common * Math.sin(after), common * Math.cos(after))
})
test('S02 松绳后外加冲量使两车再次等速，非弹性拉紧后共同振动', () => {
  const off = Math.PI / 2,
    kick = off + Math.PI / Math.SQRT2,
    on = kick + Math.PI / (2 * Math.SQRT2)
  const v = 1 + 1 / Math.PI,
    after = 0.2
  const r = exercise(
    '左车接伸长一米的弹簧，初始绷紧。松绳后向右车施加冲量，再绷紧时速度多大？',
    [rail('A', 0), rail('B', 3)],
    on + after,
    {
      allowSlack: true,
      links: [rope, { kind: 'spring', a: 'A', k: 2, extension: 1, x: -4, y: 0 }],
      events: [timed('kick', kick, { kind: 'impulse', body: 'B', impulse: 3 + 2 / Math.PI })],
    },
  )
  near(r.stages!.find((s) => s.kind === 'loose')!.start, off)
  const taut = r.stages!.find((s) => s.kind === 'taut')!
  near(taut.start, on)
  near(taut.loss!, v * v)
  const pos = -1 + Math.cos(after) / Math.SQRT2 + v * Math.sin(after)
  const vel = -Math.sin(after) / Math.SQRT2 + v * Math.cos(after)
  point(r, 0, pos, vel)
  point(r, 1, 3 + pos, vel)
})
test('S03 同向两次冲量，第一次沿两绳传递，第二次只释放前绳', () => {
  const r = exercise(
    '三车惯性质量为 1、2、3 kg，前车先受 12 N·s 冲量，中间车再受 3 N·s，求三车末速度。',
    [rail('A', 0), rail('B', 3, { mass: 2 }), rail('C', 6, { mass: 3 })],
    1.75,
    {
      allowSlack: true,
      links: [rope, { kind: 'rope', id: 'front', a: 'B', b: 'C' }],
      events: [
        timed('all', 0.5, { kind: 'impulse', body: 'C', impulse: 12 }),
        timed('pair', 1, { kind: 'impulse', body: 'B', impulse: 3 }),
      ],
    },
  )
  point(r, 0, 3.25, 3)
  point(r, 1, 6.25, 3)
  point(r, 2, 8.5, 2)
  assert.deepEqual(r.stages!.at(-1)!.slack, ['front'])
  near(final(r).values['slack.front'], 0.75)
})
test('S04 完全非弹性碰撞后仍受持续推力，约束结合力必须传递压力', () => {
  const r = exercise(
    '两车各 2 kg。后车初速 4 m/s，持续受到 2 N 推力，前车静止，间距 4.5 m。相撞粘连后再运动两秒。',
    [rail('A', 0, { speed: 4, force: 2, mass: 2 }), rail('B', 4.5, { mass: 2 })],
    3,
    { contacts: [{ a: 'A', b: 'B', restitution: 0, stick: true }] },
  )
  const hit = r.stages!.find((s) => s.kind === 'impact')!
  near(hit.start, 1)
  near(hit.loss!, 12.5)
  point(r, 0, 10.5, 3.5)
  point(r, 1, 10.5, 3.5)
})
test('S05 两车绷紧同速追及第三车，碰撞冲量不能经后方轻绳传递压力', () => {
  const r = exercise(
    '后车质量 1 kg、中车 2 kg，均以 1 m/s 追上静止的 1 kg 前车。中车与前车发生弹性正碰。',
    [rail('A', 0, { speed: 1 }), rail('B', 2, { speed: 1, mass: 2 }), rail('C', 3)],
    2,
    { allowSlack: true, links: [rope], contacts: [{ a: 'B', b: 'C', restitution: 1 }] },
  )
  point(r, 0, 2, 1)
  point(r, 1, 3 + 1 / 3, 1 / 3)
  point(r, 2, 3 + 4 / 3, 4 / 3)
  near(final(r).values['slack.R'], 2 / 3)
})
test('S06 传送带先向右后反转，经过两次同步，地面路程、摩擦功和发热量分别核对', () => {
  const r = exercise(
    '2 kg 物体放上 3 m/s 传送带，两秒后带速改成 −1 m/s，求五秒时状态。',
    [rail('A', 0, { mass: 2, mu: 0.2, beltSpeed: 3 })],
    5,
    { events: [timed('reverse', 2, { kind: 'set', body: 'A', beltSpeed: -1 })] },
  )
  const entries = r.stages!.filter((s) => s.kind === 'sync')
  assert.equal(entries.length, 2)
  near(entries[0].start, 1.5)
  near(entries[1].start, 4)
  point(r, 0, 4.75, -1)
  near(final(r).values.distance, 7.25)
  near(final(r).values.Wf, 1)
  near(final(r).values.Q, 25)
})
test('S07 速度折返后第二次经过相同位置，按负向条件结束，两个根间仅 2 ms', () => {
  const r = exercise(
    '以 1.008 m/s 出发，受 −2 N 力，问折返后经过 x=0.254015 m 的时间。',
    [rail('A', 0, { speed: 1.008, force: -2 })],
    1,
    {
      events: [
        {
          id: 'return',
          when: { kind: 'x', body: 'A', value: 0.254015, direction: -1 },
          actions: [{ kind: 'end' }],
        },
      ],
    },
  )
  near(final(r).t, 0.505)
  point(r, 0, 0.254015, -0.002)
})
test('S08 恰以零相对速度相切后分开，不能产生虚假碰撞冲量', () => {
  for (const t of [0.55, 1.001, 1.234, 2.345678]) {
    const r = exercise(
      '受恒定反向力的车恰好到达另一辆静止车所在点后返回。',
      [rail('A', 0, { speed: 2 * t, force: -2 }), rail('B', t * t)],
      3,
      { contacts: [{ a: 'A', b: 'B', restitution: 1 }] },
    )
    assert.ok(!r.stages!.some((s) => s.kind === 'impact'))
    point(r, 0, 6 * t - 9, 2 * t - 6)
    point(r, 1, t * t, 0)
  }
})
test('S09 两个碰撞间距零点均在播放帧间，首次真实接近引起速度交换', () => {
  const r = exercise(
    '静止车仅比另一车无碰撞时的最远点靠前一微米。两车同质量，完全弹性碰撞。',
    [rail('A', 0, { speed: 1.008, force: -2 }), rail('B', 0.254015)],
    1,
    { contacts: [{ a: 'A', b: 'B', restitution: 1 }] },
  )
  near(r.stages!.find((s) => s.kind === 'impact')!.start, 0.503)
  point(r, 0, 0.254015 - 0.497 ** 2, -0.994)
  point(r, 1, 0.254015 + 0.002 * 0.497, 0.002)
})
test('S10 传送带按实际累计路程结束，随后水平飞出直至着地', () => {
  const r = exercise(
    '物块从 5 m 高的传送带上从静止出发，前进 3.75 m 后飞出，求落地点。',
    [rail('A', 0, { y: 5, beltSpeed: 3, mu: 0.2 })],
    4,
    {
      ground: true,
      events: [
        {
          id: 'fly',
          when: { kind: 'distance', body: 'A', value: 3.75 },
          actions: [{ kind: 'launch', body: 'A' }],
        },
      ],
    },
  )
  near(final(r).t, 3)
  point(r, 0, 6.75, 3)
  near(final(r).bodies[0].y, 0)
  near(final(r).bodies[0].vy, -10)
})
test('S11 先静止，抬升分力触发滑动，撤去全部分力后以停车作为终止条件', () => {
  const r = exercise(
    '1 kg 箱子受 5 N 推力。0.3 s 后向上拉 4 N，再过一秒撤去全部外力，何时停下？',
    [rail('A', 0, { mu: 0.4, muStatic: 0.6, fx: 5 })],
    3,
    {
      events: [
        timed('lift', 0.3, { kind: 'set', body: 'A', fy: 4 }),
        { ...timed('release', 1, { kind: 'set', body: 'A', fx: 0, fy: 0 }), after: 'lift' },
        { id: 'rest', after: 'release', when: { kind: 'stop', body: 'A' }, actions: [{ kind: 'end' }] },
      ],
    },
  )
  near(final(r).t, 1.95)
  point(r, 0, 2.145, 0)
})
test('S12 弹簧运动中同时施加冲量和恒力，半个周期后剪断弹簧并撤去恒力', () => {
  const r = exercise(
    'k=9 N/m 的弹簧将 1 kg 滑块拉向右，初始伸长 0.2 m。施加 1 N·s 冲量与 0.9 N 外力，随后释放。',
    [rail('A', 0)],
    Math.PI / 2 + 0.25,
    {
      links: [{ id: 'S', kind: 'spring', a: 'A', x: 2, y: 0, k: 9, extension: 0.2 }],
      events: [
        timed(
          'push',
          Math.PI / 6,
          { kind: 'impulse', body: 'A', impulse: 1 },
          { kind: 'set', body: 'A', force: 0.9 },
        ),
        timed('cut', Math.PI / 2, { kind: 'cut', link: 'S' }, { kind: 'set', body: 'A', force: 0 }),
      ],
    },
  )
  point(r, 0, 0, -1.6)
})

test('S13 松弛后初始余绳、相对速度和相对加速度均为零，仍在一帧内重新绷紧', () => {
  for (const gapTime of [0.005, 0.00018]) {
    // As in S01, prescribe reunion time via the analytic gap equation.
    // Taylor-expand numerator and denominator after canceling τ³ to
    // avoid subtraction of nearly equal terms at submillisecond scales.
    const u = gapTime ** 2
    const ratio = (gapTime * (1 / 12 - u / 180 + (u * u) / 5040)) / (1 / 3 - u / 30 + (u * u) / 630)
    const C = 1 / Math.hypot(1, ratio)
    const r = exercise(
      '弹簧使轻绳极短暂松弛。能否找回真实的再绷紧时刻？',
      [rail('A', 0, { speed: 1 }), rail('B', 3, { speed: 1, force: C })],
      6,
      { allowSlack: true, links: [rope, { kind: 'spring', a: 'A', k: 2, extension: C / 2, x: -4, y: 0 }] },
    )
    const off = r.stages!.find((s) => s.kind === 'loose')!.start
    const on = r.stages!.find((s) => s.kind === 'taut')!.start
    near(off, Math.PI + Math.asin(C), 1e-9)
    near(on - off, gapTime, 1e-9)
  }
})
test('S14 相反坐标方向的两悬挂物通过绳共同承受向下冲量', () => {
  const r = exercise(
    '两重物质量 1 kg、3 kg，经定滑轮相连，静止释放 1 秒后对轻物施加向下 8 N·s 冲量。',
    [rail('A', 0, { angle: 90 }), rail('B', 2, { angle: 90, mass: 3 })],
    1.5,
    {
      allowSlack: true,
      links: [{ ...rope, ratio: -1 }],
      events: [timed('tap', 1, { kind: 'impulse', body: 'A', impulse: -8 })],
    },
  )
  const [A, B] = final(r).bodies
  near(A.y, 4.625)
  near(B.y, -4.625)
  near(A.vy, 5.5)
  near(B.vy, -5.5)
  near(final(r).values.T1, 15)
})
test('S15 光滑斜面转入粗糙水平面，速度方向改变、速率连续且摩擦功恰好耗尽动能', () => {
  const r = exercise(
    '质量 2 kg 的滑块沿 30° 光滑斜面下滑 2.5 m，转上摩擦因数 0.25 的水平面直到停止。',
    [rail('A', 0, { y: 1.25, angle: -30, mass: 2 })],
    4,
    {
      events: [
        {
          id: 'flat',
          when: { kind: 'distance', body: 'A', value: 2.5 },
          actions: [{ kind: 'turn', body: 'A', angle: 0, mu: 0.25 }],
        },
        { id: 'halt', after: 'flat', when: { kind: 'stop', body: 'A' }, actions: [{ kind: 'end' }] },
      ],
    },
  )
  near(final(r).t, 3)
  point(r, 0, 1.25 * Math.sqrt(3) + 5, 0)
  near(final(r).bodies[0].y, 0)
  near(final(r).values.Wf, -25)
  near(final(r).values.Wg, 25)
})
