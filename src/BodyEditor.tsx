import { useState, type FormEvent } from 'react'
import { Box, Check, Pencil, Plus, Trash2 } from 'lucide-react'
import type { Body, Scene } from './core/types'
import { quantities, validate } from './core/validate'
import { fields, patch } from './params'
import './events.css'
import './mechanismEditor.css'
import './bodyEditor.css'

type Props = { json: string; update: (s: string) => void }
const modes = { path: '沿轨运动', plane: '平面运动', pin: '定轴转动' }
const shapes = {
  point: '质点',
  disk: '均匀圆盘',
  sphere: '实心球',
  ring: '薄圆环',
  rod: '均匀细杆',
  custom: '自定惯量',
}
type Shape = keyof typeof shapes
const shapeOf = (b: Body): Shape => b.shape ?? (b.inertia ? 'custom' : 'point')

export function BodyEditor({ json, update }: Props) {
  let s: Scene
  try {
    s = validate(JSON.parse(json))
  } catch {
    return null
  }
  if (s.domain !== 'mechanism') return null
  return (
    <details className="event-editor body-editor">
      <summary>
        <Box size={16} />
        物体与初态<span>{s.bodies.length} 个物体</span>
      </summary>
      <BodyList key={json} scene={s} update={update} />
    </details>
  )
}

// Object IDs are stable references in connections, strikes and rules. The
// metric API instead uses 1-based positions, with an empty suffix on body 1.
function rename(scene: Scene, from: string, to?: string) {
  const id = (name: string, source: string) => {
    if (name !== from) return name
    if (to === undefined) throw Error(source + '引用了 ' + from + '，请先修改该项再删除物体。')
    return to
  }
  for (const c of scene.couplings ?? []) for (const t of c.terms) t.body = id(t.body, '连接 ' + c.id + ' ')
  for (const c of scene.strikes ?? []) {
    c.a = id(c.a, '碰撞条件')
    if (c.b) c.b = id(c.b, '碰撞条件')
  }
  for (const e of scene.events ?? []) {
    const label = '事件 ' + e.id + ' '
    const w = e.when
    if ('body' in w) w.body = id(w.body, label)
    if (w.kind === 'impact') {
      w.a = id(w.a, label)
      w.b = id(w.b, label)
    }
    for (const a of e.actions) if ('body' in a) a.body = id(a.body, label)
  }
}
function removeBody(scene: Scene, index: number) {
  const next = structuredClone(scene),
    id = scene.bodies[index].id
  if (next.bodies.length === 1) throw Error('模型至少要保留一个物体。')
  rename(next, id)
  if (next.targets)
    next.targets = next.targets.map((key) => {
      function shift(n: number) {
        if (n === index + 1) throw Error('所求量 ' + key + ' 引用了 ' + id + '，请先修改 targets。')
        return n > index + 1 ? n - 1 : n
      }
      const parts = key.split('.')
      if (parts.length > 1) parts[1] = parts[1].replace(/^release(\d+)$/, (_, n) => 'release' + shift(+n))
      if (parts.length === 1 || parts.length === 3) {
        parts[parts.length - 1] = parts
          .at(-1)!
          .replace(
            /^(v|a|s|N|an|omega|alpha|phi|Kr|K|I|L|tau|f|speed|x|y|dx|dy|vx|vy|ax|ay|U)(\d*)$/,
            (_, name, n) => {
              const position = shift(+(n || 1))
              return name + (position === 1 ? '' : position)
            },
          )
      }
      return parts.join('.')
    })
  next.bodies.splice(index, 1)
  return next
}

function saveBody(scene: Scene, index: number, body: Body) {
  const old = scene.bodies[index]
  let next = structuredClone(scene)
  if (old) {
    if (old.track?.length && body.motion !== 'path')
      throw Error('已有轨道段，请先在“拼接轨道”中移除轨道，再切换运动方式。')
    if (old.radius && body.radius && old.radius !== body.radius) {
      const field = fields(scene, scene).find((f) => f.path === 'bodies.' + index + '.radius')!
      next = patch(scene, field, body.radius)
      body.radius = next.bodies[index].radius
    }
    if (old.id !== body.id) rename(next, old.id, body.id)
    if (body.motion !== 'path' && old.motion === 'path') {
      for (const rule of next.events ?? []) {
        const w = rule.when
        if (
          ('body' in w && w.body === body.id && w.kind !== 'x' && w.kind !== 'y') ||
          rule.actions.some(
            (a) =>
              'body' in a &&
              a.body === body.id &&
              (a.kind === 'impulse' || a.kind === 'launch' || (a.kind === 'set' && a.force !== undefined)),
          )
        )
          throw Error('事件 ' + rule.id + ' 需要轨道物体，请先修改事件。')
      }
    }
  }
  next.bodies[index] = body
  return next
}

function BodyList({ scene, update }: { scene: Scene; update: Props['update'] }) {
  const [index, select] = useState<number>()
  const [message, note] = useState('')
  function open(i?: number) {
    select(i)
    note('')
  }
  function apply(change: () => Scene) {
    try {
      const next = validate(change())
      update(JSON.stringify(next, null, 2))
      open()
    } catch (e) {
      note(e instanceof Error ? e.message : '请核对物体及初始条件。')
    }
  }
  return (
    <>
      {index === undefined ? (
        <>
          {scene.bodies.map((b, i) => (
            <div key={b.id} className="assembly-entry">
              <b>{b.id}</b>
              <span>
                {modes[b.motion!]} · {shapes[shapeOf(b)]} · {b.mass} kg{b.rolling ? ' · 纯滚动' : ''}
              </span>
              <button title={'编辑物体 ' + b.id} onClick={() => open(i)}>
                <Pencil size={15} />
              </button>
              <button title={'删除物体 ' + b.id} onClick={() => apply(() => removeBody(scene, i))}>
                <Trash2 size={15} />
              </button>
            </div>
          ))}
          <div className="assembly-actions">
            <button className="outline" onClick={() => open(scene.bodies.length)}>
              <Plus size={15} />
              添加物体
            </button>
          </div>
        </>
      ) : (
        <InitialState
          scene={scene}
          index={index}
          cancel={() => open()}
          clear={() => note('')}
          save={(body) => apply(() => saveBody(scene, index, body))}
        />
      )}
      {message && (
        <p role="alert" className="error">
          {message}
        </p>
      )}
    </>
  )
}

const numeric = [
  'mass',
  'x',
  'y',
  'angle',
  'speed',
  'radius',
  'rotation',
  'spin',
  'offset',
  'torque',
  'inertia',
  'fx',
  'fy',
  'force',
  'mu',
  'muStatic',
] as const
type Key = (typeof numeric)[number]
type StateProps = {
  scene: Scene
  index: number
  cancel: () => void
  clear: () => void
  save: (b: Body) => void
}
function InitialState({ scene, index, cancel, clear, save }: StateProps) {
  const old = scene.bodies[index]
  const [motion, move] = useState<keyof typeof modes>(old?.motion ?? 'path')
  const [shape, choose] = useState<Shape>(old ? shapeOf(old) : 'point')
  const [roll, setRolling] = useState(!!old?.rolling)
  const path = motion === 'path',
    pin = motion === 'pin',
    rigid = shape !== 'point'
  const canRoll = path && rigid && shape !== 'rod',
    rolling = canRoll && roll
  const suggested = Array.from('ABCDEFGHIJKL').find((id) => !scene.bodies.some((b) => b.id === id))
  const [draft, set] = useState<Partial<Record<Key, string>>>({})
  const initialSpin = old?.rolling ? ((old.support === 'right' ? 1 : -1) * old.speed!) / old.radius! : 0
  const shown = new Set<Key>()
  const retainSpin =
    rolling &&
    old?.rolling &&
    old.spin !== undefined &&
    Number(draft.speed ?? old.speed) === old.speed &&
    Number(draft.radius ?? old.radius) === old.radius
  function field(k: Key, label?: string, fallback?: number) {
    shown.add(k)
    const [title, , unit] = quantities[k]
    return (
      <label key={k}>
        {label ?? title}
        {unit !== '1' ? ' (' + unit + ')' : ''}
        <input
          type="number"
          step="any"
          name={k}
          required={fallback !== undefined}
          placeholder={
            k === 'inertia' ? '按形状计算' : k === 'muStatic' ? '可选' : k === 'radius' ? '可选' : '0'
          }
          value={draft[k] ?? old?.[k] ?? fallback ?? ''}
          onChange={(e) => set({ ...draft, [k]: e.target.value })}
        />
      </label>
    )
  }
  const form = (
    <div className="assembly-fields">
      <label>
        物体名称
        <input name="id" defaultValue={old?.id ?? suggested} required maxLength={20} />
      </label>
      <label>
        运动方式
        <select
          value={motion}
          onChange={(e) => {
            const mode = e.target.value as keyof typeof modes
            move(mode)
            if (mode === 'pin' && !rigid) choose('disk')
          }}
        >
          {Object.entries(modes).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        物体形状
        <select value={shape} onChange={(e) => choose(e.target.value as Shape)}>
          {Object.entries(shapes).map(([k, v]) => (
            <option key={k} value={k} disabled={pin && k === 'point'}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {field('mass', '质量', 1)}
      {field('x', pin ? '转轴横坐标' : '初始横坐标')}
      {field('y', pin ? '转轴纵坐标' : '初始纵坐标')}
      {!pin && field('angle', path ? '轨道方向' : '初速度方向', 0)}
      {!pin && field('speed', path ? '沿轨初速度' : '初速大小', 0)}
      {field(
        'radius',
        shape === 'rod' ? '杆半长' : rigid ? '半径' : '碰撞半径',
        rigid && (shape !== 'custom' || rolling) ? 0.5 : undefined,
      )}
      {canRoll && (
        <label>
          转动方式
          <select
            value={rolling ? 'rolling' : 'spin'}
            onChange={(e) => setRolling(e.target.value === 'rolling')}
          >
            <option value="spin">独立自转</option>
            <option value="rolling">纯滚动</option>
          </select>
        </label>
      )}
      {rigid && field('rotation', '初始方位')}
      {rigid && !rolling && field('spin', '初角速度', initialSpin)}
      {pin && field('offset', '偏心距')}
      {rigid && field('torque', '外力矩')}
      {rigid && field('inertia', '质心惯量', shape === 'custom' ? 1 : undefined)}
      {path && field('force', '沿轨力')}
      {path && !rolling && field('mu')}
      {path && field('muStatic')}
      {field('fx')}
      {field('fy')}
    </div>
  )
  const dropped = old
    ? numeric
        .filter((k) => !shown.has(k) && old[k] !== undefined && !(k === 'spin' && retainSpin))
        .map((k) => quantities[k][0])
    : []
  if (old?.support && !path) dropped.push('轨道支撑')
  if (old?.rolling && !rolling) dropped.push('纯滚动约束')
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const name = String(data.get('id'))
    const body: Body = { ...old, id: name === old?.id ? name : name.trim(), motion }
    for (const k of numeric) {
      const value = data.get(k)
      if (value === null || value === '') delete body[k]
      else body[k] = Number(value)
    }
    if (shape === 'point' || shape === 'custom') delete body.shape
    else body.shape = shape
    if (!path) delete body.support
    if (retainSpin) body.spin = old.spin
    if (rolling) body.rolling = true
    else if (!path || old?.rolling) delete body.rolling
    save(body)
  }
  return (
    <form className="assembly-form" aria-label="设置物体与初态" onChange={clear} onSubmit={submit}>
      {form}
      <p>
        {pin ? '坐标为转轴位置，偏心距从转轴量至质心。' : '方向从水平向右逆时针量起。'}
        {rolling ? '纯滚动的初角速度由沿轨速度与半径确定。' : ''}
        {rigid && shape !== 'custom' ? '质心惯量留空时按形状计算。' : ''}
        {old?.radius &&
        scene.couplings?.some((l) =>
          l.terms.some(
            (t) => t.body === old.id && t.angular && Math.abs(Math.abs(t.coefficient) - old.radius!) < 1e-10,
          ),
        )
          ? '改半径会同步调整与原半径等长的有向力臂。'
          : ''}
      </p>
      {dropped.length > 0 && (
        <p className="notice">保存后移除{dropped.join('、')}。请核对连接、事件和所求量。</p>
      )}
      <div className="assembly-actions">
        <button type="button" onClick={cancel}>
          取消
        </button>
        <button className="outline" type="submit">
          <Check size={15} />
          保存物体
        </button>
      </div>
    </form>
  )
}
