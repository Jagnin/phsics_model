import { preview } from 'vite'
import { existsSync, readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'

const inputs = JSON.parse(readFileSync('bench/exam-inputs.json', 'utf8'))
const channel =
  process.env.BROWSER_CHANNEL ||
  (existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')
    ? 'chrome'
    : existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
      ? 'msedge'
      : undefined)
const browser = await chromium.launch({ channel })
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 4188, strictPort: true },
})
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
const origin = 'http://127.0.0.1:4188'
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.route('**/*', (r) => {
  const req = r.request()
  if (!req.url().startsWith(origin + '/') || req.method() !== 'GET') {
    errors.push('Unexpected request ' + req.method())
    return r.abort()
  }
  if (req.url() === origin + '/api/status') return r.fulfill({ json: { enabled: false } })
  return r.continue()
})
const button = (name) => page.getByRole('button', { name, exact: true })
const measure = async (name, selector) =>
  button(name).evaluate(async (el, target) => {
    const t = performance.now()
    el.click()
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    do {
      await frame()
      if (performance.now() - t > 5000) throw new Error('未显示 ' + target)
    } while (!document.querySelector(target))
    // Second animation frame gives the browser a paint opportunity.
    await frame()
    return performance.now() - t
  }, selector)
function summarize(values) {
  values.sort((a, b) => a - b)
  const p = (q) => +values[Math.ceil(values.length * q) - 1].toFixed(2)
  return { n: values.length, p50: p(0.5), p95: p(0.95) }
}
try {
  await page.goto(origin)
  await button('新题求解').click()
  const parsed = [],
    rendered = []
  for (let n = 0; n < 6; n++)
    for (const key of ['js', 'slope', 'yt', 'yc', 'xc', 'sc', 'h1', 'h2', 'h3']) {
      await page.getByLabel('题目文字', { exact: true }).fill(inputs[key])
      const first = await measure('本地提取条件', '.exam h2')
      const second = await measure('确认条件并查看推导', '.exam-results')
      if (n > 0) {
        parsed.push(first)
        rendered.push(second)
      }
      assert.equal(await page.locator('.katex-error').count(), 0)
      assert.equal(await page.locator('.modal-content').evaluate((e) => e.scrollWidth - e.clientWidth), 0)
      await button('返回修改题干').click()
    }
  assert.deepEqual(errors, [])
  console.log(
    JSON.stringify({
      browser: browser.version(),
      unit: 'ms',
      parse: summarize(parsed),
      display: summarize(rendered),
    }),
  )
} finally {
  await browser.close()
  await server.close()
}
