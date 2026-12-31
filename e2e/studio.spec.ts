import { expect, test, type Page } from '@playwright/test'
import { examples, solve } from '../src/core/solve'

const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const range = (p: Page) => p.getByRole('slider', { name: '播放进度' })
const canvas = (p: Page) => p.locator('canvas[data-frame]')
const errors: string[] = []
test.beforeEach(async ({ page }) => {
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto('/')
  await expect(canvas(page)).toBeVisible()
})
test.afterEach(() => expect(errors).toEqual([]))

test('逐帧、播放、暂停、解题步骤和读数使用同一时刻', async ({ page: p }) => {
  await expect(p.locator('.value').first()).toContainText('3.268')
  await p.getByTitle('回到起点').click()
  await expect(canvas(p)).toHaveAttribute('data-t', '0')
  await p.getByTitle('下一帧').click()
  await expect(canvas(p)).toHaveAttribute('data-frame', '1')
  await p.getByTitle('上一帧').click()
  await expect(range(p)).toHaveValue('0')
  await p.getByTitle('播放', { exact: true }).click()
  await expect.poll(async () => Number(await range(p).inputValue())).toBeGreaterThan(3)
  await p.getByTitle('暂停').click()
  await p.getByText('求末速度', { exact: true }).click()
  await expect(canvas(p)).toHaveAttribute('data-t', '2')
  await expect(p.locator('.value').nth(1)).toContainText('6.536')
  await btn(p, '数据图表').click()
  await expect(p.locator('.analysis .graph')).toBeVisible()
  await p.locator('.analysis .graph').click()
  expect(Number(await canvas(p).getAttribute('data-t'))).toBeLessThan(1.1)
  await expect(p.locator('.katex-error')).toHaveCount(0)
})
test('相机旋转、缩放、复位、矢量开关和全屏', async ({ page: p }) => {
  const shot = () => canvas(p).evaluate((el: HTMLCanvasElement) => el.toDataURL())
  const original = await shot()
  const b = (await canvas(p).boundingBox())!
  await p.mouse.move(b.x + b.width * 0.45, b.y + b.height * 0.58)
  await p.mouse.down()
  await p.mouse.move(b.x + b.width * 0.65, b.y + b.height * 0.6, { steps: 5 })
  await p.mouse.up()
  await expect.poll(async () => (await shot()) !== original).toBeTruthy()
  const rotated = await shot()
  await p.mouse.wheel(0, -180)
  await expect.poll(async () => (await shot()) !== rotated).toBeTruthy()
  await p.getByTitle('重置视角').click()
  await expect.poll(async () => (await shot()) === original).toBeTruthy()
  await btn(p, '受力').click()
  await expect.poll(async () => (await shot()) !== original).toBeTruthy()
  await p.getByTitle('全屏查看').click()
  await expect(p.locator('.scene.expanded')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(p.locator('.scene.expanded')).toHaveCount(0)
})
test('参数改变即时重算，错误条件隐藏旧画面并支持恢复', async ({ page: p }) => {
  const input = p.getByLabel('斜面倾角数值', { exact: true })
  await input.fill('0')
  await input.press('Enter')
  await expect(p.locator('.value').first().locator('.num')).toHaveText('0 m/s²')
  await expect(p.locator('.modified')).toBeVisible()
  const mass = p.getByLabel('质量数值', { exact: true })
  await mass.fill('-1')
  await mass.press('Enter')
  await expect(p.getByRole('alert')).toContainText('质量')
  await expect(canvas(p)).toHaveCount(0)
  await expect(p.locator('.analysis')).toHaveCount(0)
  await btn(p, '重置').click()
  await expect(p.locator('.value').first()).toContainText('3.268')
})
test('离线提取、缺少条件提示、组合场景和联动速度', async ({ page: p }) => {
  await btn(p, '新题求解').click()
  await p.getByLabel('题目文字').fill('小球从高处自由落体，求落地时间。')
  await btn(p, '本地提取条件').click()
  await expect(p.getByRole('alert')).toContainText('高度')
  await btn(p, '组合例题').click()
  await btn(p, '本地提取条件').click()
  const json = p.getByLabel('结构化模型 JSON')
  expect(JSON.parse(await json.inputValue()).links.length).toBe(2)
  await btn(p, '确认模型并求解').click()
  await expect(p.locator('h1')).toContainText('轻绳')
  await expect(p.locator('.results')).toContainText('张力')
  const a = p.getByLabel('A · 初速度数值', { exact: true })
  await a.fill('0.2')
  await a.press('Enter')
  await btn(p, '物理模型').click()
  await expect(p.locator('.object').nth(1)).toContainText('0.2 m/s')
})
test('JSON 输入拦截量纲错误，纠正后按模型求解', async ({ page: p }) => {
  await btn(p, '编辑模型').click()
  const json = p.getByLabel('结构化模型 JSON')
  const model = JSON.parse(await json.inputValue())
  model.units = { mass: 's' }
  await json.fill(JSON.stringify(model))
  await btn(p, '确认模型并求解').click()
  await expect(p.getByRole('alert')).toContainText('单位')
  model.units.mass = 'kg'
  model.bodies[0].mu = 0
  await json.fill(JSON.stringify(model))
  await btn(p, '确认模型并求解').click()
  await expect(p.locator('.value').first().locator('.num')).toHaveText('5 m/s²')
})
test('离线图片和手写预览没有发起解析请求', async ({ page: p }) => {
  const calls: string[] = []
  p.on('request', (r) => {
    if (r.method() === 'POST' || r.url().startsWith('https:')) calls.push(r.url())
  })
  await btn(p, '新题求解').click()
  await btn(p, '上传图片').click()
  await p.locator('input[type=file]').setInputFiles({
    name: 'test.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  })
  await expect(p.getByAltText('本机预览')).toBeVisible()
  await expect(p.locator('.notice')).toContainText('当前离线')
  await btn(p, '手写题目').click()
  const box = (await p.locator('.ink').boundingBox())!
  await p.mouse.move(box.x + 25, box.y + 15)
  await p.mouse.down()
  await p.mouse.move(box.x + 120, box.y + 35, { steps: 6 })
  await p.mouse.up()
  await expect(btn(p, '撤回')).toBeEnabled()
  await btn(p, '结构化模型').click()
  await expect(p.locator('.ref-image')).toHaveCount(2)
  expect(calls).toEqual([])
})
test('所有离线示例都能从模型库载入，图形与公式有效', async ({ page: p }) => {
  test.setTimeout(75000)
  for (const [i, ex] of examples.entries()) {
    await btn(p, '模型库').click()
    await p.locator('.library>button').nth(i).click()
    await expect(p.locator('h1')).toHaveText(ex.title)
    await expect(p.locator('.results')).toBeVisible()
    await expect(p.locator('.katex-error')).toHaveCount(0)
    if (['field', 'dynamics', 'collision', 'circular', 'mechanism', 'spatial', 'fem'].includes(ex.domain)) {
      await expect(canvas(p)).toBeVisible()
      const { frames } = solve(ex)
      const end = frames.at(-1)!.t
      // Sampling clusters near impulses. The thumb tracks actual time, not frame count.
      const closest = frames.reduce(
        (best, f, i) => (Math.abs(f.t - 0.6 * end) <= Math.abs(frames[best].t - 0.6 * end) ? i : best),
        0,
      )
      await expect(canvas(p)).toHaveAttribute('data-frame', String(closest))
      expect(Number(await canvas(p).getAttribute('data-t'))).toBeCloseTo(frames[closest].t, 6)
      const thumb = await range(p).evaluate((el: HTMLInputElement) => +el.value / +el.max)
      expect(thumb).toBeCloseTo(frames[closest].t / end, 7)
    } else await expect(p.locator('.diagram svg')).toBeVisible()
  }
})
test('电压滑块实时影响电流，入射角切换到全反射', async ({ page: p }) => {
  await btn(p, '模型库').click()
  await p.getByText('串并联电路的功率', { exact: true }).click()
  const u = p.getByLabel('电源电压数值', { exact: true })
  await u.fill('24')
  await u.press('Enter')
  await expect(p.locator('.diagram')).toContainText('6 A')
  await btn(p, '模型库').click()
  await p.getByText('从玻璃射向空气', { exact: true }).click()
  const a = p.getByLabel('入射角数值', { exact: true })
  await a.fill('60')
  await a.press('Enter')
  await expect(p.locator('.steps')).toContainText('判断全反射')
})
test('手机窄屏无横向溢出，手势区、图表和弹窗可达', async ({ page: p }) => {
  for (const width of [320, 390, 768, 1024]) {
    await p.setViewportSize({ width, height: 844 })
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await expect(canvas(p)).toBeVisible()
    await btn(p, '数据图表').click()
    await expect(p.locator('.graph')).toBeVisible()
    await btn(p, '新题求解').click()
    const d = p.getByRole('dialog')
    expect(await d.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    await p.keyboard.press('Escape')
  }
})
