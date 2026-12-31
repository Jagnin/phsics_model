import { Machine, dot, sigma, touch, unilateral, type Motion } from './machine'
import { applyChanges, type Boundary } from './machineEvents'
import { step, type Change } from './machineStep'
import { explainMachine } from './machineReport'
import { guard } from './modBase'
import type { Scene, Frame, Stage } from './types'

export function solveMechanism(scene: Scene) {
  const w = new Machine(scene)
  let z: Motion = structuredClone(w.start),
    t = 0,
    end = false
  const horizon = scene.duration!,
    frames: Frame[] = [],
    stages: Stage[] = [],
    done = new Map<string, number>()
  for (const r of w.rows(z)) guard(r.gap >= -touch, '初始接触重叠，请检查物体坐标、半径与接触距离。')
  w.reference = w.evaluate(z, w.mode(z)).energy
  const snapshot = (): Scene => ({
    ...scene,
    bodies: structuredClone(w.bodies),
    couplings: scene.couplings?.filter((l) => !w.cut.has(l.id)),
  })
  function open(out: Boundary, before?: Frame) {
    const old = stages.at(-1)
    if (old) old.end = t
    stages.push({
      ...out,
      scene: snapshot(),
      before,
      start: t,
      end: t,
      disabled: [...w.cut],
      slack: w
        .cords(z)
        .filter((c) => c.gap > touch && scene.couplings![c.coupling!].kind === 'cable')
        .map((c) => scene.couplings![c.coupling!].id),
    })
  }
  let transitions = 0
  function change(hits: Change[], before?: Frame) {
    const all: Boundary[] = []
    while (hits.length) {
      guard(++transitions <= 100, '事件过于密集，可能存在重复碰撞或振动，请缩短观察时间。')
      const next = applyChanges(w, z, t, hits, done)
      end ||= next.end
      all.push(next.out)
      hits = invalidSupports()
    }
    const main = all.find((c) => c.kind === 'impact') ?? all[0]
    open(
      {
        ...main,
        ruleIds: all.flatMap((c) => c.ruleIds ?? []),
        label: all.map((c) => c.label).join(' · '),
        detail: all.map((c) => c.detail).join(''),
      },
      before,
    )
  }
  function invalidSupports(): Change[] {
    if (!w.bodies.some((b) => b.motion === 'path' && unilateral(b))) return []
    const d = w.evaluate(z, w.mode(z))
    return w.bodies.flatMap((b, i) =>
      b.motion === 'path' && unilateral(b) && sigma(b) * d.N[i] < -1e-8
        ? [{ kind: 'release' as const, i }]
        : [],
    )
  }
  const first: Change[] = w
    .rows(z)
    .filter((r) => !r.bilateral && r.gap <= touch && dot(r.j, z.v) < -1e-8)
    .map((r) => ({ kind: 'collision', id: r.id }))
  if (!first.length) first.push(...invalidSupports())
  if (first.length) change(first, first.some((h) => h.kind === 'collision') ? w.sample(z, 0, 0) : undefined)
  else
    open({
      kind: 'initial',
      label: '初始运动',
      detail: '将每个物体的受力投影到独立运动方向，同时计算质心加速度和转动角加速度。',
    })
  const record = () => frames.push(w.sample(z, t, stages.length - 1))
  record()
  for (let n = 0; t < horizon && !end; n++) {
    guard(n < 24000 && frames.length < 6500, '运动变化过快或时间过长，请缩短观察时长。')
    const r = step(w, z, t, horizon - t, done)
    const next = horizon - t - r.dt < 1e-12 ? horizon : t + r.dt
    const last = frames.at(-1)!
    if (!r.hits.length) {
      z = r.state
      t = next
      if (t - last.t >= 1 / 90 || t === horizon) record()
      continue
    }
    const phase = stages.length - 1
    if (next === t && last.t === t && stages[phase].start === t) {
      frames.pop()
      const old = stages.pop()!
      change(r.hits, old.before)
      const current = stages.at(-1)!
      if (old.kind !== 'initial') {
        current.label = old.label + ' · ' + current.label
        current.detail = old.detail + current.detail
        current.ruleIds = [...(old.ruleIds ?? []), ...(current.ruleIds ?? [])]
        if (old.kind === 'impact') {
          current.kind = old.kind
          current.loss = old.loss
          current.impulse = old.impulse
        }
      }
      record()
      continue
    }
    // Keep a left-side sample for scrubbing, and the exact pre-event limit for queries.
    const epsilon = Math.min(r.dt / 4, 1e-9 * Math.max(1, next))
    if (next - epsilon > last.t && next - epsilon < next)
      frames.push(w.sample(r.advance(r.dt - epsilon), next - epsilon, phase, r.mode))
    else if (last.t === next) frames.pop()
    t = next
    z = r.state
    const before = w.sample(z, t, phase, r.mode)
    change(r.hits, before)
    record()
  }
  stages.at(-1)!.end = t
  guard(!scene.ground || end, '观察时间内没有落地，请延长时长或检查触发与高度。')
  return explainMachine(w, stages, frames, done)
}
