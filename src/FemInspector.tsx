import { useState } from 'react'
import type { Frame } from './core/types'
import type { FemFrame, FemModel } from './core/femTypes'
import { channels, legend, sample, type Channel, type FemGeometry, type FemOptions } from './scene/femView'
import './fem.css'

export const compact = (n: number) => Number(n.toPrecision(5)).toString()
type Props = { g: FemGeometry; frame: FemFrame; options: FemOptions; update: (o: FemOptions) => void }
export function FieldLegend({ g, options: o, update }: Props) {
  const [label, unit] = channels[o.channel]
  const { lo, hi, colors } = legend(g, o.channel)
  return (
    <div className="fem-legend">
      <label>
        <select
          aria-label="单元场量"
          value={o.channel}
          onChange={(e) => update({ ...o, channel: e.target.value as Channel })}
        >
          {Object.entries(channels).map(([key, [name]]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <div title={label + ' · 全程统一色标'}>
        <span>{compact(lo)}</span>
        <i
          style={{
            background:
              hi === 0
                ? colors[o.channel === 'mises' || o.channel === 'plastic' ? 0 : 3]
                : 'linear-gradient(to right,' + colors.join(',') + ')',
          }}
        />
        <span>
          {compact(hi)} {unit}
        </span>
      </div>
    </div>
  )
}
export function FemInspector({ g, frame, options: o, update }: Props) {
  const selected =
    o.selected < 0
      ? frame.elements.reduce(
          (a, b, i) =>
            Math.abs(sample(b, o.channel)) > Math.abs(sample(frame.elements[a], o.channel)) ? i : a,
          0,
        )
      : o.selected
  const element = g.model.elements[selected]
  const cell = frame.elements[selected]
  const [label, unit] = channels[o.channel]
  const [node, setNode] = useState(0)
  return (
    <div className="fem-panel">
      <div className="fem-tools">
        <button
          aria-pressed={o.amplify}
          onClick={() => update({ ...o, amplify: !o.amplify })}
          title="只放大绘图中的位移，读数不变"
        >
          位移 ×{o.amplify ? g.auto : 1}
        </button>
        {(
          [
            ['wire', '网格'],
            ['reference', '原形'],
            ['vectors', '载荷与反力'],
          ] as const
        ).map(([key, name]) => (
          <button key={key} aria-pressed={o[key]} onClick={() => update({ ...o, [key]: !o[key] })}>
            {name}
          </button>
        ))}
      </div>
      <div className="fem-probe">
        <select
          aria-label="查看四面体单元"
          value={o.selected}
          onChange={(e) => update({ ...o, selected: Number(e.target.value) })}
        >
          <option value={-1}>绝对值最大 · #{selected}</option>
          {g.model.elements.map((m, i) => (
            <option value={i} key={i}>
              #{i} · {m.material}
            </option>
          ))}
        </select>
        <strong>
          {label} {compact(sample(cell, o.channel))} {unit}
        </strong>
      </div>
      <details>
        <summary>单元张量与节点读数</summary>
        <p>
          单元 #{selected} · {element.material} · 节点 {element.nodes.join('、')}
          。剪应变按张量分量显示，工程剪应变为对应值的两倍。
        </p>
        <table>
          <thead>
            <tr>
              <th>方向</th>
              <th>应力 / MPa</th>
              <th>应变 / %</th>
              <th>塑性应变 / %</th>
            </tr>
          </thead>
          <tbody>
            {['xx', 'yy', 'zz', 'xy', 'yz', 'zx'].map((d, i) => (
              <tr key={d}>
                <td>{d}</td>
                <td>{compact(cell.stress[i] / 1e6)}</td>
                <td>{compact(cell.strain[i] * 100)}</td>
                <td>{compact(cell.plasticStrain[i] * 100)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="fem-probe">
          <select aria-label="查看节点" value={node} onChange={(e) => setNode(+e.target.value)}>
            {g.base.map((_, i) => (
              <option value={i} key={i}>
                节点 {i}
              </option>
            ))}
          </select>
          <span>分量顺序 x, y, z</span>
        </div>
        <p>
          实际位移 {frame.displacements[node].map((v) => compact(v * 1000)).join('，')} mm
          <br />
          外力 {frame.forces[node].map(compact).join('，')} N<br />
          约束反力 {frame.reactions[node].map(compact).join('，')} N
        </p>
      </details>
    </div>
  )
}

export function FemLive({ frame, model }: { frame: Frame; model: FemModel }) {
  const v = frame.values
  const hasPlastic = frame.fem!.elements.some((e) => e.eqPlastic > 1e-12)
  return (
    <div className="phase-data fem-live">
      <strong>
        {model.nodes.length} 个节点 · {model.elements.length} 个单元 ·{' '}
        {hasPlastic ? '已产生塑性变形' : '弹性范围'}
      </strong>
      <div className="contact-live">
        <div>
          <b>加载系数 {compact(v.factor)}</b>
          <span>最大合位移 {compact(v.uMax * 1000)} mm</span>
        </div>
        <div>
          <b>等效应力峰值</b>
          <span>{compact(v.misesMax / 1e6)} MPa</span>
        </div>
        <div>
          <b>累积塑性应变峰值</b>
          <span>{compact(100 * v.plasticMax)} %</span>
        </div>
      </div>
      <div className="energy-strip">
        {(
          [
            ['energy', '弹性储能'],
            ['hardeningEnergy', '硬化储能'],
            ['plasticWork', '塑性耗散'],
          ] as const
        ).map(([key, name]) => (
          <span key={key}>
            {name}
            <b>{compact(v[key])} J</b>
          </span>
        ))}
      </div>
    </div>
  )
}
export function FemSummary({ model: m }: { model: FemModel }) {
  return (
    <>
      <p className="explain">
        准静态加载。时间用于指定加载顺序，不计惯性。单元内的应变与应力为常量。色标采用全程范围，位移倍率只用于显示。橙色箭头表示外力，绿色箭头表示约束反力。
      </p>
      {m.materials.map((mat) => (
        <div key={mat.id} className="object">
          <h4>
            {mat.id} · {mat.yield ? 'J₂ 弹塑性' : '线弹性'}
          </h4>
          <p className="explain">
            弹性模量 {compact(mat.young / 1e9)} GPa · 泊松比 {mat.poisson}
            {mat.yield && (
              <>
                <br />
                屈服应力 {compact(mat.yield / 1e6)} MPa · 硬化模量 {compact((mat.hardening ?? 0) / 1e9)} GPa
              </>
            )}
          </p>
        </div>
      ))}
      <div className="object">
        <h4>载荷与位移边界</h4>
        {m.constraints.map((b, i) => (
          <p className="explain" key={i}>
            {b.nodes.length} 个节点 · 约束 {b.axes}{' '}
            {b.displacement ? ' · 位移 (' + b.displacement.join(', ') + ') m' : ' · 固定'}
          </p>
        ))}
        {m.loads?.map((b, i) => (
          <p className="explain" key={i}>
            {b.nodes.length} 个节点 · 各施力 ({b.force.join(', ')}) N
          </p>
        ))}
        {m.tractions?.map((b, i) => (
          <p className="explain" key={i}>
            {b.faces.length} 个面 · 牵引 ({b.traction.map((n) => compact(n / 1e6)).join(', ')}) MPa
          </p>
        ))}
        <p className="explain">{m.history.map((h) => h.t + ' s × ' + h.factor).join(' → ')}</p>
      </div>
    </>
  )
}
