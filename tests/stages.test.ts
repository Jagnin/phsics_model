import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { audit, solve } from '../src/core/solve'
import { fields, patch } from '../src/Parameters'
import { stageExamples } from '../src/core/stageExamples'
import type { Body, Scene, Rule, Solution } from '../src/core/types'

const cart = (id: string, mass = 1, x = 0, speed = 0, force = 0): Body => ({
  id,
  kind: 'rail',
  mass,
  x,
  speed,
  angle: 0,
  force,
})
const base = (bodies: Body[], overrides: Partial<Scene> = {}): Scene => ({
  title: '组合验算',
  question: '计算各物体的状态。',
  domain: 'dynamics',
  duration: 2,
  gravity: 10,
  bodies,
  ...overrides,
})
const near = (x: number, y: number, tol = 1e-7) =>
  assert.ok(Math.abs(x - y) < tol * Math.max(1, Math.abs(y)), x + ' ≠ ' + y)
const check = (r: Solution, expect: Record<string, number>) => {
  for (const [k, v] of Object.entries(expect)) {
    const m = r.metrics.find((m) => m.key === k)
    assert.ok(m, k)
    near(m.value, v)
  }
}
const at = (value: number, actions: Rule['actions'], id = '开关'): Rule => ({
  id,
  when: { kind: 'time', value },
  actions,
})
const contacts = [{ a: '甲', b: '乙', restitution: 0 }]
test('文档中的三车接力离台模型可以直接运行，台边前移 1 m 后按实际条件重新求解', () => {
  const source = readFileSync(new URL('../docs/stages.md', import.meta.url), 'utf8')
  const scene = JSON.parse(source.split('~~~json')[1].split('~~~')[0])
  check(solve(scene), { 'at.impact1': 0.5, 'at.impact2': 1.25, 'at.台边': 2, t: 3, x3: 12 })
  scene.events[0].when.value = 7
  check(solve(scene), { 'at.impact1': 0.5, 'at.impact2': 1.25, 'at.台边': 1.75, t: 2.75, x3: 11 })
})
test('粗糙轨道停车的前后加速度分别为 −2 和 0，速度与位置保持连续', () => {
  const r = solve(
    base([{ ...cart('甲', 1, 0, 2), mu: 0.2 }], {
      events: [{ id: '停', when: { kind: 'stop', body: '甲' }, actions: [{ kind: 'end' }] }],
      targets: ['before.停.a', 'after.停.a', 'before.停.v'],
    }),
  )
  check(r, { 'before.停.a': -2, 'after.停.a': 0, 'before.停.v': 0, s: 1, t: 1, Q: 2 })
})
const pair = () => [cart('甲', 1, 0, 0, 8), cart('乙', 3)]
test('M01 推着前车后改拉前车，接触只能推不能拉，分离后两车保持位置连续', () => {
  const s = stageExamples.find((s) => s.title.includes('推着走'))!
  const r = solve(s)
  check(r, { 'before.换力.contact1': 6, v: 2, v2: 6, s: 3, s2: 5, contact1: 0, impacts: 0 })
  assert.deepEqual(
    r.stages!.map((x) => x.start),
    [0, 1],
  )
  for (const f of r.frames) near(f.values.contact1, f.t < 1 ? 6 : 0)
})
test('M02 弹簧把两车推到平衡位置后脱离，分离时刻由压力变号决定', () => {
  const r = solve(
    base([cart('甲'), cart('乙')], {
      contacts,
      duration: 2,
      links: [{ a: '甲', kind: 'spring', k: 2, extension: -1, x: -1, y: 0 }],
    }),
  )
  near(r.stages![1].start, Math.PI / 2)
  const dt = 2 - Math.PI / 2
  check(r, { s: 1 + Math.sin(Math.sqrt(2) * dt) / Math.sqrt(2), s2: 1 + dt, v2: 1, contact1: 0 })
})
test('M03 顺着共同运动方向给后车冲量，推力传到前车，反向给后车冲量则分离', () => {
  for (const sign of [-1, 1]) {
    const r = solve(
      base(pair(), {
        contacts,
        duration: 1.1,
        events: [at(1, [{ kind: 'impulse', body: '甲', impulse: sign * 4 }])],
      }),
    )
    check(r, sign === 1 ? { v: 3.2, v2: 3.2, contact1: 6 } : { v: -1.2, v2: 2, contact1: 0 })
  }
})
test('M04 先非弹性追尾，共同加速，后车撤力改为前车加速，两车自然分开', () => {
  const r = solve(
    base([cart('甲', 1, 0, 1, 2), cart('乙', 1, 2)], {
      duration: 3,
      contacts,
      events: [
        at(2, [
          { kind: 'set', body: '甲', force: 0 },
          { kind: 'set', body: '乙', force: 4 },
        ]),
      ],
      targets: ['at.impact1', 'after.impact1.contact1', 'before.开关.v', 'after.开关.a'],
    }),
  )
  check(r, {
    'at.impact1': 1,
    'after.impact1.contact1': 1,
    'before.开关.v': 2.5,
    'after.开关.a': 0,
    v: 2.5,
    v2: 6.5,
    loss: 2.25,
  })
})
test('M05 连续碰撞后第二辆车把速度交给第三辆车，第三辆车到达台边后平抛', () => {
  const original = stageExamples[0]
  const r = solve({
    ...original,
    bodies: original.bodies.map((b) => ({ ...b, y: 5 })),
    duration: 4,
    ground: true,
    events: [
      { id: '台边', when: { kind: 'x', body: 'C', value: 8 }, actions: [{ kind: 'launch', body: 'C' }] },
    ],
    targets: ['at.impact2', 'before.impact2.v2', 'after.impact2.v3', 'at.台边'],
  })
  check(r, {
    'at.impact2': 1.25,
    'before.impact2.v2': 4,
    'after.impact2.v3': 4,
    'at.台边': 2,
    t: 3,
    x3: 12,
    vy3: -10,
    loss: 0,
  })
})
test('M06 第一次触地反弹，第二次触地结束，分段速度分量和总能量损失相符', () => {
  const r = solve(
    base([{ id: 'P', kind: 'free', mass: 2, speed: 3, angle: 0, y: 5 }], {
      ground: true,
      duration: 4,
      events: [
        {
          id: '反弹',
          when: { kind: 'y', body: 'P', value: 0, direction: -1 },
          actions: [{ kind: 'bounce', body: 'P', restitution: 0.5 }],
        },
      ],
      targets: ['before.反弹.vy', 'after.反弹.vy'],
    }),
  )
  check(r, { 'before.反弹.vy': -10, 'after.反弹.vy': 5, t: 2, dx: 6, vy: -5, loss: 75, peak: 5 })
})
test('M07 连接不同粗糙面时沿轨正方向折返，以累计路程定位第二个表面', () => {
  const r = solve(
    base([cart('甲', 1, 0, 2, -2)], {
      duration: 4,
      events: [
        {
          id: '边缘',
          when: { kind: 'distance', body: '甲', value: 2 },
          actions: [{ kind: 'set', body: '甲', force: 0, mu: 0.2 }],
        },
      ],
    }),
  )
  check(r, { s: -1, distance: 3, v: 0, Q: 2 })
  near(r.stages![1].start, 2)
})
test('M08 观察终点恰好发生碰撞，显式读取左右速度、准确时刻与冲量', () => {
  const s = base([cart('甲', 1, 0, 2), cart('乙', 1, 4)], {
    contacts: [{ ...contacts[0], restitution: 1 }],
    targets: ['at.impact1', 'before.impact1.v', 'after.impact1.v2'],
  })
  const r = solve(s)
  check(r, { 'at.impact1': 2, 'before.impact1.v': 2, 'after.impact1.v2': 2, J2: 2 })
  assert.equal(r.frames.at(-1)!.phase, 1)
  assert.equal(r.stages![1].end, 2)
  const bad = structuredClone(r)
  bad.stages![1].before!.bodies[0].x += 0.2
  assert.throws(() => audit(s, bad), /位置不连续/)
})
test('M09 在同一时刻切断第一根弹簧并撤力，第二根弹簧的编号和储能保持不变', () => {
  const r = solve(
    base([cart('甲', 1, 0, 0, -1), cart('乙', 1, 0, 0, -4)], {
      links: [
        { id: 's1', kind: 'spring', a: '甲', k: 1, extension: 1 },
        { id: 's2', kind: 'spring', a: '乙', k: 2, extension: 2 },
      ],
      events: [
        at(0.5, [
          { kind: 'cut', link: 's1' },
          { kind: 'set', body: '甲', force: 0 },
        ]),
      ],
    }),
  )
  check(r, { v: 0, v2: 0, Us1: 0, Us2: 4, Fs2: 4 })
  near(r.frames.at(-1)!.values.removedEnergy, 0.5)
})
test('M10 两组相距很远的独立实验同时发生反向弹性碰撞，结果与对象排列顺序无关', () => {
  const r = solve(
    base([cart('丁', 1, 12, -1), cart('乙', 1, 2), cart('丙', 1, 10, 1), cart('甲', 1, 0, 2)], {
      contacts: [
        { ...contacts[0], restitution: 1 },
        { a: '丙', b: '丁', restitution: 1 },
      ],
    }),
  )
  check(r, { v: 1, v2: 2, v3: -1, v4: 0, impacts: 2, loss: 0 })
})
test('M11 斜轨的速度阈值改变摩擦因数，延迟半秒再施加冲量', () => {
  const r = solve(
    base([{ ...cart('甲', 2), angle: -30 }], {
      duration: 2,
      events: [
        {
          id: '启动',
          when: { kind: 'speed', body: '甲', value: 5, direction: 1 },
          actions: [{ kind: 'set', body: '甲', mu: 1 / Math.sqrt(3) }],
        },
        { ...at(0.5, [{ kind: 'impulse', body: '甲', impulse: -2 }]), after: '启动' },
      ],
    }),
  )
  check(r, { v: 4, s: 7, Q: 45, impulseWork: -9 })
})
test('M12 时间和动作数值修改会联动求解，松弛的绳端允许独立调速', () => {
  const s = stageExamples[4]
  const tune = (key: string, value: number, scene = s) =>
    patch(
      scene,
      fields(scene, s).find((f) => f.path === key)!,
      value,
    )
  const r = solve(tune('events.1.actions.0.impulse', 2, tune('events.0.when.value', 1)))
  check(r, { v: 4, s: 16.5 })
  const loose = stageExamples[5]
  const next = patch(
    loose,
    fields(loose, loose).find((f) => f.path === 'bodies.0.speed')!,
    -1,
  )
  assert.equal(next.bodies[1].speed, 2)
  check(solve(next), { v: 0.5, v2: 0.5 })
})
test('M13 质量、间距、初速、恢复系数和编号变化的 36 组碰撞由动量和恢复方程独立回代', () => {
  for (let i = 1; i <= 36; i++) {
    const m = 1 + (i % 5),
      n = 1 + (i % 7),
      u = 2 + (i % 4),
      v = -i % 3,
      e = (i % 6) / 5,
      gap = 0.04 * i
    const first = '车' + i,
      second = '船' + i
    const t = gap / (u - v)
    const r = solve(
      base([cart(first, m, 0, u), cart(second, n, gap, v)], {
        duration: t + 0.03,
        contacts: [{ a: first, b: second, restitution: e }],
        targets: ['at.impact1'],
      }),
    )
    const V = (m * u + n * v) / (m + n)
    check(r, {
      'at.impact1': t,
      v: V - (n * e * (u - v)) / (m + n),
      v2: V + (m * e * (u - v)) / (m + n),
      loss: ((0.5 * m * n) / (m + n)) * (1 - e * e) * (u - v) ** 2,
    })
  }
})
test('M14 12 车弹性碰撞列在非等间距下依次传递速度，事件顺序由状态决定', () => {
  const cars = Array.from({ length: 12 }, (_, i) => cart('车' + i, 2, (i * i) / 10, i === 0 ? 8 : 0))
  const links = cars.slice(1).map((b, i) => ({ a: cars[i].id, b: b.id, restitution: 1 }))
  const r = solve(base(cars, { contacts: links.reverse() }))
  check(r, { v: 0, v12: 8, x12: 16, loss: 0, impacts: 11 })
  for (let i = 1; i <= 11; i++) near(r.stages![i].start, (i * i) / 80)
})
const bad: [string, Partial<Scene>, RegExp][] = [
  ['缺失恢复系数', { contacts: [{ a: '甲', b: '乙' }] as Scene['contacts'] }, /恢复系数/],
  ['恢复系数大于一', { contacts: [{ ...contacts[0], restitution: 1.01 }] }, /恢复系数/],
  ['事件自引用', { events: [{ ...at(1, [{ kind: 'end' }]), after: '开关' }] }, /成环/],
  ['没有达到所问的事件', { events: [at(3, [{ kind: 'end' }])], targets: ['at.开关'] }, /未发生/],
  ['没有真实的终止时刻', { duration: undefined, events: [at(70, [{ kind: 'end' }])] }, /终止条件/],
  ['不能指定不存在的连接', { events: [at(1, [{ kind: 'cut', link: '未知' }])] }, /连接/],
  [
    '冲量单位错用功率',
    { units: { impulse: 'W' }, events: [at(1, [{ kind: 'impulse', body: '甲', impulse: 4 }])] },
    /单位/,
  ],
  [
    '同一时刻有矛盾赋值',
    {
      events: [
        at(1, [
          { kind: 'set', body: '甲', force: 1 },
          { kind: 'set', body: '甲', force: 0 },
        ]),
      ],
    },
    /重复/,
  ],
  ['碰撞物体在不同高度', { contacts, bodies: [cart('甲'), { ...cart('乙'), y: 1 }] }, /直线/],
  [
    '同一车辆同时受两边撞击',
    {
      contacts: [...contacts, { a: '乙', b: '丙', restitution: 1 }],
      bodies: [cart('甲', 1, 0, 2), cart('乙', 1, 2), cart('丙', 1, 4, -2)],
    },
    /多点/,
  ],
  [
    '初始贴紧的第三辆车会导致同刻连锁冲击',
    {
      contacts: [
        { ...contacts[0], restitution: 1 },
        { a: '乙', b: '丙', restitution: 1 },
      ],
      bodies: [cart('甲', 1, 0, 2), cart('乙', 1, 2), cart('丙', 1, 2)],
    },
    /连锁|多点/,
  ],
  [
    '松绳导向点偏离轨道',
    { links: [{ id: 'L', kind: 'rope', a: '甲', b: '乙', slack: 1, x: 2, y: 1 }], allowSlack: true },
    /导向/,
  ],
  [
    '松绳两端会交叉',
    {
      bodies: [cart('甲', 1, 0, 3), cart('乙', 1, 1)],
      allowSlack: true,
      links: [{ kind: 'rope', a: '甲', b: '乙', slack: 1 }],
    },
    /越过/,
  ],
  ['将内部粘连字段注入连接', { links: [{ kind: 'rope', a: '甲', b: '乙', weld: true }] }, /不支持字段/],
  [
    '虚构的冲击事件量',
    { contacts, bodies: [cart('甲', 1, 0, 2), cart('乙', 1, 1)], targets: ['before.impact1.temperature'] },
    /没有/,
  ],
]
for (const [title, overrides, reason] of bad)
  test('拒算 · ' + title, () =>
    assert.throws(() => solve(JSON.parse(JSON.stringify(base(pair(), overrides)))), reason),
  )
