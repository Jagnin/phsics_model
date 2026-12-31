import { guard, tex, val } from './modBase'
import { linkId, pair, suffix } from './stageSchema'
import { resolvePulley } from './dynModel'
import type { Body, Scene, Link, Frame, Stage, Action, Rule, Contact } from './types'

export interface World {
  bodies: Body[]
  links: Link[]
  loose: Set<string>
  contacts: Contact[]
  pressing: Map<Link, Contact>
  done: Map<string, number>
  origin: Scene
  loss: number
  impulseWork: number
  removedEnergy: number
  hits: number
}
export const rad = (deg: number) => (deg * Math.PI) / 180
export const index = (w: World, id: string) => w.bodies.findIndex((b) => b.id === id)
export const body = (w: World, id: string) => w.bodies[index(w, id)]
export const active = (w: World) => w.links.filter((l) => !w.loose.has(l.id!))
export const rigid = (w: World) => active(w).filter((l) => l.kind === 'rope')
export const pointSpeed = (f: Frame, i: number) => f.values['v' + suffix(i)]
export const extra = (f: Frame, w: World, l: Link) =>
  (l.slack ?? 0) +
  f.values['s' + suffix(index(w, l.a))] -
  (l.ratio ?? 1) * f.values['s' + suffix(index(w, l.b!))]
export const fmtStage = (x: number) => Number(x.toPrecision(6)).toString()

export function createWorld(origin: Scene): World {
  const bodies = origin.bodies.map((b) => ({ ...b, x: b.x ?? 0, y: b.y ?? 0 }))
  const links = (origin.links ?? []).map((l, i) => ({ ...l, id: linkId(l, i) }))
  const loose = new Set<string>()
  const w = {
    origin,
    bodies,
    links,
    loose,
    contacts: structuredClone(origin.contacts ?? []),
    pressing: new Map<Link, Contact>(),
    done: new Map<string, number>(),
    loss: 0,
    impulseWork: 0,
    removedEnergy: 0,
    hits: 0,
  }
  for (const l of links) {
    const a = body(w, l.a),
      b = body(w, l.b!)
    if (l.kind !== 'rope') continue
    guard(b && a.kind === 'rail' && b.kind === 'rail' && a.mass && b.mass, '绳端须为两个有质量的直轨物体。')
    const pivot = resolvePulley(origin, l)
    if (pivot) {
      l.x = pivot.x
      l.y = pivot.y
    } else if (Math.abs(Math.sin(rad(a.angle! - b.angle!))) > 1e-8)
      throw Error('请明确不同方向绳端的初始坐标及滑轮位置。')
    if (l.slack) loose.add(l.id)
    else if (origin.allowSlack && a.speed! - (l.ratio ?? 1) * b.speed! > 1e-11) loose.add(l.id)
  }
  return w
}

/** Map actual end states to new initial data, preserving spring deformation and original rope length. */
export function carry(w: World, f: Frame) {
  let spring = 0
  for (const l of w.links) {
    if (l.kind === 'spring') l.extension = f.values['e' + ++spring]
    if (w.loose.has(l.id!)) l.slack = Math.max(0, extra(f, w, l))
  }
  w.bodies.forEach((b, i) => {
    const p = f.bodies[i]
    b.x = p.x
    b.y = p.y
    b.speed = pointSpeed(f, i)
    if (b.kind === 'free') b.angle = (Math.atan2(p.vy, p.vx) * 180) / Math.PI
  })
}
export function kinetic(w: World) {
  return w.bodies.reduce((t, b) => t + ((b.mass ?? 0) * b.speed! ** 2) / 2, 0)
}

// Generalized velocities of a connected tree are c_i * v_root. Propagate an
// impulse at the root and test whether any string would have to push.
function component(w: World, root: string) {
  const members = new Map<string, number>()
  const reach = (id: string, c: number, parent?: Link): number => {
    guard(!members.has(id), '冲击时的连接成环，约束冲量不唯一。')
    members.set(id, c)
    let m = body(w, id).mass!
    guard(m > 0, '冲击系统必须明确质量。')
    for (const l of rigid(w)) {
      if (l === parent || (l.a !== id && l.b !== id)) continue
      m += reach(l.a === id ? l.b! : l.a, c * (l.ratio ?? 1), l)
    }
    return m
  }
  const mass = reach(root, 1)
  return { members, mass, root }
}

function transmit(w: World, id: string, direction: number, released: string[]) {
  // On the child side the rope impulse is d_child J = M_sub Δv_child.
  // d_child and c_child are signs, so a negative product opens this edge.
  const traverse = (current: string, delta: number, parent?: Link) => {
    for (const l of rigid(w)) {
      if (l === parent || (l.a !== current && l.b !== current)) continue
      const first = l.a === current,
        ratio = l.ratio ?? 1
      const child = first ? l.b! : l.a,
        velocity = delta * ratio
      if (w.pressing.has(l) && velocity * (first ? -ratio : 1) > 0) {
        w.pressing.delete(l)
        w.links = w.links.filter((x) => x !== l)
      } else if (!l.weld && velocity * (first ? -ratio : 1) < 0) {
        guard(w.origin.allowSlack, '冲击会使绳子松弛。请启用 allowSlack 并核对几何条件。')
        w.loose.add(l.id!)
        l.slack = 0
        released.push(l.id!)
      } else traverse(child, velocity, l)
    }
  }
  component(w, id)
  if (direction) traverse(id, Math.sign(direction))
  return component(w, id)
}

function shift(w: World, g: ReturnType<typeof component>, impulse: number) {
  const speed = body(w, g.root).speed! + impulse / g.mass
  for (const [id, c] of g.members) body(w, id).speed = c * speed
}

/** Relative closure speed is va − vb for impact, −va + σvb for a loose link. */
function impact(w: World, a: string, b: string, ratio: number, sign: number, e: number, released: string[]) {
  const u = body(w, a).speed!,
    v = body(w, b).speed!
  const approach = sign * (u - ratio * v)
  guard(approach >= -1e-8, '该冲击的接近方向不成立。')
  const left = transmit(w, a, -sign, released),
    right = transmit(w, b, sign * ratio, released)
  guard(!left.members.has(b), '冲击双方已有刚性或绷紧约束，无法独立施加冲量。')
  const reduced = (left.mass * right.mass) / (left.mass + right.mass)
  const impulse = (1 + e) * Math.max(0, approach) * reduced
  const initial = kinetic(w)
  shift(w, left, -sign * impulse)
  shift(w, right, sign * ratio * impulse)
  if (e === 0) {
    const speed = body(w, a).speed!
    for (const [id, c] of right.members) body(w, id).speed = ratio * c * speed
  }
  const loss = ((1 - e * e) * reduced * approach ** 2) / 2
  const newU = body(w, a).speed!,
    newV = body(w, b).speed!
  const scale = Math.max(1, Math.abs(u), Math.abs(v))
  guard(Math.abs(newU - ratio * newV + e * (u - ratio * v)) <= 1e-8 * scale, '冲击相对速度回代失败。')
  guard(
    Math.abs(left.mass * (newU - u) + ratio * right.mass * (newV - v)) <=
      1e-8 * scale * (left.mass + right.mass),
    '约束冲量平衡校验失败。',
  )
  guard(Math.abs(initial - kinetic(w) - loss) < 1e-8 * Math.max(1, initial), '碰前碰后能量差校验失败。')
  w.loss += loss
  return { impulse, loss, newU, newV, approach, m1: left.mass, m2: right.mass }
}

export type Change = Pick<Stage, 'label' | 'detail' | 'equation' | 'kind' | 'impulse' | 'loss' | 'ruleIds'>
export type Hit =
  | { kind: 'impact'; contact: Contact }
  | { kind: 'press'; contact: Contact }
  | { kind: 'loose' | 'taut' | 'separate'; link: Link }
  | { kind: 'landing' | 'sync' | 'rest'; id: string }
  | { kind: 'rule'; rule: Rule }

export function transition(w: World, hits: Hit[], time: number): { change: Change; end: boolean } {
  const titles: string[] = [],
    details: string[] = [],
    released: string[] = [],
    equations: string[] = []
  const change: Change = { label: '', detail: '', kind: hits[0].kind, ruleIds: [] }
  let end = false
  const rules = hits.flatMap((h) => (h.kind === 'rule' ? [h.rule] : []))
  const touched = new Set<string>()
  for (const hit of hits) {
    if (hit.kind === 'impact' || hit.kind === 'taut') {
      const link = hit.kind === 'impact' ? hit.contact : hit.link
      for (const id of [link.a, link.b!]) {
        for (const m of component(w, id).members.keys()) {
          guard(!touched.has(m), '同一系统出现同时多点冲击。缺少接触先后或材料模型，不能唯一确定碰后速度。')
          touched.add(m)
        }
      }
      if (hit.kind === 'impact') {
        for (const r of w.origin.events ?? [])
          if (
            !w.done.has(r.id) &&
            (!r.after || w.done.has(r.after)) &&
            r.when.kind === 'impact' &&
            pair(r.when.a, r.when.b) === pair(link.a, link.b!)
          )
            rules.push(r)
      }
    }
  }
  for (const h of hits) {
    if (h.kind === 'rest') {
      titles.push(h.id + ' 瞬时静止')
      details.push('速度到零，重新比较驱动力与最大静摩擦力，判断能否保持静止。')
    }
    if (h.kind === 'press') {
      const { a, b } = h.contact
      const bond: Link = { kind: 'rope', a, b, weld: true, id: '__press_' + w.contacts.indexOf(h.contact) }
      w.pressing.set(bond, h.contact)
      w.links.push(bond)
      titles.push(a + ' 推动 ' + b)
      details.push('相对速度为零，后车仍有挤压趋势。令两车加速度相同，计算接触压力，压力不能为负。')
      equations.push(tex`a_1=a_2,\quad F_{\rm c}\geq 0`)
    }
    if (h.kind === 'separate') {
      w.pressing.delete(h.link)
      w.links = w.links.filter((x) => x !== h.link)
      titles.push(h.link.a + ' 与 ' + h.link.b + ' 分离')
      details.push('维持同速将需要相互拉动，解除接触约束。')
    }
    if (h.kind === 'landing') {
      titles.push(h.id + ' 落地')
      const bounce = rules.some((r) =>
        r.actions.some((a) => a.kind === 'bounce' && a.body === h.id && a.restitution > 0),
      )
      if (!bounce) end = true
    }
    if (h.kind === 'sync') {
      const b = body(w, h.id)
      b.speed = b.beltSpeed
      titles.push(h.id + ' 与带同速')
      details.push('相对速度到达零，重新判断静摩擦能否维持共同运动。')
    }
    if (h.kind === 'loose') {
      guard(w.origin.allowSlack, '绳子的张力将为负，请允许松弛或修正模型。')
      w.loose.add(h.link.id!)
      h.link.slack = 0
      titles.push(h.link.id + ' 松弛')
      details.push('保持绷紧将需要负张力，解除绳长约束，两端开始独立运动。')
    }
    if (h.kind === 'taut' || h.kind === 'impact') {
      const isHit = h.kind === 'impact'
      const l = isHit ? h.contact : h.link
      const e = isHit ? h.contact.restitution : 0
      const r = impact(w, l.a, l.b!, isHit ? 1 : (h.link.ratio ?? 1), isHit ? 1 : -1, e, released)
      if (isHit) {
        w.hits++
        if (h.contact.stick) {
          w.links.push({ kind: 'rope', a: l.a, b: l.b, weld: true, id: '__bond_' + w.hits })
          w.contacts = w.contacts.filter((c) => c !== h.contact)
        }
        change.kind = 'impact'
        titles.push(l.a + ' 与 ' + l.b + (h.contact.stick ? ' 粘连' : ' 碰撞'))
      } else {
        w.loose.delete(h.link.id!)
        h.link.slack = 0
        titles.push(h.link.id + ' 重新绷紧')
      }
      change.impulse = (change.impulse ?? 0) + r.impulse
      change.loss = (change.loss ?? 0) + r.loss
      details.push(
        '沿各自轨道正方向，' +
          l.a +
          '、' +
          l.b +
          ' 的新速度为 ' +
          fmtStage(r.newU) +
          '、' +
          fmtStage(r.newV) +
          ' m/s。' +
          (isHit ? '恢复系数为 ' + e + '。' : '按理想无回弹绳处理。') +
          '动能损失 ' +
          fmtStage(r.loss) +
          ' J。',
      )
      equations.push(
        tex`\begin{aligned}J&=\frac{(1+e)u_{\rm rel}}{1/M_1+1/M_2}\\&=\frac{(1+${val(e)})\cdot${val(r.approach)}}{1/${val(r.m1)}+1/${val(r.m2)}}=${val(r.impulse)}\,\mathrm{N\,s}\end{aligned}`,
      )
    }
  }
  const actions: Action[] = rules.flatMap((r) => r.actions)
  const writes = new Set<string>()
  for (const r of rules) {
    w.done.set(r.id, time)
    change.ruleIds!.push(r.id)
  }
  // A cut changes connectivity before external actions at the same instant.
  for (const action of actions)
    if (action.kind === 'cut') {
      const l = w.links.find((l) => l.id === action.link)!
      guard(l && !l.weld, '要切断的连接已经不存在。')
      if (l.kind === 'spring') w.removedEnergy += (l.k! * l.extension! ** 2) / 2
      w.links = w.links.filter((x) => x !== l)
      w.loose.delete(l.id!)
      titles.push('切断 ' + action.link)
      details.push(
        '切断瞬间没有额外冲量，保留物体的位置与速度。' +
          (l.kind === 'spring' ? '移走弹簧时一并移除其储能。' : ''),
      )
    }
  for (const a of actions) {
    if (a.kind === 'cut') continue
    if (a.kind === 'end') {
      end = true
      titles.push('到达终点')
      continue
    }
    const b = body(w, a.body)
    const unique = (key: string) => {
      const field = pair(b.id, key)
      guard(!writes.has(field), '同一时刻重复修改 ' + b.id + ' 的 ' + key + '，请明确先后顺序。')
      writes.add(field)
    }
    const attached = w.links.some((l) => l.a === b.id || l.b === b.id)
    if (a.kind === 'set') {
      guard(b.acceleration === undefined, '已给加速度的物体不能再修改外力。')
      guard(
        b.kind !== 'free' ||
          (a.force === undefined &&
            a.mu === undefined &&
            a.muStatic === undefined &&
            a.beltSpeed === undefined),
        '自由飞行时只能改变 fx 和 fy。',
      )
      guard(a.beltSpeed === undefined || !attached, '相连物体暂不支持传送带。')
      const values: string[] = []
      for (const [k, v] of Object.entries(a))
        if (k !== 'kind' && k !== 'body') {
          unique(k)
          Object.assign(b, { [k]: v })
          const label = (
            {
              force: '沿轨力',
              mu: '动摩擦因数',
              muStatic: '静摩擦因数',
              fx: '水平分力',
              fy: '竖直分力',
              beltSpeed: '带速',
            } as Record<string, string>
          )[k]
          values.push(label + '改为 ' + v + (k.startsWith('mu') ? '' : k === 'beltSpeed' ? ' m/s' : ' N'))
        }
      titles.push(
        b.id +
          (a.force === 0
            ? ' 撤力'
            : a.mu !== undefined
              ? ' 更换表面'
              : a.beltSpeed !== undefined
                ? ' 带速变化'
                : ' 受力变化'),
      )
      details.push(values.join('，') + '。速度连续，按新条件重算加速度。')
    } else if (a.kind === 'impulse') {
      unique('velocity')
      guard(b.kind === 'rail' && b.acceleration === undefined, '冲量只适用于未指定加速度的轨道物体。')
      const initial = kinetic(w)
      const group = transmit(w, b.id, a.impulse, released)
      shift(w, group, a.impulse)
      w.impulseWork += kinetic(w) - initial
      titles.push(b.id + ' 受到冲量')
      details.push(
        '沿轨道给 ' + b.id + ' 的冲量为 ' + a.impulse + ' N·s，按当前相连物体的等效质量计算速度变化。',
      )
      equations.push(tex`\Delta v=J/M=${val(a.impulse / group.mass)}\,\mathrm{m/s}`)
    } else if (a.kind === 'bounce') {
      unique('velocity')
      guard(!attached, '请先解除反弹物体的连接。')
      const initial = kinetic(w)
      if (b.kind === 'rail') b.speed = -b.speed! * a.restitution
      else {
        const vx = b.speed! * Math.cos(rad(b.angle!)),
          vy = -b.speed! * Math.sin(rad(b.angle!)) * a.restitution
        b.angle = (Math.atan2(vy, vx) * 180) / Math.PI
        b.speed = Math.hypot(vx, vy)
      }
      w.loss += initial - kinetic(w)
      titles.push(b.id + ' 反弹')
      details.push('固定挡板改变法向速度，切向速度保持不变。')
      equations.push(tex`v_n^+=-e v_n^-,\quad e=${val(a.restitution)}`)
    } else {
      unique('rail')
      guard(b.kind === 'rail' && !attached, '转轨或飞出前须位于轨道上并解除全部连接。')
      if (w.contacts.some((c) => c.a === b.id || c.b === b.id)) {
        w.contacts = w.contacts.filter((c) => c.a !== b.id && c.b !== b.id)
        details.push(b.id + ' 离开原轨道，原轨道上的碰撞对随之失效。')
      }
      if (a.kind === 'launch') {
        if (b.speed! < 0) b.angle = b.angle! + 180
        b.speed = Math.abs(b.speed!)
        b.kind = 'free'
        delete b.force
        delete b.acceleration
        delete b.mu
        delete b.muStatic
        delete b.beltSpeed
        titles.push(b.id + ' 飞出轨道')
        details.push('离轨瞬间保留切向速度，移除轨道支持力、摩擦力和沿轨牵引力，保留世界坐标下的分力。')
        equations.push(tex`(v_x,v_y)=v(\cos\theta,\sin\theta)`)
      } else {
        b.angle = a.angle
        b.mu = a.mu ?? b.mu
        if (a.mu !== undefined || a.muStatic !== undefined) b.muStatic = a.muStatic
        titles.push(b.id + ' 转入新轨道')
        details.push('按无耗能的短圆弧连接，忽略过渡时间，保留有向速率。新轨道方向 ' + a.angle + '°。')
        equations.push(tex`|v^+|=|v^-|=${val(Math.abs(b.speed!))}\,\mathrm{m/s}`)
      }
    }
  }
  if (released.length) {
    titles.push(released.join('、') + ' 松弛')
    details.push('这些绳段无法传递压缩冲量。')
  }
  change.label = titles.join(' · ')
  change.detail = details.join('')
  if (equations.length) change.equation = equations[0]
  return { change, end }
}
