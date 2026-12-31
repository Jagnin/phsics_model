import { useId, useMemo, type PointerEvent } from 'react'
import { fmt, nearest } from './core/solve'
import type { Metric, Solution } from './core/types'
import { chartSegments, seriesName } from './scene/timeline'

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
  const { x, y, lines, curves, labels, marks, base } = useMemo(() => {
    const h = mini ? 36 : 148,
      w = mini ? 84 : 302
    const ox = mini ? 4 : 62,
      oy = mini ? 4 : 12
    const segments = chartSegments(result, metric.key)
    const end = frames.at(-1)!.t
    let min = 0,
      max = 0
    for (const segment of segments)
      for (const { value } of segment) {
        min = Math.min(value, min)
        max = Math.max(value, max)
      }
    if (min === max) {
      min -= 1
      max += 1
    } else if (mini) {
      const delta = max - min
      min -= delta * 0.1
      max += delta * 0.22
    }
    const X = (t: number) => ox + (t / end) * w,
      Y = (val: number) => oy + h - ((val - min) / (max - min)) * h
    const x = frames.map((f) => X(f.t))
    const y = frames.map((f) => (Number.isFinite(f.values[metric.key]) ? Y(f.values[metric.key]) : undefined))
    const curves = segments.map((segment) => ({
      points: segment.map(({ t, value }) => X(t) + ',' + Y(value)).join(' '),
      x1: X(segment[0].t),
      x2: X(segment.at(-1)!.t),
      y1: Y(segment[0].value),
      single: segment.length === 1,
    }))
    const ticks = [0, 0.25, 0.5, 0.75, 1]
    const tick = (v: number) =>
      frames[0].fem
        ? Math.abs(v) >= 1e5 || (v !== 0 && Math.abs(v) < 1e-3)
          ? v.toExponential(2).replace('e+', 'e')
          : Number(v.toPrecision(3)).toString()
        : fmt(v, 2)
    const lines = ticks.map((f) => ({ y: oy + f * h, value: tick(max - (max - min) * f) }))
    const labels = ticks.map((f) => ({ x: ox + f * w, value: fmt(end * f, 2) }))
    const marks =
      result.stages?.slice(1).map((stage) => ({ x: X(stage.start), label: stage.label, t: stage.start })) ??
      []
    return { x, y, lines, curves, labels, marks, base: oy + h }
  }, [result, frames, metric.key, mini])

  const scrub = (e: PointerEvent<SVGSVGElement>) => {
    if (!seek || mini) return
    const bounds = e.currentTarget.getBoundingClientRect()
    const share = Math.min(1, Math.max(0, (((e.clientX - bounds.left) / bounds.width) * 380 - 62) / 302))
    seek(nearest(frames, frames.at(-1)!.t * share))
  }
  const name = seriesName(metric, result)
  return (
    <>
      {!mini && (
        <div className="graph-header">
          <b>
            {name} · {metric.symbol} / {metric.unit}
          </b>
          <span>t = {fmt(frames[index].t)} s</span>
        </div>
      )}
      <svg
        viewBox={mini ? '0 0 92 44' : '0 0 380 196'}
        className={mini ? 'spark' : 'graph'}
        role="img"
        aria-label={name + '随时间变化图'}
        style={seek ? { touchAction: 'pan-y' } : undefined}
        onPointerDown={(e) => {
          if (!seek) return
          e.currentTarget.setPointerCapture?.(e.pointerId)
          scrub(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) scrub(e)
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
            {marks.map(({ x, label, t }, i) => (
              <g key={i}>
                <title>{label + ' · ' + fmt(t, 5) + ' s'}</title>
                <line x1={x} x2={x} y1="12" y2="160" stroke="#db8427" strokeDasharray="4 4" />
                <path d={`M${x} 11l-4 -4 4 -4 4 4Z`} fill="#db8427" />
              </g>
            ))}
            <line x1={x[index]} x2={x[index]} y1="12" y2="160" stroke="currentColor" strokeDasharray="3 3" />
          </g>
        )}
        {curves.map(({ points, x1, x2, y1, single }, i) =>
          single ? (
            <circle key={i} cx={x1} cy={y1} r={2.4} fill="currentColor" />
          ) : (
            <g key={i}>
              <polygon
                points={points + ' ' + x2 + ',' + base + ' ' + x1 + ',' + base}
                fill={'url(#' + id + ')'}
              />
              <polyline
                points={points}
                fill="none"
                stroke="currentColor"
                strokeWidth={mini ? 2.3 : 2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
          ),
        )}
        {y[index] !== undefined && (
          <circle
            cx={x[index]}
            cy={y[index]}
            r={mini ? 3.9 : 4.6}
            fill="currentColor"
            stroke="white"
            strokeWidth="1.5"
          />
        )}
      </svg>
    </>
  )
}
