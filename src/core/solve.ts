import { solveInverse } from './inverse'
import { fieldExamples, solveField } from './field'
import { prioritized } from './targets'
import { validate } from './validate'
import { solveDynamics, dynamicsExamples } from './dynamics'
import { solveModule, moduleExamples } from './modules'
import type { Frame, Scene, Solution } from './types'

export const intro: Scene = {
  domain: 'dynamics',
  title: '斜面上滑块的运动',
  question:
    '质量为 2 kg 的滑块从倾角为 30° 的斜面上由静止释放，滑块与斜面间的动摩擦因数为 0.2。求滑块的加速度、2 s 末的速度及这段时间内的位移。（取 g = 10 m/s²）',
  gravity: 10,
  duration: 2,
  bodies: [{ id: 'A', kind: 'rail', mass: 2, angle: -30, mu: 0.2, speed: 0 }],
}
const reverse: Scene = {
  domain: 'dynamics',
  title: '小车的初速度是多少',
  question: '一辆小车沿水平轨道做匀加速直线运动，4 s 内的位移为 24 m，末速度为 10 m/s。求初速度和加速度。',
  duration: 4,
  displacement: 24,
  finalSpeed: 10,
  bodies: [{ id: 'A', kind: 'rail', angle: 0 }],
}
export const examples: Scene[] = [intro, ...dynamicsExamples, ...moduleExamples, ...fieldExamples, reverse]

export function nearest(frames: Frame[], t: number) {
  let l = 0,
    r = frames.length - 1
  while (l < r) {
    const i = (l + r) >> 1
    if (frames[i].t < t) l = i + 1
    else r = i
  }
  return l && t - frames[l - 1].t < frames[l].t - t ? l - 1 : l
}
export function fmt(x: number, digits = 3) {
  if (x === 0) return '0'
  if (Math.abs(x) >= 1e6 || Math.abs(x) < 10 ** -digits)
    return Number(x.toPrecision(4)).toExponential().replace('e+', 'e')
  return String(Number(x.toFixed(digits)))
}
function ensure(ok: boolean, err: string) {
  if (!ok) throw new Error(err)
}
export function audit(scene: Scene, s: Solution) {
  ensure(!!s.metrics.length && !!s.steps.length && !!s.checks.length, '缺少可核对的计算过程。')
  ensure(
    s.metrics.every((m) => Number.isFinite(m.value)),
    '计算结果超出数值范围。',
  )
  const dynamic = ['dynamics', 'collision', 'circular', 'field'].includes(scene.domain)
  if (!dynamic) return
  const { frames } = s
  ensure(frames.length >= 2 && frames[0].t === 0, '缺少有效运动初始帧。')
  const terminal = frames.at(-1)!.values
  for (const m of s.metrics) {
    if (Object.hasOwn(terminal, m.key)) {
      const value = terminal[m.key]
      ensure(Math.abs(value - m.value) <= 1e-8 * Math.max(1, Math.abs(m.value)), '末帧读数与计算结果不符。')
    }
  }
  let prior = -1
  for (const f of frames) {
    ensure(Number.isFinite(f.t) && f.t > prior, '采样时间必须严格递增。')
    prior = f.t
    ensure(f.bodies.length === scene.bodies.length, '采样对象数量与模型不符。')
    ensure(Object.values(f.values).every(Number.isFinite), '实时读数异常。')
    f.bodies.forEach((b, i) => {
      const input = scene.bodies[i]
      ensure(
        input.id === b.id && [b.x, b.y, b.vx, b.vy, b.ax, b.ay].every(Number.isFinite),
        '姿态、位置或运动矢量异常。',
      )
      if (!input.mass || scene.domain === 'collision') return
      let x = 0,
        y = 0,
        scale = 0
      for (const { fx, fy } of b.forces) {
        x += fx
        y += fy
        scale += Math.hypot(fx, fy)
      }
      const diff = Math.hypot(x - input.mass * b.ax, y - input.mass * b.ay)
      ensure(Number.isFinite(diff) && diff < 1e-6 * Math.max(1, scale), '逐帧受力与加速度不符，请检查约束。')
    })
  }
}
export function solve(input: unknown): Solution {
  const scene = validate(input)
  const inverse = scene.displacement !== undefined || scene.finalSpeed !== undefined
  const result =
    scene.domain === 'dynamics'
      ? inverse
        ? solveInverse(scene)
        : solveDynamics(scene)
      : scene.domain === 'field'
        ? solveField(scene)
        : solveModule(scene)
  audit(scene, result)
  if (scene.targets?.length) prioritized(scene, result.metrics)
  return {
    ...result,
    checks: [
      {
        label: '输入与单位',
        detail: '字段、数值范围及声明的单位已核对。未标注单位的数值按规定单位解释，角度用度，温度用摄氏度。',
      },
      ...result.checks,
      ...(result.frames.length
        ? [
            {
              label: '运动数据',
              detail:
                result.frames.length +
                ' 帧的时序、对象、坐标与数值均有效。' +
                (scene.domain !== 'collision' && scene.bodies.some((b) => b.mass)
                  ? '已按已知质量逐帧比较合力与 m a。'
                  : ''),
            },
          ]
        : []),
    ],
  }
}
