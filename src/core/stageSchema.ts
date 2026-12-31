import type { Scene } from './types'
import { guard } from './modBase.ts'

export const staged = (s: Scene) =>
  Boolean(
    s.events?.length ||
    s.contacts?.length ||
    s.allowSlack ||
    s.links?.some((l) => l.slack !== undefined) ||
    s.bodies.some((b) => b.fx !== undefined || b.fy !== undefined || b.beltSpeed !== undefined),
  )
export const linkId = (l: { id?: string }, i: number) => l.id ?? 'L' + (i + 1)
export const suffix = (i: number) => (i === 0 ? '' : String(i + 1))
export const pair = (a: string, b: string) => JSON.stringify([a, b])

function allowed(item: object, fields: string, scope: string) {
  guard(!!item && typeof item === 'object' && !Array.isArray(item), scope + '必须是对象。')
  const names = fields.split(' ')
  for (const key of Object.keys(item)) guard(names.includes(key), scope + '中不支持字段 ' + key + '。')
}
function validId(id: string, what: string) {
  guard(
    typeof id === 'string' && id.trim() === id && id.length > 0 && id.length <= 32 && !/[.\r\n]/.test(id),
    what + '须有不含点号的简短名称。',
  )
}
function finite(num: unknown, label: string, low = -1e9, high = 1e9) {
  guard(
    typeof num === 'number' && Number.isFinite(num) && num >= low && num <= high,
    label + '缺失或超出允许范围。',
  )
}

export function validateRules(s: Scene) {
  const { events = [], contacts = [], links = [] } = s
  guard(Array.isArray(events) && events.length <= 32, '请用 events 数组描述至多 32 条事件规则。')
  guard(Array.isArray(contacts) && contacts.length <= 32, '请用 contacts 数组描述至多 32 组碰撞关系。')
  guard(s.allowSlack === undefined || typeof s.allowSlack === 'boolean', 'allowSlack 应为布尔值。')
  const ids = new Set(s.bodies.map((b) => b.id))
  const byId = (id: string) => s.bodies.find((b) => b.id === id)
  const names = new Set<string>()
  links.forEach((l, i) => {
    const id = linkId(l, i)
    validId(id, '连接')
    guard(!id.startsWith('__'), '连接名称不能使用内部前缀 __。')
    guard(!names.has(id), '连接名称重复，请用不同的 id。')
    names.add(id)
    if (l.slack !== undefined) {
      finite(l.slack, '初始余绳', 0)
      guard(s.allowSlack, '请显式开启 allowSlack，才能处理松绳。')
    }
  })
  if (!staged(s)) return
  guard(
    s.displacement === undefined && s.finalSpeed === undefined,
    '多阶段题不能直接使用单段匀变速反求条件。',
  )
  const contactPairs = new Set<string>()
  for (const c of contacts) {
    allowed(c, 'a b restitution separation stick', '碰撞关系')
    guard(ids.has(c.a) && ids.has(c.b) && c.a !== c.b, '请检查碰撞双方编号。')
    guard(byId(c.a)?.mass && byId(c.b)?.mass, '碰撞双方都需要质量。')
    finite(c.restitution, '碰撞恢复系数（0 至 1）', 0, 1)
    if (c.separation !== undefined) finite(c.separation, '碰撞接触间距', 0)
    if (c.stick !== undefined)
      guard(typeof c.stick === 'boolean' && (!c.stick || c.restitution === 0), '粘连碰撞的恢复系数须为零。')
    guard(!contactPairs.has(pair(c.a, c.b)) && !contactPairs.has(pair(c.b, c.a)), '碰撞对不能重复。')
    contactPairs.add(pair(c.a, c.b))
  }
  const rules = new Map<string, string | undefined>()
  const cuts = new Set<string>()
  for (const r of events) {
    allowed(r, 'id after when actions', '事件')
    validId(r.id, '事件')
    guard(!/^impact\d+$/.test(r.id), 'impact 加序号用于自动标记碰撞，请更换规则名称。')
    guard(!rules.has(r.id), '事件编号重复。')
    if (r.after !== undefined) validId(r.after, '前置事件')
    rules.set(r.id, r.after)
    const w = r.when
    guard(w && typeof w === 'object', '每条事件需要 when 触发条件。')
    if (w.kind === 'time') {
      allowed(w, 'kind value', '时间触发')
      finite(w.value, '触发时间（秒）', 1e-6, 3600)
    } else if (w.kind === 'impact') {
      allowed(w, 'kind a b', '碰撞触发')
      guard(contactPairs.has(pair(w.a, w.b)), '碰撞触发须对应已声明的有序碰撞对。')
    } else {
      guard(
        ['x', 'y', 'speed', 'distance', 'displacement', 'stop'].includes(w.kind),
        '暂不支持这种触发条件。',
      )
      allowed(w, w.kind === 'stop' ? 'kind body' : 'kind body value direction', '运动触发')
      guard(ids.has(w.body), '触发条件引用了未知物体。')
      if (w.kind !== 'stop') {
        finite(w.value, '触发阈值', w.kind === 'distance' ? 0 : -1e9)
        guard(
          w.direction === undefined || (Math.abs(w.direction) === 1 && typeof w.direction === 'number'),
          'direction 为 1 或 -1。',
        )
      }
    }
    guard(
      Array.isArray(r.actions) && r.actions.length > 0 && r.actions.length <= 16,
      '每条事件需要 1 至 16 个动作。',
    )
    for (const a of r.actions) {
      guard(a && typeof a === 'object', '请检查事件动作。')
      if (a.kind === 'cut') {
        allowed(a, 'kind link', '切断')
        guard(names.has(a.link) && !cuts.has(a.link), '待切断的连接不存在或已被指定切断。')
        cuts.add(a.link)
      } else if (a.kind === 'end') {
        allowed(a, 'kind', '结束')
      } else {
        guard(ids.has(a.body), '动作引用了未知物体。')
        switch (a.kind) {
          case 'set':
            allowed(a, 'kind body force fx fy mu muStatic beltSpeed', '条件变化')
            guard(Object.keys(a).length > 2, '请指定需要改变的力、摩擦因数或带速。')
            break
          case 'turn':
            allowed(a, 'kind body angle mu muStatic', '切换轨道')
            finite(a.angle, '新轨道角度', -90, 90)
            break
          case 'launch':
            allowed(a, 'kind body', '脱离轨道')
            break
          case 'impulse':
            allowed(a, 'kind body impulse', '冲量')
            finite(a.impulse, '有向冲量')
            guard(!!byId(a.body)?.mass, '冲量作用的物体需要质量。')
            break
          case 'bounce':
            allowed(a, 'kind body restitution', '反弹')
            finite(a.restitution, '反弹恢复系数', 0, 1)
            break
          default:
            throw Error('未知的事件动作。')
        }
        for (const [k, v] of Object.entries(a))
          if (!['body', 'kind'].includes(k)) finite(v, k, k.startsWith('mu') ? 0 : -1e9)
      }
    }
  }
  for (const id of rules.keys()) {
    const ancestors = new Set()
    for (let k: string | undefined = id; k; k = rules.get(k)) {
      guard(rules.has(k), '找不到前置事件 ' + k + '。')
      guard(!ancestors.has(k), '前置事件关系成环。')
      ancestors.add(k)
    }
  }
  for (const b of s.bodies) {
    guard(
      b.kind === 'rail' || (b.beltSpeed === undefined && !b.force),
      '分段自由飞行只能指定世界坐标分力 fx、fy。',
    )
    guard(
      b.acceleration === undefined || (!b.fx && !b.fy && b.beltSpeed === undefined),
      '给定加速度时不能再指定外力或传送带。',
    )
    if (b.beltSpeed !== undefined)
      guard(!links.some((l) => l.a === b.id || l.b === b.id), '传送带物体暂不能同时接入绳或弹簧。')
  }
  if (!s.duration && !s.ground && !events.some((r) => r.actions.some((a) => a.kind === 'end')))
    throw Error('需要总观察时间 duration、落地终止或明确的结束事件。')
}
