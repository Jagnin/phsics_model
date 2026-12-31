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
import './events.css'
import { prioritized } from './core/targets'
import { Graph } from './charts'
import { seriesName } from './scene/timeline'
import { contactIndex } from './scene/spatial'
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
  const phase = frame?.phase
  const spatial = scene.domain === 'spatial'
  const reading = (x: number, digits = 3) =>
    spatial && x !== 0 && Math.abs(x) < 1e-12 ? '≈0' : fmt(x, digits)
  const showSpin = spatial || (scene.domain === 'mechanism' && scene.bodies.some((p) => p.shape || p.inertia))
  const tuple = (v: number[]) => '(' + v.map((x) => fmt(x, 5)).join(', ') + ')'
  const stage = phase === undefined ? undefined : result.stages?.[phase]
  const highlighted =
    stage && steps[active]?.time !== frame.t
      ? steps.findLastIndex((s) => s.time !== undefined && s.time <= frame.t)
      : active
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
            {reading(m.value, 5)} {m.unit}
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
        {stage && tab !== '数据图表' && (
          <div className="phase-data">
            <strong>
              阶段 {phase! + 1} · {stage.label}
            </strong>
            <table aria-label="当前各物体状态">
              <thead>
                <tr>
                  <th>物体</th>
                  {stage.before && <th>切换前 v</th>}
                  <th>当前 v</th>
                  <th>当前 a</th>
                  {showSpin && <th>ω</th>}
                </tr>
              </thead>
              <tbody>
                {stage.scene.bodies.map((b, i) => {
                  const k = i ? String(i + 1) : ''
                  return (
                    <tr key={b.id}>
                      <td>{b.id}</td>
                      {stage.before && <td>{reading(stage.before.values['v' + k])}</td>}
                      <td>{reading(frame.values['v' + k])}</td>
                      <td>{reading(frame.values['a' + k])}</td>
                      {showSpin && (
                        <td>{spatial || b.shape || b.inertia ? reading(frame.values['omega' + k]) : '—'}</td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <small>
              {spatial
                ? 'v（m/s）、a（m/s²）与 ω（rad/s）均为大小。各轴分量见数据图表。'
                : 'v（m/s）与 a（m/s²）沿轨带符号，其余取质心运动大小'}
              {scene.bodies.some((b) => b.shape || b.inertia) && '。ω（rad/s）逆时针为正'}
            </small>
            {spatial && frame.spatialContacts?.length ? (
              <div className="contact-live">
                {frame.spatialContacts.map((c, i) => {
                  const p = scene.pairs![c.pair],
                    d = c.impulse ?? c.force,
                    N = c.normal.reduce((s, n, k) => s + n * d[k], 0)
                  const shear = Math.hypot(...d.map((x, k) => x - N * c.normal[k]))
                  const sub = contactIndex(frame.spatialContacts!, c)
                  return (
                    <div key={i} title={'接触点 ' + tuple(c.point) + ' m'}>
                      <b>
                        {sub && (c.impulse ? 'J' : 'Fₙ') + sub + ' '}
                        {p.a}–{p.b} ·{' '}
                        {
                          { roll: '滚动', stick: '静接触', slide: '滑动', smooth: '光滑', impact: '冲击' }[
                            c.mode
                          ]
                        }
                      </b>
                      <span>
                        法向 {fmt(N)} · 切向 {fmt(shear < 1e-10 ? 0 : shear)} {c.impulse ? 'N·s' : 'N'}
                      </span>
                    </div>
                  )
                })}
                {frame.spatialContacts.some(
                  (c) => c.impulse && scene.bodies.some((b) => b.id === scene.pairs![c.pair].b),
                ) && <small>碰撞箭头指向每对中前一物体所受冲量的方向，后一物体所受冲量相反。</small>}
              </div>
            ) : null}
          </div>
        )}
        {tab === '分步解析' ? (
          <>
            <div className="steps">
              {steps.map((step, n) => (
                <section key={n} className={n === highlighted ? 'current' : ''}>
                  <button
                    className="step-title"
                    onClick={() => pick(n)}
                    aria-current={n === highlighted ? 'step' : undefined}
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
            {stage && (
              <p className="explain">
                {spatial
                  ? '世界坐标采用右手系，+y 向上。以下显示初态和本段载荷，四元数按 x、y、z、w 排列。'
                  : scene.domain === 'mechanism'
                    ? '初始几何与当前阶段的连接。轨道角从水平向右起算，长度沿质心轨迹测量。'
                    : '下列物体与连接按本阶段起点 ' + fmt(stage.start) + ' s 显示。'}
              </p>
            )}
            {(stage?.scene ?? scene).bodies.map((b) => (
              <div key={b.id} className="object">
                <h4>
                  {b.id} {b.motion && '· ' + { pin: '定轴', path: '轨道', plane: '平面' }[b.motion]}
                  {b.solid && ' · ' + { sphere: '实心球', box: '长方体', cylinder: '圆柱' }[b.solid]}
                  {b.shape &&
                    ' · ' + { disk: '圆盘', ring: '薄环', rod: '均匀杆', sphere: '实心球' }[b.shape]}
                  {b.rolling && ' · 纯滚动'}
                  {b.kind === 'rail'
                    ? '· 直线约束'
                    : b.kind === 'free'
                      ? '· 自由运动'
                      : b.from
                        ? '· ' + b.from + ' → ' + b.to
                        : ''}
                </h4>
                <Conditions item={b} />
                {spatial && (
                  <div className="conditions">
                    {Object.entries(b).map(
                      ([k, v]) =>
                        Array.isArray(v) &&
                        k !== 'probes' && (
                          <div key={k}>
                            <span>{k === 'quaternion' ? '初始姿态' : (quantities[k]?.[0] ?? k)}</span>
                            <b>
                              {tuple(v)} {quantities[k]?.[2]}
                            </b>
                          </div>
                        ),
                    )}
                    {b.probes?.map((p, i) => (
                      <div key={i}>
                        <span>局部探针 {i + 1}</span>
                        <b>
                          {tuple(p.local)} · r={p.radius} m
                        </b>
                      </div>
                    ))}
                  </div>
                )}
                {b.track?.map((t, i) => (
                  <p key={i} className="explain">
                    第 {i + 1} 段 · {fmt(t.length, 5)} m · 转向 {t.bend ?? 0}°
                  </p>
                ))}
              </div>
            ))}
            {scene.surfaces?.map((s) => (
              <div className="object" key={s.id}>
                <h4>
                  {s.id} ·{' '}
                  {
                    {
                      plane: '平面',
                      sphere: '球面',
                      cylinder: '圆柱面',
                      paraboloid: '旋转抛物面',
                      torus: '环面',
                    }[s.kind]
                  }
                  {s.inside ? '内侧' : ''}
                </h4>
                <p className="explain">
                  基准点 {tuple(s.origin)} m {s.axis && ' · 轴向 ' + tuple(s.axis)}
                </p>
                <Conditions item={s} />
              </div>
            ))}
            {scene.pairs?.map((p, i) => (
              <div key={'pair' + i} className="object">
                <h4>
                  接触 {i + 1} · {p.a} ↔ {p.b}
                </h4>
                <Conditions item={p} />
              </div>
            ))}
            {scene.springs?.map((l) => (
              <div key={l.id} className="object">
                <h4>
                  {l.id} · {l.a} ↔ {l.b ?? '固定点 ' + tuple(l.anchor!)}
                </h4>
                <Conditions item={l} />
              </div>
            ))}
            {scene.couplings?.map((l) => (
              <div className="object" key={'c' + l.id}>
                <h4>
                  {l.id} · {{ cable: '轻绳', joint: '双向传动', spring: '弹簧' }[l.kind]}
                  {stage?.disabled?.includes(l.id) && ' · 已切断'}
                </h4>
                <p className="explain">
                  {l.terms
                    .map(
                      (t) =>
                        t.body +
                        ' ' +
                        (t.angular ? '转角' : '位移') +
                        ' × ' +
                        t.coefficient +
                        (t.angular ? ' m' : ''),
                    )
                    .join('，')}
                </p>
                <Conditions item={l} />
              </div>
            ))}
            {scene.strikes?.map((c, i) => (
              <div className="object" key={'strike' + i}>
                <h4>
                  {c.a} ↔ {c.b ?? '固定平面'} · {c.friction ? '粗糙冲击' : '光滑接触'}
                </h4>
                <Conditions item={c} />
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
            {(stage?.scene ?? scene).links?.map((l, i) => (
              <div className="object" key={i}>
                <h4>
                  {l.kind === 'rope' ? '轻绳' : '弹簧'} · {l.a} ↔ {l.b ?? '固定端'}
                  {l.id && stage?.slack.includes(l.id) && ' · 松弛'}
                </h4>
                <Conditions item={l} />
              </div>
            ))}
            {scene.contacts?.map((c, i) => (
              <div className="object" key={'pair' + i}>
                <h4>
                  碰撞约定 · {c.a} 与 {c.b}
                  {c.stick ? ' · 粘连' : ''}
                </h4>
                <Conditions item={c} />
              </div>
            ))}
            {live && (
              <p className="explain">
                {spatial
                  ? '姿态和轨迹读取当前空间解。投影用不同颜色区分矢量，箭头长度仅供辨认。'
                  : '三维模型采用正交投影。物体尺寸、矢量长度为示意，方向取自当前帧。角度从水平向右逆时针计为正。轨道速度与位移沿正方向带符号。'}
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
                      {seriesName(m, result)}（{m.symbol}）
                    </option>
                  ))}
                </select>
                <Graph result={result} metric={selected} index={index} seek={seek} />
                <h3>当前帧 · {fmt(frame.t, 5)} s</h3>
                {choices.map((m) => (
                  <div className="metric" key={m.key}>
                    <span>
                      {seriesName(m, result, frame.phase)} <i>{m.symbol}</i>
                    </span>
                    <b>
                      {fmt(frame.values[m.key], 5)} {m.unit}
                    </b>
                  </div>
                ))}
                {frame.bodies.map((b) => (
                  <div key={b.id}>
                    <h4>
                      {b.id} · 坐标与矢量分量 {spatial ? '(x, y, z)' : '(x, y)'}
                    </h4>
                    {[
                      ['位置', b.x, b.y, 'm', b.z],
                      ['速度', b.vx, b.vy, 'm/s', b.vz],
                      ...(scene.domain === 'collision' ? [] : [['加速度', b.ax, b.ay, 'm/s²', b.az]]),
                      ...b.forces.map((f) => [f.label, f.fx, f.fy, 'N', f.fz]),
                    ].map(([name, x, y, unit, z], i) => (
                      <div className="metric" key={i}>
                        <span>{name}</span>
                        <b>
                          ({fmt(Number(x))}, {fmt(Number(y))}
                          {spatial ? ', ' + fmt(Number(z)) : ''}) {unit}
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
