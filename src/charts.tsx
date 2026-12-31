import { useId, useMemo } from 'react'
import { fmt, nearest } from './core/solve'
import type { Metric, Solution } from './core/types'
export function Graph({
  result,
  metric,
  index,
  mini,
  seek,
}: {
  result: Solution
  metric: Metric
  index: number
  mini?: boolean
  seek?: (i: number) => void
}) {
  const id = useId(),
    frames = result.frames
  const { x, y, lines, points, labels } = useMemo(() => {
    const h = mini ? 36 : 148,
      w = mini ? 84 : 302
    const ox = mini ? 4 : 62,
      oy = mini ? 4 : 12
    const values = frames.map((f) => f.values[metric.key]),
      end = frames.at(-1)!.t
    let min = Math.min(0, ...values),
      max = Math.max(0, ...values)
    if (min === max) {
      min -= 1
      max += 1
    } else if (mini) {
      min -= (max - min) * 0.1
      max += (max - min) * 0.22
    }
    const X = (t: number) => ox + (t / end) * w,
      Y = (val: number) => oy + h - ((val - min) / (max - min)) * h
    const x = frames.map((f) => X(f.t)),
      y = values.map(Y)
    const points = x.map((v, i) => v + ',' + y[i]).join(' ')
    const ticks = [0, 0.25, 0.5, 0.75, 1]
    const lines = ticks.map((f) => ({ y: oy + f * h, value: fmt(max - (max - min) * f, 2) }))
    const labels = ticks.map((f) => ({ x: ox + f * w, value: fmt(end * f, 2) }))
    return { x, y, lines, ticks, points, labels }
  }, [frames, metric.key, mini])
  return (
    <>
      {!mini && (
        <div className="graph-header">
          <b>
            {metric.label} · {metric.symbol} / {metric.unit}
          </b>
          <span>t = {fmt(frames[index].t)} s</span>
        </div>
      )}
      <svg
        viewBox={mini ? '0 0 92 44' : '0 0 380 196'}
        className={mini ? 'spark' : 'graph'}
        role="img"
        aria-label={metric.label + '随时间变化图'}
        onPointerDown={(e) => {
          if (seek) {
            const b = e.currentTarget.getBoundingClientRect()
            seek(nearest(frames, (frames.at(-1)!.t * (((e.clientX - b.left) / b.width) * 380 - 62)) / 302))
          }
        }}
      >
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity=".19" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {!mini && (
          <g fill="#79889e" fontSize={11}>
            {lines.map(({ y, value }, i) => (
              <g key={i}>
                <text textAnchor="end" x="54" y={y + 4}>
                  {value}
                </text>
                <line x1="62" x2="364" y1={y} y2={y} stroke="#e0e8f4" />
              </g>
            ))}
            {labels.map(({ x, value }, i) => (
              <g key={i}>
                <text textAnchor="middle" x={x} y="179">
                  {value}
                </text>
                <line x1={x} x2={x} y1="12" y2="160" stroke="#e0e8f4" />
              </g>
            ))}
            <text x="340" y="194">
              t / s
            </text>
            <line x1={x[index]} x2={x[index]} y1="12" y2="160" stroke="currentColor" strokeDasharray="3 3" />
          </g>
        )}
        <polygon points={points + (mini ? ' 88,43 4,43' : ' 364,160 62,160')} fill={'url(#' + id + ')'} />
        <polyline
          points={points}
          fill="none"
          stroke="currentColor"
          strokeWidth={mini ? 2.3 : 2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle
          cx={x[index]}
          cy={y[index]}
          r={mini ? 3.9 : 4.6}
          fill="currentColor"
          stroke="white"
          strokeWidth="1.5"
        />
      </svg>
    </>
  )
}
