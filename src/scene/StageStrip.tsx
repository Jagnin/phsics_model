import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, ChevronLeft, ChevronDown, Diamond } from 'lucide-react'
import { fmt } from '../core/solve'
import { boundaryAt, type StageRange } from './timeline'

type Props = {
  ranges: StageRange[]
  index: number
  phase: number
  pick: (i: number) => void
}

export function StageStrip({ ranges, index, phase, pick }: Props) {
  const [pinned, pin] = useState(-1)
  const [open, expand] = useState(false)
  const previous = ranges[phase - 1],
    active = ranges[phase]
  const boundary = boundaryAt(ranges, index, pinned)
  const scroller = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const list = scroller.current
    const item = list?.children[phase] as HTMLButtonElement | undefined
    if (!list || !item) return
    const left = item.offsetLeft,
      right = left + item.offsetWidth
    if (left < list.scrollLeft || right > list.scrollLeft + list.clientWidth) {
      list.scrollLeft = left - (list.clientWidth - item.offsetWidth) / 2
    }
  }, [phase, ranges])
  if (!active || !boundary) return null
  const { stage, first } = boundary
  const atLeft = index === first - 1,
    atRight = index === first
  const jump = (after: boolean) => {
    pin(boundary.phase)
    pick(after ? first : first - 1)
  }
  const text = stage.detail || stage.label
  const seconds = (i: number, min = 3) => {
    const t = ranges[i].stage.start
    let digits = min
    while (
      digits < 9 &&
      [i - 1, i + 1].some((k) => ranges[k] && fmt(t, digits) === fmt(ranges[k].stage.start, digits))
    )
      digits++
    return t > 0 && t < 0.0001 ? fmt(t * 1e6, Math.max(4, digits)) + ' μs' : fmt(t, digits) + ' s'
  }
  return (
    <div className="stage-strip" aria-label="运动阶段" role="group">
      <div className="stage-list" ref={scroller}>
        {ranges.map(({ phase: i, stage, first }) => (
          <button
            key={i}
            title={stage.label + ' · ' + fmt(stage.start, 5) + ' s\n' + stage.detail}
            aria-label={'第 ' + (i + 1) + ' 阶段 ' + stage.label}
            aria-current={phase === i ? 'step' : undefined}
            onClick={() => {
              pin(i)
              pick(first)
            }}
          >
            <span className="stage-count">{i + 1}</span>
            <span className="stage-label">{stage.label}</span>
            <span className="stage-start">{seconds(i)}</span>
          </button>
        ))}
      </div>
      <div className="stage-info">
        <button
          className="stage-detail"
          aria-expanded={open}
          title={open ? '收起事件说明' : '展开事件说明'}
          onClick={() => expand(!open)}
        >
          <Diamond fill="currentColor" size={10} />
          <span className="stage-summary">
            <b>{seconds(boundary.phase, 4)}</b>
            {(!previous || atLeft) && !atRight ? ' 即将发生 · ' : ' · '}
            {text}
          </span>
          <ChevronDown size={14} />
        </button>
        <div className="stage-sided">
          <button title="事件前" aria-pressed={atLeft} disabled={first < 1} onClick={() => jump(false)}>
            <ChevronLeft size={14} />
            事件前
          </button>
          <button title="事件后" aria-pressed={atRight} onClick={() => jump(true)}>
            事件后
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
    </div>
  )
}
