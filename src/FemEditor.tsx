import { useState } from 'react'
import type { Scene, XYZ } from './core/types'
import type { FemModel, FemMaterial } from './core/femTypes'
import { block } from './core/femExamples'
import { validate } from './core/validate'
import { femGeometry } from './scene/femView'
import { Vector3 } from 'three'
import './fem.css'

export function blankSpecimen(question: string): Scene {
  const { fem, endFaces } = block([0.1, 0.02, 0.02], [4, 1, 1], [{ id: '试材', young: 200e9, poisson: 0.3 }])
  fem.tractions = [{ faces: endFaces(0), traction: [100e6, 0, 0] }]
  return {
    domain: 'fem',
    title: '自建材料实验',
    question: question || '改变材料、尺寸和边界载荷，比较应力与位移。',
    duration: 2,
    bodies: [{ id: '试件' }],
    fem,
  }
}

function preview(m: FemModel) {
  const g = femGeometry(m, { frames: [], steps: [], checks: [], metrics: [] })
  const projected = g.base
    .map((p) => p.clone().sub(g.center))
    .map((p) => [p.x - 0.43 * p.z, -p.y + 0.21 * p.x + 0.4 * p.z])
  const scale = Math.min(
    ...[0, 1].map((k) => (k ? 36 : 73) / Math.max(1e-10, ...projected.map((q) => Math.abs(q[k])))),
  )
  const v = new Vector3(0.43, 0.4, 1)
  const polygons = g.faces
    .map((face) => {
      const points = face.ids
        .map((i) => projected[i].map((p, k) => (k ? 45 : 84) + scale * p).join(','))
        .join(' ')
      const depth = face.ids.reduce((s, id) => s + v.dot(g.base[id]), 0)
      return { points, depth }
    })
    .sort((a, b) => a.depth - b.depth)
  return (
    <svg viewBox="0 0 168 90" role="img" aria-label="初始四面体网格外表面">
      {polygons.map(({ points }, i) => (
        <polygon key={i} points={points} fill="#cbdefe" stroke="#4970a5" strokeWidth=".55" />
      ))}
    </svg>
  )
}

const read = (d: FormData, k: string) => String(d.get(k) ?? '').trim()
function field(name: string, label: string, v?: number, optional = false) {
  return (
    <label key={name}>
      {label}
      <input
        name={name}
        type="number"
        step="any"
        required={!optional}
        defaultValue={v}
        placeholder={optional ? '留空为弹性' : ''}
      />
    </label>
  )
}
function matFields(mat: FemMaterial, i: number) {
  return (
    <div key={mat.id}>
      <h4>{mat.id}</h4>
      <div className="fem-grid">
        {field('E' + i, '弹性模量 (GPa)', mat.young / 1e9)}
        {field('nu' + i, '泊松比', mat.poisson)}
        {field('yield' + i, '屈服应力 (MPa)', mat.yield === undefined ? undefined : mat.yield / 1e6, true)}
        {field('H' + i, '硬化模量 (GPa)', (mat.hardening ?? 0) / 1e9)}
      </div>
    </div>
  )
}
function triple(d: FormData, key: string, unit = 1): XYZ {
  return [0, 1, 2].map((i) => Number(d.get(key + i)) * unit) as XYZ
}
function vector(key: string, label: string, v: XYZ, unit = 1) {
  return (
    <div key={key} className="fem-grid">
      {v.map((n, k) => field(key + k, label + ' ' + 'XYZ'[k], n / unit))}
    </div>
  )
}
function changed(source: Scene, d: FormData, rebuild: boolean): Scene {
  const s = structuredClone(source),
    original = s.fem!
  const materials = (rebuild ? [original.materials[0]] : original.materials).map((m, i) => {
    const next: FemMaterial = {
      id: m.id,
      young: Number(d.get('E' + i)) * 1e9,
      poisson: Number(d.get('nu' + i)),
    }
    if (read(d, 'yield' + i)) next.yield = Number(d.get('yield' + i)) * 1e6
    if (Number(d.get('H' + i))) next.hardening = Number(d.get('H' + i)) * 1e9
    return next
  })
  let f = original
  if (rebuild) {
    const dims = triple(d, 'dim', 0.001),
      cells = triple(d, 'count')
    if (
      !dims.every((n) => Number.isFinite(n) && n > 0) ||
      !cells.every((n) => Number.isInteger(n) && n > 0) ||
      cells.reduce((a, b) => a * (b + 1), 1) > 128 ||
      cells.reduce((a, b) => a * b, 6) > 384
    )
      throw Error('请给正尺寸与正整数分段数。节点最多 128 个，四面体最多 384 个。')
    const { fem, at, endFaces } = block(dims, cells, materials)
    f = fem
    const axis = Number(d.get('axis'))
    if (read(d, 'boundary') === 'fixed') f.constraints = [{ nodes: at(axis), axes: 'xyz' }]
    const values = triple(d, 'val', 1e6)
    f.tractions = [{ faces: endFaces(axis), traction: values }]
  } else {
    f.materials = materials
    f.tractions?.forEach((t, i) => (t.traction = triple(d, 'pressure' + i + '.', 1e6)))
    f.loads?.forEach((p, i) => (p.force = triple(d, 'load' + i + '.')))
    f.constraints.forEach((p, i) => {
      if (p.displacement) p.displacement = triple(d, 'u' + i + '.', 0.001)
    })
  }
  f.steps = Number(d.get('steps'))
  f.history = read(d, 'history')
    .split(/\r?\n/)
    .map((row, i) => {
      const parts = row
        .trim()
        .split(/[，,\s]+/)
        .map(Number)
      if (parts.length !== 2 || !parts.every(Number.isFinite))
        throw Error('加载历程第 ' + (i + 1) + ' 行需要两个数字。')
      return { t: parts[0], factor: parts[1] }
    })
  s.duration = f.history.at(-1)!.t
  s.title = read(d, 'title')
  s.question = read(d, 'question')
  s.fem = f
  s.targets = read(d, 'targets')
    .split(/[，,\s]+/)
    .filter(Boolean)
  return validate(s)
}

type Props = {
  model: Scene | null
  update: (s: string) => void
  editing: boolean
  onEditing: (v: boolean) => void
}
export function FemEditor({ model: s, update, editing, onEditing }: Props) {
  const [error, fail] = useState('')
  const [rebuild, reset] = useState(false)

  if (!s) return <p className="explain">请使用下方 JSON 编辑器补充或修正模型。点确认可查看具体错误。</p>
  const m = s.fem!
  return (
    <div className="fem-edit">
      <header>
        <b>四面体试件 · {s.bodies[0].id}</b>
        {!editing && (
          <button
            className="outline"
            onClick={() => {
              reset(false)
              fail('')
              onEditing(true)
            }}
          >
            编辑试件与载荷
          </button>
        )}
      </header>
      <div className="fem-overview">
        {preview(m)}
        <p>
          {m.nodes.length} 节点 · {m.elements.length} 单元 · {m.materials.length} 种材料
          <br />
          加载历程 {m.history.length} 个时刻 · {s.duration} s
        </p>
      </div>
      {!editing && (
        <p>
          草稿使用上方初始网格。可在表单修改材料与加载过程或重新划分长方体。自定义节点、连接、约束与分区可直接编辑
          JSON。
        </p>
      )}
      {editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            try {
              const next = changed(s, new FormData(e.currentTarget), rebuild)
              update(JSON.stringify(next, null, 2))
              fail('')
              onEditing(false)
            } catch (err) {
              fail((err as Error).message)
            }
          }}
        >
          <div className="fem-grid">
            <label className="fem-wide">
              实验名称
              <input required name="title" defaultValue={s.title} />
            </label>
            <label className="fem-wide">
              题目描述
              <textarea required name="question" defaultValue={s.question} />
            </label>
            <label className="fem-wide">
              网格与边界
              <select value={rebuild ? 'new' : 'keep'} onChange={(e) => reset(e.target.value === 'new')}>
                <option value="keep">保留已有网格、材料分区与边界</option>
                <option value="new">重新划分长方体并重设边界</option>
              </select>
            </label>
          </div>
          {rebuild && (
            <>
              <p>
                重新划分将替换原始网格、约束与材料分区，使用第一种材料。尺寸以毫米计。每个小长方体划分为 6
                个四面体。
              </p>
              {vector('dim', '尺寸 (mm)', [100, 20, 20])}
              {vector('count', '分段数', [4, 1, 1])}
              <div className="fem-grid">
                <label className="fem-wide">
                  加载面
                  <select name="axis">
                    {['X', 'Y', 'Z'].map((v, i) => (
                      <option key={i} value={i}>
                        {v} 轴正端面
                      </option>
                    ))}
                  </select>
                </label>
                <label className="fem-wide">
                  支承方式
                  <select name="boundary">
                    <option value="sym">三个坐标零面各约束法向位移</option>
                    <option value="fixed">仅固定加载面的对面</option>
                  </select>
                </label>
              </div>
              {vector('val', '牵引 (MPa)', [100, 0, 0])}
            </>
          )}
          {!rebuild && (
            <>
              {m.tractions?.map((p, i) =>
                vector('pressure' + i + '.', '面牵引 ' + (i + 1) + ' (MPa)', p.traction, 1e6),
              )}
              {m.loads?.map((p, i) => vector('load' + i + '.', '节点力 ' + (i + 1) + ' (N)', p.force))}
              {m.constraints.map(
                (p, i) =>
                  p.displacement && vector('u' + i + '.', '位移 ' + (i + 1) + ' (mm)', p.displacement, 0.001),
              )}
            </>
          )}
          {(rebuild ? m.materials.slice(0, 1) : m.materials).map(matFields)}
          <h4>加载历程</h4>
          <p>
            每行填入秒数和加载系数。第一行为 0 0，后续时间递增。系数回到 0
            时，施加的力和指定位移都归零。位移约束仍保留，试件可能有残余应力和支座反力。
          </p>
          <div className="fem-grid">
            <label className="fem-wide">
              时间与系数
              <textarea
                name="history"
                required
                rows={4}
                defaultValue={m.history.map((h) => h.t + ' ' + h.factor).join('\n')}
              />
            </label>
            {field('steps', '增量步数', m.steps ?? 48)}
            <label key={String(rebuild)} className="fem-wide">
              所求读数（逗号分隔）
              <input
                name="targets"
                defaultValue={rebuild ? 'uMax, misesMax, plasticMax, energy' : s.targets?.join(', ')}
              />
            </label>
          </div>
          <p>ux.3 表示节点 3 的 x 位移，sxx.0 表示单元 0 的 x 正应力。仅在达到屈服的模型中请求 at.yield。</p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="fem-actions">
            <button type="submit" className="primary">
              保存试件
            </button>
            <button type="button" className="outline" onClick={() => onEditing(false)}>
              取消
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
