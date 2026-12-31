import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Box,
  Check,
  ChevronDown,
  Focus,
  Maximize2,
  Minimize2,
  MousePointer2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  View,
  Waypoints,
} from 'lucide-react'
import type { Metric, Scene, Solution } from './core/types'
import { fmt, nearest } from './core/solve'
import { ModuleDiagram } from './core/ModuleDiagram'
import { geometry } from './scene/geometry'
import { mechanismSummary } from './scene/mechanism'
import { initialYaw, ropeSites, spatialSummary } from './scene/spatial'
import { home, render, type Layers, type Camera } from './scene/draw'
import { Graph } from './charts'
import { StageStrip } from './scene/StageStrip'
import { progressFor, scrubTime, stageRanges, seriesName } from './scene/timeline'
import './timeline.css'
import { defaults, femGeometry, paintFem, pickFace, type Painted } from './scene/femView'
import { FemInspector, FieldLegend } from './FemInspector'

const layerNames: Record<keyof Layers, string> = {
  force: '受力',
  velocity: '速度',
  acceleration: '加速度',
  path: '轨迹',
  axes: '坐标轴',
  spin: '转动',
}
type Props = {
  scene: Scene
  result: Solution
  index: number
  seek: (i: number) => void
  playing: boolean
  setPlaying: (val: boolean) => void
}
export default function SceneView(props: Props) {
  const { scene, result, index, seek, playing, setPlaying } = props
  const { frames, metrics } = result,
    live = !!frames.length
  const frame = frames[index],
    end = frames.at(-1)?.t ?? 0
  const ranges = useMemo(() => stageRanges(result), [result])
  const staged = ranges.length > 1
  const spatial = scene.domain === 'spatial'
  const modes = { stick: '静接触', slide: '滑动', roll: '滚动', smooth: '光滑接触', impact: '碰撞' }
  const contactModes = Array.from(new Set((frame?.spatialContacts ?? []).map((hit) => modes[hit.mode])))
  if (spatial && frame) {
    const ropes = ropeSites(scene, frame)
    const loose = ropes.filter((r) => r.loose)
    if (ropes.length === 1) contactModes.push(loose.length ? '余绳 ' + fmt(loose[0].slack) + ' m' : '绳绷紧')
    else if (ropes.length > 1)
      contactModes.push(ropes.length - loose.length + ' / ' + ropes.length + ' 条绳绷紧')
    if (frame.spatialContacts?.some((hit) => hit.rollingTorque && Math.hypot(...hit.rollingTorque) > 1e-11))
      contactModes.push('滚阻')
  }
  const gauge =
    spatial && frame
      ? scene.pairs
          ?.flatMap((pair, i) =>
            pair.material
              ? [
                  {
                    label: pair.a + '–' + pair.b,
                    value: Math.max(0, frame.values['compression' + (i + 1)] ?? 0),
                    max: pair.material.maxCompression,
                  },
                ]
              : [],
          )
          .sort((a, b) => b.value / b.max - a.value / a.max)[0]
      : undefined
  const progress = live ? progressFor(frames, index) : 0
  const [speed, setSpeed] = useState(1)
  const [expanded, setExpanded] = useState(false)
  const [layers, setLayers] = useState<Layers>({
    force: true,
    velocity: true,
    acceleration: false,
    spin: true,
    path: staged || !scene.bodies.every((b) => b.kind === 'rail'),
    axes: true,
  })
  const [selected, setSelected] = useState<Metric>()
  const resetView = {
    ...home,
    yaw: spatial
      ? initialYaw(scene, frames[0])
      : (scene.bodies[0]?.angle ?? 0) > 0 && scene.bodies[0]?.kind === 'rail'
        ? -0.38
        : 0.38,
    pitch: spatial ? (scene.surfaces?.some((s) => s.kind === 'mesh') ? 0.76 : 0.46) : home.pitch,
  }
  const [camera, setCamera] = useState<Camera>(resetView)
  const target = camera.follow === undefined ? undefined : scene.bodies[camera.follow]
  const nextBody = (camera.follow ?? -1) + 1
  const [front, setFront] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const fem = useMemo(() => (scene.fem ? femGeometry(scene.fem, result) : null), [scene, result])
  const [options, setOptions] = useState(defaults)
  const drawn = useRef<Painted[]>([])
  const tap = useRef<{ x: number; y: number } | undefined>(undefined)
  const geom = useMemo(() => (live && !fem ? geometry(scene, result) : null), [scene, result, live, fem])
  const [size, resize] = useState(0)
  const [grabbing, setGrabbing] = useState(false)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pace = fem ? end / 6 : end > 25 ? end / 10 : end < 0.45 ? end / 2 : 1
  const mobileLayers = Object.keys(layerNames) as (keyof Layers)[]
  const hasForces = useMemo(
    () =>
      frames.some(
        (f) =>
          f.constraintImpulses?.length || f.spatialContacts?.length || f.bodies.some((b) => b.forces.length),
      ) ||
      !!scene.actuations?.some((a) => a.impulse || a.angularImpulse || a.moment) ||
      scene.bodies.some((b) => b.moment),
    [frames, scene],
  )
  const movingMetrics = metrics.filter((m) => frame && Object.hasOwn(frame.values, m.key))
  const summary = fem
    ? ['misesMax', 'uMax', 'plasticMax'].flatMap((k) => movingMetrics.filter((m) => m.key === k))
    : scene.domain === 'circular'
      ? ['vx', 'vy', 'a'].map((key) => metrics.find((m) => m.key === key)!)
      : scene.domain === 'field'
        ? metrics.filter((m) => ['x', 'y', 'v'].includes(m.key.split('.').at(-1)!)).slice(0, 3)
        : spatial
          ? spatialSummary(scene, movingMetrics)
          : scene.domain === 'mechanism'
            ? mechanismSummary(scene, movingMetrics)
            : (live ? movingMetrics : metrics).slice(0, 3)
  const pick = (i: number) => {
    setPlaying(false)
    seek(Math.max(0, Math.min(frames.length - 1, i)))
  }
  function toggle() {
    if (!playing && index === frames.length - 1) seek(0)
    setPlaying(!playing)
  }
  useLayoutEffect(() => {
    if (!canvas.current) return
    const target = canvas.current
    const observer = new ResizeObserver(() => resize((n) => n + 1))
    observer.observe(target)
    function wheel(e: WheelEvent) {
      e.preventDefault()
      setCamera((v) => ({ ...v, zoom: Math.max(0.48, Math.min(4, v.zoom * Math.exp(-e.deltaY * 0.001))) }))
    }
    target.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      target.removeEventListener('wheel', wheel)
    }
  }, [live])
  useLayoutEffect(() => {
    if (canvas.current && fem && frame?.fem) {
      drawn.current = paintFem(canvas.current, fem, frame.fem, camera, options)
      canvas.current.dataset.frame = String(index)
      canvas.current.dataset.t = String(frame.t)
    }
    if (canvas.current && geom) render(canvas.current, geom, index, camera, layers)
  }, [index, camera, layers, geom, size, fem, frame, options])
  useEffect(() => {
    if (!playing || !end || !frame) return
    const start = performance.now(),
      time = frame.t
    let id = 0
    const animate = (now: number) => {
      const t = Math.min(end, time + ((now - start) / 1000) * speed * pace)
      seek(nearest(frames, t))
      if (t >= end) setPlaying(false)
      else id = requestAnimationFrame(animate)
    }
    id = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(id)
  }, [playing, speed, result])
  useEffect(() => {
    if (!expanded) return
    document.body.classList.add('immersive')
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', close)
    return () => {
      document.body.classList.remove('immersive')
      window.removeEventListener('keydown', close)
    }
  }, [expanded])
  function release(id: number) {
    pointers.current.delete(id)
    setGrabbing(pointers.current.size > 0)
  }
  return (
    <section
      className={
        'scene panel' +
        (expanded ? ' expanded' : '') +
        (staged ? ' with-stages' : '') +
        (spatial || scene.domain === 'mechanism' ? ' machinery' : '') +
        (fem ? ' fem-scene' : '')
      }
      aria-label="物理场景"
    >
      <div className={'world' + (!live ? ' flat' : '')}>
        <div className="world-title">
          {live ? <Box /> : <Waypoints />}
          {fem ? '有限元云图' : live ? '三维场景' : '实验示意图'}
        </div>
        <div className="view-tools">
          {live && (
            <>
              {spatial && (
                <button
                  title={
                    nextBody < scene.bodies.length ? '跟随物体 ' + scene.bodies[nextBody].id : '返回全景'
                  }
                  aria-pressed={!!target}
                  className={target ? 'on' : ''}
                  onClick={() =>
                    setCamera((v) => ({
                      ...v,
                      zoom: 1,
                      follow: nextBody < scene.bodies.length ? nextBody : undefined,
                    }))
                  }
                >
                  <Focus size={17} />
                </button>
              )}
              <button
                title={front ? '切换立体视图' : '切换正视图'}
                className={front ? 'on' : ''}
                onClick={() => {
                  setCamera({ ...(front ? resetView : { yaw: 0, pitch: 0, zoom: 1 }), follow: camera.follow })
                  setFront(!front)
                }}
              >
                <View size={17} />
                {front ? '立体' : '正视'}
              </button>
              <button
                title="重置视角"
                onClick={() => {
                  setCamera(resetView)
                  setFront(false)
                }}
              >
                <RotateCcw size={17} />
              </button>
            </>
          )}
          <button title={expanded ? '退出全屏' : '全屏查看'} onClick={() => setExpanded(!expanded)}>
            {expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>
        </div>
        {live ? (
          <>
            <canvas
              ref={canvas}
              aria-label="交互式三维实验，拖动旋转，滚轮或双指缩放"
              style={{ cursor: grabbing ? 'grabbing' : 'grab' }}
              onPointerDown={(e) => {
                tap.current = pointers.current.size ? undefined : { x: e.clientX, y: e.clientY }
                e.currentTarget.setPointerCapture(e.pointerId)
                pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
                setGrabbing(true)
              }}
              onPointerMove={(e) => {
                const p = pointers.current.get(e.pointerId)
                if (!p) return
                const x = e.clientX,
                  y = e.clientY
                if (tap.current && Math.hypot(x - tap.current.x, y - tap.current.y) > 4)
                  tap.current = undefined
                const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)?.[1]
                if (other) {
                  const k =
                    Math.hypot(x - other.x, y - other.y) /
                    Math.max(1, Math.hypot(p.x - other.x, p.y - other.y))
                  setCamera((v) => ({ ...v, zoom: Math.max(0.48, Math.min(4, v.zoom * k)) }))
                } else {
                  setFront(false)
                  setCamera((v) => ({
                    ...v,
                    yaw: v.yaw - (x - p.x) * 0.009,
                    pitch: Math.min(1.47, Math.max(spatial || fem ? -1.47 : 0, v.pitch + (y - p.y) * 0.008)),
                  }))
                }
                pointers.current.set(e.pointerId, { x, y })
              }}
              onPointerUp={(e) => {
                if (fem && tap.current) {
                  const b = e.currentTarget.getBoundingClientRect()
                  setOptions({
                    ...options,
                    selected: pickFace(drawn.current, { x: e.clientX - b.left, y: e.clientY - b.top }),
                  })
                }
                tap.current = undefined
                release(e.pointerId)
              }}
              onPointerCancel={(e) => release(e.pointerId)}
              onLostPointerCapture={(e) => release(e.pointerId)}
            />
            {fem ? (
              <FieldLegend g={fem} frame={frame.fem!} options={options} update={setOptions} />
            ) : (
              <div className="layers">
                {mobileLayers.map((k) => {
                  if (
                    k === 'spin' &&
                    !spatial &&
                    (scene.domain !== 'mechanism' || !scene.bodies.some((b) => b.shape || b.inertia))
                  )
                    return null
                  if (k === 'force' && !hasForces) return null
                  if (k === 'acceleration' && scene.domain === 'collision') return null
                  return (
                    <button
                      key={k}
                      onClick={() => setLayers({ ...layers, [k]: !layers[k] })}
                      aria-pressed={layers[k]}
                    >
                      <span>{layers[k] && <Check strokeWidth={3.4} size={11} />}</span>
                      {layerNames[k]}
                    </button>
                  )
                })}
              </div>
            )}
            {spatial && (target || contactModes.length > 0) && (
              <div className={'spatial-contact' + (contactModes.includes('碰撞') ? ' impact' : '')}>
                {[target ? '跟随 ' + target.id : '', ...contactModes].filter(Boolean).join(' · ')}
              </div>
            )}
            {gauge ? (
              <div
                className="compression-gauge"
                role="meter"
                aria-label={gauge.label + ' 法向压缩量'}
                aria-valuemin={0}
                aria-valuenow={gauge.value}
                aria-valuemax={gauge.max}
                aria-valuetext={fmt(gauge.value * 1000) + ' 毫米'}
                title={
                  gauge.label +
                  ' 法向压缩量 · 校验上限 ' +
                  fmt(1000 * gauge.max) +
                  ' mm，球面压缩区按切平面示意'
                }
              >
                <span>{gauge.label} 压缩</span>
                <strong>{fmt(gauge.value * 1000)} mm</strong>
                <i>
                  <b style={{ width: Math.min(100, (100 * gauge.value) / gauge.max) + '%' }} />
                </i>
              </div>
            ) : (
              <div className="world-hint">
                <MousePointer2 size={13} />
                {fem ? '点击单元查看 · 拖动旋转' : '拖动旋转 · 滚轮缩放'}
              </div>
            )}
          </>
        ) : (
          <div className="diagram">
            <ModuleDiagram scene={scene} solution={result} />
          </div>
        )}
      </div>
      {fem && <FemInspector g={fem} frame={frame.fem!} options={options} update={setOptions} />}
      {staged && <StageStrip ranges={ranges} index={index} phase={frame.phase ?? 0} pick={pick} />}
      {live && (
        <div className="player">
          <button title="回到起点" onClick={() => pick(0)}>
            <RotateCcw size={17} />
          </button>
          <button title="上一帧" disabled={!index} onClick={() => pick(index - 1)}>
            <SkipBack fill="currentColor" size={15} />
          </button>
          <button title={playing ? '暂停' : '播放'} className="primary play" onClick={toggle}>
            {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          </button>
          <button title="下一帧" disabled={index === frames.length - 1} onClick={() => pick(index + 1)}>
            <SkipForward fill="currentColor" size={15} />
          </button>
          <div className="time-track">
            <input
              type="range"
              aria-label="播放进度"
              aria-valuetext={fmt(frame.t, 6) + ' 秒'}
              min={0}
              max={frames.length - 1}
              step="any"
              value={progress}
              style={{ backgroundSize: (100 * progress) / (frames.length - 1) + '% 100%' }}
              onChange={(e) => pick(nearest(frames, scrubTime(frames, +e.target.value)))}
              onKeyDown={(e) => {
                if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
                  e.preventDefault()
                  pick(index + (['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : -1))
                }
              }}
            />
            {staged && (
              <div className="time-events">
                {ranges.slice(1).map(({ stage, first, phase }) => (
                  <button
                    key={phase}
                    style={{ left: (100 * stage.start) / end + '%' }}
                    title={stage.label + ' · ' + fmt(stage.start, 5) + ' s'}
                    aria-label={'跳到事件 ' + stage.label + ' ' + fmt(stage.start, 5) + ' 秒'}
                    onClick={() => pick(first)}
                  />
                ))}
              </div>
            )}
          </div>
          <span className="time">
            {end <= 0.001 ? (
              <>
                <b>{fmt(frame.t * 1e6, 3)}</b> / {fmt(end * 1e6, 2)} μs
              </>
            ) : (
              <>
                <b>
                  {end > 999 ? fmt(frame.t, 0) : end < 0.1 || gauge ? fmt(frame.t, 5) : frame.t.toFixed(2)}
                </b>{' '}
                / {end > 999 ? fmt(end, 0) : end < 0.1 ? fmt(end, 5) : end.toFixed(2)} s
              </>
            )}
          </span>
          <label className="rates">
            <select aria-label="播放速度" value={speed} onChange={(e) => setSpeed(+e.target.value)}>
              {[0.25, 0.5, 1, 1.5, 2].map((r) => (
                <option key={r} value={r}>
                  {fmt(r * pace, 2)}×
                </option>
              ))}
            </select>
            <ChevronDown size={13} />
          </label>
        </div>
      )}
      <div className="values">
        {summary.map((m, i) => (
          <button
            disabled={!live}
            title={live ? '展开' + m.label + '图像' : m.label}
            className={'value tone' + i}
            key={m.key}
            onClick={() => setSelected(selected?.key === m.key ? undefined : m)}
          >
            <div>
              <span className="vlabel">
                <i>{m.symbol}</i>
                {seriesName(m, result, geom?.phaseOf[index])}
              </span>
              <div className="num">
                {fem ? (
                  <>
                    {Number(
                      (
                        frame.values[m.key] * (m.key === 'misesMax' ? 1e-6 : m.key === 'uMax' ? 1e3 : 100)
                      ).toPrecision(5),
                    )}{' '}
                    <small>{{ misesMax: 'MPa', uMax: 'mm', plasticMax: '%' }[m.key]}</small>
                  </>
                ) : (
                  <>
                    {fmt(live ? frame.values[m.key] : m.value, 3)} <small>{m.unit}</small>
                  </>
                )}
              </div>
            </div>
            {live && <Graph mini result={result} metric={m} index={index} />}
          </button>
        ))}
      </div>
      {live && selected && movingMetrics.some((m) => m.key === selected.key) && (
        <div className="expanded-chart">
          <Graph
            metric={movingMetrics.find((m) => m.key === selected.key)!}
            result={result}
            index={index}
            seek={pick}
          />
        </div>
      )}
    </section>
  )
}
