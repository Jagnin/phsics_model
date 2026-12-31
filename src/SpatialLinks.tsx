import { initialRopePath } from './core/ropePath'
import { useState, useRef } from 'react'
import { Quaternion, Vector3 } from 'three'
import { ArrowUp, Plus, Trash2 } from 'lucide-react'
import type { Body, Joint3, RopePoint, Scene, XYZ } from './core/types'
import { numberField, vector, readVector, text, idField } from './SpatialFields'

const zAxis: XYZ = [0, 0, 1]
export const jointTypes = { ball: '球铰', hinge: '铰链', rod: '定长连杆' }
type Kind = 'springs' | 'joints' | 'ropes'
type Props = { s: Scene; index: number; tab: Kind }

function point(s: Scene, body: string, local: XYZ = [0, 0, 0]) {
  const b = s.bodies.find((v) => v.id === body)!
  const v = new Vector3(...local)
  if (b.quaternion) v.applyQuaternion(new Quaternion(...b.quaternion))
  return v.add(new Vector3(...b.center!)).toArray() as XYZ
}
function distance(a: XYZ, b: XYZ) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}
function coordinates(x: XYZ) {
  return '(' + x.map((v) => +v.toPrecision(6)).join(', ') + ') m'
}
function objectChoice(
  bodies: Body[],
  label: string,
  value: string,
  name: string,
  select: (id: string) => void,
  fixed = false,
) {
  return (
    <label>
      {label}
      <select aria-label={label} name={name} value={value} onChange={(e) => select(e.target.value)}>
        {fixed && <option value="">固定世界点</option>}
        {bodies.map((b) => (
          <option key={b.id}>{b.id}</option>
        ))}
      </select>
    </label>
  )
}

type NodeDraft = { key: number; node: RopePoint }
function RopeForm({ s, index }: Props) {
  const r = s.ropes?.[index]
  const top = point(s, s.bodies[0].id)
  top[1] += 1
  const [nodes, set] = useState<NodeDraft[]>(() =>
    (r?.points ?? [{ body: s.bodies[0].id }, { anchor: top }]).map((node, key) => ({ node, key })),
  )
  const [length, write] = useState(String(r?.length ?? 1))
  const [elastic, setElastic] = useState(r?.k !== undefined)
  const [stiffness, writeK] = useState(String(r?.k ?? 100))
  const unique = useRef(nodes.length)
  function revise(items: NodeDraft[]) {
    set(
      items.map((p, k) => {
        if (p.node.radius === undefined || (k !== 0 && k !== items.length - 1)) return p
        const { radius, axis, sense, ...node } = p.node
        return { ...p, node }
      }),
    )
  }
  const world = nodes.map(({ node: p }) => (p.body ? point(s, p.body, p.local) : p.anchor!))
  let span = 0
  for (let i = 1; i < world.length; i++) span += distance(world[i], world[i - 1])
  const wrapped = nodes.some((n) => n.node.radius !== undefined)
  let arcLabel = '',
    warning = ''
  if (wrapped)
    try {
      const path = initialRopePath(s, {
        id: '预览',
        points: nodes.map((n) => n.node),
        length: Number(length),
      })
      span = path.length
      arcLabel = path.arcs
        .map((a) => '绳点 ' + (a.point + 1) + ' 包角 ' + ((a.angle * 180) / Math.PI).toFixed(2) + '°')
        .join(' · ')
    } catch (e) {
      warning = (e as Error).message
    }
  return (
    <>
      <div className="space-fields">
        {idField(s, r?.id, '绳路')}
        <label>
          绳的类型
          <select
            value={elastic ? 'elastic' : 'rigid'}
            onChange={(e) => setElastic(e.target.value === 'elastic')}
          >
            <option value="rigid">不可伸长轻绳</option>
            <option value="elastic">弹性轻绳</option>
          </select>
        </label>
        {elastic && (
          <label>
            绳劲度系数 (N/m)
            <input
              type="number"
              step="any"
              required
              name="ropeK"
              value={stiffness}
              onChange={(e) => writeK(e.target.value)}
            />
          </label>
        )}
        <label>
          {elastic ? '绳原长 (m)' : '绳总长 (m)'}
          <input
            required
            type="number"
            step="any"
            min="0"
            name="length"
            value={length}
            onChange={(e) => write(e.target.value)}
          />
        </label>
      </div>
      <p>
        沿绳子依次添加端点和导向点。固定点填世界坐标，随物体运动的点填相对质心的局部坐标。绳只受拉，绳长大于当前路径时会松弛。
      </p>
      <input type="hidden" name="count" value={nodes.length} />
      {nodes.map(({ key, node }, i) => {
        const label = '绳点 ' + (i + 1)
        const change = (node: RopePoint) => revise(nodes.map((p, k) => (i === k ? { key, node } : p)))
        const { radius, axis, sense } = node
        const base: RopePoint = node.body ? { body: node.body, local: node.local } : { anchor: node.anchor }
        const pulley = radius !== undefined
        return (
          <div className="space-endpoint" key={key}>
            <div className="space-tools">
              {objectChoice(
                s.bodies,
                label,
                node.body ?? '',
                'object' + i,
                (id) =>
                  change({
                    ...(id ? { body: id } : { anchor: world[i] }),
                    ...(pulley ? { axis, sense, radius } : {}),
                  }),
                true,
              )}
              <button
                type="button"
                title={'上移' + label}
                disabled={!i}
                onClick={() => {
                  const next = [...nodes]
                  next.splice(i - 1, 0, ...next.splice(i, 1))
                  revise(next)
                }}
              >
                <ArrowUp size={16} />
              </button>
              <button
                type="button"
                title={'删除' + label}
                disabled={nodes.length === 2}
                onClick={() => revise(nodes.filter((_, k) => k !== i))}
              >
                <Trash2 size={16} />
              </button>
            </div>
            <div
              key={node.body ?? ''}
              onChange={(e) => {
                const f = new FormData((e.target as HTMLInputElement).form!)
                const v = readVector(f, 'pos' + i + '.')
                change(node.body ? { ...node, local: v } : { ...node, anchor: v })
              }}
            >
              {vector(
                'pos' + i + '.',
                label + (node.body ? ' · 局部偏移' : ' · 世界坐标'),
                'm',
                node.body ? node.local : node.anchor,
              )}
            </div>
            {i > 0 && i < nodes.length - 1 && (
              <>
                <div className="space-fields">
                  <label>
                    {label} · 导向类型
                    <select
                      value={pulley ? 'wheel' : 'point'}
                      onChange={(e) =>
                        change(
                          e.target.value === 'point'
                            ? base
                            : { ...base, radius: 0.2, axis: [0, 0, 1], sense: 1 },
                        )
                      }
                    >
                      <option value="point">理想导向点</option>
                      <option value="wheel">有限半径槽轮</option>
                    </select>
                  </label>
                  {pulley && (
                    <>
                      <label>
                        {label} · 轮半径 (m)
                        <input
                          type="number"
                          step="any"
                          min="0"
                          name={'radius' + i}
                          required
                          defaultValue={radius}
                          onChange={(e) => change({ ...node, radius: Number(e.target.value) })}
                        />
                      </label>
                      <label>
                        {label} · 绕向
                        <select
                          name={'sense' + i}
                          value={sense}
                          onChange={(e) => change({ ...node, sense: Number(e.target.value) as 1 | -1 })}
                        >
                          <option value="1">正向 · 右手定则</option>
                          <option value="-1">反向</option>
                        </select>
                      </label>
                    </>
                  )}
                </div>
                {pulley && (
                  <div
                    onChange={(e) =>
                      change({
                        ...node,
                        axis: readVector(
                          new FormData((e.target as HTMLInputElement).form!),
                          'wheel' + i + '.',
                        ),
                      })
                    }
                  >
                    {vector('wheel' + i + '.', label + (node.body ? ' · 局部轮轴' : ' · 世界轮轴'), '', axis)}
                    <small>
                      上面的位置表示轮心，进出绳段必须与轮槽相切。从轮轴正端看向轮心，正向为逆时针。
                    </small>
                  </div>
                )}
              </>
            )}
            {node.body && <small>初始世界坐标 {coordinates(world[i])}</small>}
          </div>
        )
      })}
      <div className="space-tools">
        <button
          type="button"
          disabled={nodes.length >= 24}
          onClick={() => {
            const anchor: XYZ = [...world[world.length - 1]]
            anchor[0] += 1
            revise([...nodes, { key: unique.current++, node: { anchor } }])
          }}
        >
          <Plus size={15} />
          添加绳点
        </button>
        {!warning && <span>路径合计 {+span.toPrecision(8)} m</span>}
        <button type="button" disabled={!!warning} onClick={() => write(String(span))}>
          按初始路径绷紧
        </button>
      </div>
      {warning ? (
        <p role="alert">{warning}</p>
      ) : (
        <>
          {arcLabel && <p>{arcLabel}</p>}
          {elastic ? (
            <p>
              绳只在拉长时受力，初始伸长 {+Math.max(0, span - Number(length)).toPrecision(7)} m，初始张力{' '}
              {+(Number(stiffness) * Math.max(0, span - Number(length))).toPrecision(7)} N。
            </p>
          ) : (
            Number(length) + 1e-8 < span && <p>路径超过绳长，请增加绳长或缩短路径。</p>
          )}
        </>
      )}
    </>
  )
}

export function LinkForm(props: Props) {
  if (props.tab === 'ropes') return <RopeForm {...props} />
  return <TwoEnds {...props} />
}
function TwoEnds({ s, index, tab }: Props) {
  const spring = tab === 'springs'
  const j = s.joints?.[index],
    k = s.springs?.[index]
  const r = spring ? k : j
  const [kind, change] = useState<Joint3['kind']>(j?.kind ?? 'ball')
  const [a, first] = useState(r?.a ?? s.bodies[0].id)
  const [b, last] = useState(r?.b ?? '')
  const [offset, setOffset] = useState<XYZ>(r?.localA ?? [0, 0, 0])
  const start = point(s, a, offset),
    end: XYZ = [...start]
  const rod = !spring && kind === 'rod'
  if (spring || rod) end[1] += 1
  return (
    <>
      <div className="space-fields">
        {idField(s, r?.id, spring ? '弹簧' : '关节')}
        {spring ? (
          <>
            {numberField('k', '劲度系数 (N/m)', k?.k ?? 20)}
            {numberField('rest', '原长 (m)', k?.rest ?? 1)}
          </>
        ) : (
          <label>
            关节类型
            <select value={kind} name="kind" onChange={(e) => change(e.target.value as Joint3['kind'])}>
              {Object.entries(jointTypes).map(([key, v]) => (
                <option key={key} value={key}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}
        {rod && numberField('length', '杆长 (m)', j?.length ?? 1)}
      </div>
      <div className="space-endpoint">
        {objectChoice(s.bodies, '连接物体 A', a, 'a', (id) => {
          first(id)
          if (id === b) last('')
        })}
        <div
          onChange={(e) =>
            setOffset(readVector(new FormData((e.target as HTMLInputElement).form!), 'localA'))
          }
        >
          {vector('localA', 'A 端局部偏移', 'm', r?.localA)}
        </div>
        <small>A 端初始世界坐标 {coordinates(start)}</small>
        {!spring && kind === 'hinge' && vector('axisA', 'A 端局部铰轴', '', j?.axisA ?? zAxis)}
      </div>
      <div className="space-endpoint">
        {objectChoice(
          s.bodies.filter((v) => v.id !== a),
          '连接对象 B',
          b,
          'b',
          last,
          true,
        )}
        <div key={(b ? 'body' : 'fixed') + (rod ? 'rod' : 'short')}>
          {b
            ? vector('localB', 'B 端局部偏移', 'm', r?.localB)
            : vector('anchor', '固定点世界坐标', 'm', r?.anchor ?? end)}
        </div>
        {!spring &&
          kind === 'hinge' &&
          vector('axisB', b ? 'B 端局部铰轴' : '固定端世界铰轴', '', j?.axisB ?? zAxis)}
      </div>
      <p>
        局部偏移从各自的质心量起。
        {spring
          ? '两连接点之间按实际长度计算弹簧力。'
          : rod
            ? '两端的初始距离须等于杆长。'
            : '两端初始世界坐标必须重合。' +
              (kind === 'hinge' ? '铰轴在世界系中须同向。' : '球铰允许绕连接点自由转动。')}
      </p>
    </>
  )
}

export function setLink(s: Scene, i: number, d: FormData, tab: Kind) {
  const id = text(d, 'id')
  if (tab === 'ropes') {
    const points = Array.from({ length: Number(d.get('count')) }, (_, k) => {
      const body = text(d, 'object' + k),
        v = readVector(d, 'pos' + k + '.')
      const p: RopePoint = body ? { body, local: v } : { anchor: v }
      if (d.has('radius' + k)) {
        p.radius = Number(d.get('radius' + k))
        p.sense = Number(d.get('sense' + k)) as 1 | -1
        p.axis = readVector(d, 'wheel' + k + '.')
      }
      return p
    })
    const rope = {
      id,
      length: Number(d.get('length')),
      points,
      ...(d.has('ropeK') ? { k: Number(d.get('ropeK')) } : {}),
    }
    if (points.some((p) => p.radius !== undefined)) initialRopePath(s, rope)
    ;(s.ropes ??= [])[i] = rope
    return
  }
  const a = text(d, 'a'),
    b = text(d, 'b')
  const ends = {
    id,
    a,
    localA: readVector(d, 'localA'),
    ...(b ? { b, localB: readVector(d, 'localB') } : { anchor: readVector(d, 'anchor') }),
  }
  if (tab === 'springs') {
    ;(s.springs ??= [])[i] = { ...ends, k: Number(d.get('k')), rest: Number(d.get('rest')) }
    return
  }
  const kind = text(d, 'kind') as Joint3['kind']
  const j: Joint3 = { ...ends, kind }
  if (kind === 'rod') j.length = Number(d.get('length'))
  if (kind === 'hinge') {
    for (const key of ['axisA', 'axisB'] as const) {
      const axis = readVector(d, key),
        n = Math.hypot(...axis)
      if (!n) throw Error('铰轴必须为非零向量。')
      j[key] = axis.map((x) => x / n) as XYZ
    }
  }
  ;(s.joints ??= [])[i] = j
}
