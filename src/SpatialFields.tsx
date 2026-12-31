import type { Scene, XYZ } from './core/types'
const zero: XYZ = [0, 0, 0]
export function numberField(name: string, label: string, value?: number, optional = false) {
  return (
    <label key={name}>
      {label}
      <input
        type="number"
        step="any"
        required={!optional}
        name={name}
        defaultValue={value}
        placeholder={optional ? '同动摩擦' : ''}
      />
    </label>
  )
}
export function vector(name: string, label: string, unit: string, value: XYZ = zero) {
  return (
    <fieldset className="space-vector" key={name}>
      <legend>
        {label}
        {unit && ' (' + unit + ')'}
      </legend>
      {value.map((v, i) => (
        <label key={i}>
          <span>{'XYZ'[i]}</span>
          <input
            type="number"
            step="any"
            aria-label={label + ' ' + 'XYZ'[i]}
            name={name + i}
            required
            defaultValue={v}
          />
        </label>
      ))}
    </fieldset>
  )
}
export function readVector(form: FormData, key: string): XYZ {
  return [Number(form.get(key + '0')), Number(form.get(key + '1')), Number(form.get(key + '2'))]
}
export function text(form: FormData, key: string) {
  return String(form.get(key) ?? '').trim()
}
export function idField(
  s: Scene,
  old: string | undefined,
  kind: '物体' | '曲面' | '作用' | '弹簧' | '关节' | '绳路',
) {
  const used = new Set(
    [
      ...s.bodies,
      ...(s.surfaces ?? []),
      ...(s.actuations ?? []),
      ...(s.springs ?? []),
      ...(s.ropes ?? []),
      ...(s.joints ?? []),
    ].map((i) => i.id),
  )
  const suggestion = Array.from({ length: 100 }, (_, i) =>
    kind === '物体' && i < 26 ? String.fromCharCode(65 + i) : kind + (i + 1),
  ).find((n) => !used.has(n))
  return (
    <label>
      {kind}名称
      <input name="id" required maxLength={20} defaultValue={old ?? suggestion} />
    </label>
  )
}
