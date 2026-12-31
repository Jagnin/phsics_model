import { expect, test, type Page } from '@playwright/test'
import type { Scene, Body } from '../src/core/types'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const json = (p: Page) => p.getByLabel('结构化模型 JSON')
const read = async (p: Page): Promise<Scene> => JSON.parse(await json(p).inputValue())
const block = (id: string): Body => ({ id, motion: 'path', mass: 1, speed: 0, angle: 0 })
const base: Scene = {
  domain: 'mechanism',
  title: '物体初态验证',
  question: '求物体在 1 s 末的运动状态。',
  duration: 1,
  gravity: 10,
  bodies: [block('A')],
}
async function start(p: Page, scene: Scene) {
  await p.goto('/')
  await button(p, '编辑模型').click()
  const editor = p.locator('.body-editor')
  await expect(editor).toHaveCount(0)
  await json(p).fill(JSON.stringify(scene))
  await editor.locator('summary').click()
  return editor
}

test('添加偏心定轴细杆，质心惯量与轴距共同决定角速度', async ({ page: p }) => {
  const ed = await start(p, { ...base, gravity: 0, targets: ['omega2', 'I2'] })
  await button(p, '添加物体').click()
  await ed.getByLabel('运动方式').selectOption('pin')
  await ed.getByLabel('物体形状').selectOption('rod')
  await ed.getByLabel('质量 (kg)').fill('3')
  await ed.getByLabel('转轴横坐标').fill('2')
  await ed.getByLabel('杆半长').fill('1')
  await ed.getByLabel('偏心距').fill('1')
  await ed.getByLabel('初角速度').fill('-1')
  await ed.getByLabel('外力矩').fill('12')
  await button(p, '保存物体').click()
  expect((await read(p)).bodies[1]).toEqual({
    id: 'B',
    motion: 'pin',
    shape: 'rod',
    mass: 3,
    x: 2,
    radius: 1,
    offset: 1,
    spin: -1,
    torque: 12,
  })
  await button(p, '确认模型并求解').click()
  // I = 3×1²/3 + 3×1²，ω = −1 + 12/I。
  await expect(p.locator('.results')).toContainText('4 kg·m²')
  await expect(p.locator('.results')).toContainText('2 rad/s')
})

test('窄屏编辑实心球的纯滚动初态，轨道、支撑及外力不变', async ({ page: p }) => {
  await p.setViewportSize({ width: 360, height: 800 })
  const body: Body = {
    ...block('A'),
    mass: 7,
    angle: -30,
    shape: 'sphere',
    radius: 0.5,
    spin: 1,
    track: [{ length: 12 }],
    exit: 'straight',
    support: 'left',
    fx: 0,
    mu: 0.1,
    muStatic: 0.3,
  }
  const ed = await start(p, { ...base, bodies: [body], targets: ['a', 'alpha'] })
  await ed.getByTitle('编辑物体 A').click()
  await ed.getByLabel('转动方式').selectOption('rolling')
  await expect(ed.getByLabel('初角速度')).toHaveCount(0)
  await expect(ed.locator('.notice')).toContainText('动摩擦因数')
  expect(await p.locator('.modal-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await button(p, '保存物体').click()
  const expected = { ...body, rolling: true }
  delete expected.spin
  delete expected.mu
  expect((await read(p)).bodies).toEqual([expected])
  await button(p, '确认模型并求解').click()
  await expect(p.locator('.results')).toContainText('3.57143 m/s²')
  await expect(p.locator('.results')).toContainText('-7.14286 rad/s²')
})

test('修改带传动的物体名称与半径，仅同步匹配半径的有向力臂', async ({ page: p }) => {
  const scene: Scene = {
    ...base,
    bodies: [
      block('A'),
      { id: 'B', motion: 'pin', shape: 'disk', mass: 4, radius: 0.5, spin: 0, inertia: 0.75 },
    ],
    couplings: [
      {
        id: 'C',
        kind: 'cable',
        terms: [
          { body: 'A', coefficient: 1 },
          { body: 'B', angular: true, coefficient: -0.5 },
        ],
      },
      {
        id: 'S',
        kind: 'spring',
        terms: [{ body: 'B', angular: true, coefficient: 0.4 }],
        k: 5,
        extension: 0.1,
      },
    ],
    events: [{ id: 'E1', when: { kind: 'time', value: 0.5 }, actions: [{ kind: 'set', body: 'B', fy: 3 }] }],
  }
  const ed = await start(p, scene)
  await ed.getByTitle('删除物体 B').click()
  await expect(ed.getByRole('alert')).toContainText('连接 C')
  expect(await read(p)).toEqual(scene)
  await ed.getByTitle('编辑物体 B').click()
  await ed.getByLabel('物体名称').fill('轮轴')
  await ed.getByLabel('半径').fill('.7')
  await button(p, '保存物体').click()
  const out = await read(p)
  expect(out.bodies[1]).toEqual({ ...scene.bodies[1], id: '轮轴', radius: 0.7 })
  expect(out.couplings?.[0].terms[1]).toEqual({ body: '轮轴', angular: true, coefficient: -0.7 })
  expect(out.couplings?.[1].terms[0]).toEqual({ body: '轮轴', angular: true, coefficient: 0.4 })
  expect(out.events?.[0].actions[0]).toEqual({ kind: 'set', body: '轮轴', fy: 3 })
})

test('已有轨道或角项时拒绝互斥修改，保留原始 JSON，取消后可继续编辑', async ({ page: p }) => {
  const scene: Scene = {
    ...base,
    bodies: [
      { ...block('A'), shape: 'disk', radius: 0.5, spin: 0, track: [{ length: 3, bend: 20, smooth: true }] },
    ],
    couplings: [
      {
        id: 'S',
        kind: 'spring',
        terms: [{ body: 'A', angular: true, coefficient: 0.25 }],
        k: 5,
        extension: 0.1,
      },
    ],
  }
  const ed = await start(p, scene)
  await ed.getByTitle('编辑物体 A').click()
  await ed.getByLabel('运动方式').selectOption('plane')
  await button(p, '保存物体').click()
  await expect(ed.getByRole('alert')).toContainText('已有轨道')
  await ed.getByLabel('运动方式').selectOption('path')
  await ed.getByLabel('物体形状').selectOption('point')
  await button(p, '保存物体').click()
  await expect(ed.getByRole('alert')).toContainText('角项')
  await button(p, '取消').click()
  expect(await read(p)).toEqual(scene)
})

test('删除检查事件、接触和目标引用，保留后续物体的读数指向', async ({ page: p }) => {
  const scene: Scene = {
    ...base,
    bodies: [block('A'), { ...block('B'), x: 3 }, { ...block('C'), x: 6 }, { ...block('D'), x: 9 }],
    strikes: [{ a: 'B', wall: { angle: 0, distance: 2 }, restitution: 1 }],
    events: [
      { id: 'E', when: { kind: 'time', value: 0.4 }, actions: [{ kind: 'impulse', body: 'C', impulse: 2 }] },
    ],
    targets: ['v4', 'at.release4', 'after.release4.dx2', 'before.E.x3', 'contact1'],
  }
  const ed = await start(p, scene)
  for (const [body, reference] of [
    ['B', '碰撞'],
    ['C', '事件 E'],
    ['D', '所求量'],
  ]) {
    await ed.getByTitle('删除物体 ' + body).click()
    await expect(ed.getByRole('alert')).toContainText(reference)
    expect(await read(p)).toEqual(scene)
  }
  await ed.getByTitle('删除物体 A').click()
  const out = await read(p)
  expect(out.targets).toEqual(['v3', 'at.release3', 'after.release3.dx', 'before.E.x2', 'contact1'])
  expect(out.bodies).toEqual(scene.bodies.slice(1))
  expect(out.strikes).toEqual(scene.strikes)
  expect(out.events).toEqual(scene.events)
})

test('改为平面质点并设置初始坐标与方向，核对两秒后的抛体位置', async ({ page: p }) => {
  const ed = await start(p, { ...base, duration: 2, targets: ['x', 'y'] })
  await ed.getByTitle('编辑物体 A').click()
  await ed.getByLabel('运动方式').selectOption('plane')
  await ed.getByLabel('初始横坐标').fill('1')
  await ed.getByLabel('初始纵坐标').fill('25')
  await ed.getByLabel('初速度方向').fill('60')
  await ed.getByLabel('初速大小').fill('5')
  await button(p, '保存物体').click()
  await button(p, '确认模型并求解').click()
  await expect(p.locator('.results')).toContainText('6 m')
  await expect(p.locator('.results')).toContainText('13.66025 m')
})
