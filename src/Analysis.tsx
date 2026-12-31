import { useMemo, useState } from 'react'
import {
  ChartSpline,
  Check,
  ChevronDown,
  CircleCheck,
  Info,
  ListOrdered,
  Network,
  PencilLine,
  ShieldCheck,
} from 'lucide-react'
import katex from 'katex'
import { prioritized } from './core/targets'
import { Graph } from './charts'
import { fmt, nearest } from './core/solve'
import { quantities, schemas } from './core/validate'
import type { Scene, Solution } from './core/types'

function Formula({ src }: { src: string }) {
  const html = useMemo(
    () =>
      katex.renderToString(src, {
        strict: false,
        displayMode: true,
        throwOnError: false,
        trust: false,
        output: 'html',
      }),
    [src],
  )
  return <div className="formula" dangerouslySetInnerHTML={{ __html: html }} />
}
function Conditions({ item }: { item: object }) {
  return (
    <div className="conditions">
      {Object.entries(item).map(([key, v]) => {
        if (typeof v !== 'number' || !quantities[key]) return null
        const [label, symbol, unit] = quantities[key]
        return (
          <div key={key}>
            <span>
              {label} <em>{symbol}</em>
            </span>
            <b>
              {fmt(v, 5)} {unit === '1' ? '' : unit}
            </b>
          </div>
        )
      })}
    </div>
  )
}
type Props = { scene: Scene; result: Solution; edit: () => void; index: number; seek: (i: number) => void }
export default function Analysis({ scene, result, edit, index, seek }: Props) {
  const [tab, setTab] = useState('分步解析')
  const [active, setActive] = useState(0)
  const [measure, setMeasure] = useState('')
  const [all, setAll] = useState(false)
  const { metrics, steps, frames, checks, notes } = result
  const requested = prioritized(scene, metrics)
  const ordered = [...requested, ...metrics.filter((m) => !requested.includes(m))]
  const initialCount = Math.min(6, Math.max(3, requested.length))
  const frame = frames[index],
    live = !!frame
  const choices = metrics.filter((m) => frame && m.key in frame.values)
  const selected = choices.find((m) => m.key === measure) ?? choices.find((m) => m.key === 'v') ?? choices[0]
  const pick = (n: number) => {
    setActive(n)
    const t = steps[n].time
    if (t !== undefined && live) seek(nearest(frames, t))
  }
  const results = (
    <div className="results">
      <h3>
        <CircleCheck />
        计算结果
      </h3>
      {ordered.slice(0, !all && tab === '分步解析' ? initialCount : undefined).map((m) => (
        <div className="metric" key={m.key}>
          <span>
            {m.label} <i>{m.symbol}</i>
          </span>
          <b>
            {fmt(m.value, 5)} {m.unit}
          </b>
        </div>
      ))}
      {metrics.length > initialCount && tab === '分步解析' && (
        <button className="more" onClick={() => setAll(!all)}>
          {all ? '收起' : '查看全部 ' + metrics.length + ' 项'}
          <ChevronDown size={15} />
        </button>
      )}
    </div>
  )
  return (
    <aside className="panel analysis">
      <div className="tabs">
        <button className={tab === '分步解析' ? 'active' : ''} onClick={() => setTab('分步解析')}>
          <ListOrdered />
          分步解析
        </button>
        <button className={tab === '物理模型' ? 'active' : ''} onClick={() => setTab('物理模型')}>
          <Network />
          物理模型
        </button>
        <button className={tab === '数据图表' ? 'active' : ''} onClick={() => setTab('数据图表')}>
          <ChartSpline />
          {live ? '数据图表' : '计算结果'}
        </button>
      </div>
      <div className="analysis-body">
        {tab === '分步解析' ? (
          <>
            <div className="steps">
              {steps.map((step, n) => (
                <section key={n} className={n === active ? 'current' : ''}>
                  <button
                    className="step-title"
                    onClick={() => pick(n)}
                    aria-current={n === active ? 'step' : undefined}
                  >
                    <span className="number">{n + 1}</span>
                    <strong>{step.title}</strong>
                    {live && step.time !== undefined && (
                      <small title="跳转到对应时刻">{fmt(step.time)} s</small>
                    )}
                  </button>
                  <p>{step.text}</p>
                  {step.formula && <Formula src={step.formula} />}
                </section>
              ))}
            </div>
            {results}
          </>
        ) : tab === '物理模型' ? (
          <>
            <div className="split">
              <h3>{schemas[scene.domain].title}</h3>
              <button className="link" onClick={edit}>
                <PencilLine size={15} />
                编辑模型
              </button>
            </div>
            {requested.length > 0 && (
              <p className="explain">所求相关量 · {requested.map((m) => m.label).join('、')}</p>
            )}
            <Conditions item={scene} />
            {scene.bodies.map((b) => (
              <div key={b.id} className="object">
                <h4>
                  {b.id}{' '}
                  {b.kind === 'rail'
                    ? '· 直线约束'
                    : b.kind === 'free'
                      ? '· 自由运动'
                      : b.from
                        ? '· ' + b.from + ' → ' + b.to
                        : ''}
                </h4>
                <Conditions item={b} />
              </div>
            ))}
            {scene.fields?.map((f) => (
              <div key={f.kind} className="object">
                <h4>
                  {f.kind === 'electric' ? '匀强电场 · 箭头表示方向' : '匀强磁场 · 点为朝向观察者，叉为背向'}
                </h4>
                <Conditions item={f} />
              </div>
            ))}
            {scene.links?.map((l, i) => (
              <div className="object" key={i}>
                <h4>
                  {l.kind === 'rope' ? '轻绳' : '弹簧'} · {l.a} ↔ {l.b ?? '固定端'}
                </h4>
                <Conditions item={l} />
              </div>
            ))}
            {live && (
              <p className="explain">
                三维模型采用正交投影。物体尺寸、矢量长度为示意，方向取自当前帧。角度从水平向右逆时针计为正。轨道速度与位移沿正方向带符号。
              </p>
            )}
          </>
        ) : (
          <>
            {live && selected && (
              <>
                <select
                  className="measure"
                  aria-label="图表物理量"
                  value={selected.key}
                  onChange={(e) => setMeasure(e.target.value)}
                >
                  {choices.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label}（{m.symbol}）
                    </option>
                  ))}
                </select>
                <Graph result={result} metric={selected} index={index} seek={seek} />
                <h3>当前帧 · {fmt(frame.t, 5)} s</h3>
                {choices.map((m) => (
                  <div className="metric" key={m.key}>
                    <span>
                      {m.label.replace(/碰后|末(?=速|加)/g, '')} <i>{m.symbol}</i>
                    </span>
                    <b>
                      {fmt(frame.values[m.key], 5)} {m.unit}
                    </b>
                  </div>
                ))}
                {frame.bodies.map((b) => (
                  <div key={b.id}>
                    <h4>{b.id} · 坐标与矢量分量 (x, y)</h4>
                    {[
                      ['位置', b.x, b.y, 'm'],
                      ['速度', b.vx, b.vy, 'm/s'],
                      ...(scene.domain === 'collision' ? [] : [['加速度', b.ax, b.ay, 'm/s²']]),
                      ...b.forces.map((f) => [f.label, f.fx, f.fy, 'N']),
                    ].map(([name, x, y, unit], i) => (
                      <div className="metric" key={i}>
                        <span>{name}</span>
                        <b>
                          ({fmt(+x)}, {fmt(+y)}) {unit}
                        </b>
                      </div>
                    ))}
                  </div>
                ))}
              </>
            )}
            {results}
          </>
        )}
        {notes && notes.length > 0 && (
          <div className="notes">
            <h4>
              <Info size={16} />
              模型假设
            </h4>
            {notes.map((n) => (
              <p key={n}>{n}</p>
            ))}
          </div>
        )}
        <details className="checks" open={tab === '物理模型'}>
          <summary>
            <ShieldCheck size={18} />
            已通过 {checks.length} 项校验
            <ChevronDown size={14} />
          </summary>
          {checks.map((c) => (
            <div key={c.label}>
              <h4>
                <Check size={15} />
                {c.label}
              </h4>
              <p>{c.detail}</p>
            </div>
          ))}
        </details>
      </div>
    </aside>
  )
}
