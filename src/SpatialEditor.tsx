import { useState, type FormEvent } from 'react'
import {
  Box,
  Check,
  ChevronRight,
  CircleDot,
  Cuboid,
  Cylinder,
  Diamond,
  GitBranch,
  Route,
  Waves,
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
import { vector, numberField, text, readVector, idField } from './SpatialFields'
import { MeshEditor, meshData } from './SpatialMeshEditor'
import { LinkForm, setLink, jointTypes } from './SpatialLinks'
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

const solidNames = { sphere: '实心球', box: '长方体', cylinder: '圆柱体', polyhedron: '凸多面体' }
const surfaceNames = {
  plane: '平面',
  sphere: '球面',
  cylinder: '圆柱面',
  paraboloid: '旋转抛物面',
  torus: '环面',
  mesh: '三角网格',
}
const panels = [
  ['bodies', '物体', Box],
  ['surfaces', '曲面', Layers3],
  ['pairs', '接触对', Link2],
  ['springs', '弹簧', Waves],
  ['ropes', '绳路', Route],
  ['joints', '关节', GitBranch],
  ['actuations', '定时作用', Timer],
  ['settings', '观察设置', SlidersHorizontal],
] as const
type Tab = (typeof panels)[number][0]
type Props = { json: string; update: (data: string) => void; onEditing: (active: boolean) => void }
function references(s: Scene, from?: string, to?: string) {
  if (!from || to === from) return
  function change(id: string) {
    if (id !== from) return id
    if (!to) throw Error(from + ' 正在使用，请先解除相关网格、接触对、定时作用、弹簧、关节或绳路的引用。')
    return to
  }
  for (const p of s.pairs ?? []) {
    p.a = change(p.a)
    p.b = change(p.b)
  }
  for (const a of s.actuations ?? []) a.body = change(a.body)
  for (const v of s.surfaces ?? []) if (v.body) v.body = change(v.body)
  for (const r of s.ropes ?? []) for (const p of r.points) if (p.body) p.body = change(p.body)
  for (const k of [...(s.springs ?? []), ...(s.joints ?? [])]) {
    k.a = change(k.a)
    if (k.b) k.b = change(k.b)
  }
}

function BodyForm({ s, index }: { s: Scene; index: number }) {
  const b = s.bodies[index]
  const [shape, choose] = useState(b?.solid ?? 'sphere')
  const [measured, setMeasured] = useState(Boolean(b?.principal && b.solid !== 'polyhedron'))
  const meshes = b ? s.surfaces?.filter((v) => v.body === b.id).map((v) => v.id) : undefined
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
        {(shape === 'sphere' || shape === 'cylinder') && numberField('radius', '半径 (m)', b?.radius ?? 0.25)}
        {shape === 'cylinder' && numberField('height', '轴向高度 (m)', b?.height ?? 0.5)}
      </div>
      {shape === 'box' && vector('size', '完整边长 · 局部轴', 'm', b?.size ?? [0.5, 0.5, 0.5])}
      {shape === 'polyhedron' && <MeshEditor record={b} convex />}
      {shape === 'cylinder' && (
        <p>圆柱轴沿局部 Y。绕 X 轴转 90° 即可侧放，平面接触自动计算两端轮缘。平端着地请用 JSON 指定探针。</p>
      )}
      {b?.probes && <p>原有探针将保留。改变形状前请在 JSON 中核对并更新探针坐标。</p>}
      {!!meshes?.length && (
        <p>
          搭载网格 {meshes.join('、')}
          。默认网格不计质量。若其质量不可忽略，请输入整个组合体的总质量、质心位置和实测主惯量。
        </p>
      )}
      {shape !== 'polyhedron' && (
        <div className="space-action">
          <label>
            <input type="checkbox" checked={measured} onChange={(e) => setMeasured(e.target.checked)} />
            指定实测主惯量
          </label>
          {measured && (
            <>
              {vector('principal', '质心主惯量', 'kg·m²', b?.principal)}
              <p>沿局部主轴给出绕质心的三个正惯量。取消勾选后按均匀密度和当前尺寸重新计算。</p>
            </>
          )}
        </div>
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
  if (old?.probes && old.solid !== solid) throw Error('此物体有接触探针，请先用 JSON 检查形状和局部坐标。')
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
  delete b.vertices
  delete b.triangles
  if (d.has('principal0')) b.principal = readVector(d, 'principal')
  else delete b.principal
  if (solid === 'box') b.size = readVector(d, 'size')
  else if (solid === 'polyhedron') {
    Object.assign(b, meshData(d))
  } else b.radius = Number(d.get('radius'))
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
  const [carrier, attach] = useState(v?.body ?? '')
  const [thickness, setThickness] = useState(String(v?.thickness ?? ''))
  const names = {
    plane: '面内一点',
    sphere: '球面中心',
    cylinder: '轴上一点',
    paraboloid: '顶点位置',
    torus: '环面中心',
    mesh: carrier ? '相对载体质心的局部原点' : '网格原点',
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
          kind !== 'mesh' &&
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
        {kind === 'mesh' && (
          <label>
            网格载体
            <select name="carrier" value={carrier} onChange={(e) => attach(e.target.value)}>
              <option value="">固定在世界中</option>
              {s.bodies.map((b) => (
                <option value={b.id} key={b.id}>
                  跟随 {b.id}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'mesh' && (
          <label>
            网格板厚 (m)
            <input
              name="thickness"
              type="number"
              step="any"
              value={thickness}
              onChange={(e) => setThickness(e.target.value)}
              placeholder="留空为零厚度"
            />
          </label>
        )}
      </div>
      {kind === 'mesh' && carrier && (
        <p>
          网格随 {carrier}{' '}
          一起运动和转动。原点偏移和顶点都沿载体局部轴量取。默认网格不计质量。若网格有显著质量，请在「物体」中输入整个组合体的总质量、质心与实测主惯量。载体不能与自身的网格配对。
        </p>
      )}
      {kind === 'mesh' && carrier !== (v?.body ?? '') && (
        <p>切换载体时保留原点和顶点的数值，请按新坐标系核对位置。</p>
      )}
      {kind === 'mesh' && (
        <p>
          可为两张网格分别设置板厚，范围 0.00001 至 100
          m。每片沿法向向两侧各扩展一半，留空表示双面薄片。固定网格也适用。
        </p>
      )}
      {kind === 'mesh' && <MeshEditor record={v} />}
      {vector('origin', names[kind], 'm', v?.origin)}
      {kind !== 'sphere' &&
        kind !== 'mesh' &&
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
        {kind === 'mesh'
          ? carrier && thickness
            ? '两网格互撞时，在「接触物体」中选这张厚板，再选另一张固定网格或不同载体的网格。'
            : '球、长方体和凸多面体可直接与三角网格接触。'
          : kind === 'plane'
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
  if (kind === 'mesh') {
    Object.assign(v, meshData(d))
    const carrier = text(d, 'carrier')
    if (carrier) {
      if (s.pairs?.some((p) => p.a === carrier && p.b === v.id))
        throw Error('载体不能与自身网格接触，请先移除这对接触或更换载体。')
      v.body = carrier
    }
    if (text(d, 'thickness')) {
      const t = Number(d.get('thickness'))
      if (!(t >= 1e-5 && t <= 100)) throw Error('网格板厚需在 0.00001 至 100 m 之间。零厚度请留空。')
      v.thickness = t
    }
  } else if (kind !== 'plane') v.radius = Number(d.get('radius'))
  if (kind === 'torus') {
    v.majorRadius = Number(d.get('majorRadius'))
    if (!(v.majorRadius > v.radius! && v.radius! > 0))
      throw Error('环面的大圆半径须大于小管半径，且两者均须为正数。')
  }
  if (kind !== 'sphere' && kind !== 'mesh') {
    const a = readVector(d, 'axis'),
      length = Math.hypot(...a)
    if (!length) throw Error('请给出非零的方向向量。')
    v.axis = a.map((x) => x / length) as XYZ
  }
  if (d.has('boundary')) v.inside = d.get('boundary') === 'in'
  ;(s.surfaces ??= [])[i] = v
  for (const p of s.pairs ?? []) {
    if (p.a !== v.id && p.b !== v.id) continue
    if (p.a === v.id && (!v.body || v.thickness === undefined))
      throw Error('这张网格已作为碰撞的第一方，请保留载体和板厚，或先移除接触对。')
    if (!partners(s, p.a).some((q) => q.id === p.b))
      throw Error('网格碰撞的第二方应为另一张网格，两张网格不能属于同一载体。')
  }
}

function plates(s: Scene) {
  return (s.surfaces ?? []).filter((v) => v.kind === 'mesh' && v.body && v.thickness !== undefined)
}
function partners(s: Scene, a: string) {
  const plate = plates(s).find((v) => v.id === a)
  const surfaces = s.surfaces ?? []
  if (plate) return surfaces.filter((v) => v.kind === 'mesh' && v.body !== plate.body)
  return [...surfaces.filter((v) => v.body !== a), ...s.bodies.filter((b) => b.id !== a)]
}
function PairForm({ s, index }: { s: Scene; index: number }) {
  const p = s.pairs?.[index]
  const [a, first] = useState(p?.a ?? s.bodies[0].id)
  const [choice, select] = useState<'rigid' | 'linear' | 'hertz'>(p?.material?.law ?? 'rigid')
  const sheets = plates(s)
  const plate = sheets.find((v) => v.id === a)
  const law = plate ? 'rigid' : choice
  const options = partners(s, a)
  return (
    <>
      <div className="space-fields">
        <label>
          接触物体
          <select name="a" value={a} onChange={(e) => first(e.target.value)}>
            {s.bodies.map((b) => (
              <option key={b.id}>{b.id}</option>
            ))}
            {sheets.map((v) => (
              <option value={v.id} key={v.id}>
                {v.id} · 板厚 {v.thickness} m
              </option>
            ))}
          </select>
        </label>
        <label>
          接触对象
          <select name="b" key={a} defaultValue={p?.b} required>
            {!options.length && <option value="">请先添加另一张网格</option>}
            {options.map((b) => (
              <option key={b.id} value={b.id}>
                {b.id} · {'solid' in b ? '物体' : 'body' in b && b.body ? '跟随 ' + b.body : '曲面'}
              </option>
            ))}
          </select>
        </label>
      </div>
      {plate && (
        <p>
          {plate.id} 的接触力和力矩传给 {plate.body}
          。第二方须为固定或跟随其他物体的网格，两张网格的厚度可以不同。网格之间仅支持刚性碰撞。
        </p>
      )}
      <label>
        法向接触模型
        <select
          name="law"
          value={law}
          disabled={!!plate}
          onChange={(e) => select(e.target.value as typeof law)}
        >
          <option value="rigid">刚性碰撞</option>
          <option value="linear">材料压缩 · 线性</option>
          <option value="hertz">材料压缩 · 赫兹</option>
        </select>
      </label>
      <div className="space-fields">
        {numberField('mu', '动摩擦因数', p?.mu ?? 0.2)}
        {law === 'rigid' ? (
          <>
            {numberField('muStatic', '静摩擦因数', p?.muStatic, true)}
            {numberField('restitution', '恢复系数', p?.restitution ?? 0)}
            {numberField('rollingResistance', '滚阻力臂 (m)', p?.rollingResistance ?? 0)}
          </>
        ) : (
          <>
            {numberField(
              'stiffness',
              law === 'linear' ? '刚度 (N/m)' : '刚度 (N/m¹·⁵)',
              p?.material?.stiffness ?? 10000,
            )}
            {numberField('damping', '阻尼系数 (s/m)', p?.material?.damping ?? 0.2)}
            {numberField('maxCompression', '允许压缩上限 (m)', p?.material?.maxCompression ?? 0.05)}
          </>
        )}
      </div>
      {law === 'rigid' ? (
        <p>
          静摩擦因数不得小于动摩擦因数。恢复系数范围为 0 到 1。滚阻力矩大小按支持力乘力臂计算，1 mm 填 0.001。
        </p>
      ) : (
        <p>
          至少一方为球或球端。法向力为 kδ{law === 'linear' ? '' : '¹·⁵'}(1 +
          cδ̇)，负值取零。材料模型只算切向滑动摩擦，恢复系数和滚阻置零，超过压缩上限会停止计算。
        </p>
      )}
      {!plate && (
        <p>
          实心球可与刚体、固定曲面或随动网格接触。长方体和凸多面体可相互接触，也能直接放在平面和网格上。侧放圆柱对平面使用两端轮缘最低点，平端着地请在
          JSON 中配置局部探针。
        </p>
      )}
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
  const law = text(d, 'law')
  if (!partners(s, p.a).some((v) => v.id === p.b))
    throw Error('请核对接触双方。网格之间需要一张有板厚的随动网格和另一张网格。')
  if (plates(s).some((v) => v.id === p.a) && law && law !== 'rigid') throw Error('网格之间不支持材料压缩。')
  if (law === 'hertz' || law === 'linear')
    p.material = {
      law,
      stiffness: Number(d.get('stiffness')),
      damping: Number(d.get('damping')),
      maxCompression: Number(d.get('maxCompression')),
    }
  else if (Number(d.get('rollingResistance'))) p.rollingResistance = Number(d.get('rollingResistance'))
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
    if (p.material) choices.set('compression' + (i + 1), p.a + ' / ' + p.b + ' · 压缩量')
    if (p.rollingResistance !== undefined)
      choices.set('rollingM' + (i + 1), p.a + ' / ' + p.b + ' · 滚阻力矩')
  })
  s.ropes?.forEach((r, i) => {
    choices.set('tension' + (i + 1), r.id + ' · 绳张力')
    choices.set('path' + (i + 1), r.id + ' · 绳路长度')
    if (r.points.some((p) => p.radius)) choices.set('wrap' + (i + 1), r.id + ' · 总包角')
    if (r.k) {
      choices.set('stretch' + (i + 1), r.id + ' · 绳伸长量')
      choices.set('ropeU' + (i + 1), r.id + ' · 绳弹性势能')
    }
    choices.set('slack' + (i + 1), r.id + ' · 松弛量')
    choices.set('ropeJ' + (i + 1), r.id + ' · 最近张力冲量')
  })
  if (s.ropes?.length) {
    choices.set('at.tight1', '首次绷紧时刻')
    choices.set('at.loose1', '首次卸载时刻')
  }
  s.springs?.forEach((k, i) => {
    choices.set('T' + (i + 1), k.id + ' · 弹力')
    choices.set('e' + (i + 1), k.id + ' · 形变量')
  })
  s.joints?.forEach((r, i) => {
    choices.set('jointF' + (i + 1), r.id + ' · 约束力')
    if (r.kind === 'hinge') choices.set('jointM' + (i + 1), r.id + ' · 约束力矩')
  })
  if (s.pairs?.some((p) => p.material)) {
    choices.set('Uc', '材料势能')
    choices.set('Qd', '材料耗散')
    choices.set('at.compress1', '首次开始压缩时刻')
    choices.set('at.peak1', '首次压缩峰值时刻')
    choices.set('at.recover1', '首次材料分离时刻')
    if (s.pairs?.filter((p) => p.material).length === 1)
      choices.set('after.peak1.compression' + (s.pairs.findIndex((p) => p.material) + 1), '首次压缩峰值')
  }
  if (s.pairs?.some((p) => p.rollingResistance !== undefined)) {
    choices.set('Qr', '滚阻耗散')
    choices.set('at.stop1', '首次停止滚动时刻')
  }
  if (s.pairs?.length) {
    choices.set('at.roll1', '首次纯滚动时刻')
    if (s.pairs?.some((p) => !p.material)) choices.set('at.impact1', '首次刚性碰撞时刻')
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
  if (['bodies', 'pairs', 'ropes', 'joints', 'springs'].includes(tab) && s.targets?.length)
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
      else if (tab === 'springs' || tab === 'joints' || tab === 'ropes') setLink(scene, index!, d, tab)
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
      icon: { sphere: CircleDot, box: Cuboid, cylinder: Cylinder, polyhedron: Diamond }[b.solid!],
    })),
    surfaces: (s.surfaces ?? []).map((v) => ({
      id: v.id,
      label:
        surfaceNames[v.kind] +
        (v.triangles ? ' · ' + v.triangles.length + ' 面' : '') +
        (v.thickness ? ' · 板厚 ' + v.thickness + ' m' : ''),
      detail:
        (v.body ? '跟随 ' + v.body + ' · 局部原点 (' : '参考点 (') +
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
      detail:
        'μ = ' +
        p.mu +
        (p.material
          ? ' · ' +
            (p.material.law === 'linear' ? '线性' : '赫兹') +
            '压缩 · k = ' +
            p.material.stiffness +
            ' · c = ' +
            p.material.damping +
            ' s/m'
          : '　μₛ = ' +
            (p.muStatic ?? p.mu) +
            '　e = ' +
            p.restitution +
            (p.rollingResistance ? ' · 滚阻力臂 ' + p.rollingResistance + ' m' : '')),
      icon: Link2,
    })),
    ropes: (s.ropes ?? []).map((r) => ({
      id: r.id,
      label: (r.k ? '弹性绳原长 ' : '绳长 ') + r.length + ' m' + (r.k ? ' · ' + r.k + ' N/m' : ''),
      detail: r.points
        .map((p) => (p.body ?? '固定点') + (p.radius ? ' 轮半径 ' + p.radius + ' m' : ''))
        .join(' → '),
      icon: Route,
    })),
    joints: (s.joints ?? []).map((j) => ({
      id: j.id,
      label: jointTypes[j.kind] + (j.length ? ' · ' + j.length + ' m' : ''),
      detail: j.a + ' / ' + (j.b ?? '固定点'),
      icon: GitBranch,
    })),
    springs: (s.springs ?? []).map((k) => ({
      id: k.id,
      label: k.a + ' / ' + (k.b ?? '固定点'),
      detail: '劲度 ' + k.k + ' N/m · 原长 ' + k.rest + ' m',
      icon: Waves,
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
  const noPair = tab === 'pairs' && !partners(s, s.bodies[0].id).length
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
            <p>请先添加固定曲面或第二个物体。载体不能与自身网格配对。有板厚的网格需要另一张网格。</p>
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
          {tab === 'ropes' && <p>在同一根绳上依次设置 2 至 24 个固定点或随物体运动的连接点。</p>}
          {tab === 'joints' && <p>球铰、铰链和定长连杆可连接两个物体，也可将一端固定在空间中。</p>}
          {tab === 'springs' && <p>将弹簧连到另一个物体或固定点，设置原长与劲度系数。</p>}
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
          ) : tab === 'actuations' ? (
            <ActionForm s={s} index={index} />
          ) : (
            <LinkForm tab={tab} s={s} index={index} />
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
