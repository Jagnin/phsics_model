import { expect, test, type Page } from '@playwright/test'
import type { Scene } from '../src/core/types'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const json = (p: Page) => p.getByLabel('结构化模型 JSON')
const read = async (p: Page): Promise<Scene> => JSON.parse(await json(p).inputValue())
const setup = async (p: Page, scene: Scene) => {
  await p.goto('/')
  await button(p, '编辑模型').click()
  await expect(p.locator('.assembly-editor')).toHaveCount(0)
  await json(p).fill(JSON.stringify(scene))
  const title = p.locator('.assembly-editor summary')
  await expect(title).toBeVisible()
  await title.click()
  return p.locator('.assembly-editor')
}
const trolley: Scene = {
  domain: 'mechanism',
  title: '两车与轴轮',
  question: '求轻绳张力及轴轮的角加速度。',
  gravity: 10,
  duration: 1,
  bodies: [
    { id: 'A', motion: 'path', mass: 1, angle: 0, speed: 0, force: -2 },
    { id: 'B', motion: 'path', mass: 1, angle: 0, speed: 0, x: 3 },
    { id: 'C', motion: 'pin', mass: 4, shape: 'disk', radius: 0.5, spin: 0, x: 1.5, y: 2 },
  ],
  targets: ['T1', 'alpha3'],
}
test('在表单中组合两车与轮轴，预览带符号角项并联立求张力', async ({ page: p }) => {
  const editor = await setup(p, trolley)
  await button(p, '添加连接').click()
  await button(p, '添加连接项').click()
  await expect(editor.getByLabel('第 3 项坐标')).toHaveValue('2')
  await editor.getByLabel('第 3 项系数').fill('0')
  await button(p, '保存连接').click()
  await expect(editor.getByRole('alert')).toContainText('不能为零')
  expect(await read(p)).toEqual(trolley)
  await editor.getByLabel('第 3 项系数').fill('0.5')
  await expect(editor.locator('.assembly-preview')).toContainText('0.5·Δφ(C)')
  await button(p, '保存连接').click()
  expect((await read(p)).couplings).toEqual([
    {
      id: 'L1',
      kind: 'cable',
      terms: [
        { body: 'A', coefficient: 1 },
        { body: 'B', coefficient: -1 },
        { body: 'C', angular: true, coefficient: 0.5 },
      ],
    },
  ])
  await button(p, '确认模型并求解').click()
  // 张力为 2 / (1 + 1 + 0.5²/0.5)，力臂和惯量均为 0.5。
  await expect(p.locator('.results')).toContainText('0.8 N')
  await expect(p.locator('.results')).toContainText('0.8 rad/s²')
})

test('窄屏连接编辑包含弹簧、双向传动、删项与取消，合法的模型才展示表单', async ({ page: p }) => {
  await p.setViewportSize({ width: 360, height: 800 })
  const editor = await setup(p, trolley)
  await button(p, '添加连接').click()
  await editor.getByLabel('连接类型').selectOption('spring')
  await editor.getByLabel('劲度系数').fill('15')
  await editor.getByLabel('初始形变量').fill('-0.1')
  await editor.getByTitle('移除第 2 项').click()
  await editor.getByLabel('第 1 项坐标').selectOption({ label: 'C · 转角' })
  await editor.getByLabel('第 1 项系数').fill('-0.25')
  expect(await p.locator('.modal-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await button(p, '保存连接').click()
  expect((await read(p)).couplings?.[0]).toEqual({
    id: 'L1',
    kind: 'spring',
    k: 15,
    extension: -0.1,
    terms: [{ body: 'C', angular: true, coefficient: -0.25 }],
  })
  await editor.getByTitle('编辑连接 L1').click()
  await editor.getByLabel('连接类型').selectOption('joint')
  await button(p, '保存连接').click()
  expect((await read(p)).couplings?.[0]).toEqual({
    id: 'L1',
    kind: 'joint',
    terms: [{ body: 'C', angular: true, coefficient: -0.25 }],
  })
  await editor.getByTitle('编辑连接 L1').click()
  await editor.getByLabel('连接名称').fill('新名称')
  await button(p, '取消').click()
  await editor.getByTitle('删除连接 L1').click()
  expect((await read(p)).couplings).toEqual([])
  await json(p).fill('{"domain":"mechanism"')
  await expect(editor).toHaveCount(0)
})

test('两物体碰撞检查恢复系数后保存，结果对应所选接触对', async ({ page: p }) => {
  const editor = await setup(p, {
    ...trolley,
    question: '求两车相碰后的速度。',
    targets: ['v', 'v2'],
    bodies: [
      { id: 'A', motion: 'path', mass: 1, angle: 0, speed: 3, radius: 0.5 },
      { id: 'B', motion: 'path', mass: 1, angle: 0, speed: 0, radius: 0.5, x: 2 },
    ],
  })
  await button(p, '添加碰撞').click()
  await editor.getByLabel('恢复系数').fill('1.1')
  await button(p, '保存碰撞').click()
  await expect(editor.getByRole('alert')).toContainText('恢复系数')
  await editor.getByLabel('恢复系数').fill('0.5')
  await button(p, '保存碰撞').click()
  expect((await read(p)).strikes).toEqual([{ a: 'A', b: 'B', restitution: 0.5 }])
  await editor.getByTitle('编辑碰撞 1').click()
  await editor.getByLabel('接触间距').fill('1')
  await button(p, '保存碰撞').click()
  expect((await read(p)).strikes?.[0].separation).toBe(1)
  await button(p, '确认模型并求解').click()
  await expect(p.locator('.results')).toContainText('0.75 m/s')
  await expect(p.locator('.results')).toContainText('2.25 m/s')
})

test('手机上设置单杆偏心碰撞挡板，预览、删改后求碰后角速度', async ({ page: p }) => {
  await p.setViewportSize({ width: 360, height: 800 })
  const editor = await setup(p, {
    ...trolley,
    question: '均匀杆一端与挡板弹性碰撞，求碰后角速度。',
    gravity: 0,
    duration: 0.6,
    targets: ['omega'],
    bodies: [
      { id: 'A', motion: 'plane', mass: 3, shape: 'rod', radius: 1, spin: 0, y: 1, speed: 2, angle: -90 },
    ],
  })
  await button(p, '添加碰撞').click()
  await expect(editor.getByLabel('接触类型')).toHaveValue('wall')
  await editor.getByLabel('A 接触点偏移').fill('1.2')
  await button(p, '保存碰撞').click()
  await expect(editor.getByRole('alert')).toContainText('接触点')
  await editor.getByLabel('A 接触点偏移').fill('1')
  expect(await p.locator('.modal-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await button(p, '保存碰撞').click()
  expect((await read(p)).strikes).toEqual([
    { a: 'A', offsetA: 1, wall: { angle: 90, distance: 0 }, restitution: 1 },
  ])
  await button(p, '确认模型并求解').click()
  await expect(p.locator('.results')).toContainText('3 rad/s')
  await button(p, '编辑模型').click()
  await editor.locator('summary').click()
  await editor.getByTitle('删除碰撞 1').click()
  expect((await read(p)).strikes).toEqual([])
})

test('给圆盘添加摩擦碰撞，修改恢复系数时保留摩擦，清零后省略字段', async ({ page: p }) => {
  const editor = await setup(p, {
    ...trolley,
    question: '圆盘斜碰粗糙地面，求反弹时角速度和水平分速度。',
    gravity: 0,
    duration: 1,
    targets: ['omega', 'vx'],
    bodies: [
      {
        id: 'D',
        motion: 'plane',
        mass: 2,
        shape: 'disk',
        radius: 0.5,
        spin: 0,
        y: 1.5,
        speed: Math.sqrt(8),
        angle: -45,
      },
    ],
  })
  await button(p, '添加碰撞').click()
  const friction = editor.getByLabel('碰撞摩擦因数')
  await friction.fill('0.1')
  await editor.getByLabel('恢复系数').fill('0.5')
  await button(p, '保存碰撞').click()
  await editor.getByTitle('编辑碰撞 1').click()
  await expect(friction).toHaveValue('0.1')
  await editor.getByLabel('恢复系数').fill('1')
  await button(p, '保存碰撞').click()
  expect((await read(p)).strikes?.[0].friction).toBe(0.1)
  await button(p, '确认模型并求解').click()
  // 法向冲量 8 N·s，切向冲量向左且大小为 0.8 N·s，圆盘惯量为 0.25 kg·m²。
  await expect(p.locator('.results')).toContainText('-1.6 rad/s')
  await expect(p.locator('.results')).toContainText('1.6 m/s')
  await button(p, '编辑模型').click()
  await editor.locator('summary').click()
  await editor.getByTitle('编辑碰撞 1').click()
  await friction.fill('0')
  await button(p, '保存碰撞').click()
  expect((await read(p)).strikes?.[0]).not.toHaveProperty('friction')
})
