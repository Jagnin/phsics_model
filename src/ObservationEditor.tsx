import { useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { validate } from './core/validate'
import { solve } from './core/solve'
import type { Metric, Scene } from './core/types'

export function ObservationEditor({ json, update }: { json: string; update: (value: string) => void }) {
  let data: Scene
  try {
    data = validate(JSON.parse(json))
  } catch {
    return null
  }
  if (data.domain !== 'mechanism') return null
  return (
    <details className="event-editor">
      <summary>
        <SlidersHorizontal size={16} />
        观察设置与所求量<span>{data.duration} s</span>
      </summary>
      <Options key={json} data={data} update={update} />
    </details>
  )
}
function Options({ data, update }: { data: Scene; update: (s: string) => void }) {
  const [title, name] = useState(data.title),
    [question, describe] = useState(data.question)
  const [g, setG] = useState(String(data.gravity ?? 9.8)),
    [t, setT] = useState(String(data.duration))
  const [ground, setGround] = useState(!!data.ground)
  const [metrics, list] = useState<Metric[]>([]),
    [chosen, choose] = useState(data.targets ?? [])
  const [error, warn] = useState('')
  function build(inspect: boolean) {
    try {
      if (!g.trim() || !t.trim()) throw Error('请填写观察时长与重力加速度。')
      const next: Scene = {
        ...data,
        title: title.trim(),
        question: question.trim(),
        gravity: +g,
        duration: +t,
        ground,
        targets: chosen,
      }
      validate(next)
      if (inspect) {
        const scoped = chosen.filter((k) => /^(before|after|at)\./.test(k))
        const result = solve({ ...next, targets: scoped })
        list(result.metrics)
      } else update(JSON.stringify(next, null, 2))
      warn('')
    } catch (e) {
      warn(e instanceof Error ? e.message : '请核对条件。')
    }
  }
  return (
    <>
      <div className="event-fields">
        <label>
          实验名称
          <input maxLength={100} value={title} onChange={(e) => name(e.target.value)} />
        </label>
        <label>
          观察时长 (s)
          <input
            type="number"
            step="any"
            value={t}
            onChange={(e) => {
              setT(e.target.value)
              list([])
            }}
          />
        </label>
        <label>
          重力加速度 (m/s²)
          <input
            type="number"
            step="any"
            value={g}
            onChange={(e) => {
              setG(e.target.value)
              list([])
            }}
          />
        </label>
        <label>
          结束条件
          <select
            value={ground ? 'ground' : 'time'}
            onChange={(e) => {
              setGround(e.target.value === 'ground')
              list([])
            }}
          >
            <option value="time">到达时限或结束事件</option>
            <option value="ground">飞行质心到达地面</option>
          </select>
        </label>
      </div>
      <p>题目描述</p>
      <textarea
        aria-label="实验题目描述"
        rows={2}
        value={question}
        onChange={(e) => describe(e.target.value)}
        maxLength={5000}
      />
      <p>按选择顺序优先展示所求量。留空时自动排序。修改后请先保存观察设置，再编辑其他部分。</p>
      <div className="event-fields">
        <button className="outline" onClick={() => build(true)}>
          计算可选读数
        </button>
        {!!metrics.length && (
          <label>
            添加所求量
            <select
              aria-label="添加所求量"
              value=""
              onChange={(e) => {
                if (e.target.value) choose([...chosen, e.target.value])
              }}
            >
              <option value="">请选择物理量</option>
              {metrics
                .filter((m) => !chosen.includes(m.key))
                .map((m) => (
                  <option value={m.key} key={m.key}>
                    {m.label} · {m.unit}
                  </option>
                ))}
            </select>
          </label>
        )}
        <button className="outline" onClick={() => build(false)}>
          保存观察设置
        </button>
      </div>
      {!!chosen.length && (
        <div className="chosen-readings">
          {chosen.map((key) => (
            <button
              key={key}
              aria-label={'移除所求量 ' + key}
              onClick={() => choose(chosen.filter((x) => x !== key))}
            >
              {metrics.find((m) => m.key === key)?.label ?? key} ×
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
