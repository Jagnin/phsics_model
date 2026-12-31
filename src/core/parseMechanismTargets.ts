import type { Scene } from './types'
import { phaseOf } from './parsePhase'

/** The question selects actual frame keys, never a fallback value for an unknown target. */
export function mechanismTargets(scene: Scene, input: string) {
  const asks = input.split(/求|计算|试确定|问/).slice(1)
  const implicit = input.split(/[,。]/).filter((p) => /多少|多大|\?/.test(p))
  const query = (asks.length ? asks : implicit)
    .map((s) => s.split(/[。?(]/)[0])
    .join('、')
    .replace(/([A-L甲乙丙丁戊己庚辛])[与和及、](?=[A-L甲乙丙丁戊己庚辛])/g, '$1')
  if (!query) return
  const all = scene.bodies.map((b) => b.id)
  let ids = all
  let scopes: string[] = []
  const wanted = new Set<string>()
  for (const part of query.split(/[,;和与、及]/)) {
    if (!part || /^(?:取)?(?:g|重力加速度)=/.test(part)) continue
    if (
      /初速度|初角速度|初始|最[大高小低]|临界|变化量|平均|相对|分离角|方向角|速度方向|转过|角位移|所需|到达|是否|冲量|飞行时间|首次到|落地|经过.{0,5}点/.test(
        part,
      )
    )
      throw new Error('请指定观察终点或碰撞前后的读数，暂不由终态反求初态、极值或临界条件。')
    const phase = phaseOf(scene, part)
    if (phase || /全程|最终|末|\d(?:s|秒)/.test(part)) {
      ids = all
      scopes = phase?.scopes ?? []
    }
    if (phase?.time) {
      wanted.add(phase.time)
      continue
    }
    const labels = part.match(/[A-L甲乙丙丁戊己庚辛]/g) ?? []
    if (labels.some((id) => !all.includes(id))) throw new Error('所求量引用了未声明的物体。')
    if (labels.length) ids = labels
    if (/各|全部|两物体|两球|两盘/.test(part)) ids = all
    const keys = new Set<string>()
    function add(key: string, needs?: 'path' | 'shape') {
      for (const id of ids) {
        const i = all.indexOf(id)
        const b = scene.bodies[i]
        if ((needs === 'shape' && !b.shape && !b.inertia) || (needs === 'path' && b.motion !== 'path'))
          throw new Error('所求量与' + id + '的运动形式不符，请指明轨道或转动刚体的名称。')
        if ((key === 'N' || key === 'f') && b.support === undefined && Math.abs(b.angle ?? 0) === 90)
          throw new Error('竖直悬挂物没有接触面，请核对所求的力。')
        const name = key === 'Kr' && b.motion === 'pin' && part.includes('转动动能') ? 'K' : key
        keys.add(name + (i ? i + 1 : ''))
      }
    }
    if (/碰撞次数/.test(part) && scene.strikes?.length) keys.add('impacts')
    else if (/损失|损耗/.test(part) && scene.strikes?.length) keys.add('loss')
    else if (/张力|绳.{0,4}拉力/.test(part) && scene.couplings?.some((c) => c.kind === 'cable'))
      keys.add('T1')
    else if (/角加速度/.test(part)) add('alpha', 'shape')
    else if (/角速度|转速/.test(part)) add('omega', 'shape')
    else if (/角动量/.test(part)) add('L', 'shape')
    else if (/姿态角|方位角|杆角|转角/.test(part)) add('phi', 'shape')
    else if (/力矩|转矩/.test(part)) add('tau', 'shape')
    else if (/转动惯量/.test(part)) add('I', 'shape')
    else if (/转动动能|自转动能/.test(part)) add('Kr', 'shape')
    else if (/系统总动能/.test(part)) keys.add('Ktotal')
    else if (/动能/.test(part)) add('K')
    else if (/法向加速度/.test(part)) add('an', 'path')
    else if (/支持力|正压力/.test(part)) add('N', 'path')
    else if (/摩擦力/.test(part)) add('f', 'path')
    else if (/水平(?:分)?(?:速度|加速度)/.test(part)) add(/加速/.test(part) ? 'ax' : 'vx')
    else if (/竖直(?:分)?(?:速度|加速度)/.test(part)) add(/加速/.test(part) ? 'ay' : 'vy')
    else if (/加速度/.test(part)) add('a')
    else if (/速率/.test(part)) add('speed')
    else if (/速度|末速/.test(part)) {
      add('v')
      if (ids.some((id) => scene.bodies[all.indexOf(id)].motion === 'plane')) {
        add('vx')
        add('vy')
      }
    } else if (/沿轨位移|沿轨道位移/.test(part)) add('s', 'path')
    else if (/水平位移/.test(part)) add('dx')
    else if (/竖直位移/.test(part)) add('dy')
    else if (/位移/.test(part)) {
      add('dx')
      add('dy')
    } else if (/位置|坐标/.test(part)) {
      if (!part.includes('纵')) add('x')
      if (!part.includes('横')) add('y')
    } else throw new Error('无法对应所求量“' + part.slice(0, 24) + '”，请明确物体、读数和观察时刻。')
    for (const scope of scopes.length ? scopes : ['']) for (const key of keys) wanted.add(scope + key)
  }
  if (wanted.size) scene.targets = [...wanted]
}
