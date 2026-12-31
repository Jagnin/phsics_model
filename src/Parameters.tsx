import { useState } from 'react'
import { ChevronDown, CodeXml, RotateCcw, SlidersHorizontal } from 'lucide-react'
import type { Scene } from './core/types'
import { fields, patch, type Field } from './params'
export { fields, patch } from './params'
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
