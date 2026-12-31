import type { Action, Scene } from './types'

/** An explicit event query names a measured instant, never a made-up duration. */
const occurrence =
  /(?:第([一二三四五六七八九十两\d]+)次|首次)?(碰撞|相撞|正碰|碰|剪断(?:轻绳|绳子|绳|弹簧)?|切断(?:轻绳|绳子|绳|弹簧)?|剪绳|断绳|撤去(?:拉力|外力|推力|牵引力)?|撤力|(?:施加|受到)?冲量(?:作用)?|飞出(?:桌面|轨道|平台)?|离轨|转轨|反弹)(?:发生|的|之)?(前后|前|后|时刻|时间|瞬间)/
export const explicitPhase = (text: string) =>
  occurrence.test(
    text
      .split(/求|问|计算|试确定/)
      .slice(1)
      .join(','),
  )

function index(word: string) {
  if (/^\d+$/.test(word)) return Number(word)
  if (word === '两') return 2
  if (word === '十') return 10
  return word.length === 1 ? '零一二三四五六七八九'.indexOf(word) : -1
}
function matches(action: Action, name: string, scene: Scene) {
  if (/剪|断/.test(name)) {
    if (action.kind !== 'cut') return false
    const link = scene.links?.find((l) => l.id === action.link)
    return /弹簧/.test(name) ? link?.kind === 'spring' : /绳/.test(name) ? link?.kind === 'rope' : true
  }
  if (/撤/.test(name)) return action.kind === 'set' && action.force === 0 && !action.fx && !action.fy
  if (/冲量/.test(name)) return action.kind === 'impulse'
  if (/飞出|离轨/.test(name)) return action.kind === 'launch'
  if (/转轨/.test(name)) return action.kind === 'turn'
  return /反弹/.test(name) && action.kind === 'bounce'
}

export function phaseOf(scene: Scene, clause: string) {
  const hit = clause.match(occurrence)
  if (!hit) {
    if (
      /第[一二三四五六七八九十两\d]+次(?:碰撞|相撞|正碰)|(?:碰撞|相撞|剪绳|剪断|断绳|撤力|冲量|反弹)时/.test(
        clause,
      )
    )
      throw new Error('请注明事件前或事件后的状态，或明确询问事件时刻。')
    return
  }
  const [, num, name, side] = hit
  const n = num ? index(num) : 1
  if (!Number.isInteger(n) || n < 1 || n > 80) throw new Error('请用 1 至 80 的数字写明事件序号。')
  if (/^\d+(?:\.\d+)?(?:s|秒)/.test(clause.slice(hit.index! + hit[0].length)))
    throw new Error('目前只读取事件紧邻的前后状态，不能把间隔一段时间后的状态当作事件瞬间。')
  let id: string
  if (/碰|相撞/.test(name)) {
    const count = scene.contacts?.length ?? scene.strikes?.length
    if (!count) throw new Error('该问题未声明物体间的碰撞关系。')
    if (count > 1 && !num && !hit[0].startsWith('首次'))
      throw new Error('存在多对碰撞物体，请明确全程第几次碰撞。')
    if (count > 1 && /[A-H甲乙丙丁戊己庚辛]{2}/.test(clause.slice(0, hit.index)))
      throw new Error('请按全程时间顺序指定碰撞序号，在“前”或“后”之后注明物体。')
    id = 'impact' + n
  } else {
    const candidates = scene.events?.filter((rule) => rule.actions.some((a) => matches(a, name, scene))) ?? []
    if (candidates.length > 1 && !num && !hit[0].startsWith('首次'))
      throw new Error('存在多次相同的动作，请指明事件序号。')
    if (!candidates[n - 1]) throw new Error('未找到对应的“' + name + '”事件，请核对动作和触发条件。')
    id = candidates[n - 1].id
  }
  if (side === '瞬间') throw new Error('冲击或约束变化时，前后读数可能不同。请写“前”或“后”。')
  if (/总动量|系统|总动能|平均|过程中|内的/.test(clause))
    throw new Error('请指定某一物体在事件前或事件后的瞬时读数。')
  if (/时刻|时间/.test(side)) return { time: 'at.' + id, scopes: [] }
  const scopes = side === '前后' ? ['before', 'after'] : side === '前' ? ['before'] : ['after']
  return { scopes: scopes.map((prefix) => prefix + '.' + id + '.') }
}
