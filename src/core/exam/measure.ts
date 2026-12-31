import { guard } from '../modBase'
import type { Answer, ExamReport } from './types'

const units = {
  kg: { kg: 1, g: 0.001, 千克: 1, 克: 0.001 },
  m: { m: 1, 米: 1, cm: 0.01, 厘米: 0.01, mm: 0.001, 毫米: 0.001 },
  N: { N: 1, kN: 1e3, 牛: 1, 牛顿: 1 },
  F: { F: 1, mF: 0.001, μF: 1e-6, 法: 1, 法拉: 1 },
  T: { T: 1, mT: 0.001, 特斯拉: 1 },
  'm/s': { 'm/s': 1, '米/秒': 1, 'km/h': 1 / 3.6 },
  'm/s2': { 'm/s2': 1, 'm/s^2': 1, '米/秒2': 1 },
  '°': { 度: 1, '°': 1 },
  '': { '': 1 },
}
type Dimension = keyof typeof units
const numeric = String.raw`[+\-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?`
const scalar = '(' + numeric + '(?:/' + numeric + ')?)'
export function split(text: string) {
  const s = text
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/[−–]/g, '-')
    .replace(/^[0-9]+[.、]\(\d+分\)/, '')
    .replace(/(\d)\.(?=[\u4e00-\u9fa5])/g, '$1。')
  const m = /(?:试求|求解|求|计算|试问)[:：]?|\(1\)/.exec(s)
  guard(m, '请分开写明条件和所求量。')
  const query = s.slice(m.index + m[0].length)
  guard(!/若|改为|改用|换成|增加|减小|撤去|重新|改变|变化后|另加/.test(query), '变更条件的分问请单独建模。')
  const given = s.slice(0, m.index)
  guard(
    !/(?:不计|忽略|无)(?:法|不了)|不能忽略|弹簧|外力|拉力|推力|恒力|轻绳|风力|传送带|摩擦力随|不均匀|非匀强/.test(
      given,
    ),
    '存在尚未建模的作用或非均匀条件。',
  )
  return { given, query }
}
/** Read every occurrence and consume its unit. Leftover numbers are never silently ignored. */
export class Measurements {
  rest: string
  constructor(source: string) {
    this.rest = source
  }
  get(prefix: RegExp, dim: Dimension, label: string) {
    const unitTable: Record<string, number> = units[dim]
    const suffix = Object.keys(unitTable)
      .sort((a, b) => b.length - a.length)
      .map((s) => s.replace('^', '\\^'))
      .join('|')
    const re = new RegExp(
      '(?:' +
        prefix.source +
        ')(?:均为|大小为|大小|等于|约为|取为|为|取|是|=|:)*' +
        scalar +
        '(' +
        suffix +
        ')(?![a-zA-Z0-9/°^])',
      'g',
    )
    const results: number[] = []
    this.rest = this.rest.replace(re, (_, n: string, u: string) => {
      const [a, b = '1'] = n.split('/')
      const value = (Number(a) / Number(b)) * unitTable[u]
      guard(Number.isFinite(value) && value > 0, '请核实' + label + '的正值和分母。')
      results.push(value)
      return '◇'
    })
    guard(results.length > 0, '请提供' + label + (dim ? '及单位 ' + dim : '') + '。')
    guard(
      results.every((v) => Math.abs(v - results[0]) <= 1e-10 * results[0]),
      label + '有多组不一致的数值。',
    )
    return results[0]
  }
  trig(angle: number) {
    const rad = (angle * Math.PI) / 180
    guard(angle > 0 && angle < 90, '需要大于 0° 小于 90° 的角。')
    const read = (name: string, exact: number) => {
      const pattern = new RegExp(name + '(?:θ|' + angle + '(?:°|度))')
      if (!pattern.test(this.rest)) return exact
      const x = this.get(pattern, '', name + ' 值')
      guard(Math.abs(x - exact) < 0.005, '所给三角函数值与角度不符。')
      return x
    }
    let s = read('sin', Math.sin(rad)),
      c = read('cos', Math.cos(rad))
    if (s !== Math.sin(rad) && c === Math.cos(rad)) c = Math.sqrt(1 - s * s)
    if (c !== Math.cos(rad) && s === Math.sin(rad)) s = Math.sqrt(1 - c * c)
    guard(Math.abs(s * s + c * c - 1) < 1e-5, '正弦与余弦不满足平方和为 1。')
    return { s, c }
  }
  done() {
    guard(!/\d|[=<>≥≤]/.test(this.rest), '仍有未使用的数值、单位或约束，请检查模型。')
  }
}
export function select(report: ExamReport, query: string, requests: [RegExp, string[]][]): ExamReport {
  const answers = new Map<string, Answer>()
  for (const part of query.replace(/时,/g, '时').split(/\(\d+\)|[。、,;?及和]|以及|与(?!.*?质量)/)) {
    if (!part || /^(?:求|试求|的大小|计算|试计算)$/.test(part)) continue
    if (
      /加速度|角速度|平均速度|速度变化|速率变化|相对速度|速度方向|第二|再次|变化量|增量|最大功率|电流/.test(
        part,
      )
    ) {
      report.missing.push('未计算 · ' + part)
      continue
    }
    let supported = false
    for (const [re, keys] of requests)
      if (re.test(part)) {
        for (const key of keys) {
          const item = report.answers.find((a) => a.key === key)
          if (item) {
            answers.set(key, item)
            supported = true
          }
        }
      }
    if (!supported) report.missing.push('需确认所求量 · ' + part)
  }
  guard(answers.size, '请明确所求物理量。')
  return { ...report, answers: [...answers.values()] }
}
