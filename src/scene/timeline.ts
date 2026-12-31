import type { Frame, Metric, Solution, Stage } from '../core/types'

export type StageRange = {
  stage: Stage
  phase: number
  first: number
  last: number
}

/** Frame indices stay discrete. Time, not index, determines the scrubber/graph abscissa. */
export function progressFor(frames: Frame[], index: number) {
  const last = frames.length - 1
  if (last <= 0 || !(frames[last].t > 0)) return 0
  const value = last * (frames[index].t / frames[last].t)
  return Math.abs(value - index) < 1e-10 ? index : value
}

export function scrubTime(frames: Frame[], value: number) {
  const last = frames.length - 1
  if (last <= 0) return 0
  return Math.min(1, Math.max(0, value / last)) * frames[last].t
}

export function stageRanges({ frames, stages }: Pick<Solution, 'frames' | 'stages'>): StageRange[] {
  if (!stages?.length || !frames.length) return []
  let cursor = 0
  return stages.map((stage, phase) => {
    const first = cursor
    const next = stages[phase + 1]
    while (cursor < frames.length) {
      const frame = frames[cursor]
      if (next && (frame.phase !== undefined ? frame.phase > phase : frame.t >= next.start)) break
      cursor++
    }
    return { stage, phase, first: Math.min(first, frames.length - 1), last: Math.max(first, cursor - 1) }
  })
}

/** Keep the same boundary selected when moving from its right side to the frame just before it. */
export function boundaryAt(ranges: StageRange[], index: number, pinned: number) {
  const choice = ranges[pinned]
  if (choice && choice.phase > 0 && (index === choice.first || index === choice.first - 1)) return choice
  const current = ranges.find((range) => index >= range.first && index <= range.last)
  return ranges[Math.max(1, current?.phase ?? 0)]
}

/** Rail quantities are signed. The same series becomes a magnitude after release. */
export function seriesName(metric: Metric, result: Solution, phase?: number) {
  const match = /^([vap])(\d*)$/.exec(metric.key)
  const stages = result.stages
  const label = metric.label.replace(/碰后|末(?=速|加|横|纵|动|支|摩|功|张|弹|相|角|自|转|法)/g, '')
  if (!match || !stages?.length) return label
  const i = +(match[2] || 1) - 1
  const body = stages[0].scene.bodies[i]
  const free = (phase: Stage) =>
    phase.scene.bodies[i]?.kind === 'free' || phase.scene.bodies[i]?.motion === 'plane'
  if ((body?.kind !== 'rail' && body?.motion !== 'path') || !stages.some(free)) return label
  const names =
    match[1] === 'v'
      ? ['沿轨速度', '飞行速率']
      : match[1] === 'a'
        ? ['沿轨加速度', '加速度大小']
        : ['沿轨动量', '动量大小']
  return (
    body.id +
    ' ' +
    (phase === undefined ? names.join(' / ') : names[stages[phase] && free(stages[phase]) ? 1 : 0])
  )
}

type Reading = { t: number; value: number }

/** Separate curves across discontinuities. Do not bridge a missing metric or invent pre-impact values. */
export function chartSegments(result: Solution, key: string) {
  const ranges = stageRanges(result)
  const boundaries = new Map(ranges.slice(1).map((r) => [r.first, r.stage]))
  const segments: Reading[][] = []
  let segment: Reading[] = []
  const flush = () => {
    if (segment.length) segments.push(segment)
    segment = []
  }
  const collision = result.metrics.find(
    (m) => m.key === 'time' && result.metrics.some((v) => v.key === 'impulse'),
  )?.value
  result.frames.forEach((frame, index) => {
    const stage = boundaries.get(index)
    if (stage) {
      const limit = stage.before?.values[key]
      if (segment.length && Number.isFinite(limit)) segment.push({ t: stage.start, value: limit! })
      flush()
    } else if (collision !== undefined && frame.t === collision && segment.length) {
      // In a single isolated impact, both velocities are constant on either side.
      segment.push({ t: collision, value: segment.at(-1)!.value })
      flush()
    }
    const value = frame.values[key]
    if (Number.isFinite(value)) segment.push({ t: frame.t, value })
    else flush()
  })
  flush()
  return segments
}
