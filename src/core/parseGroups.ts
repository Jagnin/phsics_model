import type { Body, Link, Scene } from './types'
import type { Readings } from './parseQuantities'

function requireValue(x: number | undefined, label: string) {
  if (x === undefined) throw new Error('请为每个物体注明' + label + '，用分号“；”分隔不同物体。')
  return x
}

function objects(q: Readings, text: string, make: (id: string, clause: string, fields: Readings) => Body) {
  return q.groups(text).map(({ clause, fields }, i) => {
    const label = clause.match(/(?:^|[,:。]|小车|物体|物块|滑块|小球|砝码)([A-P甲乙丙丁戊己庚辛壬癸])/)
    const body = make(label?.[1] || String.fromCharCode(65 + i), clause, fields)
    fields.done()
    return body
  })
}

export function mixture(question: string, text: string, q: Readings): Scene {
  if (
    !/绝热|不计热损失|忽略热损失|不计散热|忽略散热/.test(text) ||
    /熔化|沸腾|凝固|加热器|放热反应|汽化|液化|蒸发|冰|蒸气|蒸汽|相变|加热功率/.test(text)
  ) {
    throw new Error('请确认是忽略散热且无物态变化的热平衡问题。')
  }
  const bodies = objects(q, text, (id, clause, fields) => {
    const temperature = requireValue(fields.take('temperature'), '初始温度（℃）')
    if (/水/.test(clause) && (temperature < 0 || temperature > 100))
      throw new Error('水的状态不明确，请检查温度与相变条件。')
    return {
      id,
      mass: requireValue(fields.take('mass'), '质量（kg）'),
      temperature,
      specificHeat: requireValue(fields.take('specificHeat'), '比热容（J/(kg·℃)）'),
    }
  })
  return { domain: 'thermal', title: '不同物体间的热传递', question, bodies }
}

export function lever(question: string, text: string, q: Readings): Scene {
  if (
    !/平衡/.test(text) ||
    !/轻质|忽略杠杆重力|杠杆重力不计|不计杠杆重力/.test(text) ||
    /斜拉|弹簧|滑轮|浮力|转动/.test(text)
  )
    throw new Error('请明确杠杆轻质、水平平衡且仅悬挂重物。')
  const gravity = q.take('gravity')
  const bodies = objects(q, text, (id, clause, fields) => {
    const arm = requireValue(fields.take('length'), '到支点的水平距离（m）')
    const description = clause.split(/求|计算|问/)[0]
    const left = description.includes('左')
    if (arm <= 0 || left === description.includes('右'))
      throw new Error('请明确各物体在支点左侧还是右侧，并用正数给出力臂。')
    const mass = fields.take('mass')
    if (mass === undefined && !/未知|待求|待定/.test(clause))
      throw new Error('请用“质量未知”标出需要求解的物体。')
    return { id, x: left ? -arm : arm, mass }
  })
  return { domain: 'lever', title: '杠杆的平衡', question, gravity, bodies }
}

export function pulley(question: string, text: string, q: Readings): Scene {
  if (!/匀速|缓慢/.test(text) || !/提升|提起|升高|吊起|上升/.test(text) || /斜面|弹簧|水平拉/.test(text)) {
    throw new Error('请确认是滑轮组匀速竖直提升负载，指明承重绳股数、效率、质量和提升高度。')
  }
  const efficiency = q.take('efficiency')
  if (/理想/.test(text) && efficiency !== undefined && efficiency !== 1)
    throw new Error('理想滑轮组效率应为 100%。')
  const strands = q.one('strands')
  if (!strands || !/承重|承担|承受/.test(strands.before.slice(-12) + strands.after.slice(0, 12))) {
    throw new Error('请注明承重绳的段数，例如“3 段绳承重”。')
  }
  const height = q.one('length')
  if (!height || !/升|提|高|吊起/.test(height.before.slice(-8))) throw new Error('请注明负载提升高度（m）。')
  return {
    domain: 'pulley',
    title: '滑轮组提升负载',
    question,
    height: height.value,
    strands: strands.value,
    gravity: q.take('gravity'),
    efficiency: requireValue(/理想/.test(text) ? 1 : efficiency, '机械效率'),
    bodies: [{ id: 'A', mass: requireValue(q.take('mass'), '负载质量（kg）') }],
  }
}

export function collision(question: string, text: string, q: Readings): Scene {
  if (
    !/水平|一维|直线/.test(text) ||
    !/光滑|无摩擦|不计摩擦|忽略摩擦|无外力/.test(text) ||
    /非正碰|角度|斜面|斜碰|弹簧|分离后|推力|牵引|粗糙|反弹后/.test(text)
  ) {
    throw new Error('请说明是一维正碰，且轨道光滑或系统不受外力。')
  }
  const duration = q.take('time')
  const e = q.take('restitution')
  const elastic = /完全弹性|(?<!非)弹性碰撞/.test(text)
  const sticky = /完全非弹性|粘在一起|黏在一起|粘连|黏连/.test(text)
  if ((elastic && sticky) || (e !== undefined && ((elastic && e !== 1) || (sticky && e !== 0)))) {
    throw new Error('请核对碰撞类型与恢复系数是否一致。')
  }
  if (!elastic && !sticky && e === undefined)
    throw new Error('请给出恢复系数，或说明是完全弹性、完全非弹性碰撞。')
  const bodies = objects(q, text, (id, clause, fields) => {
    const mass = requireValue(fields.take('mass'), '质量（kg）')
    const coord = fields.one('length')
    if (!coord || !/位置|坐标|x/i.test(coord.before.slice(-8)))
      throw new Error('请分别给出两个物体碰前的初位置 x（m）。')
    const speed = fields.take('speed')
    const description = clause.split(/求|计算|问/)[0]
    const still = /静止/.test(description)
    if (still && speed) throw new Error('静止物体不能同时具有非零初速度。')
    let velocity = still ? 0 : requireValue(speed, '初速度（m/s）')
    if (/向左|朝左/.test(description)) velocity = -Math.abs(velocity)
    if (/向右|朝右/.test(description) && velocity < 0) throw new Error('向右运动的速度应为正。')
    return { id, mass, x: coord.value, velocity }
  })
  if (bodies.length !== 2) throw new Error('当前一维碰撞需要且只允许两个物体。')
  bodies.sort((a, b) => a.x! - b.x!)
  return {
    domain: 'collision',
    title: '直线上的碰撞',
    question,
    duration,
    bodies,
    restitution: e ?? (elastic ? 1 : 0),
  }
}

/** Build two rail primitives and independent constraints from object clauses. Coordinates
 * only set the illustrative lengths, not the acceleration, tension or spring preload. */
export function railPair(question: string, text: string, q: Readings): Scene {
  if (
    !/(理想|光滑)定滑轮/.test(text) ||
    !/轻质?绳/.test(text) ||
    !/静止/.test(text) ||
    /松弛|可伸长|滑轮组|粗绳|推力|阻力|空气|碰撞|撞击|落地|冲出|滑到底|抵达|剪断|撤去/.test(text)
  ) {
    throw new Error('请确认理想定滑轮、绷紧的轻绳、从静止释放且运动中没有碰撞或约束变化。')
  }
  const gravity = q.take('gravity')
  const duration = q.take('time')
  if (duration === undefined) throw new Error('请补充观察时长（s）。')
  let k: number | undefined
  let extension = 0
  const bodies = objects(q, text, (id, clause, fields) => {
    const mass = requireValue(fields.take('mass'), '质量（kg）')
    if (/悬挂|悬吊/.test(clause)) {
      if (/弹簧|斜面|摩擦/.test(clause)) throw new Error('请单独描述竖直悬挂物体的质量。')
      return { id, kind: 'rail', mass, speed: 0, angle: -90 }
    }
    const sloping = /斜面|斜坡/.test(clause)
    if (!sloping && !/水平/.test(clause)) throw new Error('请注明滑块位于水平面或斜面上。')
    const angle = sloping ? requireValue(fields.take('angle'), '斜面倾角（°）') : 0
    if (sloping && (angle <= 0 || angle >= 90)) throw new Error('请检查斜面倾角（0° 到 90° 之间）。')
    const mu = fields.take('mu')
    const muStatic = fields.take('muStatic')
    const smooth = /光滑|无摩擦|不计摩擦|忽略摩擦/.test(clause.replace(/光滑定滑轮/g, ''))
    if (smooth ? !!(mu || muStatic) : mu === undefined)
      throw new Error('请明确滑块接触面是否光滑，或给出摩擦因数。')
    if (clause.includes('弹簧')) {
      if (
        !/固定/.test(clause) ||
        !(sloping ? /坡底|斜面底端|斜面下端/.test(clause) : /左端|左侧/.test(clause))
      ) {
        throw new Error('请明确弹簧另一端固定在斜面底端或水平轨道左端。')
      }
      k = requireValue(fields.take('stiffness'), '弹簧劲度系数（N/m）')
      const stretch = fields.one('length')
      if (stretch) {
        if (stretch.value < 0 || !/压缩|伸长|拉伸/.test(stretch.before.slice(-10))) {
          throw new Error('请给出弹簧初始伸长量或压缩量（m）。')
        }
        extension = /压缩/.test(stretch.before.slice(-10)) ? -stretch.value : stretch.value
      } else if (!/处于原长|保持原长|无形变|未形变/.test(clause)) {
        throw new Error('请注明弹簧初始形变量，或标明初始处于原长。')
      }
    }
    return { id, kind: 'rail', mass, speed: 0, angle, mu, muStatic }
  })
  const a = bodies.find((b) => b.angle !== -90)
  const b = bodies.find((b) => b.angle === -90)
  if (!a || !b || bodies.length !== 2 || (text.includes('弹簧') && k === undefined)) {
    throw new Error('请把滑块、接触面及可选弹簧写在同一段，另用分号标明竖直悬挂的质量。')
  }
  // For a passive system, v² ≤ k e₀² / M + 2g|s|. Its displacement cannot exceed
  // |e₀| sqrt(k/M) t + g t²/2. Leave room at both ends; no unprovided lengths enter the force law.
  const total = a.mass! + b.mass!
  const travel =
    Math.abs(extension) * Math.sqrt((k ?? 0) / total) * duration + 0.5 * (gravity ?? 9.8) * duration ** 2
  const L = Math.max(1, 1.5 * travel + Math.abs(extension))
  const angle = (a.angle! * Math.PI) / 180
  const x = L * Math.cos(angle)
  const y = L * Math.sin(angle)
  Object.assign(a, { x: 0, y: L - y })
  Object.assign(b, { x, y: 0 })
  const links: Link[] = [{ kind: 'rope', a: a.id, b: b.id, ratio: 1, x, y: L }]
  if (k !== undefined) links.push({ kind: 'spring', a: a.id, k, extension, x: -x, y: L - 2 * y })
  return {
    domain: 'dynamics',
    title: '轻绳约束' + (k !== undefined ? '与弹簧' : '') + ' · 布局示意',
    question,
    bodies: [a, b],
    gravity,
    duration,
    links,
  }
}
