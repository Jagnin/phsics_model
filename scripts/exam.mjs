import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { cpus } from 'node:os'
import { performance } from 'node:perf_hooks'
import katex from 'katex'

// These keys are confined to the grader. An input is always solved before looking up its reference.
// A multi-output subquestion is correct only when all requested values and units are correct.
// Symbolic forms are regression snapshots after a manual derivation check, not a CAS.
const raw = String.raw
const unseen = process.argv.includes('--unseen')
// Historical holdouts are now regression cases. Results from the original freezes stay archived.
const next = process.argv.includes('--next')
if (next && unseen) throw Error('请按组运行。')
const rubric = next
  ? {
      a1: [
        { speedRange: raw`0<v\le v_{\max},\quad v_{\max}=\frac{qBL}{2m}`, time: raw`t=\frac{2\pi m}{3qB}` },
        { exitSpeed: raw`v_0=\frac{\sqrt{3}qBL}{3m}` },
        { focusField: raw`B_1=\frac{2\sqrt{3}B}{3}` },
        null,
      ],
      a2: [
        { v1: raw`v_1=\sqrt{gx_0}` },
        { v2: raw`v_2=\frac{\sqrt{5gx_0}}{2}` },
        { v3: raw`v_3=\frac{\sqrt{5gx_0}}{3}` },
        { Q: raw`Q=\frac{\sqrt{5gx_0}mgt_1}{2}=\frac{2\sqrt{30}\pi mgx_0}{3}` },
      ],
      a3: [
        { specific: raw`\frac em=2\frac E{dB^2}` },
        { maxSpeed: raw`u_{\max}=2\sqrt{2}\frac EB` },
        { roundTime: raw`t=\left(2\sqrt{3}-2\sqrt{2}+\frac{1}{3}\pi\right)\frac{dB}E` },
      ],
      a4: [
        { voltage: raw`U=\frac{2E_k-mv_0^2}{2e}` },
        { field: raw`B_1=\frac{1}{2}\frac{mv}{eL}` },
        { direction: [-45, '°'] },
      ],
    }
  : unseen
    ? {
        s1: [
          { voltage: raw`U_0=\frac{eB^2R^2}{2m}` },
          { time: raw`t=\frac{2\pi m}{eB}` },
          { area: raw`S=\frac{(19+4\sqrt{3})\pi+6\sqrt{3}}{12}R^2` },
        ],
        s2: [
          { E: raw`E=\frac{3mv_0^2}{2qd},\quad -\hat y` },
          { B1: raw`B_1=\frac{3mv_0}{4qd},\quad \otimes`, B2: raw`B_2=\frac{3mv_0}{2qd},\quad \otimes` },
          {
            position: raw`(x_{n},y_{n})=\left(\frac{\left(12n+4\right)d}{3},0\right),\quad n=1,2,\ldots`,
            time: raw`t_{n}=\frac{\left[(6n-2)\pi+4n\right]d}{3v_0},\quad n=1,2,\ldots`,
          },
        ],
      }
    : {
        js: [{ impulse: [4, 'N·s'] }, { minLength: [13 / 3, 'm'] }, { totalSlipTime: [4, 's'] }],
        slope: [
          { impactSpeed: [2, 'm/s'] },
          { stopTime: [0.25, 's'], heat: [6.5, 'J'] },
          { maxHeight: [0.6, 'm'] },
        ],
        yt: [
          { clearance: raw`\ell_{\min}=\frac{2m v_0^2}{(M+m)\mu g}` },
          { returns: [0, ''], finalGap: raw`d_{\rm f}=\frac{11}{100}\frac{v_0^2}{\mu g}` },
        ],
        yc: [
          { charge: [0.25, 'C'] },
          { firstTime: [1, 's'], capacitorEnergy: [0.5, 'J'] },
          { totalTime: [1.5 * (1 + Math.sqrt(0.2)), 's'] },
        ],
        hd: [null, null, null, null],
        hrb: [null, null, null],
        aq: [null, null, null],
        xc: [
          { omega0: raw`\omega_0=\frac{eB}{m}` },
          { v: raw`v=\frac{eE}{\sqrt{k^2+(m\omega-eB)^2}}` },
          { omegaPeak: raw`\omega_{\rm p}=\frac{eB}{m}`, vMax: raw`v_{\max}=\frac{eE}{k}` },
          {
            bandwidth: raw`|\omega_2-\omega_1|=\begin{cases}\frac{2k}{m},&eB\ge k\\\frac{eB+k}{m},&eB<k\end{cases}`,
          },
        ],
        sc: [
          { bottom: [7, 'm/s'] },
          { horizontal: [3.6, 'm'], vertical: [2, 'm'] },
          {
            criticalMass: [23.5, 'kg'],
            heatLaw: raw`Q(x)=\begin{cases}x&0<x<23.5\\\frac{24.5x}{1+x}&x\ge 23.5\end{cases}`,
          },
        ],
        hn: [null, null, null],
        h1: [
          { entrySpeed: raw`v_{\rm in}=\sqrt{\frac{2qEd}{m}}` },
          { returnRatio: [Math.SQRT2 + 1, ''] },
          { timeFactor: [16 + (9 - 4 * Math.SQRT2) * Math.PI, ''], cycles: [4, ''] },
        ],
        h2: [
          { chargeSign: [-1, ''], specificCharge: raw`\frac{|q|}{m}=\frac{\sqrt{3}v_0}{BR}` },
          { voltage: raw`U_{ab}=\frac{BRv_0\sqrt{3}}{8}` },
          {
            outerFields: raw`\frac{B_{\rm out}}B\in\left\{\frac{1}{4},\ \frac{\sqrt{3}}{12},\ \frac{1}{12}\right\}`,
          },
        ],
        h3: [
          { speed: raw`v_A=\sqrt{v_0^2-2\left(1+k_1\right)gH}` },
          { compression: raw`x_m=\frac{(1+k_2)Mg}{k}` },
          {
            friction: raw`F_A(x)=\frac{m}{2x_m}\left[v_0^2-2\left(1+k_1\right)gH\right]-mg-kx,\quad 0\le x<x_m`,
          },
        ],
      }
const { EXAM_CORE = 'src/core', EXAM_INPUT, EXAM_DIAGNOSTIC } = process.env
const get = (name) => import(pathToFileURL(resolve(EXAM_CORE, name + '.ts')))
const parser = await get('parse')
const { solve, examples } = await get('solve')
const input = JSON.parse(
  readFileSync(
    EXAM_INPUT ??
      (next ? 'bench/exam-next.json' : unseen ? 'bench/exam-unseen.json' : 'bench/exam-inputs.json'),
    'utf8',
  ),
)
if (Object.keys(input).length !== Object.keys(rubric).length)
  throw Error('请提供完整的 ' + Object.keys(rubric).length + ' 道样本。')
const ids = Object.keys(rubric)
function run(text) {
  let model
  try {
    model = parser.interpretOffline
      ? parser.interpretOffline(text)
      : { kind: 'scene', scene: parser.parseOffline(text) }
  } catch (e) {
    if (e?.constructor !== Error) throw e
    return { status: 'parse', error: e.message }
  }
  if (model.kind === 'derivation') return { status: 'derivation', ...model.report }
  try {
    const { metrics, steps } = solve(model.scene)
    return { status: 'scene', answers: metrics, steps, missing: [] }
  } catch (e) {
    if (e?.constructor !== Error) throw e
    return { status: 'model', error: e.message }
  }
}
function match(a, spec) {
  if (!a) return false
  if (typeof spec === 'string') return !!a.tex && a.tex.replace(/\s/g, '') === spec.replace(/\s/g, '')
  const [expected, unit] = spec
  return (
    Number.isFinite(a.value) &&
    (a.unit ?? '') === unit &&
    Math.abs(a.value - expected) <= 1e-7 * Math.max(1, Math.abs(expected))
  )
}
function grade(id, r) {
  const groups = rubric[id]
  const miss = r.missing ?? []
  const answers = r.answers ?? []
  for (const a of [...answers, ...(r.steps ?? [])])
    if (a.tex) katex.renderToString(a.tex, { throwOnError: true, trust: false })
  const marks = groups.map(
    (g) =>
      !!g &&
      Object.entries(g).every(([k, expected]) =>
        match(
          answers.find((a) => a.key === k),
          expected,
        ),
      ),
  )
  if (id === 'a1' && !answers.find((a) => a.key === 'focusField')?.label?.includes('向外')) marks[2] = false
  const count = marks.filter(Boolean).length
  const status = r.error
    ? '拒答'
    : count === marks.length && !miss.length
      ? '完整'
      : count > 0
        ? '部分'
        : '待复核'
  return { id, status, count, parts: groups.length, marks, missing: miss, error: r.error, answers }
}
function timing(action, rounds, warmup) {
  for (let i = 0; i < warmup; i++) action()
  const values = []
  for (let i = 0; i < rounds; i++) {
    const t = performance.now()
    action()
    values.push(performance.now() - t)
  }
  values.sort((a, b) => a - b)
  const p = (f) => Number(values[Math.ceil(f * values.length) - 1].toFixed(4))
  return { p50: p(0.5), p95: p(0.95) }
}
const results = []
for (const id of ids) {
  let text = input[id]
  if (!text || typeof text !== 'string') throw Error('缺少输入 ' + id)
  if (EXAM_DIAGNOSTIC)
    text = text.replace(/^\d+[.．]\s*[（(]\d+\s*分[)）]/, '').replace(/[（(]\d+[)）]/g, '。求')
  const r = run(text)
  const row = { ...grade(id, r), ...timing(() => run(text), 100, 10) }
  results.push(row)
}
function total(rows) {
  return {
    full: rows.filter((r) => r.status === '完整').length,
    partial: rows.filter((r) => r.status === '部分').length,
    rejected: rows.filter((r) => r.status === '拒答').length,
    review: rows.filter((r) => r.status === '待复核').length,
    questions: rows.length,
    correct: rows.reduce((n, x) => n + x.count, 0),
    parts: rows.reduce((n, x) => n + x.parts, 0),
  }
}
const info = {
  node: process.version,
  cpu: cpus()[0].model,
  version: EXAM_CORE,
  input: EXAM_INPUT ? '本机自备文本' : '独立改述',
  diagnostic: !!EXAM_DIAGNOSTIC,
  development: next || unseen ? undefined : total(results.slice(0, 10)),
  extra: next || unseen ? undefined : total(results.slice(10)),
  later: unseen ? total(results) : undefined,
  next: next ? total(results) : undefined,
  overall: total(results),
  results,
}
if (process.env.EXAM_SCENES) {
  const scenes = examples.map((s) => ({ title: s.title, domain: s.domain, ...timing(() => solve(s), 7, 1) }))
  info.scenes = scenes.sort((a, b) => b.p50 - a.p50)
}
if (process.env.EXAM_COMPARE) {
  // Import the unmodified snapshot from another local directory.
  const old = await import(pathToFileURL(resolve(process.env.EXAM_COMPARE, 'solve.ts')))
  const spatial = examples.filter((s) => s.domain === 'spatial')
  for (const scene of spatial) {
    if (JSON.stringify(old.solve(scene)) !== JSON.stringify(solve(scene)))
      throw Error('空间模型的序列化结果已改变，需核对 ' + scene.title)
  }
  info.compared = spatial.length
  info.paired = []
  for (const title of ['V 形网槽', '两球与台面', '球铰与定长杆']) {
    const scene = spatial.find((s) => s.title.startsWith(title))
    const times = [[], []]
    for (let i = 0; i < 14; i++)
      for (const index of i % 2 ? [1, 0] : [0, 1]) {
        const compute = index ? solve : old.solve
        const t = performance.now()
        compute(scene)
        const ms = performance.now() - t
        if (i >= 3) times[index].push(ms)
      }
    const [before, after] = times.map((v) => +v.sort((a, b) => a - b)[5].toFixed(4))
    info.paired.push({ title: scene.title, before, after })
  }
}
if (process.env.EXAM_JSON) console.log(JSON.stringify(info, null, 2))
else {
  console.log(info.input, '· 耗时单位 ms，按题预热 10 次，测量 100 次，含拒答路径，排除页面和网络。')
  console.table(
    results.map(({ id, status, count, parts, p50, p95, error }) => ({
      id,
      status,
      count,
      parts,
      p50,
      p95,
      error,
    })),
  )
  console.log(info.overall)
  console.log('未实现的分问按未答计零。新增解答需依 docs/exam.md 人工复核。只有首次冻结测试计作独立测试。')
  if (info.scenes) console.table(info.scenes.slice(0, 6))
  if (info.paired) {
    console.log(info.compared, '个空间场景的完整结果一致')
    console.table(info.paired)
  }
}
