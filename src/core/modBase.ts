import type { Body, Metric, Scene, Solution, Step } from './types'

export const tex = String.raw
export const val = (value: number) => {
  const [significand, power] = Number(value.toPrecision(6)).toString().split('e')
  return power ? tex`${significand}\times10^{${Number(power)}}` : significand!
}

export function guard(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export function numberOf(value: number | undefined, label: string) {
  guard(typeof value === 'number' && Number.isFinite(value), '请补充有效的' + label + '。')
  return value
}

export function positive(value: number | undefined, label: string) {
  const x = numberOf(value, label)
  guard(x > 0, label + '应大于零。')
  return x
}

export function checkFields(s: Scene, top: (keyof Scene)[], body: (keyof Body)[], min: number, max = min) {
  const allowed = new Set<string>(['domain', 'title', 'question', 'targets', 'units', ...top])
  for (const [k, v] of Object.entries(s)) {
    if (v === undefined || k === 'bodies' || (k === 'links' && Array.isArray(v) && !v.length)) continue
    guard(allowed.has(k), '当前模型无法使用参数 ' + k + '，请核对题意与模型。')
  }
  guard(
    Array.isArray(s.bodies) && s.bodies.length >= min && s.bodies.length <= max,
    '此模型需要 ' + (min === max ? min : min + ' 至 ' + max) + ' 个对象，请检查题目条件。',
  )
  const names = new Set<string>()
  for (const b of s.bodies) {
    guard(b && typeof b.id === 'string' && b.id.trim() && !names.has(b.id), '请为每个对象填写不重复的编号。')
    names.add(b.id)
    for (const [k, v] of Object.entries(b)) {
      if (k !== 'id' && v !== undefined)
        guard(body.includes(k as keyof Body), b.id + ' 含有当前模型不支持的参数 ' + k + '。')
    }
  }
}

export function close(a: number, b: number, check: string, scale = Math.max(Math.abs(a), Math.abs(b))) {
  guard(
    Number.isFinite(a) &&
      Number.isFinite(b) &&
      Number.isFinite(scale) &&
      Math.abs(a - b) <= 1e-8 * Math.max(scale, 1e-14),
    check + '未通过，请检查数据量级或系统约束。',
  )
}

export function metric(key: string, label: string, symbol: string, unit: string, value: number): Metric {
  guard(Number.isFinite(value), label + '超出可计算范围，请检查参数。')
  return { key, label, symbol, unit, value: Object.is(value, -0) ? 0 : value }
}

export function step(title: string, text: string, formula?: string, time?: number): Step {
  return { title, text, formula, time }
}

export function fixed(
  metrics: Metric[],
  steps: Step[],
  label: string,
  detail: string,
  notes: string[] = [],
): Solution {
  return { metrics, steps, frames: [], checks: [{ label, detail }], notes }
}

export const gravityOf = (s: Scene) => positive(s.gravity ?? 9.8, '重力加速度 g')
export const gravityNote = (s: Scene) =>
  s.gravity === undefined ? ['本题未指定重力加速度，按 g = 9.8 m/s² 计算。'] : []
