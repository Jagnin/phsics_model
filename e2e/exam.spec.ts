import next from '../bench/exam-next.json' with { type: 'json' }
import daily from '../bench/short.json' with { type: 'json' }
import inputs from '../bench/exam-inputs.json' with { type: 'json' }
import { test, expect, type Page } from '@playwright/test'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
async function begin(p: Page, text?: string) {
  await p.goto('/')
  await button(p, '新题求解').click()
  if (text) await p.getByLabel('题目文字', { exact: true }).fill(text)
  else await button(p, '综合推导例题').click()
  await button(p, '本地提取条件').click()
}
test('竖屏离线分问推导、修改电容并复算，不向外传题', async ({ page: p }) => {
  const calls: string[] = []
  p.on('request', (r) => {
    if (r.method() === 'POST') calls.push(r.url())
  })
  await p.setViewportSize({ width: 360, height: 810 })
  await begin(p)
  const results = p.locator('.exam-results')
  await expect(results).toHaveCount(0)
  await button(p, '确认条件并查看推导').click()
  await expect(results.locator('[data-key=charge] strong')).toHaveText('1 C')
  await expect(results.locator('[data-key=totalTime] strong')).toHaveText('4.49643 s')
  await expect(p.locator('.exam-step')).toHaveCount(4)
  await expect(p.locator('.katex-error')).toHaveCount(0)
  expect(await p.locator('.modal-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await button(p, '返回修改题干').click()
  const area = p.getByLabel('题目文字', { exact: true })
  await area.fill((await area.inputValue()).replace('500mF', '250mF'))
  await button(p, '本地提取条件').click()
  await button(p, '确认条件并查看推导').click()
  await expect(results.locator('[data-key=charge] strong')).toHaveText('0.5 C')
  expect(calls).toHaveLength(0)
})
test('墙间碰撞可以核对分问与极限和', async ({ page: p }) => {
  await begin(
    p,
    '光滑水平面左右两侧有固定墙，木板质量3kg，初始静靠左墙。质量1kg的滑块从板左端以初速度4m/s向右运动。滑块始终留在板上，不碰墙，每次碰墙前两者都已同速，板与墙完全弹性碰撞。动摩擦因数0.2，g=10m/s²。求首次碰墙时木板所受冲量大小、最短板长、相对滑动总时间。',
  )
  await button(p, '确认条件并查看推导').click()
  await expect(p.locator('[data-key=minLength] strong')).toHaveText('3.75 m')
  await expect(p.locator('[data-key=impulse] strong')).toHaveText('6 N·s')
  await expect(p.locator('.katex-error')).toHaveCount(0)
})
test('不支持的分区磁场说明物理边界', async ({ page: p }) => {
  await begin(p, '带电粒子穿过有界磁场。（1）求速率。（2）试证明轨迹均经过同一点。')
  await expect(p.getByRole('alert')).toContainText('分区场')
  await expect(p.locator('.exam-results')).toHaveCount(0)
})
test('斜面上滑先减速再掉头，初态问题只展示初始值', async ({ page: p }) => {
  await begin(
    p,
    '质量2kg的滑块从倾角30°的斜面底端，以初速度2m/s沿斜面上滑，动摩擦因数0.2，g=10。求刚开始上滑的加速度。',
  )
  await button(p, '确认模型并求解').click()
  await expect(p.locator('.results .metric')).toHaveCount(1)
  await expect(p.locator('.results')).toContainText('-6.73205')
})
test('分区轨迹只展示已经解出的量，提示未解条件', async ({ page: p }) => {
  await p.setViewportSize({ width: 375, height: 812 })
  await begin(p, inputs.h2.replace('经过P点', '经过Z点'))
  await expect(p.getByRole('alert')).toContainText('第三次')
  await button(p, '确认条件并查看推导').click()
  await expect(p.getByRole('alert')).toContainText('此问未解')
  await expect(p.locator('.exam-results > div')).toHaveCount(3)
  await expect(p.locator('[data-key=chargeSign]')).toContainText('负电')
  await expect(p.locator('[data-key=voltage] .katex')).toHaveCount(1)
  await expect(p.locator('.katex-error')).toHaveCount(0)
  expect(await p.locator('.modal-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})
test('弹簧综合题的关系式与适用条件同步显示', async ({ page: p }) => {
  await begin(p, inputs.h3)
  await button(p, '确认条件并查看推导').click()
  await expect(p.locator('[data-key=friction] .katex')).toHaveCount(1)
  await expect(p.locator('.exam-results > div')).toHaveCount(3)
  await expect(p.locator('.exam')).toContainText('匀减速')
  await expect(p.locator('.katex-error')).toHaveCount(0)
  await expect(p.getByRole('alert')).toHaveCount(0)
})
for (const [id, count] of [
  ['h1', 2],
  ['h2', 3],
] as const)
  test('跨区轨迹选择、叠加与逐段坐标 ' + id, async ({ page: p }) => {
    await p.setViewportSize({ width: 360, height: 810 })
    await begin(p, inputs[id])
    await button(p, '确认条件并查看推导').click()
    await expect(p.getByRole('alert')).toHaveCount(0)
    const region = p.getByRole('region', { name: '轨迹核对' })
    const paths = region.getByRole('group', { name: '候选路径' }).getByRole('button')
    await expect(paths).toHaveCount(count)
    const bar = region.getByRole('slider')
    await expect(bar).toHaveValue('0')
    await region.getByRole('button', { name: '下一步' }).click()
    await expect(bar).not.toHaveValue('0')
    await paths.last().click()
    await expect(bar).toHaveValue('0')
    await region.getByRole('checkbox').check()
    await bar.press('End')
    await expect(bar).toHaveValue('1000')
    await expect(region.getByRole('status')).toContainText(id === 'h2' ? '再次经过' : '静止')
    await expect(p.locator('.katex-error')).toHaveCount(0)
    expect(await p.locator('.modal-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  })
test('跨区轨迹例题在核对之后生成路径', async ({ page: p }) => {
  await p.goto('/')
  await button(p, '新题求解').click()
  await button(p, '跨区轨迹例题').click()
  await button(p, '本地提取条件').click()
  await button(p, '确认条件并查看推导').click()
  await expect(p.getByRole('region', { name: '轨迹核对' })).toBeVisible()
})
test('分层场模型沿用结构化输入，数值更新后重新求解', async ({ page: p }) => {
  await p.goto('/')
  await button(p, '新题求解').click()
  await button(p, '结构化模型').click()
  const area = p.getByLabel('结构化模型 JSON')
  await p.getByText('模型字段与单位', { exact: true }).click()
  await button(p, '填入分层场例题').click()
  const data = JSON.parse(await area.inputValue())
  await button(p, '确认模型并求解').click()
  await button(p, '确认条件并查看推导').click()
  await expect(p.locator('[data-key=distance] strong')).toHaveText('3 m')
  await expect(p.locator('[data-key=time]')).toHaveCount(0)
  await button(p, '返回修改模型').click()
  data.layers = [{ width: 1, magnetic: [4, 4] }]
  await area.fill(JSON.stringify(data))
  await button(p, '确认模型并求解').click()
  await button(p, '确认条件并查看推导').click()
  await expect(p.locator('[data-key=distance] strong')).toHaveText('0.5 m')
  await expect(p.locator('[data-key=direction] strong')).toHaveText('90 °')
  await expect(p.locator('.katex-error')).toHaveCount(0)
})
test('只有等效电阻时不要求电压，也不把测试电压当成已知量', async ({ page: p }) => {
  await begin(p, daily.C[3].text)
  await button(p, '确认条件并查看推导').click()
  await expect(p.locator('[data-key=resistance] strong')).toHaveText('7 Ω')
  await expect(p.locator('.exam-results > div')).toHaveCount(1)
  await expect(p.locator('.exam')).toContainText('节点电流')
})
test('三角形磁区保留面积可达性警告', async ({ page: p }) => {
  await begin(p, next.a1)
  await expect(p.getByRole('alert')).toContainText('不重叠')
  await button(p, '确认条件并查看推导').click()
  await expect(p.locator('[data-key=areaBound]')).toContainText('下界')
  await expect(p.locator('[data-key=area]')).toHaveCount(0)
})
for (const id of ['a2', 'a3', 'a4'] as const) {
  test('竖屏逐问推导 ' + id, async ({ page: p }) => {
    await p.setViewportSize({ width: 375, height: 810 })
    await begin(p, next[id])
    await button(p, '确认条件并查看推导').click()
    await expect(p.locator('.exam-results > div')).toHaveCount(id === 'a2' ? 4 : 3)
    await expect(p.getByRole('alert')).toHaveCount(0)
    await expect(p.locator('.katex-error')).toHaveCount(0)
    expect(await p.locator('.modal-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  })
}
