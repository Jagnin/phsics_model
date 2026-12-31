import { useState } from 'react'
import { Plus, Trash2, Waypoints } from 'lucide-react'
import type { Scene, Rule, Trigger, Action } from './core/types'
import { validate } from './core/validate'
import { linkId } from './core/stageSchema'
import './events.css'

const triggers = {
  time: '经过时间 (s)',
  x: '横坐标 (m)',
  y: '高度 (m)',
  distance: '累计路程 (m)',
  displacement: '沿轨位移 (m)',
  speed: '沿轨速度 (m/s)',
  stop: '速度归零',
  impact: '发生碰撞',
}
const actions = {
  force: '改变沿轨力 (N)',
  fx: '改变水平力 (N)',
  fy: '改变竖直力 (N)',
  impulse: '施加冲量 (N·s)',
  mu: '改变摩擦因数',
  beltSpeed: '改变带速 (m/s)',
  turn: '转入新轨道 (°)',
  cut: '切断连接',
  launch: '飞出轨道',
  bounce: '反弹 (恢复系数)',
  end: '结束观察',
}
type Act = keyof typeof actions
function read(json: string) {
  try {
    const s = validate(JSON.parse(json))
    if (
      s.domain === 'mechanism' ||
      (s.domain === 'dynamics' && s.displacement === undefined && s.finalSpeed === undefined)
    )
      return s
  } catch {
    /* The editable JSON can be incomplete while typing. */
  }
}
function describe(rule: Rule) {
  const g = rule.when
  return (
    ('body' in g ? g.body + ' ' : '') +
    triggers[g.kind] +
    ('value' in g ? ' ' + g.value : g.kind === 'impact' ? ' ' + g.a + '–' + g.b : '') +
    ' → ' +
    rule.actions
      .map((a) => {
        if (a.kind === 'set')
          return (
            Object.keys(a)
              .filter((k) => k in actions)
              .map((k) => actions[k as Act])
              .join('、') || '改变条件'
          )
        return actions[a.kind]
      })
      .join('、')
  )
}
export function EventBuilder({ json, update }: { json: string; update: (s: string) => void }) {
  const scene = read(json)
  const [kind, trigger] = useState<Trigger['kind']>('time')
  const [act, select] = useState<Act>('force')
  const [after, depends] = useState('')
  const [watch, observe] = useState(''),
    [target, applyTo] = useState('')
  const [connection, choose] = useState(''),
    [contact, collide] = useState(0)
  const [value, threshold] = useState('1'),
    [amount, set] = useState('0')
  const [error, fail] = useState('')
  if (!scene) return null
  const ids = scene.bodies.map((b) => b.id),
    links = scene.couplings?.map((l) => l.id) ?? scene.links?.map(linkId) ?? [],
    contacts = scene.strikes?.flatMap((s) => (s.b ? [{ a: s.a, b: s.b }] : [])) ?? scene.contacts ?? [],
    rules = scene.events ?? []
  const body = ids.includes(target) ? target : ids[0],
    source = ids.includes(watch) ? watch : ids[0]
  const prerequisite = rules.some((r) => r.id === after) ? after : undefined
  const link = links.includes(connection) ? connection : links[0]
  const save = (events: Rule[]) => {
    const next: Scene = { ...scene, events }
    try {
      validate(next)
      update(JSON.stringify(next, null, 2))
      fail('')
    } catch (e) {
      fail(e instanceof Error ? e.message : '请核对事件条件。')
    }
  }
  function append() {
    const c = contacts[contact]
    if (kind === 'impact' && !c) return fail('请先在 contacts 中定义碰撞对。')
    if (
      (!['stop', 'impact'].includes(kind) && !value.trim()) ||
      (!['cut', 'launch', 'end'].includes(act) && !amount.trim())
    )
      return fail('请填写数值。')
    const when: Trigger =
      kind === 'time'
        ? { kind, value: +value }
        : kind === 'impact'
          ? { kind, a: c.a, b: c.b }
          : kind === 'stop'
            ? { kind, body: source }
            : { kind, body: source, value: +value }
    let a: Action
    switch (act) {
      case 'cut':
        a = { kind: act, link }
        break
      case 'launch':
        a = { kind: act, body }
        break
      case 'turn':
        a = { kind: act, body, angle: +amount }
        break
      case 'end':
        a = { kind: act }
        break
      case 'impulse':
        a = { kind: act, body, impulse: +amount }
        break
      case 'bounce':
        a = { kind: act, body, restitution: +amount }
        break
      default:
        a = { kind: 'set', body, [act]: +amount }
    }
    let n = 1
    while (rules.some((r) => r.id === 'E' + n)) n++
    save([...rules, { id: 'E' + n, ...(prerequisite ? { after: prerequisite } : {}), when, actions: [a] }])
  }
  const bodies = ids.map((id) => <option key={id}>{id}</option>)
  return (
    <details className="event-editor">
      <summary>
        <Waypoints size={16} /> 编排运动阶段 <span>{rules.length} 条规则</span>
      </summary>
      {rules.map((r, i) => (
        <div className="rule-line" key={r.id}>
          <b>{r.id}</b>
          <span>
            {r.after && '在 ' + r.after + ' 后 · '}
            {describe(r)}
          </span>
          <button title={'删除规则 ' + r.id} onClick={() => save(rules.filter((_, n) => n !== i))}>
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <div className="event-fields">
        <label>
          起算点
          <select aria-label="起算点" value={prerequisite ?? ''} onChange={(e) => depends(e.target.value)}>
            <option value="">从初始时刻</option>
            {rules.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id} 之后
              </option>
            ))}
          </select>
        </label>
        <label>
          触发条件
          <select
            aria-label="触发条件"
            value={kind}
            onChange={(e) => trigger(e.target.value as Trigger['kind'])}
          >
            {Object.entries(triggers)
              .filter(([k]) => scene.domain !== 'mechanism' || k !== 'distance')
              .map(([k, v]) => (
                <option key={k} disabled={k === 'impact' && !contacts.length} value={k}>
                  {v}
                </option>
              ))}
          </select>
        </label>
        {kind === 'impact' ? (
          <label>
            碰撞对
            <select value={contact} onChange={(e) => collide(+e.target.value)}>
              {contacts.map((c, i) => (
                <option key={i} value={i}>
                  {c.a} 与 {c.b}
                </option>
              ))}
            </select>
          </label>
        ) : (
          kind !== 'time' && (
            <label>
              观测物体
              <select value={source} onChange={(e) => observe(e.target.value)}>
                {bodies}
              </select>
            </label>
          )
        )}
        {kind !== 'stop' && kind !== 'impact' && (
          <label>
            触发值
            <input
              aria-label="触发值"
              type="number"
              step="any"
              value={value}
              onChange={(e) => threshold(e.target.value)}
            />
          </label>
        )}
      </div>
      <div className="event-fields">
        <label>
          执行动作
          <select aria-label="执行动作" value={act} onChange={(e) => select(e.target.value as Act)}>
            {Object.entries(actions)
              .filter(
                ([k]) => scene.domain !== 'mechanism' || !['turn', 'bounce', 'mu', 'beltSpeed'].includes(k),
              )
              .map(([k, v]) => (
                <option key={k} value={k} disabled={k === 'cut' && !links.length}>
                  {v}
                </option>
              ))}
          </select>
        </label>
        {act === 'cut' ? (
          <label>
            连接
            <select value={link} onChange={(e) => choose(e.target.value)}>
              {links.map((id) => (
                <option key={id}>{id}</option>
              ))}
            </select>
          </label>
        ) : (
          act !== 'end' && (
            <label>
              作用物体
              <select value={body} onChange={(e) => applyTo(e.target.value)}>
                {bodies}
              </select>
            </label>
          )
        )}
        {!['cut', 'launch', 'end'].includes(act) && (
          <label>
            动作值
            <input
              aria-label="动作值"
              type="number"
              step="any"
              value={amount}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        )}
        <button className="outline" onClick={append}>
          <Plus size={15} />
          添加规则
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p>
        时间从起算点开始计算，位移和路程始终从初始位置累计。每条规则触发一次。添加后请核对下方题干与目标量。
      </p>
    </details>
  )
}
