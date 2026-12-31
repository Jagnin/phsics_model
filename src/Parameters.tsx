import { useState } from 'react'
import { ChevronDown, CodeXml, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { quantities } from './core/validate'
import type { Scene } from './core/types'

type Field = {
  label: string
  symbol: string
  unit: string
  path: string
  value: number
  min: number
  max: number
  step: number
  factor: number
}
const ranges: Record<string, [number, number, number]> = {
  mass: [0.1, 10, 0.1],
  angle: [0, 89, 1],
  mu: [0, 1, 0.01],
  muStatic: [0, 1, 0.01],
  gravity: [1, 20, 0.1],
  duration: [0.1, 8, 0.1],
  speed: [0, 20, 0.1],
  velocity: [-10, 10, 0.1],
  voltage: [0, 36, 0.1],
  resistance: [0.1, 30, 0.1],
  index: [1, 2.5, 0.01],
  temperature: [-20, 120, 1],
  efficiency: [0.01, 1, 0.01],
  strands: [1, 10, 1],
  restitution: [0, 1, 0.01],
  force: [-50, 50, 0.5],
  k: [1, 50, 0.1],
  extension: [-1, 1, 0.01],
  density: [1, 2000, 1],
  specificHeat: [1, 5000, 1],
  acceleration: [-10, 10, 0.1],
}
export function fields(scene: Scene, base: Scene) {
  const list: Field[] = []
  function read(item: object, initial: object, prefix: string, tag: string) {
    const original = initial as Record<string, number>
    for (const [key, raw] of Object.entries(item)) {
      const q = quantities[key]
      if (typeof raw !== 'number' || !q || key === 'ratio') continue
      const linked = !!scene.links?.length,
        rail = 'kind' in item && item.kind === 'rail'
      if (linked && ['angle', 'x', 'y'].includes(key)) continue
      if (key === 'angle' && (scene.displacement !== undefined || scene.finalSpeed !== undefined)) continue
      if (key === 'duration' && scene.ground) continue
      let [label, symbol, unit] = q
      if (key === 'angle') label = rail ? '斜面倾角' : scene.domain === 'optics' ? '入射角' : '发射角'
      if (key === 'speed' && rail) label = '初速度'
      if (key === 'x' && scene.domain === 'lever') label = '有向力臂'
      const factor = key === 'angle' && rail && original[key] < 0 ? -1 : 1
      const value = raw * factor
      const start = original[key] * factor
      const power = 10 ** Math.floor(Math.log10(Math.abs(start) || 1))
      let [min, max, step] = ranges[key] ?? [
        start < 0 ? start * 2 : 0,
        Math.max(1, Math.abs(start) / power) * power * 2,
        power / 100,
      ]
      if (key === 'angle' && !rail && scene.domain !== 'optics') min = -90
      if (key === 'velocity' && scene.domain === 'circular') min = 0.1
      if (key === 'speed' && rail) min = -10
      if (['ex', 'ey', 'bz', 'charge'].includes(key)) {
        min = -max
        step = power / 100
      }
      if (Math.abs(start) > max || (Math.abs(start) < step && start !== 0)) {
        if (min < 0) min = -2 * Math.abs(start)
        else if (min > 0) min = power / 100
        step = power / 100
        max = 2 * Math.abs(start)
      }
      if (key === 'mass' && start < 0.1) {
        min = power / 100
        max = start * 3
        step = power / 100
      }
      if (key === 'angle' && rail) max = 'mu' in item && item.mu ? 89 : 90
      const path = prefix + key
      list.push({
        label: tag + label,
        path,
        value,
        min: Math.min(min, start),
        max: Math.max(max, start),
        step,
        factor,
        unit: unit === '1' ? '' : unit,
        symbol,
      })
    }
  }
  scene.bodies.forEach((b, i) =>
    read(b, base.bodies[i], 'bodies.' + i + '.', scene.bodies.length > 1 ? b.id + ' · ' : ''),
  )
  scene.links?.forEach((b, i) => read(b, base.links![i], 'links.' + i + '.', ''))
  scene.fields?.forEach((b, i) => read(b, base.fields![i], 'fields.' + i + '.', ''))
  read(scene, base, '', '')
  return list
}
export function patch(scene: Scene, field: Field, value: number) {
  const next = structuredClone(scene)
  const keys = field.path.split('.')
  let node = next as unknown as Record<string, unknown>
  for (const key of keys.slice(0, -1)) node = node[key] as Record<string, unknown>
  node[keys.at(-1)!] = Number((value * field.factor).toPrecision(12))
  if (keys[2] === 'speed' && next.links?.length) {
    const pending = [next.bodies[+keys[1]]]
    const visited = new Set<string>()
    while (pending.length) {
      const b = pending.pop()!
      if (visited.has(b.id)) continue
      visited.add(b.id)
      for (const l of next.links) {
        if (l.kind !== 'rope' || (l.a !== b.id && l.b !== b.id)) continue
        const other = next.bodies.find((a) => a.id === (l.a === b.id ? l.b : l.a))
        if (other && !visited.has(other.id)) {
          other.speed = b.speed! * (l.ratio ?? 1)
          pending.push(other)
        }
      }
    }
  }
  return next
}
function Parameter({ field: f, change }: { field: Field; change: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  function submit() {
    const v = Number(draft)
    if (draft?.trim() && Number.isFinite(v) && v !== f.value) change(v)
    setDraft(null)
  }
  const pct = Math.max(0, Math.min(100, ((f.value - f.min) / (f.max - f.min)) * 100))
  return (
    <div className="param">
      <div>
        <label htmlFor={'range' + f.path}>
          {f.label} <em>{f.symbol}</em>
        </label>
        <div className="inputbox">
          <input
            type="number"
            step="any"
            title={f.value + ' ' + f.unit}
            style={{
              width: Math.max(4, Math.min(10, String(Number(f.value.toPrecision(8))).length + 1)) + 'ch',
            }}
            value={draft ?? Number(f.value.toPrecision(8))}
            aria-label={f.label + '数值'}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={submit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') setDraft(null)
            }}
          />
          {f.unit}
        </div>
      </div>
      <input
        id={'range' + f.path}
        type="range"
        min={f.min}
        max={f.max}
        step={f.step}
        value={f.value}
        style={{ backgroundSize: pct + '% 100%' }}
        onChange={(e) => change(+e.target.value)}
      />
    </div>
  )
}
type Props = { scene: Scene; base: Scene; update: (s: Scene) => void; edit: () => void }
export function Parameters({ scene, base, update, edit }: Props) {
  const [all, setAll] = useState(false)
  const items = fields(scene, base)
  return (
    <section className="panel parameters">
      <div className="section-head">
        <h2>
          <SlidersHorizontal />
          参数调节
        </h2>
        <div className="actions">
          <button onClick={edit}>
            <CodeXml />
            编辑模型
          </button>
          <button onClick={() => update(base)} disabled={base === scene}>
            <RotateCcw />
            重置
          </button>
        </div>
      </div>
      <div className="params">
        {items.slice(0, all ? undefined : 4).map((f) => (
          <Parameter key={f.path} field={f} change={(v) => update(patch(scene, f, v))} />
        ))}
      </div>
      {items.length > 4 && (
        <button className="more" onClick={() => setAll(!all)}>
          {all ? '收起' : '其余 ' + (items.length - 4) + ' 项参数'}{' '}
          <ChevronDown size={14} style={{ transform: all ? 'rotate(180deg)' : '' }} />
        </button>
      )}
    </section>
  )
}
