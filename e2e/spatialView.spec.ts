import { expect, test, type Page } from '@playwright/test'
import type { Body, Scene, Surface } from '../src/core/types'
import { spatialExamples } from '../src/core/spatialExamples'

const sphere: Body = {
  id: 'A',
  solid: 'sphere',
  mass: 1,
  radius: 0.2,
  center: [0, 0.2, 0],
  linear: [0, 0, 0],
  angular: [0, 0, 0],
}
const scene = (changes: Partial<Scene>): Scene => ({
  domain: 'spatial',
  title: '观察空间刚体',
  question: '求质心速度、姿态与接触点的物理量。',
  duration: 1,
  gravity: 0,
  bodies: [sphere],
  ...changes,
})
const canvas = (p: Page) => p.locator('.scene canvas[data-surfaces]')
const values = (p: Page) => p.locator('.scene .value .num')
const phase = (p: Page, index: number) => p.locator('.stage-list button').nth(index)
const icon = (p: Page, title: string) => p.getByTitle(title, { exact: true })
async function load(p: Page, s: Scene) {
  await p.getByRole('button', { name: '新题求解', exact: true }).click()
  const d = p.getByRole('dialog')
  await d.getByRole('button', { name: '结构化模型', exact: true }).click()
  const expand = d.getByRole('button', { name: '编辑空间模型 JSON', exact: true })
  if (await expand.isVisible()) await expand.click()
  await d.getByLabel('结构化模型 JSON').fill(JSON.stringify(s))
  await d.getByRole('button', { name: '确认模型并求解', exact: true }).click()
  await expect(d).not.toBeVisible()
  await expect(canvas(p)).toBeVisible()
  await icon(p, '回到起点').click()
  await expect(canvas(p)).toHaveAttribute('data-frame', '0')
  return canvas(p)
}
const errors: string[] = []
test.beforeEach(async ({ page }) => {
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
})
test.afterEach(() => expect(errors).toEqual([]))

test('空间力学模型库 · 同一帧四个角点冲量齐现，三球碰撞可依次跟随不同物体', async ({ page }) => {
  const gallery = async (title: string) => {
    await page.getByRole('button', { name: '切换例题', exact: true }).click()
    const d = page.getByRole('dialog')
    await d.getByRole('button', { name: '空间力学', exact: true }).click()
    await expect(d.locator('.library h3')).toHaveText(spatialExamples.map((s) => s.title))
    await d.getByRole('heading', { name: title, exact: true }).click()
    await phase(page, 1).click()
  }
  await gallery('方块四角同时撞击粗糙平面')
  await expect(canvas(page)).toHaveAttribute('data-impulses', '4')
  await expect(canvas(page)).toHaveAttribute('data-contacts', '4')
  await icon(page, '事件前').click()
  await expect(canvas(page)).toHaveAttribute('data-impulses', '0')
  await gallery('三球带自转同时斜向传递冲量')
  await expect(canvas(page)).toHaveAttribute('data-impulses', '2')
  const instant = await canvas(page).getAttribute('data-t')
  for (const name of ['A', 'B', 'C']) {
    await icon(page, '跟随物体 ' + name).click()
    await expect(page.locator('.spatial-contact')).toContainText('跟随 ' + name)
    await expect(canvas(page)).toHaveAttribute('data-t', instant!)
  }
  await icon(page, '重置视角').click()
  await expect(page.locator('.spatial-contact')).toHaveText('碰撞')
})

test('长方体带偏置球端 · 切换视角与转动图层，材料四元数只随求解时钟变化', async ({ page }) => {
  const view = await load(
    page,
    scene({
      bodies: [
        {
          id: 'A',
          mass: 1,
          solid: 'box',
          size: [0.6, 1, 1.4],
          linear: [0, 0, 0],
          center: [0, 0, 0],
          angular: [0, Math.PI / 2, 0],
          probes: [{ local: [0.7, 0.6, 0], radius: 0.12 }],
        },
      ],
      targets: ['wy', 'qy', 'qw'],
    }),
  )
  await expect(view).toHaveAttribute('data-rotation', '0,0,0,1')
  const start = await view.screenshot()
  await icon(page, '切换正视图').click()
  expect((await view.screenshot()).equals(start)).toBe(false)
  await expect(view).toHaveAttribute('data-rotation', '0,0,0,1')
  await icon(page, '重置视角').click()
  await page.getByRole('slider', { name: '播放进度' }).press('End')
  await expect(view).toHaveAttribute('data-t', '1')
  const q = (await view.getAttribute('data-rotation'))!.split(',').map(Number)
  expect(q[1]).toBeCloseTo(Math.SQRT1_2, 5)
  expect(q[3]).toBeCloseTo(Math.SQRT1_2, 5)
  const rotated = await view.screenshot()
  expect(rotated.equals(start)).toBe(false)
  await page.getByRole('button', { name: '转动', exact: true }).click()
  expect((await view.screenshot()).equals(rotated)).toBe(false)
  await expect(view).toHaveAttribute('data-rotation', q.join(','))
})

test('跨 z 轴的平面反弹 · 仅冲击帧显示冲量，跳转到事件两侧与速度图一致', async ({ page }) => {
  const view = await load(
    page,
    scene({
      duration: 1.5,
      bodies: [{ ...sphere, center: [0, 0, 3.2], linear: [1, 0, -2] }],
      surfaces: [{ id: '台', kind: 'plane', axis: [0, 0, 1], origin: [0, 0, 2] }],
      pairs: [{ a: 'A', b: '台', mu: 0, restitution: 1 }],
      targets: ['vz', 'Jn1', 'z'],
    }),
  )
  await expect(view).toHaveAttribute('data-surfaces', '1')
  await expect(view).toHaveAttribute('data-impulses', '0')
  await phase(page, 1).click()
  await expect(page.locator('.spatial-contact')).toHaveText('碰撞')
  await expect(view).toHaveAttribute('data-impulses', '1')
  expect(Number(await view.getAttribute('data-z'))).toBeCloseTo(2.2, 5)
  await expect(values(page)).toHaveText(['2 m/s', '4 N·s', '2.2 m'])
  await icon(page, '事件前').click()
  await expect(values(page).first()).toHaveText('-2 m/s')
  await expect(view).toHaveAttribute('data-impulses', '0')
  await icon(page, '事件后').click()
  await expect(view).toHaveAttribute('data-impulses', '1')
  await icon(page, '下一帧').click()
  await expect(view).toHaveAttribute('data-impulses', '0')
  await expect(view).toHaveAttribute('data-contacts', '0')
  await values(page).first().click()
  const graph = page.locator('.expanded-chart .graph')
  await expect(graph).toBeVisible()
  expect(await graph.innerHTML()).not.toMatch(/NaN|Infinity|undefined/)
  expect(await graph.locator('polyline').count()).toBeGreaterThanOrEqual(2)
})

test('窄屏滑滚转换 · 跟随小球放大接触点，六个图层与阶段切换均可用', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const view = await load(
    page,
    scene({
      duration: 1.5,
      gravity: 10,
      bodies: [{ ...sphere, linear: [5.6, 0, 4.2] }],
      surfaces: [{ id: '台', kind: 'plane', axis: [0, 1, 0], origin: [0, 0, 0] }],
      pairs: [{ a: 'A', b: '台', mu: 0.2, restitution: 0 }],
      targets: ['at.roll1', 'v', 'omega', 'slip1'],
    }),
  )
  await expect(page.locator('.scene .layers button')).toHaveCount(6)
  await expect(page.locator('.spatial-contact')).toContainText('滑动')
  const original = await view.screenshot()
  await icon(page, '跟随物体 A').click()
  await expect(page.locator('.spatial-contact')).toContainText('跟随 A')
  expect((await view.screenshot()).equals(original)).toBe(false)
  await phase(page, 1).click()
  await expect(page.locator('.spatial-contact')).toContainText('滚动')
  expect(Number(await view.getAttribute('data-t'))).toBeCloseTo(1, 5)
  expect(Number(await view.getAttribute('data-z'))).toBeCloseTo(3.6, 5)
  await expect(values(page).nth(0)).toHaveText('5 m/s')
  await expect(values(page).nth(1)).toHaveText('25 rad/s')
  expect(parseFloat(await values(page).nth(2).innerText())).toBeCloseTo(0, 5)
  await icon(page, '返回全景').click()
  await expect(page.locator('.spatial-contact')).not.toContainText('跟随')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('倾斜圆柱与空间弹簧 · 姿态、弹力和纵深随帧变化，支持拖动和滚轮放大', async ({ page }) => {
  const view = await load(
    page,
    scene({
      bodies: [
        {
          id: '筒',
          mass: 1,
          solid: 'cylinder',
          radius: 0.4,
          height: 1,
          linear: [0, 0, 0],
          center: [0, 0, 0],
          angular: [0, Math.PI / 2, 0],
        },
      ],
      springs: [{ id: '簧', a: '筒', localA: [0, 0.5, 0], anchor: [1, 2, -0.5], k: 2, rest: 1 }],
      targets: ['T1', 'z', 'omega'],
    }),
  )
  await expect(view).toHaveAttribute('data-links', '1')
  expect(parseFloat(await values(page).first().innerText())).toBeCloseTo(2 * (Math.sqrt(3.5) - 1), 2)
  await page.getByRole('slider', { name: '播放进度' }).press('End')
  await expect(view).toHaveAttribute('data-t', '1')
  expect(Number(await view.getAttribute('data-z'))).toBeLessThan(0)
  const initial = await view.screenshot()
  const rect = (await view.boundingBox())!
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width / 2 + 90, rect.y + rect.height / 2 - 80, { steps: 4 })
  await page.mouse.up()
  const changed = await view.screenshot()
  expect(changed.equals(initial)).toBe(false)
  await page.mouse.wheel(0, -360)
  await expect.poll(async () => !(await view.screenshot()).equals(changed)).toBe(true)
})

test('球面、圆柱面、旋转抛物面与环形管道 · 静置在最低点的球受力相同，几何形状不同', async ({ page }) => {
  const surfaces: Surface[] = [
    { id: '碗', kind: 'sphere', origin: [0, 2, 0], inside: true, radius: 2 },
    { id: '碗', kind: 'cylinder', origin: [0, 2, 0], axis: [1, 0, 0], inside: true, radius: 2 },
    { id: '碗', kind: 'paraboloid', origin: [0, 0, 0], axis: [0, 1, 0], radius: 2 },
    {
      id: '碗',
      kind: 'torus',
      origin: [-2, 0.75, 0],
      axis: [0, 1, 0],
      majorRadius: 2,
      radius: 0.75,
      inside: true,
    },
  ]
  const images: Buffer[] = []
  for (const surface of surfaces) {
    const view = await load(
      page,
      scene({
        gravity: 10,
        duration: 0.1,
        surfaces: [surface],
        pairs: [{ a: 'A', b: '碗', mu: 0, restitution: 0 }],
        targets: ['N1', 'v', 'omega'],
      }),
    )
    await expect(view).toHaveAttribute('data-surfaces', '1')
    await expect(view).toHaveAttribute('data-contacts', '1')
    await expect(values(page).first()).toHaveText('10 N')
    const png = await view.screenshot()
    expect(images.some((old) => old.equals(png))).toBe(false)
    images.push(png)
  }
})

const table: Surface = { id: '台', kind: 'plane', origin: [0, 0, 0], axis: [0, 1, 0] }
test('自由四面体落入三角网槽 · 真实转角、底面三点接触与冲量逐帧同步', async ({ page }) => {
  const view = await load(
    page,
    scene({
      gravity: 10,
      duration: 0.3,
      surfaces: [
        {
          id: '槽',
          kind: 'mesh',
          origin: [0, 0, 0],
          vertices: [
            [-2, 1, -1],
            [-1, 0, -1],
            [1, 0, -1],
            [2, 1, -1],
            [-2, 1, 1],
            [-1, 0, 1],
            [1, 0, 1],
            [2, 1, 1],
          ],
          triangles: [
            [0, 1, 5],
            [0, 4, 5],
            [1, 2, 6],
            [1, 5, 6],
            [2, 3, 7],
            [2, 6, 7],
          ],
        },
      ],
      bodies: [
        {
          id: 'A',
          mass: 1,
          solid: 'polyhedron',
          vertices: [
            [0, 0.75, 0],
            [-0.65, -0.25, -0.4],
            [0.65, -0.25, -0.4],
            [0, -0.25, 0.8],
          ],
          triangles: [
            [0, 1, 2],
            [0, 3, 1],
            [0, 2, 3],
            [1, 2, 3],
          ],
          principal: [0.15, 0.15, 0.15],
          center: [0, 0.45, 0],
          linear: [0, 0, 0],
          angular: [0, 1, 0],
        },
      ],
      pairs: [{ a: 'A', b: '槽', mu: 0, restitution: 0 }],
    }),
  )
  await expect(view).toHaveAttribute('data-mesh-faces', '6')
  await expect(view).toHaveAttribute('data-hull-faces', '4')
  const initial = await view.screenshot()
  await phase(page, 1).click()
  await expect(view).toHaveAttribute('data-impulses', '3')
  expect(Number(await view.getAttribute('data-t'))).toBeCloseTo(0.2, 5)
  expect(Number((await view.getAttribute('data-rotation'))!.split(',')[1])).toBeCloseTo(Math.sin(0.1), 5)
  expect((await view.screenshot()).equals(initial)).toBe(false)
  await icon(page, '事件前').click()
  await expect(view).toHaveAttribute('data-impulses', '0')
})
test('三维绳绷紧 · 余绳、传递冲量及张力切换同步', async ({ page }) => {
  const view = await load(
    page,
    scene({
      gravity: 10,
      bodies: [{ ...sphere, center: [0, -1, 0] }],
      ropes: [{ id: '绳', length: 2, points: [{ anchor: [0, 0, 0] }, { body: 'A' }] }],
      targets: ['slack1', 'tension1', 'v'],
    }),
  )
  await expect(view).toHaveAttribute('data-ropes', '1')
  await expect(view).toHaveAttribute('data-slack', '1')
  await expect(page.locator('.spatial-contact')).toContainText('余绳 1 m')
  const folded = await view.screenshot()
  await phase(page, 1).click()
  await expect(view).toHaveAttribute('data-slack', '0')
  await expect(view).toHaveAttribute('data-impulses', '1')
  expect(Number(await view.getAttribute('data-t'))).toBeCloseTo(Math.sqrt(0.2), 5)
  await expect(page.locator('.spatial-contact')).toContainText('绳绷紧')
  expect((await view.screenshot()).equals(folded)).toBe(false)
  await icon(page, '下一帧').click()
  await expect(view).toHaveAttribute('data-impulses', '0')
  await expect(values(page).nth(1)).toHaveText('10 N')
})
test('移动端材料压缩 · 极值时球冠、压缩标尺与动能转为储能，恢复后读数归零', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const view = await load(
    page,
    scene({
      duration: 0.2,
      bodies: [{ ...sphere, center: [0, 0.4, 0], linear: [0, -2, 0] }],
      surfaces: [table],
      pairs: [
        {
          a: 'A',
          b: '台',
          mu: 0,
          restitution: 0,
          material: { law: 'linear', stiffness: 10000, damping: 0, maxCompression: 0.08 },
        },
      ],
      targets: ['compression1', 'Uc', 'vy'],
    }),
  )
  const meter = page.getByRole('meter', { name: /法向压缩量/ })
  await expect(meter).toHaveAttribute('aria-valuenow', '0')
  await phase(page, 2).click()
  await expect(meter).toHaveAttribute('aria-valuetext', '20 毫米')
  const delta = Number(await view.getAttribute('data-compression'))
  expect(delta).toBeCloseTo(0.02, 7)
  expect(Number(await meter.getAttribute('aria-valuenow'))).toBeCloseTo(delta, 7)
  expect(Number(await view.getAttribute('data-t'))).toBeCloseTo(0.1 + Math.PI / 200, 6)
  await expect(values(page).nth(1)).toHaveText('2 J')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await page.getByRole('slider', { name: '播放进度' }).press('End')
  await expect(meter).toHaveAttribute('aria-valuenow', '0')
  await expect(view).toHaveAttribute('data-compression', '0')
  await expect(values(page).nth(2)).toHaveText('2 m/s')
})
test('滚动停止 · 滚阻力矩从接触点撤去，箭头与实时读数同时归零', async ({ page }) => {
  const view = await load(
    page,
    scene({
      duration: 2,
      gravity: 10,
      bodies: [{ ...sphere, linear: [1, 0, 0], angular: [0, 0, -5] }],
      surfaces: [table],
      pairs: [{ a: 'A', b: '台', mu: 0.2, restitution: 0, rollingResistance: 0.02 }],
      targets: ['rollingM1', 'v', 'omega'],
    }),
  )
  await expect(view).toHaveAttribute('data-rolling-moments', '1')
  await expect(page.locator('.spatial-contact')).toContainText('滚阻')
  expect(parseFloat(await values(page).first().innerText())).toBeCloseTo(0.2, 6)
  await phase(page, 1).click()
  await expect(view).toHaveAttribute('data-rolling-moments', '0')
  expect(Number(await view.getAttribute('data-t'))).toBeCloseTo(1.4, 6)
  await expect(page.locator('.spatial-contact')).not.toContainText('滚阻')
  expect(parseFloat(await values(page).first().innerText())).toBeCloseTo(0, 6)
})
test('刚性连杆和铰链 · 同帧两约束随运动更新，改变视角不改变姿态', async ({ page }) => {
  const view = await load(
    page,
    scene({
      gravity: 10,
      duration: 0.25,
      bodies: [
        { ...sphere, center: [0, 0, 0] },
        { ...sphere, id: 'B', center: [2, 0, 0] },
      ],
      joints: [
        { id: '杆', kind: 'rod', a: 'A', b: 'B', length: 2 },
        {
          id: '轴',
          kind: 'hinge',
          a: 'A',
          localA: [0, 0.2, 0],
          anchor: [0, 0.2, 0],
          axisA: [0, 0, 1],
          axisB: [0, 0, 1],
        },
      ],
    }),
  )
  await expect(view).toHaveAttribute('data-joints', '2')
  await expect(view).toHaveAttribute('data-links', '2')
  const start = await view.screenshot()
  const initial = await view.getAttribute('data-rotation')
  await page.getByRole('slider', { name: '播放进度' }).press('End')
  await expect(view).toHaveAttribute('data-t', '0.25')
  const end = await view.getAttribute('data-rotation')
  expect(end).not.toEqual(initial)
  expect((await view.screenshot()).equals(start)).toBe(false)
  await icon(page, '切换正视图').click()
  await expect(view).toHaveAttribute('data-rotation', end!)
})
