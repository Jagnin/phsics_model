import type { Action, Body, Rule, Scene, Trigger } from './types'
import { Readings, type Reading } from './parseQuantities'
import { alongForce, coefficient, collection, requireKnown, signed } from './parseActors'
import { stageTargets } from './parseStageTargets'
import { explicitPhase } from './parsePhase'

const launch = /滑出|飞出|冲出|离轨|飞离|脱离轨道|离开(?:桌面|台面|平台|轨道|水平面|边缘)/
const edge = /桌边|桌沿|边缘|台边|桌面末端|轨道末端|平台末端/
const cut = /剪断|切断|割断|断开|剪去|剪开|剪绳/
const remove = /撤去|撤掉|撤销|取消|停止(?:施力|作用|拉动|推力)|移去|去掉/
const turn = /转入|进入|滑上|滑入|过渡到|转为|接入|换到/
const hit = /碰撞|相撞|正碰|碰上|追撞/
const change = /改为|改成|换成|变为|改受|改用|变成|换为|改施|开始施加|突然受到|突然施加/
const stop =
  /停下时|第一次停止|首次停止|速度首次为零|速度减至零|恰好停止|停下后|直到停(?:止|下)|直至停(?:止|下)|到停(?:止|下)|最终停(?:止|下)|最后停(?:止|下)/
const bounce = /反弹|弹回|回弹/
const finish = /结束观察|观察结束|终止|停止计时|计时结束/
const surfaces = /光滑|无摩擦|摩擦因数|摩擦系数|粗糙/
const names = /[A-H甲乙丙丁戊己庚辛]/g

function hasAction(text: string) {
  return (
    [launch, remove, cut, change, bounce, turn, finish].some((pattern) => pattern.test(text)) ||
    /施加|冲量|开始受|改拉|撤力|受到|改向|刹车|制动|改用/.test(text)
  )
}

// An object can be given its speed right at the edge. In this case the edge
// is an initial position, not a second stage preceded by motion on a track.
function startsInFlight(text: string, q: Readings) {
  const launchPoint = text.search(/飞出|水平(?:向右|方向)?滑出/)
  if (
    launchPoint < 0 ||
    !/水平(?:向右|方向)?(?:飞出|滑出)|水平(?:初)?速度.{0,14}飞出|水平以.{1,18}飞出/.test(text)
  )
    return false
  const before = text.slice(0, launchPoint)
  if (
    /静止|先|再|到达|冲到|运动|滑行|滑动|行驶|行进|加速|减速|初始位置|滑至|经(?:过)?[\d.]|摩擦|粗糙|传送带|撤|弹簧|相连|连接|冲量/.test(
      before.replace(/重力加速度/g, ''),
    )
  )
    return false
  const readings = q.list()
  if (readings.some((r) => r.dim === 'time' && r.start < launchPoint)) return false
  if (readings.filter((r) => r.dim === 'length').length > 1) return false
  return readings.filter((r) => r.dim === 'speed').length === 1
}

export function isStaged(text: string, q: Readings) {
  const readings = q.list()
  const times = readings.filter((i) => i.dim === 'time')
  const masses = readings.filter((i) => i.dim === 'mass')
  if (/电阻|电源|电路|折射率|透镜|绝热|杠杆|滑轮组/.test(text)) return false
  if (
    explicitPhase(text) &&
    (times.length > 0 || masses.length > 2 || /第.+次碰|第.+次相撞|碰(?:撞)?前/.test(text))
  )
    return true
  if (q.has('impulse') || cut.test(text) || remove.test(text) || /传送带|带速|余绳|松弛/.test(text))
    return true
  if (hit.test(text) && (masses.length > 2 || /连环|多次|依次碰/.test(text))) return true
  if (/斜拉|斜向|仰角|俯角|向右上|向右下/.test(text) && q.has('force') && q.has('angle') && !/抛/.test(text))
    return true
  if (
    launch.test(text) &&
    /运动|桌边|滑行|距.{0,6}边|滑出|离轨|飞离|冲出|轨道|滑块|冲到/.test(text) &&
    !startsInFlight(text, q)
  )
    return true
  if (bounce.test(text) || finish.test(text) || stop.test(text) || change.test(text)) return true
  if (turn.test(text) && /水平|坡|斜面/.test(text) && (/再|之后|后|接着|然后/.test(text) || q.has('length')))
    return true
  if (times.length > 1 && (hasAction(text) || q.has('force') || q.has('mu'))) return true
  if (/(?:碰撞|相撞)(?:时|后)/.test(text) && hasAction(text.split(/(?:碰撞|相撞)(?:时|后)/).at(-1)!))
    return true
  return false
}

type Anchor = {
  start: number
  end: number
  r?: Reading
  kind: Trigger['kind'] | 'horizon'
  relative?: boolean
  edge?: boolean
  pair?: string[]
  subject?: string
}

function identify(words: string): string[] {
  return [...new Set(words.replace(/N[·*⋅]?s|km\/h|[a-zA-Z]{2,}|[\d.]+N|力F/g, '').match(names) ?? [])]
}

// Triggers are discovered independently of the actions they precede. A time in a question
// or total-time clause is a horizon, not a change in physical state.
function anchors(text: string, q: Readings, leaves: boolean) {
  const points: Anchor[] = []
  const consumed = new Set<Reading>()
  const numbers = q.list()
  const add = (r: Reading, kind: Anchor['kind'], opts: Partial<Anchor> = {}) => {
    points.push({ start: r.start, end: r.end, r, kind, ...opts })
    consumed.add(r)
  }
  for (const r of numbers) {
    const before = r.before.split(/[,;。]/).at(-1)!
    const after = r.after.split(/[,;。]/)[0]
    if (r.dim === 'time') {
      const relative =
        /再(?:经|经过|过|运动|滑行|行驶|作用|观察|继续)?$|继续(?:运动|滑行|行驶|作用|观察)?$|又(?:过|经|运动)?$|此后(?:经过|过)?$/.test(
          before,
        )
      const total = /观察时长|总时长|共计|共观察|共运动|总时间|全程|记录到|总共|观察至|计时到|观察到/.test(
        before,
      )
      const target = /(?:求|问|计算|确定)/.test(before) && !hasAction(after)
      add(r, total || target ? 'horizon' : 'time', { relative })
    }
    if (r.dim === 'length') {
      if (
        leaves &&
        ((edge.test(before) && /距|离|到|还有|剩余/.test(before)) ||
          (edge.test(after) && /距|离|距桌|距台/.test(before)) ||
          (/桌面长|桌长|台面长|平台长|轨道长/.test(before) && /从左端|从起点|从一端/.test(text)))
      ) {
        const at = text.search(launch)
        if (at < 0) throw new Error('请说明到达边缘后是否离轨。')
        add(r, 'distance', { start: at, end: at, edge: true })
      } else if (/位移(?:达到|为|等于|到)?$/.test(before)) add(r, 'displacement')
      else if (/(?:距离|距|离)(?:墙|挡板|墙壁|墙面)$/.test(before) && bounce.test(text))
        add(r, 'distance', { start: text.search(bounce), end: text.search(bounce) })
      else if (
        /(?:行驶|滑动|滑行|运动|走过|经过|移动|路程|行进|前进|下滑|上滑)(?:了|累计|达到|满|到)?$/.test(
          before,
        ) &&
        /时|后|便|立即|就|进入|转入|再/.test(r.after)
      )
        add(r, 'distance')
      else if (/(?:当|到达|达到|经过|到|运动到).*(?:坐标)?[xy]$/.test(before))
        add(r, before.endsWith('x') ? 'x' : 'y')
    }
    if (
      r.dim === 'speed' &&
      /(?:速度|速率)(?:达到|减至|增加到|增至|降至|为|增大到|减小到|升至|变成)$/.test(before) &&
      !/初速/.test(before)
    )
      add(r, 'speed')
  }
  const stopped = text.match(stop)
  if (stopped?.index !== undefined)
    points.push({ start: stopped.index, end: stopped.index + stopped[0].length, kind: 'stop' })
  for (const match of text.matchAll(
    /([A-H甲乙丙丁戊己庚辛])(?:与|和|撞上)([A-H甲乙丙丁戊己庚辛])(?:发生)?(?:碰撞|相撞|正碰)?(?:后|时|瞬间)/g,
  )) {
    if (!hasAction(text.slice(match.index! + match[0].length).split(/[。;]/)[0])) continue
    points.push({
      start: match.index!,
      end: match.index! + match[0].length,
      kind: 'impact',
      pair: [match[1], match[2]],
    })
  }
  points.sort((a, b) => a.start - b.start)
  for (const [i, a] of points.entries()) {
    if (a.kind === 'time') {
      const following = text.slice(a.end, points[i + 1]?.start).split(/求|问|计算/)[0]
      if (
        !hasAction(following) &&
        !numbers.some(
          (r) =>
            r.start >= a.end &&
            r.start < (points[i + 1]?.start ?? Infinity) &&
            ['force', 'mu', 'impulse'].includes(r.dim),
        )
      )
        a.kind = 'horizon'
    }
    if (a.r && !a.edge) a.subject = identify(a.r.before.split(/[,;。]/).at(-1)!).at(-1)
  }
  return { points, consumed }
}

function actor(scene: Scene, words: string, fallback?: string): Body {
  const ids = identify(words)
  if (ids.length > 1) throw new Error('一个动作同时提到了多个物体，请明确每个条件对应的对象。')
  const name = ids[0] ?? fallback
  if (name) {
    const body = scene.bodies.find((b) => b.id === name)
    if (!body) throw new Error('事件中未找到物体“' + name + '”，请检查编号。')
    return body
  }
  if (scene.bodies.length === 1) return scene.bodies[0]
  throw new Error('有多个物体，请标明事件或动作针对哪一个物体。')
}

function condition(point: Anchor, scene: Scene): Trigger {
  const { kind, r } = point
  if (kind === 'time') return { kind, value: r!.value }
  if (kind === 'impact') {
    const pair = scene.contacts?.find((c) => point.pair?.includes(c.a) && point.pair.includes(c.b))
    if (!pair) throw new Error('指定的碰撞双方必须在轨道上相邻。')
    return { kind, a: pair.a, b: pair.b }
  }
  if (kind === 'horizon') throw new Error('观察终点不能作为事件。')
  const body = actor(scene, '', point.subject).id
  if (kind === 'stop') return { kind, body }
  if (kind === 'distance' && r!.value <= 0) throw new Error('路程触发值必须大于零。')
  return { kind, body, value: r!.value }
}

function commands(scene: Scene, row: string, q: Readings, event: Anchor): Action[] {
  const actions: Action[] = []
  const words = row.split(/求|计算|问/)[0]
  if (cut.test(words)) {
    const category = /(?:剪断|切断|断开|剪去|割断)(?:的)?弹簧/.test(words) ? 'spring' : 'rope'
    const links = scene.links?.filter((l) => l.kind === category)
    if (!links || links.length !== 1 || !links[0].id) throw new Error('请核对待断开的连接，必须能唯一确定。')
    actions.push({ kind: 'cut', link: links[0].id })
  }
  const f = q.one('force'),
    imp = q.one('impulse')
  if (/冲量/.test(words) && !imp) throw new Error('请写出冲量的数值与单位 N·s，不能用力的单位 N 代替。')
  const mu = q.take('mu'),
    muStatic = q.take('muStatic')
  const isTurn = turn.test(words) && /斜面|坡道|水平面|水平轨道|平直|水平段/.test(words)
  const clear = remove.test(words) || /撤力/.test(words)
  const changesSurface = surfaces.test(words)
  if (
    launch.test(words) ||
    bounce.test(words) ||
    isTurn ||
    f ||
    imp ||
    clear ||
    changesSurface ||
    q.has('speed')
  ) {
    const b = actor(scene, words, event.subject)
    const body = b.id
    const prior = scene.events?.flatMap((e) => e.actions).filter((a) => 'body' in a && a.body === body) ?? []
    const previousTurn = prior.findLast((a) => a.kind === 'turn')
    const slope = previousTurn?.angle ?? b.angle ?? 0
    if (imp) {
      if (!b.mass) throw new Error('冲量作用需要物体质量（kg）。')
      if (!/冲量/.test(words) || /斜向|竖直/.test(words)) throw new Error('请给出沿轨道的冲量及方向。')
      if (!/向左|向右|朝左|朝右|向上|向下|正方向|负方向|正向|负向|[+-][\d.]+/.test(words))
        throw new Error('冲量是矢量，请注明方向或写出正负号。')
      actions.push({ kind: 'impulse', body, impulse: signed(imp.value, words, slope) })
    }
    if (isTurn && (slope !== 0 || !/水平|平直/.test(words))) {
      const level = /水平|平直/.test(words)
      const angle = level ? 0 : requireKnown(q.take('angle'), '新轨道倾角')
      if (!level && !/上坡|下坡|向上|向下|上滑|下滑/.test(words))
        throw new Error('请明确转入的是上坡还是下坡。')
      if (!/光滑|平滑|无能量损失|无损/.test(words)) throw new Error('请确认是无损平滑衔接。')
      if (mu === undefined && !/光滑|无摩擦/.test(words)) throw new Error('请给出新轨道的摩擦条件。')
      actions.push({
        kind: 'turn',
        body,
        angle: /下坡|向下|下滑/.test(words) ? -angle : angle,
        mu: mu ?? 0,
        muStatic: muStatic ?? mu ?? 0,
      })
    } else if (mu !== undefined || muStatic !== undefined || changesSurface) {
      if (mu === undefined && !/光滑|无摩擦/.test(words)) throw new Error('请给出改变后的动摩擦因数。')
      actions.push({ kind: 'set', body, mu: mu ?? 0, muStatic: muStatic ?? mu ?? 0 })
    }
    if (clear || f) {
      if (f && !b.mass) throw new Error('改变外力需要质量。')
      if (b.acceleration !== undefined) throw new Error('阶段变力题需要直接给各段受力，不能预设加速度。')
      const lastForce = prior.findLast(
        (a) => a.kind === 'set' && (a.force !== undefined || a.fx !== undefined || a.fy !== undefined),
      )
      const previous = lastForce?.kind === 'set' ? lastForce : b
      const magnitude = Math.hypot(previous.force ?? 0, previous.fx ?? 0, previous.fy ?? 0)
      if (clear && !magnitude) throw new Error('找不到被撤去的外加力。')
      const replacing = change.test(words) || (/施加|改施|换成/.test(words) && clear)
      if (clear && f && !replacing && Math.abs(magnitude - Math.abs(f.value)) > 1e-8 * Math.max(1, magnitude))
        throw new Error('指定撤去的力与现有外力不一致。')
      if (f && magnitude && !clear && !replacing)
        throw new Error('请明确是否替换原外力。若同时施加多个力，请改用合成后的带符号数值。')
      const next = f && (!clear || replacing) ? alongForce(f, slope, q.take('angle')) : {}
      actions.push({ kind: 'set', body, force: 0, fx: 0, fy: 0, ...next })
    }
    if (q.has('speed')) {
      if (!/带速|传送带/.test(words) || b.beltSpeed === undefined)
        throw new Error('事件不能凭空改变速度，请给出冲量或明确改变的是带速。')
      actions.push({ kind: 'set', body, beltSpeed: signed(q.take('speed')!, words, slope) })
    }
    if (launch.test(words)) actions.push({ kind: 'launch', body })
    if (bounce.test(words))
      actions.push({
        kind: 'bounce',
        body,
        restitution: coefficient(words, q.take('restitution')).restitution,
      })
  }
  if (finish.test(words) || (!actions.length && event.kind === 'stop' && scene.duration === undefined))
    actions.push({ kind: 'end' })
  q.done()
  if (!actions.length) throw new Error('未识别到明确的阶段动作，请注明是撤力、切绳、施加冲量还是离轨等。')
  return actions
}

export function parseStages(question: string, text: string, q: Readings): Scene {
  const physics = text.replace(/(?:不计|忽略|不考虑|无)(?:空气)?阻力|(?:空气)?阻力(?:不计|忽略)/g, '')
  if (/阻力|风速|斜碰|旋转|滚动|磁场|电场|机械效率|爆炸|落地后|反复|每次.{0,8}冲量|周期性/.test(physics))
    throw new Error('该阶段包含本地文字解析不支持的连续变化或接触条件。')
  const gravity = q.take('gravity')
  const leaves = launch.test(text)
  const chain = hit.test(text) && !/撞墙|墙壁|挡板/.test(text)
  const { points, consumed } = anchors(text, q, leaves)
  const limits = points.filter((a) => a.kind === 'horizon')
  const events = points.filter((a) => a.kind !== 'horizon')
  const triggered = events.length > 0
  if (limits.length > 1) throw new Error('存在多个未分配的时间，请明确总时长和各事件时刻。')
  const total = limits[0]
  let duration = total?.r?.value
  if (total?.relative) {
    if (!events.length) throw new Error('无法确定继续运动的起点，请给出总时长。')
    duration = undefined
  }
  const ground = leaves && /落地|落到地面|到达地面/.test(text)
  const firstImpactOnly =
    chain &&
    !triggered &&
    !total &&
    explicitPhase(text) &&
    q.list().filter((r) => r.dim === 'mass').length === 2 &&
    !/第(?![一1]次).+次/.test(text)
  if (
    duration === undefined &&
    !total?.relative &&
    !ground &&
    explicitPhase(text) &&
    events.length &&
    events.every((e) => e.kind === 'time')
  ) {
    duration = events.reduce((t, e) => (e.relative ? t : 0) + e.r!.value, 0)
  }
  if (
    !triggered &&
    (remove.test(text) ||
      change.test(text) ||
      cut.test(text) ||
      q.has('impulse') ||
      leaves ||
      bounce.test(text))
  )
    throw new Error('仅有单一阶段的条件，请补充动作发生的时刻、位置或路程。')
  if (
    duration === undefined &&
    !firstImpactOnly &&
    !ground &&
    !finish.test(text) &&
    !total?.relative &&
    events.at(-1)?.kind !== 'stop'
  )
    throw new Error('请注明从初始时刻算起的总观察时间，或明确结束事件。')
  if (duration !== undefined && duration <= 0) throw new Error('总时长应大于零。')
  const boundary = events[0]?.start ?? text.length
  const startText = text.slice(0, boundary)
  if (cut.test(startText) || remove.test(startText) || change.test(startText))
    throw new Error('动作触发条件不明确，请先写时间或位置，再写动作。')
  const all = q.drain().filter((r) => !consumed.has(r))
  const initial = new Readings(all.filter((r) => r.start < boundary || (chain && r.dim === 'restitution')))
  // A labelled hanging layout needs a finite travel bound, even when the final point
  // is written as “continue for N seconds”. Convert only a fully timed chain.
  let layoutTime = duration
  if (total?.relative && events.every((p) => p.kind === 'time')) {
    layoutTime = events.reduce((t, p) => (p.relative ? t : 0) + p.r!.value, 0) + total.r!.value
  }
  const scene = collection(question, startText, initial, layoutTime, gravity, leaves, chain, text)
  scene.duration = duration
  initial.done()
  if (ground) scene.ground = true
  if (firstImpactOnly && scene.contacts?.length === 1) {
    const { a, b } = scene.contacts[0]
    scene.events = [{ id: 'finish', when: { kind: 'impact', a, b }, actions: [{ kind: 'end' }] }]
  }
  if (triggered) scene.events = []
  let previous = 0,
    previousId: string | undefined
  for (const [i, event] of events.entries()) {
    const end = events[i + 1]?.start ?? text.length
    const region = text.slice(event.end, end)
    const data = new Readings(
      all.filter((r) => r.start >= event.end && r.start < end && !(chain && r.dim === 'restitution')),
    )
    const when = condition(event, scene)
    const actions = commands(scene, region, data, event)
    const rule: Rule = { id: 'E' + (i + 1), when, actions }
    if (event.relative) {
      if (!previousId) throw new Error('请说明相对时间从哪一事件开始。')
      rule.after = previousId
    }
    if (when.kind !== 'time' && previousId) rule.after = previousId
    if (when.kind === 'distance' && previousId && event.r!.start > events[i - 1].start) {
      const phrase = event.r!.before.split(/[,;。]/).at(-1)!
      if (/再|继续|又/.test(phrase)) {
        const earlier = scene.events!.at(-1)?.when
        if (earlier?.kind !== 'distance' || earlier.body !== when.body)
          throw new Error('请把后续路程写成从初始时刻开始累计的路程。')
        when.value += earlier.value
      } else if (!/累计|起点|初始|总路程/.test(phrase))
        throw new Error('请明确后续路程是否从起点算起，例如“累计滑行6m后”。')
    }
    if (when.kind === 'time') {
      if (when.value <= 0) throw new Error('事件时刻须晚于起点。')
      if (i > 0 && !event.relative && /^后/.test(event.r!.after) && !/(?:t|时刻|第)$/.test(event.r!.before))
        throw new Error('后续时间有歧义，请写“总时刻 t=…”或“再过…”。')
      const absolute = (event.relative ? previous : 0) + when.value
      if (!event.relative && absolute <= previous)
        throw new Error('事件绝对时间应依次增大；相对时间请写“再过”。')
      if (duration !== undefined && absolute > duration)
        throw new Error('事件晚于要求的终点，请检查时刻和总时长。')
      previous = absolute
    }
    scene.events!.push(rule)
    previousId = rule.id
  }
  if (total?.relative)
    scene.events!.push({
      id: 'finish',
      after: previousId,
      when: { kind: 'time', value: total.r!.value },
      actions: [{ kind: 'end' }],
    })
  if (!triggered && scene.bodies.some((b) => b.beltSpeed !== undefined)) scene.title = '传送带与摩擦'
  if (!triggered && scene.bodies.some((b) => b.fy !== undefined)) scene.title = '斜向力作用下的直线运动'
  if (events.length && scene.links?.length) scene.title = '约束变化 · 布局示意'
  if (leaves && !scene.events?.some((r) => r.actions.some((a) => a.kind === 'launch')))
    throw new Error('请给出离开轨道的时刻或到边缘的路程。')
  stageTargets(scene, text)
  return scene
}
