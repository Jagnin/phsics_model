import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { OrbitDiagram } from './core/exam/types'
import './orbit.css'

type Point = [number, number]
type Path = OrbitDiagram['paths'][number]
const colors = ['#2358d8', '#087962', '#9a45b2', '#b54d13']
const guideColors = ['#57728f', '#9d6720', '#337c8e', '#835b98']
const finite = ([x, y]: Point) => Number.isFinite(x) && Number.isFinite(y)
const format = (v: number) => String(Number(v.toPrecision(5)))

// Arc length along the sampled polyline. Repeated points add no spurious step.
function measure(path: Path) {
  const { points } = path
  const offsets = [0]
  for (let i = 1; i < points.length; i++) {
    offsets.push(
      offsets[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]),
    )
  }
  const length = offsets.at(-1)!
  const marks = new Map<number, { s: number; label: string; point: Point }>()
  for (const { index, label } of path.stops) {
    const s = offsets[index]
    if (s === undefined || !label) continue
    const earlier = marks.get(s)?.label
    marks.set(s, {
      s,
      label: earlier && earlier !== label ? earlier + '、' + label : label,
      point: points[index],
    })
  }
  if (!marks.has(0)) marks.set(0, { s: 0, label: '起点', point: points[0] })
  if (!marks.has(length)) marks.set(length, { s: length, label: '终点', point: points.at(-1)! })
  const stops = Array.from(marks.values()).sort((a, b) => a.s - b.s)
  function locate(s: number) {
    // At a corner show the outgoing direction, at the endpoint the incoming one.
    let end = s === length ? offsets.indexOf(length) : offsets.findIndex((v) => v > s)
    if (end <= 0) end = 1
    const [x, y] = points[end - 1],
      [u, v] = points[end]
    const t = (s - offsets[end - 1]) / (offsets[end] - offsets[end - 1])
    const point: Point = t === 1 ? points[end] : [x + (u - x) * t, y + (v - y) * t]
    return { point, angle: (Math.atan2(y - v, u - x) * 180) / Math.PI }
  }
  return { ...path, length, stops, locate }
}

function plane(lines: Point[][], width: number) {
  const height = Math.max(228, Math.min(340, Math.round(width * 0.61)))
  let left = 0,
    right = 0,
    bottom = 0,
    top = 0
  for (const line of lines)
    for (const [x, y] of line) {
      left = Math.min(left, x)
      right = Math.max(right, x)
      bottom = Math.min(bottom, y)
      top = Math.max(top, y)
    }
  const scale =
    right === left && top === bottom
      ? 1
      : Math.min((width - 64) / (right - left), (height - 64) / (top - bottom))
  const ox = (width - (left + right) * scale) / 2,
    oy = (height + (top + bottom) * scale) / 2
  const project = ([x, y]: Point): Point => [ox + x * scale, oy - y * scale]
  const draw = (points: Point[]) => points.map((p) => project(p).join(',')).join(' ')
  const raw = 32 / scale,
    base = 10 ** Math.floor(Math.log10(raw))
  const step = base * (raw / base < 1.6 ? 1 : raw / base < 3.5 ? 2 : raw / base < 7.5 ? 5 : 10)
  const gap = scale * step
  function grid(origin: number, size: number) {
    const start = Math.ceil(-origin / gap)
    return Array.from(
      { length: Math.floor((size - origin) / gap) - start + 1 },
      (_, i) => origin + (start + i) * gap,
    )
  }
  return { width, height, ox, oy, step, project, draw, xs: grid(ox, width), ys: grid(oy, height) }
}

export function OrbitView({ diagram }: { diagram: OrbitDiagram }) {
  const frame = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(520)
  const [state, setState] = useState({ diagram, index: 0, s: 0, overlay: false })
  const current = state.diagram === diagram ? state : { diagram, index: 0, s: 0, overlay: false }
  if (current !== state) setState(current)
  const { index, s, overlay } = current
  const { guides, paths } = useMemo(
    () => ({
      guides: diagram.guides.filter((g) => g.points.length > 0 && g.points.every(finite)),
      paths: diagram.paths
        .filter((p) => p.points.length > 1 && p.points.every(finite))
        .map(measure)
        .filter((p) => p.length > 0 && Number.isFinite(p.length)),
    }),
    [diagram],
  )
  const path = paths[index]
  useLayoutEffect(() => {
    const host = frame.current
    if (!host) return
    const resize = () => setWidth(Math.max(180, host.clientWidth))
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    return () => observer.disconnect()
  }, [paths])
  const view = useMemo(() => {
    const chart = plane(
      [...guides, ...paths].map((l) => l.points),
      width,
    )
    return {
      ...chart,
      guides: guides.map((g) => chart.draw(g.points)),
      paths: paths.map((p) => chart.draw(p.points)),
    }
  }, [guides, paths, width])
  if (!path) return null
  const { height, ox, oy, step, project } = view
  const { point, angle } = path.locate(s)
  const [cx, cy] = project(point)
  const progress = s / path.length
  const previous = path.stops.findLast((m) => m.s < s),
    next = path.stops.find((m) => m.s > s)
  const node = path.stops.find((m) => m.s === s)
  const phase = node?.label ?? previous?.label + ' → ' + next?.label
  const coordinate = point.map((v) => format(Math.abs(v) < step * 1e-9 ? 0 : v)).join(', ')
  const color = colors[index % colors.length]
  const move = (s: number) => setState({ ...current, s })
  return (
    <section className="orbit-view" aria-label="轨迹核对">
      <h3>
        <svg
          width="19"
          height="19"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <circle cx="4" cy="15" r="2.2" />
          <circle cx="16" cy="5" r="2.2" />
          <path d="M6.2 15H13a2.5 2.5 0 0 0 0-5H7a2.5 2.5 0 0 1 0-5h6.8" />
        </svg>
        轨迹核对
      </h3>
      <div className="ov-card">
        {paths.length > 1 ? (
          <div className="ov-picker" role="group" aria-label="候选路径">
            {paths.map((p, i) => (
              <button
                type="button"
                key={i}
                aria-pressed={index === i}
                onClick={() => setState({ ...current, index: i, s: 0 })}
              >
                <span style={{ backgroundColor: colors[i % colors.length] }} aria-hidden="true" />
                {p.label || '路径 ' + (i + 1)}
              </button>
            ))}
            <label>
              <input
                type="checkbox"
                checked={overlay}
                onChange={(e) => setState({ ...current, overlay: e.target.checked })}
              />
              叠加对比
            </label>
          </div>
        ) : (
          path.label && <div className="ov-name">{path.label}</div>
        )}
        <div ref={frame} className="ov-plot">
          <svg
            role="img"
            aria-label={path.label + '轨迹图，' + phase + '，当前位置 (' + coordinate + ')'}
            width="100%"
            viewBox={`0 0 ${width} ${height}`}
          >
            <g stroke="#e3ebf6" strokeWidth=".8">
              {view.xs.map((x) => (
                <line key={'x' + x} x1={x} x2={x} y1={0} y2={height} />
              ))}
              {view.ys.map((y) => (
                <line key={'y' + y} x1={0} x2={width} y1={y} y2={y} />
              ))}
            </g>
            <g stroke="#98abc5" strokeWidth="1.15" fill="none" strokeLinejoin="round">
              <path d={`M6 ${oy}H${width - 7}m-6 -3 6 3-6 3 M${ox} ${height - 6}V7m-3 6 3-6 3 6`} />
            </g>
            <g fill="#455f80" fontFamily="Georgia,serif" fontSize="14" fontStyle="italic">
              <text x={width - 17} y={oy - 7}>
                x
              </text>
              <text x={ox + 7} y={15}>
                y
              </text>
              <text x={ox - 17} y={oy + 17} fontSize="12">
                O
              </text>
            </g>
            <g fill="none" strokeLinejoin="round" strokeLinecap="round">
              {view.guides.map((line, i) =>
                guides[i].points.length === 1 ? (
                  <circle
                    key={i}
                    transform={'translate(' + line + ')'}
                    r={3}
                    fill={guideColors[i % guideColors.length]}
                  >
                    <title>{guides[i].label}</title>
                  </circle>
                ) : (
                  <polyline
                    key={i}
                    points={line}
                    stroke={guideColors[i % guideColors.length]}
                    strokeWidth="1.5"
                    strokeDasharray="6 4"
                  >
                    <title>{guides[i].label}</title>
                  </polyline>
                ),
              )}
              {overlay &&
                view.paths.map(
                  (line, i) =>
                    i !== index && (
                      <polyline
                        key={i}
                        points={line}
                        stroke={colors[i % colors.length]}
                        opacity=".65"
                        strokeWidth="2"
                      >
                        <title>{paths[i].label}</title>
                      </polyline>
                    ),
                )}
              <polyline points={view.paths[index]} stroke={color} strokeOpacity=".34" strokeWidth="2.8" />
              {progress > 0 && (
                <polyline
                  points={view.paths[index]}
                  stroke={color}
                  strokeWidth="2.8"
                  pathLength="1"
                  strokeDasharray={progress + ' 1'}
                />
              )}
            </g>
            {path.stops.map((m) => {
              const [x, y] = project(m.point)
              return (
                <circle key={m.s} cx={x} cy={y} r="4" fill="white" stroke={color} strokeWidth="1.8">
                  <title>{m.label}</title>
                </circle>
              )
            })}
            <g transform={`translate(${cx} ${cy}) rotate(${angle})`} fill={color}>
              <circle r="11" opacity=".16" />
              <path d="M3 -1.7H13V-6L23 0L13 6V1.7H3Z" stroke="white" strokeWidth="1.25" />
              <circle r="5.8" stroke="white" strokeWidth="2" />
            </g>
          </svg>
          <div className="ov-key">
            {guides.map(
              (g, i) =>
                g.label && (
                  <span key={i}>
                    <span style={{ borderColor: guideColors[i % guideColors.length] }} />
                    {g.label}
                  </span>
                ),
            )}
            <span>
              每格 {format(step)} {diagram.unit}
            </span>
          </div>
        </div>
        <div className="ov-data" role="status">
          <strong>
            {node ? '当前节点' : '当前区段'} · {phase}
          </strong>
          <span>
            (x, y) = ({coordinate}) {diagram.unit}
          </span>
        </div>
        <div className="ov-controls">
          <button type="button" disabled={!previous} onClick={() => previous && move(previous.s)}>
            上一步
          </button>
          <input
            type="range"
            aria-label="沿轨迹移动"
            min="0"
            max="1000"
            step="1"
            value={Math.round(progress * 1000)}
            aria-valuetext={phase + '，坐标 (' + coordinate + ')'}
            style={{ backgroundSize: progress * 100 + '% 5px' }}
            onChange={(e) => move((Number(e.target.value) / 1000) * path.length)}
          />
          <button type="button" disabled={!next} onClick={() => next && move(next.s)}>
            下一步
          </button>
        </div>
        <div className="ov-hint">沿几何轨迹依次查看节点，滑条表示路径进度，不代表时间。</div>
      </div>
    </section>
  )
}
