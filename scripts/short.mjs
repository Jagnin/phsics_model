// Score only quantities visible through the UI target selection, never an
// unrelated value in the complete internal solution.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import katex from 'katex'
const get = (name) => import(pathToFileURL(resolve(process.env.EXAM_CORE ?? 'src/core', name + '.ts')))
const { interpretOffline } = await get('parse')
const { solve } = await get('solve')
const { prioritized } = await get('targets')
const groups = JSON.parse(readFileSync('bench/short.json', 'utf8'))
const results = []
for (const [group, items] of Object.entries(groups)) {
  for (const { topic, text, key, value, unit } of items) {
    if (!text || !key || !Number.isFinite(value) || typeof unit !== 'string') throw Error('量值不完整')
    try {
      const d = interpretOffline(text)
      const answers =
        d.kind === 'derivation' ? d.report.answers : prioritized(d.scene, solve(d.scene).metrics)
      for (const a of answers) if (a.tex) katex.renderToString(a.tex, { throwOnError: true })
      const chosen = answers.find((a) => a.key === key)
      const ok =
        chosen &&
        chosen.unit === unit &&
        Number.isFinite(chosen.value) &&
        Math.abs(chosen.value - value) <= 1e-7 * Math.max(1e-12, Math.abs(value)) &&
        !d.report?.missing.length
      results.push({
        group,
        topic,
        key,
        value,
        unit,
        actual: chosen?.value,
        ok: Boolean(ok),
        message: ok ? '通过' : '核对量值与目标',
      })
    } catch (e) {
      if (e?.constructor !== Error) throw e
      results.push({ group, topic, key, value, unit, ok: false, message: e.message })
    }
  }
}
if (process.env.EXAM_JSON) console.log(JSON.stringify(results, null, 2))
else {
  console.table(results)
  for (const group of Object.keys(groups)) {
    const r = results.filter((x) => x.group === group)
    console.log(group + ' 组', r.filter((x) => x.ok).length + '/' + r.length)
  }
  console.log('只统计原创短题。各组首次冻结得分见 docs/recheck.md，改题后的结果只用于回归。')
}
