import { expect, test, type Page } from '@playwright/test'
import type { Scene } from '../src/core/types'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const editor = (p: Page) => p.getByRole('region', { name: '空间模型搭建' })
const input = (p: Page, name: string) => editor(p).getByLabel(name, { exact: true })
async function start(p: Page) {
  await p.goto('/')
  await button(p, '新题求解').click()
  await button(p, '手动搭建空间模型').click()
  await expect(editor(p)).toBeVisible()
}
async function inspect(p: Page): Promise<Scene> {
  await button(p, '编辑空间模型 JSON').click()
  const scene = JSON.parse(await p.getByLabel('结构化模型 JSON').inputValue())
  await button(p, '收起空间模型 JSON').click()
  return scene
}
async function confirm(p: Page) {
  await button(p, '确认模型并求解').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)
  await expect(p.locator('.results')).toBeVisible()
  await expect(p.getByRole('alert')).toHaveCount(0)
}
async function fits(p: Page) {
  expect(await p.locator('.modal-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
}

test('环面分别编辑两种半径，管内底部支持静止球', async ({ page: p }) => {
  await start(p)
  await editor(p).getByTitle('编辑物体 A').click()
  await input(p, '质心位置 X').fill('3')
  await input(p, '质心位置 Y').fill('-0.25')
  await button(p, '保存物体').click()
  await button(p, '曲面').click()
  await editor(p).getByTitle('编辑曲面 地面').click()
  await input(p, '曲面名称').fill('管道')
  await editor(p).getByLabel('曲面类型').selectOption('torus')
  await editor(p).getByLabel('可运动区域').selectOption('in')
  await input(p, '大圆半径 R (m)').fill('0.5')
  await input(p, '小管半径 r (m)').fill('0.5')
  await button(p, '保存曲面').click()
  await expect(editor(p).getByRole('alert')).toContainText('大圆半径')
  await input(p, '大圆半径 R (m)').fill('3')
  await button(p, '保存曲面').click()
  expect((await inspect(p)).surfaces?.[0]).toEqual({
    id: '管道',
    kind: 'torus',
    inside: true,
    radius: 0.5,
    majorRadius: 3,
    axis: [0, 1, 0],
    origin: [0, 0, 0],
  })
  await button(p, '观察设置').click()
  await editor(p).getByLabel('添加所求量').selectOption('N1')
  await button(p, '保存观察设置').click()
  await confirm(p)
  await expect(p.locator('.results')).toContainText('9.8 N')
})
test('滑滚例题从文本提取到无滑动状态，未调用模型接口', async ({ page: p }) => {
  const requests: string[] = []
  p.on('request', (r) => {
    if (r.url().endsWith('/api/parse')) requests.push(r.url())
  })
  await p.goto('/')
  await button(p, '新题求解').click()
  await button(p, '滑滚例题').click()
  await expect(p.getByLabel('题目文字')).toHaveValue(/实心球/)
  await button(p, '本地提取条件').click()
  await expect(editor(p)).toContainText('实心球')
  await expect(p.getByText(/本地规则提取条件/)).toBeVisible()
  await confirm(p)
  await expect(p.locator('.results')).toContainText('1 s')
  await expect(p.locator('.results')).toContainText('5 m/s')
  await expect(p.locator('.results')).toContainText('25 rad/s')
  expect(requests).toEqual([])
})

test('不用 JSON 给实心球设置初速度并选择观察时长、重力和滚动时刻', async ({ page: p }) => {
  await start(p)
  await editor(p).getByTitle('编辑物体 A').click()
  await expect(button(p, '确认模型并求解')).toBeDisabled()
  await input(p, '初速度 X').fill('7')
  await button(p, '保存物体').click()
  await button(p, '观察设置').click()
  await input(p, '观察时长 (s)').fill('1.5')
  await input(p, '重力加速度 (m/s²)').fill('10')
  await editor(p).getByLabel('添加所求量').selectOption('at.roll1')
  await editor(p).getByLabel('添加所求量').selectOption('omega')
  await button(p, '保存观察设置').click()
  await confirm(p)
  await expect(p.locator('.results')).toContainText('1 s')
  await expect(p.locator('.results')).toContainText('20 rad/s')
})

test('窄屏新建方块、圆柱并编辑姿态，保存失败不覆盖草稿', async ({ page: p }) => {
  await p.setViewportSize({ width: 360, height: 780 })
  await start(p)
  await fits(p)
  await button(p, '添加物体').click()
  await editor(p).getByLabel('物体形状').selectOption('box')
  await input(p, '完整边长 · 局部轴 Z').fill('0.8')
  await input(p, '物体名称').fill('A')
  await button(p, '保存物体').click()
  await expect(editor(p).getByRole('alert')).toBeVisible()
  await expect(input(p, '完整边长 · 局部轴 Z')).toHaveValue('0.8')
  await input(p, '物体名称').fill('方块')
  await editor(p).getByText('初始姿态与持续外力').click()
  await input(p, '绕轴转角 (°)').fill('90')
  await input(p, '初始外力 X').fill('1')
  await fits(p)
  await button(p, '保存物体').click()
  await button(p, '添加物体').click()
  await editor(p).getByLabel('物体形状').selectOption('cylinder')
  await input(p, '轴向高度 (m)').fill('0.75')
  await button(p, '保存物体').click()
  const s = await inspect(p)
  expect(s.bodies[1].size).toEqual([0.5, 0.5, 0.8])
  expect(s.bodies[1].quaternion?.[1]).toBeCloseTo(Math.SQRT1_2)
  expect(s.bodies[1].push).toEqual([1, 0, 0])
  expect(s.bodies[2].height).toBe(0.75)
  await fits(p)
})

test('增删曲面与配对，重名、零法向、摩擦条件和引用检查', async ({ page: p }) => {
  await start(p)
  await button(p, '曲面').click()
  await editor(p).getByTitle('删除曲面 地面').click()
  await expect(editor(p).getByRole('alert')).toContainText('正在使用')
  await button(p, '添加曲面').click()
  await input(p, '曲面名称').fill('碗')
  await editor(p).getByLabel('曲面类型').selectOption('paraboloid')
  await input(p, '开口方向 Y').fill('0')
  await button(p, '保存曲面').click()
  await expect(editor(p).getByRole('alert')).toContainText('非零')
  await input(p, '开口方向 Y').fill('2')
  await button(p, '保存曲面').click()
  await button(p, '接触对').click()
  await button(p, '添加接触对').click()
  await editor(p).getByLabel('接触对象').selectOption('碗')
  await input(p, '动摩擦因数').fill('0.4')
  await input(p, '静摩擦因数').fill('0.2')
  await input(p, '恢复系数').fill('0.5')
  await button(p, '保存接触对').click()
  await expect(editor(p).getByRole('alert')).toContainText('摩擦')
  await input(p, '静摩擦因数').fill('0.5')
  await button(p, '保存接触对').click()
  await editor(p).getByTitle('删除接触对 1').click()
  await button(p, '曲面').click()
  await editor(p).getByTitle('删除曲面 地面').click()
  await editor(p).getByTitle('编辑曲面 碗').click()
  await input(p, '曲面名称').fill('曲面乙')
  await button(p, '保存曲面').click()
  const s = await inspect(p)
  expect(s.pairs).toEqual([{ a: 'A', b: '曲面乙', mu: 0.4, muStatic: 0.5, restitution: 0.5 }])
  expect(s.surfaces?.[0]).toMatchObject({ kind: 'paraboloid', axis: [0, 1, 0] })
  await confirm(p)
})

test('定时改力和冲量共同生效，重命名同步更新引用', async ({ page: p }) => {
  await start(p)
  await button(p, '接触对').click()
  await editor(p).getByTitle('删除接触对 1').click()
  await button(p, '定时作用').click()
  await button(p, '添加定时作用').click()
  await input(p, '作用名称').fill('启动')
  await input(p, '触发时刻 (s)').fill('1')
  await input(p, '改变外力').check()
  await input(p, '改变外力 X').fill('3')
  await input(p, '施加冲量 X').fill('2')
  await input(p, '局部作用点 Z').fill('0.2')
  await button(p, '保存定时作用').click()
  await button(p, '物体').click()
  await editor(p).getByTitle('编辑物体 A').click()
  await input(p, '物体名称').fill('球甲')
  await button(p, '保存物体').click()
  await button(p, '观察设置').click()
  await input(p, '重力加速度 (m/s²)').fill('0')
  await editor(p).getByLabel('添加所求量').selectOption('vx')
  await editor(p).getByLabel('添加所求量').selectOption('wy')
  await button(p, '保存观察设置').click()
  expect((await inspect(p)).actuations?.[0]).toMatchObject({
    body: '球甲',
    time: 1,
    impulse: [2, 0, 0],
    local: [0, 0, 0.2],
    push: [3, 0, 0],
  })
  await confirm(p)
  await expect(p.locator('.results')).toContainText('5 m/s')
  await expect(p.locator('.results')).toContainText('16 rad/s')
})
