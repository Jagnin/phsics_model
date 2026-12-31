import { readdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

function run(...args) {
  const proc = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 16777216 })
  if (proc.error) throw proc.error
  if (proc.status !== 0) {
    console.error(proc.stdout.slice(-2000), proc.stderr.slice(-1500))
    process.exitCode = 1
  }
  return proc.stdout
}

const sections = []
for (const file of readdirSync('tests').filter((n) => n.endsWith('.test.ts'))) {
  const tap = run('--import', 'tsx', '--test', '--test-reporter=tap', 'tests/' + file)
  const records = Array.from(tap.matchAll(/^(not ok|ok) \d+ - ([^\r\n]+)/gm), (m) => ({
    name: m[2],
    ok: m[1] === 'ok' && !/# (SKIP|TODO)/.test(m[2]),
  }))
  if (!records.length || records.length !== Number(tap.match(/^# tests (\d+)/m)?.[1]))
    throw Error(file + ' 的测试输出不完整')
  sections.push({ title: 'tests/' + file, records })
}
const data = JSON.parse(run(resolve('node_modules/@playwright/test/cli.js'), 'test', '--reporter=json'))
function specs(suite) {
  return [...suite.specs, ...(suite.suites ?? []).flatMap(specs)]
}
if (!data.suites?.length || data.errors?.length) throw Error('浏览器测试未完整执行')
for (const suite of data.suites) {
  const records = specs(suite).map((s) => ({
    name: s.title,
    ok: s.ok && s.tests.length > 0 && s.tests.every((t) => t.status === 'expected'),
  }))
  if (!records.length) throw Error('浏览器测试未执行 ' + suite.file)
  sections.push({ title: 'e2e/' + suite.file, records })
}
const lines = [
  '# 实测记录',
  '',
  '本次执行使用 Node.js ' +
    process.version +
    '，在 ' +
    process.platform +
    ' 上测试。生成时间 ' +
    new Date().toISOString().slice(0, 19).replace('T', ' ') +
    ' UTC。',
  '',
  '运行 `npm run verify` 可重新构建并生成本报告。构建通过后按文件执行测试，浏览器用生产构建的本机预览服务。拒答用例通过表示程序按预期中止并提示补充条件。测试项数包含边界、界面及协议检查，不能当作独立题目数量或真实 AI 正确率。',
  '',
  '| 测试文件 | 通过 | 失败或未执行 |',
  '| --- | ---: | ---: |',
]
let count = 0,
  fail = 0
for (const { title, records } of sections) {
  const n = records.filter((r) => !r.ok).length
  count += records.length
  fail += n
  lines.push('| [' + title + '](../' + title + ') | ' + (records.length - n) + ' | ' + n + ' |')
}
lines.push(
  '| **总计** | **' + (count - fail) + '** | **' + fail + '** |',
  '',
  '没有调用真实外部模型。印刷题、手写稿、复杂示意图的识别质量和实体移动设备手势仍待验证。',
  '',
)
for (const { title, records } of sections) {
  lines.push('## ' + title, '', '| 状态 | 用例 |', '| --- | --- |')
  records.forEach(({ name, ok }) =>
    lines.push('| ' + (ok ? '通过' : '未通过') + ' | ' + name.replaceAll('|', '\\|') + ' |'),
  )
  lines.push('')
}
writeFileSync('docs/verification.md', lines.join('\n'))
console.log('已执行 ' + count + ' 项检查，通过 ' + (count - fail) + ' 项，失败或未完成 ' + fail + ' 项。')
if (fail) process.exitCode = 1
