import { expect, test, type Locator, type Page } from '@playwright/test'
import { mechanismExamples } from '../src/core/mechanismExamples'
import type { Scene, Segment } from '../src/core/types'

const starter: Scene = {
  domain: 'mechanism',
  title: '直线转入缓坡',
  question: '小车以 2 m/s 的速率沿轨道前进。求水平、竖直分速度和法向加速度。',
  duration: 2,
  gravity: 0,
  bodies: [{ id: 'A', motion: 'path', mass: 1, angle: 0, speed: 2 }],
  targets: ['vx', 'vy', 'an'],
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const json = (page: Page) => page.getByLabel('结构化模型 JSON')
const read = async (page: Page): Promise<Scene> => JSON.parse(await json(page).inputValue())
const canvas = (page: Page) => page.locator('.scene canvas[data-tracks]')
const reading = (page: Page, i: number) => page.locator('.scene .value .num').nth(i)
const edit = async (page: Page, scene?: Scene) => {
  await button(page, '编辑模型').click()
  if (scene) await json(page).fill(JSON.stringify(scene))
  const editor = page
    .locator('details.event-editor')
    .filter({ has: page.locator('summary').filter({ hasText: '拼接轨道' }) })
  await editor.locator('summary').click()
  return editor
}
async function append(editor: Locator, segment: Segment) {
  await editor
    .getByLabel('新增轨道类型')
    .selectOption(segment.smooth ? 'smooth' : segment.bend !== undefined ? 'arc' : 'line')
  await editor.getByLabel('质心弧长').fill(String(segment.length))
  if (segment.bend !== undefined) await editor.getByLabel('转向角').fill(String(segment.bend))
  await editor.getByRole('button', { name: '添加轨道段' }).click()
}
async function solve(page: Page) {
  await button(page, '确认模型并求解').click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await expect(canvas(page)).toBeVisible()
}
const errors: string[] = []
test.beforeEach(async ({ page }) => {
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
})
test.afterEach(() => expect(errors).toEqual([]))

test('进阶力学分类仅显示机构模型，检索缓和曲线例题并还原编辑器预览', async ({ page }) => {
  await button(page, '切换例题').click()
  const library = page.getByRole('dialog')
  await button(page, '进阶力学').click()
  const names = library.locator('.library h3')
  await expect(names).toHaveText(mechanismExamples.map((model) => model.title))
  const title = '缓和曲线上的滚动圆环'
  await library.getByPlaceholder('搜索模型、条件或知识点').fill(title)
  await expect(names).toHaveText([title])
  await names.first().click()
  await expect(canvas(page)).toHaveAttribute('data-tracks', '1')
  await expect(page.locator('.stage-list')).toContainText('进入缓和曲线')
  const editor = await edit(page)
  await expect(editor.locator('.rule-line')).toHaveCount(2)
  await expect(editor.getByRole('img', { name: '质心轨迹预览' }).locator('circle')).toHaveCount(3)
  expect((await read(page)).bodies[0].track).toEqual([
    { length: 3, bend: -40, smooth: true },
    { length: 3, bend: 40, smooth: true },
  ])
})

test('拼入缓和曲线后沿切线飞出，逐帧读数匹配三次切向角，修改转向角后实时反向并可重置', async ({ page }) => {
  const editor = await edit(page, starter)
  const exit = editor.getByLabel('轨道末端')
  await expect(exit).toBeDisabled()
  const track = [{ length: 1 }, { length: 2, bend: 90, smooth: true }]
  for (const segment of track) await append(editor, segment)
  await exit.selectOption('fly')
  await expect(editor.locator('.rule-line')).toHaveText([/直线.*1 m/, /缓和曲线.*2 m.*90°/])
  expect((await read(page)).bodies[0]).toEqual({ ...starter.bodies[0], exit: 'fly', track })
  const points = await editor.locator('.track-preview polyline').getAttribute('points')
  expect(points).not.toMatch(/NaN|Infinity|undefined/)
  expect(points!.split(' ').length).toBeGreaterThan(20)
  await solve(page)
  await expect(canvas(page)).toHaveAttribute('data-tracks', '1')
  const phases = page.locator('.stage-list button')
  await expect(phases).toHaveText([/初始运动/, /进入缓和曲线/, /飞出末端/])
  await page.getByTitle('回到起点').click()
  await page.getByTitle('播放', { exact: true }).click()
  await expect.poll(async () => Number(await canvas(page).getAttribute('data-t'))).toBeGreaterThan(0)
  await page.getByTitle('暂停', { exact: true }).click()
  await expect(page.getByTitle('播放', { exact: true })).toBeVisible()
  await phases.nth(1).click()
  expect(Number(await canvas(page).getAttribute('data-t'))).toBeCloseTo(0.5, 7)
  for (let n = 0; n < 5; n++) await page.getByTitle('下一帧').click()
  // 2 m 长的曲线，以 2 m/s 行进，u 为相对弧长，也是进入该段后的秒数。
  const u = Number(await canvas(page).getAttribute('data-t')) - 0.5
  expect(u).toBeGreaterThan(0)
  expect(u).toBeLessThan(1)
  const angle = (Math.PI / 2) * u * u * (3 - 2 * u)
  const expected = [2 * Math.cos(angle), 2 * Math.sin(angle), 6 * Math.PI * u * (1 - u)]
  for (const [i, value] of expected.entries()) {
    expect(parseFloat(await reading(page, i).innerText())).toBeCloseTo(value, 2)
  }
  await phases.nth(2).click()
  expect(Number(await canvas(page).getAttribute('data-t'))).toBeCloseTo(1.5, 7)
  await expect(reading(page, 1)).toHaveText('2 m/s')
  await expect(reading(page, 2)).toHaveText('0 m/s²')
  const up = await canvas(page).screenshot()
  await page.locator('.parameters .more').click()
  const bend = page.getByLabel('A 段 2 · 转向角数值')
  await bend.fill('-90')
  await bend.press('Enter')
  await expect(reading(page, 1)).toHaveText('-2 m/s')
  await expect(page.locator('.results')).toContainText('-2 m/s')
  expect((await canvas(page).screenshot()).equals(up)).toBe(false)
  await page.locator('.parameters').getByRole('button', { name: '重置' }).click()
  await expect(reading(page, 1)).toHaveText('2 m/s')
  await expect(bend).toHaveValue('90')
})

test('窄屏切换轨道物体，错误弧长及未闭合循环均不污染模型，删空后清理末端选项', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const scene: Scene = {
    ...starter,
    bodies: [starter.bodies[0], { ...starter.bodies[0], id: 'B', y: 3, speed: 1 }],
  }
  const editor = await edit(page, scene)
  const body = editor.getByLabel('轨道物体')
  const exit = editor.getByLabel('轨道末端')
  await body.selectOption({ label: 'B' })
  await append(editor, { length: -2, bend: 25, smooth: true })
  await expect(editor.getByRole('alert')).toContainText('弧长')
  expect(await read(page)).toEqual(scene)
  await append(editor, { length: 4, bend: 30 })
  await exit.selectOption('repeat')
  await expect(editor.getByRole('alert')).toContainText('闭合')
  await expect(exit).toHaveValue('straight')
  await body.selectOption({ label: 'A' })
  await expect(editor.getByRole('alert')).toHaveCount(0)
  await body.selectOption({ label: 'B' })
  await exit.selectOption('fly')
  await editor.getByLabel('支撑方式').selectOption('left')
  await append(editor, { length: 0.5 })
  await editor.getByTitle('删除第 1 段').click()
  const b = (await read(page)).bodies[1]
  expect(b).toEqual({ ...scene.bodies[1], track: [{ length: 0.5 }], exit: 'fly', support: 'left' })
  await body.selectOption({ label: 'A' })
  await expect(exit).toBeDisabled()
  await expect(editor.locator('.track-preview')).toHaveCount(0)
  await append(editor, { length: 2, bend: -60, smooth: true })
  await expect(editor.locator('.track-preview circle')).toHaveCount(2)
  await expect(editor.locator('.rule-line')).toContainText('缓和曲线')
  expect((await read(page)).bodies[1]).toEqual(b)
  expect(await page.locator('.modal-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await body.selectOption({ label: 'B' })
  await editor.getByTitle('删除第 1 段').click()
  await expect(exit).toBeDisabled()
  await expect(editor.locator('.track-preview')).toHaveCount(0)
  expect((await read(page)).bodies[1]).toEqual({ ...scene.bodies[1], support: 'left' })
  await solve(page)
  await expect(canvas(page)).toHaveAttribute('data-tracks', '2')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('闭合圆轨运行一圈后继续转弯，改成切线延长重新求解后法向加速度归零', async ({ page }) => {
  let editor = await edit(page, { ...starter, duration: 1.25 })
  await append(editor, { length: 2, bend: 360 })
  await editor.getByLabel('轨道末端').selectOption('repeat')
  await solve(page)
  const clock = page.getByRole('slider', { name: '播放进度' })
  await clock.press('End')
  await expect(canvas(page)).toHaveAttribute('data-t', '1.25')
  await expect(reading(page, 1)).toHaveText('2 m/s')
  expect(parseFloat(await reading(page, 2).innerText())).toBeCloseTo(4 * Math.PI, 2)
  editor = await edit(page)
  await expect(editor.getByLabel('轨道末端')).toHaveValue('repeat')
  await append(editor, { length: 1 })
  await expect(editor.getByRole('alert')).toContainText('闭合')
  await expect(editor.locator('.rule-line')).toHaveCount(1)
  await editor.getByLabel('轨道末端').selectOption('straight')
  await solve(page)
  await clock.press('End')
  await expect(reading(page, 0)).toHaveText('2 m/s')
  await expect(reading(page, 2)).toHaveText('0 m/s²')
})
