import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, LoaderCircle, Search } from 'lucide-react'
import { fmt } from './core/solve'
import { fields, type Field } from './params'
import type { Scene, Metric } from './core/types'
import type { fit } from './core/fit'
import './fit.css'

type Answer = ReturnType<typeof fit>
type Props = { scene: Scene; update: (s: Scene) => void; metrics: Metric[] }
function interval(field: Field) {
  const d = Math.max(0.4 * Math.abs(field.value), 5 * field.step)
  return [
    String(Number(Math.max(field.min, field.value - d).toPrecision(7))),
    String(Number(Math.min(field.max, field.value + d).toPrecision(7))),
  ]
}
export default function FitPanel({ scene, update, metrics }: Props) {
  const options = fields(scene, scene)
  const [path, pick] = useState(options[0].path)
  const [key, choose] = useState(scene.targets?.[0] ?? metrics[0].key)
  const variable = options.find((f) => f.path === path) ?? options[0]
  const observed = metrics.find((m) => m.key === key) ?? metrics[0]
  const [target, setTarget] = useState('')
  const [[min, max], bounds] = useState(() => interval(variable))
  const [answer, accept] = useState<Answer>()
  const [error, report] = useState('')
  const [busy, working] = useState(false)
  const pending = useRef<Worker | null>(null)
  function reset() {
    pending.current?.terminate()
    pending.current = null
    accept(undefined)
    report('')
    working(false)
  }
  useEffect(() => {
    reset()
    return () => pending.current?.terminate()
  }, [scene])
  function run() {
    reset()
    if (!min.trim() || !max.trim() || !target.trim()) return report('请填写搜索区间和目标读数。')
    working(true)
    const worker = new Worker(new URL('./fit.worker.ts', import.meta.url), { type: 'module' })
    pending.current = worker
    const finish = (data: { error?: string; answer?: Answer }) => {
      if (pending.current !== worker) return
      reset()
      if (data.error) report(data.error)
      else accept(data.answer)
    }
    worker.onmessage = (e) => finish(e.data)
    worker.onerror = () => finish({ error: '后台计算未能完成，请检查模型或缩小范围。' })
    worker.postMessage({
      scene,
      path: variable.path,
      metric: observed.key,
      target: +target,
      min: +min,
      max: +max,
    })
  }
  return (
    <details className="panel fit-panel">
      <summary>
        <Search size={18} />
        <strong>反推参数</strong>
        <span>由结果寻找条件</span>
        <ChevronDown size={16} />
      </summary>
      <p>选择一个未知量并给定区间。系统会反复求解，检查读数是否单调、事件顺序是否稳定，再回代核对。</p>
      <div className="fit-grid">
        <label>
          待求参数
          <select
            aria-label="待求参数"
            value={variable.path}
            onChange={(e) => {
              reset()
              pick(e.target.value)
              bounds(interval(options.find((f) => f.path === e.target.value)!))
            }}
          >
            {options.map((f) => (
              <option key={f.path} value={f.path}>
                {f.label}
                {f.unit ? ' (' + f.unit + ')' : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          下限
          <input
            type="number"
            step="any"
            value={min}
            onChange={(e) => {
              reset()
              bounds([e.target.value, max])
            }}
          />
        </label>
        <label>
          上限
          <input
            type="number"
            step="any"
            value={max}
            onChange={(e) => {
              reset()
              bounds([min, e.target.value])
            }}
          />
        </label>
        <label>
          已知读数
          <select
            aria-label="已知读数"
            value={observed.key}
            onChange={(e) => {
              reset()
              choose(e.target.value)
              setTarget('')
            }}
          >
            {metrics.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label} ({m.unit})
              </option>
            ))}
          </select>
        </label>
        <label>
          目标值 {observed.unit}
          <input
            aria-label="目标值"
            type="number"
            step="any"
            value={target}
            placeholder={'当前 ' + fmt(observed.value)}
            onChange={(e) => {
              reset()
              setTarget(e.target.value)
            }}
          />
        </label>
        <button className="primary" onClick={busy ? reset : run}>
          {busy ? (
            <>
              <LoaderCircle className="spin" />
              取消
            </>
          ) : (
            <>
              开始反求
              <ArrowRight size={16} />
            </>
          )}
        </button>
      </div>
      <p>
        当前参数的可选范围为 {fmt(variable.min, 6)} 至 {fmt(variable.max, 6)} {variable.unit}
        。区间采样只能给出候选值，无法证明全局唯一。
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {answer && (
        <div className="fit-answer" role="status">
          <div>
            <strong>
              {variable.label} ≈ {fmt(answer.value, 7)} {variable.unit}
            </strong>
            <p>
              {answer.evaluations} 次求解 · 回代得到{observed.label} {fmt(answer.measured, 7)} {observed.unit}
              ，与目标差 {fmt(Math.abs(answer.measured - +target), 7)} {observed.unit}。
            </p>
          </div>
          <button className="outline" onClick={() => update(answer.scene)}>
            应用并观察
          </button>
        </div>
      )}
    </details>
  )
}
