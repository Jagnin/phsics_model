import { expect, test, type Page } from '@playwright/test'
import type { Scene } from '../src/core/types'
import { stageExamples } from '../src/core/stageExamples'

const canvas = (page: Page) => page.locator('.scene canvas[data-frame]')
const jump = (page: Page, label: string) => page.getByTitle(label, { exact: true })
const step = (page: Page, n: number) => page.locator('.stage-list button').nth(n)
const errors: string[] = []

test.beforeEach(async ({ page }) => {
  errors.length = 0
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
})
test.afterEach(() => expect(errors).toEqual([]))

async function load(page: Page, scene: Scene) {
  await page.getByRole('button', { name: '新题求解', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '结构化模型', exact: true }).click()
  await dialog.getByLabel('结构化模型 JSON').fill(JSON.stringify(scene))
  await dialog.getByRole('button', { name: '确认模型并求解', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(page.locator('.stage-list')).toBeVisible()
  await expect(canvas(page)).toBeVisible()
}

test('三车接力碰撞中速度读数、阶段和两侧跳转一致', async ({ page }) => {
  const example = stageExamples.find((s) => s.title === '三辆小车接力碰撞')!
  await load(page, example)
  const readings = page.locator('.scene .values .num')
  await step(page, 1).click()
  await expect(readings).toHaveText(['0 m/s', '4 m/s', '0 m/s'])
  expect(Number(await canvas(page).getAttribute('data-t'))).toBeCloseTo(0.5, 6)
  await step(page, 2).click()
  await expect(readings).toHaveText(['0 m/s', '0 m/s', '4 m/s'])
  expect(Number(await canvas(page).getAttribute('data-t'))).toBeCloseTo(1.25, 6)
  await jump(page, '事件前').click()
  await expect(readings).toHaveText(['0 m/s', '4 m/s', '0 m/s'])
  await jump(page, '事件后').click()
  await expect(readings).toHaveText(['0 m/s', '0 m/s', '4 m/s'])
})

test('事件前后逐帧切换，非均匀时间轴、场景、图表与瞬时冲量同步', async ({ page }) => {
  await load(page, {
    domain: 'dynamics',
    title: '水平推车离台',
    question:
      '质量 1 kg 的小车以 2 m/s 向右运动，0.5 s 时受到 2 N·s 的向右冲量，2 s 时离开轨道。取重力加速度 10 m/s²，观察至 2.5 s。',
    gravity: 10,
    duration: 2.5,
    bodies: [{ id: 'A', kind: 'rail', angle: 0, speed: 2, mass: 1, x: 0, y: 2 }],
    events: [
      {
        id: '推车',
        when: { kind: 'time', value: 0.5 },
        actions: [{ kind: 'impulse', body: 'A', impulse: 2 }],
      },
      { id: '离台', when: { kind: 'time', value: 2 }, actions: [{ kind: 'launch', body: 'A' }] },
    ],
  })
  await step(page, 1).click()
  await expect(canvas(page)).toHaveAttribute('data-phase', '1')
  await expect(canvas(page)).toHaveAttribute('data-t', '0.5')
  const after = Number(await canvas(page).getAttribute('data-frame'))
  const slider = page.getByRole('slider', { name: '播放进度' })
  expect(await slider.evaluate((e: HTMLInputElement) => +e.value / +e.max)).toBeCloseTo(0.2, 5)
  await jump(page, '事件前').click()
  await expect(canvas(page)).toHaveAttribute('data-phase', '0')
  await expect(canvas(page)).toHaveAttribute('data-frame', String(after - 1))
  await jump(page, '事件后').click()
  await expect(canvas(page)).toHaveAttribute('data-frame', String(after))
  await page.locator('.time-events button').nth(1).click()
  await expect(canvas(page)).toHaveAttribute('data-t', '2')
  await expect(step(page, 2)).toHaveAttribute('aria-current', 'step')
  await page.locator('.value').first().click()
  const graph = page.locator('.expanded-chart .graph')
  await expect(graph).toBeVisible()
  expect(await graph.locator('polyline').count()).toBeGreaterThanOrEqual(2)
  expect(await graph.innerHTML()).not.toMatch(/NaN|Infinity|undefined/)
  await graph.click()
  await expect(canvas(page)).toHaveAttribute('data-phase', '1')
  await slider.press('ArrowRight')
  await expect(canvas(page)).toHaveAttribute('data-phase', '1')
})

test('手机端对照松绳、绷紧与切断三个阶段，横向选择不会撑开页面', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await load(page, {
    domain: 'dynamics',
    title: '运输拖绳',
    question:
      '前车以 1 m/s 向右运动，后车静止，质量均为 1 kg。初有半米余绳，绷紧后于第 1.5 秒切断。忽略轨道摩擦。',
    gravity: 10,
    duration: 2.5,
    allowSlack: true,
    bodies: [
      { id: 'A', kind: 'rail', angle: 0, speed: 0, mass: 1, x: 0, y: 0 },
      { id: 'B', kind: 'rail', angle: 0, speed: 1, mass: 1, x: 2, y: 0 },
    ],
    links: [{ kind: 'rope', id: 'R', a: 'A', b: 'B', slack: 0.5 }],
    events: [{ id: '剪断', when: { kind: 'time', value: 1.5 }, actions: [{ kind: 'cut', link: 'R' }] }],
  })
  await step(page, 0).click()
  await expect(canvas(page)).toHaveAttribute('data-slack', '1')
  await expect(canvas(page)).toHaveAttribute('data-links', '1')
  await step(page, 1).click()
  await expect(canvas(page)).toHaveAttribute('data-slack', '0')
  expect(Number(await canvas(page).getAttribute('data-t'))).toBeCloseTo(0.5, 5)
  await step(page, 2).click()
  await expect(canvas(page)).toHaveAttribute('data-links', '0')
  await jump(page, '事件前').click()
  await expect(canvas(page)).toHaveAttribute('data-links', '1')
  await jump(page, '事件后').click()
  await expect(canvas(page)).toHaveAttribute('data-links', '0')
  await page.locator('.stage-detail').click()
  await expect(page.locator('.stage-detail')).toHaveAttribute('aria-expanded', 'true')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
  await jump(page, '全屏查看').click()
  await expect(step(page, 2)).toBeInViewport()
  await jump(page, '退出全屏').click()
})
