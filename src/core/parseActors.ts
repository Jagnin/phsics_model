import type { Body, Contact, Scene } from './types'
import { Readings, type Reading } from './parseQuantities'
import { railPair } from './parseGroups'

export function requireKnown<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error('请补充' + label + '。')
  return value
}

const left = /向左|朝左|往左|沿负方向|负向/
const right = /向右|朝右|往右|沿正方向|正向/
const up = /向上|上滑(?!块)|上行|上坡|上冲/
const down = /向下|下滑|下行|下坡|滑下/

export function signed(value: number, words: string, angle = 0) {
  const reverse = left.test(words) || (angle > 0 && down.test(words)) || (angle < 0 && up.test(words))
  const forward = right.test(words) || (angle > 0 && up.test(words)) || (angle < 0 && down.test(words))
  if ((forward && (reverse || value < 0)) || /反向|反方向|与速度相反/.test(words))
    throw new Error('方向有歧义，请明确向左、向右或沿坡方向，并检查数值符号。')
  return reverse ? -Math.abs(value) : value
}

function context(r: Reading) {
  return (
    r.before.split(/[,;。]|并|受到|受|施加|改为/).at(-1)! + r.after.split(/[,;。]|并|受到|受|施加|改为/)[0]
  )
}
export function alongForce(f: Reading, angle: number, tilt?: number) {
  const words = context(f)
  if (/阻力|摩擦力|支持力|重力|张力|合力|合外力/.test(words))
    throw new Error('请明确给出外加恒力，摩擦力等由模型单独计算。')
  if (tilt !== undefined) {
    if (angle || !(tilt > 0 && tilt < 90) || !/斜向|斜上|斜下|仰角|俯角|向[左右]?[上下]/.test(words))
      throw new Error('斜向力请给出与水平面的锐角及向上或向下的方向。')
    const direction = /向[左右]?下|斜下|俯角/.test(words) ? -1 : 1
    const rad = (tilt * Math.PI) / 180
    return { fx: signed(f.value, words) * Math.cos(rad), fy: direction * Math.abs(f.value) * Math.sin(rad) }
  }
  if ((!angle && /斜向|斜拉|竖直|向上|向下/.test(words)) || (angle && !/沿坡|沿斜面|顺坡/.test(words))) {
    throw new Error('请写清外力相对轨道的方向，斜拉力还需角度以计算垂直分力。')
  }
  return { force: signed(f.value, words, angle) }
}

export function coefficient(text: string, e?: number) {
  const sticky = /黏在一起|粘在一起|黏连|粘连|粘住|黏住/.test(text)
  const partial = /部分弹性|半弹性|不完全弹性|非完全弹性/.test(text)
  const elastic = !partial && /完全弹性|(?<!非)弹性(?:正)?碰撞/.test(text)
  const inelastic = sticky || /完全非弹性/.test(text)
  if (
    (inelastic && elastic) ||
    (e !== undefined && (e < 0 || e > 1 || (elastic && e !== 1) || (inelastic && e !== 0)))
  )
    throw new Error('恢复系数应在 0 和 1 之间，并与碰撞类型一致。')
  const restitution = requireKnown(
    e ?? (elastic ? 1 : inelastic ? 0 : undefined),
    '碰撞恢复系数，或明确完全弹性、完全非弹性碰撞',
  )
  return { restitution, ...(sticky ? { stick: true } : {}) }
}

/** Assign material properties to declared neighbouring pairs. Never extrapolate a property
 * stated for just A and B to a different contact (B and C). */
function materials(text: string, q: Readings) {
  const coefficients = q.all('restitution')
  const pairs = new Map<string, ReturnType<typeof coefficient>>()
  const key = (a: string, b: string) => [a, b].sort().join('/')
  const fallback: string[] = []
  const shared: number[] = []
  for (const m of text.matchAll(/[^,;。]+/g)) {
    const part = m[0]
    if (!/弹性|粘在|黏在|粘连|黏连|粘住|黏住|恢复系数/.test(part)) continue
    const e = coefficients.filter((r) => r.start >= m.index! && r.start < m.index! + part.length)
    if (e.length > 1) throw new Error('请在不同分句中标明各对物体的恢复系数。')
    const names = [...part.matchAll(/([A-H甲乙丙丁戊己庚辛])(?:与|和|跟|撞上)([A-H甲乙丙丁戊己庚辛])/g)]
    if (!names.length) {
      fallback.push(part)
      if (e[0]) shared.push(e[0].value)
      continue
    }
    if (names.length !== 1) throw new Error('请逐对说明碰撞条件。')
    const k = key(names[0][1], names[0][2])
    if (pairs.has(k)) throw new Error('同一对物体被重复指定碰撞性质。')
    pairs.set(k, coefficient(part, e[0]?.value))
  }
  if (shared.length > 1 || (pairs.size && fallback.length))
    throw new Error('请按相邻物体逐对指定恢复系数，或只给出一个公共的碰撞性质。')
  return (bodies: Body[]) => {
    const uniform = pairs.size ? undefined : coefficient(fallback.join(','), shared[0])
    if (!uniform && pairs.size !== bodies.length - 1) throw new Error('请补充所有相邻物体之间的碰撞性质。')
    return bodies.slice(1).map((b, i) => {
      const a = bodies[i]
      if (b.x === a.x) throw new Error('初位置重合，请给出碰前各质点的初位置。')
      return {
        a: a.id,
        b: b.id,
        ...requireKnown(uniform ?? pairs.get(key(a.id, b.id)), a.id + ' 与 ' + b.id + ' 的碰撞性质'),
      }
    })
  }
}

function railBody(
  id: string,
  text: string,
  q: Readings,
  sharedSmooth: boolean,
  multi: boolean,
  launches: boolean,
): Body {
  const mass = q.take('mass')
  const mu = q.take('mu'),
    muStatic = q.take('muStatic')
  const belt = /传送带/.test(text)
  const smooth = sharedSmooth || /光滑|无摩擦|忽略摩擦|不计摩擦/.test(text)
  const slope = /斜坡|斜面|坡道/.test(text)
  const degrees = q.take('angle')
  const f = q.one('force')
  const acceleration = q.take('acceleration')
  let angle = 0
  if (slope) {
    const tilt = requireKnown(degrees, '斜面的倾角')
    if (!(tilt > 0 && tilt < 90)) throw new Error('斜面倾角须在 0° 与 90° 之间。')
    if (up.test(text) && down.test(text))
      throw new Error('坡道方向不清，请分别注明初速和拉力相对斜面的方向。')
    angle = up.test(text) ? tilt : -tilt
  } else if (degrees !== undefined && !f) throw new Error('角度没有对应的斜面或外力。')
  const external = f ? alongForce(f, angle, slope ? undefined : degrees) : {}
  const speeds = q.all('speed')
  let beltSpeed: number | undefined
  if (belt) {
    const index = speeds.findIndex((s) =>
      /带速|(?:传送带|带面)(?:的)?(?:以|速度|沿|向|向左|向右|以恒定速度|向右以|向左以)?$/.test(s.before),
    )
    if (index < 0 || mu === undefined || !mass) throw new Error('传送带需给出带速、物体质量和动摩擦因数。')
    const item = speeds.splice(index, 1)[0]
    beltSpeed = signed(item.value, context(item), angle)
  }
  if (speeds.length > 1) throw new Error(id + ' 的初速度不唯一，请按物体分开说明。')
  const speedToken = speeds[0]
  const still = /静止|初速(?:度)?(?:为|是|=)?零|由静止/.test(text)
  if (still && speedToken?.value) throw new Error(id + ' 的初速度与静止条件矛盾。')
  if (smooth && (mu || muStatic || /粗糙/.test(text))) throw new Error('光滑条件与摩擦信息不一致。')
  if (!smooth && mu === undefined && acceleration === undefined && !/匀速直线|匀速运动/.test(text))
    throw new Error('请注明接触面光滑或给出摩擦因数。')
  if (!slope && !/水平|桌面|台面|平台|直线|平直|冰面|平地|传送带/.test(text) && !multi)
    throw new Error('请注明物体在水平轨道或斜面上运动。')
  if ((multi || f) && mass === undefined) throw new Error('请给出' + id + '的质量（kg）。')
  if (acceleration !== undefined && (f || mu !== undefined || multi || belt))
    throw new Error('不能同时指定加速度和受力或碰撞约束。')
  const speed = still
    ? 0
    : signed(requireKnown(speedToken?.value, id + '的初速度或从静止开始'), context(speedToken!), angle)
  let x: number | undefined, y: number | undefined
  for (const length of q.all('length')) {
    const before = length.before.split(/[,;。]/).at(-1)!
    if (/高度|离地|距地|桌高|初始高|台高|高$|纵坐标|y$/.test(before) || /^高/.test(length.after)) {
      if (y !== undefined) throw new Error('存在多个高度条件，请明确初始高度。')
      y = length.value
    } else if (/位置|坐标|x$/.test(before)) {
      if (x !== undefined) throw new Error('同一物体只能有一个初位置。')
      x = length.value
    } else throw new Error('请明确长度是物体初始位置、离地高度，还是触发事件的路程。')
  }
  if (multi && x === undefined) throw new Error('请明确' + id + '的初位置 x（m）。')
  if (launches && (!(y !== undefined && y > 0) || (slope && !/初始高|起点高|初始位置|起点离地/.test(text))))
    throw new Error('离轨题须给出初始离地高度，倾斜轨道请注明起点高度。')
  q.done()
  return { id, kind: 'rail', mass, mu, muStatic, speed, angle, acceleration, beltSpeed, x, y, ...external }
}

function name(clause: string, index: number) {
  return (
    clause.match(/(?:^|[,:。;]|小车|物体|物块|滑块|小球|砝码)([A-H甲乙丙丁戊己庚辛])/)?.[1] ||
    String.fromCharCode(65 + index)
  )
}

export function collection(
  question: string,
  text: string,
  q: Readings,
  duration: number | undefined,
  gravity: number | undefined,
  launches: boolean,
  chain: boolean,
  allText: string,
): Scene {
  if (/悬挂|悬吊/.test(text)) {
    const t = requireKnown(duration, '剪绳题的总观察时长')
    const time: Reading = { dim: 'time', value: t, before: '', after: '', start: 0, end: 0 }
    const params = q.drain()
    if (gravity !== undefined) params.push({ ...time, dim: 'gravity', value: gravity })
    const slack = params.filter(
      (r) => r.dim === 'length' && /余绳|余量|松弛量|松弛长度|初始松弛|绳长多出/.test(r.before.slice(-7)),
    )
    if (slack.length > 1 || (slack[0] && slack[0].value < 0))
      throw new Error('请给出一个非负的初始余绳长度。')
    if (/松弛|余绳/.test(text) && !slack.length && !/允许.{0,4}松弛/.test(text))
      throw new Error('请说明初始余绳的长度。')
    const assembly = railPair(
      question,
      text.replace(/松弛|不可伸长/g, '约束'),
      new Readings([...params.filter((r) => r !== slack[0]), time]),
    )
    assembly.links?.forEach((link, i) => {
      link.id = 'L' + (i + 1)
    })
    if (slack[0] || /允许.{0,4}松弛/.test(text)) {
      assembly.allowSlack = true
      assembly.links![0].slack = slack[0]?.value ?? 0
    }
    return assembly
  }
  if (/弹簧|绳|滑轮|悬挂|相连/.test(text)) throw new Error('请用结构化模型写出其余连接与约束。')
  const multi = chain || q.list().filter((r) => r.dim === 'mass').length > 1
  let contacts: Contact[] | undefined
  let material
  if (chain) {
    if (!/水平|一维|平直/.test(text) || /斜面|斜碰|非正碰|竖直/.test(text))
      throw new Error('多物体接触需在同一水平直线上运动。')
    material = materials(allText, q)
  }
  const sharedSmooth = multi && /光滑|无摩擦|忽略摩擦|不计摩擦/.test(text) && !q.has('mu')
  const segments = multi ? q.groups(text) : [{ clause: text, fields: q }]
  const bodies = segments.map(({ clause, fields }, i) =>
    railBody(name(clause, i), clause, fields, sharedSmooth, multi, launches),
  )
  if (material) {
    if (bodies.length < 2) throw new Error('需要至少两个碰撞物体。')
    bodies.sort((a, b) => a.x! - b.x!)
    contacts = material(bodies)
  }
  return {
    domain: 'dynamics',
    question,
    title: chain ? '多物体碰撞' : launches ? '离轨与抛体运动' : '分阶段运动',
    duration,
    gravity,
    bodies,
    contacts,
  }
}
