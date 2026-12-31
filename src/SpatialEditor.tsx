import { useState, type FormEvent } from 'react'
import {
  Box,
  Check,
  ChevronRight,
  CircleDot,
  Cuboid,
  Cylinder,
  Layers3,
  Link2,
  Pencil,
  Plus,
  SlidersHorizontal,
  Timer,
  Trash2,
} from 'lucide-react'
import type { Actuation, Body, Pair3, Scene, Surface, XYZ } from './core/types'
import { validate } from './core/validate'
import './spatialEditor.css'

const zero: XYZ = [0, 0, 0],
  up: XYZ = [0, 1, 0]
export function spatialStart(question: string): Scene {
  return {
    title: '空间接触实验',
    question: question || '观察球心运动、绕质心的转动与接触点滑动。',
    domain: 'spatial',
    duration: 2,
    gravity: 9.8,
    bodies: [
      { id: 'A', solid: 'sphere', mass: 1, radius: 0.25, center: [0, 0.25, 0], linear: zero, angular: zero },
    ],
    surfaces: [{ id: '地面', kind: 'plane', origin: zero, axis: up }],
    pairs: [{ a: 'A', b: '地面', mu: 0.2, muStatic: 0.3, restitution: 0 }],
  }
}

const solidNames = { sphere: '实心球', box: '长方体', cylinder: '圆柱体' }
const surfaceNames = {
  plane: '平面',
  sphere: '球面',
  cylinder: '圆柱面',
  paraboloid: '旋转抛物面',
  torus: '环面',
}
const panels = [
  ['bodies', '物体', Box],
  ['surfaces', '曲面', Layers3],
  ['pairs', '接触对', Link2],
  ['actuations', '定时作用', Timer],
  ['settings', '观察设置', SlidersHorizontal],
] as const
type Tab = (typeof panels)[number][0]
type Props = { json: string; update: (data: string) => void; onEditing: (active: boolean) => void }
function numberField(name: string, label: string, value?: number, optional = false) {
  return (
    <label>
      {label}
      <input
        type="number"
        step="any"
        required={!optional}
        name={name}
        defaultValue={value}
        placeholder={optional ? '同动摩擦' : ''}
      />
    </label>
  )
}
function vector(name: string, label: string, unit: string, value: XYZ = zero) {
  return (
    <fieldset className="space-vector">
      <legend>
        {label}
        {unit && ' (' + unit + ')'}
      </legend>
      {value.map((v, i) => (
        <label key={i}>
          <span>{'XYZ'[i]}</span>
          <input
            type="number"
            step="any"
            aria-label={label + ' ' + 'XYZ'[i]}
            name={name + i}
            required
            defaultValue={v}
          />
        </label>
      ))}
    </fieldset>
  )
}
function readVector(form: FormData, key: string): XYZ {
  return [Number(form.get(key + '0')), Number(form.get(key + '1')), Number(form.get(key + '2'))]
}
function text(form: FormData, key: string) {
  return String(form.get(key) ?? '').trim()
}
function idField(s: Scene, old: string | undefined, kind: '物体' | '曲面' | '作用') {
  const used = new Set(
    [...s.bodies, ...(s.surfaces ?? []), ...(s.actuations ?? []), ...(s.springs ?? [])].map((i) => i.id),
  )
  const suggestion = Array.from({ length: 100 }, (_, i) =>
    kind === '物体' && i < 26 ? String.fromCharCode(65 + i) : kind + (i + 1),
  ).find((n) => !used.has(n))
  return (
    <label>
      {kind}名称
      <input name="id" required maxLength={20} defaultValue={old ?? suggestion} />
    </label>
  )
}
function references(s: Scene, from?: string, to?: string) {
  if (!from || to === from) return
  function change(id: string) {
    if (id !== from) return id
    if (!to) throw Error(from + ' 正在使用，请先移除引用它的接触对、定时作用或弹簧。')
    return to
  }
  for (const p of s.pairs ?? []) {
    p.a = change(p.a)
    p.b = change(p.b)
  }
  for (const a of s.actuations ?? []) a.body = change(a.body)
  for (const k of s.springs ?? []) {
    k.a = change(k.a)
    if (k.b) k.b = change(k.b)
  }
}

function BodyForm({ s, index }: { s: Scene; index: number }) {
  const b = s.bodies[index]
  const [shape, choose] = useState(b?.solid ?? 'sphere')
  const [orientation, orient] = useState<'axis' | 'preset'>(b?.quaternion ? 'preset' : 'axis')
  return (
    <>
      <div className="space-fields">
        {idField(s, b?.id, '物体')}
        <label>
          物体形状
          <select
            name="solid"
            value={shape}
            onChange={(e) => choose(e.target.value as NonNullable<Body['solid']>)}
          >
            {Object.entries(solidNames).map(([value, title]) => (
              <option key={value} value={value}>
                {title}
              </option>
            ))}
          </select>
        </label>
        {numberField('mass', '质量 (kg)', b?.mass ?? 1)}
        {shape !== 'box' && numberField('radius', '半径 (m)', b?.radius ?? 0.25)}
        {shape === 'cylinder' && numberField('height', '轴向高度 (m)', b?.height ?? 0.5)}
      </div>
      {shape === 'box' && vector('size', '完整边长 · 局部轴', 'm', b?.size ?? [0.5, 0.5, 0.5])}
      {shape === 'cylinder' && (
        <p>圆柱轴沿局部 Y。绕 X 轴转 90° 即可侧放，平面接触自动计算两端轮缘。平端着地请用 JSON 指定探针。</p>
      )}
      {(b?.probes || b?.principal) && (
        <p>原有探针或自定主惯量将保留。改变形状前请在 JSON 中核对并更新这些条件。</p>
      )}
      {vector('center', '质心位置', 'm', b?.center ?? [index, 0.25, 0])}
      {vector('linear', '初速度', 'm/s', b?.linear)}
      {vector('angular', '初角速度', 'rad/s', b?.angular)}
      <details>
        <summary>初始姿态与持续外力</summary>
        {b?.quaternion && (
          <label>
            初始姿态
            <select value={orientation} onChange={(e) => orient(e.target.value as 'preset' | 'axis')}>
              <option value="preset">保留当前单位四元数</option>
              <option value="axis">改用旋转轴与角度</option>
            </select>
          </label>
        )}
        {orientation === 'axis' && (
          <>
            <input type="hidden" name="axisAngle" value="yes" />
            {vector('rotAxis', '姿态旋转轴', '', up)}
            {numberField('rotation', '绕轴转角 (°)', 0)}
          </>
        )}
        {vector('push', '初始外力', 'N', b?.push)}
        {vector('moment', '初始外力矩', 'N·m', b?.moment)}
        <p>旋转角按右手定则，以未转动的局部坐标为起点。外力和力矩使用世界坐标，不含重力和接触反力。</p>
      </details>
    </>
  )
}
function setBody(s: Scene, i: number, d: FormData) {
  const old = s.bodies[i]
  const solid = text(d, 'solid') as Body['solid']
  if (old && (old.probes || old.principal) && old.solid !== solid)
    throw Error('此物体有自定惯量或接触探针，请先用 JSON 检查形状和局部坐标。')
  const b: Body = {
    ...old,
    id: text(d, 'id'),
    solid,
    mass: Number(d.get('mass')),
    center: readVector(d, 'center'),
    linear: readVector(d, 'linear'),
    angular: readVector(d, 'angular'),
  }
  references(s, old?.id, b.id)
  delete b.size
  delete b.radius
  delete b.height
  if (solid === 'box') b.size = readVector(d, 'size')
  else b.radius = Number(d.get('radius'))
  if (solid === 'cylinder') b.height = Number(d.get('height'))
  if (d.has('axisAngle')) {
    const angle = (Number(d.get('rotation')) * Math.PI) / 360,
      axis = readVector(d, 'rotAxis')
    const magnitude = Math.hypot(...axis)
    if (angle && !magnitude) throw Error('旋转轴必须是非零向量。')
    delete b.quaternion
    if (angle) {
      const k = Math.sin(angle) / magnitude
      b.quaternion = [axis[0] * k, axis[1] * k, axis[2] * k, Math.cos(angle)]
    }
  }
  for (const key of ['push', 'moment'] as const) {
    const v = readVector(d, key)
    if (v.some((x) => x) || old?.[key]) b[key] = v
  }
  s.bodies[i] = b
}

function SurfaceForm({ s, index }: { s: Scene; index: number }) {
  const v = s.surfaces?.[index]
  const [kind, choose] = useState(v?.kind ?? 'plane')
  const names = {
    plane: '面内一点',
    sphere: '球面中心',
    cylinder: '轴上一点',
    paraboloid: '顶点位置',
    torus: '环面中心',
  }
  return (
    <>
      <div className="space-fields">
        {idField(s, v?.id, '曲面')}
        <label>
          曲面类型
          <select name="kind" value={kind} onChange={(e) => choose(e.target.value as Surface['kind'])}>
            {Object.entries(surfaceNames).map(([k, t]) => (
              <option key={k} value={k}>
                {t}
              </option>
            ))}
          </select>
        </label>
        {kind === 'torus' ? (
          <>
            {numberField('majorRadius', '大圆半径 R (m)', v?.majorRadius ?? 3)}
            {numberField('radius', '小管半径 r (m)', v?.kind === 'torus' ? v.radius : 0.5)}
          </>
        ) : (
          kind !== 'plane' &&
          numberField('radius', kind === 'paraboloid' ? '曲率参数 R (m)' : '曲面半径 (m)', v?.radius ?? 2)
        )}
        {(kind === 'sphere' || kind === 'cylinder' || kind === 'torus') && (
          <label>
            可运动区域
            <select name="boundary" defaultValue={v?.inside ? 'in' : 'out'}>
              <option value="out">曲面外侧</option>
              <option value="in">曲面内侧</option>
            </select>
          </label>
        )}
      </div>
      {vector('origin', names[kind], 'm', v?.origin)}
      {kind !== 'sphere' &&
        vector(
          'axis',
          kind === 'plane'
            ? '正法向'
            : kind === 'cylinder'
              ? '柱轴方向'
              : kind === 'torus'
                ? '对称轴方向'
                : '开口方向',
          '',
          v?.axis ?? up,
        )}
      <p>
        {kind === 'plane'
          ? '正法向指向允许物体运动的一侧。'
          : kind === 'paraboloid'
            ? '允许在碗内运动。轴向高度 = 径向距离² / (2R)。'
            : kind === 'torus'
              ? '大圆半径 R 是环心到管中心线的距离，须大于小管半径 r。内侧指环形管道内部，外侧含中央通孔。'
              : '内侧用于容器，外侧用于障碍物。'}
        添加后请在「接触对」中指定作用物体。
      </p>
    </>
  )
}
function setSurface(s: Scene, i: number, d: FormData) {
  const kind = text(d, 'kind') as Surface['kind']
  const v: Surface = { id: text(d, 'id'), kind, origin: readVector(d, 'origin') }
  references(s, s.surfaces?.[i]?.id, v.id)
  if (kind !== 'plane') v.radius = Number(d.get('radius'))
  if (kind === 'torus') {
    v.majorRadius = Number(d.get('majorRadius'))
    if (!(v.majorRadius > v.radius! && v.radius! > 0))
      throw Error('环面的大圆半径须大于小管半径，且两者均须为正数。')
  }
  if (kind !== 'sphere') {
    const a = readVector(d, 'axis'),
      length = Math.hypot(...a)
    if (!length) throw Error('请给出非零的方向向量。')
    v.axis = a.map((x) => x / length) as XYZ
  }
  if (d.has('boundary')) v.inside = d.get('boundary') === 'in'
  ;(s.surfaces ??= [])[i] = v
}

function PairForm({ s, index }: { s: Scene; index: number }) {
  const p = s.pairs?.[index]
  const [a, first] = useState(p?.a ?? s.bodies[0].id)
  const options = [...(s.surfaces ?? []), ...s.bodies].filter((v) => v.id !== a)
  return (
    <>
      <div className="space-fields">
        <label>
          接触物体
          <select name="a" value={a} onChange={(e) => first(e.target.value)}>
            {s.bodies.map((b) => (
              <option key={b.id}>{b.id}</option>
            ))}
          </select>
        </label>
        <label>
          接触对象
          <select name="b" key={a} defaultValue={p?.b} required>
            {options.map((b) => (
              <option key={b.id} value={b.id}>
                {b.id} · {'solid' in b ? '物体' : '曲面'}
              </option>
            ))}
          </select>
        </label>
        {numberField('mu', '动摩擦因数', p?.mu ?? 0.2)}
        {numberField('muStatic', '静摩擦因数', p?.muStatic, true)}
        {numberField('restitution', '恢复系数', p?.restitution ?? 0)}
      </div>
      <p>动摩擦因数同时用于冲击。静摩擦因数不得小于动摩擦因数。恢复系数范围为 0 到 1。</p>
      <p>
        实心球可直接与球、长方体、有限圆柱或固定曲面接触。对平面，长方体使用八个顶点，侧放圆柱使用两端轮缘最低点。圆柱端面着地、非球形刚体相互接触或贴合固定曲面时请在
        JSON 中配置局部探针。
      </p>
    </>
  )
}
function setPair(s: Scene, i: number, d: FormData) {
  const p: Pair3 = {
    a: text(d, 'a'),
    b: text(d, 'b'),
    mu: Number(d.get('mu')),
    restitution: Number(d.get('restitution')),
  }
  if (text(d, 'muStatic')) p.muStatic = Number(text(d, 'muStatic'))
  if (s.pairs?.some((v, j) => j !== i && ((p.a === v.a && p.b === v.b) || (p.b === v.a && p.a === v.b))))
    throw Error('这对接触已存在，请编辑原有条件。')
  ;(s.pairs ??= [])[i] = p
}

const kinds = { push: '改变外力', moment: '改变外力矩', impulse: '施加冲量', angularImpulse: '施加角冲量' }
const units = { push: 'N', moment: 'N·m', impulse: 'N·s', angularImpulse: 'N·m·s' }
type ActionKey = keyof typeof kinds
const actionKeys = Object.keys(kinds) as ActionKey[]
function ActionForm({ s, index }: { s: Scene; index: number }) {
  const v = s.actuations?.[index]
  const [keys, set] = useState<ActionKey[]>(v ? actionKeys.filter((k) => !!v[k]) : ['impulse'])
  return (
    <>
      <div className="space-fields">
        {idField(s, v?.id, '作用')}
        <label>
          受作用物体
          <select name="body" defaultValue={v?.body}>
            {s.bodies.map((b) => (
              <option key={b.id}>{b.id}</option>
            ))}
          </select>
        </label>
        {numberField('time', '触发时刻 (s)', v?.time ?? s.duration! / 2)}
      </div>
      <p>可以同时选择多项。改变外力或力矩会替换原值，设成零向量即可撤除。</p>
      {actionKeys.map((k) => (
        <div key={k} className="space-action">
          <label>
            <input
              type="checkbox"
              checked={keys.includes(k)}
              onChange={(e) => set(e.target.checked ? [...keys, k] : keys.filter((x) => x !== k))}
            />
            {kinds[k]}
          </label>
          {keys.includes(k) && (
            <>
              {vector(k, kinds[k], units[k], v?.[k] ?? (k === 'impulse' ? [1, 0, 0] : zero))}
              {k === 'impulse' && (
                <>
                  {vector('local', '局部作用点', 'm', v?.local)}
                  <p>作用点相对质心，沿物体局部三轴量取。默认作用在质心。</p>
                </>
              )}
            </>
          )}
        </div>
      ))}
    </>
  )
}
function setAction(s: Scene, i: number, d: FormData) {
  const a: Actuation = { id: text(d, 'id'), time: Number(d.get('time')), body: text(d, 'body') }
  if (a.time < 0 || a.time > s.duration!) throw Error('触发时刻需在观察时段内。')
  for (const k of actionKeys) if (d.has(k + '0')) a[k] = readVector(d, k)
  if (!actionKeys.some((k) => a[k])) throw Error('请至少选择一种定时作用。')
  if (a.impulse) {
    const p = readVector(d, 'local')
    if (p.some((x) => x)) a.local = p
  }
  ;(s.actuations ??= [])[i] = a
}

function Settings({ s }: { s: Scene }) {
  const [selected, pick] = useState(s.targets ?? [])
  const choices = new Map<string, string>()
  s.bodies.forEach((b, i) => {
    for (const [key, title] of Object.entries({
      v: '速率',
      vx: 'X 速度',
      vy: 'Y 速度',
      vz: 'Z 速度',
      x: 'X 坐标',
      y: 'Y 坐标',
      z: 'Z 坐标',
      omega: '角速度大小',
      wx: 'X 角速度',
      wy: 'Y 角速度',
      wz: 'Z 角速度',
      K: '动能',
      Kr: '转动动能',
    }))
      choices.set(key + (i ? i + 1 : ''), b.id + ' · ' + title)
  })
  s.pairs?.forEach((p, i) => {
    for (const [k, title] of Object.entries({
      slip: '接触点滑速',
      N: '支持力',
      f: '摩擦力',
      Jn: '法向冲量',
      Jt: '切向冲量',
    }))
      choices.set(k + (i + 1), p.a + ' / ' + p.b + ' · ' + title)
  })
  if (s.pairs?.length) {
    choices.set('at.roll1', '首次纯滚动时刻')
    choices.set('at.impact1', '首次碰撞时刻')
    choices.set('Q', '摩擦生热')
    choices.set('loss', '冲击损失')
  }
  choices.set('Ktotal', '总动能')
  return (
    <>
      <div className="space-fields">
        <label>
          实验名称
          <input name="title" required maxLength={100} defaultValue={s.title} />
        </label>
        {numberField('duration', '观察时长 (s)', s.duration)}
        {numberField('gravity', '重力加速度 (m/s²)', s.gravity ?? 9.8)}
      </div>
      <label>
        题目描述
        <textarea name="question" rows={2} required maxLength={5000} defaultValue={s.question} />
      </label>
      <label>
        添加所求量
        <select
          value=""
          onChange={(e) => {
            if (e.target.value) pick([...selected, e.target.value])
          }}
        >
          <option value="">选择读数，或留空自动排序</option>
          {[...choices]
            .filter(([k]) => !selected.includes(k))
            .map(([k, t]) => (
              <option key={k} value={k}>
                {t}
              </option>
            ))}
        </select>
      </label>
      <div className="chosen-readings">
        {selected.map((k) => (
          <button type="button" key={k} onClick={() => pick(selected.filter((x) => x !== k))}>
            {choices.get(k) ?? k} ×
          </button>
        ))}
      </div>
      <input type="hidden" name="targets" value={JSON.stringify(selected)} />
    </>
  )
}
function setSettings(s: Scene, d: FormData) {
  s.title = text(d, 'title')
  s.question = text(d, 'question')
  s.duration = Number(d.get('duration'))
  s.gravity = Number(d.get('gravity'))
  if (s.actuations?.some((a) => a.time > s.duration!))
    throw Error('有定时作用超出新的观察时长，请先调整触发时刻。')
  const targets = JSON.parse(text(d, 'targets')) as string[]
  if (targets.length) s.targets = targets
  else delete s.targets
}
function remove(s: Scene, tab: Tab, i: number) {
  if (tab === 'settings') return
  if (tab === 'bodies' && s.bodies.length < 2) throw Error('空间模型至少保留一个物体。')
  if (tab === 'bodies' || tab === 'surfaces') references(s, s[tab]?.[i].id)
  if ((tab === 'bodies' || tab === 'pairs') && s.targets?.length)
    throw Error('删除会改变所求量的编号，请先在观察设置中移除所求量。')
  s[tab]!.splice(i, 1)
}

export function SpatialEditor({ json, update, onEditing }: Props) {
  const [tab, select] = useState<Tab>('bodies')
  const [index, edit] = useState<number>()
  const [error, warn] = useState('')
  let s: Scene
  try {
    s = validate(JSON.parse(json))
  } catch {
    return null
  }
  if (s.domain !== 'spatial') return null
  const current = panels.find(([key]) => key === tab)![1]
  const count = (key: Tab) => (key === 'settings' ? 1 : (s[key]?.length ?? 0))
  function open(i?: number) {
    edit(i)
    onEditing(i !== undefined)
    warn('')
  }
  function change(fn: (next: Scene) => void) {
    try {
      const scene = structuredClone(s)
      fn(scene)
      const next = validate(scene)
      update(JSON.stringify(next, null, 2))
      open()
    } catch (e) {
      warn(e instanceof Error ? e.message : '请核对各项数值。')
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const d = new FormData(e.currentTarget)
    change((scene) => {
      if (tab === 'settings') setSettings(scene, d)
      else
        ({ bodies: setBody, surfaces: setSurface, pairs: setPair, actuations: setAction })[tab](
          scene,
          index!,
          d,
        )
    })
  }
  const data = {
    bodies: s.bodies.map((b) => ({
      id: b.id,
      label: solidNames[b.solid!] + ' · ' + b.mass + ' kg',
      detail:
        '质心 (' +
        b.center!.join(', ') +
        ') m · 初速度 (' +
        b.linear!.join(', ') +
        ') m/s · 初角速度 (' +
        b.angular!.join(', ') +
        ') rad/s',
      icon: { sphere: CircleDot, box: Cuboid, cylinder: Cylinder }[b.solid!],
    })),
    surfaces: (s.surfaces ?? []).map((v) => ({
      id: v.id,
      label: surfaceNames[v.kind],
      detail:
        '参考点 (' +
        v.origin.join(', ') +
        ') m' +
        (v.axis ? ' · 方向 (' + v.axis.join(', ') + ')' : '') +
        (v.kind === 'torus'
          ? ' · R = ' + v.majorRadius + ' m · r = ' + v.radius + ' m · ' + (v.inside ? '管内' : '管外')
          : v.radius
            ? ' · R = ' + v.radius + ' m'
            : ''),
      icon: Layers3,
    })),
    pairs: (s.pairs ?? []).map((p, i) => ({
      id: String(i + 1),
      label: p.a + ' / ' + p.b,
      detail: 'μ = ' + p.mu + '　μₛ = ' + (p.muStatic ?? p.mu) + '　e = ' + p.restitution,
      icon: Link2,
    })),
    actuations: (s.actuations ?? []).map((a) => ({
      id: a.id,
      label: a.body + ' · ' + a.time + ' s',
      detail: actionKeys
        .filter((k) => a[k])
        .map((k) => kinds[k])
        .join('、'),
      icon: Timer,
    })),
    settings: [{ id: '', label: s.title, detail: s.question, icon: SlidersHorizontal }],
  }[tab]
  const noPair = tab === 'pairs' && count('bodies') + count('surfaces') < 2
  return (
    <section className="space-builder" aria-label="空间模型搭建">
      <header>
        <b>
          <Cuboid size={17} /> 空间模型
        </b>
        <button
          disabled={index !== undefined}
          onClick={() => {
            select('settings')
            open(0)
          }}
          title="编辑观察时间和重力"
        >
          {s.duration} s　g = {s.gravity ?? 9.8} m/s² <ChevronRight size={14} />
        </button>
      </header>
      <div className="space-tabs" role="group" aria-label="空间模型设置">
        {panels.map(([k, title, Icon]) => (
          <button
            aria-label={title}
            aria-pressed={tab === k}
            key={k}
            disabled={index !== undefined}
            onClick={() => {
              select(k)
              open(k === 'settings' ? 0 : undefined)
            }}
          >
            <Icon size={16} />
            {title}
            {k !== 'settings' && <small>{count(k)}</small>}
          </button>
        ))}
      </div>
      {index === undefined ? (
        <div className="space-list">
          {data.map(({ id, label, detail, icon: Icon }, i) => (
            <div className="space-entry" key={i}>
              <Icon size={17} />
              <div>
                <strong>
                  {id && id + ' · '}
                  {label}
                </strong>
                <small>{detail}</small>
              </div>
              <button title={'编辑' + current + (id ? ' ' + id : '')} onClick={() => open(i)}>
                <Pencil size={15} />
              </button>
              {tab !== 'settings' && (
                <button
                  title={'删除' + current + ' ' + id}
                  onClick={() => change((next) => remove(next, tab, i))}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
          {noPair ? (
            <p>请先添加曲面或第二个物体。</p>
          ) : (
            tab !== 'settings' && (
              <button className="space-add" onClick={() => open(data.length)}>
                <Plus size={15} />
                添加{current}
              </button>
            )
          )}
          {tab === 'bodies' && (
            <p>世界坐标为 X、Y、Z，Y 轴向上。物体和曲面仅在「接触对」中配对后才会相互作用。</p>
          )}
          {tab === 'pairs' && !noPair && <p>只计算列表中的接触，未配对的物体可自由穿过彼此。</p>}
        </div>
      ) : (
        <form key={tab + index} onSubmit={submit} onChange={() => warn('')} aria-label={'设置' + current}>
          {tab === 'settings' ? (
            <Settings s={s} />
          ) : tab === 'bodies' ? (
            <BodyForm s={s} index={index} />
          ) : tab === 'surfaces' ? (
            <SurfaceForm s={s} index={index} />
          ) : tab === 'pairs' ? (
            <PairForm s={s} index={index} />
          ) : (
            <ActionForm s={s} index={index} />
          )}
          <footer>
            <button type="button" onClick={() => open()}>
              取消
            </button>
            <button type="submit" className="outline">
              <Check size={14} />
              保存{current}
            </button>
          </footer>
        </form>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  )
}
