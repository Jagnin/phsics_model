import type { Body, Scene, Strike } from './types'
import { guard } from './modBase.ts'
import { pointAt, radians } from './track.ts'
import { validateRules } from './stageSchema.ts'

function number(x: unknown, label: string, min = -1e5, max = 1e5) {
  guard(
    typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max,
    label + '缺失或超出范围（' + min + ' 至 ' + max + '）。',
  )
}
function keys(x: object, list: string) {
  guard(x && typeof x === 'object' && !Array.isArray(x), '请用对象填写轨道、连接或接触条件。')
  for (const name of Object.keys(x)) guard(list.split(' ').includes(name), '不支持的条件字段 ' + name + '。')
}
export function inertia(b: Body) {
  if (b.inertia !== undefined) return b.inertia
  if (!b.shape) return 0
  return { disk: 0.5, ring: 1, sphere: 0.4, rod: 1 / 3 }[b.shape] * b.mass! * b.radius! ** 2
}
export function strikeGap(c: Strike, a: Body, b?: Body) {
  const r = (p: Body, offset?: number) => (p.shape === 'rod' || offset !== undefined ? 0 : (p.radius ?? 0))
  return c.separation ?? r(a, c.offsetA) + (b ? r(b, c.offsetB) : 0)
}
export function validateMechanism(s: Scene) {
  const { bodies, couplings = [], strikes = [], events = [] } = s
  guard(bodies.length <= 12, '曲轨系统最多支持 12 个物体。')
  number(s.duration, '观察时长（s）', 1e-5, 120)
  number(s.gravity ?? 9.8, '重力加速度', 0, 1e3)
  const find = (id: string) => {
    const b = bodies.find((b) => b.id === id)
    guard(b, '连接或接触指向未知物体 ' + id + '。')
    return b
  }
  for (const b of bodies) {
    const id = b.id
    number(b.mass, id + ' 的质量（kg）', 1e-6, 1e6)
    guard(
      b.motion === 'path' || b.motion === 'pin' || b.motion === 'plane',
      id + ' 请指定运动方式 path、pin 或 plane。',
    )
    for (const k of ['x', 'y', 'force', 'fx', 'fy', 'spin', 'torque', 'rotation', 'offset'] as const)
      if (b[k] !== undefined) number(b[k], id + ' 的 ' + k)
    if (b.motion === 'pin') {
      guard(b.shape || b.inertia !== undefined, '定轴转动需要形状或转动惯量。')
      guard(
        b.speed === undefined && b.angle === undefined,
        '定轴物体使用 rotation 和 spin，不指定平动初速或轨道方向。',
      )
    } else {
      number(b.angle, id + ' 的方向（°）')
      number(b.speed, id + ' 的初速度（m/s）', b.motion === 'path' ? -1e4 : 0, 1e4)
      guard(b.offset === undefined, '偏心距只适用于定轴转动。')
    }
    if (b.motion !== 'path')
      guard(
        [b.force, b.support, b.exit, b.track, b.rolling, b.mu, b.muStatic].every((v) => v === undefined),
        '只有轨道物体可以设置轨道、轴向力、滚动或摩擦。',
      )
    if (b.shape !== undefined) {
      guard(['disk', 'sphere', 'ring', 'rod'].includes(b.shape), '形状须为 disk、sphere、ring 或 rod。')
      number(b.radius, '请提供半径或杆半长（m）', 1e-5, 1e4)
    }
    if (b.radius !== undefined) number(b.radius, '半径', 1e-5, 1e4)
    if (b.inertia !== undefined) number(b.inertia, '质心转动惯量', 1e-10, 1e10)
    if (b.rolling !== undefined) guard(typeof b.rolling === 'boolean', 'rolling 必须为布尔值。')
    if (b.rolling) {
      guard(
        b.radius && inertia(b) > 0 && b.shape !== 'rod' && b.mu === undefined,
        '纯滚动需要轮体半径与惯量。给出 muStatic 检查静摩擦，不能同时指定滑动摩擦。',
      )
      const omega = ((b.support === 'right' ? 1 : -1) * b.speed!) / b.radius
      guard(
        b.spin === undefined || Math.abs(omega - b.spin) < 1e-9,
        '初角速度不符合纯滚动条件，请去掉 spin 自动联动。',
      )
    } else if (inertia(b)) number(b.spin, id + ' 初角速度（rad/s），不自转时填 0')
    else
      guard(
        b.spin === undefined && b.rotation === undefined && b.torque === undefined,
        '角运动量与力矩需要有效的转动惯量。',
      )
    guard(b.rolling || b.muStatic === undefined || b.mu !== undefined, '非纯滚动时请同时给出动摩擦因数 mu。')
    guard((b.muStatic ?? b.mu ?? 0) >= (b.mu ?? 0), '最大静摩擦因数不得小于动摩擦因数。')
    if (b.support !== undefined)
      guard(['left', 'right', 'guide'].includes(b.support), '支撑方向应为 left、right 或 guide。')
    if (b.exit !== undefined)
      guard(b.track && ['straight', 'fly', 'repeat'].includes(b.exit), '请检查轨道终点 exit 条件。')
    if (b.track !== undefined) {
      guard(Array.isArray(b.track) && b.track.length > 0 && b.track.length <= 24, '每条轨道需有 1 至 24 段。')
      for (const t of b.track) {
        keys(t, 'length bend smooth')
        guard(t.smooth === undefined || typeof t.smooth === 'boolean', '变曲率标记 smooth 必须为布尔值。')
        number(t.length, '质心轨迹弧长', 1e-5)
        if (t.bend !== undefined) number(t.bend, '转向角', -1080, 1080)
        if (b.rolling && t.bend)
          guard(
            ((b.support === 'right' ? -1 : 1) * radians(t.bend) * b.radius! * (t.smooth ? 1.5 : 1)) /
              t.length >
              -1,
            '轮半径超过外弧允许值，请给质心轨迹半径。',
          )
      }
      if (b.exit === 'repeat') {
        const p = pointAt(
            { ...b, exit: 'straight' },
            b.track.reduce((d, t) => d + t.length, 0),
          ),
          a = radians(b.angle!)
        guard(
          Math.hypot(p.x - (b.x ?? 0), p.y - (b.y ?? 0)) < 1e-8 && Math.cos(p.angle - a) > 1 - 1e-10,
          '循环轨道的位置与切向必须闭合。',
        )
      }
    }
  }
  guard(Array.isArray(couplings) && couplings.length <= 20, '请用数组指定至多 20 个连接。')
  const names = new Set<string>()
  for (const l of couplings) {
    keys(l, 'id kind terms slack k extension')
    guard(
      typeof l.id === 'string' &&
        l.id === l.id.trim() &&
        l.id.length > 0 &&
        l.id.length <= 28 &&
        !names.has(l.id) &&
        !l.id.startsWith('__') &&
        !/[.\r\n]/.test(l.id),
      '连接必须有唯一名称，不能带点号、首尾空格或内部前缀 __。',
    )
    names.add(l.id)
    guard(['cable', 'joint', 'spring'].includes(l.kind), '连接应为 cable、joint 或 spring。')
    if (l.kind === 'spring') {
      number(l.k, '劲度系数 k', 1e-6, 1e7)
      number(l.extension, '初始形变量 extension')
    } else guard(l.k === undefined && l.extension === undefined, '仅弹簧可以设置劲度和形变量。')
    if (l.slack !== undefined) {
      guard(l.kind === 'cable', '余长只适用于单侧绳约束。')
      number(l.slack, '初始余绳', 0)
    }
    guard(Array.isArray(l.terms) && l.terms.length && l.terms.length <= 24, '请填写连接端项 terms。')
    const seen = new Set<string>()
    for (const t of l.terms) {
      keys(t, 'body coefficient angular')
      const b = find(t.body)
      guard(t.angular === undefined || typeof t.angular === 'boolean', 'angular 必须为布尔值。')
      guard(t.angular ? inertia(b) > 0 : b.motion === 'path', '角项需要惯量，平移项需要轨道坐标。')
      number(t.coefficient, '绳段倍率或力臂', -1000, 1000)
      const key = JSON.stringify([b.id, !!t.angular])
      guard(t.coefficient !== 0 && !seen.has(key), '连接项不能为零或重复。')
      seen.add(key)
    }
  }
  guard(Array.isArray(strikes) && strikes.length <= 24, '请用数组给出至多 24 个接触对。')
  for (const c of strikes) {
    keys(c, 'a b wall offsetA offsetB restitution separation friction')
    const a = find(c.a),
      b = c.b !== undefined ? find(c.b) : undefined
    guard(
      a !== b && ((!!b && c.wall === undefined) || (!b && !!c.wall)),
      '接触对必须连接不同物体，或给出一个固定平面。',
    )
    if (c.wall) {
      keys(c.wall, 'angle distance')
      number(c.wall.angle, '墙面内法线方向')
      number(c.wall.distance, '平面有向距离')
    }
    number(c.restitution, '恢复系数', 0, 1)
    if (c.friction !== undefined) {
      number(c.friction, '碰撞摩擦因数', 0, 10)
      if (c.friction) {
        guard(
          [a, b].every((p) => !p || (p.motion === 'plane' && p.radius && inertia(p) && p.shape !== 'rod')) &&
            c.offsetA === undefined &&
            c.offsetB === undefined &&
            Math.abs(strikeGap(c, a, b) - a.radius! - (b?.radius ?? 0)) < 1e-9,
          '碰撞摩擦仅支持平面圆形刚体按真实半径相撞或撞击固定平面。',
        )
        guard(
          !couplings.some((l) => l.terms.some((p) => p.body === c.a || p.body === c.b)),
          '粗糙冲击的物体暂不能同时与传动装置耦合。',
        )
      }
    }
    for (const [p, d] of [
      [a, c.offsetA],
      [b, c.offsetB],
    ] as const)
      if (d !== undefined) {
        number(d, '接触点偏移')
        guard(p && inertia(p) > 0 && (!p.radius || Math.abs(d) <= p.radius + 1e-10), '接触点应在相应刚体上。')
      }
    const r = strikeGap(c, a, b)
    number(r, '接触中心距', 0)
    if (!r && b) {
      const u = radians(a.angle!)
      guard(
        a.motion === 'path' &&
          b.motion === 'path' &&
          a.angle === b.angle &&
          !a.track &&
          !b.track &&
          !c.offsetA &&
          !c.offsetB &&
          Math.abs(((a.x ?? 0) - (b.x ?? 0)) * Math.sin(u) - ((a.y ?? 0) - (b.y ?? 0)) * Math.cos(u)) < 1e-8,
        '二维接触必须提供正的接触距离或半径。零间距只适用于同向共线直轨。',
      )
    }
  }
  guard(Array.isArray(events), 'events 应为数组。')
  if (events.length) {
    // Reuse the phase-2 trigger and action grammar, including dependency cycles.
    const pairs = strikes
      .filter((c) => c.b)
      .map((c) => ({ a: c.a, b: c.b!, restitution: c.restitution }))
      .filter((c, i, a) => a.findIndex((o) => o.a === c.a && o.b === c.b) === i)
    validateRules({
      domain: 'dynamics',
      title: s.title,
      question: s.question,
      duration: s.duration,
      events,
      bodies: bodies.map((b) => ({ id: b.id, mass: b.mass, kind: 'rail' })),
      contacts: pairs,
      links: couplings.map((l) => ({ kind: 'spring', id: l.id, a: l.terms[0].body })),
    })
    for (const e of events) {
      guard(!/^release\d+$/.test(e.id), 'release 加物体序号用于自动标记离轨，请更换规则名称。')
      guard(e.when.kind !== 'distance', '此模型可按沿轨位移 displacement、坐标或时刻触发。')
      for (const a of e.actions)
        guard(
          ['set', 'cut', 'end', 'impulse', 'launch'].includes(a.kind) &&
            (a.kind !== 'set' ||
              (a.mu === undefined && a.muStatic === undefined && a.beltSpeed === undefined)),
          '该模型支持修改力、切断、冲量、飞出和结束。',
        )
    }
  }
}
