import type { Scene } from './types'
import { phaseOf } from './parsePhase'

/** Name quantities without calculating values. The local solver still verifies every requested key. */
export function stageTargets(scene: Scene, text: string) {
  const query = text
    .split(/求|计算|试确定|问/)
    .slice(1)
    .join('、')
    .replace(/[。?；;]+/g, '、')
    .replace(/\((?:取)?(?:g|重力加速度)=[^)]*\)/g, '')
    .replace(/([A-H甲乙丙丁戊己庚辛])(?:与|及|、|和)(?=[A-H甲乙丙丁戊己庚辛])/g, '$1')
  if (!query) return
  if (
    /初速度|初速率|恢复系数|摩擦因数|摩擦系数|质量|第.+(?:秒|s)内|在空中|飞行时间|滞空|离开(?:平台|桌面)后/.test(
      query,
    )
  ) {
    throw new Error('当前分段文字题支持从初始时刻到终点的读数，请区分全程、单段和反求问题。')
  }
  const rules = scene.events?.flatMap((r) => r.actions) ?? []
  const flight = rules.some((a) => a.kind === 'launch')
  const redirected = flight || rules.some((a) => a.kind === 'turn')
  const out = new Set<string>()
  const all = scene.bodies.map((b) => b.id)
  let ids = all
  let scopes: string[] = []
  for (const clause of query.split(/[、,;和及与]/)) {
    if (!clause || /^(?:取)?(?:g|重力加速度)=/.test(clause)) continue
    if (/功率/.test(clause)) throw Error('分段运动请指定功率的受力来源和时刻，暂不支持分段功率。')
    const before = out.size
    const phase = phaseOf(scene, clause)
    if (phase || /末|最终|全程|总|落地|\d(?:s|秒)/.test(clause)) {
      scopes = phase?.scopes ?? []
      ids = all
    }
    if (phase?.time) {
      out.add(phase.time)
      continue
    }
    const local = new Set<string>()
    const references = clause.match(/[A-H甲乙丙丁戊己庚辛]/g) ?? []
    if (references.some((id) => !all.includes(id))) throw new Error('所求量引用了未声明的物体，请核对名称。')
    if (references.length) ids = references
    if (/各|全部|两车|两物体/.test(clause)) ids = all
    const add = (key: string, requiresMass = false) => {
      for (const id of ids) {
        const i = all.indexOf(id)
        if (requiresMass && !scene.bodies[i].mass) throw new Error('计算' + id + '的力、动量或能量需要质量。')
        local.add(key + (i ? i + 1 : ''))
      }
    }
    if (/总时长|时间|多久|几秒|何时|总用时/.test(clause)) out.add('t')
    if (/碰撞次数/.test(clause) && scene.contacts?.length) out.add('impacts')
    if (/损失|损耗/.test(clause) && (scene.contacts?.length || scene.allowSlack)) out.add('loss')
    if (/速度|速率/.test(clause)) {
      if (/平均/.test(clause)) {
        if (redirected) throw new Error('请按单一轨道提问平均速度，或查看分方向位移和总时间。')
        add(clause.includes('平均速率') ? 'avgSpeed' : 'avgVelocity')
      } else if (/加速度/.test(clause)) add('a')
      else if (/水平分?速度/.test(clause)) add('vx')
      else if (/竖直分?速度/.test(clause)) add('vy')
      else if (/相对/.test(clause)) {
        if (scene.bodies.length !== 1 || scene.bodies[0].beltSpeed === undefined || flight)
          throw new Error('请明确相对速度的参考物。文字题只支持相对传送带的末速度。')
        add('relativeSpeed', true)
      } else {
        add('v')
        if (flight && !scopes.length && /速度/.test(clause)) {
          add('vx')
          add('vy')
        }
      }
    }
    if (/水平位移|水平距离|射程/.test(clause)) add('dx')
    else if (/竖直位移/.test(clause)) add('dy')
    else if (/位移/.test(clause)) {
      if (redirected && !/沿轨/.test(clause)) {
        add('dx')
        add('dy')
      } else add('s')
    }
    if (/路程/.test(clause)) {
      if (flight && !/沿轨/.test(clause)) throw new Error('轨道和空中轨迹请分别分析，目前只累计沿轨路程。')
      add('distance')
    }
    if (/位置/.test(clause)) {
      add('x')
      add('y')
    }
    if (/横坐标/.test(clause)) add('x')
    if (/纵坐标|高度/.test(clause)) add('y')
    if (/动能/.test(clause) && !/损失|变化|损耗/.test(clause)) add('K', true)
    if (/动量/.test(clause) && !/变化/.test(clause)) add('p', true)
    if (/支持力/.test(clause) && !flight) add('N', true)
    if (/摩擦力/.test(clause) && !flight && !/做功/.test(clause)) add('f', true)
    if (/生热|热量/.test(clause)) add('Q', true)
    if (/外力.*功|拉力.*功|推力.*功/.test(clause) && !/功率/.test(clause)) add('W', true)
    if (/摩擦力.*功/.test(clause)) add('Wf', true)
    if (/合力.*功|动能变化/.test(clause)) add('Wnet', true)
    if (/重力.*功/.test(clause)) add('Wg', true)
    if (/张力|绳.*拉力/.test(clause) && scene.links?.some((l) => l.kind === 'rope')) local.add('T1')
    if (
      !local.size &&
      out.size === before &&
      !/^(?:[A-H甲乙丙丁戊己庚辛]|(?:碰撞次数|损失|总时长|时间|总用时))$/.test(clause)
    )
      throw Error('无法确认这一问所求的读数：' + clause)
    if (scopes.length && !local.size)
      throw new Error('请为事件前后指定可读的物理量，例如速度、加速度或张力。')
    for (const prefix of scopes.length ? scopes : ['']) for (const key of local) out.add(prefix + key)
  }
  if (out.size) scene.targets = [...out]
}
