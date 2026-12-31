import { guard } from './modBase'
import { makeInterval } from './interval'
import { forceBalance, explainBoundary } from './stageMath'
import { firstChange } from './triggers'
import { createWorld, active, transition, carry, type Change } from './transition'
import { explainStages, globalFrame } from './stageValues'
import type { Frame, Scene, Stage } from './types'

function combine(a: Change, b: Change): Change {
  if (a.kind === 'initial') return b
  return {
    ...b,
    kind: a.kind === 'impact' ? a.kind : b.kind,
    label: a.label + ' · ' + b.label,
    detail: a.detail + b.detail,
    equation: a.equation ?? b.equation,
    ruleIds: [...(a.ruleIds ?? []), ...(b.ruleIds ?? [])],
    impulse: a.impulse === undefined ? b.impulse : a.impulse + (b.impulse ?? 0),
    loss: a.loss === undefined ? b.loss : a.loss + (b.loss ?? 0),
  }
}

/** Locate the first actual event, accept only its past, and rebuild the constraint graph.
 * Display samples never decide when an impulse or a constraint change happens. */
export function solveStages(scene: Scene) {
  const w = createWorld(scene)
  let start = 0,
    base: Record<string, number> = {},
    before: Frame | undefined,
    final = false
  let change: Change = {
    label: '初始运动',
    detail: '选定沿各轨道的正方向，将重力、外力和连接力投影。每段从上一段的实际末态出发。',
    kind: 'initial',
  }
  const horizon = scene.duration ?? 60
  const stages: Stage[] = [],
    frames: Frame[] = [],
    notes = new Set<string>()
  for (let n = 0; ; n++) {
    guard(n < 80, '事件太密集或重复触发，请缩短观察时长并检查碰撞与绳长条件。')
    const limit = final ? 0 : Math.max(0, horizon - start)
    const local: Scene = {
      domain: 'dynamics',
      question: scene.question,
      title: scene.title,
      bodies: w.bodies,
      links: active(w),
      gravity: scene.gravity,
      duration: Math.max(1e-6, limit),
    }
    const iv = makeInterval(local, !!scene.allowSlack)
    const { elapsed, hits } = final ? { elapsed: 0, hits: [] } : firstChange(w, iv, start, limit, base)
    if (elapsed === 0 && hits.length) {
      guard(
        change.kind !== 'impact' || !hits.some((h) => h.kind === 'impact' || h.kind === 'taut'),
        '同一系统发生瞬时连锁冲击，缺少多点接触定律。',
      )
      const action = transition(w, hits, start)
      change = combine(change, action.change)
      final = action.end
      continue
    }
    const end = start + elapsed,
      phase = stages.length
    const snapshot = structuredClone({
      ...local,
      links: w.links.filter((l) => !l.weld),
      contacts: w.contacts,
      duration: elapsed,
    })
    stages.push({ start, end, scene: snapshot, slack: [...w.loose], before, ...change })
    iv.model.notes.forEach((x) => notes.add(x))
    const count = elapsed
      ? Math.max(8, Math.min(600, Math.ceil(60 * elapsed)), Math.ceil(iv.model.maxOmega * elapsed * 6))
      : 0
    guard(count + frames.length <= 6400, '显示帧数过多，请缩短观察时间。')
    const display = (f: Frame) => globalFrame(w, f, start, phase, base)
    for (let i = 0; i < count; i++) frames.push(display(iv.accept((elapsed * i) / count)))
    // Sample the left limit separately to avoid interpolating across an impulse.
    const epsilon = count ? Math.min(1e-9 * Math.max(1, end), elapsed / (4 * count)) : 0
    const left = hits.length ? display(iv.accept(elapsed - epsilon)) : undefined
    if (left) frames.push(left)
    const raw = iv.accept(elapsed)
    const first = frames.find((f) => f.phase === phase)
    if (first) {
      stages[phase].balance = forceBalance(iv.model, first, start)
      const constant = iv.model.maxOmega === 0 && !iv.stats.stopped.size && !iv.stats.released.size
      stages[phase].condition = explainBoundary(hits, first, { ...raw, t: end }, constant)
    }
    if (!hits.length) {
      frames.push(display(raw))
      break
    }
    // The interval returns the static solution at zero velocity. At a switch,
    // take only discontinuous forces and accelerations from the left side.
    // Coordinates, velocity, work and energy are always evaluated at the exact root.
    if (hits.some((h) => ['loose', 'separate', 'rest', 'sync'].includes(h.kind)) && left) {
      const prior = iv.sample(elapsed - epsilon)
      const values = { ...raw.values }
      for (const k in values) if (/^(a|ax|ay|f|T)\d*$/.test(k)) values[k] = prior.values[k]
      const bodies = raw.bodies.map((b, i) => ({
        ...b,
        ax: prior.bodies[i].ax,
        ay: prior.bodies[i].ay,
        forces: prior.bodies[i].forces,
      }))
      before = display({ ...raw, bodies, values })
    } else before = display(raw)
    base = before.values
    carry(w, raw)
    const action = transition(w, hits, end)
    final = action.end
    change = action.change
    start = end
  }
  guard(
    final || scene.duration !== undefined,
    '在 60 s 搜索范围内未达到终止条件，请检查方向、初速度或指定观察时长。',
  )
  if (scene.ground && !final) throw Error('在观察时长内尚未落地，请延长时间或核对飞出条件。')
  const missing = scene.events?.filter((r) => !w.done.has(r.id)) ?? []
  if (missing.length) notes.add('观察期间未触发的规则为 ' + missing.map((r) => r.id).join('、') + '。')
  if (w.bodies.some((b) => b.kind === 'free') && scene.bodies.some((b) => b.kind === 'rail'))
    notes.add('沿轨位移与路程只累计轨道段。水平与竖直位移从初始位置算起。')
  if (scene.contacts?.length)
    notes.add('只对声明的碰撞对检测接触。按质点中心间距判断碰撞，图标大小不代表物体尺寸。')
  return explainStages(w, stages, frames, notes)
}
