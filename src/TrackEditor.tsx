import { useState } from 'react'
import { Plus, Route, Trash2 } from 'lucide-react'
import { pointAt } from './core/track'
import type { Body, Scene, Segment } from './core/types'
import { validate } from './core/validate'
import './track.css'

function Preview({ b }: { b: Body }) {
  let s = 0
  const path = [pointAt(b, 0)]
  const marks = [path[0]]
  for (const t of b.track ?? []) {
    const count = Math.max(1, Math.ceil(Math.abs(t.bend ?? 0) / 4))
    for (let i = 1; i <= count; i++) path.push(pointAt(b, s + (t.length * i) / count))
    marks.push(path.at(-1)!)
    s += t.length
  }
  const x = path.map((p) => p.x),
    y = path.map((p) => p.y)
  const x0 = Math.min(...x),
    y0 = Math.min(...y),
    dx = Math.max(...x) - x0,
    dy = Math.max(...y) - y0
  const scale = Math.min(430 / (dx || 0.00001), 104 / (dy || 0.00001))
  const X = (v: number) => 240 + scale * (v - x0 - dx / 2),
    Y = (v: number) => 64 - scale * (v - y0 - dy / 2)
  return (
    <svg viewBox="0 0 480 128" role="img" aria-label="质心轨迹预览" className="track-preview">
      <polyline
        fill="none"
        stroke="#2461ed"
        strokeWidth="3"
        points={path.map((p) => X(p.x) + ',' + Y(p.y)).join(' ')}
      />
      {marks.map((p, i) => (
        <circle
          key={i}
          r={i === 0 ? 5 : 4}
          cx={X(p.x)}
          cy={Y(p.y)}
          stroke="white"
          strokeWidth="1.5"
          fill={i === 0 ? '#00a780' : i === marks.length - 1 ? '#e58c26' : '#2461ed'}
        />
      ))}
    </svg>
  )
}
export function TrackEditor({ json, update }: { json: string; update: (text: string) => void }) {
  const [id, select] = useState('')
  const [curve, setCurve] = useState('arc')
  const [length, size] = useState('2')
  const [bend, turn] = useState('60')
  const [message, note] = useState('')
  let scene: Scene
  try {
    scene = validate(JSON.parse(json))
  } catch {
    return null
  }
  if (scene.domain !== 'mechanism') return null
  const list = scene.bodies.filter((b) => b.motion === 'path')
  if (!list.length) return null
  const b = list.find((p) => p.id === id) ?? list[0]
  const track = b.track ?? []
  function write(change: Partial<Body>) {
    try {
      const data = { ...scene, bodies: scene.bodies.map((p) => (p === b ? { ...p, ...change } : p)) }
      const next = JSON.stringify(data, null, 2)
      validate(JSON.parse(next))
      update(next)
      note('')
    } catch (e) {
      note(e instanceof Error ? e.message : '无法更改轨道。')
    }
  }
  function append() {
    if (!length.trim() || (curve !== 'line' && !bend.trim())) return note('请填入弧长与转向角。')
    const segment: Segment = {
      length: +length,
      ...(curve !== 'line' ? { bend: +bend } : {}),
      ...(curve === 'smooth' ? { smooth: true } : {}),
    }
    write({ track: [...track, segment] })
  }
  return (
    <details className="event-editor">
      <summary>
        <Route size={16} />
        拼接轨道<span>{track.length} 段</span>
      </summary>
      <div className="event-fields">
        <label>
          轨道物体
          <select
            value={b.id}
            onChange={(e) => {
              select(e.target.value)
              note('')
            }}
          >
            {list.map((p) => (
              <option key={p.id}>{p.id}</option>
            ))}
          </select>
        </label>
        <label>
          支撑方式
          <select
            value={b.support ?? (b.rolling ? 'left' : 'guide')}
            onChange={(e) => write({ support: e.target.value as Body['support'] })}
          >
            <option value="guide">双向约束</option>
            <option value="left">左法向支撑</option>
            <option value="right">右法向支撑</option>
          </select>
        </label>
        <label>
          轨道末端
          <select
            disabled={!track.length}
            value={b.exit ?? 'straight'}
            onChange={(e) => write({ exit: e.target.value as Body['exit'] })}
          >
            <option value="straight">切线延长</option>
            <option value="fly">沿切线飞出</option>
            <option value="repeat">闭合循环</option>
          </select>
        </label>
      </div>
      {!!track.length && <Preview b={b} />}
      {track.map((seg, i) => (
        <div key={i} className="rule-line">
          <b>{i + 1}</b>
          <span>
            {seg.smooth ? '缓和曲线' : seg.bend ? '圆弧' : '直线'} · {Number(seg.length.toPrecision(5))} m ·{' '}
            {seg.bend ?? 0}°
          </span>
          <button
            title={'删除第 ' + (i + 1) + ' 段'}
            onClick={() =>
              write(
                track.length === 1
                  ? { track: undefined, exit: undefined }
                  : { track: track.filter((_, j) => i !== j) },
              )
            }
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <div className="event-fields">
        <label>
          新增轨道类型
          <select value={curve} onChange={(e) => setCurve(e.target.value)}>
            <option value="line">直线</option>
            <option value="arc">圆弧</option>
            <option value="smooth">缓和曲线</option>
          </select>
        </label>
        <label>
          质心弧长 (m)
          <input type="number" step="any" value={length} onChange={(e) => size(e.target.value)} />
        </label>
        {curve !== 'line' && (
          <label>
            转向角 (°)
            <input type="number" step="any" value={bend} onChange={(e) => turn(e.target.value)} />
          </label>
        )}
        <button className="outline" onClick={append}>
          <Plus size={14} />
          添加轨道段
        </button>
      </div>
      {message && (
        <p role="alert" className="error">
          {message}
        </p>
      )}
      <p>
        从绿色起点按初始切线方向前进，逆时针转为正。缓和曲线两端曲率为零。修改闭合轨道时先切换为切线延长。
      </p>
    </details>
  )
}
