import { useState, type FormEvent, type ReactNode } from 'react'
import { Check, Link2, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { Body, Coupling, Scene, Strike } from './core/types'
import { validate } from './core/validate'
import { inertia, strikeGap } from './core/mechanismSchema'
import './events.css'
import './mechanismEditor.css'

type Props = { json: string; update: (s: string) => void }
type Selection = { group: 'couplings' | 'strikes'; index: number }
type Coordinate = { body: string; angular?: true }
type DraftTerm = { choice: number; coefficient: string }
const names = { cable: '轻绳', joint: '双向传动', spring: '弹簧' }

function read(json: string) {
  try {
    const data = JSON.parse(json)
    if (data?.domain === 'mechanism') return validate(data)
  } catch {
    // Let the JSON editor keep focus while a field is incomplete.
  }
}

export function MechanismEditor({ json, update }: Props) {
  const scene = read(json)
  if (!scene) return null
  return (
    <details className="event-editor assembly-editor">
      <summary>
        <Link2 size={16} /> 连接与碰撞
        <span>
          {scene.couplings?.length ?? 0} 个连接 · {scene.strikes?.length ?? 0} 处接触
        </span>
      </summary>
      <Assembly key={json} scene={scene} update={update} />
    </details>
  )
}

function expression(terms: Coupling['terms']) {
  return terms
    .map(({ body, angular, coefficient: c }, i) => {
      const sign = c < 0 ? '− ' : i ? '+ ' : ''
      const factor = Math.abs(c) === 1 ? '' : Math.abs(c) + '·'
      return sign + factor + (angular ? 'Δφ' : 'Δs') + '(' + body + ')'
    })
    .join(' ')
}

function Assembly({ scene, update }: { scene: Scene; update: Props['update'] }) {
  const [editing, edit] = useState<Selection>()
  const [error, fail] = useState('')
  const { bodies, couplings = [], strikes = [] } = scene
  const choices: Coordinate[] = []
  for (const b of bodies) {
    if (b.motion === 'path') choices.push({ body: b.id })
    if (inertia(b) > 0) choices.push({ body: b.id, angular: true })
  }
  function start(target?: Selection) {
    fail('')
    edit(target)
  }
  function commit(changes: Partial<Scene>) {
    try {
      const next = validate({ ...scene, ...changes })
      update(JSON.stringify(next, null, 2))
      start()
    } catch (e) {
      fail(e instanceof Error ? e.message : '请检查连接与接触条件。')
    }
  }
  function row(group: Selection['group'], index: number, tag: string, description: string) {
    function remove() {
      const metric = group === 'couplings' ? /^(slack|T|Us|e)(\d+)$/ : /^(contact|Jn|Jt)(\d+)$/
      const targets = scene.targets?.flatMap((key) => {
        const parts = key.split('.'),
          m = metric.exec(parts.at(-1)!)
        if (!m || parts.length === 2) return [key]
        if (+m[2] === index + 1) return []
        if (+m[2] > index + 1) parts[parts.length - 1] = m[1] + (+m[2] - 1)
        return [parts.join('.')]
      })
      commit({ [group]: scene[group]!.filter((_, i) => i !== index), targets })
    }
    const label = group === 'couplings' ? '连接 ' + tag : '碰撞 ' + (index + 1)
    const active = editing?.group === group && editing.index === index
    return (
      <div key={group + index} className={'assembly-entry' + (active ? ' is-editing' : '')}>
        <b>{tag}</b>
        <span>{description}</span>
        <button title={'编辑' + label} disabled={!!editing} onClick={() => start({ group, index })}>
          <Pencil size={15} />
        </button>
        <button title={'删除' + label} disabled={!!editing} onClick={remove}>
          <Trash2 size={15} />
        </button>
      </div>
    )
  }
  const actions = (
    <div className="assembly-actions">
      <button type="button" onClick={() => start()}>
        取消
      </button>
      <button type="submit" className="outline">
        <Check size={15} />
        {editing?.group === 'couplings' ? '保存连接' : '保存碰撞'}
      </button>
    </div>
  )
  return (
    <>
      {couplings.map((c, i) =>
        row(
          'couplings',
          i,
          c.id,
          names[c.kind] +
            ' · ' +
            expression(c.terms) +
            (c.kind === 'spring' ? ' · ' + c.k + ' N/m' : c.slack ? ' · 余绳 ' + c.slack + ' m' : ''),
        ),
      )}
      {strikes.map((c, i) =>
        row(
          'strikes',
          i,
          '#' + (i + 1),
          c.a +
            ' ↔ ' +
            (c.b ?? '挡板 ' + c.wall!.angle + '°') +
            ' · e = ' +
            c.restitution +
            (c.friction ? ' · μ = ' + c.friction : ''),
        ),
      )}
      {editing ? (
        <div className="assembly-form" onChange={() => fail('')}>
          {editing.group === 'couplings' ? (
            <Connection
              choices={choices}
              couplings={couplings}
              index={editing.index}
              save={(item) => {
                const next = couplings.slice()
                next[editing.index] = item
                commit({ couplings: next })
              }}
            >
              {actions}
            </Connection>
          ) : (
            <Collision
              bodies={bodies}
              initial={strikes[editing.index]}
              save={(item) => {
                const next = strikes.slice()
                next[editing.index] = item
                commit({ strikes: next })
              }}
            >
              {actions}
            </Collision>
          )}
        </div>
      ) : (
        <>
          <div className="assembly-actions">
            {choices.length > 0 && (
              <button
                className="outline"
                onClick={() => start({ group: 'couplings', index: couplings.length })}
              >
                <Plus size={15} />
                添加连接
              </button>
            )}
            <button className="outline" onClick={() => start({ group: 'strikes', index: strikes.length })}>
              <Plus size={15} />
              添加碰撞
            </button>
          </div>
          <p>
            {!choices.length ? '连接需要沿轨运动或具有转动惯量的物体。' : ''}
            删除连接或碰撞会同步移除它的读数并更新后续编号。请核对题干、事件与所求量。
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </>
  )
}

type EditorProps<T> = { save: (item: T) => void; children: ReactNode }

function numericField(label: string, name: string, value?: number, placeholder?: string) {
  return (
    <label>
      {label}
      <input
        name={name}
        type="number"
        step="any"
        required={placeholder === undefined}
        defaultValue={value}
        placeholder={placeholder}
      />
    </label>
  )
}

function Connection({
  choices,
  couplings,
  index,
  save,
  children,
}: EditorProps<Coupling> & { choices: Coordinate[]; couplings: Coupling[]; index: number }) {
  const initial = couplings[index]
  let number = 1
  while (couplings.some((l) => l.id === 'L' + number)) number++
  const [kind, select] = useState<Coupling['kind']>(initial?.kind ?? 'cable')
  const [terms, set] = useState<DraftTerm[]>(() => {
    if (initial)
      return initial.terms.map((t) => ({
        choice: choices.findIndex((d) => d.body === t.body && !!d.angular === !!t.angular),
        coefficient: String(t.coefficient),
      }))
    const second = choices.findIndex((c) => c.body !== choices[0].body)
    return [{ choice: 0, coefficient: '1' }, ...(second < 0 ? [] : [{ choice: second, coefficient: '-1' }])]
  })
  const extra = choices.findIndex((_, i) => !terms.some((t) => t.choice === i))
  const list = terms.map((t) => ({
    ...choices[t.choice],
    coefficient: t.coefficient === '' ? NaN : Number(t.coefficient),
  }))
  function change(i: number, p: Partial<DraftTerm>) {
    set(terms.map((t, k) => (i === k ? { ...t, ...p } : t)))
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    save({
      id: String(data.get('id')).trim(),
      kind,
      terms: list,
      ...(kind === 'spring' ? { k: Number(data.get('k')), extension: Number(data.get('extension')) } : {}),
      ...(kind === 'cable' && data.get('slack') ? { slack: Number(data.get('slack')) } : {}),
    })
  }
  return (
    <form aria-label="设置连接" onSubmit={submit}>
      <div className="assembly-fields">
        <label>
          连接名称
          <input name="id" required maxLength={28} defaultValue={initial?.id ?? 'L' + number} />
        </label>
        <label>
          连接类型
          <select value={kind} onChange={(e) => select(e.target.value as Coupling['kind'])}>
            {Object.entries(names).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {kind === 'cable' && numericField('初始余绳 (m)', 'slack', initial?.slack, '0 表示绷紧')}
        {kind === 'spring' && (
          <>
            {numericField('劲度系数 (N/m)', 'k', initial?.k)}
            {numericField('初始形变量 (m)', 'extension', initial?.extension ?? 0)}
          </>
        )}
      </div>
      {terms.map((t, i) => (
        <div key={i} className="assembly-term">
          <label>
            第 {i + 1} 项
            <select
              value={t.choice}
              aria-label={'第 ' + (i + 1) + ' 项坐标'}
              onChange={(e) => change(i, { choice: +e.target.value })}
            >
              {choices.map((c, k) => (
                <option key={k} value={k}>
                  {c.body} · {c.angular ? '转角' : '沿轨位移'}
                </option>
              ))}
            </select>
          </label>
          <label>
            {choices[t.choice].angular ? '力臂 (m)' : '位移系数'}
            <input
              type="number"
              step="any"
              required
              value={t.coefficient}
              aria-label={'第 ' + (i + 1) + ' 项系数'}
              onChange={(e) => change(i, { coefficient: e.target.value })}
            />
          </label>
          <button
            type="button"
            title={'移除第 ' + (i + 1) + ' 项'}
            disabled={terms.length === 1}
            onClick={() => set(terms.filter((_, k) => k !== i))}
          >
            <X size={16} />
          </button>
        </div>
      ))}
      {extra >= 0 && terms.length < choices.length && (
        <button
          className="assembly-more"
          type="button"
          onClick={() => set([...terms, { choice: extra, coefficient: '1' }])}
        >
          <Plus size={15} />
          添加连接项
        </button>
      )}
      {list.every((t) => Number.isFinite(t.coefficient)) && (
        <div className="assembly-preview">
          {kind === 'spring' ? '形变量 = 初始形变量 − (' : kind === 'cable' ? '余绳 = 初始余绳 + (' : ''}
          {expression(list)}
          {kind === 'joint' ? ' = 0' : ')'}
        </div>
      )}
      <p>
        位移和转角从初始位置算起，转角以弧度计。正系数对应正向力或逆时针力矩。
        {kind === 'spring'
          ? '伸长为正，压缩为负。'
          : kind === 'cable'
            ? '余绳留空或为零时，各项初速度须满足绳长约束。'
            : '初速度须满足传动关系。'}
      </p>
      {children}
    </form>
  )
}

function Collision({
  bodies,
  initial,
  save,
  children,
}: EditorProps<Strike> & { bodies: Body[]; initial?: Strike }) {
  const [wall, toggle] = useState(!!initial?.wall || bodies.length === 1)
  const [first, setFirst] = useState(initial?.a ?? bodies[0].id)
  const [second, setSecond] = useState(initial?.b ?? '')
  const a = bodies.find((b) => b.id === first)!
  const b = wall ? undefined : (bodies.find((p) => p.id === second && p !== a) ?? bodies.find((p) => p !== a))
  const [offsetA, setA] = useState(String(initial?.offsetA ?? ''))
  const [offsetB, setB] = useState(String(initial?.offsetB ?? ''))
  const offsets = {
    ...(inertia(a) && offsetA !== '' ? { offsetA: +offsetA } : {}),
    ...(b && inertia(b) && offsetB !== '' ? { offsetB: +offsetB } : {}),
  }
  const gap = strikeGap({ a: first, restitution: 0, ...offsets }, a, b)
  const round = (p: Body) => p.motion === 'plane' && !!p.radius && inertia(p) > 0 && p.shape !== 'rod'
  const allowFriction =
    round(a) && (!b || round(b)) && offsets.offsetA === undefined && offsets.offsetB === undefined
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const friction = Number(data.get('friction'))
    save({
      a: first,
      restitution: Number(data.get('restitution')),
      ...(b
        ? { b: b.id }
        : { wall: { angle: Number(data.get('angle')), distance: Number(data.get('distance')) } }),
      ...(data.get('separation') ? { separation: Number(data.get('separation')) } : {}),
      ...(friction ? { friction } : {}),
      ...offsets,
    })
  }
  const options = (exclude?: Body) =>
    bodies
      .filter((o) => o !== exclude)
      .map((o) => (
        <option key={o.id} value={o.id}>
          {o.id}
        </option>
      ))
  return (
    <form onSubmit={submit} aria-label="设置碰撞">
      <div className="assembly-fields">
        <label>
          接触类型
          <select value={wall ? 'wall' : 'pair'} onChange={(e) => toggle(e.target.value === 'wall')}>
            <option value="pair" disabled={bodies.length < 2}>
              两物体
            </option>
            <option value="wall">固定挡板</option>
          </select>
        </label>
        <label>
          第一物体
          <select
            value={first}
            onChange={(e) => {
              setFirst(e.target.value)
              setA('')
              if (b?.id === e.target.value) {
                setSecond(first)
                setB('')
              }
            }}
          >
            {options()}
          </select>
        </label>
        {b ? (
          <label>
            第二物体
            <select
              value={b.id}
              onChange={(e) => {
                setSecond(e.target.value)
                setB('')
              }}
            >
              {options(a)}
            </select>
          </label>
        ) : (
          <>
            {numericField('内法线方向 (°)', 'angle', initial?.wall?.angle ?? 90)}
            {numericField('有向距离 (m)', 'distance', initial?.wall?.distance ?? 0)}
          </>
        )}
        {numericField('恢复系数', 'restitution', initial?.restitution ?? 1)}
        {numericField(
          '接触间距 (m)',
          'separation',
          initial?.separation,
          '默认 ' + Number(gap.toPrecision(6)),
        )}
        {allowFriction && numericField('碰撞摩擦因数', 'friction', initial?.friction, '0 表示光滑')}
        {inertia(a) > 0 && (
          <label>
            {first} 接触点偏移 (m)
            <input
              type="number"
              step="any"
              value={offsetA}
              onChange={(e) => setA(e.target.value)}
              placeholder="可选"
            />
          </label>
        )}
        {b && inertia(b) > 0 && (
          <label>
            {b.id} 接触点偏移 (m)
            <input
              type="number"
              step="any"
              value={offsetB}
              onChange={(e) => setB(e.target.value)}
              placeholder="可选"
            />
          </label>
        )}
      </div>
      <p>
        恢复系数取 0 至 1。接触间距留空时按半径计算，杆或指定偏移的物体按接触点计算。
        {allowFriction ? '碰撞摩擦适用于自由圆形刚体间及与挡板的单点或多点冲击，留空按光滑处理。' : ''}
        {wall ? '挡板内法线从水平向右逆时针量起。水平地面 y = 0 填 90° 和 0 m。' : ''}
      </p>
      {children}
    </form>
  )
}
