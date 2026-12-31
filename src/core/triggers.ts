import { guard } from './modBase'
import { suffix } from './stageSchema'
import type { Frame, Rule } from './types'
import type { Interval } from './interval'
import { index, rad, pointSpeed, extra, rigid, type Hit, type World } from './transition'

type Read = (f: Frame) => number
const zero = (x: number, scale = 1) => Math.abs(x) < 1e-10 * Math.max(1, scale)
export function firstChange(
  w: World,
  iv: Interval,
  begin: number,
  limit: number,
  base: Record<string, number>,
) {
  const initial = iv.sample(0)
  const hits: Hit[] = []
  let best = limit
  const eps = 2e-10 * Math.max(1, begin)
  const add = (time: number | undefined, h: Hit) => {
    if (time === undefined || time > limit + eps) return
    guard(time >= -eps, '事件时间早于当前阶段，请检查先后条件。')
    if (time > best + eps) return
    if (time < best - eps) hits.length = 0
    best = Math.min(best, Math.max(0, time))
    hits.push(h)
  }
  const live = (e: Rule) => !w.done.has(e.id) && (!e.after || w.done.has(e.after))
  const pending = (w.origin.events ?? []).filter(live)
  for (const rule of pending)
    if (rule.when.kind === 'time')
      add(rule.when.value + (rule.after ? w.done.get(rule.after)! : 0) - begin, { kind: 'rule', rule })
  const released = iv.firstSlack(0, best)
  if (released) add(released.time, { kind: 'loose', link: rigid(w)[released.index] })
  for (const [l] of w.pressing) {
    const t = iv.firstSeparation(rigid(w).indexOf(l), 0, best)
    if (t !== undefined) add(t, { kind: 'separate', link: l })
  }
  function root(read: Read, direction: -1 | 0 | 1, rate?: Read) {
    return iv.firstRoot(read, 0, best, direction, rate)
  }
  for (const c of w.contacts) {
    if ([...w.pressing.values()].includes(c)) continue
    const i = index(w, c.a),
      j = index(w, c.b)
    const a = w.bodies[i],
      b = w.bodies[j]
    guard(a.kind === 'rail' && b.kind === 'rail' && a.angle === b.angle, '碰撞对需要共线、同正方向的轨道。')
    guard(
      a.acceleration === undefined && b.acceleration === undefined,
      '碰撞物体需要明确受力，不能同时指定加速度。',
    )
    const x = b.x! - a.x!,
      y = b.y! - a.y!,
      u = Math.cos(rad(a.angle!)),
      v = Math.sin(rad(a.angle!))
    guard(zero(x * v - y * u, Math.hypot(x, y)), '碰撞物体不在同一直线上。')
    let gap0 = x * u + y * v - (c.separation ?? 0)
    guard(gap0 >= -eps, '碰撞顺序或间距矛盾，a 必须在 b 后方。')
    if (zero(gap0)) gap0 = 0
    const gap: Read = (f) => gap0 + f.values['s' + suffix(j)] - f.values['s' + suffix(i)]
    const rate: Read = (f) => pointSpeed(f, j) - pointSpeed(f, i)
    if (gap0 === 0 && zero(rate(initial))) {
      if (initial.values['a' + suffix(i)] > initial.values['a' + suffix(j)] + 1e-9) {
        add(0, { kind: 'press', contact: c })
        continue
      }
    }
    const t = gap0 === 0 && rate(initial) < -1e-10 ? 0 : root(gap, -1, rate)
    if (t !== undefined) {
      const approach = -rate(iv.sample(t))
      // A tangential touch without closing speed does not deliver an impulse.
      if (approach > 1e-10) add(t, { kind: 'impact', contact: c })
    }
  }
  for (const l of w.links)
    if (w.loose.has(l.id!)) {
      const i = index(w, l.a),
        j = index(w, l.b!)
      const gap: Read = (f) => extra(f, w, l)
      const rate: Read = (f) => pointSpeed(f, i) - (l.ratio ?? 1) * pointSpeed(f, j)
      const accel = initial.values['a' + suffix(i)] - (l.ratio ?? 1) * initial.values['a' + suffix(j)]
      const immediate =
        (l.slack ?? 0) <= 1e-11 && (rate(initial) < -1e-10 || (zero(rate(initial)) && accel < -1e-9))
      const t = immediate ? 0 : root(gap, -1, rate)
      if (t !== undefined && rate(iv.sample(t)) <= 1e-10) add(t, { kind: 'taut', link: l })
    }
  for (const [i, b] of w.bodies.entries()) {
    if (w.origin.ground && b.kind === 'free') {
      const p = initial.bodies[i]
      guard(p.y >= -eps, '自由飞行起点位于地面以下。')
      if (p.y <= eps && p.vy <= 0) throw Error('自由飞行起点已经在地面，请核对高度与速度方向。')
      const t = root(
        (f) => f.bodies[i].y,
        -1,
        (f) => f.bodies[i].vy,
      )
      if (t !== undefined) add(t, { kind: 'landing', id: b.id })
    }
    if (b.beltSpeed && Math.abs(b.speed! - b.beltSpeed) > 1e-9) {
      const t = root(
        (f) => f.values['relativeSpeed' + suffix(i)],
        0,
        (f) => f.values['a' + suffix(i)],
      )
      if (t !== undefined) add(t, { kind: 'sync', id: b.id })
    } else if (!b.beltSpeed && b.kind === 'rail' && b.mu && Math.abs(b.speed!) > 1e-8) {
      const t = root(
        (f) => pointSpeed(f, i),
        0,
        (f) => f.values['a' + suffix(i)],
      )
      if (t !== undefined) add(t, { kind: 'rest', id: b.id })
    }
  }
  for (const rule of pending) {
    const g = rule.when
    if (g.kind === 'time' || g.kind === 'impact') continue
    const i = index(w, g.body),
      key = suffix(i)
    const state = (f: Frame) => f.bodies[i]
    let read: Read, rate: Read
    if (g.kind === 'x') {
      read = (f) => state(f).x
      rate = (f) => state(f).vx
    } else if (g.kind === 'y') {
      read = (f) => state(f).y
      rate = (f) => state(f).vy
    } else {
      guard(
        w.bodies[i].kind === 'rail',
        '速度、停车和累计沿轨量事件仅适用于轨道物体。飞行段请使用坐标或时间。',
      )
      if (g.kind === 'distance' || g.kind === 'displacement') {
        const k = (g.kind === 'distance' ? 'distance' : 's') + key
        read = (f) => (base[k] ?? 0) + f.values[k]
        rate = g.kind === 'distance' ? (f) => Math.abs(pointSpeed(f, i)) : (f) => pointSpeed(f, i)
      } else {
        read = (f) => pointSpeed(f, i)
        rate = (f) => f.values['a' + key]
      }
    }
    const threshold = g.kind === 'stop' ? 0 : g.value
    const t = root((f) => read(f) - threshold, g.kind === 'stop' ? 0 : (g.direction ?? 0), rate)
    if (t !== undefined) add(t, { kind: 'rule', rule })
  }
  // A loose string does not impose equal speeds. Its guide still bounds both
  // rails, including a possible turn-around between display samples.
  for (const l of w.links)
    if (w.loose.has(l.id!)) {
      const i = index(w, l.a),
        j = index(w, l.b!)
      const a = w.bodies[i],
        b = w.bodies[j]
      const clearance = (read: Read, rate: Read) => {
        guard(
          read(initial) > 0 && root(read, -1, rate) === undefined,
          '松绳端将越过导向点或另一端，需补充新的几何或接触条件。',
        )
      }
      if (l.x !== undefined) {
        for (const [k, sign] of [
          [i, 1],
          [j, -(l.ratio ?? 1)],
        ]) {
          const p = w.bodies[k],
            u = Math.cos(rad(p.angle!)),
            v = Math.sin(rad(p.angle!))
          const x = l.x - p.x!,
            y = l.y! - p.y!
          guard(Math.abs(x * v - y * u) <= 1e-6 * Math.hypot(x, y) + 1e-10, '松绳导向点不在物体轨道上。')
          clearance(
            (f) => sign * (x * u + y * v - f.values['s' + suffix(k)]),
            (f) => -sign * pointSpeed(f, k),
          )
        }
      } else if ((l.ratio ?? 1) === 1 && a.angle === b.angle) {
        const u = Math.cos(rad(a.angle!)),
          v = Math.sin(rad(a.angle!))
        const x = b.x! - a.x!,
          y = b.y! - a.y!
        if (Math.abs(x * v - y * u) < 1e-9)
          clearance(
            (f) => x * u + y * v - f.values['s' + suffix(i)] + f.values['s' + suffix(j)],
            (f) => pointSpeed(f, j) - pointSpeed(f, i),
          )
      }
    }
  return { elapsed: best, hits }
}
